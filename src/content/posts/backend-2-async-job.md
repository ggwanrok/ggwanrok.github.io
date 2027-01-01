---
title: "오래 걸리는 AI 작업을 비동기로 처리하기"
date: 2026-12-31T18:02:00+09:00
series: backend
description: "몇 분씩 걸리는 AI 작업을 202로 접수하고 결과를 콜백으로 받는 구조와 작업 테이블, 실행 요청, 결과 처리, 다시 시도 구현 방법."
---

아키피디아에서 제안요청서를 분석해 아키텍처 초안을 만드는 데는 몇 분이 걸린다. HTTP 요청 하나로 기다리기에는 길고, 그동안 서버가 재시작되면 작업도 사라진다.

이 글에서는 요청을 바로 접수하고 결과를 나중에 받는 비동기 구조를 만들고, 작업을 저장하는 테이블부터 AI 서버의 결과를 처리하는 코드까지 구현한다. 초안 생성을 끝까지 만든 뒤에는 같은 구조를 다른 작업에도 사용하고, 앞 작업이 끝나면 다음 작업을 이어서 실행하게 한다.

## 요청 하나로 처리할 때의 문제

브라우저의 요청은 Ingress와 API 서버를 거쳐 AI 서버로 전달된다. 구간마다 제한 시간이 있어 그중 가장 짧은 시간이 지나면 연결이 끊긴다. 제한 시간을 모두 늘려도 다음 문제가 남는다.

- 배포로 API 서버가 바뀌면 기다리던 요청이 끊기고 결과를 받을 수 없다.
- 사용자가 화면을 새로고침하면 어떤 작업을 하고 있었는지 알 수 없다.
- 기다리는 요청이 연결을 계속 차지한다.

그래서 요청을 접수하는 일과 작업을 실행하는 일을 나눈다. 접수한 작업은 데이터베이스에 저장하고, 화면에는 작업이 시작되었다는 응답을 먼저 보낸다.

## 전체 흐름

작업을 접수하는 요청과 결과를 받는 요청을 나눈다.

![브라우저가 초안 생성을 요청하면 API 서버가 작업을 저장하고 202로 응답한 뒤 AI 서버에 실행을 요청하고, AI 서버가 진행 상황과 결과를 API 서버에 보고하면 브라우저에 알림을 보내는 순서](./images/backend-2-async-job-1.svg)

1. 브라우저가 초안 생성을 요청하면 API 서버는 작업을 저장하고 `202 Accepted`로 응답한다.
2. API 서버가 AI 서버에 작업을 보내고, AI 서버도 접수만 한 뒤 바로 응답한다.
3. AI 서버는 작업을 실행하면서 진행 상황과 결과를 API 서버에 보고한다.
4. API 서버는 결과를 저장하고 [SSE로 완료 알림](/posts/realtime-1-sse/)을 보낸다.

`202`는 요청을 받았지만 처리가 끝나지 않았다는 뜻의 상태 코드다. AI 서버에 작업을 전달하는 방법은 메시지 큐를 포함해 여러 가지가 있다. HTTP로 접수하고 결과를 보고받는 방식을 고른 이유는 [Redis Pub/Sub으로 여러 서버에 알림 보내기](/posts/realtime-2-redis-pubsub/)에서 다뤘다.

## 작업 저장하기

### 작업 테이블

작업 하나를 `jobs` 테이블의 행 하나로 저장한다.

```python
class Job(Base):
    __tablename__ = "jobs"

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    kind: Mapped[str]
    generation_id: Mapped[UUID] = mapped_column(ForeignKey("generations.id", ondelete="CASCADE"))
    requested_by: Mapped[UUID]
    status: Mapped[str] = mapped_column(default="queued")
    step: Mapped[str | None]
    error: Mapped[str | None]
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )
```

```text
kind
→ 작업의 종류. 초안 생성은 propose다.

generation_id
→ 작업이 만드는 초안의 ID

requested_by
→ 작업을 요청한 사용자. 완료 알림을 받는다.

step
→ 현재 단계를 나타내는 코드. 화면에서 단계의 이름으로 바꿔 보여 준다.

error
→ 실패한 이유를 나타내는 코드
```

