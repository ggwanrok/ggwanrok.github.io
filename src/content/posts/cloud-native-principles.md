---
title: "Cloud Native Application 개발 원칙"
date: 2025-11-28T17:06:47.390+09:00
series: cloud-native
description: "클라우드 네이티브 애플리케이션의 개발 절차와 MSA의 4가지 특성, 12 Factors를 항목별로 정리하기."
---

## 절차 소개

![분석, 설계, 구현, 테스트 및 이행 단계별 태스크와 그 가운데 클라우드 네이티브 관련 태스크, 점진적으로 반복하는 구간을 나타낸 절차](./images/cloud-native-principles-1.svg)

- 클라우드 네이티브 어플리케이션 개발은 기존 개발 공정과 다르게 마이크로서비스 도출·설계·개발, 마이크로서비스 아키텍처 설계·구축, 빌드·배포 등의 태스크가 포함된다.

- 이번 글에서는 방법론의 절차만 간단하게 알아보고 12 Factors를 살펴본다.
- 각 단계에서 MSA를 실제로 도출하는 과정은 다음 글(MSA 설계 이해하기 1, 2)에서 자세하게 다룬다.

### 분석 단계

| 태스크 | 설명 | 비고 |
| --- | --- | --- |
| 요구사항 분석 | 사용자 인터뷰와 설문 등으로 업무와 시스템의 개선 요구를 수집하고 분석, 검토한다. 업무 쪽에서는 현행 업무의 문제점과 개선사항을, 시스템 쪽에서는 현행 시스템의 문제점과 개선사항, 시스템 영향도, 제약사항을 분석한다. | |
| 마이크로서비스 도출 | 업무 기능의 응집도와 유사성을 고려해 독립적으로 배포하고 확장할 수 있는 마이크로서비스를 도출한다. 도메인 주도 설계, 이벤트 스토밍, 업무기능 분해 방식을 사용한다. | |
| 클라우드 네이티브 아키텍처 설계 | 아키텍처의 구성요소를 설계한다. API 게이트웨이, 서비스 메시, 런타임 플랫폼, CI/CD, 백엔드 서비스, 텔레메트리 등의 기능을 검토하고, 클라우드 플랫폼이 제공하는 장비와 SW를 확인해서 결정한다. | 개념 아키텍처 |

- MSA에는 규격화된 정답이 없기 때문에 경험적인 판단이 필연적으로 들어간다.
- DDD를 통해 업무 영역을 논리적으로 분리하는 것이 중요하다.


### 설계 단계

| 태스크 | 설명 | 비고 |
| --- | --- | --- |
| 마이크로서비스 설계(도메인모델링) | 도메인모델링으로 마이크로서비스의 내부 구조를 상세하게 설계하고, 이를 기반으로 개발 단계에서 최종 코드를 구현한다. 도메인이 제공하는 기능과 주요 데이터를 포함한다. | |
| 마이크로서비스 아키텍처 설계 | 환경 설정, 서비스 관리, 서비스 게이트웨이, 모니터링, 큐잉(메시지 브로커) 등의 환경 구성을 설계한다. 도메인 모델의 표준 패턴으로 구현모델도 설계하는데, 쿼리 패턴(API 조합 패턴, CQRS 패턴)과 트랜잭션 관리(SAGA 패턴)가 있다. | 논리 아키텍처 |
| 프런트엔드(UI) 설계 | 효율적인 업무처리를 위한 사용자 인터페이스(UI)를 설계한다. 사용자 경험(UX) 설계, 화면 구성과 디자인 설계 등이 들어간다. | |
| 개발 원칙 수립 | SaaS 개발 원칙인 12 Factors를 토대로, 각 기관에서 클라우드 네이티브 정보시스템을 구축하기 위한 개발 원칙을 수립한다. | |

- 분석 단계에서 도출된 내용을 구체화하는 단계다.

### 구현 단계

