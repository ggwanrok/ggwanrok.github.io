---
title: "GitHub Actions workflow 작성"
date: 2026-05-04T17:36:34.961+09:00
series: cicd
description: "테스트, 이미지 빌드, GHCR push, EC2 배포까지 이어지는 deploy.yml의 상세 흐름."
---

CI/CD의 핵심은 `.github/workflows/deploy.yml` 파일이다. 이 파일은 GitHub Actions가 어떤 조건에서 실행되고, 어떤 순서로 작업을 수행할지 정의한다.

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

## 상세 흐름설명

이제 각 부분을 하나씩 살펴보자.

---

### workflow 이름

```yaml
name: Deploy
```

GitHub Actions 화면에 표시될 workflow 이름이다. GitHub Repository의 `Actions` 탭에 들어가면 `Deploy`라는 이름으로 실행 기록을 확인할 수 있다.

---

### workflow 실행 조건

```yaml
on:
  push:
    branches:
      - dev
  workflow_dispatch:
```

이 부분은 workflow가 언제 실행될지 정의한다.

---

#### workflow 실행 조건-1. `dev` 브랜치 push 시 자동 실행

```yaml
push:
  branches:
    - dev
```

이 설정은 `dev` 브랜치에 push가 발생하면 workflow를 자동으로 실행한다는 의미다. 예를 들어 다음 명령을 실행하면

```bash
git push origin dev
```

GitHub는 `dev` 브랜치에 push 이벤트가 발생한 것을 감지하고, `Deploy` workflow를 실행한다. 즉, 현재 구조에서 `dev` 브랜치는 배포 기준 브랜치 역할을 한다.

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

---

#### workflow 실행 조건-2. 수동 실행 지원

```yaml
workflow_dispatch:
```

`workflow_dispatch`는 GitHub Actions 화면에서 수동으로 workflow를 실행할 수 있게 해준다. 즉, 이 workflow는 두 가지 방식으로 실행될 수 있다.

1. dev 브랜치에 push될 때 자동 실행
2. GitHub Actions 화면에서 Run workflow 버튼으로 수동 실행

수동 실행 기능을 넣어두면, 서버에서 문제가 발생해 `dev`의 최신 커밋을 다시 배포하고 싶을 때 유용하다. Run workflow는 고른 브랜치의 마지막 커밋을 실행하므로, 그 사이 `dev`가 바뀌었다면 이전에 배포한 커밋과 다르다. 같은 커밋을 다시 배포하려면 실행 기록에서 Re-run을 사용한다. Re-run은 처음 실행과 같은 커밋으로 동작하고, 처음 실행한 뒤 30일까지 할 수 있다.

수동 실행에서는 `dev`가 아닌 브랜치도 고를 수 있어, 그 브랜치의 이미지가 `latest`로 배포될 수 있다. 위 workflow에는 이를 막는 조건이 없다. 막으려면 job에 다음 조건을 넣는다.

```yaml
jobs:
  deploy:
    if: github.ref == 'refs/heads/dev'
```

---

### GitHub Actions 권한 설정

```yaml
permissions:
  contents: read
  packages: write
```

GitHub Actions에서 사용할 권한을 명시한 부분이다.

---

#### GitHub Actions 권한 설정-1. `contents: read`

```yaml
contents: read
```

Repository의 코드를 읽을 수 있는 권한이다. workflow의 첫 단계에서 사용하는 `actions/checkout`은 GitHub Repository의 코드를 Actions Runner로 가져온다. 따라서 Repository 내용을 읽을 수 있어야 한다.

---

#### GitHub Actions 권한 설정-2. `packages: write`

```yaml
packages: write
```

GitHub Packages, 즉 GHCR에 이미지를 업로드하기 위한 권한이다. GitHub Actions에서 Docker 이미지를 빌드한 뒤 GHCR에 push하려면 package write 권한이 필요하다. 이 권한 덕분에 다음 이미지 push가 가능해진다.

```text
ghcr.io/solvesyncproject/solve_sync_spring_server:latest
ghcr.io/solvesyncproject/solve_sync_spring_server:${{ github.sha }}
```

---

