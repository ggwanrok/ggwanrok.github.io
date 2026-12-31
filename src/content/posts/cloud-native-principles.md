---
title: "Cloud Native Application 개발 원칙"
date: 2025-11-28T17:06:47.390+09:00
series: cloud-native
description: "시스템을 확장하는 세 축과 MSA의 네 가지 특성, 특성마다 지켜야 할 12 Factors의 원칙과 Kubernetes에 적용하는 방법."
---

Application을 Container로 옮겨도 로그인 세션이 서버 Memory에 있으면 Instance를 늘리거나 교체할 때 로그인이 풀린다. 개발 환경과 운영 환경의 Database가 다르면 개발에서 통과한 코드가 운영에서 실패하기도 한다. Cloud에서 문제없이 늘리고 교체하려면 Application이 먼저 갖춰야 할 조건이 있다.

마이크로서비스 아키텍처를 규정하는 방법에는 정론이라 할 것이 없어서, 상황에 맞게 기준을 정하는 것이 대부분이다. 이 글에서는 자주 쓰는 기준인 **The Art of Scalability의 세 축**으로 확장하는 방법을 먼저 보고, MSA의 네 가지 특성과 **12 Factors**를 다룬다. 특성마다 어떤 원칙이 필요한지 확인하고, 그 원칙을 Kubernetes의 어떤 기능으로 적용하는지까지 본다.

## The Art of Scalability의 세 축

The Art of Scalability는 마이클 T. 피셔와 마틴 L. 애보트가 쓴 책으로, 시스템 확장 방법을 세 축의 큐브로 설명한다.

![X축은 복제, Y축은 기능 분해, Z축은 데이터 분할로 시스템을 확장하는 세 축](./images/cloud-adoption-korea-12.svg)

### X축: 수평 복제

- 같은 Application의 복제본을 여러 개 두고 로드밸런서로 부하를 나눈다.

### Y축: 서비스 분할

- MSA처럼 기능 단위로 서비스를 나눈다.
- 사용량이 많은 기능에만 리소스를 더 줄 수 있다.
- 다만 구조가 복잡해지고 다루기 어려워진다.

### Z축: 데이터 분할

- 데이터 자체를 여러 조각으로 나눠서 처리하는 방식이다. 데이터베이스의 샤딩을 떠올리면 이해하기 쉽다.
- 서버마다 같은 코드를 실행하지만 맡는 데이터가 다르고, 고객 ID나 지역 같은 값을 보고 요청을 보낼 서버를 정한다.
- 데이터가 중심이므로 데이터를 어떻게 나누는지가 중요하다.

### 단계별 적용 순서

세 축은 하나만 골라 쓰는 것이 아니라 상황에 맞게 조합해서 확장한다. MSA를 구축할 때는 단계에 따라 세 축을 다음과 같이 적용한다.

| 단계 | 적용하는 축 | 내용 |
|---|---|---|
| 초기 단계 | X축 | X축 확장을 먼저 적용해 부하를 분산한다 |
| 성장 단계 | Y축 | 서비스를 분리해 팀별 독립성을 확보하고 기능을 확장한다 |
| 대규모 데이터 | Z축 | 데이터를 분산하고 파티셔닝한다 |

## MSA의 네 가지 특성

잘 만들어진 MSA는 다음 네 가지 특성을 만족한다.

| 특성 | 뜻 |
| --- | --- |
| 무상태(Stateless) | 어떤 Instance가 요청을 받아도 결과가 같다. 그래서 Container 단위로 늘리거나 교체할 수 있다. |
| 느슨한 결합 | Service는 HTTP / REST API나 메시지처럼 공개된 Interface로만 연결된다. |
| 독립적 / 자율적 | 각 Service가 자신의 Data와 배포 단위를 가진다. 하나의 DB를 함께 쓰지 않고 Service마다 자기 DB를 갖는다. |
| CI/CD | DevOps 방식에 맞춰 Build부터 배포까지 자동화되어 있다. |

