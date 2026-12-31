---
title: "프로브와 롤링 업데이트 설정하기"
date: 2026-12-30T17:04:00+09:00
series: eks
description: "서비스를 멈추지 않고 배포하기 위한 startupProbe, readinessProbe, livenessProbe와 롤링 업데이트, 종료 유예 시간 설정."
---

AI 작업을 처리하는 `ai-agent`가 초안을 만드는 도중에 재시작되어 작업이 중단되고 다시 실행되었다. 오류로 종료된 것이 아니라, 계산하느라 상태 확인에 응답하지 못하자 쿠버네티스가 컨테이너에 문제가 있다고 판단해 재시작한 것이었다.

쿠버네티스는 프로브의 응답을 보고 컨테이너를 재시작할지, 요청을 보낼지 정한다. 이 글에서는 재시작된 원인을 살펴보고, 배포하는 동안에도 요청과 작업이 끊기지 않도록 프로브, 롤링 업데이트, 종료 과정을 차례로 설정한다.

## 프로브의 종류

프로브는 kubelet이 컨테이너의 상태를 주기적으로 확인하는 기능이다. 역할에 따라 세 가지로 나뉜다.

| 프로브 | 확인하는 것 | 실패했을 때 |
| --- | --- | --- |
| `startupProbe` | 시작이 끝났는가 | 컨테이너 재시작 |
| `readinessProbe` | 요청을 받을 수 있는가 | Service의 연결 대상에서 제외 |
| `livenessProbe` | 프로세스가 멈추지 않았는가 | 컨테이너 재시작 |

![파드가 시작되면 startupProbe가 통과할 때까지 기다리고, 이후 readinessProbe와 livenessProbe를 반복하며, 종료할 때는 SIGTERM을 받고 유예 시간 안에 작업을 마치는 순서](./images/eks-4-probe-rolling-update-1.svg)

`startupProbe`가 통과하기 전에는 나머지 두 프로브가 실행되지 않는다. 통과한 뒤에는 `readinessProbe`와 `livenessProbe`가 파드가 종료될 때까지 반복된다.

## 작업 중에 재시작된 이유

재시작된 파드의 이벤트에는 `Liveness probe failed`가 남아 있었다. 큰 모델을 메모리에 올려 두는 서비스라 메모리 부족을 의심하기 쉽지만, 그 경우에는 `kubectl describe pod`의 `Last State`에 `OOMKilled`가 나온다. 원인은 두 가지가 겹친 것이었다.

```text
임베딩 계산이 이벤트 루프를 차지함
→ 계산이 끝날 때까지 상태 확인 요청에 응답하지 못한다.

프로브의 제한 시간을 적지 않음
→ 기본값인 1초 안에 응답하지 않으면 실패로 처리한다.
```

실패가 이어지자 kubelet이 컨테이너를 재시작했다. 제한 시간만 늘리면 계산이 더 길어졌을 때 다시 재시작되므로, 프로브 설정을 바꾸는 것과 함께 `ai-agent`를 맡은 팀원이 임베딩 계산을 별도 스레드로 옮겼다. 수정한 뒤에는 초안 하나를 만드는 5분 16초 동안 재시작과 프로브 실패가 모두 없었다.

## 상태 확인 API 만들기

프로브가 호출할 API를 두 개로 나눴다. 다음은 `backend`의 코드다.

```python
@router.get("/healthz")
async def healthz(request: Request):
    return {"status": "ok", "roles": sorted(request.app.state.roles)}


@router.get("/readyz")
async def readyz(request: Request):
    checks = {}
    try:
        async with asyncio.timeout(2):
            await ping(request.app.state.engine)       # SELECT 1
        checks["db"] = "ok"
    except Exception:
        checks["db"] = "fail"
    try:
        async with asyncio.timeout(2):
            await request.app.state.redis.ping()
        checks["redis"] = "ok"
    except Exception:
        checks["redis"] = "fail"

    ok = all(value == "ok" for value in checks.values())
    return JSONResponse({"checks": checks}, 200 if ok else 503)
```

`/healthz`는 프로세스가 응답하는지만 확인하고, [서버가 맡은 역할](/posts/backend-1-modular-monolith/)을 함께 돌려준다. `/readyz`는 요청을 처리하는 데 필요한 데이터베이스와 Redis까지 확인한다. `ai-agent`의 `/readyz`는 여기에 더해 작업을 실행하는 워커가 멈추지 않았는지도 확인한다.

`livenessProbe`에는 반드시 `/healthz`를 연결한다. 만약 `/readyz`를 연결하면 데이터베이스가 잠시 응답하지 않을 때 모든 파드가 재시작된다. 애플리케이션을 다시 시작해도 데이터베이스는 복구되지 않으므로 상황만 나빠진다. 반대로 `readinessProbe`에 `/readyz`를 연결하면 데이터베이스가 복구될 때까지 요청만 받지 않다가, 복구되면 다시 연결된다.

## 프로브 설정하기

시작할 때 모델을 불러오는 `ai-agent`의 설정은 다음과 같다.

