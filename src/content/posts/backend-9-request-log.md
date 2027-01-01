---
title: "요청마다 ID를 붙여 로그로 따라가기"
date: 2027-01-01T00:15:00+09:00
series: backend
description: "요청마다 ID가 담긴 JSON 한 줄을 로그에 남기고, 오류 응답의 요청 ID와 오래 걸리는 작업의 작업 ID로 로그를 찾는 방법."
---

아키피디아의 사용자가 초안 목록이 열리지 않는다고 알려 오면 그 요청의 로그부터 찾아야 한다. 하지만 서버의 로그에는 같은 시각에 들어온 여러 사용자의 요청이 섞여 있다. 다음은 uvicorn이 기본으로 남기는 로그에서 스택 추적을 뺀 것이다.

```text
INFO:     10.0.3.17:41022 - "GET /api/v1/generations HTTP/1.1" 500 Internal Server Error
ERROR:    Exception in ASGI application
INFO:     10.0.3.17:41030 - "GET /api/v1/generations HTTP/1.1" 200 OK
INFO:     10.0.3.17:41036 - "GET /api/v1/generations HTTP/1.1" 500 Internal Server Error
ERROR:    Exception in ASGI application
```

목록을 조회하다 오류가 두 번 났다는 것은 알 수 있지만, 언제 났는지, 누가 보낸 요청인지는 나오지 않는다. 앞에 찍힌 주소도 사용자가 아니라 요청을 전달한 Ingress의 주소다. 이 글에서는 요청마다 ID를 붙여 로그와 오류 응답을 잇고, 몇 분 뒤에 끝나는 AI 작업까지 따라갈 수 있게 만든다.

## 요청 ID가 지나는 길

요청 ID는 요청이 들어올 때 한 번 정하고, 그 요청에서 남는 모든 기록에 똑같이 적는다.

![Ingress가 요청에 X-Request-ID를 붙여 API 서버로 넘기면, API 서버가 요청 로그와 오류 로그, 오류 응답에 같은 ID를 적고 응답은 Ingress를 거쳐 브라우저로 돌아가는 구조](./images/backend-9-request-log-1.svg)

