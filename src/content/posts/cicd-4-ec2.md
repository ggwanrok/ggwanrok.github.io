---
title: "EC2와 Docker Compose 배포 환경 구성"
date: 2026-05-04T18:33:08.931+09:00
series: cicd
description: "EC2 한 대에 Docker Compose로 Spring Boot, MySQL, RabbitMQ, Dozzle을 띄우는 배포 환경의 전체 구조와 Dockerfile, 서버 준비, 설정 파일."
---

로컬에서 실행하던 Spring Boot 애플리케이션을 그대로 EC2의 컨테이너로 옮기면 데이터베이스에 연결하지 못한다. 컨테이너 안의 `localhost`는 MySQL이 아니라 애플리케이션 컨테이너 자신을 가리키기 때문이다. 데이터를 컨테이너 안에만 저장하면 컨테이너를 교체할 때 데이터도 함께 사라질 수 있다.

EC2 한 대에 Docker Compose로 애플리케이션과 의존 서비스를 함께 실행하는 배포 환경을 구성했다. 이 글에서는 전체 구조를 먼저 보고, Dockerfile, EC2 서버 준비, `docker-compose.yml`과 `application.yml` 구성을 순서대로 다룬다. 이미지에 넣을 것과 서버에 둘 것을 나누고, 외부에 열 포트를 정하는 기준도 함께 본다.

## 전체 구조

프로젝트는 GitHub Repository에서 관리하고 있으며, `dev` 브랜치에 코드가 push되면 GitHub Actions가 자동으로 실행된다. GitHub Actions는 프로젝트를 빌드하고 테스트한 뒤 Docker 이미지를 생성하고, 이를 GHCR, 즉 GitHub Container Registry에 업로드한다. 이후 EC2 서버에 SSH로 접속하여 최신 이미지를 pull 받고 Docker Compose를 통해 애플리케이션을 재실행한다.

```text
개발자 로컬 환경
  │
  │ git push origin dev
  ▼
GitHub Repository
  │
  │ push event 감지
  ▼
GitHub Actions Runner
  ├─ 1. 코드 checkout
  ├─ 2. Java 17 설정
  ├─ 3. Gradle test / bootJar
  ├─ 4. Docker image build
  ├─ 5. GHCR push
  │   └─ ghcr.io/solvesyncproject/solve_sync_spring_server:latest
  └─ 6. EC2에 SSH 접속
  │
  │ SSH로 배포 명령 실행
  ▼
EC2
  ├─ 1. docker compose pull app
  │   └─ GHCR에서 이미지를 내려받음
  └─ 2. docker compose up -d
  │
  ▼
Docker Containers
  ├─ solvesync-app
  ├─ solvesync-mysql
  ├─ solvesync-rabbitmq
  └─ solvesync-dozzle
```

배포 서버는 EC2 한 대를 기준으로 구성했고, Docker Compose를 사용해 Spring Boot 애플리케이션, MySQL 8.0, RabbitMQ와 컨테이너 로그 모니터링 도구인 Dozzle을 함께 실행하도록 했다.

이 구조에 필요한 파일은 다음과 같다.

| 위치 | 파일 | 역할 |
|---|---|---|
| 프로젝트 | `Dockerfile` | Spring Boot 애플리케이션을 Docker 이미지로 만드는 설계도 |
| 프로젝트 | `.github/workflows/deploy.yml` | GitHub Actions에서 빌드, 테스트, 이미지 push, EC2 배포를 자동화하는 파일 |
| EC2 `~/solvesync` | `docker-compose.yml` | app, mysql, rabbitmq, dozzle 컨테이너 실행 정의 |
| EC2 `~/solvesync` | `application.yml` | 운영 환경 설정 파일 |
| EC2 `~/solvesync` | `.env` | `docker-compose.yml`에서 쓰는 MySQL 비밀번호 |

## Dockerfile로 이미지 만들기

Spring Boot 애플리케이션을 Docker 이미지로 만들기 위해 프로젝트 루트에 `Dockerfile`을 작성했다.

