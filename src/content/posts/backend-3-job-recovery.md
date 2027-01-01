---
title: "작업이 중복되거나 사라지지 않게 처리하기"
date: 2026-12-31T18:03:00+09:00
series: backend
description: "부분 유일 인덱스로 작업의 중복 생성을 막고, 멈춘 작업을 찾아 끝내고, 전달되지 않은 작업을 다시 보내는 방법."
---

[오래 걸리는 AI 작업을 비동기로 처리하기](/posts/backend-2-async-job/)에서는 작업을 데이터베이스에 저장하고 AI 서버에 실행을 맡겼다. 작업을 접수하는 서버와 실행하는 서버가 다르면 같은 요청이 두 번 전달되거나, 중간에 서버가 종료되어 작업이 멈출 수 있다.

이 글에서는 이런 상황을 데이터베이스의 제약 조건과 주기적으로 실행하는 정리 작업으로 처리한다. 다룰 문제는 네 가지다.

| 문제 | 생기는 때 |
| --- | --- |
| 같은 초안에 작업이 두 개 생김 | [다시 시도] 요청이 동시에 두 번 들어올 때 |
| 같은 결과가 두 번 도착함 | AI 서버가 응답을 받지 못해 다시 보고할 때 |
| 작업이 `running`에 머묾 | AI 서버가 실행 중에 멈출 때 |
| 작업이 `queued`에 머묾 | AI 서버에 요청하기 전에 API 서버가 종료될 때 |

## 작업을 하나만 만들기

### 조회한 뒤 생성할 때의 문제

초안 하나에는 진행 중인 작업이 하나만 있어야 한다. 진행 중인 작업이 있는지 조회하고, 없으면 만드는 방법을 먼저 떠올릴 수 있다. 이전 글의 `retry`도 작업의 상태를 조회한 뒤 새 작업을 만든다. 하지만 두 요청이 동시에 들어오면 둘 다 작업이 없다는 결과를 받고 각각 작업을 만든다.

![조회한 뒤 생성하면 두 요청이 모두 작업이 없다고 판단해 작업이 두 개 생기고, 유일 인덱스를 사용하면 두 번째 INSERT가 거절되는 비교](./images/backend-3-job-recovery-1.svg)

서버의 메모리에서 잠금을 걸어도 서버가 두 대면 막지 못한다. 모든 서버가 함께 사용하는 데이터베이스에서 막아야 한다.

### 부분 유일 인덱스

PostgreSQL에서는 조건에 맞는 행에만 유일 인덱스를 적용할 수 있다. 진행 중인 작업에만 적용하면, 끝난 작업은 몇 개든 저장하면서 진행 중인 작업은 하나로 제한된다.

```sql
CREATE UNIQUE INDEX jobs_one_active_per_generation
ON jobs (generation_id)
WHERE status IN ('queued', 'running');
```

SQLAlchemy 모델에는 다음과 같이 적는다.

```python
class Job(Base):
    __tablename__ = "jobs"
    __table_args__ = (
        Index(
            "jobs_one_active_per_generation",
            "generation_id",
            unique=True,
            postgresql_where=text("status IN ('queued', 'running')"),
        ),
    )
```

초안이 하나만 있는 데이터베이스에서 그 초안의 작업을 두 번 추가하면 두 번째 `INSERT`가 실패한다.

```console
app=> INSERT INTO jobs (id, kind, generation_id, requested_by, status)
app-> SELECT gen_random_uuid(), 'propose', id, owner_id, 'queued' FROM generations;
INSERT 0 1
app=> INSERT INTO jobs (id, kind, generation_id, requested_by, status)
app-> SELECT gen_random_uuid(), 'propose', id, owner_id, 'queued' FROM generations;
ERROR:  duplicate key value violates unique constraint "jobs_one_active_per_generation"
DETAIL:  Key (generation_id)=(b7d05e18-6c1f-4a52-9e0b-2f8c4d7a1356) already exists.
```

첫 번째 작업이 끝나면 조건에서 빠지므로 다시 추가할 수 있다.

```console
app=> UPDATE jobs SET status = 'failed';
UPDATE 1
app=> INSERT INTO jobs (id, kind, generation_id, requested_by, status)
app-> SELECT gen_random_uuid(), 'propose', id, owner_id, 'queued' FROM generations;
INSERT 0 1
```

### 409로 응답하기