### workflow 전역 환경 변수

```yaml
env:
  IMAGE_NAME: ghcr.io/solvesyncproject/solve_sync_spring_server
```

workflow 전체에서 사용할 환경 변수를 정의한 부분이다. `IMAGE_NAME`에는 Docker 이미지 이름을 저장했다. 이미지 이름 구조는 다음과 같다.

```text
ghcr.io/{GitHub 조직 또는 계정명}/{이미지 이름}
```

이번 프로젝트에서는 다음 이름을 사용했다.

```text
ghcr.io/solvesyncproject/solve_sync_spring_server
```

환경 변수로 분리한 이유는 같은 이미지 이름을 여러 곳에서 반복해서 작성하지 않기 위해서다. 예를 들어 이미지 태그를 붙일 때 다음처럼 재사용할 수 있다.

```yaml
tags: |
  ${{ env.IMAGE_NAME }}:latest
  ${{ env.IMAGE_NAME }}:${{ github.sha }}
```

이렇게 하면 이미지 이름이 변경되더라도 `env` 부분만 수정하면 된다.

---

### Job 설정

```yaml
jobs:
  deploy:
    runs-on: ubuntu-latest
```

GitHub Actions에서 실제 작업 단위를 `job`이라고 한다. 여기서는 `deploy`라는 job 하나를 정의했다.

```yaml
runs-on: ubuntu-latest
```

이 설정은 GitHub가 제공하는 Ubuntu 기반 가상 머신에서 작업을 실행한다는 뜻이다. 즉, CI/CD 작업은 내 로컬 PC나 EC2에서 처음부터 실행되는 것이 아니라, GitHub Actions가 임시로 제공하는 서버에서 실행된다.

```text
GitHub Actions Runner
  ↓
ubuntu-latest 환경 생성
  ↓
checkout
  ↓
Java 설치
  ↓
Gradle build
  ↓
Docker image build
  ↓
GHCR push
  ↓
EC2 SSH 접속
```

---

### Step 1: Repository checkout

```yaml
- name: Checkout
  uses: actions/checkout@v5
```

이 단계는 GitHub Repository의 코드를 Actions Runner로 가져오는 역할을 한다. 쉽게 말해 Actions Runner에서 다음과 비슷한 작업을 수행하는 것이다.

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

---

### Step 2: Java 17 환경 설정

```yaml
- name: Set up Java
  uses: actions/setup-java@v5
  with:
    distribution: temurin
    java-version: '17'
```

이 단계는 Actions Runner에 Java 17 환경을 설정한다. Spring Boot 프로젝트가 Java 17 기반으로 작성되어 있기 때문에, 빌드를 수행하려면 Java 17이 필요하다. 여기서는 `temurin` 배포판을 사용했다.

앞서 Dockerfile에서는 `eclipse-temurin:17-jre`를 사용했는데, 둘의 역할은 다르다.

```text
GitHub Actions의 Java 17
→ 프로젝트를 컴파일하고 테스트하고 jar를 생성하기 위한 환경

Dockerfile의 Java 17 JRE
→ 생성된 jar를 컨테이너 안에서 실행하기 위한 환경
```

즉, GitHub Actions에서는 빌드가 필요하므로 JDK가 필요하고, Docker 컨테이너에서는 실행만 하면 되므로 JRE를 사용했다.

---

### Step 3: Gradle build

```yaml
- name: Build
  run: |
    chmod +x ./gradlew
    ./gradlew clean test bootJar
```

이 단계에서는 Spring Boot 프로젝트를 빌드한다.

---

#### Gradle build-1. `chmod +x ./gradlew`

```bash
chmod +x ./gradlew
```

Linux 환경에서 `gradlew` 파일을 실행할 수 있도록 실행 권한을 부여한다. 권한이 없으면 다음 명령을 실행할 수 없다.

```bash
./gradlew
```

GitHub Actions Runner는 Ubuntu 환경이므로, `gradlew` 실행 권한을 명시적으로 부여해주는 것이 안전하다.

---

#### Gradle build-2. `./gradlew clean test bootJar`

```bash
./gradlew clean test bootJar
```