| 태스크 | 설명 | 비고 |
| --- | --- | --- |
| 개발, 테스트, 운영환경 구축 | 개발과 단위 테스트에 필요한 SW를 로컬 개발환경에 설치하고 검증한다. 개발, 테스트, 운영 환경은 공공 또는 민간 클라우드 플랫폼을 기반으로 구축한다. | |
| 마이크로서비스 개발 및 테스트 | 도메인 모델의 결과물을 기반으로 마이크로서비스를 코드로 구현하고 단위 테스트를 수행한다(서비스와 리파지토리 구현). 업무를 적절한 기술로 구현하기 위한 패키지도 구성한다. | 스프링부트 활용 |
| 마이크로서비스 아키텍처 구축 | 스프링 클라우드 등 오픈소스 라이브러리를 활용해 마이크로서비스 아키텍처의 시스템 환경을 구성한다. 주요 구성 요소는 API 게이트웨이, 설정, 서비스 디스커버리, 서킷 브레이커, 이벤트 버스, 로드 밸런서, 서비스 라우터, 폴리글랏 지원 등이다. | 물리 아키텍처 |
| 프런트엔드(UI) 개발 및 테스트 | 사용자 인터페이스(UI)를 개발하고 테스트한다. | |
| 빌드, 배포 | 도커, 쿠버네티스 등 컨테이너를 기반으로 마이크로서비스를 빌드하고 배포한다. 저장소에 커밋한 코드의 모든 변경 사항을 검증한 뒤 빌드하고 테스트 단계로 넘어가며, 빌드되고 테스트된 결과물을 원하는 환경에 배포한다. | |
| 사용자 테스트 | 빌드된 마이크로서비스를 사용자, 개발자 등이 함께 테스트하고 개선 요구사항을 반영해서 해결한다. | |

- 설계한 마이크로서비스를 실제로 개발하고, 빌드·배포 환경을 구성하는 단계다.

### 테스트 및 이행 단계

| 태스크 | 설명 |
| --- | --- |
| 통합테스트 | 분석과 설계 단계를 거쳐 개발된 마이크로서비스 간 연계와 시스템 성능을 테스트하고 문제를 해결한다. 결과에 따라 릴리즈(새로운 버전 출시)를 결정한다. |
| 데이터 이행 | 기존 시스템을 클라우드 네이티브로 전환하거나 신규 시스템을 구축할 때 초기 데이터 또는 기존 데이터를 옮긴다. |
| 릴리즈(운영이관) | 테스트가 완료된 애플리케이션을 운영환경으로 릴리즈한다. |
| 안정화 및 운영 | 클라우드 네이티브 정보시스템을 구축한 뒤 서비스를 안정화하고 사후관리한다. |

- 마이크로서비스 간 연계를 통합 테스트로 검증한 뒤, 기존 데이터를 옮기고(데이터 이행) 운영 환경에 릴리즈한다.
- 릴리즈 이후의 안정화와 운영까지 이 단계에 포함된다.



## MSA의 개발 원칙

### 4가지 대분류

| 특성 | 함께 나오는 말 |
| --- | --- |
| 무상태(Stateless) | Container 단위 |
| 느슨한 결합 | HTTP, REST, 메시지 |
| 독립적 / 자율적 | Bind / 분산 DB 지향 |
| CI/CD | DevOps, 자동화 |

여기서 분산 DB 지향은 하나의 DB를 함께 쓰지 않고 Service마다 자기 DB를 갖는다는 뜻으로 보면 된다. 잘 만들어진 MSA는 위의 4가지 특성을 만족한다.

```
무상태 (Stateless)
→ 어떤 Instance가 요청을 받아도 결과가 같다.

느슨한 결합
→ Service는 HTTP / REST API나 메시지처럼 공개된 Interface로만 연결된다.

독립적 / 자율적
→ 각 Service가 자신의 Data와 배포 단위를 가진다.

CI/CD
→ Build부터 배포까지 자동화되어 있다.
```

그렇다면 실제 Application이 이 특성을 갖췄는지는 어떻게 점검할 수 있을까? 이때 기준으로 삼을 수 있는 것이 12 Factors다.


### 12 Factors

12 Factors는 Heroku가 Cloud 환경에서 수많은 Application을 운영한 경험을 바탕으로 정리한 12가지 원칙이다.

MSA만을 위한 규칙은 아니다.
Cloud 위에서 실행되는 Application이라면 공통적으로 적용할 수 있는 점검 목록에 가깝다.

각 항목을 볼 때는 정의를 외우기보다 **이 원칙을 지키지 않으면 어떤 문제가 생기는가?**를 함께 보면 이해하기 쉽다.

#### 코드 베이스

![하나의 Codebase가 production, staging, developer 1, developer 2 네 곳에 배포되는 구조](./images/cloud-native-principles-2.svg)

- Git, Mercurial, Subversion 같은 형상관리 시스템으로 변화를 추적한다.
- 코드베이스는 단일 저장소일 수도 있고, 루트 커밋을 공유하는 여러 저장소일 수도 있다.
- 코드베이스와 앱은 1:1 관계여야 하므로 마이크로서비스별로 코드베이스를 관리한다.

- 하나의 Application은 버전 관리되는 하나의 코드베이스를 가진다.
- 같은 코드베이스로 dev, staging, prod 등 여러 환경에 배포한다.
  - 환경마다 코드가 달라지는 것이 아니라, 같은 코드에 다른 설정이 붙는다.