```yaml
startupProbe:
  httpGet: { path: /healthz, port: 8000 }
  periodSeconds: 10
  failureThreshold: 30
readinessProbe:
  httpGet: { path: /readyz, port: 8000 }
  periodSeconds: 10
  timeoutSeconds: 5
  failureThreshold: 6
livenessProbe:
  httpGet: { path: /healthz, port: 8000 }
  periodSeconds: 20
  timeoutSeconds: 5
  failureThreshold: 9
```

- `periodSeconds`는 확인하는 간격이다.
- `timeoutSeconds`는 응답을 기다리는 시간이다.
- `failureThreshold`는 몇 번 이어서 실패해야 실패로 볼지 정한다.

### 시작 시간

`ai-agent`는 약 2.3GB인 임베딩 모델 파일이 있어야 시작할 수 있다. 모델을 어디에 둘지에 따라 시작 과정이 달라진다.

| 모델을 두는 곳 | 시작할 때 |
| --- | --- |
| 외부 저장소 | 파드가 뜰 때마다 내려받고, 저장소가 응답하지 않으면 시작하지 못함 |
| EBS로 만든 PVC | 볼륨이 노드 하나에만 연결되어, 다른 노드에 뜬 새 파드는 사용하지 못함 |
| 이미지 | 이미지가 커지지만 외부 연결 없이 시작함 |

롤링 업데이트에서는 새 파드가 다른 노드에 뜰 수 있고, 외부 저장소의 상태에 따라 배포가 실패해서도 안 되므로 모델을 이미지에 넣었다. 그래도 모델을 메모리에 올리는 시간은 필요하다. `startupProbe`가 없으면 모델을 올리는 동안 `livenessProbe`가 실패해 컨테이너가 재시작될 수 있다. 여기서는 10초 간격으로 30번, 최대 5분까지 기다리도록 설정했다. 5분을 모두 기다리는 것은 아니고, 통과하면 바로 다음 단계로 넘어간다.

### 응답 제한 시간

