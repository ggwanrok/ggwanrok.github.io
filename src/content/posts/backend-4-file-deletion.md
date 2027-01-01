---
title: "데이터베이스와 S3의 파일 함께 삭제하기"
date: 2026-12-31T18:04:00+09:00
series: backend
description: "데이터베이스의 행을 삭제하거나 저장하다 실패했을 때 S3 파일이 남지 않도록, 삭제할 파일을 데이터베이스에 기록하고 성공할 때까지 다시 시도하는 방법."
---

아키피디아의 API 서버는 초안을 두 곳에 나눠 저장한다. 초안의 상태와 제목은 데이터베이스에, 사용자가 올린 제안요청서는 S3에 있어 초안을 삭제할 때 양쪽을 모두 지워야 한다. 제안요청서에는 고객의 정보가 들어 있어 원본이 남으면 안 되지만, 데이터베이스의 트랜잭션은 S3에 적용되지 않아 한쪽만 삭제될 수 있다.

이 글에서는 삭제 순서에 따라 생기는 문제를 살펴보고, 삭제할 파일을 초안과 같은 트랜잭션에 기록해 S3에서 삭제될 때까지 다시 시도하는 방법을 구현한다. 초안을 만들지 않고 남은 업로드와, 초안을 저장하다 실패해 남은 파일도 같은 방법으로 정리한다.

## 삭제 순서에 따른 문제

한쪽을 삭제한 뒤 다른 쪽에서 실패하면 하나만 남는다.

![S3 파일을 먼저 삭제하고 커밋에 실패하면 파일 없는 행이 남고, 행을 먼저 삭제하고 S3 삭제에 실패하면 찾을 수 없는 파일이 남는 비교](./images/backend-4-file-deletion-1.svg)

S3 파일을 먼저 삭제하면 커밋에 실패했을 때 되돌릴 수 없다. 화면에는 초안이 그대로 보이지만 원본을 열면 오류가 난다.

데이터베이스에서 먼저 삭제하면 사용자가 보는 화면에는 문제가 없다. 하지만 S3 요청이 실패하거나 그 사이에 서버가 종료되면 파일이 남는다. 파일의 위치를 알려 주던 행이 사라졌으므로 어떤 파일을 지워야 하는지도 알 수 없다.

| 방법 | 실패했을 때 |
| --- | --- |
| S3 파일을 먼저 삭제 | 초안은 남고 원본은 열 수 없음 |
| 커밋한 뒤 S3 파일 삭제 | 파일이 남고, 다시 삭제할 기록이 없음 |
| S3의 파일 목록과 데이터베이스를 비교해 삭제 | 다음 비교에서 삭제되지만 매번 전체 파일을 조회해야 함 |
| 삭제할 파일을 데이터베이스에 기록 | 기록이 남아 있어 다시 삭제할 수 있음 |

여기서는 마지막 방법을 사용한다. [작업을 다시 보내는 방법](/posts/backend-3-job-recovery/)과 같이, 해야 할 일을 트랜잭션 안에 기록하고 나중에 실행하는 구조다.

## 전체 흐름

파일을 삭제하겠다고 기록하는 일과 S3에서 삭제하는 일을 나눈다.

![초안을 삭제하는 트랜잭션에서 행을 삭제하고 file_deletions에 파일 경로를 기록하면, 1분마다 실행되는 정리 작업이 경로를 꺼내 S3 파일을 삭제하고 커밋하는 구조](./images/backend-4-file-deletion-2.svg)

1. 초안을 삭제할 때 S3 파일의 경로를 `file_deletions` 테이블에 함께 저장한다.
2. 1분마다 실행되는 정리 작업이 기록된 경로를 읽어 S3 파일을 삭제한다.
3. S3 삭제에 성공하면 기록을 지우고, 실패하면 남겨 두었다가 다음에 다시 시도한다.