초안은 `generations` 테이블에 저장한다. 상태로는 만드는 중인지(`generating`) 끝났는지(`done`)만 남기고, 어디까지 진행되었고 왜 실패했는지는 작업이 가진다. 초안의 내용은 AI 서버가 저장하므로, 이 테이블에는 그 내용을 찾을 때 쓰는 `proposal_id`와 제목만 둔다.

### 작업의 상태

작업의 상태는 네 가지다.

![작업이 queued에서 시작해 첫 진행 보고를 받으면 running, 결과를 저장하면 succeeded, 실패하면 failed가 되고 다시 시도하면 새 작업을 만드는 상태 변화](./images/backend-2-async-job-2.svg)

`succeeded`와 `failed`는 마지막 상태다. 다시 시도할 때는 실패한 작업을 되돌리지 않고 새 작업을 만든다. 이전 작업이 언제 어떤 이유로 실패했는지도 그대로 남는다.

## 작업 접수하기

### 초안과 작업 함께 저장하기

초안 생성 API는 초안과 작업을 함께 저장하고 `202`로 응답한다. `CurrentUserDep`는 [로그인한 사용자를 확인하는 의존성](/posts/backend-6-session-login/)이고, `SessionDep`는 [요청마다 데이터베이스 세션을 열어 주는 의존성](/posts/backend-8-db-connection/)이다. 세션은 커밋한 뒤에도 값을 읽을 수 있도록 `expire_on_commit=False`로 만든다.

```python
@router.post("/v1/generations", status_code=status.HTTP_202_ACCEPTED)
async def create_generation(
    body: GenerationCreate,
    user: CurrentUserDep,
    session: SessionDep,
    request: Request,
    background: BackgroundTasks,
) -> dict:
    generation, job = await generation_service.create(request.app.state, session, user, body)
    background.add_task(dispatch_job, request.app.state, job.id)
    return {
        "generation": {"id": generation.id, "status": generation.status},
        "job": {"id": job.id, "status": job.status},
    }
```

`generation_service.create`는 업로드한 파일을 확인하고 초안과 작업을 저장한다.

```python
async def create(state, session: AsyncSession, user: CurrentUser, body: GenerationCreate):
    upload = await usable_upload(session, user.id, body.rfp_upload_id)
    generation = Generation(
        id=uuid4(),
        owner_id=user.id,
        status="generating",
        domain_id=body.domain_id,
        rfp_filename=upload.filename,
    )
    await state.storage.copy(f"uploads/{upload.id}/original", f"generations/{generation.id}/rfp")
    session.add(generation)
    await session.flush()
    job = Job(kind="propose", generation_id=generation.id, requested_by=user.id)
    session.add(job)
    await session.commit()
    return generation, job
```

제안요청서는 화면에서 먼저 업로드하고, 초안을 요청할 때는 업로드 ID만 보낸다. `usable_upload`는 이 사용자가 올린 파일인지 확인하는 함수로, [삭제를 다루는 글](/posts/backend-4-file-deletion/)에서 구현한다. 확인한 파일은 초안의 경로로 복사해 업로드와 따로 보관한다. 복사한 뒤 저장에 실패했을 때 남는 파일도 그 글에서 정리한다.

작업이 초안을 외래 키로 참조하므로 `flush`로 초안의 `INSERT`를 먼저 실행한다. 아직 커밋한 것은 아니다. 두 행을 한 트랜잭션에 저장하므로 초안은 있는데 작업이 없는 상태가 생기지 않는다.

### 커밋한 뒤에 실행 요청하기

