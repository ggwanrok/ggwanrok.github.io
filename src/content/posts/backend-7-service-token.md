---
title: "서버끼리 보내는 요청 인증하기"
date: 2027-01-01T00:07:00+09:00
series: backend
description: "클러스터 안에서 서버끼리 호출하는 API를 방향과 서버마다 다른 토큰으로 확인하고, 토큰이 비어 있거나 잘못 연결되었을 때를 처리하는 방법."
---

아키피디아에서 제안요청서로 아키텍처 초안을 만드는 일은 별도의 AI 서버가 맡는다. 작업이 끝나면 AI 서버가 API 서버의 `/internal/jobs/{job_id}/events`를 호출해 결과를 보고한다. 사용자가 보낸 요청이 아니므로 [로그인 세션](/posts/backend-6-session-login/)으로는 확인할 수 없다. 누가 보냈는지 확인하지 않으면, 이 주소에 접속할 수 있는 다른 서버가 결과를 꾸며 보내 작업을 완료로 바꿀 수 있다.

[오래 걸리는 AI 작업을 비동기로 처리하기](/posts/backend-2-async-job/)에서는 이 API에 토큰을 비교하는 코드를 넣었다. 이 글에서는 토큰을 어떻게 나누고 전달하는지, 토큰이 비어 있거나 잘못 연결되면 어떤 문제가 생기는지 다룬다.

## 확인해야 하는 요청

API 서버가 받는 요청은 브라우저와 AI 서버에서 오고, 확인하는 방법이 서로 다르다.

![브라우저의 요청은 Ingress를 거쳐 /api/auth와 /api/v1로 들어오고, AI 서버는 클러스터 안에서 /internal로 결과를 보고하며, 클러스터 안의 다른 파드도 /internal을 호출할 수 있는 구조](./images/backend-7-service-token-1.svg)