이 명령은 세 가지 작업을 순서대로 수행한다.

```text
clean
→ 이전 빌드 결과물 삭제

test
→ 테스트 코드 실행

bootJar
→ 실행 가능한 Spring Boot jar 파일 생성
```

`clean`은 기존 `build` 디렉토리의 결과물을 정리한다. `test`는 테스트 코드를 실행한다. 테스트가 실패하면 이후 단계로 넘어가지 않는다. 즉, 테스트가 실패한 코드는 Docker 이미지로 만들어지지도 않고 EC2에 배포되지도 않는다. `bootJar`는 Spring Boot 실행 가능한 jar 파일을 생성한다. 실행 후에는 보통 다음 경로에 jar 파일이 생성된다.

```text
build/libs/*.jar
```

이 jar 파일은 이후 Dockerfile에서 사용된다.

```dockerfile
ARG JAR_FILE=build/libs/*.jar
COPY ${JAR_FILE} app.jar
```

따라서 이 단계는 CI/CD 전체 흐름에서 매우 중요하다.

```text
Gradle build 성공
  ↓
jar 파일 생성
  ↓
Docker 이미지 생성 가능

(or)

Gradle build 실패
  ↓
workflow 중단
  ↓
이미지 push 안 됨
  ↓
EC2 배포 안 됨
```

---

### Step 4: Docker Buildx 설정

```yaml
- name: Set up Docker Buildx
  uses: docker/setup-buildx-action@v3
```

Docker Buildx는 Docker 이미지를 빌드하기 위한 확장 빌드 도구다. 일반적인 `docker build`보다 더 다양한 기능을 제공한다. 예를 들면 다음과 같다.

- 멀티 플랫폼 이미지 빌드
- 빌드 캐시 활용
- 고급 빌드 옵션 지원
- GitHub Actions와의 자연스러운 통합

이번 프로젝트에서는 복잡한 멀티 플랫폼 빌드를 사용하지는 않았지만, `docker/build-push-action`을 사용하기 위한 표준적인 구성으로 Buildx를 설정했다.

---

### Step 5: GHCR 로그인

```yaml
- name: Login to GHCR
  uses: docker/login-action@v4
  with:
    registry: ghcr.io
    username: ${{ github.actor }}
    password: ${{ secrets.GITHUB_TOKEN }}
```

이 단계는 GitHub Actions Runner가 GHCR에 Docker 이미지를 push할 수 있도록 로그인하는 단계다.

---

#### GHCR 로그인-1. `registry: ghcr.io`

```yaml
registry: ghcr.io
```

로그인할 Docker Registry를 지정한다. 여기서는 GitHub Container Registry를 사용하므로 `ghcr.io`를 지정했다.

---

#### GHCR 로그인-2. `username: ${{ github.actor }}`

```yaml
username: ${{ github.actor }}
```

`github.actor`는 현재 workflow를 실행한 GitHub 사용자 또는 주체를 의미한다. 예를 들어 내가 `dev` 브랜치에 push해서 workflow가 실행되었다면, 내 GitHub 계정명이 들어간다.

---

#### GHCR 로그인-3. `password: ${{ secrets.GITHUB_TOKEN }}`

```yaml
password: ${{ secrets.GITHUB_TOKEN }}
```

`GITHUB_TOKEN`은 GitHub Actions가 자동으로 제공하는 토큰이다. 이 토큰은 별도로 GitHub Secrets에 등록하지 않아도 사용할 수 있다. 앞서 권한 설정에서 다음 권한을 부여했다.

```yaml
permissions:
  contents: read
  packages: write
```

따라서 이 `GITHUB_TOKEN`은 GHCR에 이미지를 push할 수 있는 권한을 갖는다.

여기서 중요한 점은 `GITHUB_TOKEN`과 `GHCR_PAT`의 역할이 다르다는 것이다.

```text
GITHUB_TOKEN
→ GitHub Actions 내부에서 GHCR에 이미지를 push할 때 사용

GHCR_PAT
→ EC2 서버가 GHCR에서 이미지를 pull할 때 사용
```