이전 글에서 `Job`을 추가하던 부분을 `create_job`으로 바꾼다. 인덱스에 걸리면 `409 Conflict`로 응답한다.

```python
async def create_job(session: AsyncSession, kind: str, generation_id: UUID, user_id: UUID) -> Job:
    job = Job(kind=kind, generation_id=generation_id, requested_by=user_id)
    session.add(job)
    try:
        await session.flush()
    except IntegrityError as exc:
        await session.rollback()
        if "jobs_one_active_per_generation" in str(exc.orig):
            raise HTTPException(409, "진행 중인 작업이 있습니다.") from None
        raise
    return job
```

오류 메시지에서 인덱스의 이름을 확인하므로, 외래 키 위반 같은 다른 오류는 그대로 전달된다. 인덱스와 유일 제약의 동작은 [인덱스 몰아보기](/posts/database-index/)에서 다뤘다.

설계 사례와 제약사항 문서를 대상으로 하는 작업에도 대상마다 같은 인덱스를 만든다. 그래서 [앞 작업에 이어 실행하는 작업](/posts/backend-2-async-job/)은 앞 작업을 먼저 `succeeded`로 바꿔 `flush`한 뒤에 추가한다. 순서가 반대면 앞 작업이 아직 진행 중이라 새 작업이 인덱스에 걸린다.

## 같은 결과를 두 번 받을 때

AI 서버는 결과를 보고했는데 응답을 받지 못하면 간격을 늘려 가며 다시 보고한다. API 서버가 결과를 저장하고 응답하기 직전에 종료되었다면, 다시 보낸 보고는 이미 처리한 것이다.

`handle_event`는 작업의 행을 잠그고 상태를 확인해, 끝난 작업의 보고는 처리하지 않는다.

```python
job = await session.get(Job, job_id, with_for_update=True)
if job is None or job.status not in ("queued", "running"):
    return
```

두 보고가 동시에 도착하면 나중에 온 쪽은 잠금이 풀릴 때까지 기다린다. 그동안 작업이 `succeeded`로 바뀌므로 결과가 두 번 저장되지 않는다. 잠금의 동작은 [Lock, 2PL, 데드락](/posts/lock-2pl-deadlock/)에서 다뤘다.

처리하지 않은 보고에도 `200`으로 응답한다. 이미 끝난 작업의 보고가 다시 온 것은 AI 서버의 잘못이 아니고, 서버 오류로 응답하면 AI 서버가 같은 보고를 또 보내기 때문이다. 작업 중에 초안을 삭제해 작업이 없는 경우도 같다.

## 멈춘 작업 찾기

AI 서버가 실행 중에 멈추면 결과가 오지 않고, 작업은 `running`에 머문다. AI 서버가 다시 시작되면 [멈춘 작업을 대기열로 되돌려 다시 실행](/posts/realtime-2-redis-pubsub/)하지만, 다시 시작되지 않으면 작업은 끝나지 않는다. 배포로 교체될 때는 [하던 작업을 마치고 종료](/posts/eks-graceful-shutdown/)하게 만들 수 있지만, 메모리가 부족해 강제 종료되면 알릴 기회도 없다. API 서버는 AI 서버가 아직 실행하고 있는지 멈췄는지 알 수 없으므로, 살아 있다는 신호를 주기적으로 받아야 한다.

### 진행 보고를 신호로 사용하기

AI 서버는 같은 단계가 오래 이어지면 단계가 바뀌지 않아도 4분마다 진행 상황을 다시 보고한다. API 서버는 보고를 받을 때마다 `updated_at`을 갱신하고, 10분 넘게 갱신되지 않은 작업을 멈춘 것으로 본다.

이때 `updated_at`은 직접 갱신해야 한다. `onupdate`를 설정해도 `UPDATE`가 실행될 때만 적용되는데, SQLAlchemy는 바뀐 값이 없으면 `UPDATE`를 실행하지 않는다. 같은 단계를 다시 보고받으면 `status`와 `step`이 그대로여서 `updated_at`도 바뀌지 않는다.

```python
if isinstance(event, ProgressEvent):
    job.status, job.step = "running", event.step
    job.updated_at = func.now()
```

`func.now()`를 넣으면 다른 값이 같아도 `UPDATE`가 실행된다. 시각은 서버가 아니라 데이터베이스의 시계로 기록되므로 서버마다 시계가 조금 달라도 기준이 같다.

