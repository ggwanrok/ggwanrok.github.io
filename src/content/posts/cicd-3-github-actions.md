---
title: "GitHub Actions와 GHCR 자동 배포"
date: 2026-05-04T17:36:34.961+09:00
series: cicd
description: "dev 브랜치에 push하면 테스트, 이미지 빌드, GHCR push, EC2 배포까지 실행되는 deploy.yml과 GitHub Secrets, 토큰 설정."
---

코드를 고칠 때마다 EC2에 접속해 `git pull`과 빌드를 하고 jar 파일을 다시 실행하면, 명령 하나만 빠뜨려도 배포가 잘못된다. 서버에서 빌드하는 동안에는 실행 중인 애플리케이션과 메모리를 나눠 쓴다.

이 글에서는 [EC2와 Docker Compose 배포 환경 구성](/posts/cicd-4-ec2/)에서 준비한 서버에 GitHub Actions와 GHCR로 자동 배포를 연결한다. 전체 구조 그림은 그 글에 있다. CI/CD를 도입한 이유와 `deploy.yml` 전체를 먼저 보고, 실행 조건, 빌드와 테스트, GitHub Secrets와 토큰, 이미지 push, EC2 배포를 차례로 다룬다.

## CI/CD를 도입한 이유

초기에는 EC2에 직접 접속해서 jar 파일을 실행하거나, 서버에서 직접 코드를 pull 받은 뒤 빌드하는 방식도 고려할 수 있다. 예를 들면 다음과 같은 방식이다.

```text
EC2 접속
  ↓
git pull
  ↓
./gradlew build
  ↓
java -jar app.jar
```

이 방식은 단순하지만 몇 가지 문제가 있다.

1. EC2에 JDK를 설치해야 하고, Gradle Wrapper(`gradlew`)가 내려받는 Gradle과 의존성도 서버에 쌓인다.
2. 배포할 때마다 서버에서 직접 빌드를 수행해야 하므로 서버 부담이 커진다.
3. MySQL, RabbitMQ 같은 의존 서비스까지 함께 관리하려면 환경 재현성이 떨어진다.
4. 사람이 직접 명령어를 실행해야 하므로 실수가 발생하기 쉽다.

그래서 이번 프로젝트에서는 다음과 같은 방향으로 배포 구조를 잡았다.

- 빌드와 테스트는 GitHub Actions에서 수행한다.
- 애플리케이션은 Docker 이미지로 패키징한다.
- 이미지는 GHCR에 저장한다.
- EC2는 완성된 이미지를 pull 받아 실행만 한다.
- MySQL, RabbitMQ 등 의존 서비스는 Docker Compose로 함께 관리한다.

즉, EC2는 빌드 서버가 아니라 실행 서버로만 사용한다.

## workflow 파일 전체

배포 과정은 `.github/workflows/deploy.yml` 파일에 적는다. 이 파일은 GitHub Actions가 어떤 조건에서 실행되고, 어떤 순서로 작업을 수행할지 정의한다.

```yaml
name: Deploy

on:
  push:
    branches:
      - dev
  workflow_dispatch:

permissions:
  contents: read
  packages: write

env:
  IMAGE_NAME: ghcr.io/solvesyncproject/solve_sync_spring_server

jobs:
  deploy:
    runs-on: ubuntu-latest

    steps:
      - name: Checkout
        uses: actions/checkout@v5

      - name: Set up Java
        uses: actions/setup-java@v5
        with:
          distribution: temurin
          java-version: '17'

      - name: Build
        run: |
          chmod +x ./gradlew
          ./gradlew clean test bootJar

      - name: Set up Docker Buildx
        uses: docker/setup-buildx-action@v3

      - name: Login to GHCR
        uses: docker/login-action@v4
        with:
          registry: ghcr.io
          username: ${{ github.actor }}
          password: ${{ secrets.GITHUB_TOKEN }}

      - name: Build and push image
        uses: docker/build-push-action@v7
        with:
          context: .
          push: true
          tags: |
            ${{ env.IMAGE_NAME }}:latest
            ${{ env.IMAGE_NAME }}:${{ github.sha }}

      - name: Deploy to EC2
        env:
          EC2_HOST: ${{ secrets.EC2_HOST }}
          EC2_USER: ${{ secrets.EC2_USER }}
          EC2_SSH_KEY: ${{ secrets.EC2_SSH_KEY }}
          GHCR_USERNAME: ${{ secrets.GHCR_USERNAME }}
          GHCR_PAT: ${{ secrets.GHCR_PAT }}
        run: |
          mkdir -p ~/.ssh
          echo "$EC2_SSH_KEY" > ~/.ssh/ec2_key
          chmod 600 ~/.ssh/ec2_key

          ssh -i ~/.ssh/ec2_key -o StrictHostKeyChecking=no "$EC2_USER@$EC2_HOST" "
            cd ~/solvesync &&
            echo '$GHCR_PAT' | docker login ghcr.io -u '$GHCR_USERNAME' --password-stdin &&
            docker compose pull app &&
            docker compose up -d
          "
```