`dispatch_job`은 AI 서버에 실행을 요청하는 함수다. FastAPI의 [`BackgroundTasks`](https://fastapi.tiangolo.com/tutorial/background-tasks/)에 등록하면 응답을 보낸 뒤에 실행된다. `create`가 이미 커밋한 뒤이므로 순서는 다음과 같다.

```text
초안과 작업 저장
    ↓
커밋
    ↓
202 응답
    ↓
AI 서버에 실행 요청
```

커밋하기 전에 요청하면 AI 서버가 먼저 결과를 보고했을 때 데이터베이스에 작업이 없을 수 있다. 커밋에 실패하면 존재하지 않는 작업을 AI 서버가 실행하게 된다.

## AI 서버에 실행 요청하기

### 요청 형식

API 서버와 AI 서버는 두 개의 API로 통신한다. 먼저 API 서버가 AI 서버의 `POST /v1/runs`를 호출한다.

```json
{
  "job_id": "3f2a91c4-...",
  "task": "propose",
  "user_id": "0b8f6c1e-...",
  "input": {
    "files": [
      {
        "file_ref": "b7d05e18-...",
        "file_name": "rfp.pdf",
        "url": "https://<버킷>.s3.ap-northeast-2.amazonaws.com/..."
      }
    ],
    "domain_id": "FIN"
  }
}
```

작업에 필요한 입력은 `input`에 모두 담는다. `file_ref`는 AI 서버가 분석 결과에서 파일을 가리킬 때 쓰는 이름이다. AI 서버는 S3 권한이 없어도 `url`로 파일을 받을 수 있다. 이 주소는 일정 시간만 사용할 수 있는 [presigned URL](https://docs.aws.amazon.com/AmazonS3/latest/userguide/ShareObjectPreSignedURL.html)이다. AI 서버가 작업을 하나씩 처리해 차례를 기다리는 시간이 있으므로, 50분 동안 사용할 수 있게 만든다.

### 요청 보내기

대기 중인 작업을 읽어 요청을 만들고 AI 서버에 보낸다.

```python
async def dispatch_job(state, job_id: UUID) -> None:
    try:
        async with state.sessionmaker() as session:
            job = await session.get(Job, job_id)
            if job is None or job.status != "queued":
                return
            body = {
                "job_id": str(job.id),
                "task": job.kind,
                "user_id": str(job.requested_by),
                "input": await TASKS[job.kind].build_input(state, session, job),
            }
        async with httpx.AsyncClient(timeout=10) as client:
            res = await client.post(
                f"{state.settings.ai_agent_url}/v1/runs",
                json=body,
                headers={"X-Internal-Token": state.settings.internal_token_out},
            )
        res.raise_for_status()
    except Exception:
        log.exception("작업 실행 요청 실패 %s", job_id)
        await handle_event(state, job_id, FailedEvent(type="failed", error="dispatch-failed"))
```

`TASKS`에는 작업 종류마다 입력을 만드는 함수와 결과를 저장하는 함수를 모아 둔다. 뒤의 "작업마다 다른 부분 나누기"에서 만든다.

`internal_token_out`은 요청을 보낸 서버를 확인하는 토큰이다. `Settings`에 문자열로 추가하고, AI 서버의 보고를 받을 때 확인할 `internal_token_in`도 함께 추가한다. 배포할 때 두 값이 비어 있지 않은지 확인하는 방법은 [서버끼리 보내는 요청 인증하기](/posts/backend-7-service-token/)에서 다룬다.

입력은 저장해 두지 않고 요청을 보낼 때마다 만든다. presigned URL에는 유효 시간이 있어 저장해 둔 입력으로 다시 시도하면 파일을 받을 수 없기 때문이다.

AI 서버를 호출하는 동안에는 데이터베이스 연결이 필요 없으므로 세션을 먼저 닫는다. 연결을 잡은 채로 응답을 기다리면 요청이 몰렸을 때 [연결 풀이 가득 찬다](/posts/backend-8-db-connection/).

요청에 실패하면 작업을 `failed`로 바꾼다. 이 코드는 응답이 늦은 경우도 실패로 처리하지만, AI 서버가 이미 접수했을 수도 있다. 두 경우를 나누는 방법은 [다음 글](/posts/backend-3-job-recovery/)에서 다룬다.

## 결과 받기

### 보고 형식

AI 서버는 API 서버의 `POST /internal/jobs/{job_id}/events`를 호출해 진행 상황과 결과를 보고한다. 보고는 세 종류다.

```json
{ "type": "progress", "step": "extracting" }
```

```json
{ "type": "completed", "output": { "proposal_id": 1, "title": "대출 심사 시스템 구축" } }
```

```json
{ "type": "failed", "error": "fetch-failed" }
```

Pydantic에서는 `type`의 값에 따라 다른 모델로 읽을 수 있다.

```python
class ProgressEvent(BaseModel):
    type: Literal["progress"]
    step: str


class CompletedEvent(BaseModel):
    type: Literal["completed"]
    output: dict


class FailedEvent(BaseModel):
    type: Literal["failed"]
    error: str


JobEvent = Annotated[ProgressEvent | CompletedEvent | FailedEvent, Field(discriminator="type")]


@internal.post("/internal/jobs/{job_id}/events")
async def job_event(
    job_id: UUID,
    event: JobEvent,
    request: Request,
    x_internal_token: Annotated[str, Header()] = "",
) -> dict:
    expected = request.app.state.settings.internal_token_in
    if not hmac.compare_digest(x_internal_token.encode(), expected.encode()):
        raise HTTPException(401)
    await handle_event(request.app.state, job_id, event)
    return {"status": "ok"}
```

이 API는 사용자가 아니라 AI 서버가 호출하므로 세션 대신 [두 서버가 나눠 가진 토큰](/posts/backend-7-service-token/)으로 확인한다. `hmac.compare_digest`는 값이 어디까지 같은지와 관계없이 비교 시간이 일정해, 응답 시간으로 토큰을 추측할 수 없게 한다. [Ingress에는 `/internal`을 연결하지 않았으므로](/posts/eks-2-kustomize/) 클러스터 밖에서는 호출할 수 없다.

### 결과 처리하기

세 종류의 보고는 모두 `handle_event`에서 처리한다.

```python
async def handle_event(state, job_id: UUID, event: JobEvent) -> None:
    async with state.sessionmaker() as session:
        job = await session.get(Job, job_id, with_for_update=True)
        if job is None or job.status not in ("queued", "running"):
            return

        if isinstance(event, ProgressEvent):
            job.status, job.step = "running", event.step
        elif isinstance(event, FailedEvent):
            job.status, job.error = "failed", event.error
        else:
            try:
                await TASKS[job.kind].apply_output(session, job, event.output)
                job.status = "succeeded"
            except InvalidOutput:
                await session.rollback()
                job = await session.get(Job, job_id, with_for_update=True)
                job.status, job.error = "failed", "invalid-output"

        message = build_message(job)
        await session.commit()
    await publish(state.redis, message)
```

`with_for_update=True`는 작업의 행을 잠그고 읽는다. 같은 작업의 보고가 동시에 도착해도 하나씩 처리된다.

AI 서버의 결과가 약속한 형식과 다르면 `apply_output`이 `InvalidOutput` 예외를 낸다. 이때는 저장하던 내용을 되돌리고 작업을 실패로 처리한다. 롤백하면 잠금도 풀리므로 작업을 다시 잠그고 읽은 뒤 상태를 바꾼다. 결과를 저장하는 일과 상태를 `succeeded`로 바꾸는 일은 한 트랜잭션이므로, 작업은 성공했는데 결과가 없는 상태도 생기지 않는다.

`build_message`는 작업의 상태를 알림 메시지로 만드는 함수다. 진행 보고는 `job.progress`, 끝난 작업은 `job.finished`로 만든다. 알림은 [커밋한 뒤에 발행](/posts/realtime-2-redis-pubsub/)한다. 먼저 발행하면 화면이 알림을 받고 조회했을 때 이전 상태가 보인다.

## 작업마다 다른 부분 나누기

`dispatch_job`과 `handle_event`에는 초안 생성에만 필요한 코드가 없다. 작업마다 다른 부분은 함수로 분리해 `TASKS`에 등록했다.

```python
@dataclass(frozen=True)
class TaskSpec:
    build_input: Callable[[Any, AsyncSession, Job], Awaitable[dict]]
    apply_output: Callable[[AsyncSession, Job, dict], Awaitable[Job | None]]


TASKS: dict[str, TaskSpec] = {}
```

`build_input`은 AI 서버에 보낼 입력을 만들고, `apply_output`은 받은 결과를 저장한다. `apply_output`이 돌려주는 값은 작업을 이어서 실행할 때 사용하며, 초안 생성에서는 돌려주지 않는다.

초안 생성에 필요한 두 함수는 `generation` 패키지의 `tasks.py`에서 만든다.

```python
class ProposeOutput(BaseModel):
    proposal_id: int
    title: str | None = None


async def propose_input(state, session: AsyncSession, job: Job) -> dict:
    generation = await session.get(Generation, job.generation_id)
    url = await state.storage.presigned_get(f"generations/{generation.id}/rfp", seconds=50 * 60)
    return {
        "files": [
            {"file_ref": str(generation.id), "file_name": generation.rfp_filename, "url": url}
        ],
        "domain_id": generation.domain_id,
    }


async def propose_apply(session: AsyncSession, job: Job, output: dict) -> None:
    try:
        result = ProposeOutput.model_validate(output)
    except ValidationError as exc:
        raise InvalidOutput(str(exc)) from None
    generation = await session.get(Generation, job.generation_id)
    generation.proposal_id = result.proposal_id
    generation.name = result.title or generation.rfp_filename
    generation.status = "done"


PROPOSE = TaskSpec(propose_input, propose_apply)
```

`TASKS`에는 앱을 만드는 [`main.py`](/posts/backend-1-modular-monolith/)에서 등록한다. `dispatch_job`과 `handle_event`가 있는 `job` 패키지는 어떤 패키지가 작업을 추가했는지 몰라도 된다.

```python
TASKS["propose"] = PROPOSE
```

앞의 예시에서는 생략했지만 AI 서버의 결과에는 초안의 본문과 버전도 들어 있다. `ProposeOutput`에는 API 서버가 저장하는 값만 적었다. Pydantic은 모델에 없는 값을 무시한다. `title`은 비어 있을 수 있어, 이때는 제안요청서의 파일 이름을 제목으로 사용한다.

## 화면에서 작업 상태 보기

### 상태 조회하기

초안을 조회하면 진행 중이거나 실패한 작업의 상태를 함께 돌려준다. 다시 시도하면 초안 하나에 작업이 여러 개 남으므로 가장 최근에 만든 작업을 읽고, 그 작업이 성공했으면 `null`을 돌려준다.

```json
{
  "id": "b7d05e18-...",
  "status": "generating",
  "active_job": { "id": "3f2a91c4-...", "status": "running", "step": "extracting", "error": null }
}
```

화면은 `active_job`의 상태에 따라 표시할 내용을 정한다.

| `active_job` | 화면 |
| --- | --- |
| `queued` | 첫 단계인 "1/7 읽기" |
| `running` | `step`에 해당하는 단계. `extracting`이면 "3/7 추출" |
| `failed` | 실패 안내와 [다시 시도] |
| `null` | 완성된 초안 |

작업의 상태가 데이터베이스에 있으므로 새로고침하거나 다른 화면에 다녀와도 진행 중인 단계가 그대로 보인다.

### 다시 시도하기

[다시 시도]를 누르면 같은 초안에 새 작업을 만든다.

```python
@router.post("/v1/jobs/{job_id}/retry", status_code=status.HTTP_202_ACCEPTED)
async def retry(
    job_id: UUID,
    user: CurrentUserDep,
    session: SessionDep,
    request: Request,
    background: BackgroundTasks,
) -> dict:
    failed = await session.get(Job, job_id)
    if failed is None or failed.requested_by != user.id:
        raise HTTPException(404)
    generation = await session.get(Generation, failed.generation_id)
    latest_id = await session.scalar(
        select(Job.id)
        .where(Job.generation_id == failed.generation_id)
        .order_by(Job.created_at.desc())
        .limit(1)
    )
    if failed.status != "failed" or failed.id != latest_id or generation.status != "generating":
        raise HTTPException(409)
    job = Job(kind=failed.kind, generation_id=failed.generation_id, requested_by=user.id)
    session.add(job)
    await session.commit()
    background.add_task(dispatch_job, request.app.state, job.id)
    return {"job": {"id": job.id, "status": job.status}}
```

다른 사용자의 작업이면 작업이 있다는 사실을 알리지 않도록 `403` 대신 `404`로 응답한다. 이미 완성된 초안의 작업이거나 그 뒤에 다시 시도한 작업이 있으면 `409`로 응답한다. 입력은 `dispatch_job`에서 새로 만들므로 presigned URL도 새로 발급된다.

## 다른 작업에도 사용하기

### 대상이 다른 작업

아키피디아에는 초안 생성 말고도 문서 등록, 문서 삭제, 구성도 인식 작업이 있다. 작업이 늘어도 접수, 상태 변경, 알림은 같은 코드를 사용하고, 작업마다 다른 부분만 `TaskSpec`으로 추가한다.

이 작업들은 초안이 아니라 초안을 만들 때 참고하는 설계 사례나 제약사항 문서를 대상으로 한다. `jobs`에 두 대상의 ID 컬럼을 더하고 `generation_id`를 비울 수 있게 바꾼 뒤, 셋 중 하나만 채우도록 제약 조건을 추가했다. `retry`도 대상에 맞춰 다시 실행할 수 있는지 확인하고, 그 대상의 ID로 새 작업을 만든다.

```sql
ALTER TABLE jobs ADD CONSTRAINT jobs_one_target
CHECK (num_nonnulls(knowledge_id, generation_id, constraint_document_id) = 1);
```

### 이어서 실행하는 작업

앞 작업이 끝나야 시작할 수 있는 작업도 있다. 설계 사례를 등록할 때는 구성도 그림을 인식하는 서버가 먼저 일하고, 그 결과와 문서를 AI 서버가 함께 분석한다. 실행하는 서버가 다르므로 작업도 `recognize`와 `ingest`로 나누고, `dispatch_job`은 작업의 종류에 따라 요청을 보낼 주소를 고른다.

![구성도를 인식한 결과에 확인할 부분이 있으면 화면에서 확인을 마친 뒤 ingest 작업을 만들고, 없으면 결과를 저장하면서 바로 ingest 작업을 만드는 순서](./images/backend-2-async-job-3.svg)

인식 결과에 사용자가 확인할 부분이 있으면 화면에서 확인을 마쳤을 때 `ingest`를 만든다. 확인할 부분이 없으면 `recognize`의 결과를 저장하면서 바로 만든다.

```python
async def start_follow_up(session: AsyncSession, job: Job, kind: str) -> Job:
    job.status = "succeeded"
    await session.flush()
    next_job = Job(kind=kind, knowledge_id=job.knowledge_id, requested_by=job.requested_by)
    session.add(next_job)
    await session.flush()
    return next_job
```

앞 작업의 상태를 먼저 바꾸는 이유는 [다음 글의 유일 인덱스](/posts/backend-3-job-recovery/)에서 다룬다.

`apply_output`은 이렇게 만든 작업을 돌려준다. `handle_event`는 이 값을 받아 두었다가 커밋한 뒤 작업의 ID를 돌려주도록 바꾼다.

```diff
-async def handle_event(state, job_id: UUID, event: JobEvent) -> None:
+async def handle_event(state, job_id: UUID, event: JobEvent) -> UUID | None:
+    next_job = None
     async with state.sessionmaker() as session:
...
-                await TASKS[job.kind].apply_output(session, job, event.output)
+                next_job = await TASKS[job.kind].apply_output(session, job, event.output)
...
     await publish(state.redis, message)
+    return next_job.id if next_job else None
```

보고를 받는 `job_event`에는 `background: BackgroundTasks` 매개변수를 추가하고, 응답을 보낸 다음 이어지는 작업의 실행을 요청한다.

```python
next_id = await handle_event(request.app.state, job_id, event)
if next_id is not None:
    background.add_task(dispatch_job, request.app.state, next_id)
return {"status": "ok"}
```

앞 작업의 결과와 다음 작업을 한 트랜잭션에 저장하므로, 구성도를 인식한 뒤 다음 작업 없이 멈춘 등록이 생기지 않는다.

## 정리

요청과 작업을 나누면 중간 상태가 생기므로, 무엇을 먼저 저장하고 언제 알릴지를 정해야 한다.

- 화면이 기다릴 수 있는 시간 안에 끝나는 일은 그대로 요청 하나로 처리한다. 나누면 상태를 저장하고 조회하는 코드가 함께 늘어난다.
- 다른 서버를 부르거나 화면에 알리는 일은 커밋 다음에 둔다.
- 화면에 완료로 보이는 순간 결과도 조회되어야 하므로, 결과와 상태는 함께 커밋한다.
- 작업의 종류가 늘어날 것 같으면 종류마다 다른 부분부터 한곳에 모은다.
- 앞 작업에 이어지는 작업은 앞 작업의 결과와 함께 저장한다. 따로 저장하면 그 사이에 멈춘 일을 찾아내는 처리가 또 필요하다.

이제 작업은 요청과 따로 실행되고, 서버가 바뀌어도 상태가 남는다. 하지만 [다시 시도] 요청 두 개가 동시에 들어오면 둘 다 확인을 통과해 작업이 두 개 만들어지고, AI 서버가 응답 없이 멈추면 작업이 `running`에 머문다. 다음 글 [작업이 중복되거나 사라지지 않게 처리하기](/posts/backend-3-job-recovery/)에서 이 문제들을 처리한다.
