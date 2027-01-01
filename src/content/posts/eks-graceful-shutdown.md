---
title: "하던 작업을 마치고 파드 종료하기"
date: 2027-01-01T00:14:00+09:00
series: eks
description: "배포로 파드가 교체될 때 종료 신호를 애플리케이션까지 전달하고, 처리 중인 작업의 결과를 보고한 뒤 종료하게 만드는 방법."
---

[프로브와 롤링 업데이트 설정하기](/posts/eks-4-probe-rolling-update/)에서는 새 파드가 준비된 뒤에 기존 파드를 종료해, 요청을 받을 파드가 항상 있게 했다. 그런데 아키텍처 그림을 인식하는 `cv`를 배포하면 처리 중이던 작업이 사라졌다. 결과가 오지 않으니 API 서버인 `backend`는 [10분을 기다린 뒤 실패로 처리](/posts/backend-3-job-recovery/)했고, 사용자는 처음부터 다시 시도해야 했다.

이 글에서는 파드가 종료되는 순서를 살펴보고 작업이 끊기는 지점을 찾는다. 종료 신호를 애플리케이션까지 전달하고 하던 작업을 마친 뒤 종료하게 고친 다음, 작업 도중에 컨테이너를 종료해 확인한다.

## 파드가 종료되는 순서