실제 Application이 이 특성을 갖췄는지 점검할 때 기준으로 삼을 수 있는 것이 12 Factors다.

## 12 Factors와 네 가지 특성의 관계

12 Factors는 Heroku가 Cloud 환경에서 수많은 Application을 운영한 경험을 바탕으로 정리한 12가지 원칙이다. 서비스로 제공하는 Application(SaaS)을 만들기 위한 설계 원칙이고, MSA만을 위한 규칙은 아니다. Cloud 위에서 실행되는 Application이라면 공통적으로 적용할 수 있어서, 클라우드 네이티브 MSA를 설계할 때도 기준으로 많이 쓴다.

12 Factors를 앞에서 본 네 가지 특성에 따라 묶으면 다음과 같다.

```
무상태
→ 프로세스 / 동시성 / 폐기 가능

느슨한 결합
→ 설정 / 백엔드 서비스 / 포트 바인딩

독립적 / 자율적
→ 코드베이스 / 종속성 / 로그

CI/CD
→ 빌드, 릴리즈, 실행 / dev·prod 일치 / admin 프로세스
```

공식적으로 정해진 분류는 아니다. 공식 문서는 1번 코드베이스부터 12번 admin 프로세스까지 번호를 붙이지만, 이 글에서는 이 묶음을 따라 설명한다.