`timeoutSeconds`를 적지 않으면 [1초가 적용](https://kubernetes.io/docs/tasks/configure-pod-container/configure-liveness-readiness-startup-probes/)된다. 응답이 1초를 넘으면 서버가 정상이어도 실패로 처리되므로, 순간적으로 바빠질 수 있는 `ai-agent`에는 5초를 적었다.

`backend`에는 적지 않아 1초가 적용된다. 프로브가 1초 뒤에 실패로 처리해도 `/readyz`의 확인 작업은 서버에서 계속 실행되므로, 코드에 2초 제한을 두어 오래 남지 않게 했다.

FastAPI의 `async` 함수 안에서 오래 걸리는 계산을 실행하면 제한 시간을 늘려도 응답하지 못할 수 있다. 앞에서 본 임베딩 계산이 이 경우다. 계산은 별도 스레드로 옮겨 이벤트 루프가 다른 요청을 처리할 수 있게 한다.

```python
vectors = await asyncio.to_thread(model.encode, texts)
```

모델 계산은 대부분 GIL을 놓는 네이티브 코드에서 실행되므로 스레드로 옮기면 효과가 있다. 순수 파이썬 계산이라면 별도 프로세스로 옮긴다.

### 실패 횟수

위 설정에서 `readinessProbe`는 약 1분, `livenessProbe`는 약 3분 동안 이어서 실패해야 실패로 처리된다. 재시작은 진행 중인 작업까지 중단시키므로 `livenessProbe`를 더 길게 잡았다. 짧은 요청만 처리하는 `backend`는 기본값인 3회를 그대로 사용했다.

## 롤링 업데이트 설정하기

### 교체 순서

새 파드를 먼저 띄우고, 준비가 끝나면 기존 파드를 종료하도록 설정한다.

![새 파드가 시작해 프로브를 통과할 때까지 기존 파드가 요청을 처리하고, 새 파드가 준비된 뒤에 기존 파드를 종료하는 시간 순서](./images/eks-4-probe-rolling-update-2.svg)

`ai-agent`와 `cv`에는 다음과 같이 적었다.

```yaml
spec:
  replicas: 1
  strategy:
    type: RollingUpdate
    rollingUpdate:
      maxSurge: 1
      maxUnavailable: 0
```

`maxSurge`는 `replicas`보다 더 만들 수 있는 파드 수이고, `maxUnavailable`은 교체하는 동안 줄어도 되는 파드 수다. 위와 같이 설정하면 파드가 하나뿐이어도 서비스를 멈추지 않고 교체할 수 있다. `backend`와 `frontend`에는 적지 않았는데, 두 값의 기본값인 25%도 파드가 하나일 때는 1과 0으로 계산되어 같은 순서로 교체된다.

새 파드가 `readinessProbe`를 통과하지 못하면 기존 파드는 종료되지 않는다. 환경변수를 잘못 바꿔 `backend`의 새 파드가 [`CrashLoopBackOff`에 빠진 적](/posts/eks-11-troubleshooting/)이 있는데, 이때도 기존 파드가 계속 요청을 처리해 서비스는 멈추지 않았다.

### 교체하는 동안 늘어나는 자원

교체하는 동안에는 파드가 두 개이므로 CPU와 메모리도 두 배로 필요하다. 이때의 계산은 [ResourceQuota에 맞춰 requests와 limits 정하기](/posts/eks-3-requests-limits/)에서 다뤘다.

데이터베이스 연결도 두 배가 된다. 데이터베이스 계정 하나가 동시에 사용할 수 있는 연결은 50개이고, `backend`와 `ai-agent`가 이 계정을 함께 사용한다. 한도를 넘으면 `too many connections for role` 오류가 나면서 새 연결이 거절된다. SQLAlchemy는 기본 설정에서 파드 하나가 연결을 15개까지 열 수 있으므로 `backend`는 10개로 줄였다.

```python
create_async_engine(url, pool_pre_ping=True, pool_size=5, max_overflow=5)
```

`pool_size`는 계속 열어 두는 연결 수이고, `max_overflow`는 요청이 몰릴 때 더 열 수 있는 수다. 이렇게 하면 파드가 두 개가 되어도 `backend`의 연결은 20개를 넘지 않는다. `ai-agent`의 연결 풀도 10개이고, 초안을 만드는 동안 진행 상태를 저장하는 연결을 하나 더 사용한다. 두 서비스를 동시에 교체해도 최대 42개라 한도 안에 들어온다. 요청 하나가 연결을 오래 잡고 있으면 이 안에서도 연결이 부족해질 수 있는데, 이 경우는 [외부 응답을 기다리는 동안 DB 연결 반납하기](/posts/backend-8-db-connection/)에서 다룬다.

## 종료 과정 설정하기

기존 파드를 종료할 때 쿠버네티스는 먼저 [`SIGTERM`을 보낸다](https://kubernetes.io/docs/concepts/workloads/pods/pod-lifecycle/#pod-termination). 애플리케이션은 이 신호를 받고 하던 일을 마친 뒤 종료한다. `terminationGracePeriodSeconds` 안에 끝나지 않으면 `SIGKILL`로 강제 종료된다.

기본값은 30초다. 가장 오래 걸리는 작업보다 길게 잡아야 작업이 중간에 끊기지 않는다.

```yaml
spec:
  template:
    spec:
      terminationGracePeriodSeconds: 900
```

`backend`의 요청은 몇 초 안에 끝나므로 30초로 두었다. 작업 완료 알림을 보내느라 오래 열려 있는 [SSE 연결](/posts/realtime-1-sse/)은 종료 신호를 받으면 바로 닫는다. `ai-agent`는 가장 오래 걸리는 작업이 약 6분이라 여유를 두고 900초로 정했다. 900초를 항상 기다리는 것은 아니고, 작업이 끝나면 바로 종료된다.

유예 시간만 늘린다고 작업이 보호되는 것은 아니다. 애플리케이션도 신호를 처리해야 한다. `ai-agent`의 워커는 `SIGTERM`을 받으면 새 작업을 가져오지 않고 진행 중인 작업만 마친 뒤 종료한다.

신호가 애플리케이션까지 전달되도록 [이미지의 실행 명령](/posts/eks-docker-image/)은 배열로 적었다. 문자열로 적으면 셸을 거쳐 실행되어 신호가 전달되지 않을 수 있다. 다음은 `backend`의 실행 명령이다.

```dockerfile
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--no-access-log"]
```

## 교체 과정 확인하기

파드가 교체되는 동안 상태가 바뀌는 과정을 본다.

```bash
$ kubectl get pods -l app=backend -w
```

새 파드의 `READY`가 `1/1`이 된 뒤에 기존 파드가 `Terminating`으로 바뀌면 설정한 순서대로 교체되는 것이다. 교체가 끝났는지는 `kubectl rollout status`로 확인한다.

```bash
$ kubectl rollout status deployment/backend
```

## 정리

설정마다 기준으로 삼을 값이 다르다.

| 설정 | 정하는 기준 |
| --- | --- |
| `startupProbe` | 모델을 불러오는 것처럼 가장 오래 걸리는 시작 시간 |
| `readinessProbe` | 요청을 처리할 때 꼭 필요한 데이터베이스와 Redis |
| `livenessProbe` | 다시 시작하면 나아지는 문제만. 외부 의존성은 넣지 않음 |
| `terminationGracePeriodSeconds` | 가장 오래 걸리는 작업 시간 |
| `maxSurge` | 파드가 늘었을 때의 쿼터와 데이터베이스 연결 수 |

작업 도중에 재시작된다면 `livenessProbe`의 시간을 늘리기 전에 이벤트 루프를 막는 계산이 있는지 먼저 찾는다.

다음 글 [GitHub Actions와 ArgoCD로 GitOps 배포하기](/posts/eks-5-gitops-argocd/)에서는 코드를 합칠 때마다 이 교체가 자동으로 일어나게 한다.
