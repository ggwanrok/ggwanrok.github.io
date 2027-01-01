---
title: "OpenAPI 스키마로 서비스 사이의 요청 검사하기"
date: 2026-12-31T18:05:00+09:00
series: backend
description: "AI 서버 없이 개발하기 위한 목 실행기를 만들고, 목으로 찾을 수 없는 형식 오류를 AI 서버의 OpenAPI 스키마로 검사하는 방법."
---

아키피디아의 API 서버와 AI 서버는 담당자가 달라 동시에 개발했다. AI 서버가 완성되기 전에는 AI 서버를 흉내 내는 목(Mock)으로 테스트했는데, 문서를 삭제하는 요청에 필수 값이 빠져 있어도 테스트는 모두 통과했다. 목이 요청의 내용을 확인하지 않고 항상 성공을 돌려줬기 때문이다.

이 글에서는 API 서버 안에 목 실행기를 만들고, 목이 놓친 형식 오류를 AI 서버의 OpenAPI 스키마로 찾는다. 마지막에는 스키마가 바뀔 때도 검사하도록 GitHub Actions의 실행 조건을 설정한다.

## 목 실행기 만들기

[오래 걸리는 AI 작업을 비동기로 처리하기](/posts/backend-2-async-job/)에서 API 서버는 AI 서버의 `POST /v1/runs`를 호출하고, AI 서버는 결과를 `POST /internal/jobs/{job_id}/events`로 보고했다. 목 서버를 따로 만들려면 요청을 받고 결과를 다시 보고하는 동작까지 구현해야 한다.

대신 API 서버가 AI 서버를 호출하는 부분만 바꿨다. 목 실행기는 미리 저장한 응답을 읽어, 실제 결과를 처리하는 `handle_event`에 바로 전달한다.

![AI 서버의 주소가 있으면 HTTP로 실행을 요청하고 결과를 보고받으며, 주소가 mock이면 저장한 응답을 읽고, 두 경로가 모두 handle_event에서 결과 검사, 저장, 알림을 처리하는 구조](./images/backend-5-contract-test-1.svg)

바뀌는 것은 HTTP 호출과 응답 데이터뿐이다. 결과를 검사하고 저장하고 알림을 보내는 코드는 실제와 같다.

### 응답 파일

작업 종류마다 응답 파일을 하나씩 둔다. 초안 생성(`propose`)의 응답은 `fixtures/propose.json`에 저장한다.

```json
{
  "output": {
    "proposal_id": "$input.proposal_id",
    "document_id": "$input.document_id",
    "title": "대출 심사 시스템 구축",
    "domain_id": "$input.domain_id",
    "customer": null,
    "version": 1,
    "draft": "$fixture.proposal-draft.json"
  }
}
```

작업마다 달라져야 하는 값은 `$input.`으로 적고 실행할 때 입력 값으로 바꾼다. `$fixture.`는 다른 파일의 내용으로 바꾼다. 초안의 예시 파일은 AI 서버의 폴더(`ai-agent`)에 있는 것을 그대로 복사해 사용한다.

### 목 실행하기

설정에서 AI 서버의 주소를 `mock`으로 지정하면 목 실행기를 사용한다.

```python
async def run_mock(state, body: dict) -> None:
    job_id = UUID(body["job_id"])
    number = zlib.crc32(job_id.bytes) & 0x7FFFFFFF
    run_input = {
        **body["input"],
        "proposal_id": number,
        "document_id": f"PRP-{number % 10000:04d}",
    }
    fixture = json.loads(Path(f"fixtures/{body['task']}.json").read_text())
    output = resolve_refs(fixture["output"], run_input)
    await handle_event(state, job_id, ProgressEvent(type="progress", step="목 실행기 처리 중"))
    next_id = await handle_event(state, job_id, CompletedEvent(type="completed", output=output))
    if next_id is not None:
        await dispatch_job(state, next_id)


def resolve_refs(value, run_input: dict):
    if isinstance(value, dict):
        return {k: resolve_refs(v, run_input) for k, v in value.items()}
    if isinstance(value, list):
        return [resolve_refs(v, run_input) for v in value]
    if isinstance(value, str) and value.startswith("$input."):
        return run_input[value.removeprefix("$input.")]
    if isinstance(value, str) and value.startswith("$fixture."):
        return json.loads(Path("fixtures", value.removeprefix("$fixture.")).read_text())
    return value
```

`dispatch_job`에서는 요청 본문을 만든 뒤 주소를 확인한다.

```python
if state.settings.ai_agent_url == "mock":
    await run_mock(state, body)
    return
```