자료: [The Twelve-Factor App](https://12factor.net/ko/). 아래 항목의 그림 가운데 일부는 이 사이트의 그림을 다시 그린 것이다.

## 독립적인 서비스를 위한 원칙

### 코드베이스 (Codebase)

하나의 Application은 버전 관리되는 하나의 코드베이스를 가진다. 변화는 Git, Mercurial, Subversion 같은 형상관리 시스템으로 추적한다.

![하나의 Codebase가 production, staging, developer 1, developer 2 네 곳에 배포되는 구조](./images/cloud-native-principles-2.svg)

- 코드베이스와 앱은 1:1 관계이므로 마이크로서비스마다 코드베이스를 따로 관리한다.
  - 코드베이스는 단일 저장소일 수도 있고, 루트 커밋을 공유하는 여러 저장소일 수도 있다.
- 같은 코드베이스로 dev, staging, prod 등 여러 환경에 배포한다.
  - 환경마다 코드가 달라지는 것이 아니라, 같은 코드에 다른 설정이 붙는다.

### 종속성 (Dependencies)

다음은 필요한 Library를 `build.gradle`에 선언한 예로, Cloud Foundry의 예제 Application인 [spring-music](https://github.com/cloudfoundry-samples/spring-music)에서 일부만 옮겼다.

```groovy
dependencies {
    // Spring Boot
    implementation "org.springframework.boot:spring-boot-starter-web"
    implementation "org.springframework.boot:spring-boot-starter-actuator"
    implementation "org.springframework.boot:spring-boot-starter-data-jpa"
    implementation "org.springframework.boot:spring-boot-starter-validation"

    // JPA Persistence
    runtimeOnly "com.h2database:h2"
    runtimeOnly "mysql:mysql-connector-java"
    runtimeOnly "org.postgresql:postgresql"

    // Testing
    testImplementation "junit:junit"
    testImplementation "org.springframework.boot:spring-boot-starter-test"
}
```

- 필요한 Library는 `build.gradle`, `package.json` 같은 파일에 빠짐없이 명시하고, 선언하지 않은 것이 주변 시스템에서 섞여 들어오지 않도록 분리한다.
- 실행 환경에 "이미 깔려 있을 것"이라고 가정하지 않는다.
  - 서버에 `curl`이 설치되어 있을 것이라고 믿고 호출하는 것도 암묵적인 종속성이다. 꼭 필요하면 Application에 함께 포함한다.
- 이 원칙이 지켜져야 새로운 개발자나 새로운 서버가 런타임과 종속성 관리 도구만 설치하고 코드를 받아 바로 Build할 수 있다.
  - Container Image는 이 원칙을 실행 환경까지 확장한 것이다.

### 로그 (Logs)

로그는 실행 중인 모든 Process와 백엔드 서비스의 출력을 모은 것이고, 파일이 아니라 시간 순서로 흐르는 **이벤트 스트림**으로 취급한다.

![Cloud Foundry의 Component logs와 Application logs가 Apache Kafka로 모인 뒤 LeoFS, Elasticsearch, Hadoop, Other Kafka로 전달되는 흐름](./images/cloud-native-principles-9.svg)

- Application은 로그를 표준 출력(stdout)으로 내보내기만 한다.
  - 로그 파일을 어디에 저장하고, 어떻게 나누고, 어디로 보낼지는 Application이 관여하지 않는다.
- 수집과 저장, 분석은 실행 환경이 담당한다. 로그 스트림은 로그 분석 시스템이나 범용 데이터 보관소로 보내서 처리할 수 있다.
  - 위 그림은 Cloud Foundry가 로그를 Apache Kafka로 모은 뒤 저장(LeoFS), 검색(Elasticsearch), 분석(Hadoop) 시스템으로 보내는 예다.
  - Container가 사라지면 내부의 로그 파일도 함께 사라지기 때문에, Container 환경에서는 특히 중요한 원칙이다.
  - `kubectl logs`로 로그를 볼 수 있는 것도 Application이 stdout으로 출력하기 때문이다.

## 느슨한 결합을 위한 원칙

### 설정 (Config)

여기서 말하는 설정은 **배포 환경마다 달라지는 값**이다. DB나 Memcached 같은 백엔드 서비스의 주소, Amazon S3나 트위터 같은 외부 서비스의 주소와 인증 정보가 해당한다.

![ENV Config에 있는 local, dev, oper 설정 파일이 각각 Local env, dev env, oper env에 전달되는 구조](./images/cloud-native-principles-3.svg)

- 이런 값은 Application 소스에 상수로 저장하지 않고 실행 환경에서 주입한다.
  - 위 도식은 환경별 설정 파일을 나눠 두는 예시다. 12 Factors는 이렇게 환경 이름으로 묶은 설정보다, 배포마다 따로 관리하는 환경 변수를 권한다. 환경 변수로 두면 코드를 고치지 않고 설정을 바꿀 수 있다.
- 지금 당장 코드를 공개해도 인증 정보가 노출되지 않는다면 설정이 잘 분리된 것이다.
- Kubernetes에서는 ConfigMap과 Secret이 이 역할을 담당한다.

### 백엔드 서비스 (Backing services)

백엔드 서비스는 Application이 Network를 통해 사용하는 모든 외부 서비스를 말한다. Database, Cache, Message Broker, Object Storage, 메일 발송 서비스 등이 여기에 해당한다.

![Production deploy가 URL로 MySQL, Outbound email service, Amazon S3, Twitter에 연결하고 이들을 Attached resources로 다루는 구조](./images/cloud-native-principles-4.svg)

- Application은 이들을 **연결된 리소스(Attached Resource)** 로 취급한다.
  - 직접 운영하는 MySQL이든 외부 업체의 관리형 DB든 구분하지 않고, 설정에 적힌 주소와 인증 정보로 접근한다.
- 따라서 로컬 MySQL을 관리형 DB로 바꿀 때도 코드를 수정하지 않고 설정만 바꿔서 교체할 수 있어야 한다.

### 포트 바인딩 (Port binding)

Application은 스스로 Port를 열고 요청을 받아 서비스를 제공한다.

![요청하는 쪽이 Application이 바인딩한 port로 요청을 보내는 구조](./images/cloud-native-principles-7.svg)

- 외부 Web Server에 배포되거나 실행 환경이 Web Server를 넣어 주는 것(런타임 인젝션)에 의존하지 않고, 실행하면 그 자체로 서비스가 되는 구조다.
- Tomcat을 내장한 Spring Boot의 `java -jar app.jar`가 대표적인 예다.
- 이렇게 Port로 공개된 Application은 다른 Application 입장에서 하나의 백엔드 서비스가 될 수 있다. 다른 Application은 이 주소를 자기 설정에 적어서 등록한다.

## 무상태를 위한 원칙

### 프로세스 (Processes)

Application은 하나 이상의 Stateless한 Process로 실행한다.

![요청을 처리한 Process의 Data A가 다음 요청을 받은 Process에도 있다고 볼 수 없음을 나타낸 그림](./images/cloud-native-principles-6.svg)

- Process가 다시 시작되면 로컬에 있던 상태는 사라진다고 보고, 다음 요청이 필요로 하는 상태를 Process의 Memory나 Local Disk에 남겨두지 않는다.
- Memory나 Local Disk는 한 작업을 처리하는 동안 잠깐 쓰는 캐시 정도로만 사용한다.
- 유지해야 하는 Data는 Database나 Cache 같은 백엔드 서비스에 저장한다.
- 이 원칙이 지켜져야 요청이 어느 Instance로 가더라도 같은 결과를 얻을 수 있고, Instance를 자유롭게 늘리거나 교체할 수 있다.
  - 로그인 세션을 서버 Memory에 저장하면, 그 Instance가 사라지는 순간 사용자는 로그아웃된다.

### 동시성 (Concurrency)

부하가 늘어나면 하나의 Process를 키우기보다 Process의 수를 늘려서 대응한다. (Scale Out)

![가로축은 프로세스 유형, 세로축은 실행 중인 프로세스 수로 web 2개, worker 4개, clock 1개가 쌓인 그림](./images/cloud-native-principles-8.svg)

- Process 안에서 Thread나 Event로 동시에 처리하는 것도 가능하지만, 여러 Process로도 늘어날 수 있어야 한다.
- 작업의 종류에 따라 Process 유형을 나누고, 유형별로 따로 확장한다.
  - 웹 요청을 처리하는 Process와 백그라운드 작업을 처리하는 Process를 구분하는 식이다.
- 앞의 프로세스 원칙(Stateless)이 지켜져 Process끼리 아무것도 공유하지 않아야 가능한 방식이다.
- Kubernetes에서는 Deployment의 `replicas`를 조정하는 것이 여기에 해당한다.

### 폐기 가능 (Disposability)

빠른 시작(Quick startup), 장애에 대한 회복력(Resilience to failure), 안전한 종료(Graceful shutdown)로 안정성을 높이는 원칙이다.

- Process는 언제든 빠르게 시작되고 안전하게 종료될 수 있어야 한다.
- 시작이 빨라야 배포와 확장이 민첩해진다.
- 종료 신호(SIGTERM)를 받으면 새로운 요청을 받지 않고, 처리 중인 작업을 마무리한 뒤 종료한다. (**Graceful Shutdown**)
  - 작업을 받아 처리하는 worker라면 처리 중이던 작업을 Queue로 되돌려, 다른 Process가 이어받을 수 있게 한다.
- 갑작스럽게 종료되더라도 작업이 유실되지 않도록 설계해야 한다.
  - 종료 신호 없이 멈춘 worker는 작업을 스스로 되돌릴 수 없으므로, worker와 연결이 끊기거나 시간이 초과되면 작업을 다시 넣어 주는 Queue를 쓴다.

## CI/CD를 위한 원칙

### 빌드, 릴리즈, 실행 (Build, release, run)

코드가 실행되기까지의 과정을 세 단계로 엄격하게 분리한다.

1. 빌드 : 코드베이스를 실행 가능한 결과물로 만든다.
2. 릴리즈 : 빌드 결과물에 해당 환경의 설정을 결합한다.
3. 실행 : 릴리즈를 실행 환경에서 Process로 시작한다.

![Code를 빌드한 Build와 Config를 결합해서 Release를 만드는 흐름](./images/cloud-native-principles-5.svg)

- 실행 중인 서버에 들어가 코드를 직접 고치는 것은 허용하지 않는다.
  - 변경은 항상 빌드부터 다시 거친다.
- 릴리즈마다 고유한 식별자를 가지므로 문제가 생기면 이전 릴리즈로 되돌릴 수 있다.

### dev/prod 일치 (Dev/prod parity)

개발, 스테이징, 운영 환경을 최대한 비슷하게 유지한다.

| dev | staging | prod | 일치 여부 |
| --- | --- | --- | --- |
| SQLite | PostgreSQL | PostgreSQL | dev만 다르다 |
| PostgreSQL | PostgreSQL | PostgreSQL | 모두 같다 |

- 특히 백엔드 서비스를 환경마다 다르게 쓰지 않는다.
  - 개발에서는 SQLite, 운영에서는 PostgreSQL을 쓰면 개발에서 통과한 코드가 운영에서 실패할 수 있다.
- 환경 차이가 작을수록 "내 컴퓨터에서는 됐는데"가 줄어들고, 그만큼 자주 배포할 수 있다.

### admin 프로세스 (Admin processes)

- DB 마이그레이션이나 일회성 데이터 보정 같은 관리 작업은 **일회성 Process**로 실행한다.
- 관리 작업은 원격에서도 실행할 수 있게 해 둔다.
- 이때 관리 작업도 Application과 **같은 코드베이스, 같은 설정, 같은 릴리즈**를 사용한다.
  - 운영자가 서버에 접속해 따로 관리하는 Script를 실행하면, Application과 버전이 어긋나 문제가 생길 수 있다.
- Kubernetes에서는 Application과 같은 Image로 Job을 실행하는 방식이 여기에 해당한다.

비슷해 보이지만 다음 그림은 다른 방식이다. Timer가 Application의 주소를 호출해서 배치 작업을 실행하므로, 일회성 Process를 따로 띄우지 않는다.

![Timer가 http://foo/batch로 Cloud Native Application을 호출하고 Application이 Backing Service와 데이터를 주고받는 구조](./images/cloud-native-principles-10.svg)

## Kubernetes에 적용하기

Kubernetes에서는 이 원칙들을 다음 Resource와 기능으로 적용한다.

- 설정은 ConfigMap과 Secret으로: [Kubernetes Resource 관리 6 - ConfigMap, Secret](/posts/kubernetes-6-configmap-secret/)
- 확장은 `replicas`로: [Kubernetes Resource 관리 2 - Pod, ReplicaSet, Deployment](/posts/kubernetes-2-pod-deployment/)
- 관리 작업은 Job으로: [Kubernetes Resource 관리 7 - Job, CronJob](/posts/kubernetes-7-job-cronjob/)
- 종료는 SIGTERM과 Graceful Shutdown으로

## 정리

12가지 원칙을 한꺼번에 맞추기 어려우면 지금 겪는 증상과 이어진 원칙부터 점검한다.

| 증상 | 먼저 볼 원칙 |
| --- | --- |
| 서버를 늘리거나 교체하면 로그인이 풀림 | 프로세스 |
| 배포할 때 처리 중이던 작업이 사라짐 | 폐기 가능 |
| 개발에서는 되는데 운영에서 실패함 | dev/prod 일치, 종속성 |
| DB 주소를 바꾸려면 코드를 고쳐야 함 | 설정, 백엔드 서비스 |
| 이전 버전으로 되돌리기 어려움 | 빌드, 릴리즈, 실행 |

서버를 늘릴 계획이라면 프로세스 원칙이 먼저다. 상태가 서버에 남아 있으면 맨 먼저 적용하는 X축 확장부터 막힌다.

다음 글 [MSA 설계 이해하기 1 - DDD와 Bounded Context](/posts/msa-1-ddd-bounded-context/)에서는 Y축 확장에서 서비스를 나누는 기준을 다룬다.
