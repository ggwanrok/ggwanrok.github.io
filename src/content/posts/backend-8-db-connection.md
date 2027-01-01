---
title: "외부 응답을 기다리는 동안 DB 연결 반납하기"
date: 2027-01-01T00:08:00+09:00
series: backend
description: "느린 외부 응답을 기다리는 요청이 데이터베이스 연결을 모두 차지하는 과정을 살펴보고, 기다리기 전에 세션을 닫아 연결을 반납하는 방법."
---

제안요청서로 아키텍처 초안을 만드는 아키피디아에서 초안을 열면, API 서버는 데이터베이스에서 초안의 주인을 확인하고, 초안의 내용은 AI 서버에서 가져온다. 데이터베이스 조회는 금방 끝나지만 AI 서버의 응답은 30초까지 기다릴 수 있다. 이 시간 동안 데이터베이스 연결을 잡고 있으면, 초안을 여는 요청 열 건만으로 연결이 모두 사용되어 관계없는 요청까지 멈출 수 있다.

이 글에서는 요청 하나가 연결을 언제부터 언제까지 잡고 있는지 살펴보고, 외부 응답을 기다리기 전에 연결을 반납하도록 바꾼다. 반납하면 안 되는 경우와, 연결을 잡고 있지 않은지 테스트하는 방법도 다룬다.

## 요청이 연결을 잡고 있는 시간

같은 요청이라도 세션을 언제 닫는지에 따라 연결을 잡고 있는 시간이 달라진다.

![세션을 닫지 않으면 조회부터 AI 응답을 받을 때까지 연결을 잡고 있고, 기다리기 전에 닫으면 조회하는 동안에만 연결을 잡고 있는 비교](./images/backend-8-db-connection-1.svg)

### 세션과 연결