```dockerfile
FROM eclipse-temurin:17-jre

WORKDIR /app

ARG JAR_FILE=build/libs/*.jar
COPY ${JAR_FILE} app.jar

EXPOSE 8080

ENTRYPOINT ["java", "-jar", "app.jar"]
```

이 Dockerfile은 GitHub Actions에서 빌드된 jar 파일을 컨테이너 내부로 복사하고, 컨테이너 실행 시 `java -jar app.jar` 명령으로 Spring Boot 애플리케이션을 실행하는 역할을 한다. 이렇게 만든 이미지를 GHCR에 올린다.

### JRE 이미지를 쓴 이유

`FROM`은 Docker 이미지의 기반 이미지를 지정한다. `eclipse-temurin:17-jre`는 Java 17 실행 환경을 포함한 이미지다. 여기서 중요한 점은 `jre`를 사용했다는 것이다.

Java 애플리케이션을 빌드하려면 JDK가 필요하지만, 이미 GitHub Actions에서 `bootJar`를 통해 jar 파일을 생성한다. 따라서 Docker 이미지 안에서는 Java 코드를 컴파일할 필요가 없다. 이미 만들어진 jar 파일을 실행하기만 하면 된다. 그래서 역할이 다음처럼 나뉜다.

```text
GitHub Actions
→ Java 코드를 컴파일하고 테스트하고 jar를 생성해야 함
→ JDK 필요

Docker Container
→ 이미 만들어진 jar 파일을 실행만 하면 됨
→ JRE면 충분
```

### 작업 디렉토리와 jar 파일 복사

`WORKDIR /app`은 컨테이너 내부의 작업 디렉토리를 `/app`으로 지정한다. 이후 실행되는 명령어들은 기본적으로 `/app` 디렉토리를 기준으로 동작한다. 그래서 `COPY ${JAR_FILE} app.jar`는 GitHub Actions에서 생성된 jar 파일을 컨테이너 내부의 `/app/app.jar`로 복사한다. 원래 jar 파일 이름이 길더라도 컨테이너 내부에서는 항상 `app.jar`라는 이름으로 실행할 수 있게 된다.

```text
/app
 └── app.jar
```

`ARG`는 Docker 이미지를 빌드할 때 사용하는 빌드 시점 변수다. Spring Boot 프로젝트에서 `./gradlew bootJar`를 실행하면 보통 아래와 같은 jar 파일이 생성된다.

```text
build/libs/solve-sync-spring-server-0.0.1-SNAPSHOT.jar
```

하지만 jar 파일 이름은 프로젝트명, 버전, Gradle 설정에 따라 달라질 수 있다. 그래서 정확한 파일명을 고정하지 않고 `build/libs/*.jar`로 지정했다.

이 방식은 `build/libs`에 jar가 하나일 때만 동작한다. 이 프로젝트의 workflow는 `bootJar`만 실행하므로 jar가 하나만 생긴다. `./gradlew build`로 바꾸면 기본 설정에서는 `-plain.jar`도 함께 만들어져 와일드카드에 파일이 둘 걸린다. 파일이 여러 개일 때 `COPY`의 대상은 `/`로 끝나는 디렉토리여야 하므로, `app.jar`로 복사하는 이 줄은 실패한다.

### EXPOSE와 실제 포트 연결

`EXPOSE 8080`은 컨테이너가 8080 포트를 사용한다는 것을 명시한다. Spring Boot의 기본 포트가 보통 8080이므로, 컨테이너 내부에서 애플리케이션이 8080 포트로 실행된다는 의미를 나타낸다.

다만 `EXPOSE 8080`만으로 외부 접속이 가능해지는 것은 아니다. 실제로 EC2의 포트와 컨테이너 내부 포트를 연결하는 것은 `docker-compose.yml`의 `ports` 설정이다. 외부 공개 여부는 Compose 또는 Nginx 설정에 의해 결정된다.

### 실행 명령

`ENTRYPOINT`는 컨테이너가 실행될 때 수행할 기본 명령어를 지정한다. 이 Docker 이미지로 컨테이너가 실행되면 내부적으로 `java -jar app.jar`가 실행되어 Spring Boot 애플리케이션이 시작된다.

