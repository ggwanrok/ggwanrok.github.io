---
title: "세션 쿠키와 Redis로 로그인 구현하기"
date: 2027-01-01T00:06:00+09:00
series: backend
description: "세션과 JWT를 비교해 로그인 방식을 정하고, Redis에 저장한 세션을 요청마다 확인하며, 다른 사이트에서 보낸 요청을 막는 방법."
---

HTTP 요청에는 앞선 요청의 정보가 남지 않으므로, 서버는 요청이 올 때마다 누가 보냈는지 확인해야 한다. 아키텍처 초안을 만드는 서비스인 아키피디아에서는 배포하는 동안 [서버가 두 대가 되어](/posts/backend-1-modular-monolith/) 로그인을 처리한 서버와 다음 요청을 받는 서버가 다를 수 있다. 사용자가 로그아웃하면 그전까지 쓰던 로그인 정보는 바로 쓸 수 없어야 한다.

이 글에서는 로그인 정보를 어디에 두고 어떻게 보낼지 정한 뒤, 비밀번호를 확인해 세션을 만든다. 이어서 [초안 생성 API](/posts/backend-2-async-job/)에서 사용한 `CurrentUserDep`를 구현하고, 다른 사이트에서 보낸 요청을 막는다.

## 로그인 방식 정하기

### 로그인 정보를 두는 곳

로그인한 사용자의 정보는 서버의 저장소에 두거나, 서명한 토큰에 담아 클라이언트에 줄 수 있다. 앞의 방법이 세션이고, 뒤의 방법으로는 JWT를 많이 쓴다.

| | 세션 | JWT |
| --- | --- | --- |
| 요청 확인 | 저장소에서 세션을 조회 | 서명과 만료 시각을 확인 |
| 로그아웃 | 세션을 지우면 바로 적용됨 | 만료될 때까지 유효하며, 바로 막으려면 차단할 토큰을 저장해야 함 |
| 저장소가 멈췄을 때 | 로그인한 사용자도 확인할 수 없음 | 확인할 수 있음 |
| 맞는 구조 | 서버들이 같은 저장소를 사용 | 여러 서비스가 인증 서버에 묻지 않고 각자 확인 |

아키피디아에서는 로그아웃이 바로 적용되어야 한다. JWT로 이를 지키려면 차단할 토큰을 저장하고 요청마다 조회해야 하므로, 저장소가 필요한 것은 세션과 같다. 서버가 모두 같은 Redis에 접속하므로 세션을 사용한다.

### 로그인 정보를 보내는 방법

브라우저에는 세션을 찾을 때 쓸 임의의 값인 토큰만 준다. 브라우저는 이 토큰을 `Authorization` 헤더나 쿠키로 보낼 수 있다.

| | `Authorization` 헤더 | 쿠키 |
| --- | --- | --- |
| 보내는 주체 | 화면의 코드가 요청마다 추가 | 브라우저가 자동으로 추가 |
| 스크립트의 접근 | 화면의 코드가 읽을 수 있는 곳에 보관 | `HttpOnly`로 막을 수 있음 |
| `EventSource` | 헤더를 추가할 수 없음 | 자동으로 전송됨 |
| 함께 처리할 문제 | 스크립트가 토큰을 훔치는 공격(XSS) | 다른 사이트가 요청을 보내게 하는 공격(CSRF) |