### 실패로 바꾸기

멈춘 작업은 다음 쿼리로 찾아 실패로 바꾼다.

```python
async def fail_stale_jobs(state) -> None:
    async with state.sessionmaker() as session:
        jobs = await session.scalars(
            update(Job)
            .where(
                or_(
                    and_(
                        Job.status == "running",
                        Job.updated_at < text("now() - interval '10 minutes'"),
                    ),
                    and_(
                        Job.status == "queued",
                        Job.created_at < text("now() - interval '24 hours'"),
                    ),
                )
            )
            .values(
                status="failed",
                error=case((Job.status == "queued", "dispatch-failed"), else_="timeout"),
            )
            .returning(Job)
        )
        messages = [build_message(job) for job in jobs]
        await session.commit()
    for message in messages:
        await publish(state.redis, message)
```

`running`에만 10분을 적용한 이유는 AI 서버가 작업을 하나씩 처리하기 때문이다. 앞의 작업이 오래 걸리면 `queued`인 작업은 보고 없이 10분 넘게 기다릴 수 있다. 대기 중인 작업은 24시간이 지났을 때만 실패로 바꾼다. 뒤에서 작업을 다시 보낼 때마다 `updated_at`이 바뀌므로, 24시간은 작업을 만든 시각인 `created_at`부터 센다.

실패한 이유는 `running`이면 `timeout`, `queued`면 `dispatch-failed`로 나눠 기록한다. 화면에서는 이 코드에 따라 AI 서버가 멈춘 것인지 연결하지 못한 것인지를 다르게 안내한다.

실패로 바꾸면 화면에 [다시 시도]가 표시되고, 진행 중인 작업에서 빠지므로 새 작업도 만들 수 있다.

### 서버가 여러 대일 때

배포하는 동안에는 두 서버가 이 쿼리를 동시에 실행할 수 있다. 멈춘 작업을 먼저 조회하고 하나씩 바꾸면 두 서버가 같은 작업을 찾아 실패 알림을 두 번 보낸다.

