---
title: "Redis Pub/Sub으로 여러 서버에 알림 보내기"
date: 2026-12-30T17:13:00+09:00
series: realtime
description: "SSE 연결이 여러 서버에 나뉘어 있을 때 Redis Pub/Sub으로 알림을 전달하는 방법과 발행 시점, 구독 재연결, 작업 전달에는 다른 방법을 사용한 이유."
---

[SSE로 작업 완료 알림 보내기](/posts/realtime-1-sse/)에서는 사용자별 연결을 서버의 메모리에 보관했다. 서버가 한 대라면 이 목록만으로 충분하지만, 두 대가 되면 알림을 만든 서버에 사용자의 연결이 없을 수 있다.

이 글에서는 Redis Pub/Sub으로 모든 서버에 알림을 전달하고, 서버 두 대를 실행해 결과를 확인한다. 마지막에는 AI 서버에 작업을 맡길 때 Pub/Sub 대신 사용한 방법을 정리한다.

## 서버가 여러 대일 때의 문제

### 알림이 닿지 않는 이유

사용자의 브라우저는 로드밸런서가 고른 서버 하나에 SSE로 연결된다. 작업을 마친 AI 서버가 결과를 보고하는 요청도 로드밸런서를 거쳐 서버 하나에 도착한다. 두 서버가 다르면 알림을 보낼 수 없다.

![작업 완료 보고는 서버 A에 도착했지만 사용자의 SSE 연결은 서버 B에 있어, 서버 A의 연결 목록에서 사용자를 찾지 못하는 구조](./images/realtime-2-redis-pubsub-1.svg)

서버를 한 대만 운영해도 같은 상황이 생긴다. [롤링 업데이트](/posts/eks-4-probe-rolling-update/)로 배포하면 새 서버와 기존 서버가 잠시 함께 실행되기 때문이다.

### 해결 방법 비교

사용자의 연결과 작업 완료 보고를 같은 서버로 보내거나, 보고를 받은 서버가 다른 서버에도 알려야 한다.

| 방법 | 동작 | 문제 |
| --- | --- | --- |
| 스티키 세션 | 쿠키를 보고 같은 사용자의 요청을 같은 서버로 보냄 | 완료 보고는 AI 서버가 보내므로 사용자의 쿠키가 없음 |
| 사용자 ID로 서버 선택 | ID를 해시한 값으로 보낼 서버를 정함 | 서버 수가 바뀌면 이미 연결된 서버와 다른 서버가 선택됨 |
| 서버끼리 HTTP로 전달 | 보고를 받은 서버가 다른 서버를 모두 호출 | 실행 중인 서버의 주소를 모두 알아야 함 |
| Redis Pub/Sub | 모든 서버가 Redis의 채널을 구독 | 메시지를 저장하지 않음 |

스티키 세션으로는 완료 보고를 사용자의 서버로 보낼 수 없고, 나머지 두 방법은 배포할 때마다 바뀌는 서버를 계속 확인해야 한다. Pub/Sub을 사용하면 각 서버는 Redis의 주소만 알면 되고, 메시지가 저장되지 않는 문제는 데이터를 다시 조회하는 것으로 보완할 수 있다. 세션 저장소로 쓰고 있는 Redis를 그대로 사용하므로 서버를 추가할 필요도 없다.

## Redis Pub/Sub이란?

Pub/Sub은 메시지를 보내는 쪽(Publisher)과 받는 쪽(Subscriber)이 채널 이름만 공유하는 방식이다. 보내는 쪽은 누가 받는지 알 필요가 없고, 채널을 구독한 모든 쪽이 같은 메시지를 받는다.

`redis-cli`를 두 개 열어 확인할 수 있다. 먼저 한쪽에서 채널을 구독한다.

```console
127.0.0.1:6379> SUBSCRIBE notify:events
1) "subscribe"
2) "notify:events"
3) (integer) 1
```

다른 쪽에서 같은 채널에 메시지를 발행한다. 반환값은 메시지를 받은 구독자의 수다.

```console
127.0.0.1:6379> PUBLISH notify:events "hello"
(integer) 1
```

구독한 쪽에 메시지가 출력된다.

```console
1) "message"
2) "notify:events"
3) "hello"
```