`proposal_id`는 겹치면 안 되므로 작업 ID로 만든다. `next_id`가 있으면 [이어서 실행하는 작업](/posts/backend-2-async-job/)도 목으로 실행한다. 목을 사용해도 작업이 `queued`, `running`, `succeeded`로 바뀌고 알림이 전송되어, AI 서버 없이 화면까지 개발할 수 있다. `step`에 넣은 문장은 약속한 단계의 코드가 아니어서 화면에는 첫 단계로 표시된다. 초안의 내용처럼 AI 서버에서 읽어 오는 데이터도 주소가 `mock`이면 예시 파일에서 읽는다.

구성도 인식처럼 다른 서버가 실행하는 작업은 주소를 따로 설정하고, `dispatch_job`이 작업의 종류에 따라 주소를 고른다. 완성된 서버부터 하나씩 실제 주소로 바꿀 수 있다.

## 목으로 찾을 수 없는 문제

문서를 삭제하면 API 서버는 AI 서버에 `purge` 작업을 요청한다. AI 서버는 이 요청에서 삭제 사유인 `reason`을 필수로 받는다. 다음 요청에는 `reason`이 없다.

```json
{ "document_id": "FIN-A-01" }
```

목으로 실행하면 이 요청도 성공하지만, 실제 AI 서버는 `400`으로 거절한다. 테스트가 모두 통과해도 문서는 삭제되지 않는다.

목의 응답도 같은 문제가 있다. AI 서버의 응답 형식이 바뀌어도 목은 이전 형식을 계속 돌려주므로, 목으로 만든 화면이 실제 응답을 표시하지 못한다.

두 문제 모두 상대 서버가 받고 돌려주는 형식을 기준으로 검사하면 찾을 수 있다.

## OpenAPI 스키마로 검사하기

### 스키마 만들기

FastAPI는 코드에 작성한 Pydantic 모델로 OpenAPI 문서를 만든다. `ai-agent` 폴더에서 다음 스크립트로 문서를 파일로 저장한다.

```python
spec = json.dumps(create_app().openapi(), ensure_ascii=False, indent=2) + "\n"
Path("openapi.json").write_text(spec, "utf-8")
```

AI 서버의 API를 바꾸면 이 파일도 다시 만들어 같은 PR에 커밋한다. 파일이 코드보다 오래되면 이전 형식으로 검사하게 되므로, 스크립트에 `--check`를 붙이면 파일을 만들지 않고 코드와 같은지만 비교하게 했다.

`purge` 작업의 입력은 다음과 같이 정의되어 있다.

```json
{
  "PurgeInput": {
    "type": "object",
    "additionalProperties": false,
    "properties": {
      "document_id": { "type": "string", "minLength": 1 },
      "reason": { "type": "string", "minLength": 1, "description": "파기 사유" }
    },
    "required": ["document_id", "reason"]
  }
}
```

두 서버의 코드가 같은 저장소에 있어 API 서버의 테스트에서 이 파일을 바로 읽을 수 있다.

### 검사 함수