조건을 확인하고 상태를 바꾸는 일을 `UPDATE` 하나로 처리하면 한 서버만 작업을 바꾼다. 나중에 실행한 서버는 잠금이 풀리기를 기다린 뒤 [조건을 다시 확인](https://www.postgresql.org/docs/current/transaction-iso.html#XACT-READ-COMMITTED)하는데, 상태가 이미 `failed`라 조건에 맞지 않는다. `RETURNING`은 바꾼 행만 돌려주므로 알림도 한 서버에서만 보낸다.

## 전달되지 않은 작업 다시 보내기

### 작업이 사라지는 경우

작업을 저장하고 AI 서버에 요청하기 전에 API 서버가 종료되면, 작업은 `queued`로 남지만 AI 서버는 그 작업을 모른다.

![API 서버가 작업을 저장한 뒤 AI 서버에 요청하기 전에 종료되면 작업이 queued로 남고, 정리 작업이 5분 뒤 다시 요청하는 과정](./images/backend-3-job-recovery-2.svg)

데이터베이스에 저장하는 일과 다른 서버를 호출하는 일은 한 트랜잭션으로 묶을 수 없다. 이때는 보낼 내용을 데이터베이스에 함께 저장하고, 전달될 때까지 다시 보내는 [Transactional Outbox](/posts/msa-2-distributed-patterns/) 패턴을 사용한다.

이 서비스에서는 작업의 행이 보낼 내용을 담고 있다. 초안과 같은 트랜잭션에 저장되고, `queued`인 행을 보면 아직 시작하지 않은 작업을 알 수 있다. 별도의 테이블을 만들지 않고 이 행을 읽어 다시 보낸다.

### 다시 보낼 작업 가져오기

5분 넘게 `queued`에 머문 작업을 가져와 다시 요청한다.

```python
async def resend_waiting_jobs(state) -> None:
    async with state.sessionmaker() as session:
        result = await session.scalars(
            update(Job)
            .where(
                Job.status == "queued",
                Job.updated_at < text("now() - interval '5 minutes'"),
            )
            .values(updated_at=func.now())
            .returning(Job.id)
        )
        job_ids = result.all()
        await session.commit()
    for batch in batched(job_ids, 5):
        await asyncio.gather(*(dispatch_job(state, job_id, resend=True) for job_id in batch))
```

여기서도 `UPDATE`로 가져온다. 가져오면서 `updated_at`을 바꾸므로 다른 서버가 같은 작업을 가져가지 않고, 다음에 다시 보낼 때까지 5분을 기다린다. AI 서버가 응답하지 않으면 작업 하나에 10초씩 걸리므로, 다음 정리 작업이 밀리지 않게 여러 개를 함께 보낸다. 요청을 만들 때마다 데이터베이스 연결을 하나씩 사용하므로, [최대 10개인 연결 풀](/posts/backend-8-db-connection/)을 모두 차지하지 않도록 다섯 개까지만 보낸다.

### 응답에 따라 처리하기

AI 서버에 접수되었지만 차례를 기다리는 작업도 `queued`다. API 서버는 이 작업이 접수된 것인지 사라진 것인지 구분할 수 없어 둘 다 다시 보낸다. 그래서 다시 보낸 요청이 실패해도 작업이 실패했다고 볼 수 없다. 먼저 보낸 요청이 AI 서버의 대기열에 남아 있을 수 있기 때문이다.

| 요청 결과 | 처음 보낼 때 | 다시 보낼 때 |
| --- | --- | --- |
| 연결하지 못함 | 실패 | 대기 |
| 응답이 늦거나 연결이 끊김 | 대기 | 대기 |
| `400`, `422` | 실패 | 실패 |
| 그 밖의 오류 응답 | 실패 | 대기 |

처음 보낼 때 연결하지 못하거나 오류 응답을 받으면 접수된 작업이 없다. 기다리게 하지 않고 바로 실패로 바꿔 사용자가 다시 시도하게 한다. 응답이 늦으면 AI 서버가 접수했을 수 있으므로 `queued`로 두고 5분 뒤 다시 보낸다. `400`과 `422`는 입력이 잘못되었다는 뜻이라 다시 보내도 결과가 같다.

이전 글의 `dispatch_job`에 이 기준을 반영한다. `build_request`는 작업을 읽어 요청 본문을 만들던 부분을 함수로 옮긴 것이다.

```python
NOT_SENT = (
    httpx.ConnectError,
    httpx.ConnectTimeout,
    httpx.LocalProtocolError,
    httpx.UnsupportedProtocol,
)
REJECTED = (400, 422)


async def dispatch_job(state, job_id: UUID, *, resend: bool = False) -> None:
    try:
        body = await build_request(state, job_id)
        if body is None:
            return
        async with httpx.AsyncClient(timeout=10) as client:
            res = await client.post(
                f"{state.settings.ai_agent_url}/v1/runs",
                json=body,
                headers={"X-Internal-Token": state.settings.internal_token_out},
            )
        if res.is_error:
            log.warning("작업 실행 요청 거절 %s: %s", job_id, res.status_code)
        failed = res.is_error and (not resend or res.status_code in REJECTED)
    except Exception as exc:
        log.exception("작업 실행 요청 실패 %s", job_id)
        maybe_accepted = isinstance(exc, httpx.TransportError) and not isinstance(exc, NOT_SENT)
        failed = not resend and not maybe_accepted
    if failed:
        await handle_event(state, job_id, FailedEvent(type="failed", error="dispatch-failed"))
```

`httpx.TransportError`는 연결하거나 요청을 주고받다가 생긴 오류다. 그중 `NOT_SENT`는 AI 서버에 닿지 않은 것이 확실한 오류로, 주소나 헤더의 형식이 잘못되어 요청을 만들지 못한 경우도 포함한다.

### 같은 작업을 두 번 접수할 때

다시 보내면 AI 서버가 같은 작업을 두 번 받을 수 있다. AI 서버는 접수한 작업을 API 서버와 별도인 자신의 `jobs` 테이블에 저장한다. `job_id`가 기본 키이고, 이미 있으면 새로 추가하지 않는다. 아직 시작하지 않은 작업이면 입력만 새로 받은 것으로 바꾼다.

```sql
INSERT INTO jobs (job_id, job_type, input)
VALUES (:job_id, :task, :input)
ON CONFLICT (job_id) DO UPDATE SET input = EXCLUDED.input
WHERE jobs.status = 'queued';
```

입력을 바꾸는 것은 파일의 주소 때문이다. 입력에 들어 있는 [presigned URL](/posts/backend-2-async-job/)은 50분 동안만 사용할 수 있어, 앞의 작업이 밀려 한 시간을 기다리면 처음 받은 주소로는 파일을 받을 수 없다. API 서버는 요청을 보낼 때마다 주소를 새로 만들고 대기 중인 작업을 5분마다 다시 보내므로, 언제 시작해도 유효한 주소를 사용한다. 실행 중인 작업은 `WHERE`에 맞지 않아 바뀌지 않는다.

두 번째 요청에도 `202`로 응답하므로 API 서버는 이미 접수된 작업인지 신경 쓰지 않아도 된다. 이렇게 같은 요청을 여러 번 보내도 작업이 하나만 실행되는 것처럼, 반복해도 결과가 같은 성질을 멱등성이라고 한다. 다시 보내는 구조에서는 받는 쪽이 멱등해야 한다.

## 정리 작업 실행하기

멈춘 작업을 끝내는 일과 다시 보내는 일은 1분마다 실행한다. 쿠버네티스의 CronJob으로도 실행할 수 있다.

| 방법 | 특징 |
| --- | --- |
| CronJob | 1분마다 파드를 새로 만들고, 데이터베이스와 Redis의 접속 정보를 따로 연결해야 함 |
| 서버 안의 루프 | 이미 맺은 연결을 사용하고, 서버 수만큼 루프가 실행됨 |

대부분 짧은 쿼리로 끝나는 작업이라 서버 안에서 루프로 실행했다. 앞의 쿼리는 서버 여러 대가 동시에 실행해도 한 서버만 작업을 가져가므로, 루프를 한 대에서만 실행하도록 제한하지 않아도 된다.

```python
async def sweep_loop(state) -> None:
    while True:
        await asyncio.sleep(60)
        try:
            await fail_stale_jobs(state)
        except Exception:
            log.exception("멈춘 작업 정리 실패")
        try:
            await resend_waiting_jobs(state)
        except Exception:
            log.exception("대기 작업 다시 보내기 실패")
```

하나가 실패해도 다른 하나와 다음 실행에 영향이 없도록 `try`를 나눈다. 루프는 [모듈형 모놀리스로 백엔드 구성하기](/posts/backend-1-modular-monolith/)에서 만든 `lifespan`에서 `core` 역할을 실행할 때 시작한다.

## 상황별로 작업이 끝나는 방식

지금까지 만든 처리를 상황별로 보면 작업은 다음과 같이 끝난다.

| 상황 | 처리 | 사용자가 보는 화면 |
| --- | --- | --- |
| [다시 시도]를 두 번 누름 | 두 번째 요청에 `409` 응답 | 진행 중인 작업이 있다는 안내 |
| AI 서버에 연결하지 못함 | 바로 `failed` | [다시 시도] |
| 요청하기 전에 API 서버가 종료됨 | 5분 뒤 다시 요청 | 첫 단계에 머물다가 진행됨 |
| 앞의 작업이 밀려 오래 기다림 | 5분마다 새 파일 주소로 다시 요청 | 첫 단계에 머물다가 진행됨 |
| AI 서버가 실행 중에 멈춤 | 10분 동안 보고가 없으면 `failed` | [다시 시도] |
| 같은 결과가 두 번 도착함 | 두 번째 보고를 처리하지 않음 | 바뀌지 않음 |
| 실패로 바꾼 뒤 결과가 도착함 | 처리하지 않음 | [다시 시도] |

## 정리

작업은 요청하는 쪽과 실행하는 쪽 중 어느 쪽이 멈춰도 끝나야 하고, 그 과정에서 두 번 처리되지 않아야 한다.

- 여러 서버가 같은 작업을 건드릴 수 있는 곳에서는 조회하고 나서 바꾸지 않는다. 제약 조건이나 `UPDATE` 하나로 한 서버만 성공하게 만든다.
- 다른 서버가 멈췄는지는 직접 알 수 없으므로 보고가 없는 시간으로 판단한다. 기준 시간은 정상일 때의 보고 간격보다 길게 정한다.
- 요청이 도착했는지 확실하지 않으면 다시 보낸다. 대신 받는 쪽은 같은 요청을 여러 번 받아도 결과가 같아야 한다.

다음 글 [데이터베이스와 S3의 파일 함께 삭제하기](/posts/backend-4-file-deletion/)에서는 같은 방법으로 초안과 S3의 파일을 함께 삭제한다.
