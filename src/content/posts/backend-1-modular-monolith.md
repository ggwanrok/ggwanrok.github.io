---
title: "모듈형 모놀리스로 백엔드 구성하기"
date: 2026-12-31T18:01:00+09:00
series: backend
description: "서비스를 나누는 방법과 하나로 두는 방법을 비교하고, 환경변수로 역할을 선택하는 모듈형 모놀리스를 FastAPI로 구성하는 방법."
---

아키피디아(ArchiPedia)는 제안요청서를 분석해 아키텍처 초안을 만드는 서비스다. 사용자가 제안요청서를 올리면 API 서버가 AI 서버에 작업을 맡기고, 작업이 끝나면 화면에 알려 준다. 이 시리즈에서는 그 사이에 있는 API 서버를 다룬다.

API 서버는 로그인, AI 작업, 실시간 알림을 맡는다. 처음에는 세 개의 서비스로 나눌 계획이었지만, 이미지 하나로 배포하고 실행할 역할을 환경변수로 고르는 모듈형 모놀리스로 바꿨다. 이 글에서는 두 구조를 비교하고, FastAPI로 역할을 나누는 방법과 서버가 바뀌어도 로그인과 작업이 이어지도록 상태를 두는 방법을 다룬다.

이 서비스를 EKS에 배포하고 운영한 과정은 [네임스페이스 권한으로 EKS 배포 환경 준비하기](/posts/eks-1-namespace-permission/)부터, 완료 알림을 화면에 보내는 과정은 [SSE로 작업 완료 알림 보내기](/posts/realtime-1-sse/)부터 다룬다.

## 서비스를 나눌 것인가

API 서버가 맡는 일은 크게 세 가지다.

```text
auth
→ 가입, 로그인, 세션

core
→ 파일 업로드, 문서, 초안, AI 작업

notify
→ 브라우저에 실시간 알림 전송
```

서비스를 나누면 따로 배포하고 따로 늘릴 수 있지만, 서비스마다 이미지와 배포 파이프라인, 매니페스트가 필요하고 서비스 사이의 호출과 인증도 관리해야 한다.

| 구조 | 장점 | 단점 |
| --- | --- | --- |
| 서비스 세 개 | 서비스마다 따로 배포하고 늘릴 수 있음 | 이미지, 파이프라인, 매니페스트가 세 벌 필요함 |
| 애플리케이션 하나 | 구조가 단순함 | 기능 사이의 경계가 흐려져 나중에 나누기 어려움 |
| 모듈형 모놀리스 | 배포는 하나로 하고, 필요할 때 역할별로 나눌 수 있음 | 함께 배포되고, 경계를 코드의 규칙으로 지켜야 함 |

서비스를 나누는 이득은 서로 다른 속도로 바뀌거나, 필요한 자원의 양이 크게 다를 때 커진다. 이 서비스에서 자원을 많이 쓰는 분석은 이미 AI 서버로 분리되어 있어, 나머지를 더 나눠 얻는 이득이 크지 않았다. 그래서 API 서버는 모듈형 모놀리스로 구성했다. 서비스를 나누는 기준은 [MSA 설계 이해하기 1 - DDD와 Bounded Context](/posts/msa-1-ddd-bounded-context/)에서 다뤘다.

## 전체 구조

모듈형 모놀리스는 하나로 배포하되 안쪽을 독립된 모듈로 나눈 애플리케이션이다. 여기서는 이미지 하나에 세 역할의 코드를 모두 넣고, 시작할 때 환경변수 `APP_ROLES`로 실행할 역할을 고른다.

![API 서버 이미지 하나에 auth, core, notify 역할이 들어 있고, auth와 core는 PostgreSQL을, core는 S3를, 세 역할 모두 Redis를 사용하는 구조](./images/backend-1-modular-monolith-1.svg)

역할끼리는 함수를 직접 호출하지 않고 Redis와 PostgreSQL로만 이어진다. `core`가 화면에 알림을 보낼 때도 `notify`의 코드를 호출하지 않고 [Redis에 메시지를 발행](/posts/realtime-2-redis-pubsub/)한다. 두 역할이 다른 서버에서 실행되어도 같은 방법으로 동작한다.

## 코드 나누기