## EC2 서버 준비하기

GitHub Actions 파일만 작성한다고 자동 배포가 되는 것은 아니다. EC2에도 Docker 기반 배포를 위한 준비가 필요하다. EC2에서 수행한 작업은 크게 다음과 같다.

1. 보안 그룹 설정
2. Docker 설치
3. Docker Compose 사용 가능 여부 확인
4. ubuntu 사용자를 docker 그룹에 추가
5. 배포 디렉토리 생성
6. `docker-compose.yml` 작성
7. `application.yml` 작성
8. 필요한 환경 변수 또는 .env 파일 구성
9. GHCR 이미지 pull 가능 여부 확인

이 절에서는 배포 디렉토리를 만드는 데까지 다루고, 그 안에 둘 파일과 이미지 pull은 다음 절부터 다룬다.

### 보안 그룹 설정

보안 그룹에서는 필요한 포트만 열어야 한다. 기본적으로 필요한 포트는 다음과 같다.

```text
22
→ SSH 접속용
→ GitHub Actions Runner도 이 포트로 접속하므로 내 IP로만 제한하면 배포가 멈춘다.

80
→ HTTP 서비스 제공 시 사용

443
→ HTTPS 서비스 제공 시 사용
```

GitHub이 제공하는 기본 Runner는 고정 IP가 없다. GitHub은 Runner의 IP 범위를 공개하지만, 다른 서비스와 함께 쓰는 넓은 범위라서 허용 목록에 넣는 것을 권하지 않는다. 22번 포트의 출발지를 제한하려면 고정 IP를 쓸 수 있는 larger runner나 self-hosted runner가 필요하다.

Spring Boot의 8080과 Dozzle의 9999는 보안 그룹에서 열지 않는다. 이번 Compose 설정에서는 두 포트를 모두 `127.0.0.1`에만 바인딩했다. Spring Boot 애플리케이션의 설정은 다음과 같다.

```yaml
ports:
  - "127.0.0.1:8080:8080"
```

이 설정은 EC2 내부의 `127.0.0.1:8080`을 컨테이너 내부의 `8080` 포트와 연결한다. EC2 외부에서 직접 `8080` 포트로 접근하지 못하게 하고, EC2 내부에서만 접근 가능하게 만든다. 이 구조는 보통 Nginx를 앞단에 둘 때 사용한다.

```text
외부 사용자
  ↓
80 / 443
  ↓
Nginx
  ↓
127.0.0.1:8080
  ↓
Spring Boot app
```

따라서 8080 포트는 외부에 열 필요가 없다. 이 글의 구성에는 Nginx가 들어 있지 않으므로, 외부에서 접속하려면 EC2에 Nginx를 따로 설치하고 80과 443으로 들어온 요청을 `127.0.0.1:8080`으로 넘기도록 설정해야 한다.

### Docker 설치