```
Codebase (1개)
   ├─ dev 배포
   ├─ staging 배포
   └─ prod 배포
```

#### 종속성

```groovy
dependencies {
    // Spring Boot
    implementation "org.springframework.boot:spring-boot-starter-web"
    implementation "org.springframework.boot:spring-boot-starter-actuator"
    implementation "org.springframework.boot:spring-boot-starter-data-jpa"
    implementation "org.springframework.boot:spring-boot-starter-data-mongodb"
    implementation "org.springframework.boot:spring-boot-starter-data-redis"
    implementation "org.springframework.boot:spring-boot-starter-validation"

    // Java CfEnv
    implementation "io.pivotal.cfenv:java-cfenv-boot:${javaCfEnvVersion}"

    // JPA Persistence
    runtimeOnly "org.apache.commons:commons-pool2:2.6.0"
    runtimeOnly "com.h2database:h2"
    runtimeOnly "mysql:mysql-connector-java"
    runtimeOnly "org.postgresql:postgresql"
    runtimeOnly "com.microsoft.sqlserver:mssql-jdbc"

    // Webjars
    implementation "org.webjars:bootstrap:3.1.1"
    implementation "org.webjars:angularjs:1.2.16"
    implementation "org.webjars:angular-ui:0.4.0-2"
    implementation "org.webjars:angular-ui-bootstrap:0.10.0-1"
    implementation "org.webjars:jquery:2.1.0-2"

    // Oracle - uncomment one of the following after placing driver in ./libs
    // compile files('libs/ojdbc8.jar')
    // compile files('libs/ojdbc7.jar')

    // Testing
    testImplementation "junit:junit"
    testImplementation "org.springframework.boot:spring-boot-starter-test"
}
```

- 모든 종속성을 완전하고 엄격하게 선언하고, 선언하지 않은 것이 주변 시스템에서 섞여 들어오지 않도록 분리한다.
- 새로 참여한 사람은 코드베이스를 받은 뒤 런타임과 종속성 관리 도구만 설치하면 빌드할 수 있어야 한다.
- `curl` 같은 시스템 도구가 꼭 필요하면 Application에 함께 포함한다.

- 필요한 Library는 `build.gradle`, `package.json` 같은 파일에 빠짐없이 명시한다.
- 실행 환경에 "이미 깔려 있을 것"이라고 가정하지 않는다.
  - 서버에 `curl`이 설치되어 있을 것이라고 믿고 호출하는 것도 암묵적인 종속성이다.
- 이 원칙이 지켜져야 새로운 개발자나 새로운 서버가 코드를 받아 바로 Build할 수 있다.
  - Container Image는 이 원칙을 실행 환경까지 확장한 것으로 볼 수 있다.

#### 설정

![ENV Config에 있는 local, dev, oper 설정 파일이 각각 Local env, dev env, oper env에 전달되는 구조](./images/cloud-native-principles-3.svg)

- 데이터베이스나 Memcached 같은 백엔드 서비스의 리소스 핸들, Amazon S3나 트위터 같은 외부 서비스의 인증 정보가 설정에 해당한다.
- 설정은 Application 소스에 상수로 저장하지 않고 반드시 분리해서 관리한다.
- 위 도식은 환경별 설정 파일을 나눠 두는 예시다. 12 Factors는 이렇게 환경 이름으로 묶은 설정보다, 배포마다 따로 관리하는 환경 변수를 권한다. 환경 변수로 두면 코드를 고치지 않고 설정을 바꿀 수 있다.

- 여기서 말하는 설정은 DB 주소, 인증 정보, 외부 API 주소처럼 **배포 환경마다 달라지는 값**이다.
- 이런 값은 코드에 넣지 않고 실행 환경에서 주입한다.
  - 대표적인 방법이 환경 변수다.
- 판단 기준은 단순하다.
  - 지금 당장 코드를 공개해도 인증 정보가 노출되지 않는다면 설정이 잘 분리된 것이다.
- Kubernetes에서는 ConfigMap과 Secret이 이 역할을 담당한다.

#### 백엔드 서비스

![Production deploy가 URL로 MySQL, Outbound email service, Amazon S3, Twitter에 연결하고 이들을 Attached resources로 다루는 구조](./images/cloud-native-principles-4.svg)

- 백엔드 서비스는 Application이 Network를 통해 사용하는 모든 외부 서비스를 말한다.
  - Database, Cache, Message Broker, Object Storage, 메일 발송 서비스 등이 여기에 해당한다.
