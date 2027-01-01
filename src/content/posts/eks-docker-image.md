---
title: "Docker 이미지 빌드 구성하기"
date: 2027-01-01T00:09:00+09:00
series: eks
description: "빌드와 실행 단계를 나누고 root가 아닌 계정으로 실행하는 Dockerfile을 작성하고, 모델이 들어가는 큰 이미지의 명령 순서를 정하는 방법."
---

쿠버네티스에 서비스를 배포하려면 이미지부터 있어야 한다. 제안요청서로 아키텍처 초안을 만드는 아키피디아(ArchiPedia)의 서비스는 이미지에 들어가는 것이 저마다 다르다. `frontend`는 정적 파일만 있으면 되지만, 아키텍처 그림을 인식하는 `cv`는 문서를 그림으로 바꾸는 LibreOffice와 글자를 읽는 모델까지 필요해 이미지가 약 5.4GB다. Dockerfile의 순서를 잘못 정하면 코드 한 줄을 고칠 때마다 몇 GB를 다시 설치하게 된다.

이 글에서는 [앞에서 준비한 네임스페이스](/posts/eks-1-namespace-permission/)에 배포할 이미지를 만든다. `backend`의 Dockerfile로 빌드와 실행 단계를 나누고 root가 아닌 계정으로 실행하게 한 뒤, `frontend`와 `cv`에서 달라지는 부분을 다룬다. 이미지를 자동으로 빌드해 레지스트리에 올리는 과정은 [self-hosted runner로 EKS에 배포하기](/posts/eks-7-self-hosted-runner/)에서 다룬다.

## 서비스마다 이미지에 필요한 것

Dockerfile을 쓰기 전에 빌드할 때만 필요한 것과 실행할 때도 필요한 것을 나눈다.

| 서비스 | 빌드할 때만 필요한 것 | 실행할 때 필요한 것 |
| --- | --- | --- |
| `backend` | uv(파이썬 패키지 관리 도구) | 파이썬, 라이브러리, 코드 |
| `frontend` | Node.js, pnpm, 소스 코드 | nginx, 빌드된 정적 파일 |
| `ai-agent` | uv | 파이썬, 라이브러리, 코드, 약 2.3GB인 임베딩 모델 |
| `cv` | 거의 없음 | 파이썬, LibreOffice, 한글 글꼴, PyTorch, OCR 모델, 코드 |

빌드할 때만 필요한 것이 있으면 단계를 나눠 실행 이미지에서 빼고, 대부분이 실행할 때도 필요하면 한 단계로 만든다. `redis`는 공식 이미지를 그대로 사용한다.

## 빌드와 실행 단계 나누기

### 전체 Dockerfile

