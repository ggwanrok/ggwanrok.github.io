---
title: "Dockerfile 작성법"
date: 2026-05-04T17:36:04.051+09:00
series: cicd
description: "Spring Boot 애플리케이션을 이미지로 만드는 Dockerfile과 줄별 설명."
---

Spring Boot 애플리케이션을 Docker 이미지로 만들기 위해 프로젝트 루트에 `Dockerfile`을 작성했다.

```dockerfile
FROM eclipse-temurin:17-jre

WORKDIR /app

ARG JAR_FILE=build/libs/*.jar
COPY ${JAR_FILE} app.jar

EXPOSE 8080

ENTRYPOINT ["java", "-jar", "app.jar"]
```

이 Dockerfile은 GitHub Actions에서 빌드된 jar 파일을 컨테이너 내부로 복사하고, 컨테이너 실행 시 `java -jar app.jar` 명령으로 Spring Boot 애플리케이션을 실행하는 역할을 한다.

* GHCR에 push할 이미지를 구성할 때 사용됨.

---

## 라인별 설명

### Dockerfile 작성법-1

```dockerfile
FROM eclipse-temurin:17-jre
```

이 줄은 Docker 이미지의 기반 이미지를 지정한다. `eclipse-temurin:17-jre`는 Java 17 실행 환경을 포함한 이미지다. 여기서 중요한 점은 `jre`를 사용했다는 것이다.

Java 애플리케이션을 빌드하려면 JDK가 필요하지만, 이미 GitHub Actions에서 `bootJar`를 통해 jar 파일을 생성한다. 따라서 Docker 이미지 안에서는 Java 코드를 컴파일할 필요가 없다. 이미 만들어진 jar 파일을 실행하기만 하면 된다. 그래서 역할이 다음처럼 나뉜다.

```text
GitHub Actions
→ Java 코드를 컴파일하고 테스트하고 jar를 생성해야 함
→ JDK 필요

Docker Container
→ 이미 만들어진 jar 파일을 실행만 하면 됨
→ JRE면 충분
```

따라서 Docker 이미지에는 JDK가 아닌 JRE 기반 이미지를 사용했다.

---

### Dockerfile 작성법-2

```dockerfile
WORKDIR /app
```

컨테이너 내부의 작업 디렉토리를 `/app`으로 지정한다. 이후 실행되는 명령어들은 기본적으로 `/app` 디렉토리를 기준으로 동작한다. 즉, 아래 명령어는

```dockerfile
COPY ${JAR_FILE} app.jar
```

실제로는 다음과 같은 의미가 된다.

> GitHub Actions에서 생성된 jar 파일을
> 컨테이너 내부 /app/app.jar 위치에 복사한다.

컨테이너 내부 구조는 대략 다음과 같다.

```text
/app
 └── app.jar
```

---

### Dockerfile 작성법-3

```dockerfile
ARG JAR_FILE=build/libs/*.jar
```

`ARG`는 Docker 이미지를 빌드할 때 사용하는 빌드 시점 변수다. Spring Boot 프로젝트에서 다음 명령을 실행하면

```bash
./gradlew bootJar
```

보통 아래와 같은 jar 파일이 생성된다.

```text
build/libs/solve-sync-spring-server-0.0.1-SNAPSHOT.jar
```

하지만 jar 파일 이름은 프로젝트명, 버전, Gradle 설정에 따라 달라질 수 있다. 그래서 정확한 파일명을 고정하지 않고 `build/libs/*.jar`로 지정했다. 즉, 이 설정은 다음 의미다.

> Docker 이미지를 빌드할 때 build/libs 디렉토리 안의 jar 파일을 사용한다.

이 방식은 `build/libs`에 jar가 하나일 때만 동작한다. 이 프로젝트의 workflow는 `bootJar`만 실행하므로 jar가 하나만 생긴다. `./gradlew build`로 바꾸면 기본 설정에서는 `-plain.jar`도 함께 만들어져 와일드카드에 파일이 둘 걸린다. 파일이 여러 개일 때 `COPY`의 대상은 `/`로 끝나는 디렉토리여야 하므로, `app.jar`로 복사하는 이 줄은 실패한다.

---

### Dockerfile 작성법-4

```dockerfile
COPY ${JAR_FILE} app.jar
```

이 줄은 빌드된 jar 파일을 Docker 이미지 내부로 복사한다. 예를 들어 GitHub Actions에서 다음 파일이 생성되었다고 하자.

```text
build/libs/solve-sync-spring-server-0.0.1-SNAPSHOT.jar
```

Dockerfile의 `COPY` 명령에 의해 이 파일은 컨테이너 내부에서 다음 이름으로 복사된다.

```text
/app/app.jar
```

원래 jar 파일 이름이 길더라도 컨테이너 내부에서는 항상 `app.jar`라는 이름으로 실행할 수 있게 된다.

---

### Dockerfile 작성법-5

```dockerfile
EXPOSE 8080
```

이 줄은 컨테이너가 8080 포트를 사용한다는 것을 명시한다. Spring Boot의 기본 포트가 보통 8080이므로, 컨테이너 내부에서 애플리케이션이 8080 포트로 실행된다는 의미를 나타낸다. 다만 `EXPOSE 8080`만으로 외부 접속이 가능해지는 것은 아니다. 실제로 EC2의 포트와 컨테이너 내부 포트를 연결하는 것은 `docker-compose.yml`의 `ports` 설정이다. 예를 들어 다음 설정이 있다면

```yaml
ports:
  - "127.0.0.1:8080:8080"
```

이는 다음 의미다.

```text
EC2 내부의 127.0.0.1:8080
→ 컨테이너 내부의 8080 포트
```

즉, 컨테이너 내부에서는 8080으로 실행되지만, 외부 공개 여부는 Compose 또는 Nginx 설정에 의해 결정된다.

---

### Dockerfile 작성법-6

```dockerfile
ENTRYPOINT ["java", "-jar", "app.jar"]
```

컨테이너가 실행될 때 수행할 기본 명령어를 지정한다. 이 Docker 이미지로 컨테이너가 실행되면 내부적으로 다음 명령이 실행된다.

```bash
java -jar app.jar
```

즉, Spring Boot 애플리케이션이 실행된다.

정리하면 이 Dockerfile은 다음과 같은 역할을 한다.

1. Java 17 실행 환경을 준비한다.
2. 컨테이너 내부 작업 디렉토리를 /app으로 지정한다.
3. GitHub Actions에서 생성된 jar 파일을 `app.jar`로 복사한다.
4. 8080 포트를 사용한다고 명시한다.
5. 컨테이너 실행 시 java -jar `app.jar`를 실행한다.

---