### 패키지 구성

패키지는 도메인마다 하나씩 만들고, 그 안에서 계층을 나눈다.

```text
app/
├─ main.py          역할별 라우터를 모아 앱을 만듦
├─ background.py    주기적으로 실행하는 정리 작업
├─ auth/            가입, 로그인
├─ upload/          파일 업로드
├─ knowledge/       초안을 만들 때 참고하는 설계 사례
├─ constraint/      초안이 지켜야 하는 제약사항 문서
├─ domain/          업무 도메인 목록
├─ generation/      초안 생성
├─ job/             AI 작업
├─ agent/           AI 서버 조회
├─ notify/          실시간 알림
└─ common/          데이터베이스, Redis, 설정, 인증
```

계층별로 폴더를 나누면 기능 하나를 고칠 때 여러 폴더를 오가야 하지만, 도메인별로 나누면 폴더 하나에서 끝난다. 패키지는 대부분 다음 파일로 이루어진다.

| 파일 | 하는 일 |
| --- | --- |
| `controller.py` | 요청을 검사하고 응답을 만듦 |
| `service.py` | 업무 규칙을 처리하고 트랜잭션을 커밋함 |
| `repository.py` | 데이터베이스에 쿼리를 실행함 |
| `model.py` | 테이블과 상태 값을 정의함 |
| `schema.py` | 요청과 응답의 형식을 정의함 |
| `tasks.py` | AI 작업에 보낼 입력을 만들고 결과를 저장함. AI 작업이 있는 패키지에만 둠 |

### 모듈 사이의 규칙

프로세스가 하나이므로 어떤 모듈이든 다른 모듈을 `import`할 수 있다. 경계가 흐려지지 않도록 규칙을 정했다.

- 사용자 테이블은 `auth`만 읽고 쓴다. 다른 모듈은 사용자 ID만 저장한다.
- `notify`는 `core`의 모듈을 `import`하지 않는다. Redis로 받는 메시지의 형식만 안다.
- `job`은 다른 도메인의 `service`를 `import`하지 않는다. 각 도메인이 만든 처리 함수를 `main.py`가 `job`에 등록한다.
- 같은 역할 안에서는 상대 모듈의 `service`에 있는 함수를 호출한다. 초안을 만들 때 `upload`의 함수로 업로드한 파일을 확인하는 것이 그 예다.
- 라우터를 모으고, 작업을 등록하고, 정리 작업을 묶는 일은 `main.py`와 `background.py`에서만 한다.

[로그인한 사용자를 확인하는 코드](/posts/backend-6-session-login/)는 `common`에 두었다. `auth`가 로그인할 때 Redis에 세션을 저장하면, 다른 역할은 `auth`를 호출하지 않고 Redis에서 세션을 직접 읽는다.

## 역할 선택하기

### 설정 읽기

`APP_ROLES`에는 `all` 또는 `auth,notify`처럼 쉼표로 구분한 역할을 넣는다.

```python
ALL_ROLES = frozenset({"auth", "core", "notify"})


def parse_roles(value: str) -> frozenset[str]:
    names = {part.strip() for part in value.split(",") if part.strip()}
    if names == {"all"}:
        return ALL_ROLES
    if not names or names - ALL_ROLES:
        raise ValueError(f"APP_ROLES는 'all' 또는 {sorted(ALL_ROLES)}의 조합이어야 합니다: {value!r}")
    return frozenset(names)


class Settings(BaseSettings):
    app_roles: str = "all"

    @field_validator("app_roles")
    @classmethod
    def validate_roles(cls, value: str) -> str:
        parse_roles(value)
        return value

    @property
    def roles(self) -> frozenset[str]:
        return parse_roles(self.app_roles)
```

정의되지 않은 역할이 있으면 서버가 시작되지 않는다. `notfy`처럼 잘못 적은 값을 그대로 두면 알림 API가 없는 서버가 정상으로 실행되고, 요청을 보낸 뒤에야 404로 알게 된다.

### 라우터와 백그라운드 작업 등록

역할마다 라우터를 하나씩 두고, 선택한 역할의 라우터만 앱에 추가한다.