`name`은 GitHub Actions 화면에 표시될 workflow 이름이다. GitHub Repository의 `Actions` 탭에 들어가면 `Deploy`라는 이름으로 실행 기록을 확인할 수 있다.

## 실행 조건과 실행 환경

이 workflow는 두 가지 방식으로 실행될 수 있다.

1. dev 브랜치에 push될 때 자동 실행
2. GitHub Actions 화면에서 Run workflow 버튼으로 수동 실행

### dev 브랜치 push

`on.push.branches`에 `dev`를 지정했으므로 `git push origin dev`를 실행하면 GitHub는 `dev` 브랜치에 push 이벤트가 발생한 것을 감지하고, `Deploy` workflow를 실행한다. 즉, 현재 구조에서 `dev` 브랜치는 배포 기준 브랜치 역할을 한다.

일반적인 개발 흐름은 다음과 같다.

```text
feature 브랜치에서 기능 개발
  ↓
Pull Request 생성
  ↓
dev 브랜치로 merge
  ↓
dev 브랜치에 push 이벤트 발생
  ↓
GitHub Actions 자동 배포 실행
```

### 수동 실행

`workflow_dispatch`는 GitHub Actions 화면에서 수동으로 workflow를 실행할 수 있게 해준다. workflow 파일이 저장소의 기본 브랜치에 있어야 쓸 수 있으며, 이 프로젝트의 기본 브랜치는 `dev`다. 수동 실행 기능을 넣어두면, 서버에서 문제가 발생해 `dev`의 최신 커밋을 다시 배포하고 싶을 때 유용하다. Run workflow는 고른 브랜치의 마지막 커밋을 실행하므로, 그 사이 `dev`가 바뀌었다면 이전에 배포한 커밋과 다르다. 같은 커밋을 다시 배포하려면 실행 기록에서 Re-run을 사용한다. Re-run은 처음 실행과 같은 커밋으로 동작하고, 처음 실행한 뒤 30일까지 할 수 있다.

수동 실행에서는 `dev`가 아닌 브랜치도 고를 수 있어, 그 브랜치의 이미지가 `latest`로 배포될 수 있다. 위 workflow에는 이를 막는 조건이 없다. 막으려면 job에 다음 조건을 넣는다.

```yaml
jobs:
  deploy:
    if: github.ref == 'refs/heads/dev'
```

### Job과 Runner

GitHub Actions에서 실제 작업 단위를 `job`이라고 한다. 여기서는 `deploy`라는 job 하나를 정의했다. `runs-on: ubuntu-latest`는 GitHub가 제공하는 Ubuntu 기반 가상 머신에서 작업을 실행한다는 뜻이다. 즉, CI/CD 작업은 내 로컬 PC나 EC2에서 처음부터 실행되는 것이 아니라, GitHub Actions가 임시로 제공하는 서버인 Runner에서 실행된다.

## 코드 빌드와 테스트

### Repository checkout

`actions/checkout`은 GitHub Repository의 코드를 Actions Runner로 가져온다. 쉽게 말해 Actions Runner에서 다음과 비슷한 작업을 수행하는 것이다.

```bash
git clone https://github.com/SolveSyncProject/solve_sync_spring_server.git
```

이 단계가 끝나면 Actions Runner에는 프로젝트 파일들이 존재하게 된다.

```text
Actions Runner 작업 디렉토리
├── src
├── build.gradle
├── settings.gradle
├── gradlew
├── Dockerfile
└── .github/workflows/deploy.yml
```