- Application은 이들을 **연결된 리소스(Attached Resource)** 로 취급한다.
  - 직접 운영하는 MySQL이든 외부 업체의 관리형 DB든 구분하지 않고, 설정에 적힌 주소와 인증 정보로 접근한다.
- 따라서 코드를 수정하지 않고 설정만 바꿔서 백엔드 서비스를 교체할 수 있어야 한다.

```
Application
   │
   │ 설정에 적힌 URL / 인증 정보
   ▼
MySQL (로컬)
   │
   │ 코드 변경 없음, 설정만 변경
   ▼
관리형 DB로 교체
```

#### 빌드, 릴리즈, 실행

![Code를 빌드한 Build와 Config를 결합해서 Release를 만드는 흐름](./images/cloud-native-principles-5.svg)

- 코드가 실행되기까지의 과정을 세 단계로 엄격하게 분리한다.
	1. 빌드 : 코드베이스를 실행 가능한 결과물로 만든다.
	2. 릴리즈 : 빌드 결과물에 해당 환경의 설정을 결합한다.
	3. 실행 : 릴리즈를 실행 환경에서 Process로 시작한다.
- 실행 중인 서버에 들어가 코드를 직접 고치는 것은 허용하지 않는다.
  - 변경은 항상 빌드부터 다시 거친다.
- 릴리즈마다 고유한 식별자를 가지므로 문제가 생기면 이전 릴리즈로 되돌릴 수 있다.

#### 프로세스

![요청을 처리한 Process의 Data A가 다음 요청을 받은 Process에도 있다고 볼 수 없음을 나타낸 그림](./images/cloud-native-principles-6.svg)

- 실행 환경에서 Application은 하나 이상의 Process로 실행된다.
- Process의 Memory나 Local Disk는 한 작업을 처리하는 동안 잠깐 쓰는 캐시 정도로만 사용한다.
- Process가 다시 시작되면 로컬에 있던 상태는 사라진다고 본다.

- Application은 Stateless한 Process로 실행한다.
  - 다음 요청이 필요로 하는 상태를 Process의 Memory나 Local Disk에 남겨두지 않는다.
- 유지해야 하는 Data는 Database나 Cache 같은 백엔드 서비스에 저장한다.
- 이 원칙이 지켜져야 요청이 어느 Instance로 가더라도 같은 결과를 얻을 수 있고, Instance를 자유롭게 늘리거나 교체할 수 있다.
  - 로그인 세션을 서버 Memory에 저장하면, 그 Instance가 사라지는 순간 사용자는 로그아웃된다.

#### 포트 바인딩

![요청하는 쪽이 Application이 바인딩한 port로 요청을 보내는 구조](./images/cloud-native-principles-7.svg)

- 실행 환경이 실행 중에 Web Server를 넣어 주는 것(런타임 인젝션)에 의존하지 않는, 완전히 독립적인 구조다.
- 다른 Application은 이 주소를 자기 설정에 적어서 백엔드 서비스로 등록한다.

- Application은 스스로 Port를 열고 요청을 받아 서비스를 제공한다.
  - 외부 Web Server에 배포되어야만 동작하는 구조가 아니라, 실행하면 그 자체로 서비스가 되는 구조다.
  - Tomcat을 내장한 Spring Boot의 `java -jar app.jar`가 대표적인 예다.
- 이렇게 Port로 공개된 Application은 다른 Application 입장에서 하나의 백엔드 서비스가 될 수 있다.

#### 동시성

![가로축은 프로세스 유형, 세로축은 실행 중인 프로세스 수로 web 2개, worker 4개, clock 1개가 쌓인 그림](./images/cloud-native-principles-8.svg)

- Process 안에서 Thread나 Event로 동시에 처리하는 것도 가능하지만, 여러 Process로도 늘어날 수 있어야 한다.
- 아무것도 공유하지 않는 상태여야 수평으로 확장할 수 있다.

- 부하가 늘어나면 하나의 Process를 키우기보다 Process의 수를 늘려서 대응한다. (Scale Out)
- 작업의 종류에 따라 Process 유형을 나누고, 유형별로 따로 확장한다.
  - 웹 요청을 처리하는 Process와 백그라운드 작업을 처리하는 Process를 구분하는 식이다.
- 앞의 프로세스 원칙(Stateless)이 지켜져야 가능한 방식이다.
  - Kubernetes에서는 Deployment의 `replicas`를 조정하는 것이 여기에 해당한다.

#### 폐기 가능

빠른 시작(Quick startup), 장애에 대한 회복력(Resilience to failure), 안전한 종료(Graceful shutdown)로 안정성을 높이는 원칙이다.

- 작업을 받아 처리하는 worker는 종료할 때 처리 중이던 작업을 Queue로 되돌린다.