```python
ROUTERS = {
    "auth": auth_controller.router,
    "core": core_router,
    "notify": notify_controller.router,
}


def create_app(settings: Settings) -> FastAPI:
    @asynccontextmanager
    async def lifespan(app: FastAPI):
        app.state.settings = settings
        app.state.engine = create_async_engine(settings.database_url)
        app.state.sessionmaker = async_sessionmaker(app.state.engine, expire_on_commit=False)
        app.state.redis = Redis.from_url(settings.redis_url)
        app.state.storage = Storage(settings)
        tasks = []
        if "core" in settings.roles:
            tasks.append(asyncio.create_task(sweep_loop(app.state)))
        if "notify" in settings.roles:
            app.state.hub = Hub(settings.notify_max_connections_per_user)
            tasks.append(asyncio.create_task(subscribe_loop(app.state.redis, app.state.hub)))
        try:
            yield
        finally:
            for task in tasks:
                task.cancel()
                with suppress(asyncio.CancelledError):
                    await task
            await app.state.redis.aclose()
            await app.state.engine.dispose()

    app = FastAPI(lifespan=lifespan)
    app.state.roles = settings.roles
    app.include_router(health_router)
    for role in sorted(settings.roles):
        app.include_router(ROUTERS[role])
    return app


app = create_app(Settings())
```

`lifespan`은 서버가 시작할 때 데이터베이스 엔진과 Redis 클라이언트를 만들고, 종료할 때 백그라운드 작업을 멈춘 뒤 연결을 닫는다. 실제 연결은 처음 사용할 때 맺는다. 백그라운드 작업도 역할을 따른다. `core`는 [멈춘 작업을 정리하는 루프](/posts/backend-3-job-recovery/)를, `notify`는 [Redis를 구독하는 루프](/posts/realtime-2-redis-pubsub/)를 실행한다.

`core_router`는 업로드, 초안, 작업처럼 `core`에 속한 도메인의 라우터를 묶은 것이다. 상태를 확인하는 `health_router`는 역할과 관계없이 항상 추가한다. `Storage`는 S3에 파일을 저장하는 클래스이고, `notify_max_connections_per_user`는 [사용자마다 열 수 있는 알림 연결 수](/posts/realtime-3-reconnect-storm/)다.

Spring의 `@Profile`이 활성화된 프로필에 따라 Bean을 등록하는 것과 비슷하다. 여기서는 Bean 대신 라우터와 백그라운드 작업을 고른다.

### 필요한 설정 검사하기

설정에 로컬 개발용 기본값이 있으면 배포할 때 환경변수를 빠뜨려도 서버가 시작된다. 이때 보이는 증상은 원인과 거리가 멀다. 데이터베이스 주소를 빠뜨리면 준비 상태 검사만 계속 실패하고, AI 서버의 주소를 빠뜨리면 사용자가 초안을 요청하는 순간 실패한다.

그래서 배포 환경에서는 선택한 역할에 필요한 값이 모두 있는지 시작할 때 검사한다. `Settings`에 다음 검사를 추가한다.

```python
    model_config = SettingsConfigDict(env_file=".env", extra="ignore", hide_input_in_errors=True)

    app_env: Literal["local", "prod"] = "local"
    database_url: str = "postgresql+asyncpg://app:app@localhost:5432/app"
    redis_url: str = "redis://localhost:6379/0"
    s3_bucket: str = ""
    ai_agent_url: str = ""

    @model_validator(mode="after")
    def check_prod(self) -> "Settings":
        if self.app_env != "prod":
            return self
        required = {"redis_url"}
        if self.roles & {"auth", "core"}:
            required.add("database_url")
        if "core" in self.roles:
            required |= {"s3_bucket", "ai_agent_url"}
        missing = [
            name.upper()
            for name in sorted(required)
            if name not in self.model_fields_set or not getattr(self, name)
        ]
        if missing:
            raise ValueError(f"필요한 설정이 없습니다: {', '.join(missing)}")
        return self
```

`model_fields_set`에는 환경변수 등으로 직접 넣은 값의 이름만 들어 있어 기본값과 구분할 수 있다. `model_config`에 적은 옵션의 역할은 다음과 같다.