[Ingress에는 `/internal`을 연결하지 않았으므로](/posts/eks-2-kustomize/) 클러스터 밖에서는 이 API를 호출할 수 없다. 하지만 Ingress는 밖에서 들어오는 요청만 거른다. 쿠버네티스에서는 [NetworkPolicy](https://kubernetes.io/docs/concepts/services-networking/network-policies/)로 막지 않으면 다른 네임스페이스의 파드도 API 서버인 `backend`의 Service에 바로 접속할 수 있다. 클러스터 안에서 오는 요청은 API 서버가 직접 확인해야 한다.

반대 방향도 마찬가지다. AI 서버의 `POST /v1/runs`를 아무나 호출할 수 있으면 LLM을 사용하는 작업을 마음대로 실행할 수 있다. 그래서 두 서버가 서로를 확인한다.

## 확인 방법 비교하기

서버끼리 상대를 확인하는 데는 다음 방법을 많이 쓴다.

| 방법 | 확인하는 것 | 준비할 것 |
| --- | --- | --- |
| 공유 토큰 | 같은 값을 알고 있는가 | 두 서버에 같은 값을 전달하고, 바꿀 때 양쪽을 함께 바꿈 |
| [ServiceAccount 토큰](https://kubernetes.io/docs/tasks/configure-pod-container/configure-service-account/) | 어느 ServiceAccount의 파드인가 | 서비스마다 ServiceAccount를 나누고, 받는 쪽에서 서명을 확인 |
| mTLS | 인증서의 주인이 누구인가 | 인증서를 발급하고 교체. 통신도 암호화됨 |

ServiceAccount 토큰은 쿠버네티스가 발급하고 주기적으로 바꿔 주므로 비밀값을 직접 관리하지 않아도 된다. 대신 받는 쪽이 서명을 확인하고, 서비스마다 다른 ServiceAccount로 실행해야 어느 서비스인지 구분할 수 있다. mTLS는 통신까지 암호화하지만 인증서를 관리하는 도구가 필요하다.

아키피디아의 API 서버는 S3 권한이 연결된 ServiceAccount로 실행해야 한다. 이 권한은 [ServiceAccount 하나에만 연결되어 있고](/posts/eks-1-namespace-permission/) 새로 연결할 권한이 없어, S3를 쓰는 파드가 늘면 모두 같은 ServiceAccount로 실행해야 한다. 그러면 ServiceAccount 토큰을 확인해도 어느 서비스가 보낸 요청인지 구분할 수 없다. 공유 토큰을 나눠 줄 서버도 몇 개뿐이라 이 방법을 선택했다. API 서버와 AI 서버 사이의 토큰부터 만들고, 작업을 처리하는 서버가 늘었을 때 토큰을 나누는 방법은 뒤에서 다룬다.

## 방향마다 토큰 나누기

### 토큰을 두 개 쓰는 이유

토큰 하나를 두 방향에 함께 쓰면, 한쪽 요청에서 토큰이 유출되었을 때 두 서버를 모두 호출할 수 있다. API 서버가 AI 서버를 호출할 때와 AI 서버가 API 서버에 보고할 때 다른 토큰을 쓰면, 하나가 유출되어도 반대 방향에는 사용할 수 없다.

두 서버는 보낼 때 쓰는 토큰과 확인할 때 쓰는 토큰을 각각 환경변수로 받는다. API 서버가 보내는 토큰은 AI 서버가 확인하는 토큰이므로, 같은 값이 보내는 서버에서는 `OUT`, 받는 서버에서는 `IN`으로 끝나는 환경변수에 들어간다.

![Secret의 API_TO_AI는 API 서버의 INTERNAL_TOKEN_OUT과 AI 서버의 INTERNAL_TOKEN_IN에 연결되고, AI_TO_API는 AI 서버의 INTERNAL_TOKEN_OUT과 API 서버의 INTERNAL_TOKEN_IN에 연결되는 구조](./images/backend-7-service-token-2.svg)

Secret의 키를 `IN`과 `OUT`으로 지으면 어느 서버를 기준으로 한 이름인지 알 수 없다. 그래서 `API_TO_AI`처럼 요청이 가는 방향으로 지었다.

### Secret에 저장하고 연결하기

토큰은 추측할 수 없도록 32바이트 난수로 만들어 Secret에 저장한다.

```bash
$ kubectl create secret generic internal-tokens \
    --from-literal=API_TO_AI="$(openssl rand -hex 32)" \
    --from-literal=AI_TO_API="$(openssl rand -hex 32)"
```

`backend`의 매니페스트에서는 보낼 토큰에 `API_TO_AI`를, 확인할 토큰에 `AI_TO_API`를 연결한다.

```yaml
env:
  - name: INTERNAL_TOKEN_OUT
    valueFrom:
      secretKeyRef: { name: internal-tokens, key: API_TO_AI }
  - name: INTERNAL_TOKEN_IN
    valueFrom:
      secretKeyRef: { name: internal-tokens, key: AI_TO_API }
```

AI 서버인 `ai-agent`에서는 두 키를 반대로 연결한다.

```yaml
env:
  - name: INTERNAL_TOKEN_OUT
    valueFrom:
      secretKeyRef: { name: internal-tokens, key: AI_TO_API }
  - name: INTERNAL_TOKEN_IN
    valueFrom:
      secretKeyRef: { name: internal-tokens, key: API_TO_AI }
```

두 서버 모두 `OUT`으로 보내고 `IN`으로 확인하므로, 코드는 어느 서버에서 실행되는지 몰라도 된다.

## 토큰 보내고 확인하기

### 보내는 쪽

`Settings`에 문자열로 두었던 토큰 두 개를 `SecretStr`로 바꾼다. `SecretStr`은 출력하면 `**********`로 표시되어, 설정을 로그에 남기더라도 값이 드러나지 않는다.

```python
    internal_token_in: SecretStr | None = None
    internal_token_out: SecretStr | None = None
```

보낼 때는 `X-Internal-Token` 헤더에 넣는다. 헤더는 다음 함수로 만든다. AI 서버에 작업을 보내는 [`dispatch_job`](/posts/backend-3-job-recovery/)에서 직접 만들던 부분을 이 함수로 바꾸고, API 서버가 AI 서버의 초안이나 문서를 조회할 때도 사용한다.

```python
def internal_headers(settings: Settings) -> dict[str, str]:
    if settings.internal_token_out is None:
        return {}
    return {"X-Internal-Token": settings.internal_token_out.get_secret_value()}
```

### 받는 쪽

받은 토큰이 `internal_token_in`과 같은지 [비교하는 시간이 일정한](/posts/backend-2-async-job/) `hmac.compare_digest`로 확인한다. 어떤 글자가 들어와도 비교할 수 있도록 두 값을 바이트로 바꿔 넘긴다.

```python
def check_token(request: Request, token: str | None) -> None:
    expected = request.app.state.settings.internal_token_in
    if expected is None:
        return
    if not (token and hmac.compare_digest(token.encode(), expected.get_secret_value().encode())):
        raise HTTPException(401, "서비스 토큰이 맞지 않습니다.")
```

결과를 받는 `job_event`에서 토큰을 비교하던 부분은 `check_token(request, x_internal_token)`으로 바꾼다.

토큰을 설정하지 않으면 확인을 건너뛴다. 개발할 때 두 서버의 토큰을 맞추지 않아도 되지만, 배포한 서버에서 같은 일이 생기면 안 된다. 다음 절에서 이 경우를 나눠 처리한다.

## 토큰이 비어 있을 때

### 없는 값과 빈 값

환경변수는 정의하지 않은 것과 빈 값으로 정의한 것이 다르다. 예시로 만든 `.env.example`을 `.env`로 복사하고 토큰을 채우지 않으면 빈 값이 된다.

```properties
INTERNAL_TOKEN_IN=
INTERNAL_TOKEN_OUT=
```

이때 `internal_token_in`은 `None`이 아니라 빈 문자열이라 확인을 건너뛰지 않는다. 같은 빈 값이라도 확인하는 코드에 따라 결과가 달라진다.

| 확인하는 코드 | 토큰이 없는 요청 | 토큰을 보낸 요청 |
| --- | --- | --- |
| 두 값을 비교만 함 | 빈 값끼리 같아 통과 | `401` |
| 토큰이 있는지 먼저 확인 | `401` | `401` |

첫 번째는 [이 API를 처음 만들 때](/posts/backend-2-async-job/) 넣은 코드로, 누구나 호출할 수 있게 된다. 두 번째는 지금의 `check_token`으로, AI 서버의 보고가 모두 거절된다. 둘 다 의도한 동작이 아니다.

### 끌 때와 시작하지 않을 때 나누기

빈 값은 설정하지 않은 것으로 읽도록 바꾼다.

```python
    @field_validator("internal_token_in", "internal_token_out", mode="before")
    @classmethod
    def empty_token_is_off(cls, value: object) -> object:
        return None if isinstance(value, str) and not value.strip() else value
```

개발 환경에서는 이대로 확인을 끄고, 배포 환경에서는 서버가 시작되지 않게 한다. [`check_prod`](/posts/backend-1-modular-monolith/)에서 AI 작업을 맡는 `core` 역할에 필요한 값에 토큰을 추가한다.

```python
        if "core" in self.roles:
            required |= {"s3_bucket", "ai_agent_url", "internal_token_in", "internal_token_out"}
```

토큰을 빠뜨리고 배포하면 새 파드가 다음 오류를 남기고 종료된다. 새 파드가 준비되지 않으면 [기존 파드가 계속 요청을 처리](/posts/eks-4-probe-rolling-update/)하므로, 확인하지 않는 서버가 배포되지 않는다.

```text
pydantic_core._pydantic_core.ValidationError: 1 validation error for Settings
  Value error, 필요한 설정이 없습니다: INTERNAL_TOKEN_IN [type=value_error]
```

AI 서버도 배포 환경에서는 토큰 두 개가 모두 있어야 시작되게 했다.

## 토큰이 잘못 연결되었을 때

### 방향에 따라 다른 증상

두 토큰이 모두 있어도 잘못 연결하면 요청이 거절된다. 어느 방향이 틀렸는지에 따라 증상이 다르다.

| 맞지 않는 토큰 | 증상 |
| --- | --- |
| API 서버의 `OUT`과 AI 서버의 `IN` | AI 서버가 작업을 접수하지 않아 바로 `failed`가 됨 |
| AI 서버의 `OUT`과 API 서버의 `IN` | 작업은 접수되지만 보고가 모두 거절되어 `queued`에 머묾 |

첫 번째는 작업을 실행하면 바로 알 수 있다. 두 번째는 화면이 첫 단계에 머물러 있고, AI 서버는 결과를 전달하지 못할 작업을 끝까지 실행한다. `4xx` 응답은 다시 보내도 결과가 같으므로 AI 서버는 보고를 다시 시도하지 않고 로그만 남긴다.

그래서 배포한 뒤에는 작업이 접수되는지만 보지 않고, 하나를 끝까지 실행해 결과가 돌아오는지 확인한다.

### 끝에 줄바꿈이 들어간 토큰

토큰을 파일로 만들어 `--from-file`로 등록하면 파일 끝의 줄바꿈까지 값에 들어간다. `kubectl describe secret`은 값을 표시하지 않고 크기만 보여 주는데, `openssl rand -hex 32`로 만든 토큰이면 64바이트여야 한다.

```console
$ kubectl describe secret internal-tokens
...
AI_TO_API:  64 bytes
API_TO_AI:  65 bytes
```

줄바꿈은 HTTP 헤더에 넣을 수 없어 `httpx`는 요청을 만들지 못하고 `LocalProtocolError`를 낸다. AI 서버에 닿지 않은 것이 확실하므로 [작업을 바로 실패로 처리](/posts/backend-3-job-recovery/)한다. 명령의 결과를 `$(...)`로 넣으면 셸이 끝의 줄바꿈을 지우므로 앞에서 만든 Secret에는 이 문제가 생기지 않는다.

## 서버가 늘었을 때 토큰 나누기

### 같은 토큰을 함께 쓸 때의 문제

아키피디아에는 AI 작업을 처리하는 서버가 두 종류 있다. `ai-agent`는 초안을 만들고 문서를 처리하며, `cv`는 구성도 그림에서 구성 요소를 인식한다. `cv`에도 같은 토큰을 연결하면 바로 동작하지만, API 서버는 보고한 서버가 둘 중 어디인지 알 수 없다. `cv`에서 토큰이 유출되면 `ai-agent`가 맡은 초안의 결과까지 꾸며 보낼 수 있다.

그래서 `cv`에는 다른 토큰 두 개를 연결한다.

| Secret의 키 | 보내는 쪽 | 확인하는 쪽 |
| --- | --- | --- |
| `API_TO_AI` | `backend`의 `INTERNAL_TOKEN_OUT` | `ai-agent`의 `INTERNAL_TOKEN_IN` |
| `AI_TO_API` | `ai-agent`의 `INTERNAL_TOKEN_OUT` | `backend`의 `INTERNAL_TOKEN_IN` |
| `API_TO_CV` | `backend`의 `INTERNAL_TOKEN_OUT_CV` | `cv`의 `INTERNAL_TOKEN_IN` |
| `CV_TO_API` | `cv`의 `INTERNAL_TOKEN_OUT` | `backend`의 `INTERNAL_TOKEN_IN_CV` |

`cv`는 `backend`하고만 토큰을 주고받으므로 환경변수의 이름은 그대로 두고 연결하는 키만 바꾼다. 두 서버를 함께 상대하는 `backend`는 토큰 네 개를 모두 받는다.

### 작업의 종류로 토큰 고르기

`Settings`에 `cv`의 토큰을 추가하고, 앞에서 만든 `empty_token_is_off`에도 두 이름을 넣는다.

```python
    internal_token_in_cv: SecretStr | None = None
    internal_token_out_cv: SecretStr | None = None

    @model_validator(mode="after")
    def check_cv_tokens(self) -> "Settings":
        cv = (self.internal_token_in_cv, self.internal_token_out_cv)
        if any(cv) and not all((*cv, self.internal_token_in, self.internal_token_out)):
            raise ValueError("cv의 토큰을 쓰려면 토큰 네 개를 모두 넣어야 합니다.")
        return self
```

`cv`의 토큰을 하나만 넣으면 토큰이 나뉘지 않거나 `cv`의 보고가 모두 거절된다. 둘 다 비워 두거나 네 개를 모두 넣었을 때만 서버가 시작된다.

보낼 때는 구성도를 인식하는 `recognize` 작업이면 `cv`의 토큰을 사용한다.

```python
def internal_headers(settings: Settings, kind: str | None = None) -> dict[str, str]:
    token = settings.internal_token_out
    if kind == "recognize":
        token = settings.internal_token_out_cv or token
    if token is None:
        return {}
    return {"X-Internal-Token": token.get_secret_value()}
```

`dispatch_job`에서는 요청 본문에 있는 작업의 종류를 넘겨 `internal_headers(state.settings, body["task"])`로 호출한다. 요청을 보낼 주소도 작업의 종류에 따라 고른다.

받을 때는 토큰이 맞는지만 보지 않고, 보고한 작업을 맡은 서버의 토큰인지까지 확인한다.

```python
def same_token(token: str | None, expected: SecretStr) -> bool:
    return bool(token) and hmac.compare_digest(
        token.encode(), expected.get_secret_value().encode()
    )


async def check_token(state, job_id: UUID, token: str | None) -> None:
    ai = state.settings.internal_token_in
    if ai is None:
        return
    cv = state.settings.internal_token_in_cv or ai
    if same_token(token, ai) or same_token(token, cv):
        async with state.sessionmaker() as session:
            job = await session.get(Job, job_id)
        if job is None or same_token(token, cv if job.kind == "recognize" else ai):
            return
    raise HTTPException(401, "서비스 토큰이 맞지 않습니다.")
```

작업의 종류를 알려면 데이터베이스를 조회해야 한다. 둘 중 하나와 같은지 먼저 비교해, 토큰이 없는 요청은 조회하기 전에 거절한다. 작업이 없으면 바꿀 데이터도 없으므로 토큰이 맞는지만 확인한다. `job_event`에서는 `await check_token(request.app.state, job_id, x_internal_token)`으로 호출한다.

### 실행 중인 서비스에 적용하는 순서

`cv`의 토큰이 비어 있으면 기존 토큰을 그대로 사용하므로, 토큰을 나누기 전에 바뀐 코드부터 배포할 수 있다.

1. Secret에 `API_TO_CV`와 `CV_TO_API`를 추가한다. 아직 사용하는 곳이 없어 영향이 없다.
2. 바뀐 `backend`를 배포한다. 아직 `cv`의 토큰을 연결하지 않았으므로 이전과 똑같이 동작한다.
3. `backend`와 `cv`의 매니페스트를 함께 바꾼다. 두 파드가 교체되는 동안에는 토큰이 잠시 맞지 않으므로 처리 중인 작업이 없을 때 적용하고, 그사이 실패한 작업은 교체가 끝난 뒤 다시 시도한다.

1번보다 3번을 먼저 하면 Secret에 없는 키를 참조하게 되어 파드가 `CreateContainerConfigError`로 시작하지 못한다. 2번보다 3번을 먼저 하면 이전 `backend`가 기존 토큰을 그대로 보내므로 `cv`가 실행 요청을 거절한다.

## 확인하기

`backend`에 바로 접속해 토큰이 있을 때와 없을 때의 응답을 비교한다. 먼저 다른 터미널에서 포트를 연결한다.

```bash
$ kubectl port-forward deployment/backend 8000:8000
```

없는 작업 ID로 보고하면 토큰이 맞아도 바뀌는 데이터가 없다.

```console
$ URL=http://localhost:8000/internal/jobs/00000000-0000-0000-0000-000000000000/events
$ BODY='{"type": "progress", "step": "확인"}'
$ TOKEN=$(kubectl get secret internal-tokens -o jsonpath='{.data.AI_TO_API}' | base64 -d)
$ curl -s -o /dev/null -w '%{http_code}\n' -H 'Content-Type: application/json' -d "$BODY" $URL
401
$ curl -s -o /dev/null -w '%{http_code}\n' -H 'Content-Type: application/json' -d "$BODY" \
    -H "X-Internal-Token: $TOKEN" $URL
200
```

토큰이 없으면 `401`, `AI_TO_API`를 보내면 `200`으로 응답한다. `cv`의 토큰은 키를 `CV_TO_API`로 바꿔 같은 방법으로 확인한다. 토큰을 셸 변수에 담으면 명령 기록에 값이 남지 않는다.

## 정리

서버끼리 호출하는 API를 만들 때는 다음을 확인한다.

- 밖에서 접속할 수 없다는 것과 보낸 서버를 확인했다는 것은 다르다. Ingress에 연결하지 않은 API도 클러스터 안에서 누가 호출할 수 있는지 본다.
- 호출하는 방향이 몇 개뿐이면 공유 토큰으로 충분하다. 서비스가 늘어 토큰을 하나씩 나눠 주기 어렵거나 통신까지 암호화해야 하면 ServiceAccount 토큰이나 mTLS를 검토한다.
- 토큰을 나누는 단위는 하나가 유출되었을 때 함께 위험해져도 되는 범위로 정한다. 서버마다 맡은 일이 다르면 토큰도 나누고, 받는 쪽은 그 서버가 맡은 일인지까지 확인한다.
- 비밀값이 비어 있을 때 확인을 끌지, 거절할지, 시작하지 않을지 환경마다 정한다.
- 연결을 확인할 때는 요청이 가는 것뿐 아니라 결과가 돌아오는 것까지 본다.

API 서버는 AI 서버의 데이터를 조회할 때도 응답을 기다린다. 다음 글 [외부 응답을 기다리는 동안 DB 연결 반납하기](/posts/backend-8-db-connection/)에서는 이때 데이터베이스 연결이 부족해지는 문제를 다룬다.
