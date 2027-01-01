---
title: "SSE로 작업 완료 알림 보내기"
date: 2026-12-30T17:12:00+09:00
series: realtime
description: "SSE의 동작 방식과 FastAPI, EventSource로 작업 완료 알림을 구현하고 연결을 유지하는 방법."
---

제안요청서를 분석해 아키텍처 초안을 만드는 아키피디아(ArchiPedia)에서는 초안 하나를 만드는 데 몇 분이 걸린다. 사용자가 그동안 다른 화면을 보고 있어도 작업이 끝나면 알려 줘야 한다. 그런데 HTTP에서는 클라이언트가 요청해야 서버가 응답할 수 있어, 서버가 먼저 화면에 알릴 방법이 필요하다.

이 글에서는 SSE(Server-Sent Events)의 동작 방식을 살펴보고, FastAPI와 `EventSource`로 작업 완료 알림을 구현한 뒤 연결을 유지하는 설정까지 다룬다. 초안은 별도의 AI 서버가 만들며, 알림이 도착하기까지의 순서는 다음과 같다.

```text
브라우저가 API 서버에 초안 생성 요청
    ↓
API 서버가 AI 서버에 작업 전달
    ↓
AI 서버가 작업을 마치고 API 서버에 결과 보고
    ↓
API 서버가 브라우저에 완료 알림 전송
```

이 글에서 구현하는 것은 마지막 단계다. 아래의 서버는 모두 API 서버를 가리킨다. 이 서비스를 EKS에 배포하고 운영한 과정은 [네임스페이스 권한으로 EKS 배포 환경 준비하기](/posts/eks-1-namespace-permission/)부터 다룬다. 그 글들에서는 API 서버를 `backend`, AI 서버를 `ai-agent`라고 부른다.

## 서버에서 화면으로 알리는 방법

서버의 변경을 화면에 전달하는 방법은 크게 세 가지다.

| 방법 | 동작 | 특징 |
| --- | --- | --- |
| 폴링 | 화면이 일정한 간격으로 조회 | 구현이 단순하지만 바뀐 것이 없어도 요청이 발생함 |
| SSE | 서버가 응답을 끝내지 않고 이어서 전송 | 서버에서 화면으로만 보낼 수 있음 |
| WebSocket | 연결 하나로 양쪽이 주고받음 | 양방향이 가능하지만 재연결을 직접 구현해야 함 |

작업 완료 알림은 서버에서 화면으로만 보내면 된다. 화면에서 서버로 보내는 요청은 기존 API를 사용하면 되므로 SSE를 선택했다. 채팅처럼 화면에서도 메시지를 자주 보내야 한다면 WebSocket이 적합하다.

## SSE의 동작 방식

SSE는 끝나지 않는 HTTP 응답이다. 서버는 `Content-Type: text/event-stream`으로 응답을 시작하고, 알릴 내용이 생길 때마다 본문에 이어서 쓴다.

![브라우저가 GET /v1/stream으로 연결하면 서버가 응답을 끝내지 않고 ready 이벤트, 연결 유지 신호, job.finished 이벤트를 차례로 보내는 순서](./images/realtime-1-sse-1.svg)

### 메시지 형식

메시지는 `이름: 값` 형태의 줄로 이루어진다. 빈 줄이 나오면 메시지 하나가 끝난 것이다.

```console
event: ready
data: {}
retry: 3000

id: 10170f01-2fb2-4dc2-9cb5-c95ddd991511
event: job.finished
data: {"event_id": "10170f01-...", "type": "job.finished", "payload": {"job_id": "3f2a91c4-...", "generation_id": "b7d05e18-...", "status": "succeeded"}, ...}

: hb

```

```text
event
→ 이벤트의 이름

data
→ 전달할 내용. 문자열만 보낼 수 있어 JSON을 문자열로 바꿔 넣는다.

id
→ 이벤트의 식별자

retry
→ 연결이 끊겼을 때 다시 연결할 때까지 기다릴 시간(ms)
```