이후 단계들은 이 코드를 기준으로 빌드와 Docker 이미지 생성을 진행한다.

### Java 17 환경 설정

`actions/setup-java`는 Actions Runner에 Java 17 환경을 설정한다. Spring Boot 프로젝트가 Java 17 기반으로 작성되어 있기 때문에, 빌드를 수행하려면 Java 17이 필요하다. 여기서는 `temurin` 배포판을 사용했다. GitHub Actions에서는 빌드가 필요하므로 JDK가 필요하고, Docker 컨테이너에서는 실행만 하면 되므로 JRE를 사용했다.

### Gradle 빌드

먼저 `chmod +x ./gradlew`로 Linux 환경에서 `gradlew` 파일을 실행할 수 있도록 실행 권한을 부여한다. GitHub Actions Runner는 Ubuntu 환경이고 권한이 없으면 `./gradlew`를 실행할 수 없으므로, 실행 권한을 명시적으로 부여해주는 것이 안전하다.

`./gradlew clean test bootJar`는 세 가지 작업을 순서대로 수행한다.

```text
clean
→ build 디렉토리의 이전 빌드 결과물 삭제

test
→ 테스트 코드 실행

bootJar
→ 실행 가능한 Spring Boot jar 파일 생성
```

테스트가 실패하면 이후 단계로 넘어가지 않는다. 즉, 테스트가 실패한 코드는 Docker 이미지로 만들어지지도 않고 EC2에 배포되지도 않는다. 빌드가 성공하면 보통 `build/libs/*.jar` 경로에 jar 파일이 생성되고, 이 파일은 이후 Dockerfile에서 사용된다.

## GitHub Secrets와 토큰

### GitHub Secrets 등록

민감한 값들은 코드에 직접 작성하지 않는다. 특히 다음 값들은 절대 Repository에 올리면 안 된다.

- EC2 private key
- GHCR PAT
- DB password
- JWT secret
- OAuth client secret
- OpenAI API key

이 가운데 배포에 쓰는 EC2 private key와 GHCR PAT은 GitHub Secrets에 저장했다. DB password처럼 애플리케이션이 쓰는 값은 EC2의 `.env`와 `application.yml`에서 관리한다.

Repository에서 Secrets를 등록하는 경로는 다음과 같다.

```text
Repository
  → Settings
  → Secrets and variables
  → Actions
  → New repository secret
```

이 배포를 위해 등록한 Secrets는 다음과 같다.

```text
EC2_HOST
→ EC2 퍼블릭 IP 또는 도메인

EC2_USER
→ EC2 SSH 접속 사용자
→ Ubuntu AMI 기준 보통 ubuntu

EC2_SSH_KEY
→ EC2 접속용 private key 전체 내용

GHCR_USERNAME
→ GHCR 로그인에 사용할 GitHub 계정명

GHCR_PAT
→ EC2에서 GHCR private image를 pull하기 위한 Personal Access Token
```

`EC2_SSH_KEY`를 등록할 때는 private key 파일 내용을 그대로 넣어야 한다.

```text
-----BEGIN OPENSSH PRIVATE KEY-----
...
-----END OPENSSH PRIVATE KEY-----
```

### GITHUB_TOKEN과 GHCR_PAT

이 배포에서는 GHCR에 두 번 로그인하고, 두 로그인은 서로 다른 토큰을 쓴다.

```text
GITHUB_TOKEN
→ GitHub Actions 내부에서 GHCR에 이미지를 push할 때 사용

GHCR_PAT
→ EC2 서버가 GHCR에서 이미지를 pull할 때 사용
```

`GITHUB_TOKEN`은 GitHub Actions에서 자동으로 제공되므로 직접 등록할 필요가 없다. 이 토큰의 권한은 workflow의 `permissions`에 명시했다. `contents: read`는 Repository의 코드를 읽을 수 있는 권한으로, `actions/checkout`이 코드를 가져오려면 필요하다. `packages: write`는 GitHub Packages, 즉 GHCR에 이미지를 업로드하기 위한 권한이다.

Runner에서 GHCR에 로그인하는 단계는 `docker/login-action`이다. `registry`에는 GitHub Container Registry 주소인 `ghcr.io`를, `password`에는 `GITHUB_TOKEN`을 지정했다. `username`의 `github.actor`는 현재 workflow를 실행한 GitHub 사용자 또는 주체를 의미한다. 예를 들어 내가 `dev` 브랜치에 push해서 workflow가 실행되었다면, 내 GitHub 계정명이 들어간다.