SQLAlchemy의 세션과 데이터베이스 연결은 다르다. 세션을 만들어도 연결은 아직 사용하지 않는다. [세션은 처음 쿼리를 실행할 때 풀에서 연결을 빌리고](https://docs.sqlalchemy.org/en/20/orm/session_basics.html), 커밋하거나 롤백하거나 세션을 닫을 때 반납한다. 조회만 해도 트랜잭션이 시작되므로, 조회가 끝났다고 연결이 반납되지는 않는다.

API에서 사용하는 세션은 다음 의존성으로 만든다.

```python
async def get_session(request: Request) -> AsyncIterator[AsyncSession]:
    async with request.app.state.sessionmaker() as session:
        yield session


SessionDep = Annotated[AsyncSession, Depends(get_session)]
```

`async with`를 벗어날 때 세션이 닫히는데, 그 시점은 API 함수가 끝난 뒤다. 따라서 따로 닫지 않으면 첫 쿼리부터 요청이 끝날 때까지 연결을 잡고 있다.

### 초안을 여는 요청

초안을 여는 API는 처음에 다음과 같은 순서로 작성할 수 있다.

```python
async def get_proposal(state, session: AsyncSession, user: CurrentUser, generation_id: UUID) -> dict:
    generation = await session.get(Generation, generation_id)
    if generation is None or generation.owner_id != user.id or generation.proposal_id is None:
        raise HTTPException(404)
    return await fetch_proposal(state, generation.proposal_id)


async def fetch_proposal(state, proposal_id: int) -> dict:
    async with httpx.AsyncClient(timeout=30) as client:
        res = await client.get(
            f"{state.settings.ai_agent_url}/v1/proposals/{proposal_id}",
            headers=internal_headers(state.settings),
        )
    res.raise_for_status()
    return res.json()
```

`internal_headers`는 [이전 글](/posts/backend-7-service-token/)에서 만든, AI 서버에 보낼 토큰을 헤더에 넣는 함수다. AI 서버가 응답하지 않을 때 `502`로 바꿔 응답하는 처리는 생략했다.

데이터베이스가 필요한 부분은 첫 줄의 조회뿐이지만 연결은 `fetch_proposal`이 끝날 때까지 반납되지 않는다. 이때 PostgreSQL에서 연결의 상태를 조회하면, 실행 중인 쿼리 없이 트랜잭션만 열려 있는 `idle in transaction`으로 나온다.

```console
app=> SELECT state, query FROM pg_stat_activity WHERE datname = 'app' AND pid <> pg_backend_pid();
        state        |                  query
---------------------+-----------------------------------------
 idle in transaction | SELECT generations.id, ... FROM generations
(1 row)
```

## 연결이 부족해지는 과정

API 서버의 연결 풀은 [데이터베이스 계정의 연결 한도](/posts/eks-4-probe-rolling-update/)에 맞춰 최대 10개로 정했다. [`lifespan`에서 엔진을 만들 때](/posts/backend-1-modular-monolith/) 다음과 같이 지정한다.

```python
create_async_engine(url, pool_pre_ping=True, pool_size=5, max_overflow=5)
```

`pool_size`와 요청이 몰릴 때 더 여는 `max_overflow`를 더한 10개가 최대다. `pool_pre_ping`은 연결을 빌려주기 전에 살아 있는지 확인하는 옵션이다.

AI 서버가 느려진 상태에서 초안을 여는 요청이 열 건 들어오면 다음과 같이 된다.

![초안을 여는 요청 열 건이 연결 10개를 모두 잡고 AI 응답을 기다리는 동안, 목록 조회와 저장, /readyz가 빈 연결을 기다리는 구조](./images/backend-8-db-connection-2.svg)

1. 초안을 여는 요청 열 건이 연결 10개를 하나씩 잡고 AI 서버의 응답을 기다린다.
2. 목록 조회나 저장처럼 AI 서버와 관계없는 요청도 빈 연결이 생길 때까지 기다린다.
3. `/readyz`도 같은 풀의 연결로 데이터베이스를 확인하므로 실패한다. `readinessProbe`가 계속 실패하면 파드가 Service에서 빠져 요청을 받지 못한다.

연결을 30초 동안 얻지 못한 요청은 다음 오류로 실패한다. 30초는 SQLAlchemy의 [`pool_timeout`](https://docs.sqlalchemy.org/en/20/core/pooling.html) 기본값이다.

```text
sqlalchemy.exc.TimeoutError: QueuePool limit of size 5 overflow 5 reached, connection timed out, timeout 30.00
```

데이터베이스에서 실행 중인 쿼리는 거의 없으므로 CPU 사용률을 보면 한가하다. 데이터베이스가 느린 것이 아니라 사용하지 않는 연결을 돌려주지 않는 것이 문제다.

필요한 연결 수는 초당 요청 수에 연결을 잡고 있는 시간을 곱해 어림할 수 있다.

| 초당 요청 | 연결을 잡는 시간 | 필요한 연결 |
| --- | --- | --- |
| 1건 | 30초 | 30개 |
| 1건 | 0.01초 | 0.01개 |
| 100건 | 0.01초 | 1개 |

연결 수를 늘려도 잡고 있는 시간이 그대로면 요청이 조금만 늘어도 다시 부족해진다. 계정의 한도 50개를 AI 서버와 함께 쓰고 배포하는 동안에는 파드가 두 배가 되므로 크게 늘릴 수도 없다. 그래서 잡고 있는 시간을 줄인다.

## 기다리기 전에 세션 닫기

### 연결 반납하기

권한을 확인하고 필요한 값을 읽은 뒤, AI 서버를 호출하기 전에 세션을 닫는다.

```python
async def get_proposal(state, session: AsyncSession, user: CurrentUser, generation_id: UUID) -> dict:
    generation = await session.get(Generation, generation_id)
    if generation is None or generation.owner_id != user.id or generation.proposal_id is None:
        raise HTTPException(404)
    await session.close()
    return await fetch_proposal(state, generation.proposal_id)
```

`session.close()`를 호출하면 트랜잭션이 끝나고 연결이 풀로 돌아간다. AI 서버를 기다리는 요청이 아무리 많아도 다른 요청은 데이터베이스를 사용할 수 있다. S3에서 파일을 읽어 전달하는 API도 같은 순서로 바꾼다. 권한은 데이터베이스에서 확인하고, 연결을 반납한 뒤 파일을 읽는다.

### 닫은 뒤에 사용할 수 있는 값

세션을 닫아도 이미 읽은 컬럼의 값은 객체에 남아 있어 `generation.proposal_id`를 그대로 사용할 수 있다. 하지만 아직 읽지 않은 관계에 접근하면 세션이 없어 조회할 수 없다.

| 닫은 뒤에 하는 일 | 결과 |
| --- | --- |
| 이미 읽은 컬럼 사용 | 그대로 사용할 수 있음 |
| 읽지 않은 관계에 접근 | `DetachedInstanceError` |
| 같은 세션으로 다시 쿼리 | 연결을 새로 빌려 실행 |

응답을 받은 뒤 데이터베이스에 저장해야 하면 그때 다시 쿼리를 실행한다. 다만 기다리는 동안 다른 요청이 데이터를 바꿨을 수 있으므로, 처음에 읽은 값으로 저장하지 않고 다시 조회해 상태를 확인한다.

## 연결을 잡고 있어야 하는 경우

기다리는 동안 다른 요청이 행을 바꾸지 못하게 막아야 하면 연결을 반납할 수 없다. 행 잠금은 트랜잭션이 끝날 때 풀리기 때문이다.

초안을 만들 때 업로드한 파일을 복사하는 부분이 그렇다. [파일을 복사하는 동안 정리 작업이 원본을 삭제하지 못하도록](/posts/backend-4-file-deletion/) 업로드의 행을 `FOR SHARE`로 잠근다. 복사하기 전에 연결을 반납하면 잠금도 풀려, 복사가 끝나기 전에 원본이 삭제될 수 있다.

| 기다리는 동안 | 연결 |
| --- | --- |
| 읽은 값만 있으면 되는 경우 | 기다리기 전에 반납 |
| 다른 트랜잭션이 행을 바꾸면 안 되는 경우 | 잠근 채로 기다림 |

잠근 채로 기다려야 하면 그 시간이 짧은 작업인지 확인한다. 파일 복사는 S3 안에서 처리되어 API 서버가 파일을 내려받지 않으므로 기다리는 시간이 짧다. AI 작업처럼 오래 걸리는 일은 잠금 대신 [작업의 상태를 저장하고 나눠 처리](/posts/backend-2-async-job/)한다.

잠가야 하는 요청에서 AI 서버도 조회해야 하면 조회를 앞에 둔다. 앞의 글에서는 생략했지만, 초안을 만들 때는 사용자가 고른 업무 도메인이 있는지 AI 서버에 먼저 묻고, 답을 받은 뒤 업로드를 잠근다. 세션은 첫 쿼리를 실행할 때 연결을 빌리므로 AI 서버를 기다리는 동안에는 연결을 쓰지 않는다.

## 테스트로 확인하기

`session.close()` 한 줄은 코드를 고치다가 빠지기 쉽고, 빠져도 응답은 똑같다. 그래서 AI 서버를 호출하는 순간 사용 중인 연결 수를 확인하는 테스트를 만든다.

```python
async def test_no_connection_is_held_while_waiting(api, app, generation_id, monkeypatch):
    held = []

    async def fake_fetch(state, proposal_id):
        held.append(state.engine.pool.checkedout())
        return {"id": proposal_id}

    monkeypatch.setattr(generation_service, "fetch_proposal", fake_fetch)
    res = await api.get(f"/v1/generations/{generation_id}/proposal")

    assert res.status_code == 200
    assert held == [0]
```

`checkedout()`은 풀에서 빌려 간 연결 수를 돌려준다. `session.close()`를 지우고 실행하면 연결을 하나 잡고 있어 테스트가 실패한다.

```text
    assert held == [0]
E   assert [1] == [0]
```

느린 응답을 만들거나 요청을 열 건 보내지 않아도, 기다리는 순간의 연결 수만 보면 문제가 있는지 알 수 있다. 외부 응답을 기다리는 API를 추가할 때마다 같은 테스트를 추가한다.

## 정리

요청 하나에 느린 부분과 데이터베이스 조회가 함께 있으면 순서를 다음과 같이 정한다.

- 데이터베이스에서 확인할 것을 먼저 모두 확인하고, 연결을 반납한 뒤 외부 응답을 기다린다.
- 외부 응답이 데이터베이스의 값과 관계없으면 첫 쿼리보다 먼저 받는다.
- 기다리는 동안 데이터가 바뀌면 안 될 때만 잠근 채로 기다리고, 그 시간이 짧은지 확인한다.
- 연결이 부족하다는 오류가 나오면 풀의 크기보다 연결을 잡고 있는 시간을 먼저 본다. `pg_stat_activity`에 `idle in transaction`이 많으면 쿼리를 실행하지 않으면서 연결을 잡고 있는 요청이 있다는 뜻이다.

연결을 오래 잡지 않아도 요청이 지나치게 많으면 연결은 부족해진다. 같은 오류가 반복된 재연결 때문에 생긴 경우는 [SSE 재연결이 반복되는 문제 해결하기](/posts/realtime-3-reconnect-storm/)에서 다룬다.

연결을 반납해도 AI 서버를 기다리는 요청의 응답은 여전히 늦다. 다음 글 [요청마다 ID를 붙여 로그로 따라가기](/posts/backend-9-request-log/)에서는 어느 요청이 얼마나 걸렸는지 로그로 남기고 찾는다.