### 전체 흐름

SSE와 함께 사용하면 알림은 다음과 같이 전달된다.

![서버 A가 Redis 채널에 알림을 발행하면 구독 중인 서버 A와 B가 모두 받고, 사용자의 연결을 가진 서버 B만 SSE로 브라우저에 전달하는 구조](./images/realtime-2-redis-pubsub-2.svg)

모든 서버가 같은 채널을 구독한다. 메시지를 받은 서버는 자기 메모리에서 사용자의 연결을 찾아, 있으면 SSE로 보내고 없으면 버린다. 사용자가 어느 서버에 연결되어 있는지 따로 저장하지 않아도 된다.

### 저장되지 않는 메시지

Redis Pub/Sub은 메시지를 [저장하지 않는다](https://redis.io/docs/latest/develop/pubsub/). 메시지를 보내는 순간 구독하고 있던 쪽만 받을 수 있고, 그때 연결이 끊겨 있었다면 다시 받을 방법이 없다.

이 서비스의 알림은 바뀐 데이터가 아니라 "다시 조회하라"는 신호다. 실제 데이터는 데이터베이스에 있으므로, 알림이 사라져도 다시 조회하면 최신 상태를 볼 수 있다. 다시 조회하는 시점은 어디에서 연결이 끊겼는지에 따라 다르다.

```text
브라우저와 서버의 연결이 끊긴 경우
→ 다시 연결되면 ready 이벤트를 받고 조회한다.

서버와 Redis의 연결이 잠시 끊긴 경우
→ 브라우저의 연결은 그대로라 ready 이벤트가 오지 않는다.
→ 진행 중인 작업이 있는 화면은 4초마다 조회해 완료 여부를 확인한다.
```

알림이 오면 바로 갱신되고, 오지 않아도 작업이 진행 중인 화면에는 몇 초 뒤 결과가 표시된다. 다른 화면을 보고 있었다면 결과 화면을 열 때 최신 상태를 조회한다. 반대로 알림의 내용 자체가 사라지면 안 되는 경우에는 메시지를 저장하는 Redis Streams를 사용한다.

| 구분 | Pub/Sub | Streams |
| --- | --- | --- |
| 메시지 저장 | 하지 않음 | 저장함 |
| 끊긴 동안의 메시지 | 받을 수 없음 | 마지막으로 읽은 위치부터 다시 읽음 |
| 처리 확인 | 없음 | `XACK`로 확인 |

## 발행하기

서버가 한 대일 때는 작업이 끝나면 `hub.deliver`를 직접 호출했다. 이제는 Redis에 발행하고, 구독한 서버가 메시지를 받아 `hub.deliver`를 호출한다.

### 메시지 만들기

채널은 `notify:events` 하나를 사용하고, 받을 사용자는 메시지 안에 적는다.

```json
{
  "event_id": "7d1e2f3a-...",
  "user_id": "0b8f6c1e-...",
  "type": "job.finished",
  "occurred_at": "2026-11-09T10:00:00.482913+00:00",
  "payload": { "job_id": "3f2a91c4-...", "generation_id": "b7d05e18-...", "status": "succeeded" }
}
```

`user_id`는 서버가 연결을 찾는 데 사용하고 브라우저에는 보내지 않는다. 모든 서버가 메시지를 받으므로 `payload`에는 다시 조회할 대상의 ID와 상태만 담는다.

### Redis에 발행

알림을 JSON 문자열로 받아 `notify:events` 채널에 발행한다.

```python
async def publish(redis: Redis, message: str) -> None:
    try:
        async with asyncio.timeout(1):
            await redis.publish("notify:events", message)
    except Exception as exc:
        log.warning("알림 발행 실패", extra={"fields": {"error": repr(exc)}})
```

알림을 보내지 못해도 작업 자체는 성공한 상태다. 따라서 발행에 실패하면 오류를 돌려주지 않고 로그만 남긴다. 제한 시간을 1초로 둔 것은 Redis가 응답하지 않을 때 작업 완료 요청까지 함께 멈추지 않게 하기 위해서다.

`extra`로 넘긴 값은 메시지와 섞이지 않고 [로그의 필드](/posts/backend-9-request-log/)로 남는다.

### 커밋한 뒤에 발행하기

발행은 데이터베이스 트랜잭션을 커밋한 뒤에 한다.

```python
async with state.sessionmaker() as session:
    job = await session.get(Job, job_id, with_for_update=True)
    job.status = "succeeded"
    message = build_message(job)
    await session.commit()

await publish(state.redis, message)
```

`build_message`는 작업의 상태를 앞에서 본 JSON 메시지로 만드는 함수이고, `state`는 `app.state`다. 커밋하기 전에 발행하면 화면이 알림을 받고 조회했을 때 아직 이전 상태가 보인다.

![커밋하기 전에 발행하면 화면이 이전 상태를 조회하고, 커밋한 뒤에 발행하면 새 상태를 조회하는 비교](./images/realtime-2-redis-pubsub-3.svg)

커밋에 실패해 롤백되는 경우에도 문제가 된다. 작업이 성공하지 않았는데 성공했다는 알림이 먼저 전달된다.

Spring에서는 `@TransactionalEventListener`를 사용할 수 있다. 기본 실행 시점이 커밋 이후(`AFTER_COMMIT`)이므로 트랜잭션 안에서 이벤트를 등록해 두면 커밋된 뒤에 처리된다. 트랜잭션의 동작은 [Transaction과 동시성 제어](/posts/spring-boot-7-transaction/)에서 다뤘다.

## 구독하기

### 구독 루프

서버마다 백그라운드 작업 하나가 채널을 구독한다.

```python
def parse(raw: bytes) -> tuple[UUID, dict] | None:
    try:
        event = json.loads(raw)
        return UUID(event.pop("user_id")), event
    except (ValueError, KeyError, TypeError) as exc:
        log.warning("형식이 틀린 알림을 버림", extra={"fields": {"error": repr(exc)}})
        return None


async def subscribe_loop(redis: Redis, hub: Hub) -> None:
    delay = 1
    while True:
        try:
            async with redis.pubsub() as pubsub:
                await pubsub.subscribe("notify:events")
                delay = 1
                async for message in pubsub.listen():
                    if message["type"] == "message" and (parsed := parse(message["data"])):
                        hub.deliver(*parsed)
        except Exception as exc:
            log.warning("알림 채널 구독이 끊김", extra={"fields": {"error": repr(exc)}})
            await asyncio.sleep(delay)
            delay = min(delay * 2, 30)
```

`pubsub.listen()`은 구독이 완료되었다는 메시지도 함께 돌려준다. 실제 알림은 `type`이 `message`인 것만 처리한다. `parse`는 메시지를 받을 사용자와 브라우저에 보낼 내용으로 나눈다. 형식이 맞지 않으면 그 메시지만 버리므로 구독은 끊기지 않는다. 나눈 값을 [이전 글](/posts/realtime-1-sse/)에서 만든 `Hub`의 `deliver`로 넘기면 그 사용자의 연결에 알림이 전송된다.

### 다시 구독하기

Redis와의 연결은 네트워크 문제나 Redis 재시작으로 끊길 수 있다. 잠깐 끊긴 연결은 redis-py가 스스로 다시 연결하고 구독한다. 그래도 연결되지 않으면 예외가 발생하고, 루프가 잠시 기다린 뒤 다시 구독한다. 기다리는 시간은 1초, 2초, 4초로 늘어나 최대 30초가 된다. 구독에 성공하면 다시 1초로 돌아간다.

서버가 종료될 때는 작업을 멈추라는 `CancelledError`가 발생한다. 이 예외는 `except Exception`에 잡히지 않으므로 다시 구독하지 않고 루프가 끝난다.

### 서버와 함께 시작하고 종료하기

FastAPI에서는 `lifespan`에서 백그라운드 작업을 시작하고 종료한다.

```python
@asynccontextmanager
async def lifespan(app: FastAPI):
    app.state.redis = Redis.from_url(settings.redis_url)
    app.state.hub = Hub()
    task = asyncio.create_task(subscribe_loop(app.state.redis, app.state.hub))
    try:
        yield
    finally:
        task.cancel()
        with suppress(asyncio.CancelledError):
            await task
        await app.state.redis.aclose()


app = FastAPI(lifespan=lifespan)
```

`yield` 앞은 서버가 시작할 때, 뒤는 종료할 때 실행된다. `Hub`를 `app.state`에 두었으므로 SSE 연결을 받는 API에서도 `request.app.state.hub`로 같은 객체를 사용한다. 전역 변수 `hub`를 쓰던 `events`에도 이 객체를 넘기도록 `events(hub, conn)`으로 바꾼다. `create_task`가 돌려준 값을 변수에 담아 두어야 종료할 때 취소할 수 있다.

### 느린 연결 처리하기

네트워크가 느린 연결은 큐가 가득 찰 수 있다. 큐가 가득 차면 `put_nowait`에서 예외가 발생해 구독이 끊기고, 다시 구독할 때까지 다른 사용자도 알림을 받지 못한다. 그래서 `Hub`의 `deliver`에서 예외를 처리하고 그 연결만 닫는다.

```python
def deliver(self, user_id: UUID, event: dict) -> None:
    for conn in list(self._connections.get(user_id, [])):
        try:
            conn.queue.put_nowait(event)
        except asyncio.QueueFull:
            self._close(conn, "보낼 이벤트가 쌓여 연결을 닫음")

def _close(self, conn: Connection, message: str) -> None:
    log.info(message, extra={"fields": {"user_id": str(conn.user_id)}})
    self.remove(conn)
    while not conn.queue.empty():
        conn.queue.get_nowait()
    conn.queue.put_nowait(None)
```

`_close`는 연결을 목록에서 제거하고, 큐를 비운 뒤 종료 표시로 `None`을 넣는다. 스트림을 보내는 `events`에서는 `None`을 꺼내면 응답을 끝낸다.

```python
event = await conn.queue.get()
if event is None:
    return
```

연결이 닫히면 브라우저가 다시 연결하고 최신 데이터를 조회한다.

## 서버 두 대로 확인하기

같은 Redis를 사용하는 서버를 포트만 다르게 해서 두 대 실행한다. 8001번을 서버 A, 8002번을 서버 B로 부른다.

```bash
$ uvicorn app.main:app --port 8001
```

```bash
$ uvicorn app.main:app --port 8002
```

`PUBSUB NUMSUB`는 채널을 구독 중인 연결의 수를 보여 준다. 두 서버가 모두 구독했다면 2가 나온다.

```console
127.0.0.1:6379> PUBSUB NUMSUB notify:events
1) "notify:events"
2) (integer) 2
```

브라우저 대신 `curl`로 서버 B에 연결한다.

```bash
$ curl -N --cookie "session=<세션 값>" http://localhost:8002/v1/stream
```

다른 터미널에서 서버 A에 작업이 끝났다고 보고한다. AI 서버가 [결과를 보고할 때 호출하는 API](/posts/backend-2-async-job/)다. `<작업 ID>`에는 서버 B에 연결한 사용자가 요청해 아직 진행 중인 작업의 ID를 넣는다.

```bash
$ curl -X POST "http://localhost:8001/internal/jobs/<작업 ID>/events" \
    -H 'X-Internal-Token: <서비스 토큰>' \
    -H 'Content-Type: application/json' \
    -d '{"type": "completed", "output": {"proposal_id": 1, "title": "대출 심사 시스템 구축"}}'
```

`proposal_id`는 AI 서버가 초안을 저장할 때 붙인 ID다. 화면이 초안을 조회할 때 쓰는 `generation_id`는 이와 다른 값으로, API 서버가 작업에서 찾아 알림에 넣는다.

보고는 서버 A가 받았지만 서버 B에 연결한 터미널에 알림이 출력된다.

```console
event: ready
data: {}
retry: 3000

id: 7ff3b7b7-02f6-4ab9-900f-c6a5fac6af00
event: job.finished
data: {"event_id": "7ff3b7b7-...", "type": "job.finished", "payload": {"job_id": "3f2a91c4-...", "generation_id": "b7d05e18-...", "status": "succeeded"}, ...}
```

`hub.deliver`를 직접 호출하던 코드와 비교하면 결과는 다음과 같다.

| 알림을 보내는 방법 | 서버 A에 연결한 화면 | 서버 B에 연결한 화면 |
| --- | --- | --- |
| `hub.deliver`를 직접 호출 | 받음 | 받지 못함 |
| Redis에 발행 | 받음 | 받음 |

## 작업은 다르게 전달하기

이 서비스에는 알림 말고도 서버 사이에 전달하는 것이 하나 더 있다. 사용자가 초안 생성을 요청하면 API 서버가 AI 서버에 작업을 맡긴다. 여기에는 Pub/Sub이 맞지 않는다.

```text
알림
→ 연결된 모든 서버가 받아야 한다.
→ 사라져도 다시 조회하면 된다.

작업
→ 서버 하나만 실행해야 한다.
→ 사라지면 작업이 실행되지 않는다.
```

작업을 전달할 수 있는 방법을 비교하면 다음과 같다.

| 방법 | 이 서비스에서의 결과 |
| --- | --- |
| 요청 하나에서 끝날 때까지 기다리기 | 작업이 몇 분 걸려 요청의 제한 시간을 넘김 |
| Redis Pub/Sub | 구독 중인 서버가 모두 실행하고, 구독 중인 서버가 없으면 사라짐 |
| Redis Streams | 메시지는 저장되지만, Redis를 디스크 없이 실행하고 있어 재시작하면 사라짐 |
| Celery 같은 작업 큐 | 재시도와 예약 기능이 있지만 워커를 따로 운영해야 함 |
| AI 서버의 API로 접수 | 접수와 결과 보고를 모두 HTTP로 처리하고, 상태는 데이터베이스에 남음 |

작업의 상태를 이미 데이터베이스에 저장하고 있으므로 API로 접수하는 방법을 선택했다. AI 서버에 연결하지 못하면 접수가 바로 실패하고, 사용자가 화면에서 다시 시도한다. 응답이 늦으면 5분 뒤에 다시 보낸다. 접수한 작업은 AI 서버가 자신의 `jobs` 테이블에 저장한 뒤 하나씩 가져가 실행한다. API 서버의 `jobs`와는 다른 테이블이다.

```sql
UPDATE jobs
SET status = 'running', started_at = now()
WHERE job_id = (
  SELECT job_id FROM jobs
  WHERE status = 'queued'
  ORDER BY created_at
  FOR UPDATE SKIP LOCKED
  LIMIT 1
)
RETURNING job_id;
```

`FOR UPDATE`는 가져온 행을 잠그고, [`SKIP LOCKED`](https://www.postgresql.org/docs/current/sql-select.html)는 다른 트랜잭션이 잠근 행을 건너뛴다. 가져온 작업은 같은 문장에서 `running`으로 바꾸므로 잠금이 풀린 뒤에도 다시 선택되지 않는다. 여러 서버가 동시에 실행해도 서로 다른 작업을 가져간다.

작업을 실행하던 서버가 중단되면 상태가 `running`에 머문다. 이를 찾기 위해 실행 중인 작업에는 30초마다 시각을 기록하고, 5분 넘게 갱신되지 않으면 다시 `queued`로 되돌린다. 같은 작업은 세 번까지 시도하고 그 뒤에는 실패로 처리한다.

## 정리

서버 사이에 무엇을 전달하는지 보고 방법을 고른다.

| 전달하는 것 | 사라졌을 때 | 받을 서버 | 방법 |
| --- | --- | --- | --- |
| 다시 조회하라는 신호 | 다음 조회에서 회복됨 | 모두 | Pub/Sub |
| 내용이 빠지면 안 되는 메시지 | 회복할 수 없음 | 모두 또는 하나(소비자 그룹) | Streams |
| 서버 하나가 맡아 실행할 작업 | 실행되지 않음 | 하나 | 데이터베이스에 저장하고 API로 접수 |

어느 방법이든 데이터베이스에 커밋한 다음에 보낸다.

작업을 접수하고 결과를 받는 구조는 [오래 걸리는 AI 작업을 비동기로 처리하기](/posts/backend-2-async-job/)에서 자세히 다룬다. 다음 글 [SSE 재연결이 반복되는 문제 해결하기](/posts/realtime-3-reconnect-storm/)에서는 이 구조에서 연결 수를 제한했을 때 생긴 문제를 다룬다.