초안을 삭제하는 일과 경로를 기록하는 일이 한 트랜잭션이므로, 초안이 삭제되었다면 삭제할 파일의 기록도 반드시 있다.

## 삭제할 파일 기록하기

### 테이블

삭제할 파일의 경로만 저장하면 되므로 경로를 기본 키로 사용한다.

```python
class FileDeletion(Base):
    __tablename__ = "file_deletions"

    key: Mapped[str] = mapped_column(primary_key=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
```

### 삭제 API

경로를 기록하는 함수는 커밋하지 않는다. 호출하는 쪽의 트랜잭션에 포함되어야 하기 때문이다.

```python
async def delete_files_later(session: AsyncSession, keys: list[str]) -> None:
    rows = [{"key": key} for key in keys]
    await session.execute(insert(FileDeletion).values(rows).on_conflict_do_nothing())


@router.delete("/v1/generations/{generation_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_generation(generation_id: UUID, user: CurrentUserDep, session: SessionDep) -> None:
    generation = await session.get(Generation, generation_id)
    if generation is None or generation.owner_id != user.id:
        raise HTTPException(404)
    await session.delete(generation)
    await delete_files_later(session, [f"generations/{generation_id}/rfp"])
    await session.commit()
```

`insert`는 SQLAlchemy의 PostgreSQL용 함수(`sqlalchemy.dialects.postgresql.insert`)다. `on_conflict_do_nothing`을 붙이면 이미 기록된 경로가 있어도 오류 없이 넘어간다.

사용자는 S3 삭제를 기다리지 않고 응답을 받는다. S3에 문제가 있어도 초안은 바로 목록에서 사라지고, 파일은 나중에 삭제된다.

## 파일 삭제하기

### 기록을 꺼내 삭제하기

정리 작업은 기록을 삭제하고, S3 파일을 삭제한 뒤 커밋한다.

```python
BATCH_SIZE = 1000


async def sweep_file_deletions(state) -> None:
    async with state.sessionmaker() as session:
        batch = select(FileDeletion.key).limit(BATCH_SIZE).with_for_update(skip_locked=True).cte()
        result = await session.scalars(
            delete(FileDeletion)
            .where(FileDeletion.key.in_(select(batch.c.key)))
            .returning(FileDeletion.key)
        )
        if keys := result.all():
            await state.storage.delete(keys)
        await session.commit()
```

기록을 먼저 지우는 것처럼 보이지만 커밋은 S3 삭제가 끝난 뒤에 한다. S3 삭제에서 예외가 발생하면 커밋하지 않고 세션이 닫히면서 롤백되므로 기록이 다시 남는다.

```text
S3 삭제 실패
→ 롤백되어 기록이 남고, 1분 뒤 다시 삭제한다.

S3 삭제 성공, 커밋 실패
→ 기록이 남고, 1분 뒤 이미 없는 파일을 다시 삭제한다.
```