OpenAPI 3.1의 스키마는 [JSON Schema](https://spec.openapis.org/oas/v3.1.0#schema-object)와 같은 형식이므로 `jsonschema` 라이브러리로 검사할 수 있다.

```python
AI_OPENAPI = Path(__file__).parents[2] / "ai-agent" / "openapi.json"


@pytest.fixture(scope="session")
def ai_schema():
    components = json.loads(AI_OPENAPI.read_text())["components"]

    def check(value: object, name: str) -> None:
        schema = {"$ref": f"#/components/schemas/{name}", "components": components}
        error = next(Draft202012Validator(schema).iter_errors(value), None)
        assert error is None, f"{name}: {error.message} ({list(error.absolute_path)})"

    return check
```

스키마는 `$ref`로 다른 스키마를 참조하므로 `components`를 함께 넣는다. 형식이 다르면 검사한 스키마의 이름과 오류가 테스트 결과에 표시된다.

### 요청 검사하기

작업 종류마다 AI 서버에 보낼 요청을 만들어 검사한다. 요청은 테스트에서 따로 작성하지 않고 `dispatch_job`이 사용하는 `build_request`로 만든다. 테스트에 작성한 요청을 검사하면 실제로 보내는 요청이 달라져도 알 수 없기 때문이다.

```python
async def test_propose_request_matches_ai(app, ai_schema):
    job = await create_propose_job(app)
    body = await build_request(app.state, job.id)
    ai_schema(body, "RunRequest")


async def test_purge_request_matches_ai(app, ai_schema):
    job = await create_purge_job(app)
    body = await build_request(app.state, job.id)
    ai_schema(body, "RunRequest")
```

`RunRequest`는 `POST /v1/runs`가 받는 본문의 스키마다. `task`의 값에 따라 `input`의 형식이 정해진다. `reason`이 빠진 요청으로 실행하면 두 번째 테스트가 다음 오류로 실패한다.

```text
AssertionError: RunRequest: {'job_id': '...', 'task': 'purge', ..., 'input': {'document_id': 'FIN-A-01'}} is not valid under any of the given schemas ([])
```

`RunRequest`는 작업 종류별 형식 가운데 하나와 맞는지 확인하므로, 오류에는 맞는 형식이 없다고만 나온다. 어떤 값이 문제인지 알려면 `input`만 그 작업의 스키마로 검사한다.

```python
ai_schema(body["input"], "PurgeInput")
```

이번에는 빠진 값의 이름이 나온다.

```text
AssertionError: PurgeInput: 'reason' is a required property ([])
```

### 검사가 동작하는지 확인하기

스키마를 잘못 읽으면 모든 요청이 통과할 수 있다. AI 서버가 거절해야 하는 요청이 테스트에서도 실패하는지 확인한다.

```python
async def test_schema_rejects_missing_user(app, ai_schema):
    job = await create_propose_job(app)
    body = {**await build_request(app.state, job.id), "user_id": None}
    with pytest.raises(AssertionError, match="RunRequest"):
        ai_schema(body, "RunRequest")
```

### 목의 응답 검사하기

목이 돌려주는 응답도 같은 스키마로 검사한다.

```python
def test_mock_output_matches_ai(ai_schema):
    run_input = {"proposal_id": 1, "document_id": "PRP-0001", "domain_id": "FIN"}
    fixture = json.loads(Path("fixtures/propose.json").read_text())
    ai_schema(resolve_refs(fixture["output"], run_input), "ProposeOutput")
```

여기의 `ProposeOutput`은 AI 서버가 정의한 결과의 형식이다. 결과는 AI 서버가 보내는 요청이라 보통은 `openapi.json`에 나오지 않는다. AI 서버에서 결과 보고를 [`webhooks`](https://fastapi.tiangolo.com/advanced/openapi-webhooks/)로 선언해 이 형식도 문서에 들어가게 했다.

AI 서버가 응답에 필수 값을 추가하거나 값의 이름과 타입을 바꾸면 이 테스트가 실패한다. 실패한 응답 파일을 새 형식에 맞추면 목으로 개발한 화면도 실제 응답과 같은 데이터를 사용하게 된다.

## 스키마가 바뀔 때도 검사하기

API 서버의 테스트를 `backend` 폴더가 바뀔 때만 실행하면, AI 서버의 담당자가 `openapi.json`을 바꾼 PR에서는 테스트가 실행되지 않는다. 달라진 형식은 나중에 `backend`를 고치는 다른 PR에서 드러난다.

스키마를 바꾸는 PR에서 바로 알 수 있도록 실행 조건에 `openapi.json`을 추가한다.

```yaml
on:
  pull_request:
    paths:
      - "backend/**"
      - "ai-agent/openapi.json"
  push:
    branches: [main]
    paths:
      - "backend/**"
```

`main`에 push할 때의 조건에는 추가하지 않았다. 이 workflow는 `main`에서 [이미지를 만들어 배포](/posts/eks-7-self-hosted-runner/)까지 하는데, AI 서버의 스키마가 바뀌어도 API 서버의 이미지는 같기 때문이다.

## 검사할 수 있는 범위

스키마 검사로는 데이터의 형식만 확인할 수 있다. 예를 들어 요소가 하나도 없는 구성도는 형식이 맞아 검사를 통과하지만, AI 서버는 분석할 내용이 없어 거절한다. 이런 규칙은 API 서버의 코드에서 따로 검사한다. 구성도를 저장할 때 구성요소가 하나 이상 있는지, 연결선이 실제로 있는 구성요소를 가리키는지 확인한다.

## 정리

목은 상대 서버 없이 개발할 수 있게 해 주지만, 보내는 요청이 맞는지는 알려 주지 않는다. 테스트마다 확인할 수 있는 것이 다르다.

| 테스트 | 확인하는 것 | 필요한 것 |
| --- | --- | --- |
| 목을 사용한 테스트 | 작업의 상태 변경, 저장, 알림 | 데이터베이스, Redis, S3 |
| 스키마 검사 | 두 서버가 주고받는 데이터의 형식 | AI 서버의 `openapi.json`, 요청을 만들 데이터베이스 |
| 전체 실행 | 실제 AI 서버의 결과와 화면 | 모든 서버 |

목을 사용한 테스트와 스키마 검사는 PR마다 실행하고, 전체 실행은 두 서버가 연동하는 부분을 바꿀 때 한다. 형식이 달라 생기는 문제는 PR에서 먼저 찾으므로, 전체 실행에서는 형식만으로 알 수 없는 규칙과 결과의 내용을 확인한다.

상대 서버의 스키마가 바뀌었을 때도 이 검사가 실행되는지 함께 확인한다. 내 코드가 바뀔 때만 실행하면 상대 서버에서 생긴 변경을 늦게 알게 된다.

다음 글 [세션 쿠키와 Redis로 로그인 구현하기](/posts/backend-6-session-login/)에서는 지금까지의 API에서 사용자를 확인하는 데 쓴 로그인을 구현한다.