[작업 완료 알림](/posts/realtime-1-sse/)은 `EventSource`로 받는데, [`EventSource`에는 헤더를 추가하는 옵션이 없다](https://developer.mozilla.org/en-US/docs/Web/API/EventSource/EventSource). 쿠키를 쓰면 일반 API와 알림을 같은 방법으로 확인할 수 있어 쿠키로 정했다. CSRF는 뒤에서 따로 막는다.

### 로그인을 확인하는 위치

API 게이트웨이가 로그인을 확인하고 `X-User-Id` 같은 헤더에 사용자를 담아 뒤쪽 서버로 넘기는 방법도 있다. 서비스가 많으면 로그인 확인을 한 곳에 모을 수 있다. 대신 뒤쪽 서버가 게이트웨이를 거친 요청만 받는다는 조건이 필요하다. 클러스터 안의 다른 파드가 서버를 직접 호출할 수 있으면 이 헤더를 꾸며 다른 사용자로 요청할 수 있다.

여기서는 게이트웨이 없이 Ingress가 요청을 바로 전달하므로 API 서버가 쿠키를 직접 확인한다.

## 전체 흐름

로그인할 때 만든 토큰은 쿠키로 보내고, Redis에는 토큰의 해시와 사용자 정보를 저장한다.

![브라우저가 로그인하면 API 서버가 비밀번호를 확인해 Redis에 세션을 저장하고 쿠키로 토큰을 보내며, 이후 요청에서는 쿠키의 토큰으로 Redis의 세션을 조회해 사용자를 확인하는 순서](./images/backend-6-session-login-1.svg)

1. API 서버가 비밀번호를 확인하고 토큰을 만든다.
2. 토큰의 해시를 키로, 사용자 ID와 역할을 값으로 Redis에 저장한다.
3. 응답의 `Set-Cookie`로 토큰을 보낸다.
4. 이후 요청에는 브라우저가 쿠키를 함께 보내고, API 서버는 같은 해시를 만들어 세션을 찾는다.

어느 서버가 요청을 받아도 같은 Redis에서 세션을 찾으므로 배포하는 동안에도 로그인이 유지된다.

## 비밀번호 확인하기

### 비밀번호 해시

비밀번호는 [argon2id](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html)로 해시해 저장한다. 비밀번호 전용 해시 함수는 데이터베이스가 유출되어도 값을 하나씩 대입해 보기 어렵도록 일부러 CPU와 메모리를 많이 사용한다.

```python
hasher = PasswordHasher()
DUMMY_HASH = hasher.hash(secrets.token_urlsafe(16))


async def hash_password(password: str) -> str:
    return await asyncio.to_thread(hasher.hash, password)


async def verify_password(password_hash: str, password: str) -> bool:
    try:
        return await asyncio.to_thread(hasher.verify, password_hash, password)
    except (VerificationError, InvalidHashError):
        return False
```

`PasswordHasher`는 `argon2-cffi`의 클래스이고 기본값이 argon2id다. 해시를 계산하는 동안 이벤트 루프가 멈추면 같은 서버의 다른 요청과 SSE 전송도 함께 멈추므로 `asyncio.to_thread`로 다른 스레드에서 실행한다.

### 로그인 API

이메일로 사용자를 찾고 비밀번호를 확인한 뒤 세션을 만든다. `SessionDep`는 데이터베이스 세션을 여는 의존성으로, 로그인 세션과는 다르다.

```python
@router.post("/auth/login")
async def login(
    body: LoginRequest, request: Request, response: Response, session: SessionDep
) -> UserResponse:
    user = await session.scalar(select(User).where(User.email == body.email.lower()))
    ok = await verify_password(user.password_hash if user else DUMMY_HASH, body.password)
    if user is None or not ok:
        raise HTTPException(401, "이메일 또는 비밀번호가 올바르지 않습니다.")
    token = await create_session(request.app.state.redis, user.id, user.role)
    set_session_cookie(response, token)
    return UserResponse.model_validate(user)
```

대소문자만 다른 이메일은 같은 계정으로 본다. 가입할 때 소문자로 저장하고, 로그인할 때도 소문자로 바꿔 찾는다.

이메일이 없을 때와 비밀번호가 틀렸을 때를 구분하지 않고 같은 오류로 응답한다. 오류가 같아도 응답 시간이 다르면 가입한 이메일인지 짐작할 수 있다. 가입하지 않은 이메일은 해시를 계산하지 않아 바로 응답하기 때문이다. 그래서 사용자가 없으면 미리 만들어 둔 `DUMMY_HASH`로 같은 계산을 한다.

회원가입 API는 이메일을 먼저 조회하지 않고 바로 저장한 뒤, 유일 제약을 위반했는지로 중복을 확인한다. 두 요청이 동시에 들어와도 하나만 저장되는 이유는 [작업을 하나만 만들 때](/posts/backend-3-job-recovery/)와 같다. 저장에 성공하면 로그인할 때와 같이 세션을 만들어, 가입한 뒤 다시 로그인하지 않아도 된다.

## 세션 만들기

### 토큰을 해시로 저장하기

토큰은 32바이트 난수로 만들고, Redis에는 토큰 대신 SHA-256 해시를 키로 저장한다.

```python
SESSION_TTL = 7 * 24 * 60 * 60


def session_key(token: str) -> str:
    return "session:" + hashlib.sha256(token.encode()).hexdigest()


async def create_session(redis: Redis, user_id: UUID, role: str) -> str:
    token = secrets.token_urlsafe(32)
    await redis.set(session_key(token), f"{user_id} {role}", ex=SESSION_TTL)
    return token
```

토큰을 그대로 저장하면 Redis의 내용을 본 사람이 그 값을 쿠키에 넣어 로그인할 수 있다. 해시에서는 원래 토큰을 알아낼 수 없다. 비밀번호와 달리 빠른 SHA-256을 쓰는 이유는 토큰이 32바이트 난수라 값을 대입해 찾을 수 없고, 해시를 요청마다 계산해야 하기 때문이다.

로그인한 뒤 Redis에는 다음과 같이 저장된다. 키에는 해시만 있고 토큰은 어디에도 없다.

```console
$ redis-cli --scan --pattern 'session:*'
"session:50d858e0985ecc7f60418aaf0cc5ab587f42c2570a884095a9e8ccacd0f6545c"
$ redis-cli GET session:50d858e0985ecc7f60418aaf0cc5ab587f42c2570a884095a9e8ccacd0f6545c
"8f14e45f-ceea-467f-a8f6-1d3c2b7a9e10 user"
```

세션에는 요청마다 필요한 사용자 ID와 역할(`user`, `admin`)만 넣었다. 그래서 권한을 확인할 때 데이터베이스를 조회하지 않아도 된다.

### 쿠키 설정하기

토큰은 `session`이라는 쿠키로 보낸다.

```python
def set_session_cookie(response: Response, token: str) -> None:
    response.set_cookie(
        "session",
        token,
        max_age=SESSION_TTL,
        path="/",
        secure=True,
        httponly=True,
        samesite="lax",
    )
```

| 속성 | 역할 |
| --- | --- |
| `HttpOnly` | JavaScript가 쿠키를 읽지 못함 |
| `Secure` | HTTPS로 보내는 요청에만 쿠키를 추가. 개발할 때 쓰는 `localhost`는 예외 |
| `SameSite=Lax` | 다른 사이트에서 보낸 `POST` 요청에는 쿠키를 추가하지 않음 |
| `Max-Age` | 7일이 지나면 브라우저가 쿠키를 삭제 |

HTTPS가 쿠키를 비롯한 요청의 내용을 지키는 방법은 [TLS와 HTTPS](/posts/network-tls-https/)에서 다룬다.

### 세션이 끝나는 때 정하기

Redis의 만료 시간과 쿠키의 `Max-Age`에는 같은 `SESSION_TTL`을 넣었다. 두 곳의 세션은 로그인하고 7일이 지나면 함께 끝난다. 요청이 올 때마다 7일을 다시 세는 방법도 있다.

| | 로그인한 때부터 계산 | 마지막으로 사용한 때부터 계산 |
| --- | --- | --- |
| 매일 사용하는 사람 | 7일마다 다시 로그인 | 계속 로그인된 상태 |
| 유출된 토큰 | 늦어도 7일 뒤에는 사용할 수 없음 | 계속 사용하면 끝나지 않음 |
| 요청마다 하는 일 | 세션을 읽음 | 세션을 읽으면서 만료 시간을 늘리고 쿠키도 다시 보냄 |

마지막으로 사용한 때부터 계산하려면 Redis와 쿠키를 함께 늘려야 한다. Redis에서는 [`GETEX`](https://redis.io/docs/latest/commands/getex/)로 값을 읽으면서 만료 시간을 늘릴 수 있지만, 쿠키의 `Max-Age`는 응답에 `Set-Cookie`를 다시 넣어야 바뀐다. Redis만 늘리면 브라우저의 쿠키가 사라진 뒤에도 세션이 남아, 그전에 복사한 토큰을 계속 사용할 수 있다.

아키피디아에는 고객의 제안요청서가 있어 유출된 토큰을 쓸 수 있는 기간을 제한하는 것이 더 중요하다. 그래서 로그인한 때부터 계산하고, 요청이 와도 만료 시간을 바꾸지 않는다.

7일이 지나기 전에 세션이 끝나는 경우도 있다. [Redis는 데이터를 디스크에 저장하지 않으므로](/posts/eks-2-kustomize/) 다시 시작하면 세션이 모두 사라진다. 계정과 초안은 데이터베이스에 있어, 다시 로그인하면 이어서 사용할 수 있다.

## 요청마다 세션 확인하기

### 로그인한 사용자 찾기

쿠키의 토큰으로 세션을 찾아 사용자를 돌려주는 함수를 만들고, FastAPI의 의존성으로 등록한다.

```python
@dataclass(frozen=True)
class CurrentUser:
    id: UUID
    role: str


async def resolve_session(redis: Redis, token: str) -> CurrentUser | None:
    value = await redis.get(session_key(token))
    if value is None:
        return None
    user_id, role = value.decode().split()
    return CurrentUser(id=UUID(user_id), role=role)


async def get_current_user(
    request: Request, token: Annotated[str | None, Cookie(alias="session")] = None
) -> CurrentUser:
    user = await resolve_session(request.app.state.redis, token) if token else None
    if user is None:
        raise HTTPException(401, "로그인이 필요합니다.")
    return user


CurrentUserDep = Annotated[CurrentUser, Depends(get_current_user)]
```

API 함수의 매개변수에 `user: CurrentUserDep`를 적으면 본문을 실행하기 전에 세션을 확인한다. 세션이 없으면 본문은 실행되지 않고 `401`로 응답한다. Spring Security의 필터가 컨트롤러보다 먼저 로그인을 확인하는 것과 비슷하지만, 여기서는 확인이 필요한 API마다 의존성을 적는다.

### 바뀐 역할 반영하기

세션에는 로그인할 때의 역할이 들어 있어, 그 뒤 데이터베이스에서 역할을 바꾸면 서로 달라진다. 요청마다 데이터베이스를 조회하면 항상 맞지만, 조회하지 않으려고 역할을 세션에 넣은 의미가 없어진다.

로그인한 사용자를 조회하는 API는 어차피 데이터베이스를 읽는다. 여기서 역할을 비교해 다르면 세션도 바꾼다. 화면을 열 때마다 사용자를 조회하므로 그때 역할이 맞춰진다. 화면을 열지 않고 API만 호출하면 세션에 남은 이전 역할로 통과하므로, 권한을 거둘 때는 그 사용자의 세션도 지운다. 세션의 값은 사용자 ID로 시작하므로 `session:*` 키를 차례로 읽어 찾는다.

```python
async def update_session_role(redis: Redis, token: str, user_id: UUID, role: str) -> None:
    await redis.set(session_key(token), f"{user_id} {role}", xx=True, keepttl=True)


@router.get("/auth/me")
async def me(
    user: CurrentUserDep,
    request: Request,
    session: SessionDep,
    token: Annotated[str, Cookie(alias="session")],
) -> UserResponse:
    found = await session.get(User, user.id)
    if found is None:
        raise HTTPException(401, "로그인이 필요합니다.")
    if found.role != user.role:
        await update_session_role(request.app.state.redis, token, found.id, found.role)
    return UserResponse.model_validate(found)
```

세션을 읽고 다시 저장하는 사이에 다른 탭에서 로그아웃할 수 있다. 이때 `SET`으로 저장하면 로그아웃으로 지운 세션이 다시 생긴다.

![세션을 읽은 뒤 SET으로 저장하면 그 사이에 로그아웃으로 지운 세션이 다시 생기고, SET에 XX를 붙이면 키가 없을 때 저장하지 않아 로그아웃이 유지되는 비교](./images/backend-6-session-login-2.svg)

그래서 [`SET`에 옵션](https://redis.io/docs/latest/commands/set/) 두 개를 붙였다. `XX`는 키가 있을 때만 저장하므로 지운 세션을 되살리지 않는다. `KEEPTTL`은 남은 만료 시간을 그대로 둔다. 이 옵션을 빼면 만료 시간이 사라져 세션이 끝나지 않는다.

화면을 열 때는 `/auth/me` 대신 `/auth/session`을 부른다. 로그인하지 않은 상태도 정상이므로 `401`이 아니라 `200`과 `{"user": null}`로 응답하고, 역할을 맞추는 코드는 `/auth/me`와 같다.

## 다른 사이트에서 보낸 요청 막기

쿠키는 브라우저가 자동으로 추가하므로, 다른 사이트의 화면이 아키피디아로 요청을 보내게 하면 로그인한 사용자의 요청으로 처리될 수 있다. 이런 공격을 CSRF라고 한다.

`SameSite=Lax`를 설정하면 다른 사이트에서 보낸 `POST` 요청에는 쿠키가 추가되지 않는다. 하지만 브라우저는 [도메인이 같으면 서브도메인이 달라도 같은 사이트로 본다](https://web.dev/articles/same-site-same-origin). `app.example.com`의 쿠키는 `other.example.com`의 화면에서 보낸 `POST` 요청에도 추가된다. 그래서 요청을 보낸 화면의 주소인 [`Origin` 헤더](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html)도 확인한다.

허용할 주소는 [`Settings`](/posts/backend-1-modular-monolith/)에 추가한다. 기본값은 개발할 때 사용하는 화면의 주소다.

```python
    allowed_origins: str = "http://localhost:5173"

    @property
    def origins(self) -> frozenset[str]:
        return frozenset(o.strip().rstrip("/") for o in self.allowed_origins.split(",") if o.strip())
```

`get_current_user`에서 데이터를 바꾸는 요청이면 `Origin`을 확인한다.

```python
WRITE_METHODS = frozenset({"POST", "PUT", "PATCH", "DELETE"})


async def get_current_user(
    request: Request, token: Annotated[str | None, Cookie(alias="session")] = None
) -> CurrentUser:
    user = await resolve_session(request.app.state.redis, token) if token else None
    if user is None:
        raise HTTPException(401, "로그인이 필요합니다.")
    if request.method in WRITE_METHODS:
        origin = request.headers.get("origin", "").rstrip("/")
        if origin not in request.app.state.settings.origins:
            raise HTTPException(403, "허용되지 않은 주소에서 보낸 요청입니다.")
    return user
```

`Origin`은 브라우저가 넣는 헤더라 화면의 스크립트가 바꿀 수 없다. `GET` 요청은 확인하지 않으므로 `GET` API에서는 데이터를 바꾸지 않아야 한다.

배포할 때 `ALLOWED_ORIGINS`를 빠뜨리면 조회는 되는데 저장과 삭제만 `403`으로 실패한다. 이런 상태로 배포되지 않도록 [모듈형 모놀리스 글](/posts/backend-1-modular-monolith/)에서 만든 `check_prod`의 `required`에 `allowed_origins`를 추가한다. 값이 없을 때뿐 아니라 `https://`로 시작하지 않는 주소가 들어 있을 때도 서버가 시작되지 않게 한다.

## 로그아웃하기

로그아웃하면 Redis의 세션과 브라우저의 쿠키를 모두 지운다.

```python
@router.post("/auth/logout", status_code=status.HTTP_204_NO_CONTENT)
async def logout(
    user: CurrentUserDep,
    request: Request,
    token: Annotated[str, Cookie(alias="session")],
) -> Response:
    await request.app.state.redis.delete(session_key(token))
    response = Response(status_code=status.HTTP_204_NO_CONTENT)
    response.delete_cookie("session", path="/", secure=True, httponly=True, samesite="lax")
    return response
```

쿠키만 지우면 그전에 복사해 둔 토큰을 계속 사용할 수 있다. Redis의 세션을 지워야 같은 토큰으로 보낸 요청이 거절된다. 로그아웃도 `CurrentUserDep`를 거치므로 다른 사이트가 사용자를 강제로 로그아웃시킬 수 없다.

## 확인하기

로그인해 받은 쿠키로 요청을 보내면서 응답 코드를 확인한다. 먼저 쿠키를 파일에 저장한다.

```console
$ curl -s -o /dev/null -w '%{http_code}\n' -c cookies.txt \
    -H 'Content-Type: application/json' \
    -d '{"email": "user@example.com", "password": "<비밀번호>"}' \
    https://app.example.com/api/auth/login
200
```

저장한 쿠키로 조회와 로그아웃을 차례로 요청한다. `-b`는 파일의 쿠키를 보내기만 하고 파일을 바꾸지 않으므로, 로그아웃한 뒤에도 같은 토큰으로 요청할 수 있다.

```console
$ API=https://app.example.com/api
$ curl -s -o /dev/null -w '%{http_code}\n' -b cookies.txt $API/auth/me
200
$ curl -s -o /dev/null -w '%{http_code}\n' -b cookies.txt -X POST $API/auth/logout
403
$ curl -s -o /dev/null -w '%{http_code}\n' -b cookies.txt -X POST \
    -H 'Origin: https://app.example.com' $API/auth/logout
204
$ curl -s -o /dev/null -w '%{http_code}\n' -b cookies.txt $API/auth/me
401
```

`Origin`이 없는 로그아웃 요청은 `403`으로 거절되고, 로그아웃한 뒤에는 쿠키를 그대로 보내도 `401`로 응답한다.

## 정리

로그인을 구현할 때는 다음을 정한다.

| 정할 것 | 고르는 기준 |
| --- | --- |
| 로그인 정보를 두는 곳 | 서버들이 같은 저장소를 쓰고 로그아웃을 바로 적용해야 하면 세션, 저장소를 공유하지 않는 서비스가 각자 확인해야 하면 JWT |
| 보내는 방법 | 쿠키를 쓰면 CSRF를, 헤더를 쓰면 토큰을 보관할 곳을 함께 정해야 함 |
| 저장소에 넣을 값 | 유출되어도 그 값만으로 로그인할 수 없는 형태로 저장 |
| 세션이 끝나는 때 | 유출된 토큰을 쓸 수 있는 기간을 제한하려면 로그인한 때부터, 자주 쓰는 사람이 다시 로그인하지 않게 하려면 마지막으로 사용한 때부터 계산 |
| 세션에 넣을 정보 | 요청마다 필요한 값만 넣고, 로그인한 뒤 바뀔 수 있는 값은 언제 다시 맞출지 함께 정함 |

세션은 사용자가 보낸 요청에만 사용할 수 있다. 다음 글 [서버끼리 보내는 요청 인증하기](/posts/backend-7-service-token/)에서는 AI 서버가 결과를 보고할 때처럼 사용자가 없는 요청을 확인한다.