GitHub Actions 내부에서는 `GITHUB_TOKEN`을 사용할 수 있지만, EC2는 GitHub Actions 내부 환경이 아니므로 별도의 PAT가 필요하다.

---

### Step 6: Docker 이미지 build & push

```yaml
- name: Build and push image
  uses: docker/build-push-action@v7
  with:
    context: .
    push: true
    tags: |
      ${{ env.IMAGE_NAME }}:latest
      ${{ env.IMAGE_NAME }}:${{ github.sha }}
```

이 단계는 Dockerfile을 기반으로 Docker 이미지를 빌드하고, GHCR에 push하는 단계다.

---

#### Docker 이미지 build & push-1. `context: .`

```yaml
context: .
```

Docker 빌드 컨텍스트를 현재 프로젝트 루트로 지정한다. 즉, Docker는 현재 Repository 루트를 기준으로 Dockerfile과 필요한 파일을 찾는다. 현재 구조는 다음과 같다.

```text
프로젝트 루트
├── Dockerfile
├── build/libs/*.jar
├── src
├── build.gradle
└── .github/workflows/deploy.yml
```

Dockerfile은 프로젝트 루트에 있고, Gradle build 결과물인 jar 파일도 `build/libs` 아래에 존재한다. 따라서 `context: .`로 지정하면 Dockerfile의 다음 명령이 정상적으로 동작한다.

```dockerfile
ARG JAR_FILE=build/libs/*.jar
COPY ${JAR_FILE} app.jar
```

---

#### Docker 이미지 build & push-2. `push: true`

```yaml
push: true
```

이미지를 빌드한 뒤 Registry에 업로드하겠다는 의미다. 만약 `push: false`이고 `load`도 켜지 않으면, `setup-buildx-action`이 기본으로 만드는 `docker-container` 빌더에서는 결과가 빌드 캐시에만 남는다. GHCR에 올라가지 않는 것은 물론 Runner의 `docker images`에도 보이지 않는다. EC2는 GHCR에서 이미지를 pull 받아야 하므로 반드시 `push: true`가 필요하다.

---

#### Docker 이미지 build & push-3. 이미지 태그 설정

```yaml
tags: |
  ${{ env.IMAGE_NAME }}:latest
  ${{ env.IMAGE_NAME }}:${{ github.sha }}
```

이미지에 두 개의 태그를 붙인다. 예를 들어 커밋 SHA가 `abc123`이라면 다음 두 이미지 태그가 생성된다.

```text
ghcr.io/solvesyncproject/solve_sync_spring_server:latest
ghcr.io/solvesyncproject/solve_sync_spring_server:abc123
```

두 태그는 같은 이미지를 가리키지만, 목적이 다르다.

---

#### Docker 이미지 build & push-4. `latest` 태그

```text
ghcr.io/solvesyncproject/solve_sync_spring_server:latest
```

`latest`는 최신 배포 이미지를 쉽게 가져오기 위해 사용한다. EC2의 `docker-compose.yml`에서는 다음과 같이 이미지를 지정한다.

```yaml
image: ghcr.io/solvesyncproject/solve_sync_spring_server:latest
```

따라서 EC2에서는 다음 명령으로 최신 애플리케이션 이미지를 가져올 수 있다.

```bash
docker compose pull app
```

---

#### Docker 이미지 build & push-5. `${{ github.sha }}` 태그

```text
ghcr.io/solvesyncproject/solve_sync_spring_server:${{ github.sha }}
```

`github.sha`는 현재 workflow를 실행한 커밋의 고유 해시값이다. 이 태그를 함께 남겨두면 특정 커밋과 Docker 이미지를 연결할 수 있다. 예를 들어 배포 후 문제가 발생했을 때 다음과 같은 추적이 가능하다.

- 현재 배포된 latest 이미지는 어떤 커밋에서 만들어졌는가?
- 문제가 생긴 버전의 커밋은 무엇인가?
- 이전 커밋 이미지로 롤백할 수 있는가?

따라서 `latest`는 운영 편의성을 위한 태그이고, `github.sha`는 추적성과 롤백 가능성을 높이기 위한 태그라고 볼 수 있다.

---

### Step 7: EC2 배포