`backend`의 Dockerfile은 다음과 같다. `FROM`이 두 번 나오는 [멀티 스테이지 빌드](https://docs.docker.com/build/building/multi-stage/)로, 마지막 `FROM` 뒤의 내용만 이미지로 남는다.

```dockerfile
FROM python:3.12-slim AS builder
COPY --from=ghcr.io/astral-sh/uv:0.12.16 /uv /bin/uv
ENV UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    UV_PYTHON_DOWNLOADS=never
WORKDIR /app

COPY pyproject.toml uv.lock ./
RUN --mount=type=cache,target=/root/.cache/uv \
    uv sync --frozen --no-dev --no-install-project

COPY README.md ./
COPY src ./src
RUN --mount=type=cache,target=/root/.cache/uv \
    uv sync --frozen --no-dev --no-editable


FROM python:3.12-slim
RUN useradd --create-home --uid 10001 app
WORKDIR /app
COPY --from=builder /app/.venv /app/.venv
COPY alembic.ini ./
COPY migrations ./migrations
ENV PATH="/app/.venv/bin:$PATH" \
    PYTHONUNBUFFERED=1
USER 10001
EXPOSE 8000
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--no-access-log"]
```

![빌드 단계에서 uv로 의존성과 코드를 .venv에 설치하고, 실행 단계에는 .venv와 마이그레이션 파일만 복사하는 구조](./images/eks-docker-image-1.svg)

### 빌드 단계

라이브러리와 코드를 따로 설치한다. Docker는 [앞 명령과 복사한 파일이 그대로면 저장해 둔 결과를 사용](https://docs.docker.com/build/cache/optimize/)하고, 하나가 바뀌면 그 뒤의 명령을 모두 다시 실행한다. `pyproject.toml`과 `uv.lock`만 먼저 복사해 라이브러리를 설치하면, 코드만 바뀌었을 때는 라이브러리를 다시 설치하지 않는다. `README.md`는 `pyproject.toml`에서 참조하는 파일이라 코드를 설치할 때 필요하다.

환경변수와 옵션의 역할은 다음과 같다.

| 설정 | 역할 |
| --- | --- |
| `UV_COMPILE_BYTECODE=1` | 파이썬 코드를 미리 바이트코드로 만들어 시작 시간을 줄임 |
| `UV_LINK_MODE=copy` | 캐시가 다른 파일 시스템에 있어 링크 대신 복사 |
| `UV_PYTHON_DOWNLOADS=never` | 베이스 이미지의 파이썬만 사용 |
| `--frozen` | `uv.lock`에 적힌 버전 그대로 설치 |
| `--no-dev` | 테스트 도구처럼 개발할 때만 쓰는 라이브러리 제외 |
| `--no-install-project` | 우리 코드는 빼고 라이브러리만 설치 |
| `--no-editable` | 우리 코드를 `.venv` 안에 복사해 설치 |
| `--mount=type=cache` | 내려받은 파일을 이미지 밖에 보관해 다음 빌드에서 재사용 |

`--no-editable`이 없으면 `.venv`에는 소스 폴더를 가리키는 경로만 들어간다. 코드까지 `.venv`에 넣었으므로 실행 단계에는 폴더 하나만 복사하면 된다.

`uv.lock`이 바뀌면 라이브러리를 설치하는 명령을 다시 실행하지만, 캐시 마운트에 남아 있는 파일은 다시 내려받지 않는다. 이 캐시는 이미지에 포함되지 않는다.

### 실행 단계

실행 단계에는 `.venv`와 마이그레이션 파일만 복사한다. uv와 빌드하면서 생긴 파일은 남지 않는다. `.venv`는 빌드 단계의 파이썬 경로를 가리키므로 두 단계에서 같은 베이스 이미지를 사용한다.

`alembic.ini`와 `migrations`는 [데이터베이스 마이그레이션 Job](/posts/eks-8-db-migration/)에서 사용한다. 애플리케이션과 같은 이미지에서 명령만 `alembic upgrade head`로 바꿔 실행하므로, 두 작업의 코드 버전이 달라지지 않는다.

`CMD`는 셸을 거치지 않고 실행되도록 배열로 적었다. `uvicorn`이 PID 1이 되어 쿠버네티스가 보낸 `SIGTERM`을 바로 받는다. 문자열로 적었을 때의 차이는 [Container 깊게 알아보기](/posts/container-internals/)에서 다뤘고, 신호를 받은 뒤 하던 작업을 마치는 방법은 [하던 작업을 마치고 파드 종료하기](/posts/eks-graceful-shutdown/)에서 다룬다.

`--no-access-log`는 uvicorn이 남기는 접속 로그를 끄는 옵션이다. 요청 로그는 애플리케이션이 [검색하기 쉬운 JSON으로 남기므로](/posts/backend-9-request-log/) 같은 요청이 두 번 기록되지 않게 했다.

## root가 아닌 계정으로 실행하기

계정을 지정하지 않으면 컨테이너의 프로세스는 root로 실행된다. 애플리케이션의 취약점으로 컨테이너 안에서 명령을 실행할 수 있게 되면 root 권한까지 함께 넘어간다.

`backend`는 `useradd`로 만든 계정의 번호를 `USER 10001`로 지정했다. 매니페스트에 [`runAsNonRoot: true`](https://kubernetes.io/docs/tasks/configure-pod-container/security-context/)를 넣으면 쿠버네티스가 이 번호를 보고 root가 아닌지 확인한다. `USER app`처럼 이름으로 적으면 확인할 수 없어 컨테이너가 시작되지 않는다. 이름으로 적힌 이미지는 매니페스트의 `runAsUser`에 번호를 적는다.

`COPY`한 파일은 root 소유로 저장된다. 실행 계정은 읽기만 할 수 있으므로 애플리케이션이 자기 코드를 고칠 수 없다. 모델처럼 빌드하면서 내려받은 파일은 다른 계정이 읽을 수 없는 권한으로 저장될 수 있으므로, 읽기 권한을 주거나 소유자를 바꿔야 한다.

`frontend`는 포트도 바꿔야 한다. nginx의 공식 이미지는 root로 시작해 80번 포트를 연다. [`nginx-unprivileged`](https://hub.docker.com/r/nginxinc/nginx-unprivileged)는 처음부터 root가 아닌 계정으로 시작하고 8080번 포트를 연다.

## 정적 파일만 남기기

`frontend`는 화면을 빌드하고 나면 Node.js가 필요 없다. 실행 단계는 nginx에 `dist` 폴더만 복사한다.

```dockerfile
FROM node:24-slim AS build
RUN npm install -g pnpm@11.13.0
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm build

FROM nginxinc/nginx-unprivileged:1.30-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 8080
```

이미지에 넣는 `nginx.conf`에서는 파일에 따라 브라우저가 캐시하는 시간을 다르게 정한다. `server` 블록에서 이 부분은 다음과 같다.

```nginx
location /assets/ {
    try_files $uri =404;
    add_header Cache-Control "public, max-age=31536000, immutable";
}

location / {
    try_files $uri $uri/ /index.html;
    add_header Cache-Control "no-cache";
}
```

`/assets/`의 파일은 내용이 바뀌면 이름에 붙은 해시도 바뀌므로 1년 동안 캐시해도 된다. `index.html`은 이름이 항상 같아 `no-cache`로 매번 새 파일이 있는지 확인하게 한다. 새 이미지를 배포한 뒤에도 브라우저가 이전 `index.html`을 사용하면, 이미 사라진 JavaScript 파일을 요청해 빈 화면이 나온다.

## 큰 이미지의 명령 순서 정하기

### 바뀌지 않는 것부터 설치하기

`cv`는 LibreOffice와 PyTorch, 모델이 모두 실행할 때 필요해 단계를 나눠도 이미지가 작아지지 않는다. 그래서 한 단계로 만들고, 자주 바뀌는 것이 뒤에 오도록 순서를 정했다.

![위에서부터 시스템 패키지, PyTorch, 나머지 라이브러리, OCR 모델, 서비스 코드 순서로 쌓고, 코드만 바뀌면 마지막 명령만 다시 실행하는 구조](./images/eks-docker-image-2.svg)

Dockerfile에서 순서를 정하는 부분은 다음과 같다.

```dockerfile
RUN apt-get update \
 && apt-get install -y --no-install-recommends libreoffice-impress fonts-noto-cjk libgl1 libglib2.0-0 \
    libpango-1.0-0 libpangoft2-1.0-0 libharfbuzz-subset0 libcairo2 \
 && rm -rf /var/lib/apt/lists/*

RUN pip install --index-url https://download.pytorch.org/whl/cpu torch torchvision
COPY PaddleOCR ./PaddleOCR
COPY requirements.txt ./
COPY service/requirements.txt ./service/requirements.txt
RUN pip install -r requirements.txt -r service/requirements.txt

ENV DOCTR_CACHE_DIR=/srv/models/doctr PADDLE_PDX_CACHE_HOME=/srv/models/paddlex
COPY doctr ./doctr
COPY vision/__init__.py vision/text.py ./vision/
COPY service/__init__.py service/config.py service/ocr.py ./service/
RUN python -c "from service.ocr import load_ocr; load_ocr('cpu')" \
 && chown -R app /srv/models

COPY vision ./vision
COPY geometry ./geometry
COPY service ./service
```

PyTorch는 CPU용 저장소에서 먼저 설치한다. 기본 저장소에서 Linux용 PyTorch를 설치하면 GPU를 사용하는 데 필요한 라이브러리까지 함께 설치되는데, 이 클러스터에서는 [GPU 없이 CPU로 인식](/posts/eks-3-requests-limits/)하므로 필요하지 않다. 먼저 설치해 두면 `requirements.txt`를 설치할 때 이미 조건을 만족해 다시 받지 않는다.

`fonts-noto-cjk`가 없으면 LibreOffice가 한글을 네모로 그리고, OCR은 네모가 그려진 그림을 읽게 된다. 오류 없이 결과만 나빠지므로 문서를 그림으로 바꾸는 이미지에서는 글꼴도 함께 확인한다.

`requirements.txt`에는 `PaddleOCR` 폴더를 설치하라는 줄이 있어 이 폴더를 먼저 복사한다. `doctr`는 그림에서 글자의 위치를 찾는 라이브러리로, 모델을 불러올 때 필요하다.

### 모델을 받는 명령에 필요한 파일만 복사하기

OCR 모델은 빌드할 때 내려받아 이미지에 넣는다. 파드가 시작할 때마다 외부에서 받으면 시작이 느려지고, 외부 저장소가 응답하지 않을 때 서비스도 시작하지 못한다. 모델을 두는 곳에 따른 차이는 [프로브와 롤링 업데이트](/posts/eks-4-probe-rolling-update/)에서 다룬다.

모델을 받으려면 모델의 이름과 설정이 적힌 코드가 필요하다. 처음에는 그림을 인식하는 전체 과정이 담긴 `pipeline.py`를 불러와 모델을 받았다. 그런데 이 파일이 새로 추가된 `geometry` 패키지를 사용하기 시작하자 이미지 빌드가 실패했다. Dockerfile에는 `geometry`를 복사하는 명령이 없었기 때문이다.

```text
ModuleNotFoundError: No module named 'geometry'
```

모델을 받는 명령 앞에서 `geometry`를 복사하면 빌드는 되지만, 그 폴더가 바뀔 때마다 모델을 다시 받는다. 그래서 모델을 불러오는 함수만 `service/ocr.py`로 분리하고, 그 파일이 사용하는 코드만 먼저 복사했다. 이제 다른 코드를 고쳐도 모델을 다시 받지 않는다.

`ai-agent`의 임베딩 모델도 같은 방법으로 넣는다. 모델의 이름과 버전이 적힌 `embedding` 폴더만 먼저 복사해 모델을 받고, 나머지 코드는 그 뒤에 복사한다.

```dockerfile
COPY pyproject.toml uv.lock README.md ./
RUN uv sync --frozen --no-dev --no-install-project

# 모델의 이름과 버전이 적힌 폴더만 먼저 복사한다
ENV EMBED_CACHE_DIR=/srv/models
COPY src/app/__init__.py ./src/app/
COPY src/app/embedding ./src/app/embedding
RUN PYTHONPATH=src .venv/bin/python -m app.embedding.download && chmod -R a+rX /srv/models

COPY src ./src
RUN uv sync --frozen --no-dev
```

의존성과 `embedding` 폴더가 그대로라면 다른 코드를 고쳐도 모델을 다시 받지 않는다. 모델은 root로 내려받으므로 `chmod`로 실행 계정도 읽을 수 있게 한다. `backend`와 달리 `--no-editable`을 쓰지 않아 `.venv`에는 소스 폴더의 경로만 들어가므로, 실행 단계에는 `.venv`와 모델, `src`를 함께 복사한다.

## 이미지에 넣지 않을 파일 정하기

`COPY . .`처럼 폴더를 통째로 복사하면 필요 없는 파일도 이미지에 들어간다. 빌드에서 제외할 파일은 `.dockerignore`에 적는다. `frontend`의 `.dockerignore`는 다음과 같다.

```properties
node_modules
dist
.env
.env.*
.DS_Store
*.log
```

`node_modules`에는 PC의 운영체제에 맞춘 파일이 들어 있어 Linux 이미지에 복사하면 실행되지 않을 수 있다.

`.env`에는 비밀번호와 API 키가 있다. 이미지는 명령마다 바뀐 내용을 층으로 쌓아 두므로, 한 단계로 만드는 이미지에서는 뒤에서 `.env`를 삭제해도 앞의 층에 남아 이미지를 받은 사람이 꺼내 볼 수 있다. 단계를 나눈 `frontend`의 이미지에는 `.env`가 남지 않지만, Vite가 [`VITE_`로 시작하는 값을 JavaScript에 넣으므로](https://vite.dev/guide/env-and-mode) 빌드한 PC의 값이 화면에 공개될 수 있다. 비밀값은 이미지에 넣지 않고 [실행할 때 Secret으로 전달](/posts/eks-2-kustomize/)한다.

## 이미지 확인하기

빌드한 이미지로 실행 계정과 들어 있는 파일을 확인한다.

```console
$ docker build -t backend:local .
$ docker run --rm backend:local id
uid=10001(app) gid=10001(app) groups=10001(app)
$ docker run --rm backend:local ls -A /app
.venv
alembic.ini
migrations
```

`uid`가 0이 아니고, 소스 폴더와 `.env`가 없다. uv도 빌드 단계에만 있으므로 실행 이미지에서는 찾을 수 없다.

코드만 고친 뒤 다시 빌드하면 라이브러리를 설치하는 명령은 저장해 둔 결과를 사용한다. 진행 상황을 줄 단위로 출력하면 `CACHED`로 표시된다.

```console
$ docker build --progress=plain -t backend:local . 2>&1 | grep -A1 'uv sync'
#10 [builder 5/8] RUN --mount=type=cache,target=/root/.cache/uv     uv sync --frozen --no-dev --no-install-project
#10 CACHED
--
#14 [builder 8/8] RUN --mount=type=cache,target=/root/.cache/uv     uv sync --frozen --no-dev --no-editable
#14 0.247    Building app @ file:///app
```

라이브러리를 설치하는 명령에 `CACHED`가 없다면 그 앞에서 자주 바뀌는 파일을 복사하고 있는지 확인한다.

## 정리

Dockerfile을 작성할 때는 다음 순서로 정한다.

| 확인할 것 | 정하는 방법 |
| --- | --- |
| 빌드할 때만 필요한 도구가 있는가 | 있으면 단계를 나누고, 대부분 실행할 때도 필요하면 한 단계로 만든다 |
| 다시 실행하면 오래 걸리는 명령은 무엇인가 | 앞에 두고, 그 명령이 사용하는 파일만 먼저 복사한다 |
| 실행할 때 외부에서 받는 파일이 있는가 | 이미지의 크기와 시작할 때 외부에 의존하는 정도를 비교해 정한다 |
| 어떤 계정으로 실행하는가 | 번호로 지정하고, 필요한 파일과 포트를 사용할 수 있는지 확인한다 |
| 이미지에 남으면 안 되는 파일이 있는가 | `.dockerignore`로 복사하기 전에 제외한다 |

다음 글 [Kustomize로 배포 구성하기](/posts/eks-2-kustomize/)에서는 이 이미지를 배포할 매니페스트를 작성한다.