- Process는 언제든 빠르게 시작되고 안전하게 종료될 수 있어야 한다.
- 시작이 빨라야 배포와 확장이 민첩해진다.
- 종료 신호(SIGTERM)를 받으면 새로운 요청을 받지 않고, 처리 중인 작업을 마무리한 뒤 종료한다. (**Graceful Shutdown**)
- 갑작스럽게 종료되더라도 작업이 유실되지 않도록 설계해야 한다.
  - 처리 중이던 작업이 Queue로 돌아가 다른 Process가 이어받을 수 있는 구조가 그 예다.

#### dev/prod 일치

| dev | staging | prod | 일치 여부 |
| --- | --- | --- | --- |
| SQLite | PostgreSQL | PostgreSQL | dev만 다르다 |
| PostgreSQL | PostgreSQL | PostgreSQL | 모두 같다 |

- 개발, 스테이징, 운영 환경을 최대한 비슷하게 유지한다.
- 특히 백엔드 서비스를 환경마다 다르게 쓰지 않는다.
  - 개발에서는 SQLite, 운영에서는 PostgreSQL을 쓰면 개발에서 통과한 코드가 운영에서 실패할 수 있다.
- 환경 차이가 작을수록 "내 컴퓨터에서는 됐는데"가 줄어들고, 그만큼 자주 배포할 수 있다.

#### 로그

![Cloud Foundry의 Component logs와 Application logs가 Apache Kafka로 모인 뒤 LeoFS, Elasticsearch, Hadoop, Other Kafka로 전달되는 흐름](./images/cloud-native-principles-9.svg)

- 로그는 실행 중인 모든 Process와 백엔드 서비스의 출력 스트림을 모은 것이다.
- 로그 스트림은 로그 분석 시스템이나 범용 데이터 보관소로 보내서 처리할 수 있다.

- 로그를 파일이 아니라 시간 순서로 흐르는 **이벤트 스트림**으로 취급한다.
- Application은 로그를 표준 출력(stdout)으로 내보내기만 한다.
  - 로그 파일을 어디에 저장하고, 어떻게 나누고, 어디로 보낼지는 Application이 관여하지 않는다.
- 수집과 저장, 분석은 실행 환경이 담당한다.
  - Container가 사라지면 내부의 로그 파일도 함께 사라지기 때문에, Container 환경에서는 특히 중요한 원칙이다.
  - `kubectl logs`로 로그를 볼 수 있는 것도 Application이 stdout으로 출력하기 때문이다.

#### admin 프로세스

![Timer가 http://foo/batch로 Cloud Native Application을 호출하고 Application이 Backing Service와 데이터를 주고받는 구조](./images/cloud-native-principles-10.svg)

위 그림은 Timer가 Application의 주소를 호출해서 배치 작업을 실행하는 방식으로, 아래에서 말하는 일회성 Process를 따로 띄우는 방식과는 다르다.

- DB 마이그레이션이나 일회성 데이터 보정 같은 관리 작업은 **일회성 Process**로 실행한다.
- 관리 작업은 원격에서도 실행할 수 있게 해 둔다.
- 이때 관리 작업도 Application과 **같은 코드베이스, 같은 설정, 같은 릴리즈**를 사용한다.
  - 운영자가 서버에 접속해 따로 관리하는 Script를 실행하면, Application과 버전이 어긋나 문제가 생길 수 있다.
- Kubernetes에서는 Application과 같은 Image로 Job을 실행하는 방식이 여기에 해당한다.

### 정리

12 Factors를 앞에서 본 4가지 특성과 연결해서 보면 다음과 같이 묶어볼 수 있다.

```
무상태
→ 프로세스 / 동시성 / 폐기 가능

느슨한 결합
→ 설정 / 백엔드 서비스 / 포트 바인딩

독립적 / 자율적
→ 코드 베이스 / 종속성 / 로그

CI/CD
→ 빌드, 릴리즈, 실행 / dev·prod 일치 / admin 프로세스
```

공식적으로 정해진 분류는 아니지만, 각 원칙이 어떤 특성을 만들기 위한 것인지 이해하는 데에는 도움이 된다. 결국 12 Factors가 말하는 방향은 하나로 모인다.

> Application을 언제든 새로 만들고, 늘리고, 교체하고, 버릴 수 있는 상태로 유지한다.

이 관점은 이후 Container와 Kubernetes를 다룰 때도 그대로 이어진다.
설정은 ConfigMap과 Secret으로, 확장은 replicas로, 종료는 SIGTERM과 Graceful Shutdown으로, 관리 작업은 Job으로 연결된다.