ID는 요청이 처음 도착하는 Ingress에서 만든다. ingress-nginx는 [요청에 `X-Request-ID` 헤더가 없으면 임의의 값을 넣어](https://kubernetes.github.io/ingress-nginx/user-guide/nginx-configuration/configmap/#generate-request-id) 서버로 넘긴다. API 서버는 이 값을 로그에 적고 응답에도 담는다. 응답에 있는 ID를 알면 그 요청에서 남은 로그를 모두 찾을 수 있다.

## 로그 한 줄의 모양

로그를 찾거나 세려면 줄마다 같은 형식이어야 한다. 한 줄을 JSON 객체 하나로 남기면 값에 공백이나 따옴표가 들어 있어도 필드를 정확히 꺼낼 수 있다.

```json
{"ts": "2026-12-10T10:21:07.412038+00:00", "level": "INFO", "logger": "app.request", "msg": "request", "request_id": "8f2c…", "method": "GET", "path": "/api/v1/generations", "status": 200, "duration_ms": 41.2, "user_id": "2b7e…"}
```

필드는 로그를 보며 답해야 하는 질문에 맞춰 정했다.

| 질문 | 필드 |
| --- | --- |
| 언제 일어난 일인가 | `ts` |
| 이 오류는 어느 요청에서 났는가 | `request_id` |
| 누가 어떤 요청을 보냈는가 | `user_id`, `method`, `path` |
| 성공했는가, 얼마나 걸렸는가 | `status`, `duration_ms` |
| 같은 일이 얼마나 자주 일어나는가 | `msg` |

`msg`에는 ID나 숫자를 넣지 않는다. "작업 3f2a 실패"처럼 값이 섞이면 같은 일도 줄마다 문장이 달라져 개수를 셀 수 없다. 값은 따로 필드로 남긴다.

## 모든 로그에 요청 ID 넣기

### ContextVar에 저장하기

요청 ID는 API 함수보다 먼저 요청을 받는 미들웨어에서 읽지만, 로그는 API 함수나 그 안에서 부르는 함수에서 남긴다. 함수마다 ID를 매개변수로 넘기는 대신, 요청마다 따로 보관되는 변수에 넣어 두고 로그를 만들 때 꺼낸다.

전역 변수에 넣으면 안 된다. [이벤트 루프](/posts/os-thread-pool-event-loop/)는 한 요청이 `await`로 기다리는 동안 다른 요청을 실행하므로, 나중에 온 요청이 값을 덮어쓴다.

![전역 변수에 저장하면 요청 A가 기다리는 동안 요청 B가 값을 덮어써 A의 로그에 B의 ID가 남고, ContextVar에 저장하면 요청마다 값이 따로 있어 A의 로그에 A의 ID가 남는 비교](./images/backend-9-request-log-2.svg)

파이썬의 [`ContextVar`](https://docs.python.org/3/library/contextvars.html)는 `asyncio`가 번갈아 실행하는 단위인 태스크마다 값을 따로 보관한다. uvicorn은 요청마다 태스크를 새로 만들어 실행하므로, 요청에서 저장한 값은 그 요청에서만 보인다.

### JSON으로 출력하기

`logging`의 `Formatter`가 로그 한 줄을 만들 때 `ContextVar`에서 요청 ID를 꺼내 넣는다.

```python
import json
import logging
import sys
from contextvars import ContextVar
from datetime import UTC, datetime

request_id_var: ContextVar[str | None] = ContextVar("request_id", default=None)


class JsonFormatter(logging.Formatter):
    def format(self, record: logging.LogRecord) -> str:
        data = {
            "ts": datetime.fromtimestamp(record.created, UTC).isoformat(),
            "level": record.levelname,
            "logger": record.name,
            "msg": record.getMessage(),
        }
        if request_id := request_id_var.get():
            data["request_id"] = request_id
        data.update(getattr(record, "fields", {}))
        if record.exc_info:
            data["exc"] = self.formatException(record.exc_info)
        return json.dumps(data, ensure_ascii=False, default=str)


def setup_logging(level: str) -> None:
    handler = logging.StreamHandler(sys.stdout)
    handler.setFormatter(JsonFormatter())
    root = logging.getLogger()
    root.handlers = [handler]
    root.setLevel(level.upper())
    for name in ("uvicorn", "uvicorn.error", "uvicorn.access"):
        logging.getLogger(name).handlers = []
        logging.getLogger(name).propagate = True
    logging.getLogger("uvicorn.access").disabled = True
```

로그를 남기는 쪽은 지금까지처럼 `log.info()`를 부르면 된다. 필드를 더하고 싶으면 `extra={"fields": {...}}`로 넘긴다. 오류의 스택 추적도 `exc` 필드에 담기므로 여러 줄로 나뉘지 않는다.

uvicorn의 로그도 같은 형식으로 나오도록 uvicorn의 핸들러를 지우고 루트 로거로 넘긴다(`propagate`). 요청마다 한 줄씩 남기는 `uvicorn.access`는 다음에 만들 미들웨어가 대신하므로 꺼 둔다. 파일로 저장하지 않고 표준 출력으로 내보내면 쿠버네티스가 파드별로 모아 `kubectl logs`로 보여 준다.

## 요청마다 한 줄 남기기

### 미들웨어

미들웨어에서 요청 ID를 읽어 저장하고, 요청이 끝나면 로그 한 줄을 남긴다.

ASGI는 uvicorn 같은 서버와 앱이 요청과 응답을 주고받는 규격이다. ASGI 미들웨어는 요청 정보가 담긴 `scope`와 본문을 받는 `receive`, 응답을 보내는 `send`를 받는다. 응답은 상태 코드와 헤더가 담긴 `http.response.start` 메시지부터 나가므로, `send`를 감싸 상태 코드를 기억하고 응답 헤더에 ID를 넣는다.

FastAPI의 바탕이 되는 Starlette의 `BaseHTTPMiddleware`를 쓰면 코드가 짧아지지만, 안쪽의 앱을 별도의 태스크에서 실행하고 응답을 넘겨받아 다시 내보낸다. SSE처럼 오래 이어지는 응답이 이 과정을 거치지 않도록 ASGI 미들웨어로 작성했다.

```python
import time
import uuid

log = logging.getLogger("app.request")
QUIET_PATHS = {"/healthz", "/readyz", "/metrics"}


class RequestLogMiddleware:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        headers = dict(scope["headers"])
        request_id = headers.get(b"x-request-id", b"").decode("latin-1") or str(uuid.uuid4())
        context = request_id_var.set(request_id)
        status, started, start = 500, False, time.perf_counter()

        async def send_with_id(message):
            nonlocal status, started
            if message["type"] == "http.response.start":
                status, started = message["status"], True
                message["headers"] = [*message["headers"], (b"x-request-id", request_id.encode("latin-1"))]
            await send(message)

        try:
            await self.app(scope, receive, send_with_id)
        except Exception:
            log.exception("unhandled error")
            if not started:
                await problem_response(500)(scope, receive, send_with_id)
        finally:
            if route_path(scope) not in QUIET_PATHS:
                fields = {
                    "method": scope["method"],
                    "path": scope["path"],
                    "status": status,
                    "duration_ms": round((time.perf_counter() - start) * 1000, 1),
                }
                if user_id := scope.get("state", {}).get("user_id"):
                    fields["user_id"] = user_id
                log.info("request", extra={"fields": fields})
            request_id_var.reset(context)
```

`problem_response`와 `route_path`는 뒤에서 만든다. Starlette의 응답 객체도 ASGI 앱이라, `scope`와 `receive`, `send`를 넘겨 호출하면 응답이 전송된다. 로그 설정과 미들웨어는 [앱을 만드는 `create_app`](/posts/backend-1-modular-monolith/)에서 등록하고, `Settings`에는 `log_level: str = "INFO"`를 추가한다.

```python
setup_logging(settings.log_level)
app.add_middleware(RequestLogMiddleware)
```

ASGI는 헤더를 바이트로 넘기므로, 바이트 하나를 글자 하나로 읽는 `latin-1`로 바꿔 쓴다. 헤더에 ID가 있으면 그대로 쓰고, Ingress를 거치지 않은 요청이면 새로 만든다. 클라이언트가 직접 적어 보낸 ID도 그대로 들어오므로, 이 값은 로그를 찾는 데만 쓰고 사용자나 권한을 확인하는 데는 쓰지 않는다.

로그를 `finally`에서 남기므로 처리하지 못한 예외가 나도 요청 한 줄은 남는다. 응답을 보내기 시작한 뒤에 난 예외는 상태 코드를 바꿀 수 없어 `status`에 이미 보낸 값이 남는다. 이런 요청은 `unhandled error` 로그로 찾는다.

`duration_ms`가 사용자가 기다린 시간과 다른 요청도 있다.

- 초안 생성처럼 응답한 뒤 `BackgroundTasks`로 AI 서버를 호출하는 요청에는 그 시간까지 들어간다.
- [알림을 보내는 SSE](/posts/realtime-1-sse/)는 연결이 끊길 때 한 줄이 남고, `duration_ms`에는 연결되어 있던 시간이 들어간다.

### 사용자 ID

누가 보낸 요청인지는 [로그인한 사용자를 확인하는 의존성](/posts/backend-6-session-login/)이 알고 있다. `get_current_user`의 `return user` 앞에서 `request.state`에 사용자 ID를 넣으면 미들웨어가 `scope["state"]`에서 꺼낸다.

```python
request.state.user_id = str(user.id)
```

세션으로 확인한 값이므로, 요청 헤더를 꾸며 보내도 로그의 `user_id`는 바뀌지 않는다.

### 상태 확인 요청 제외하기

컨테이너의 상태를 확인하는 [프로브](/posts/eks-4-probe-rolling-update/)는 10초나 20초마다, 지표를 모으는 [Prometheus](/posts/eks-9-prometheus/)는 15초마다 요청을 보낸다. 이 로그까지 남기면 사용자의 요청을 찾기 어려우므로 `/healthz`와 `/readyz`, `/metrics`는 제외한다.

경로를 비교할 때는 `root_path`에 주의한다. [Ingress는 `/api`를 제거하고 넘기므로](/posts/eks-2-kustomize/), FastAPI가 만드는 API 문서가 올바른 주소로 요청하도록 uvicorn의 `root_path`를 `/api`로 설정했다. 그러면 로그의 `path`에는 외부에서 요청한 주소가 남지만, 프로브가 보낸 `/healthz`도 서버에서는 `/api/healthz`가 된다. 비교하기 전에 앞부분을 떼어 낸다.

```python
def route_path(scope) -> str:
    return scope["path"].removeprefix(scope.get("root_path", ""))
```

## 오류 응답에 ID 담기

응답 헤더의 ID는 본문만 복사해 전달하면 빠진다. 오류 응답의 본문에도 같은 ID를 담으면, 받은 오류 내용만으로 로그를 찾을 수 있다.

```python
from http import HTTPStatus

from fastapi import Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException


def problem_response(status: int, detail: str | None = None, headers=None) -> JSONResponse:
    body = {"title": HTTPStatus(status).phrase, "status": status, "request_id": request_id_var.get()}
    if detail:
        body["detail"] = detail
    return JSONResponse(body, status_code=status, headers=headers, media_type="application/problem+json")


@app.exception_handler(StarletteHTTPException)
async def http_error(_: Request, exc: StarletteHTTPException) -> JSONResponse:
    return problem_response(exc.status_code, exc.detail, exc.headers)


@app.exception_handler(RequestValidationError)
async def validation_error(_: Request, exc: RequestValidationError) -> JSONResponse:
    return problem_response(422, "입력값이 올바르지 않습니다.")
```

형식은 HTTP API의 오류 응답을 정한 [RFC 9457](https://www.rfc-editor.org/rfc/rfc9457.html)을 따르고 `request_id`를 추가했다. `problem_response`는 함수 밖에 정의하고, 두 예외를 처리하는 함수는 `create_app` 안에서 등록한다. 나머지 예외는 미들웨어가 처리한다.

| 예외 | 나는 경우 |
| --- | --- |
| `StarletteHTTPException` | API 함수에서 낸 `HTTPException`, 없는 주소의 `404`, 허용하지 않은 메서드의 `405` |
| `RequestValidationError` | 입력값이 형식에 맞지 않는 `422` |
| 그 밖의 예외 | 처리하지 못한 오류. 응답을 보내기 전이면 앞의 미들웨어가 `500`으로 응답 |

FastAPI의 `HTTPException`은 Starlette의 것을 상속한다. FastAPI의 것만 등록하면 없는 주소의 `404`는 걸리지 않아 본문에 ID가 없는 응답이 나간다.

`405`에는 허용하는 메서드를 알려 주는 `Allow` 헤더가 필요하므로, 예외에 들어 있는 헤더도 응답에 넘긴다.

오류가 나는 목록 조회를 [로그인할 때 저장한 쿠키](/posts/backend-6-session-login/)로 요청하면 헤더와 본문에 같은 ID가 들어 있다.

```console
$ curl -s -i -b cookies.txt https://app.example.com/api/v1/generations
HTTP/2 500
content-type: application/problem+json
x-request-id: 5f0c…

{"title":"Internal Server Error","status":500,"request_id":"5f0c…"}
```

스택 추적은 응답에 넣지 않는다. 자세한 내용은 응답의 ID로 로그에서 찾는다. Ingress가 직접 보내는 `502` 같은 응답에는 이 본문이 없으므로, [어디에서 보낸 응답인지](/posts/eks-11-troubleshooting/)부터 구분한다.

## 요청이 끝난 뒤의 작업 따라가기

초안 생성은 [`202`로 먼저 응답하고 몇 분 뒤에 끝난다](/posts/backend-2-async-job/). 초안을 만드는 동안 이 요청은 이미 끝났고, AI 서버가 결과를 보고할 때는 새 요청이 들어와 ID도 달라진다. 요청 ID만으로는 둘을 이을 수 없다.

![초안 생성 요청과 몇 분 뒤의 결과 보고는 요청 ID가 서로 다르지만, 202 응답과 작업 요청, AI 서버의 로그, 결과 보고에는 같은 작업 ID가 들어 있는 순서](./images/backend-9-request-log-3.svg)

처음부터 끝까지 바뀌지 않는 값은 작업 ID다. 초안 생성의 `202` 응답에 들어 있고, AI 서버에 작업을 요청할 때도 함께 보낸다. AI 서버가 결과를 보고하는 주소는 `/internal/jobs/{job_id}/events`이므로, 보고를 받은 요청의 로그에도 작업 ID가 남는다. 처음의 초안 생성 요청은 주소가 `/v1/generations`라 로그에 작업 ID가 없다. 이 요청은 `user_id`와 `method`, `path`로 찾는다.

작업을 요청하다 거절되거나 예외가 나면 [`dispatch_job`](/posts/backend-3-job-recovery/)이 로그를 남긴다. 메시지에 넣던 작업 ID와 상태 코드를 필드로 옮긴다. AI 서버는 입력이 잘못되면 어느 값이 왜 잘못되었는지를 응답 본문에 적어 보내므로 앞의 500자도 함께 남긴다. 이 본문에는 보낸 값이 들어 있지 않다.

```python
# 거절된 경우
fields = {"job_id": str(job_id), "status": res.status_code, "body": res.text[:500]}
log.warning("작업 실행 요청 거절", extra={"fields": fields})

# 예외가 난 경우
log.exception("작업 실행 요청 실패", extra={"fields": {"job_id": str(job_id)}})
```

AI 서버는 작업을 시작할 때와 실패했을 때, 결과를 보고하지 못했을 때 작업 ID를 로그에 남긴다. 작업 하나의 로그를 두 서버에서 찾으면 어디까지 진행되었는지 알 수 있다.

```bash
$ kubectl logs deployment/backend --since=1h | grep "$JOB_ID"
$ kubectl logs deployment/ai-agent --since=1h | grep "$JOB_ID"
```

`backend`는 API 서버, `ai-agent`는 AI 서버다. `JOB_ID`에는 `202` 응답에 있던 값이나, 초안 ID로 `jobs` 테이블에서 찾은 값을 넣는다. API 서버에서는 작업 ID가 필드나 요청한 주소에 있고, AI 서버의 로그는 JSON이 아니라 문장이므로 줄 전체에서 찾는 `grep`을 쓴다.

## 로그에 남기지 않을 것

로그는 `kubectl logs`를 실행할 수 있는 사람이 모두 볼 수 있다. 복사해서 바로 쓸 수 있는 비밀값은 적지 않는다.

- 쿠키와 `Authorization`, `X-Internal-Token` 헤더는 남기지 않는다. 세션 토큰이 로그에 있으면 로그를 본 사람이 그 사용자로 로그인할 수 있다.
- 비밀번호가 들어 있는 로그인과 가입 요청의 본문은 남기지 않는다.
- 서명된 주소도 비밀값으로 다룬다. [S3의 presigned URL](/posts/eks-1-namespace-permission/)은 유효 시간 안에는 주소만 알아도 파일을 받을 수 있다.

직접 작성한 로그가 아니라 라이브러리가 남기는 로그에서 새는 경우도 있다. `httpx`는 `INFO` 수준에서 [요청한 주소를 모두 기록](https://www.python-httpx.org/logging/)하므로, presigned URL로 파일을 내려받는 AI 서버에서는 `WARNING`으로 올린다.

```python
logging.getLogger("httpx").setLevel(logging.WARNING)
```

## 로그로 찾기

### 사용자의 요청 찾기

JSON으로 남긴 로그는 `jq`로 원하는 것만 고를 수 있다. 처음의 상황처럼 요청 ID를 모른다면, 사용자의 이메일로 찾은 사용자 ID를 `USER_ID`에 넣어 실패한 요청을 먼저 찾는다.

```console
$ kubectl logs deployment/backend --since=1h \
    | jq -cR --arg user "$USER_ID" 'fromjson? | select(.user_id == $user and .status >= 500) | {ts, request_id, path}'
{"ts":"2026-12-10T10:24:31.508112+00:00","request_id":"5f0c…","path":"/api/v1/generations"}
```

`-R`과 `fromjson?`은 JSON이 아닌 줄이 섞여 있어도 멈추지 않고 건너뛰게 한다. 찾은 요청 ID로 그 요청에서 남은 로그를 모은다.

```console
$ kubectl logs deployment/backend --since=1h | grep '5f0c' | jq -c '{level, msg, path, status}'
{"level":"ERROR","msg":"unhandled error","path":null,"status":null}
{"level":"INFO","msg":"request","path":"/api/v1/generations","status":500}
```

오류 로그에는 요청의 필드가 없어 `path`와 `status`가 `null`로 나온다. 오류의 원인은 `exc`에 있다. 이 필드만 꺼내면 스택 추적이 여러 줄로 펼쳐진다.

```bash
$ kubectl logs deployment/backend --since=1h | grep '5f0c' | jq -r '.exc // empty'
```

파드가 새로 만들어지면 이전 파드의 로그는 볼 수 없으므로, 다시 배포하기 전에 [필요한 로그를 파일로 저장](/posts/eks-11-troubleshooting/)한다.

### 요청 모아 보기

오래 걸린 요청은 `duration_ms`로 고른다. SSE는 연결된 시간이 남으므로 제외한다. 초안 생성은 응답한 뒤의 시간까지 들어 있으므로, 결과에 나와도 사용자가 그만큼 기다린 것은 아니다.

```bash
$ kubectl logs deployment/backend --since=1h \
    | jq -rR 'fromjson? | select(.duration_ms > 3000 and .path != "/api/v1/stream") | "\(.duration_ms) \(.path)"' \
    | sort -rn | head
```

사용자별로 요청 수를 세면 한 사람이 요청을 지나치게 많이 보내고 있는지 알 수 있다. 로그인하기 전의 요청과 AI 서버의 보고에는 `user_id`가 없으므로 `empty`로 건너뛴다.

```bash
$ kubectl logs deployment/backend --since=10m \
    | jq -rR 'fromjson? | select(.msg == "request") | .user_id // empty' | sort | uniq -c | sort -rn | head
```

## 정리

로그는 나중에 물어볼 질문을 먼저 정하고, 그 답이 되는 값을 필드로 남긴다.

- 사용자가 알려 온 오류는 요청 ID로 찾는다. ID를 모르면 사용자 ID와 상태 코드로 그 요청을 먼저 찾는다.
- 한 요청에서 남는 기록은 요청 ID로 잇는다. 요청이 들어오는 곳에서 한 번 정하고 로그와 API 서버의 오류 응답에 같은 값을 적는다.
- 요청보다 오래 걸리는 일은 작업 ID처럼 끝날 때까지 바뀌지 않는 값으로 잇는다.
- 메시지에는 변하는 값을 섞지 않는다. 값은 필드로 나눠야 같은 일이 몇 번 일어났는지 셀 수 있다.
- 로그만으로 로그인하거나 파일을 받을 수 있는 값은 남기지 않는다. 라이브러리가 남기는 로그도 함께 확인한다.

이렇게 남긴 로그로 장애의 원인을 좁히는 방법은 [배포한 서비스의 장애 원인 찾기](/posts/eks-11-troubleshooting/)에서 다룬다.