`:`로 시작하는 줄은 주석이다. 브라우저는 무시하지만 연결을 유지하는 데 쓸 수 있다.

### EventSource

브라우저에서는 `EventSource`로 SSE에 연결한다.

```ts
const source = new EventSource('/api/v1/stream');

source.addEventListener('job.finished', (e) => {
  const event = JSON.parse(e.data);
  console.log(event.payload.job_id, event.payload.status);
});
```

`EventSource`는 연결이 끊기면 `retry`에 적힌 시간이 지난 뒤 자동으로 다시 연결한다. 서버가 응답을 정상적으로 끝낸 경우에도 [다시 연결한다](https://html.spec.whatwg.org/multipage/server-sent-events.html). 재연결을 멈추려면 화면에서 `source.close()`를 호출하거나 서버가 200이 아닌 상태 코드로 응답해야 한다.

`EventSource`에는 요청 헤더를 추가할 수 없으므로 `Authorization` 헤더로 토큰을 보낼 수 없다. 여기서는 다른 API와 같은 세션 쿠키로 인증했다. 화면과 API의 도메인이 같으면 쿠키는 자동으로 전송된다.

## 서버 구현하기

### 연결 보관

작업이 끝났을 때 알림을 보내려면 어떤 사용자가 연결되어 있는지 알아야 한다. 연결 하나를 `Connection`으로 만들고, 사용자 ID마다 연결 목록을 보관하는 `Hub`를 둔다.

![Hub가 사용자마다 연결 목록을 보관하고, deliver가 사용자 1의 연결마다 있는 큐에 알림을 넣으면 각 연결이 자기 탭으로 전송하는 구조](./images/realtime-1-sse-2.svg)

```python
class Connection:
    def __init__(self, user_id: UUID):
        self.user_id = user_id
        self.queue = asyncio.Queue(maxsize=100)


class Hub:
    def __init__(self):
        self._connections: dict[UUID, list[Connection]] = {}

    def add(self, user_id: UUID) -> Connection:
        conn = Connection(user_id)
        self._connections.setdefault(user_id, []).append(conn)
        return conn

    def remove(self, conn: Connection) -> None:
        conns = self._connections.get(conn.user_id, [])
        if conn in conns:
            conns.remove(conn)
        if not conns:
            self._connections.pop(conn.user_id, None)

    def deliver(self, user_id: UUID, event: dict) -> None:
        for conn in self._connections.get(user_id, []):
            conn.queue.put_nowait(event)
```

한 사용자가 탭을 여러 개 열 수 있으므로 사용자마다 연결을 목록으로 보관한다. 연결마다 큐가 하나씩 있고, `deliver`는 큐에 알림을 넣기만 한다. 실제 전송은 각 연결이 맡으므로 느린 연결 하나 때문에 다른 연결이 늦어지지 않는다. 큐가 가득 찼을 때의 처리는 [다음 글](/posts/realtime-2-redis-pubsub/)에서 추가한다.

### 스트림 응답

`sse-starlette`의 `EventSourceResponse`는 비동기 제너레이터가 내보내는 값을 SSE 형식으로 바꿔 전송한다.

```python
from sse_starlette import EventSourceResponse, ServerSentEvent

app = FastAPI()
hub = Hub()


async def events(conn: Connection):
    try:
        yield ServerSentEvent(event="ready", data="{}", retry=3000)
        while True:
            event = await conn.queue.get()
            yield ServerSentEvent(
                id=event["event_id"],
                event=event["type"],
                data=json.dumps(event, ensure_ascii=False),
            )
    finally:
        hub.remove(conn)


@app.get("/v1/stream")
async def stream(user: CurrentUserDep):
    conn = hub.add(user.id)
    return EventSourceResponse(
        events(conn),
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
        ping=20,
        ping_message_factory=lambda: ServerSentEvent(comment="hb"),
    )
```

`CurrentUserDep`은 [세션 쿠키로 로그인한 사용자를 확인](/posts/backend-6-session-login/)하는 의존성이다. 연결되면 먼저 `ready` 이벤트를 보내고, 이후에는 큐에 알림이 들어올 때까지 기다린다. `await conn.queue.get()`으로 기다리는 동안 이벤트 루프는 다른 요청을 처리하므로 연결마다 스레드를 차지하지 않는다. 화면이 호출하는 `/api/v1/stream`은 [Ingress에서 `/api`가 제거](/posts/eks-2-kustomize/)되어 서버의 `/v1/stream`으로 전달된다.

`finally`는 사용자가 탭을 닫아 연결이 끊겼을 때도 실행된다. 여기서 연결을 제거하지 않으면 끊긴 연결이 목록에 계속 쌓인다.

Spring MVC에서는 컨트롤러가 `SseEmitter`를 반환하는 방식이 이와 같다. 끊긴 연결은 `onCompletion`과 `onTimeout`에서 제거한다.

### 알림 보내기

AI 서버가 결과를 보고하면 저장한 뒤 `deliver`를 호출한다.

```python
async def finish_job(job_id: UUID, result: dict) -> None:
    job = await save_result(job_id, result)
    hub.deliver(job.requested_by, {
        "event_id": str(uuid.uuid4()),
        "type": "job.finished",
        "occurred_at": datetime.now(UTC).isoformat(),
        "payload": {
            "job_id": str(job.id),
            "generation_id": str(job.generation_id),
            "status": job.status,
        },
    })
```

`deliver`가 사용자의 연결마다 있는 큐에 알림을 넣으면, 기다리고 있던 `events`가 이를 꺼내 브라우저로 보낸다. 결과를 먼저 저장하는 이유는 화면이 알림을 받자마자 결과를 조회하기 때문이다. 작업의 단계가 바뀔 때도 같은 방법으로 `job.progress`를 보내고, 화면은 여기에 담긴 단계로 진행 표시를 바꾼다. 아래에서는 완료 알림만 다룬다.

`curl`로 연결해 두면 이벤트가 이어서 출력된다. `-N`은 출력을 모아 두지 않고 바로 보여 주는 옵션이다.

```bash
$ curl -N --cookie "session=<세션 값>" https://app.example.com/api/v1/stream
```

## 화면 구현하기

### 알림을 받고 다시 조회하기

알림에는 변경된 데이터 전체가 아니라 무엇이 바뀌었는지만 담는다.

```json
{
  "event_id": "7d1e2f3a-...",
  "type": "job.finished",
  "occurred_at": "2026-11-09T10:00:00.482913+00:00",
  "payload": { "job_id": "3f2a91c4-...", "generation_id": "b7d05e18-...", "status": "succeeded" }
}
```

`generation_id`는 작업이 만든 초안의 ID다. 화면은 알림을 받으면 이 ID로 API를 호출해 최신 데이터를 조회한다.

```text
job.finished 수신
    ↓
API로 대상 조회
    ↓
화면 갱신
```

화면에 표시하는 값을 항상 API에서 가져오면 알림이 중복되거나 순서가 바뀌어도 결과가 같다.

다른 화면을 보고 있는 사용자에게는 어떤 초안이 끝났는지도 알려 준다.

```ts
async function onJobFinished(e: MessageEvent) {
  const { generation_id, status } = JSON.parse(e.data).payload;
  refetchVisibleData();
  const item = await api<Generation>(`/v1/generations/${generation_id}`);
  if (location.pathname === `/generations/${generation_id}`) return;
  showToast(item.name ?? item.rfp.filename, status === 'failed' ? '초안 생성 실패' : '초안 생성 완료');
}

source.addEventListener('job.finished', onJobFinished);
```

`api`는 주소 앞에 `/api`를 붙여 호출하는 공통 함수다. `refetchVisibleData`는 화면에 표시하고 있는 데이터를 모두 다시 조회하는 함수이고, `showToast`는 화면 구석에 알림을 띄우는 함수다. 그 초안을 보고 있으면 화면이 바로 바뀌므로 알림은 띄우지 않는다.

### 놓친 알림 처리하기

연결이 끊긴 몇 초 동안 발생한 알림은 받지 못한다. 그래서 다시 연결되었을 때 보고 있던 데이터를 한 번 더 조회한다. 서버가 연결 직후 보내는 `ready` 이벤트를 이 신호로 사용한다.

```ts
source.addEventListener('ready', () => {
  refetchVisibleData();
});
```

작업이 진행 중인 화면은 알림과 별개로 4초마다 상태를 조회한다. 알림을 받지 못해도 보고 있는 작업의 결과는 표시된다. 작업이 끝나면 조회도 멈추고, 다른 화면을 보고 있을 때 완료를 알리는 일은 SSE가 맡는다.

채팅 메시지처럼 하나도 빠지면 안 되는 데이터라면 이 방법으로는 부족하다. 이때는 서버에 지난 이벤트를 저장해 두고, 브라우저가 재연결할 때 보내는 `Last-Event-ID` 헤더를 이용해 놓친 이벤트부터 다시 보낸다.

## 연결 유지하기

### 연결 유지 신호

알림이 없으면 연결에 아무 데이터도 흐르지 않는다. 중간에 있는 프록시는 일정 시간 동안 데이터가 없는 연결을 끊는다. 이를 막기 위해 `ping=20`으로 20초마다 주석 줄(`: hb`)을 보낸다.

이 신호는 끊긴 연결을 찾는 데에도 쓰인다. 노트북을 덮거나 네트워크가 바뀌면 서버는 연결이 끊긴 것을 바로 알지 못한다. 주기적으로 데이터를 보내면 전송에 실패하면서 끊긴 것을 알게 된다.

### Ingress 설정

[Kustomize로 배포 구성하기](/posts/eks-2-kustomize/)에서 만든 `api` Ingress에 다음 어노테이션을 추가한다.

```yaml
metadata:
  annotations:
    nginx.ingress.kubernetes.io/proxy-read-timeout: "3600"
    nginx.ingress.kubernetes.io/proxy-send-timeout: "3600"
    nginx.ingress.kubernetes.io/proxy-buffering: "off"
```

`proxy-read-timeout`은 서버에서 다음 데이터가 올 때까지 기다리는 시간이다. 기본값은 60초라 20초마다 신호를 보내면 평소에는 끊기지 않지만, 서버가 바빠 신호가 늦어질 때를 대비해 1시간으로 늘렸다. `proxy-send-timeout`은 반대로 서버에 요청을 보낼 때의 제한 시간으로, 같은 값을 적었다.

`proxy-buffering`이 켜져 있으면 nginx가 응답을 모았다가 한꺼번에 보내므로 알림이 늦게 도착한다. ingress-nginx의 기본값은 `off`지만 클러스터의 공통 설정에서 켜져 있을 수 있어 직접 적었다. 서버의 응답에 넣은 `X-Accel-Buffering: no` 헤더도 nginx에 버퍼링하지 말라고 알리는 값이다.

브라우저와 Ingress 사이에는 HTTP/2를 사용한다. HTTP/1.1에서는 브라우저가 도메인 하나에 여는 연결이 6개로 제한되는데, SSE는 연결을 계속 차지한다. 탭을 여섯 개 열면 어느 탭에서도 API 요청을 보내지 못한다. HTTP/2는 연결 하나로 여러 요청을 함께 처리하고, 한 번에 처리할 수 있는 요청도 ingress-nginx에서 [기본 128개](https://kubernetes.github.io/ingress-nginx/user-guide/nginx-configuration/configmap/)라 여유가 있다. ingress-nginx는 TLS를 적용하면 기본으로 HTTP/2를 사용한다.

### 다시 연결하기

[배포로 서버가 종료](/posts/eks-graceful-shutdown/)되면 `sse-starlette`가 열려 있는 스트림을 닫고, 브라우저는 3초 뒤 새 서버로 다시 연결한다. 이렇게 연결이 끊긴 경우에는 `EventSource`가 알아서 다시 연결한다.

하지만 다시 연결하는 요청에 200이 아닌 응답이 오면 `EventSource`는 완전히 닫히고 더 시도하지 않는다. 자주 만나는 응답은 두 가지이고, 화면이 할 일이 서로 다르다.

| 응답 | 응답하는 때 | 화면이 할 일 |
| --- | --- | --- |
| `401` | 로그인이 만료되어 서버가 거절할 때 | 로그인 화면으로 이동 |
| `502`, `503` | 서버가 다시 시작하는 동안 Ingress가 대신 응답할 때 | 잠시 뒤 다시 연결 |

`onerror`로는 상태 코드를 알 수 없다. 그래서 로그인한 사용자를 다시 조회해 로그인이 만료되었는지 확인하고, `EventSource`가 닫혔으면 시간을 두고 새로 만든다.

```ts
const RETRY_MS = 3000;
const RETRY_MAX_MS = 30_000;

let source: EventSource | null = null;
let retryTimer: ReturnType<typeof setTimeout> | undefined;
let failures = 0;

function connect() {
  const opened = new EventSource('/api/v1/stream');
  source = opened;
  opened.addEventListener('ready', () => {
    failures = 0;
    refetchVisibleData();
  });
  opened.addEventListener('job.finished', onJobFinished);

  opened.onerror = () => {
    recheckAuth().catch(() => {});
    if (opened.readyState !== EventSource.CLOSED) return;
    const wait = Math.min(RETRY_MS * 2 ** failures++, RETRY_MAX_MS);
    retryTimer = setTimeout(connect, wait * (0.5 + Math.random() / 2));
  };
}

function disconnect() {
  clearTimeout(retryTimer);
  source?.close();
}

async function recheckAuth() {
  auth.user = await api<User>('/auth/me');
}
```

`readyState`가 `CLOSED`가 아니면 `EventSource`가 스스로 다시 연결하는 중이므로 그대로 둔다. 닫혔을 때는 3초에서 시작해 실패할 때마다 간격을 두 배로 늘리고, 30초를 넘기지 않는다. 서버가 멈춘 동안 같은 간격으로 계속 요청하지 않기 위해서다. 여기에 0.5에서 1 사이의 임의의 값을 곱해, 열려 있는 탭들이 같은 순간에 한꺼번에 연결하지 않게 한다. `ready`를 받으면 간격을 처음으로 되돌린다.

`api`는 응답이 `401`이면 로그인 화면으로 이동한다. 이때와 로그아웃할 때는 `disconnect`를 호출해 예약해 둔 재연결까지 취소한다.

## 정리

구현하기 전에 세 가지를 정하고, 배포하기 전에 두 가지를 확인한다.

- 방향: 화면이 서버로 메시지를 자주 보내지 않으면 SSE로 충분하다.
- 내용: 알림에는 다시 조회할 ID만 담는다. 그래야 알림이 빠져도 조회 한 번으로 맞출 수 있다.
- 유실: 한 건도 빠지면 안 되면 지난 이벤트를 저장하고 `Last-Event-ID`를 쓴다.
- 프록시: 연결 유지 신호의 간격이 앞에 있는 모든 프록시의 제한 시간보다 짧은지, 버퍼링이 꺼져 있는지 확인한다.
- 재연결: 서버를 다시 시작하는 동안 `502`를 받아도 화면이 다시 연결하는지 확인한다.

연결을 서버의 메모리에 보관했으므로 서버가 두 대가 되면 알림이 닿지 않는 사용자가 생긴다. 다음 글 [Redis Pub/Sub으로 여러 서버에 알림 보내기](/posts/realtime-2-redis-pubsub/)에서는 이 문제를 해결한다.