| 옵션 | 역할 |
| --- | --- |
| `env_file` | 개발할 때 `.env` 파일에서도 값을 읽음 |
| `extra="ignore"` | `.env`에 `Settings`에 없는 값이 있어도 넘어감 |
| `hide_input_in_errors` | 오류 메시지에 입력값을 넣지 않음. 없으면 데이터베이스 비밀번호가 로그에 남을 수 있음 |

검사에 실패하면 새 파드가 시작되지 않는다. [롤링 업데이트](/posts/eks-4-probe-rolling-update/)로 배포하므로 기존 파드가 계속 요청을 처리하고, 잘못된 설정은 서비스 중단이 아니라 배포 실패로 드러난다.

## 상태를 서버 밖에 두기

라우터를 나누는 것만으로는 역할을 다른 서버로 옮길 수 없다. `auth`가 세션을 메모리에 저장하고 `core`가 그 메모리를 읽는다면, 두 역할을 나누는 순간 로그인이 풀린다. 그래서 역할끼리 메모리를 공유하지 않고 상태를 모두 외부 저장소에 두었다.

| 상태 | 저장하는 곳 | 서버가 종료되면 |
| --- | --- | --- |
| 로그인 세션 | Redis | 유지됨 |
| 작업의 상태와 결과 | PostgreSQL | 유지됨 |
| 업로드한 파일 | S3 | 유지됨 |
| SSE 연결 | 서버의 메모리 | 브라우저가 새 서버로 다시 연결함 |

SSE 연결은 서버의 메모리에 있을 수밖에 없다. 대신 [Redis Pub/Sub](/posts/realtime-2-redis-pubsub/)으로 모든 서버에 알림을 보내, 사용자가 어느 서버에 연결되어 있어도 받을 수 있게 했다.

이 구조는 서버를 한 대만 실행할 때도 필요하다. 배포하는 동안에는 새 서버와 기존 서버가 함께 실행되기 때문이다.

![배포하는 동안 브라우저의 요청이 기존 서버와 새 서버로 나뉘어 들어와도, 두 서버가 같은 Redis의 세션과 PostgreSQL의 작업 상태를 사용하는 구조](./images/backend-1-modular-monolith-2.svg)

기존 서버에서 로그인한 사용자의 다음 요청이 새 서버로 가도 같은 세션을 읽는다. AI 서버가 작업 결과를 어느 서버에 보고하더라도 같은 작업의 상태가 바뀐다.

## 역할별로 실행하기

`APP_ROLES`에 `notify`만 넣어 서버를 실행한다.

```bash
$ APP_ROLES=notify uvicorn app.main:app --port 8000
```

상태 확인 API는 서버가 맡은 역할을 함께 돌려준다.

```bash
$ curl http://localhost:8000/healthz
```

```json
{ "status": "ok", "roles": ["notify"] }
```

이 서버에는 알림 API만 있다. 초안 목록을 요청하면 404를 응답한다.

```bash
$ curl -o /dev/null -w '%{http_code}\n' http://localhost:8000/v1/generations
```

```console
404
```

배포할 때는 `APP_ROLES=all`로 세 역할을 함께 실행한다. SSE 연결이 늘어 알림만 따로 늘려야 한다면 같은 이미지를 `APP_ROLES=notify`로 하나 더 실행하고, Ingress에서 `/api/v1/stream` 요청만 그쪽으로 보내면 된다. 코드는 바꾸지 않는다.

## 정리

기능이 여러 개라는 것만으로 서비스를 나누지 않고, 나눠서 얻는 것이 있을 때 나눈다.

- 필요한 자원이나 배포하는 시기가 크게 다른 기능부터 따로 뗀다. 아키피디아에서는 AI 분석이 여기에 해당했다.
- 나머지는 함께 배포하되, 역할끼리 직접 호출하지 않고 상태를 외부에 두어 나중에 뗄 수 있게 한다.
- 한 기능에만 요청이 몰리면 서비스를 새로 만들기 전에 같은 이미지를 그 역할로 더 실행해 본다.
- 역할을 설정으로 고르는 만큼, 잘못된 설정은 시작할 때 드러나게 한다.

다음 글 [오래 걸리는 AI 작업을 비동기로 처리하기](/posts/backend-2-async-job/)에서는 `core`가 몇 분씩 걸리는 작업을 접수하고 결과를 받는 방법을 다룬다.
