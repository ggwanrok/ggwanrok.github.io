---
title: "SSE 재연결이 반복되는 문제 해결하기"
date: 2026-12-30T17:14:00+09:00
series: realtime
description: "사용자당 SSE 연결 수 제한과 EventSource의 자동 재연결 때문에 목록 조회가 느려진 원인과 해결 방법."
---

SSE로 알림을 보내는 서비스에서 목록 조회가 최대 30초까지 느려지고 일부 요청이 502로 실패했다. 로그에는 데이터베이스 연결이 부족하다는 오류가 있었지만, 실제 원인은 SSE의 재연결이 끝없이 반복되는 것이었다.

서버가 연결을 닫는 이유를 화면에 알려 재연결을 멈추게 하는 방법으로 해결했다. 이 글에서는 원인을 찾은 과정과 해결 방법을 다루고, 수정 전후에 연결이 닫힌 횟수를 비교한다. SSE와 `EventSource`의 동작은 [SSE로 작업 완료 알림 보내기](/posts/realtime-1-sse/)에서 다뤘다.

## 기존 구조

화면은 API 서버인 `backend`에 요청하고 SSE도 `backend`에 연결한다. `backend`는 문서 목록처럼 AI 서버가 관리하는 데이터를 AI 서버의 API로 조회해 돌려준다.

사용자가 탭을 계속 열면 SSE 연결도 계속 늘어난다. 이를 막기 위해 사용자마다 연결을 5개까지만 허용하고, 새 연결이 들어와 5개를 넘으면 가장 오래된 연결을 닫았다. 새 연결을 거절하지 않은 것은 방금 연 탭이 사용자가 보고 있는 화면일 가능성이 크기 때문이다.

```python
MAX_CONNECTIONS_PER_USER = 5

def add(self, user_id: UUID) -> Connection:
    conn = Connection(user_id)
    conns = self._connections.setdefault(user_id, [])
    conns.append(conn)
    while len(conns) > MAX_CONNECTIONS_PER_USER:
        self._close(conns[0], "사용자당 연결 수 초과로 가장 오래된 연결을 닫음")
    return conn
```

화면은 연결이 끊기면 3초 뒤 다시 연결한다. 연결될 때마다 서버가 `ready` 이벤트를 보내고, 화면은 이를 받아 표시하고 있는 데이터를 다시 조회한다. 연결이 끊긴 동안 놓친 변경을 반영하기 위해서다.

## 문제 상황

목록 조회의 응답 시간은 중앙값이 7초, 최댓값이 30초였고 502 응답이 17건 있었다. AI 서버의 로그에는 데이터베이스 연결을 얻지 못했다는 오류가 남아 있었다.

오류만 보면 연결 풀의 크기를 늘리면 될 것 같다. 하지만 접속한 사용자는 몇 명뿐이었다. 적은 사용자가 최대 10개인 연결 풀을 모두 쓰고 있다면, 연결이 부족한 것보다 요청이 지나치게 많은 것을 먼저 의심해야 한다.

## 원인 찾기

### 많이 발생한 로그

10분 동안 `backend`에 어떤 로그가 많이 남았는지 세었다. 명령에 대한 설명은 [배포한 서비스의 장애 원인 찾기](/posts/eks-11-troubleshooting/)에 있다.

```bash
$ kubectl logs deployment/backend --since=10m \
    | jq -rR 'fromjson? | .msg' | sort | uniq -c | sort -rn | head
```

"사용자당 연결 수 초과로 가장 오래된 연결을 닫음"이라는 로그가 395번 있었고, 모두 같은 사용자였다. 여러 사람이 공용 계정 하나로 로그인해 화면을 열어 두었기 때문에, 서버는 한 사용자가 탭을 여러 개 연 것으로 처리하고 있었다.

### 재연결이 반복되는 과정

연결 수 제한과 자동 재연결은 각각 보면 문제가 없다. 하지만 함께 동작하면 연결을 끊고 다시 맺는 과정이 끝없이 반복된다.

![탭 6이 연결하면 탭 1이 종료되고, 탭 1이 3초 뒤 다시 연결하면 탭 2가 종료되는 과정이 반복되며 연결할 때마다 목록을 다시 조회하는 구조](./images/realtime-3-reconnect-storm-1.svg)

1. 여섯 번째 탭이 연결하면 서버가 가장 오래된 탭 1의 연결을 닫는다.
2. 탭 1은 네트워크가 끊긴 것으로 보고 3초 뒤 다시 연결한다.
3. 연결이 다시 6개가 되어 서버가 탭 2의 연결을 닫는다.
4. 탭 2도 3초 뒤 다시 연결하고, 이번에는 탭 3의 연결이 닫힌다.