EC2에서 Docker를 설치했다. Ubuntu에서는 [Docker 공식 문서](https://docs.docker.com/engine/install/ubuntu/)의 방법으로 설치하면 Docker Compose도 함께 설치된다. 설치 후 다음 명령으로 정상 설치 여부를 확인할 수 있다.

```bash
docker --version
docker compose version
```

GitHub Actions가 EC2 내부에서 `docker login`, `docker compose pull`, `docker compose up`을 실행하므로 Docker와 Docker Compose가 반드시 설치되어 있어야 한다.

### Docker 권한 설정

Ubuntu에서 Docker를 설치하면 기본적으로 Docker 명령 실행에 root 권한이 필요할 수 있다. GitHub Actions는 EC2에 `ubuntu` 사용자로 접속하기 때문에, `ubuntu` 사용자가 Docker 명령을 실행할 수 있어야 한다. 이를 위해 다음 명령을 실행했다.

```bash
sudo usermod -aG docker ubuntu
```

이후 SSH 재접속을 해야 그룹 권한이 반영된다. `docker` 그룹은 root 수준의 권한을 준다. 따라서 GitHub Actions가 접속할 때 쓰는 SSH key가 유출되면 서버 전체의 권한을 내주는 것과 같다.

권한 설정이 되어 있지 않으면 다음과 같은 에러가 발생할 수 있다.

> permission denied while trying to connect to the Docker daemon socket

### 배포 디렉토리 생성

GitHub Actions의 배포 단계는 `~/solvesync`로 이동해 명령을 실행한다. 따라서 EC2에 미리 `~/solvesync` 디렉토리를 생성해두어야 한다.

```bash
mkdir -p ~/solvesync
cd ~/solvesync
```

이 디렉토리는 운영 관련 파일들을 모아두는 위치다.

```text
~/solvesync
├── docker-compose.yml
├── application.yml
└── .env
```

## docker-compose.yml로 컨테이너 구성하기

EC2에는 `~/solvesync/docker-compose.yml` 파일을 작성했다. 예시는 다음과 같다.

```yaml
services:
  app:
    image: ghcr.io/solvesyncproject/solve_sync_spring_server:latest
    container_name: solvesync-app
    volumes:
      - ./application.yml:/app/config/application.yml:ro
    ports:
      - "127.0.0.1:8080:8080"
    depends_on:
      - mysql
      - rabbitmq
    restart: always

  mysql:
    image: mysql:8.0
    container_name: solvesync-mysql
    environment:
      MYSQL_ROOT_PASSWORD: ${MYSQL_ROOT_PASSWORD}
      MYSQL_DATABASE: solvesync
      TZ: Asia/Seoul
    volumes:
      - solvesync_mysql:/var/lib/mysql
    command: >
      --character-set-server=utf8mb4
      --collation-server=utf8mb4_0900_ai_ci
    restart: always

  rabbitmq:
    image: rabbitmq:3.13-management
    container_name: solvesync-rabbitmq
    hostname: solvesync-rabbitmq
    environment:
      TZ: Asia/Seoul
    volumes:
      - solvesync_rabbitmq:/var/lib/rabbitmq
    restart: always

  dozzle:
    image: amir20/dozzle:latest
    container_name: solvesync-dozzle
    volumes:
      - /var/run/docker.sock:/var/run/docker.sock:ro
    ports:
      - "127.0.0.1:9999:8080"
    restart: always

volumes:
  solvesync_mysql:
  solvesync_rabbitmq:
```

`mysql:8.0`은 2026년 4월 30일에 지원이 끝났고, `rabbitmq:3.13`은 2024년 9월 30일에 커뮤니티 지원이 끝났다. 새로 만든다면 `mysql:8.4`와 지원 중인 RabbitMQ 4.x(2026년 12월 기준 4.3 이상)를 사용한다. 이미 데이터가 있는 volume을 쓴다면 태그를 바꾸기 전에 업그레이드 절차를 확인해야 한다.

### app 서비스

`app` 서비스는 Spring Boot 애플리케이션 컨테이너다. 이미지는 GHCR에 업로드된 `ghcr.io/solvesyncproject/solve_sync_spring_server:latest`를 사용한다. GitHub Actions에서 이미지를 새로 push하면, EC2에서는 다음 명령으로 최신 이미지를 가져온다.

```bash
docker compose pull app
```

서버를 준비할 때도 이 명령으로 pull이 되는지 확인할 수 있다. 이미지가 private이면 먼저 `docker login ghcr.io`로 로그인해야 하며, 로그인에 쓰는 토큰은 [GitHub Actions와 GHCR 자동 배포](/posts/cicd-3-github-actions/)에서 다룬다.

### application.yml 마운트

EC2에 있는 `application.yml`을 컨테이너 내부 `/app/config/application.yml`로 마운트한다.

```yaml
volumes:
  - ./application.yml:/app/config/application.yml:ro
```

두 파일은 다음과 같이 이어진다.

```text
EC2
~/solvesync/application.yml
  ▼
컨테이너 내부
/app/config/application.yml
```

Spring Boot는 실행한 디렉토리 아래 `config/`에 있는 설정 파일을 읽고, 이 값은 jar 안에 있는 설정보다 우선한다. 실행 디렉토리는 Dockerfile의 `WORKDIR /app`이므로, `/app/config/application.yml`에 두면 따로 옵션을 주지 않아도 적용된다.

`ro`는 read-only를 의미한다. 즉, 컨테이너 내부에서 이 파일을 수정할 수 없도록 읽기 전용으로 마운트한다. 이렇게 구성한 이유는 애플리케이션 이미지와 운영 설정을 분리하기 위해서다. Docker 이미지에는 jar 파일만 포함하고, DB 주소, RabbitMQ 주소, OAuth Secret, JWT Secret 같은 운영 설정은 EC2의 설정 파일에서 관리한다.

### depends_on

`app` 컨테이너가 `mysql`, `rabbitmq` 컨테이너보다 뒤에 실행되도록 설정한다.

```yaml
depends_on:
  - mysql
  - rabbitmq
```

다만 주의할 점이 있다. `depends_on`은 컨테이너의 시작 순서를 보장하지만, MySQL이나 RabbitMQ가 완전히 준비된 상태인지까지 보장하지는 않는다. 즉, 다음 차이를 이해해야 한다.

```text
depends_on이 보장하는 것
→ mysql 컨테이너를 먼저 시작한다.

depends_on이 보장하지 않는 것
→ MySQL이 실제로 연결 가능한 상태가 될 때까지 기다린다.
```

MySQL이 준비될 때까지 기다리게 하려면 MySQL에 healthcheck를 넣고, `depends_on`도 `service_healthy` 조건으로 바꿔야 한다. healthcheck만 넣고 위의 짧은 `depends_on`을 그대로 두면 기다리지 않는다.

```yaml
depends_on:
  mysql:
    condition: service_healthy
  rabbitmq:
    condition: service_started
```

더 안정적인 운영을 위해서는 Spring Boot의 DB 연결 재시도 설정도 함께 고려할 수 있다.

### MySQL 서비스

`MYSQL_ROOT_PASSWORD`는 직접 작성하지 않고 `.env` 파일에서 가져오도록 했다.

```env
MYSQL_ROOT_PASSWORD=실제비밀번호
```

DB 데이터는 컨테이너 내부에만 저장하면 안 된다. 컨테이너가 삭제되면 데이터도 함께 사라질 수 있기 때문이다. 그래서 Docker volume `solvesync_mysql`을 `/var/lib/mysql`에 연결했다. 이렇게 하면 컨테이너를 재시작하거나 교체해도 MySQL 데이터는 volume에 유지된다.

### RabbitMQ 서비스

`rabbitmq:3.13-management` 이미지를 사용하면 RabbitMQ 관리 UI도 함께 제공된다. RabbitMQ도 내부 상태를 유지해야 할 수 있으므로 volume `solvesync_rabbitmq`를 `/var/lib/rabbitmq`에 연결했다.

volume만으로는 부족하고 `hostname`도 고정해야 한다. RabbitMQ는 node 이름별로 데이터를 저장하고, node 이름은 기본으로 호스트 이름을 따른다. `hostname`을 정하지 않으면 컨테이너를 새로 만들 때마다 호스트 이름이 바뀌어, volume이 남아 있어도 이전 큐와 메시지를 읽지 못한다. `container_name`은 호스트 이름을 정하지 않는다.

`hostname` 없이 쓰던 volume이 있다면, `hostname`을 넣을 때도 node 이름이 바뀌어 이전 데이터가 이어지지 않는다.

### Dozzle 서비스

Dozzle은 Docker 컨테이너 로그를 웹에서 확인할 수 있게 해주는 도구다. 다만 Dozzle은 컨테이너 로그를 볼 수 있기 때문에 외부에 직접 공개하면 위험할 수 있다. 로그에는 DB 연결 정보, 에러 메시지, 토큰 관련 정보 등이 포함될 수 있기 때문이다. 따라서 `127.0.0.1:9999:8080`으로 로컬 바인딩해 EC2 내부에서만 접근할 수 있게 제한했다.

외부에서 접근하려면 Nginx에 인증을 붙이거나 SSH 터널링을 사용하는 방식이 더 안전하다.

`docker.sock`을 연결하는 것 자체도 위험하다. `:ro`로 연결해도 Docker API 호출은 막히지 않으므로, Dozzle 컨테이너가 뚫리면 서버의 root 권한을 내주는 것과 같다. 로그가 보이는 것보다 큰 위험이므로 외부에 공개하지 않는 것이 더 중요하다.

## application.yml로 운영 설정하기

### DB와 RabbitMQ 주소

로컬 환경과 Docker Compose 배포 환경은 DB와 RabbitMQ 주소가 다르다. 로컬에서 Spring Boot를 직접 실행하는 경우에는 보통 다음처럼 접근한다.

```yaml
spring:
  datasource:
    url: jdbc:mysql://localhost:3307/solvesync

  rabbitmq:
    host: localhost
```

하지만 EC2 배포 환경에서는 Spring Boot 애플리케이션도 컨테이너 안에서 실행된다. 컨테이너 안에서 `localhost`는 EC2 서버 자체가 아니라 해당 컨테이너 자신을 의미한다. 즉, app 컨테이너 내부에서 `localhost:3306`으로 접근하면 MySQL 컨테이너가 아니라 app 컨테이너 자기 자신을 바라보게 된다. 따라서 Docker Compose 환경에서는 서비스 이름으로 접근해야 한다.

```yaml
spring:
  datasource:
    url: jdbc:mysql://mysql:3306/solvesync

  rabbitmq:
    host: rabbitmq
```

Docker Compose는 같은 Compose 네트워크 안에서 서비스 이름을 DNS처럼 사용할 수 있게 해준다.

```text
solvesync-app
  → mysql:3306
  → solvesync-mysql

solvesync-app
  → rabbitmq:5672
  → solvesync-rabbitmq
```

### JPA ddl-auto 설정

개발 환경에서는 편의를 위해 다음 설정을 사용할 수 있다.

```yaml
spring:
  jpa:
    hibernate:
      ddl-auto: create
```

하지만 `create`는 애플리케이션이 시작할 때마다 테이블을 지우고 다시 생성하므로, 운영 환경에서 사용하면 재시작할 때 데이터가 삭제된다. 따라서 배포 환경에서는 최소한 다음처럼 설정했다.

```yaml
spring:
  jpa:
    hibernate:
      ddl-auto: update
```

`update`는 엔티티 변경사항을 기반으로 스키마를 일부 갱신하므로 초기 운영이나 개발 서버에서는 편리하다. 다만 예측하기 어려운 변경이 생길 수 있어 완전한 운영용 스키마 관리 방식은 아니다. 실제 운영 단계에서는 스키마 변경을 migration 파일로 명시하는 Flyway나 Liquibase 같은 DB 마이그레이션 도구를 사용하는 것이 더 안전하다.

## 정리

- 값을 이미지에 넣을지 서버에 둘지는 환경이 바뀔 때 함께 바뀌는지로 정한다. 바뀌는 값과 비밀번호는 서버의 `application.yml`과 `.env`에 둔다.
- 컨테이너를 추가할 때는 누가 접속하는지부터 본다. 서버 안에서만 접속하면 `127.0.0.1`에 연결하고, 다른 컨테이너만 접속하면 `ports`를 넣지 않는다.
- 데이터를 저장하는 컨테이너는 지웠다가 다시 만들어도 데이터가 남는지 확인한다. RabbitMQ처럼 volume 말고 `hostname`까지 고정해야 하는 것도 있다.
- 애플리케이션이 데이터베이스에 연결하지 못하면 접속 주소가 `localhost`로 되어 있는지 먼저 보고, 다음으로 MySQL이 준비되기 전에 시작했는지 확인한다.

다음 글 [GitHub Actions와 GHCR 자동 배포](/posts/cicd-3-github-actions/)에서는 이 서버에 자동으로 배포하는 workflow를 다룬다.