`GITHUB_TOKEN`은 EC2에는 자동으로 제공되지 않고, job이 끝나면 만료된다. 따라서 EC2가 GHCR에서 private image를 pull하기 위해 별도의 Personal Access Token을 발급하고, 이를 `GHCR_PAT`로 등록했다. GHCR은 PAT 가운데 classic만 받는다. 이미지를 내려받는 데는 `read:packages` 권한이면 충분하다.

## 이미지 빌드와 push

### Docker Buildx 설정

Docker Buildx는 Docker 이미지를 빌드하기 위한 확장 빌드 도구다. 일반적인 `docker build`보다 더 다양한 기능을 제공한다. 예를 들면 다음과 같다.

- 멀티 플랫폼 이미지 빌드
- 빌드 캐시 활용
- 고급 빌드 옵션 지원
- GitHub Actions와의 자연스러운 통합

이번 프로젝트에서는 복잡한 멀티 플랫폼 빌드를 사용하지는 않았지만, `docker/build-push-action`을 사용하기 위한 표준적인 구성으로 Buildx를 설정했다. 위 workflow에 쓴 `docker/setup-buildx-action@v3`은 Node 20용으로 만들어진 버전이다. GitHub은 2026년 9월에 Runner에서 Node 20을 없앴으므로, 새로 작성한다면 Node 24용인 `@v4`를 사용한다.

### 빌드 컨텍스트와 push

`docker/build-push-action`은 Dockerfile을 기반으로 Docker 이미지를 빌드하고, GHCR에 push한다.

`context: .`는 Docker 빌드 컨텍스트를 현재 프로젝트 루트로 지정한다. 즉, Docker는 현재 Repository 루트를 기준으로 Dockerfile과 필요한 파일을 찾는다. Dockerfile은 프로젝트 루트에 있고, Gradle build 결과물인 jar 파일도 `build/libs` 아래에 존재하므로 Dockerfile의 `COPY`가 정상적으로 동작한다.

`push: true`는 이미지를 빌드한 뒤 Registry에 업로드하겠다는 의미다. 만약 `push: false`이고 `load`도 켜지 않으면, `setup-buildx-action`이 기본으로 만드는 `docker-container` 빌더에서는 결과가 빌드 캐시에만 남는다. GHCR에 올라가지 않는 것은 물론 Runner의 `docker images`에도 보이지 않는다. EC2는 GHCR에서 이미지를 pull 받아야 하므로 반드시 `push: true`가 필요하다.

### 이미지 이름과 태그

이미지 이름 구조는 다음과 같다.

```text
ghcr.io/{GitHub 조직 또는 계정명}/{이미지 이름}
```

이 이름은 workflow 전체에서 사용할 환경 변수 `IMAGE_NAME`에 저장했다. 환경 변수로 분리한 이유는 같은 이미지 이름을 여러 곳에서 반복해서 작성하지 않기 위해서다. 이미지 태그를 붙일 때는 `${{ env.IMAGE_NAME }}`으로 재사용한다. 이렇게 하면 이미지 이름이 변경되더라도 `env` 부분만 수정하면 된다.

이미지에는 `latest`와 `github.sha` 두 개의 태그를 붙인다. 예를 들어 커밋 SHA가 `abc123`이라면 다음 두 이미지 태그가 생성된다.

```text
ghcr.io/solvesyncproject/solve_sync_spring_server:latest
ghcr.io/solvesyncproject/solve_sync_spring_server:abc123
```

두 태그는 같은 이미지를 가리키지만, 목적이 다르다.

`latest`는 최신 배포 이미지를 쉽게 가져오기 위해 사용한다. EC2의 `docker-compose.yml`에서 이미지를 `latest` 태그로 지정했으므로, EC2에서는 `docker compose pull app`으로 최신 애플리케이션 이미지를 가져올 수 있다.

`github.sha`는 현재 workflow를 실행한 커밋의 고유 해시값이다. 이 태그를 함께 남겨두면 특정 커밋과 Docker 이미지를 연결할 수 있다. 예를 들어 배포 후 문제가 발생했을 때 다음과 같은 추적이 가능하다.