제한을 넘긴 탭이 하나면 3초마다 한 번씩 연결이 닫힌다. 10분이면 약 200번이고, 탭이 7개라면 두 배인 약 400번이다. 로그에서 센 395번과 비슷하다.

```text
10분 동안의 종료 횟수 = 600초 ÷ 3초 × 제한을 넘긴 탭의 수
```

### 목록 조회가 느려진 이유

다시 연결된 탭은 `ready` 이벤트를 받고 화면에 열려 있는 데이터를 모두 다시 조회한다. 이때 요청이 한 번만 나가는 것은 아니었다. 예를 들어 결과 화면은 문서 목록을 50개씩 나눠 모두 조회했으므로, 문서가 300개면 재연결 한 번에 목록 요청만 여섯 번이 나갔다.

이 요청은 모두 AI 서버의 데이터베이스 조회로 이어진다. AI 서버의 연결 풀은 최대 10개라 재연결이 이어지는 동안 모두 사용되었다. 연결을 얻지 못한 요청이 기다리면서 응답은 더 느려지고, 제한 시간을 넘긴 요청은 502로 끝났다.

```text
연결 수 초과로 연결 종료
    ↓
3초 뒤 자동 재연결
    ↓
ready 이벤트를 받고 화면의 데이터를 모두 조회
    ↓
AI 서버의 데이터베이스 연결을 모두 사용
    ↓
목록 응답 지연, 502
```

데이터베이스 연결이 부족한 것은 원인이 아니라 결과였다. 연결 풀을 늘려도 재연결은 멈추지 않는다. 열려 있던 탭을 닫자 종료 로그도 멈췄다.

## 해결하기

### 연결 수 제한 늘리기

먼저 코드에 고정되어 있던 제한을 환경변수로 옮기고 기본값을 20으로 늘렸다.

```python
notify_max_connections_per_user: int = Field(default=20, ge=1)
```

제한을 늘리면 탭을 20개까지 열어도 연결이 닫히지 않는다. 하지만 21번째 탭이 열리면 재연결이 다시 반복된다. 근본적으로 해결하려면 제한을 넘겨 닫힌 탭이 곧바로 다시 연결하지 않아야 한다.

### 종료 이유 전달하기

`EventSource`는 네트워크가 끊긴 것과 서버가 연결을 닫은 것을 구분하지 못한다. 그래서 연결을 닫기 직전에 이유를 담은 `closed` 이벤트를 보내도록 했다.

```console
event: closed
data: {"reason": "connection-limit"}

```

기존에는 [연결을 닫을 때 큐에 `None`을 넣어](/posts/realtime-2-redis-pubsub/) 스트림을 끝냈다. 이제는 닫는 이유가 있으면 `None` 대신 이유를 넣는다.

```python
def _close(self, conn: Connection, message: str, reason: str | None = None) -> None:
    log.info(message, extra={"fields": {"user_id": str(conn.user_id)}})
    self.remove(conn)
    while not conn.queue.empty():
        conn.queue.get_nowait()
    conn.queue.put_nowait(reason)
```

연결 수를 넘겨 닫을 때만 이유를 전달한다.

```python
self._close(
    conns[0],
    "사용자당 연결 수 초과로 가장 오래된 연결을 닫음",
    reason="connection-limit",
)
```

스트림을 보내는 쪽에서는 큐에서 꺼낸 값이 알림이 아니면 응답을 끝낸다. 이때 이유가 있으면 `closed` 이벤트를 먼저 보낸다.

```python
event = await conn.queue.get()
if not isinstance(event, dict):
    if event:
        yield ServerSentEvent(event="closed", data=json.dumps({"reason": event}))
    return
```

### 화면에서 재연결 멈추기

화면은 `closed` 이벤트를 받으면 `EventSource`를 직접 닫는다. `close()`를 호출하면 자동 재연결도 멈춘다. 이후 사용자가 그 탭으로 돌아왔을 때 다시 연결한다. [SSE로 작업 완료 알림 보내기](/posts/realtime-1-sse/)에서 만든 `connect`에 `closed`를 처리하는 코드를 더한다.

![탭 6이 연결하면 탭 1은 closed 이벤트를 받고 재연결을 멈추며, 사용자가 탭 1로 돌아왔을 때 다시 연결하고 탭 2가 멈추는 과정](./images/realtime-3-reconnect-storm-2.svg)