```yaml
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

이 단계는 GitHub Actions가 EC2에 SSH로 접속해 실제 서버를 갱신하는 부분이다.

---

#### EC2 배포-1. EC2 배포에 필요한 환경 변수

```yaml
env:
  EC2_HOST: ${{ secrets.EC2_HOST }}
  EC2_USER: ${{ secrets.EC2_USER }}
  EC2_SSH_KEY: ${{ secrets.EC2_SSH_KEY }}
  GHCR_USERNAME: ${{ secrets.GHCR_USERNAME }}
  GHCR_PAT: ${{ secrets.GHCR_PAT }}
```

이 값들은 GitHub Repository Secrets에 등록해둔 값이다. 각각의 의미는 다음과 같다.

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

민감한 값들은 코드에 직접 작성하지 않고 GitHub Secrets에 저장했다. 특히 다음 값들은 절대 Repository에 올리면 안 된다.

- EC2 private key
- GHCR PAT
- DB password
- JWT secret
- OAuth client secret
- OpenAI API key

---

#### EC2 배포-2. SSH key 파일 생성

```bash
mkdir -p ~/.ssh
echo "$EC2_SSH_KEY" > ~/.ssh/ec2_key
chmod 600 ~/.ssh/ec2_key
```

GitHub Actions Runner는 매번 새로 생성되는 임시 서버다. 따라서 EC2 접속용 SSH key 파일이 기본적으로 존재하지 않는다. 그래서 GitHub Secrets에 저장해둔 `EC2_SSH_KEY` 값을 꺼내서 파일로 만든다.

```bash
echo "$EC2_SSH_KEY" > ~/.ssh/ec2_key
```

이후 SSH key 권한을 제한한다.

```bash
chmod 600 ~/.ssh/ec2_key
```

SSH private key는 권한이 너무 열려 있으면 SSH 클라이언트가 보안상 사용을 거부할 수 있다. `600` 권한은 다음 의미다.

- 소유자만 읽기/쓰기 가능
- 다른 사용자 접근 불가

---

#### EC2 배포-3. EC2 SSH 접속

```bash
ssh -i ~/.ssh/ec2_key -o StrictHostKeyChecking=no "$EC2_USER@$EC2_HOST" "
  ...
"
```

이 명령은 GitHub Actions Runner에서 EC2로 SSH 접속을 수행한다. 예를 들어 Secrets 값이 다음과 같다면

```text
EC2_USER=ubuntu
EC2_HOST=<공인 IP>
```

실제 명령은 다음과 비슷하게 동작한다.

```bash
ssh -i ~/.ssh/ec2_key ubuntu@<공인 IP>
```

`-i ~/.ssh/ec2_key`는 사용할 private key 파일을 지정하는 옵션이다.

```bash
-o StrictHostKeyChecking=no
```

`no`는 모르는 host key를 확인 없이 받아들이고, 전에 저장한 것과 달라진 host key에도 접속을 허용한다. 처음 보는 서버만 받아들이는 값은 `accept-new`다. Runner는 매번 새로 만들어져 EC2의 host key를 갖고 있지 않으므로, 이 설정에서는 배포할 때마다 서버가 맞는지 확인하지 않고 접속하는 셈이다.

초기 자동 배포 환경에서는 편리하지만, 보안적으로는 개선 여지가 있다. 실제 운영 환경에서는 미리 구한 EC2 host key를 GitHub Secrets에 등록하고, 접속하기 전에 Runner의 `known_hosts`에 써서 검증하는 방식이 더 안전하다.

---

#### EC2 배포-4. EC2 내부에서 실행되는 명령어

SSH 접속 이후 아래 명령들이 EC2 내부에서 실행된다.

```bash
cd ~/solvesync &&
echo '$GHCR_PAT' | docker login ghcr.io -u '$GHCR_USERNAME' --password-stdin &&
docker compose pull app &&
docker compose up -d
```

중요한 점은 이 명령들이 GitHub Actions Runner가 아니라 EC2 서버 안에서 실행된다는 것이다. 다만 `$GHCR_PAT`과 `$GHCR_USERNAME`은 EC2로 전달되기 전에 Runner에서 실제 값으로 바뀐다.

```text
GitHub Actions Runner
→ SSH 접속 명령 실행

