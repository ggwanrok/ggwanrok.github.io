---
title: "배포한 서비스의 장애 원인 찾기"
date: 2026-12-30T17:11:00+09:00
series: eks
description: "파드 상태, 실행 중인 이미지, 응답, 로그, 입력을 차례로 확인해 배포 실패, 재시작, 413 오류의 원인을 찾는 방법."
---

[대시보드](/posts/eks-10-grafana/)에서는 서비스에 이상이 생긴 것을 알 수 있지만 원인까지 나오지는 않는다. 서비스가 동작하지 않을 때 화면에 보이는 증상은 비슷하지만 원인이 있는 위치는 다르다. 파드가 만들어지지 않았을 수도 있고, 요청이 애플리케이션까지 도착하지 않았을 수도 있다.

이 글에서는 파드 상태, 실행 중인 이미지, 응답, 로그, 입력을 차례로 확인하면서 원인을 찾는 방법을 다룬다.

## 확인 순서

사용자의 요청은 Ingress, Service, 애플리케이션, 데이터베이스를 차례로 지난다. 어느 단계에서 막혔는지에 따라 응답이 달라진다.

![브라우저의 요청이 Ingress, Service, 애플리케이션, 데이터베이스를 차례로 지나고, 단계마다 막혔을 때 보이는 응답이 다른 구조](./images/eks-11-troubleshooting-1.svg)

코드를 읽기 전에 다음 순서로 확인한다.

1. 파드가 정상적으로 떠 있는가
2. 최신 이미지가 실행되고 있는가
3. 요청이 애플리케이션까지 도착하고 올바른 응답이 돌아왔는가
4. 애플리케이션 로그에 오류가 있는가
5. 같은 입력을 넣으면 같은 결과가 나오는가

## 파드 상태 확인하기

먼저 파드 목록을 확인한다.

```bash
$ kubectl get pods
```

`STATUS`와 `RESTARTS`를 보면 어디부터 확인할지 정할 수 있다.

| 상태 | 원인 | 확인할 것 |
| --- | --- | --- |
| 새 파드가 목록에 없음 | 쿼터 초과 | ReplicaSet의 이벤트 |
| `Pending` | 배치할 노드가 없음 | 파드의 이벤트 |
| `ImagePullBackOff` | 이미지 이름이나 권한 문제 | 파드의 이벤트 |
| `CrashLoopBackOff` | 시작 직후 종료됨 | 이전 컨테이너의 로그 |
| `Running`, `READY`가 `0/1` | `readinessProbe` 실패 | 파드의 이벤트, 앱 로그 |

### 새 파드가 만들어지지 않을 때

파드가 없으면 `kubectl describe pod`로 조회할 대상도 없다. 이때는 파드를 만드는 ReplicaSet의 이벤트를 확인한다.

```bash
$ kubectl describe replicaset -l app=ai-agent
```

이벤트에 `exceeded quota`가 있으면 네임스페이스의 쿼터를 넘은 것이다. limits를 줄이거나 쿼터를 늘려야 한다. 배포 중 합계를 계산하는 방법은 [ResourceQuota에 맞춰 requests와 limits 정하기](/posts/eks-3-requests-limits/)에서 다뤘다.

### 파드가 Pending일 때

파드가 만들어졌지만 `Pending`에 머물러 있다면 파드의 이벤트를 확인한다.

```bash
$ kubectl describe pod -l app=ai-agent
```

`Insufficient cpu`나 `Insufficient memory`는 requests만큼 비어 있는 노드가 없다는 뜻이다. `exceeded quota`와 비슷해 보이지만 해결 방법이 다르다.

```text
exceeded quota
→ 네임스페이스에 정해진 합계를 넘었다.
→ limits를 줄이거나 쿼터를 늘린다.

Insufficient cpu
→ 쿼터는 남아 있지만 노드에 자리가 없다.
→ requests를 줄이거나 노드가 늘어날 때까지 기다린다.
```

공유 클러스터에서는 팀의 쿼터가 남아 있어도 다른 팀의 파드 때문에 노드에 자리가 없을 수 있다. 롤링 업데이트를 사용하면 새 파드가 `Pending`인 동안에도 기존 파드가 요청을 처리하므로 서비스는 멈추지 않는다.