```ts
// connect() 안에 추가
opened.addEventListener('closed', () => {
  opened.close();
  onReturn(connect);
});

// connect() 밖에 추가
let stopWaiting = () => {};

function onReturn(back: () => void) {
  const check = () => {
    if (document.visibilityState !== 'visible') return;
    stopWaiting();
    back();
  };
  document.addEventListener('visibilitychange', check);
  window.addEventListener('focus', check);
  stopWaiting = () => {
    document.removeEventListener('visibilitychange', check);
    window.removeEventListener('focus', check);
  };
}
```

로그아웃할 때 호출하는 `disconnect`에서도 `stopWaiting()`을 호출한다. 멈춰 있던 탭에서 로그아웃한 뒤 그 탭으로 돌아와도 다시 연결하지 않는다.

보고 있지 않은 탭은 알림을 바로 받지 않아도 된다. 탭으로 돌아오면 다시 연결하고 `ready` 이벤트를 받아 목록을 조회하므로 최신 상태가 표시된다. 이때 다른 탭의 연결이 닫힐 수 있지만, 그 탭도 `closed`를 받고 멈추므로 반복되지 않는다.

계정 하나를 여러 사람이 함께 쓰면 보고 있는 탭만으로도 제한을 넘길 수 있으므로, 연결 수 제한은 동시에 열리는 탭의 수보다 넉넉하게 정한다. 연결 목록이 서버마다 따로 있으므로 이 수는 서버 한 대를 기준으로 센다.

### 다시 연결해야 하는 경우

서버가 연결을 닫아도 다시 연결해야 하는 경우가 있다. 예를 들어 인증은 연결할 때 한 번만 확인하므로, 한 시간이 지나면 연결을 닫고 다시 연결하면서 세션을 확인하게 한다. 이때는 `closed` 이벤트를 보내지 않고 연결만 닫아 `EventSource`가 자동으로 재연결하게 한다.

| 연결을 닫는 이유 | `closed` 이벤트 | 화면의 동작 |
| --- | --- | --- |
| 사용자당 연결 수 초과 | 보냄 | 재연결을 멈추고 탭으로 돌아오면 연결 |
| 최대 연결 시간 1시간이 지남 | 보내지 않음 | 3초 뒤 다시 연결 |
| 큐가 가득 참 | 보내지 않음 | 3초 뒤 다시 연결 |
| 서버 종료 | 보내지 않음 | 3초 뒤 새 서버로 연결 |

### 다시 조회하는 문서 줄이기

재연결이 반복되지 않아도, 배포하면 열려 있던 탭이 모두 다시 연결하면서 화면을 조회한다. 그래서 재연결 한 번에 나가는 요청도 줄였다.

결과 화면이 문서 목록을 모두 조회한 것은 초안의 근거로 쓰인 문서의 제목을 표시하기 위해서였다. 필요한 문서는 몇 개뿐이고 ID는 초안에 들어 있다. 목록 API가 문서의 ID를 여러 개 받을 수 있게 하고, 화면은 그 문서만 요청한다.

```text
바꾸기 전 (문서 300개)
GET /api/v1/knowledge?size=50&page=1
GET /api/v1/knowledge?size=50&page=2
... page=6까지

바꾼 뒤 (근거로 쓰인 문서 2개)
GET /api/v1/knowledge?size=50&document_id=DOC-012&document_id=DOC-184
```

이제 문서가 늘어나도 요청 수는 늘지 않는다. 근거로 쓰인 문서가 50개를 넘을 때만 나눠서 요청한다.

### 연결을 관리하는 전체 코드

[SSE 구현](/posts/realtime-1-sse/)에서 만든 `Hub`와 스트림 응답에 연결 수 제한과 `closed` 이벤트까지 반영한 코드는 다음과 같다. Redis에 발행하고 구독하는 코드는 [이전 글](/posts/realtime-2-redis-pubsub/)과 같다.