EC2
→ cd ~/solvesync
→ docker login ghcr.io
→ docker compose pull app
→ docker compose up -d
```

---

#### EC2 배포-5. `cd ~/solvesync`

```bash
cd ~/solvesync
```

EC2 내부의 배포 디렉토리로 이동한다. 이 디렉토리에는 `docker-compose.yml`, `application.yml`, `.env` 등의 파일이 있어야 한다.

```text
~/solvesync
├── docker-compose.yml
├── application.yml
└── .env
```

GitHub Actions는 이 디렉토리에서 Docker Compose 명령을 실행한다.

---

#### EC2 배포-6. GHCR 로그인

```bash
echo '$GHCR_PAT' | docker login ghcr.io -u '$GHCR_USERNAME' --password-stdin
```

EC2에서 GHCR에 로그인하는 명령어다. GHCR 이미지가 private이면 인증 없이 pull할 수 없다. 따라서 EC2가 이미지를 pull하기 전에 GHCR 로그인이 필요하다. `--password-stdin`을 사용한 이유는 토큰을 `docker login`의 인자로 넘기지 않기 위해서다.

다만 이 명령은 `ssh`의 큰따옴표 안에 있어서, `$GHCR_PAT`은 Runner에서 실제 값으로 바뀐 뒤 `ssh`의 인자로 넘어간다. 그래서 명령이 실행되는 동안 Runner와 EC2의 프로세스 목록에 토큰이 보일 수 있다.

로그인한 뒤에도 토큰은 서버에 남는다. credential store를 따로 설정하지 않으면 `docker login`은 토큰을 EC2의 `~/.docker/config.json`에 base64로 저장한다. base64는 암호화가 아니므로 이 토큰에는 `read:packages` 권한만 주는 것이 안전하다.

토큰을 `ssh`의 인자로도 넘기지 않으려면 표준 입력으로 보낸다. 다음은 위 workflow에 적용한 설정이 아니라 대안이며, EC2의 host key를 `known_hosts`에 등록했다고 가정한다.

```bash
echo "$GHCR_PAT" | ssh -i ~/.ssh/ec2_key "$EC2_USER@$EC2_HOST" "docker login ghcr.io -u '$GHCR_USERNAME' --password-stdin"
```

---

#### EC2 배포-7. 최신 app 이미지 pull

```bash
docker compose pull app
```

`docker-compose.yml`에 정의된 `app` 서비스의 이미지를 최신 버전으로 pull한다. 예를 들어 Compose 파일에 다음 설정이 있다면

```yaml
services:
  app:
    image: ghcr.io/solvesyncproject/solve_sync_spring_server:latest
```

이 명령은 GHCR에서 다음 이미지를 가져온다.

```text
ghcr.io/solvesyncproject/solve_sync_spring_server:latest
```

여기서 `app`만 pull하기 때문에 MySQL, RabbitMQ, Dozzle 이미지를 매번 다시 가져오지는 않는다.

---

#### EC2 배포-8. Docker Compose 재실행

```bash
docker compose up -d
```

Docker Compose에 정의된 서비스들을 백그라운드에서 실행한다. 이미 컨테이너가 실행 중이고, `app` 이미지가 새로 pull되었다면 기존 app 컨테이너를 새 이미지 기준으로 교체한다. 대략 다음과 같은 일이 일어난다.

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

`-d` 옵션은 detached mode를 의미한다. 즉, 컨테이너를 백그라운드에서 실행한다.

`up -d`는 컨테이너를 시작한 뒤 바로 끝난다. 그래서 Spring Boot가 시작하다가 종료되어도 workflow는 성공으로 표시된다. 이 workflow의 성공은 컨테이너를 시작했다는 뜻이지 애플리케이션이 정상이라는 뜻은 아니다. `app`에 healthcheck를 정의하고 `docker compose up -d --wait`를 사용하면 정상 상태가 될 때까지 기다리고, 정상이 되지 않으면 배포 단계도 실패로 끝난다.

---