이때 CI는 실패로 끝날 수 있다. `ai-agent`를 배포할 때 CI에 `exceeded its progress deadline` 오류가 나온 적이 있다. 노드를 더 늘릴 수 없는 상태라 새 파드가 15분 동안 배치되지 못했고, Deployment가 [기본으로 기다리는 10분](https://kubernetes.io/docs/concepts/workloads/controllers/deployment/#progress-deadline-seconds)을 넘긴 것이었다. 코드와 이미지에는 문제가 없었으므로 노드에 자리가 생기자 새 파드가 뜨고 교체도 끝났다. CI가 실패했을 때도 코드를 고치기 전에 새 파드의 이벤트를 먼저 확인한다.

### 컨테이너가 재시작될 때

`RESTARTS`가 늘었다면 이전 컨테이너가 종료된 이유를 확인한다. `kubectl describe pod`의 `Last State`와 이벤트에 나온다.

```text
Last State의 Reason이 OOMKilled
→ 메모리 limits를 넘어 종료되었다.

이벤트에 Liveness probe failed
→ 상태 확인에 응답하지 못해 재시작되었다.
```

두 경우는 해결 방법이 다르다. `OOMKilled`라면 메모리 사용량을 줄이거나 limits를 늘리고, 프로브가 실패했다면 애플리케이션이 응답하지 못한 이유를 찾는다. `ai-agent`가 초안을 만드는 도중에 재시작된 것은 프로브가 실패한 경우였고, 원인과 설정은 [프로브와 롤링 업데이트 설정하기](/posts/eks-4-probe-rolling-update/)에서 다뤘다.

재시작되기 전의 로그는 `--previous`로 확인한다.

```bash
$ kubectl logs deployment/ai-agent --previous
```

### 시작하자마자 종료될 때

`CrashLoopBackOff`는 컨테이너가 시작한 직후 종료되기를 반복하는 상태다. 설정이 잘못된 경우가 많고, 이유는 이전 컨테이너의 로그에 남는다. `backend`의 환경변수 이름을 바꿨을 때는 다음 오류가 나왔다.

```text
Value error, APP_ENV=prod 설정 오류: KNOWLEDGE_AGENT_URL 없음, DESIGN_AGENT_URL 없음
```

`backend`는 운영 환경에 필요한 환경변수가 없으면 시작하지 않도록 만들었다. 새 코드에서 두 변수를 `AI_AGENT_URL` 하나로 합치면서 매니페스트에서도 이전 이름을 지웠는데, 새 이미지를 배포하기 전에 매니페스트를 먼저 적용했다. 그때의 이미지는 아직 이전 이름을 찾고 있었으므로 새 파드가 시작하지 못했다. 새 이미지를 배포하자 정상적으로 시작했다.

이미지의 코드는 어떤 환경변수를 읽을지 정하고, Deployment는 그 값을 넣는다. 둘은 따로 배포되므로 환경변수를 바꾸기 전에 실행 중인 이미지가 그 이름을 읽는지 확인한다. 이름을 바꿀 때는 다음과 같이 나누면 이전 이미지와 새 이미지가 모두 시작할 수 있다.

```text
매니페스트에 새 이름 추가
    ↓
새 이름을 읽는 이미지 배포
    ↓
매니페스트에서 이전 이름 삭제
```

## 실행 중인 이미지 확인하기

파드가 정상인데 새 기능이 동작하지 않는다면 실행 중인 이미지를 확인한다.

```bash
$ kubectl get deployment \
    -o custom-columns='NAME:.metadata.name,IMAGE:.spec.template.spec.containers[0].image'
```

이미지 태그에 커밋 SHA를 넣어 두면 어느 코드가 실행되고 있는지 바로 알 수 있다.

서비스를 따로 배포하면 한쪽만 최신 버전일 수 있다. 새 화면에서 목록 대신 `Not Found`가 표시된 적이 있는데, `frontend`는 배포되었지만 `backend`는 CI가 실패해 이전 이미지로 실행되고 있었다. 새 화면이 호출하는 API가 이전 `backend`에는 없었던 것이다. 이런 경우에는 코드를 고치는 것이 아니라 실패한 CI를 먼저 확인해야 한다.

## 응답 확인하기

### 응답을 보낸 곳 구분하기

오류 응답은 Ingress가 보낼 수도 있고 애플리케이션이 보낼 수도 있다. 응답 본문을 보면 구분할 수 있다.

```bash
$ curl -i https://app.example.com/api/v1/generations
```

| 응답 | 보낸 곳 | 의미 |
| --- | --- | --- |
| 413, nginx의 HTML | Ingress | 요청 본문이 너무 큼 |
| 403, nginx의 HTML | Ingress | Ingress에 접속을 허용할 IP를 정해 두었고, 요청한 IP가 목록에 없음 |
| 502, nginx의 HTML | Ingress | 파드가 연결을 받지 못하거나 도중에 끊음 |
| 503, nginx의 HTML | Ingress | 준비된 파드가 없음. 데이터베이스나 Redis에 연결하지 못해 `readinessProbe`가 실패한 경우도 포함 |
| 504, nginx의 HTML | Ingress | 제한 시간 안에 응답이 오지 않음 |
| 400, 401, 403, 404, 413, JSON | `backend` | 애플리케이션이 요청을 거절함 |
| 500, 502, JSON | `backend` | 처리 중 오류가 나거나 AI 서버가 응답하지 못함 |
| 200, 화면의 HTML | `frontend` | API 경로가 Ingress 규칙에 없음 |

같은 상태 코드라도 본문에 따라 확인할 곳이 다르다. 502의 본문이 HTML이면 Ingress와 파드 사이, JSON이면 `backend`와 그 뒤의 서버 사이를 확인한다. nginx의 HTML로 돌아온 413과 503은 Ingress에서 끝난 요청이라 애플리케이션 로그에 남지 않는다.

### 업로드할 때 413이 나오는 경우

애플리케이션의 업로드 한도는 20MB인데, 그보다 작은 파일을 올려도 413이 돌아왔다. `backend`의 로그에는 요청이 남아 있지 않았다. 앞에서 막힌 것인지 확인하려고 크기만 다른 요청을 두 번 보냈다.

```bash
# 100KB
$ head -c 100000 /dev/zero | curl -s -o /dev/null -w '%{http_code}\n' \
    -X POST --data-binary @- https://app.example.com/api/v1/uploads
401

# 2MB
$ head -c 2000000 /dev/zero | curl -s -o /dev/null -w '%{http_code}\n' \
    -X POST --data-binary @- https://app.example.com/api/v1/uploads
413
```

![100KB 요청은 Ingress를 지나 backend에 도착해 401을 받고, 2MB 요청은 Ingress에서 막혀 413을 받는 비교](./images/eks-11-troubleshooting-2.svg)

100KB 요청은 401을 받았다. 로그인하지 않았기 때문에 `backend`가 거절한 것이므로 요청은 도착했다. 2MB 요청은 413을 받았으므로 `backend`에 도착하기 전에 막혔다. ingress-nginx는 요청 본문을 기본 1MB까지만 허용한다.

[Kustomize로 배포 구성하기](/posts/eks-2-kustomize/)의 Ingress에 있는 `proxy-body-size`가 이때 추가한 설정이다.

```yaml
metadata:
  annotations:
    nginx.ingress.kubernetes.io/proxy-body-size: "25m"
```

애플리케이션의 한도인 20MB보다 조금 크게 정했다. 이렇게 하면 20MB를 조금 넘는 파일은 `backend`까지 전달되어, nginx의 오류 화면 대신 업로드 한도를 알려 주는 메시지를 보여 줄 수 있다. 같은 명령을 다시 실행해 2MB 요청의 응답이 `413`에서 `400`으로 바뀌면 한도가 적용된 것이다. 로그인하지 않았는데도 `401`이 아니라 `400`이 나오는 것은 FastAPI가 로그인을 확인하는 의존성보다 본문을 먼저 읽기 때문이다. 이 명령은 본문을 일반 폼 데이터로 보내고, FastAPI는 폼 값 하나를 기본 1MB까지만 읽는다.

### PC에서는 되고 운영에서는 되지 않는 경우

원문 PDF가 PC에서 실행한 서비스에서는 열렸지만 운영에서는 열리지 않았다. 문제는 PDF 파일이 아니라 PDF를 화면에 그리는 스크립트에 있었다. 스크립트의 응답 헤더를 확인하면 JavaScript가 아닌 형식으로 나온다.

```console
$ curl -sI https://app.example.com/assets/pdf.worker.min-<해시>.mjs | grep -i content-type
content-type: application/octet-stream
```

브라우저는 JavaScript 형식이 아닌 [모듈 스크립트를 실행하지 않는다](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide/Modules). nginx의 기본 설정에는 `.js`의 형식만 있고 `.mjs`는 없으므로 `frontend`의 nginx 설정에 추가했다.

```nginx
location ~ ^/assets/.+\.mjs$ {
    types { application/javascript mjs; }
    try_files $uri =404;
    add_header Cache-Control "public, max-age=31536000, immutable";
}
```

`types`는 기본 형식 표 전체를 대신하므로 `server`가 아니라 `.mjs`만 받는 `location`에 적었다.

PC에서는 다른 nginx 설정 파일을 사용했고, 그 파일에는 같은 내용이 먼저 들어가 있어 문제가 드러나지 않았다. PC와 운영의 결과가 다르면 두 환경에서 서로 다른 설정 파일부터 비교한다.

`/assets`의 파일은 1년 동안 캐시되므로 서버를 고친 뒤에도 브라우저에는 이전 응답이 남아 있을 수 있다. `curl`의 응답은 바뀌었는데 화면이 그대로라면 브라우저의 캐시를 비우고 다시 연다.

## 로그 확인하기

### 요청 하나의 로그 찾기

`backend`는 요청마다 JSON 한 줄을 로그로 남긴다. 다음은 그중 일부 필드다.

```json
{"level":"INFO","msg":"request","request_id":"8f2c…","method":"GET","path":"/api/v1/generations","status":200,"duration_ms":41.2}
```

Ingress가 `/api`를 제거하고 넘기지만 uvicorn의 `root_path`를 `/api`로 설정해, 로그의 `path`에는 외부에서 요청한 주소가 그대로 남는다. `request_id`는 ingress-nginx가 요청마다 만들어 `X-Request-ID` 헤더로 넘겨주는 값이다. 오류 응답에도 이 값을 함께 넣으면 사용자가 본 오류의 로그를 바로 찾을 수 있다.

```bash
$ kubectl logs deployment/backend --since=1h | grep '8f2c'
```

비밀번호, 쿠키, 토큰은 로그에 남기지 않는다. 프로브 요청도 제외해야 사용자가 보낸 요청을 찾기 쉽다. 이런 로그를 남기는 방법은 [요청마다 ID를 붙여 로그로 따라가기](/posts/backend-9-request-log/)에서 다룬다.

### 많이 발생한 로그 찾기

특정 요청이 아니라 서비스 전체가 느리다면 어떤 로그가 많이 발생했는지 센다.

```bash
$ kubectl logs deployment/backend --since=10m \
    | jq -rR 'fromjson? | .msg' | sort | uniq -c | sort -rn | head
```

`jq`로 JSON에서 메시지만 꺼내고, `sort`와 `uniq -c`로 같은 메시지의 개수를 센다. `fromjson?`은 JSON이 아닌 줄을 건너뛴다.

목록 조회가 느려졌을 때 이렇게 로그를 세어 실시간 알림 연결이 10분 동안 395번 종료된 것을 찾았다. 오류 로그에는 데이터베이스 연결이 부족하다고 나왔지만, 실제 원인은 반복되는 재연결이었다. 자세한 과정은 [SSE 재연결이 반복되는 문제 해결하기](/posts/realtime-3-reconnect-storm/)에서 다룬다.

### 이벤트와 로그의 보관 기간

이벤트는 [기본 설정에서 한 시간](https://kubernetes.io/docs/reference/command-line-tools-reference/kube-apiserver/) 동안만 남는다. `kubectl logs`도 파드가 새로 만들어지면 이전 파드의 로그를 보여 주지 않는다. 다시 배포하거나 파드를 지우기 전에 필요한 내용을 파일로 저장해 둔다.

```bash
$ kubectl get events --sort-by=.lastTimestamp > events.txt
$ kubectl logs deployment/backend --since=1h > backend.log
```

## 같은 입력으로 결과 비교하기

파드와 응답, 로그가 모두 정상인데 결과만 예상과 다를 수도 있다. 아키텍처 그림을 인식하는 `cv`가 잘 동작하지 않는다는 의견을 받았을 때는 세 가지를 차례로 확인했다.

```text
연결
→ 작업 요청과 결과 보고가 모두 성공했다.

코드
→ 같은 코드로 만든 이미지를 PC에서 실행해 시험용 파일을 넣자 예상한 결과가 나왔다.

입력
→ 운영에 올린 파일을 PC에서 실행한 이미지에 넣자 운영과 같은 결과가 나왔다.
```

운영에 올린 파일은 시험용 파일과 이름만 같고 내용이 달랐다. 인식한 구성요소가 시험용 파일에서는 54개, 운영에 올린 파일에서는 230개였다. 코드를 그대로 두고 파일만 바꿔 비교했으므로 원인이 입력에 있다는 것을 알 수 있었다.

## 정리

증상을 보면 어느 절부터 시작할지 정할 수 있다.

| 증상 | 시작할 곳 |
| --- | --- |
| 배포가 실패함 | 새 파드의 상태와 이벤트 |
| 새 기능만 동작하지 않음 | 서비스마다 실행 중인 이미지 태그 |
| 특정 요청만 실패함 | 응답 본문이 HTML인지 JSON인지 |
| 서비스 전체가 느림 | 최근 10분 동안 가장 많이 남은 로그 |
| 오류 없이 결과만 다름 | 운영에 올린 것과 같은 입력 |

코드를 고치기 전에 요청이 어디까지 도착했는지 확인하면, 설정이나 배포에서 생긴 문제를 코드에서 찾느라 시간을 쓰지 않는다.

이 서비스의 백엔드를 어떻게 나누고 구성했는지는 [모듈형 모놀리스로 백엔드 구성하기](/posts/backend-1-modular-monolith/)부터 다룬다.