두 번째 경우에도 문제가 없다. S3는 [없는 파일을 삭제해도 성공으로 응답](https://docs.aws.amazon.com/AmazonS3/latest/API/API_DeleteObjects.html)하기 때문이다. 다시 시도해도 안전하므로 어느 단계에서 실패했는지 구분하지 않아도 된다.

여러 서버가 동시에 실행하면 먼저 실행한 쪽이 행을 잠근다. `skip_locked`는 [`FOR UPDATE SKIP LOCKED`](https://www.postgresql.org/docs/current/sql-select.html#SQL-FOR-UPDATE-SHARE)를 붙이는 옵션으로, 나중에 실행한 쪽은 잠긴 행을 기다리지 않고 나머지만 가져간다.

`cte()`는 조회를 `WITH` 절로 나누는 메서드이고, `LIMIT`을 지키기 위해 사용했다. 같은 조회를 `IN`에 바로 넣으면 실행 계획에 따라 여러 번 실행될 수 있다. `SKIP LOCKED`를 붙인 조회는 다시 실행할 때 방금 지운 행을 건너뛰고 다음 행을 가져오므로 `BATCH_SIZE`보다 많이 지우게 된다. CTE로 나누면 한 번만 실행된다.

### S3 응답 확인하기

파일은 `delete_objects`로 한 번에 최대 1,000개까지 삭제할 수 있다. `BATCH_SIZE`를 1000으로 정한 이유다.

```python
async def delete(self, keys: list[str]) -> None:
    async with self._client() as s3:
        res = await s3.delete_objects(
            Bucket=self.bucket,
            Delete={"Objects": [{"Key": key} for key in keys], "Quiet": True},
        )
    if errors := res.get("Errors"):
        raise RuntimeError(f"S3 삭제 실패 {len(errors)}개: {errors[0]['Code']}")
```

`delete_objects`는 일부 파일을 삭제하지 못해도 `200`으로 응답하고, 실패한 파일을 응답 본문의 `Errors`에 담는다. 상태 코드만 확인하면 삭제하지 못한 파일의 기록까지 지워지므로 `Errors`가 있으면 예외를 발생시킨다. `Quiet`는 성공한 파일을 응답에서 빼는 옵션이다.

일부만 실패해도 묶음 전체를 다시 시도한다. 이미 삭제된 파일은 다시 삭제해도 결과가 같다.

### 정리 작업에 추가하기

[이전 글](/posts/backend-3-job-recovery/)에서 만든 `sweep_loop`에 추가하면 1분마다 실행된다. 작업을 다시 보내는 일은 AI 서버가 응답하지 않으면 오래 걸리므로 그보다 앞에 둔다.

```python
        try:
            await sweep_file_deletions(state)
        except Exception:
            log.exception("파일 삭제 실패, 1분 뒤 다시 시도")
```

## 사용하지 않은 업로드 삭제하기

### 기한이 지난 업로드 찾기

초안을 삭제할 때가 아니어도 쓰지 않는 파일이 S3에 남는다. 사용자가 제안요청서를 올린 뒤 초안을 만들지 않고 화면을 닫는 경우다. 업로드한 파일은 임시 경로에 저장하고, 초안을 만들 때 초안의 경로로 복사한다.

```text
uploads/{업로드 ID}/original
→ 업로드한 파일. 24시간 뒤 삭제한다.

generations/{초안 ID}/rfp
→ 초안을 만들 때 복사한 파일. 초안을 삭제할 때 함께 삭제한다.
```

24시간이 지난 업로드도 같은 순서로 삭제한다.

```python
async def sweep_expired_uploads(state) -> None:
    async with state.sessionmaker() as session:
        batch = (
            select(Upload.id)
            .where(Upload.created_at < text("now() - interval '24 hours'"))
            .limit(BATCH_SIZE)
        )
        result = await session.scalars(delete(Upload).where(Upload.id.in_(batch)).returning(Upload.id))
        if ids := result.all():
            await state.storage.delete([f"uploads/{upload_id}/original" for upload_id in ids])
        await session.commit()
```

이 조회에는 `SKIP LOCKED`가 없어 여러 번 실행되어도 같은 행을 고른다. 그래서 CTE로 나누지 않았다. 업로드의 행에 파일의 경로를 만들 수 있는 ID가 있으므로 `file_deletions`에도 따로 기록하지 않는다. 이 함수도 `sweep_loop`에 추가해 1분마다 실행한다.

업로드 API는 행을 먼저 커밋한 뒤 파일을 S3에 올린다. 순서가 반대면 파일을 올린 직후 서버가 종료되었을 때 행이 없어 찾을 수 없다. 행이 먼저 있으면 올리다가 실패해도 24시간 뒤에 파일까지 삭제된다.

### 복사하는 동안 삭제되지 않게 하기

24시간이 거의 지난 업로드로 초안을 만들면, 파일을 복사하는 동안 정리 작업이 원본을 삭제할 수 있다. 업로드를 읽을 때 `FOR SHARE`로 행을 잠그면 초안을 만드는 트랜잭션이 끝날 때까지 정리 작업이 기다린다.

```python
async def usable_upload(session: AsyncSession, user_id: UUID, upload_id: UUID) -> Upload:
    upload = await session.get(Upload, upload_id, with_for_update={"read": True})
    if (
        upload is None
        or upload.owner_id != user_id
        or upload.created_at < datetime.now(UTC) - timedelta(hours=24)
    ):
        raise HTTPException(404, "업로드를 찾을 수 없습니다.")
    return upload
```

`FOR SHARE`는 다른 트랜잭션이 행을 읽는 것은 허용하고 수정하거나 삭제하는 것만 막는다. 같은 업로드로 요청이 동시에 들어와도 서로 기다리지 않는다.

## 저장하다 실패한 초안의 파일 삭제하기

### 복사한 파일만 남는 경우

초안을 만들 때는 업로드한 파일을 초안의 경로로 복사한 뒤 초안을 저장한다. 복사가 끝난 다음 저장에 실패하면 S3의 파일만 남는다. 초안이 없으니 삭제 API로 지울 수 없고, 어느 경로에 복사했는지도 기록되지 않는다.

오류를 잡아 복사한 파일을 지우는 방법으로는 부족하다. 복사한 직후 서버가 종료되면 그 코드도 실행되지 않는다. 그래서 실패한 뒤에 지우는 대신, 복사하기 전에 지울 파일로 먼저 기록하고 저장에 성공하면 그 기록을 지운다.

![file_deletions에 경로를 먼저 커밋하고, 다음 트랜잭션에서 기록 삭제와 S3 복사와 초안 저장을 함께 처리해, 커밋되면 기록이 사라져 파일이 유지되고 실패하면 기록이 남아 정리 작업이 파일을 삭제하는 구조](./images/backend-4-file-deletion-3.svg)

기록을 지우는 일은 초안을 저장하는 트랜잭션에 들어 있다. 커밋되면 초안이 생기면서 기록이 사라진다. 저장에 실패하거나 서버가 종료되면 트랜잭션이 롤백되어 기록이 남고, 정리 작업이 복사한 파일을 삭제한다.

### 복사하기 전에 기록하기

경로를 기록해 커밋하고, 그 기록을 지우는 `DELETE`까지 실행한다. `DELETE`는 커밋하지 않고 남겨 두어 호출한 쪽의 트랜잭션에 포함되게 한다.

```python
async def delete_files_if_failed(session: AsyncSession, keys: list[str]) -> None:
    while True:
        await delete_files_later(session, keys)
        await session.commit()
        result = await session.execute(delete(FileDeletion).where(FileDeletion.key.in_(keys)))
        if result.rowcount == len(keys):
            return
```

커밋한 직후 정리 작업이 실행되면 기록을 먼저 가져갈 수 있다. 이대로 복사하면 실패했을 때 남는 기록이 없다. 그래서 지운 행의 수를 확인하고, 모자라면 다시 기록한다. 아직 복사하기 전이라 정리 작업이 지운 파일은 없다.

`DELETE`를 실행한 행은 트랜잭션이 끝날 때까지 잠긴다. 정리 작업은 잠긴 행을 건너뛰므로 저장하는 중인 초안의 파일을 지우지 않는다.

[이전에 만든 `create`](/posts/backend-2-async-job/)에서는 ID를 먼저 정하고 맨 앞에서 이 함수를 호출한다.

```python
async def create(state, session: AsyncSession, user: CurrentUser, body: GenerationCreate):
    generation_id = uuid4()
    await delete_files_if_failed(session, [f"generations/{generation_id}/rfp"])
    upload = await usable_upload(session, user.id, body.rfp_upload_id)
    generation = Generation(
        id=generation_id,
        owner_id=user.id,
        status="generating",
        domain_id=body.domain_id,
        rfp_filename=upload.filename,
    )
    await state.storage.copy(f"uploads/{upload.id}/original", f"generations/{generation_id}/rfp")
    session.add(generation)
    await session.flush()
    job = await create_job(session, "propose", generation.id, user.id)
    await session.commit()
    return generation, job
```

`delete_files_if_failed`는 커밋을 하므로 `usable_upload`보다 앞에 둔다. 뒤에 두면 업로드의 행에 건 `FOR SHARE` 잠금이 복사하기 전에 풀린다.

## 확인하기

### S3 삭제가 실패했을 때

S3 삭제가 한 번 실패한 뒤 다음 실행에서 삭제되는지 테스트로 확인한다. S3 대신 로컬에서 실행한 MinIO를 사용하고, 첫 번째 삭제만 실패하게 한다.

```python
async def test_file_is_deleted_after_s3_failure(api, app, monkeypatch):
    generation = await create_generation(api)
    key = f"generations/{generation['id']}/rfp"

    async def fail(keys):
        raise RuntimeError("s3 down")

    with monkeypatch.context() as m:
        m.setattr(app.state.storage, "delete", fail)
        res = await api.delete(f"/v1/generations/{generation['id']}")
        assert res.status_code == 204
        with pytest.raises(RuntimeError):
            await sweep_file_deletions(app.state)
    assert await app.state.storage.exists(key)

    await sweep_file_deletions(app.state)
    assert not await app.state.storage.exists(key)
```

S3에 문제가 있어도 삭제 API는 성공하고, 파일은 남아 있다. S3가 돌아온 뒤 정리 작업을 다시 실행하면 파일이 삭제된다.

### 초안 저장이 실패했을 때

이번에는 파일을 복사한 다음 작업을 저장하는 `create_job`에서 오류를 낸다. `request_generation`은 파일을 업로드하고 초안을 요청해 응답을 돌려주는 함수이고, `copied`는 `storage.copy`로 만든 파일의 경로를 모으는 픽스처다.

```python
async def test_copied_file_is_deleted_when_saving_fails(api, app, monkeypatch, copied):
    async def fail(*args):
        raise RuntimeError("db down")

    monkeypatch.setattr(generation_service, "create_job", fail)
    res = await request_generation(api)
    assert res.status_code == 500
    assert await app.state.storage.exists(copied[0])

    await sweep_file_deletions(app.state)
    assert not await app.state.storage.exists(copied[0])
```

초안은 저장되지 않았지만 복사한 파일의 기록이 남아 있어, 정리 작업을 실행하면 파일이 삭제된다.

## 정리

트랜잭션으로 묶을 수 없는 저장소가 끼어 있으면, 어느 쪽을 먼저 지울지 고르는 것만으로는 해결되지 않는다.

- 끝나지 않은 일이 남는 곳을 데이터베이스로 정한다. 기록이 있으면 다시 시도할 수 있고, 얼마나 밀렸는지도 조회할 수 있다.
- 저장소에 먼저 쓰고 데이터베이스에 저장해야 하면, 쓰기 전에 지울 것으로 기록하고 저장할 때 그 기록을 지운다. 어디에서 멈춰도 무엇을 지울지 알 수 있다.
- 외부 저장소의 응답은 상태 코드뿐 아니라 항목마다 성공했는지까지 본 다음 기록을 지운다.
- 지우는 쪽과 사용하는 쪽이 같은 파일을 동시에 다룰 수 있으면 잠금으로 순서를 정한다.

이 방법은 S3뿐 아니라 다른 서비스의 API를 호출할 때도 사용할 수 있다. 해야 할 일을 데이터와 같은 트랜잭션에 기록하고, 여러 번 실행해도 결과가 같게 만들면 된다.

다음 글 [OpenAPI 스키마로 서비스 사이의 요청 검사하기](/posts/backend-5-contract-test/)에서는 AI 서버로 보내는 요청의 형식이 맞는지 테스트에서 확인한다.