- 현재 배포된 latest 이미지는 어떤 커밋에서 만들어졌는가?
- 문제가 생긴 버전의 커밋은 무엇인가?
- 이전 커밋 이미지로 롤백할 수 있는가?

따라서 `latest`는 운영 편의성을 위한 태그이고, `github.sha`는 추적성과 롤백 가능성을 높이기 위한 태그다. 이전 버전으로 되돌리려면 EC2의 `docker-compose.yml`에서 `latest`를 해당 커밋의 SHA로 바꾸고 `docker compose up -d`를 다시 실행한다.

## EC2에 배포하기

마지막 단계는 GitHub Actions가 EC2에 SSH로 접속해 실제 서버를 갱신하는 부분이다.

### SSH key 파일 생성

GitHub Actions Runner는 매번 새로 생성되는 임시 서버다. 따라서 EC2 접속용 SSH key 파일이 기본적으로 존재하지 않는다. 그래서 GitHub Secrets에 저장해둔 `EC2_SSH_KEY` 값을 꺼내서 `~/.ssh/ec2_key` 파일로 만든다.

이후 `chmod 600`으로 SSH key 권한을 제한한다. SSH private key는 권한이 너무 열려 있으면 SSH 클라이언트가 보안상 사용을 거부할 수 있다. `600`은 소유자만 읽고 쓸 수 있고 다른 사용자는 접근할 수 없는 권한이다.

### SSH 접속과 host key 확인

SSH key를 만든 뒤 GitHub Actions Runner에서 EC2로 SSH 접속을 수행한다. 예를 들어 `EC2_USER`가 `ubuntu`이고 `EC2_HOST`가 `<공인 IP>`라면 실제 명령은 다음과 비슷하게 동작한다.

```bash
ssh -i ~/.ssh/ec2_key ubuntu@<공인 IP>
```

`-i ~/.ssh/ec2_key`는 사용할 private key 파일을 지정하는 옵션이다.

`-o StrictHostKeyChecking=no`는 host key를 확인하는 방식을 정하는 옵션이다. `no`는 모르는 host key를 확인 없이 받아들이고, 전에 저장한 것과 달라진 host key에도 접속을 허용한다. 처음 보는 서버만 받아들이는 값은 `accept-new`다. Runner는 매번 새로 만들어져 EC2의 host key를 갖고 있지 않으므로, 이 설정에서는 배포할 때마다 서버가 맞는지 확인하지 않고 접속하는 셈이다.

초기 자동 배포 환경에서는 편리하지만, 보안적으로는 개선 여지가 있다. 실제 운영 환경에서는 미리 구한 EC2 host key를 GitHub Secrets에 등록하고, 접속하기 전에 Runner의 `known_hosts`에 써서 검증하는 방식이 더 안전하다.

### EC2에서 실행되는 명령어

SSH 접속 이후 아래 명령들이 EC2 내부에서 실행된다.

```bash
cd ~/solvesync &&
echo '$GHCR_PAT' | docker login ghcr.io -u '$GHCR_USERNAME' --password-stdin &&
docker compose pull app &&
docker compose up -d
```

중요한 점은 이 명령들이 GitHub Actions Runner가 아니라 EC2 서버 안에서 실행된다는 것이다. 다만 명령 전체가 `ssh`의 큰따옴표 안에 있어서, `$GHCR_PAT`과 `$GHCR_USERNAME`은 EC2로 전달되기 전에 Runner에서 실제 값으로 바뀐다.

`cd ~/solvesync`는 EC2 내부의 배포 디렉토리로 이동한다. 이 디렉토리에는 `docker-compose.yml`, `application.yml`, `.env` 파일이 있어야 한다.

### EC2의 GHCR 로그인

GHCR 이미지가 private이면 인증 없이 pull할 수 없다. 따라서 EC2가 이미지를 pull하기 전에 GHCR 로그인이 필요하다. `--password-stdin`을 사용한 이유는 토큰을 `docker login`의 인자로 넘기지 않기 위해서다.

다만 `$GHCR_PAT`은 앞에서 본 것처럼 실제 값으로 바뀐 뒤 `ssh`의 인자로 넘어간다. 그래서 명령이 실행되는 동안 Runner와 EC2의 프로세스 목록에 토큰이 보일 수 있다.