```python
class Connection:
    def __init__(self, user_id: UUID):
        self.user_id = user_id
        self.queue = asyncio.Queue(maxsize=100)


class Hub:
    def __init__(self, max_per_user: int):
        self._connections: dict[UUID, list[Connection]] = {}
        self._max_per_user = max_per_user

    def add(self, user_id: UUID) -> Connection:
        conn = Connection(user_id)
        conns = self._connections.setdefault(user_id, [])
        conns.append(conn)
        while len(conns) > self._max_per_user:
            self._close(
                conns[0],
                "사용자당 연결 수 초과로 가장 오래된 연결을 닫음",
                reason="connection-limit",
            )
        return conn

    def remove(self, conn: Connection) -> None:
        conns = self._connections.get(conn.user_id, [])
        if conn in conns:
            conns.remove(conn)
        if not conns:
            self._connections.pop(conn.user_id, None)

    def deliver(self, user_id: UUID, event: dict) -> None:
        for conn in list(self._connections.get(user_id, [])):
            try:
                conn.queue.put_nowait(event)
            except asyncio.QueueFull:
                self._close(conn, "보낼 이벤트가 쌓여 연결을 닫음")

    def _close(self, conn: Connection, message: str, reason: str | None = None) -> None:
        log.info(message, extra={"fields": {"user_id": str(conn.user_id)}})
        self.remove(conn)
        while not conn.queue.empty():
            conn.queue.get_nowait()
        conn.queue.put_nowait(reason)


async def events(hub: Hub, conn: Connection):
    try:
        yield ServerSentEvent(event="ready", data="{}", retry=3000)
        deadline = time.monotonic() + 60 * 60
        while (remaining := deadline - time.monotonic()) > 0:
            try:
                event = await asyncio.wait_for(conn.queue.get(), remaining)
            except TimeoutError:
                return
            if not isinstance(event, dict):
                if event:
                    yield ServerSentEvent(event="closed", data=json.dumps({"reason": event}))
                return
            yield ServerSentEvent(
                id=event["event_id"],
                event=event["type"],
                data=json.dumps(event, ensure_ascii=False),
            )
    finally:
        hub.remove(conn)


@app.get("/v1/stream")
async def stream(user: CurrentUserDep, request: Request):
    hub = request.app.state.hub
    return EventSourceResponse(
        events(hub, hub.add(user.id)),
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
        ping=20,
        ping_message_factory=lambda: ServerSentEvent(comment="hb"),
    )
```

`Hub`는 `lifespan`에서 `Hub(settings.notify_max_connections_per_user)`로 만들어 `app.state`에 둔다. `wait_for`에는 남은 연결 시간을 넘긴다. 알림이 없어도 한 시간이 되면 `TimeoutError`가 발생해 연결을 닫는다.

## 결과

사용자당 연결 수를 5개로 제한하고 같은 계정으로 연 탭을 10분 동안 두었을 때, 서버가 연결을 닫은 횟수는 다음과 같다.

| 탭 수 | 수정 전 | 수정 후 |
| --- | --- | --- |
| 5 | 0번 | 0번 |
| 6 | 198번 | 1번 |
| 7 | 397번 | 2번 |

수정하기 전에는 탭을 닫을 때까지 횟수가 계속 늘어난다. 수정한 뒤에는 제한을 넘긴 탭의 수만큼만 닫히고 더 늘어나지 않는다. 재연결이 없으므로 `ready` 이벤트를 받고 화면을 다시 조회하는 일도 반복되지 않는다. AI 서버로 조회가 몰리지 않아 데이터베이스 연결 풀은 그대로 두었다.

제한을 2로 낮추고 탭 세 개를 열면 바뀐 동작을 화면에서 볼 수 있다.

```bash
NOTIFY_MAX_CONNECTIONS_PER_USER=2
```

세 번째 탭을 열면 첫 번째 탭의 연결이 한 번 닫히고 종료 로그는 더 쌓이지 않는다. 첫 번째 탭으로 돌아가면 다시 연결되고 목록도 새로 조회된다.

## 정리

스스로 다시 시도하는 클라이언트의 연결을 서버가 끊을 때는, 끊은 뒤에 클라이언트가 어떻게 움직일지도 함께 정해야 한다.

- 다시 연결하면 같은 이유로 또 끊길 연결에는 이유를 보내 멈추게 한다.
- 배포나 인증 확인처럼 다시 연결해야 하는 연결은 이유 없이 닫아 자동 재연결에 맡긴다.
- 다시 연결할 때마다 실행되는 조회는 화면에 필요한 것만 가져온다. 정상적인 재연결도 배포할 때는 한꺼번에 몰린다.
- 연결 풀이 부족하다는 오류가 나오면 크기를 늘리기 전에 접속한 사용자 수와 요청 수를 비교한다. 사용자에 비해 요청이 많으면 요청이 반복되는 곳을 찾는다.

알림을 만드는 작업이 중복되거나 멈췄을 때의 처리는 [작업이 중복되거나 사라지지 않게 처리하기](/posts/backend-3-job-recovery/)에서 다룬다.