쿠버네티스는 파드를 바로 끄지 않는다. 먼저 컨테이너에 [`SIGTERM`을 보내 종료한다고 알리고](https://kubernetes.io/docs/concepts/workloads/pods/pod-termination/), `terminationGracePeriodSeconds`에 적은 유예 시간만큼 기다린다. 그래도 남아 있으면 `SIGKILL`로 강제 종료한다.

![종료 신호를 받은 파드가 유예 시간 안에 작업을 마치면 바로 종료되고, 유예 시간이 지나도 끝나지 않으면 SIGKILL로 강제 종료되는 비교](./images/eks-graceful-shutdown-1.svg)

요청만 처리하는 서버는 하던 요청을 마치는 코드를 따로 만들지 않아도 된다. `uvicorn`은 `SIGTERM`을 받으면 새 연결을 받지 않고, 처리 중인 요청에 응답한 뒤 종료한다.

작업을 처리하는 서버는 다르다. `cv`는 [작업을 접수하면서 `202`로 먼저 응답](/posts/backend-2-async-job/)하고, 인식은 요청과 따로 실행되는 태스크가 큐에서 꺼내 처리한다. `uvicorn`은 요청에 딸린 작업까지만 기다리므로, 이 태스크가 작업 중이어도 종료를 진행한다. 요청과 분리된 작업은 애플리케이션이 직접 기다려야 한다.

하던 작업을 마치려면 다음 세 가지가 모두 맞아야 한다.

| 필요한 것 | 맞지 않을 때 |
| --- | --- |
| 종료 신호가 애플리케이션에 전달됨 | 종료 과정이 시작되지 않음 |
| 애플리케이션이 하던 작업을 기다림 | 신호를 받자마자 작업을 취소함 |
| 유예 시간이 작업보다 긺 | 작업하는 도중에 강제 종료됨 |

## 종료 신호 전달하기

### 실행 명령

`SIGTERM`은 컨테이너에서 가장 먼저 실행된 프로세스(PID 1)에 전달된다. [이미지의 실행 명령](/posts/eks-docker-image/)을 배열로 적으면 애플리케이션이 PID 1이 되어 신호를 바로 받는다.

```dockerfile
CMD ["python", "-m", "service"]
```

문자열로 적으면 셸이 PID 1이 되고 애플리케이션은 그 아래에서 실행되어, 신호가 전달되지 않을 수 있다.

### 신호를 가로채는 라이브러리

실행 명령을 배열로 적었는데도 `cv`는 신호를 받자마자 종료되었다. 로그의 마지막에는 애플리케이션이 남기지 않은 메시지가 있었다.

```text
FatalError: `Termination signal` is detected by the operating system.
  [SignalInfo: *** SIGTERM (@0x0) received by PID 1 ... ***]
```

글자를 인식하는 데 쓰는 PaddlePaddle이 남긴 것이다. 이 라이브러리는 문제가 생겼을 때 정보를 출력하려고 [자신의 신호 처리를 등록](https://www.paddlepaddle.org.cn/documentation/docs/en/api/paddle/disable_signal_handler_en.html)한다. 신호 하나에는 처리를 하나만 등록할 수 있어, 서버가 시작할 때 `uvicorn`이 등록한 종료 과정이 OCR 모델을 불러오면서 사라진다.

![uvicorn이 종료 과정을 등록한 뒤 OCR 모델을 불러오면서 Paddle의 처리로 바뀌면 SIGTERM을 받고 바로 종료되고, 종료 과정을 다시 등록하면 하던 작업을 마치고 종료되는 비교](./images/eks-graceful-shutdown-2.svg)

모델을 불러온 뒤에 `uvicorn`의 처리를 다시 등록한다.

```python
signal.signal(signal.SIGTERM, signal.getsignal(signal.SIGTERM))
```

같은 값을 읽어 다시 넣는 것처럼 보이지만 결과는 다르다. Paddle은 파이썬을 거치지 않고 운영체제에 등록된 처리를 바꾼다. 파이썬은 바뀐 것을 모르므로 `getsignal`은 여전히 `uvicorn`의 처리를 돌려주고, 이것을 등록하면 운영체제의 처리도 원래대로 돌아온다.

Paddle에는 자신의 처리를 해제하는 `paddle.disable_signal_handler()`도 있다. 하지만 이 함수만 호출하면 종료 과정이 돌아오지 않고, 아무 처리도 등록되지 않은 상태가 된다. 리눅스에서 [PID 1은 처리를 등록하지 않은 신호를 무시](https://man7.org/linux/man-pages/man7/pid_namespaces.7.html)하므로, 하던 작업이 없어도 유예 시간이 끝나 강제 종료될 때까지 파드가 남는다.

## 하던 작업만 마치기

신호가 도착했을 때 `cv`에는 처리 중인 작업과 순서를 기다리는 작업이 함께 있을 수 있다. 둘은 다르게 처리한다.

![기존 파드는 SIGTERM을 받으면 처리 중인 작업 1을 마치고 종료하며 기다리던 작업 2는 시작하지 않고, API 서버가 5분 뒤 작업 2를 새 파드로 다시 보내는 시간 순서](./images/eks-graceful-shutdown-3.svg)

처리 중인 작업은 끝까지 마치고 결과를 보고한다. 기다리던 작업은 시작하지 않는다. 시작하면 그만큼 종료가 늦어지고, 여러 개가 밀려 있으면 유예 시간을 넘긴다. API 서버에는 이 작업이 `queued`로 남아 있어 [5분 뒤 새 파드로 다시 보낸다](/posts/backend-3-job-recovery/).

### 큐에 끝을 알리기

`cv`는 접수한 작업을 메모리의 큐에 넣고 하나씩 처리한다. 처음에는 종료할 때 작업을 처리하는 태스크를 취소했다.

```python
async def stop(self) -> None:
    self.task.cancel()
```

이렇게 하면 인식 결과를 기다리던 태스크가 사라져 결과를 보고하지 못한다. 취소하는 대신 큐에 `None`을 넣어 더 처리할 작업이 없다고 알리고, 태스크가 스스로 끝나기를 기다린다.

```python
class Runner:
    def __init__(self, process) -> None:
        self.process = process  # 파일을 받아 인식하고 결과를 보고하는 함수
        self.queue: asyncio.Queue = asyncio.Queue()

    def start(self) -> None:
        self.task = asyncio.create_task(self.work())

    async def work(self) -> None:
        while (job := await self.queue.get()) is not None:
            try:
                await self.process(job)
            except Exception:
                log.exception("작업 처리 실패 %s", job)

    async def stop(self) -> None:
        while not self.queue.empty():
            self.queue.get_nowait()
        self.queue.put_nowait(None)
        await self.task
```

`stop`은 기다리던 작업을 큐에서 모두 빼고 `None`을 넣는다. `work`는 작업 하나를 완전히 끝낸 다음에 큐를 읽으므로, 처리 중인 작업이 있으면 결과까지 보고한 뒤에 `None`을 만나 끝난다. 처리 중인 작업이 없으면 바로 끝난다.

처리 중인지를 변수로 기록해 두고 그 값에 따라 취소할 수도 있다. 그러면 인식은 끝났지만 결과를 아직 보고하지 못한 순간처럼, 변수의 값과 실제 상태가 어긋나는 때까지 따져야 한다. 큐를 이용하면 이런 순간을 따로 다루지 않아도 된다.

### 서버가 종료될 때 기다리기

`uvicorn`은 종료할 때 `lifespan`의 `yield` 다음을 실행하고, 끝날 때까지 기다린다. 신호 처리를 다시 등록하는 코드도 모델을 불러온 바로 뒤에 둔다.

```python
@asynccontextmanager
async def lifespan(app: FastAPI):
    app.state.ocr = await asyncio.to_thread(load_ocr)
    signal.signal(signal.SIGTERM, signal.getsignal(signal.SIGTERM))
    app.state.runner = Runner(process)
    app.state.runner.start()
    yield
    await app.state.runner.stop()
```

작업을 마치는 동안에도 진행 상황은 계속 보고한다. 보고가 끊기면 API 서버가 멈춘 작업으로 보고 실패로 처리하기 때문이다. 위 코드에서는 생략했지만, 진행 상황을 보내는 태스크는 하던 작업이 끝난 다음에 취소한다.

`ai-agent`도 같은 원칙으로 종료한다. 다만 작업을 메모리가 아니라 데이터베이스에 저장하므로, 기다리던 작업은 API 서버가 다시 보내지 않아도 새 파드가 바로 가져가 처리한다.

## 유예 시간 정하기

유예 시간은 가장 오래 걸리는 일보다 길게 잡는다. 기본값은 30초라, 적지 않으면 그보다 긴 작업은 중간에 끊긴다.

| 서비스 | 처리하는 일 | 유예 시간 |
| --- | --- | --- |
| `backend` | 보통 몇 초 안에 끝나는 요청 | 30초 |
| `cv` | 보통 1분 안에 끝나는 아키텍처 그림 인식 | 300초 |
| `ai-agent` | 약 6분까지 걸리는 문서 등록 | 900초 |

`cv`의 Deployment에는 다음과 같이 적는다.

```yaml
spec:
  template:
    spec:
      terminationGracePeriodSeconds: 300
```

유예 시간은 기다리는 시간의 최댓값이다. 작업이 끝나면 바로 종료되므로, 보통 걸리는 시간보다 넉넉하게 잡아도 평소의 배포가 느려지지 않는다. 대신 종료 중인 파드도 끝날 때까지 [쿼터를 차지](/posts/eks-3-requests-limits/)하므로, 이어서 다시 배포할 때의 합계까지 계산해 둔다.

기다려도 끝나지 않는 연결도 있다. `backend`는 [완료 알림을 보내는 SSE 연결](/posts/realtime-1-sse/)을 오래 열어 두는데, 이 연결은 종료 신호를 받으면 바로 닫는다. 화면은 몇 초 뒤 새 파드에 다시 연결한다.

## 작업 도중에 종료해 확인하기

파드가 종료되는 과정은 컨테이너 하나로도 확인할 수 있다. `docker stop`도 `SIGTERM`을 보내고, `-t`에 적은 시간이 지나면 `SIGKILL`을 보낸다. 작업을 두 개 보낸 뒤 첫 번째 작업을 처리하는 동안 컨테이너를 종료한다.

```bash
$ docker stop -t 300 cv
$ docker logs --tail 4 cv
```

```console
INFO:     Shutting down
INFO:     Waiting for application shutdown.
INFO:     Application shutdown complete.
INFO:     Finished server process [1]
```

API 서버에서 첫 번째 작업의 상태가 `succeeded`이고 두 번째 작업은 `queued`로 남아 있으면 의도한 대로 종료된 것이다. 어떻게 끝났는지는 종료 코드로도 알 수 있다.

```console
$ docker inspect -f '{{.State.ExitCode}}' cv
0
```

| 종료 코드 | 뜻 | 확인할 것 |
| --- | --- | --- |
| `0` | 종료 과정을 마침 | - |
| `143` | `SIGTERM`을 받고 바로 종료됨 | 다른 라이브러리가 신호 처리를 바꾸었는지 |
| `137` | `SIGKILL`로 강제 종료됨 | 신호가 전달되었는지, 유예 시간이 작업보다 긴지 |

애플리케이션이 PID 1일 때의 값이다. PID 1이 아니면 `uvicorn`은 종료 과정을 마친 뒤에도 `143`으로 끝나므로, 로그에 `Application shutdown complete.`가 남았는지를 함께 본다.

배포한 뒤에는 `kubectl get pods -l app=cv -w`로 본다. 작업을 처리하던 기존 파드는 `Terminating`으로 남아 있다가 작업을 마치면 사라진다.

## 정리

배포할 때 작업이 끊기면 유예 시간부터 늘리기 쉽다. 하지만 신호가 전달되지 않거나 애플리케이션이 작업을 취소하고 있으면 시간을 늘려도 결과가 같으므로, 신호가 지나가는 순서대로 확인한다.

| 순서 | 확인할 것 |
| --- | --- |
| 신호 | 애플리케이션이 PID 1인지, 불러온 라이브러리가 신호 처리를 바꾸지 않는지 |
| 작업 | 처리 중인 작업은 결과까지 보고하고, 기다리던 작업은 다른 파드가 이어받는지 |
| 시간 | 유예 시간이 가장 오래 걸리는 작업보다 긴지 |

메모리가 부족해 강제 종료되거나 노드가 갑자기 꺼지면 신호를 받을 기회가 없다. 하던 작업을 마치고 종료하게 만들었더라도, 멈춘 작업을 찾아 [다시 실행하거나](/posts/realtime-2-redis-pubsub/) [실패로 바꾸는 처리](/posts/backend-3-job-recovery/)는 함께 있어야 한다.

다음 글 [GitHub Actions와 ArgoCD로 GitOps 배포하기](/posts/eks-5-gitops-argocd/)에서는 코드를 합칠 때마다 이 교체가 자동으로 일어나게 한다.