로그인한 뒤에도 토큰은 서버에 남는다. credential store를 따로 설정하지 않으면 `docker login`은 토큰을 EC2의 `~/.docker/config.json`에 base64로 저장한다. base64는 암호화가 아니므로 이 토큰에는 `read:packages` 권한만 주는 것이 안전하다.

토큰을 `ssh`의 인자로도 넘기지 않으려면 표준 입력으로 보낸다. 다음은 위 workflow에 적용한 설정이 아니라 대안이며, EC2의 host key를 `known_hosts`에 등록했다고 가정한다.

```bash
echo "$GHCR_PAT" | ssh -i ~/.ssh/ec2_key "$EC2_USER@$EC2_HOST" "docker login ghcr.io -u '$GHCR_USERNAME' --password-stdin"
```

### 이미지 pull과 컨테이너 교체

`docker compose pull app`은 `docker-compose.yml`에 정의된 `app` 서비스의 이미지를 최신 버전으로 pull한다. 여기서 `app`만 pull하기 때문에 MySQL, RabbitMQ, Dozzle 이미지를 매번 다시 가져오지는 않는다.

`docker compose up -d`는 Docker Compose에 정의된 서비스들을 백그라운드에서 실행한다. `-d` 옵션은 detached mode를 의미한다. 이미 컨테이너가 실행 중이고, `app` 이미지가 새로 pull되었다면 기존 app 컨테이너를 새 이미지 기준으로 교체한다. MySQL과 RabbitMQ는 volume을 유지한 상태로 계속 동작한다. 대략 다음과 같은 일이 일어난다.

```text
기존 solvesync-app 컨테이너 확인
  ↓
새로운 latest 이미지 존재 확인
  ↓
기존 app 컨테이너 중지
  ↓
새 이미지로 app 컨테이너 재생성
  ↓
MySQL, RabbitMQ 볼륨은 유지
  ↓
Spring Boot 애플리케이션 재시작
```

`docker compose up -d`가 기존 `app` 컨테이너를 중지한 뒤 새로 만들기 때문에, 그동안 애플리케이션이 멈춘다.

`up -d`는 컨테이너를 시작한 뒤 바로 끝난다. 그래서 Spring Boot가 시작하다가 종료되어도 workflow는 성공으로 표시된다. 이 workflow의 성공은 컨테이너를 시작했다는 뜻이지 애플리케이션이 정상이라는 뜻은 아니다. `app`에 healthcheck를 정의하고 `docker compose up -d --wait`를 사용하면 정상 상태가 될 때까지 기다리고, 정상이 되지 않으면 배포 단계도 실패로 끝난다.

## 정리

배포가 실패하면 멈춘 단계에 맞춰 확인한다. 이미지 push에서 멈추면 workflow의 `permissions`를, SSH 접속에서 멈추면 보안 그룹의 22번 포트와 `EC2_SSH_KEY`를, 이미지 pull에서 멈추면 `GHCR_PAT`의 권한을 본다.

자동 배포를 연결한 뒤에는 필요한 순서대로 다음을 갖춘다. 배포의 성공 여부를 알 수 있어야 나머지도 확인할 수 있으므로 healthcheck부터 넣는다.

| 필요한 때 | 이어서 갖출 것 |
|---|---|
| 배포가 성공으로 끝났는지 믿을 수 있어야 할 때 | `app`과 MySQL의 healthcheck, `docker compose up -d --wait` |
| 접속하는 서버가 맞는지 확인해야 할 때 | `StrictHostKeyChecking=no` 대신 `known_hosts`로 검증 |
| 지우면 안 되는 데이터가 쌓일 때 | JPA의 `ddl-auto: update` 대신 Flyway나 Liquibase로 스키마 변경을 파일로 관리 |
| 배포하는 동안에도 요청을 받아야 할 때 | 새 컨테이너가 준비된 뒤 기존 컨테이너를 멈추는 무중단 배포 |

마이그레이션을 배포 과정에 넣는 방법은 쿠버네티스 기준으로 [배포할 때 데이터베이스 마이그레이션 실행하기](/posts/eks-8-db-migration/)에서 다룬다.

다음 글 [EC2에 Swap 메모리 설정하기](/posts/cicd-8-swap-memory/)에서는 메모리가 작은 EC2에서 컨테이너가 강제로 종료되는 문제를 줄인다.
