---
title: "Spring Boot 백엔드 이해하기 1 - REST API"
date: 2026-08-14T23:57:50.427+09:00
series: spring-boot
description: "Web Server와 WAS, Frontend와 Backend의 분리, REST의 개념."
---

Spring Boot 백엔드를 가장 크게 보면 결국 하나의 요청이 아래 흐름을 따라 이동한다.

```text
사용자
  │
  │ HTTP Request
  ▼
Tomcat
  │
  │ HttpServletRequest / HttpServletResponse
  ▼
DispatcherServlet
  │
  ├─ HandlerMapping
  │      "어느 Controller 메서드가 처리하지?"
  │
  ├─ HandlerAdapter
  │      "이 Controller 메서드를 어떻게 호출하지?"
  │
  ▼
Controller
  │
  │ DTO
  ▼
Service
  │
  │ Entity
  ▼
Repository
  │
  ▼
Spring Data JPA
  │
  ▼
JPA
  │
  ▼
Hibernate
  │
  ▼
JDBC
  │
  ▼
DB
```

그리고 이 과정에서 사용하는 객체들을 뒤에서 생성하고 연결하고 관리하는 것이 **Spring IoC Container**다.

```text
Spring IoC Container
       │
       ├─ Bean 생성
       ├─ Bean 저장
       ├─ DI
       ├─ 생명주기 관리
       │
       └─ 필요한 Bean은 Proxy로 감싸기
                 │
                 ├─ @Transactional
                 ├─ @Async
                 ├─ @Validated
                 └─ AOP
```

처음 Spring Boot를 배우면 `@RestController`, `@Service`, `JpaRepository` 같은 어노테이션부터 보게 된다.

하지만 각각의 기술을 따로 외우는 것보다,

> **HTTP 요청 하나가 들어와 DB에 도달하고 다시 HTTP 응답으로 나가기까지 Spring이 어떤 일을 대신해주는가**

를 기준으로 이해하면 Spring Boot의 여러 기능들이 하나의 구조로 연결되기 시작한다.

이번 글부터 이 흐름을 하나씩 따라가 보려고 한다.

첫 번째는 Spring Boot 애플리케이션의 출발점인 **REST API**다.

---

## REST API

Spring Boot를 배우기 전에 REST를 배우는 이유가 있다.

Spring Boot를 이용해 우리가 주로 만드는 것이

> **HTTP를 통해 클라이언트와 데이터를 주고받는 REST API 서버**

이기 때문이다.

우선 가장 기본적인 웹 애플리케이션 구조를 보면 다음과 같다.

```text
Client
  │
  │ HTTP
  ▼
Web Server
  │
  ▼
WAS
  │
  ▼
DB
```

Client는 Browser나 Mobile Application처럼 사용자가 접근하는 영역이다.

Frontend에서는 보통 다음과 같은 기술이 사용된다.

```text
HTML
CSS
JavaScript

Vue
React
Angular
```

반대로 서버에서는 요청을 처리하기 위한 애플리케이션이 동작한다.

```text
Java        → Spring Boot
Python      → Django / FastAPI
JavaScript  → Node.js
```

Spring Boot 역시 결국 **클라이언트의 HTTP 요청을 받아 필요한 로직을 수행하고 결과를 HTTP 응답으로 돌려주는 서버 애플리케이션**이다.

---

## Web Server와 WAS

웹 서버 구조를 보다 보면 **Web Server**와 **WAS**라는 용어를 자주 만나게 된다.

둘의 가장 큰 차이는 무엇을 처리하느냐다.

```text
Web Server
→ 정적인 데이터

WAS
→ 동적인 데이터
```

예를 들어 사용자가 다음 파일을 요청했다고 생각해보자.

```http
GET /logo.png
```

이미 만들어져 있는 `logo.png` 파일을 찾아서 그대로 반환하면 된다.

```text
Client
   ↓
Web Server
   ↓
logo.png 반환
```

이런 작업에 특화된 것이 Web Server다.

대표적으로 다음과 같은 서버가 있다.

```text
Apache
Nginx
```

주로 처리하는 자원 역시 이미 만들어져 있는 정적 파일이다.

```text
HTML
CSS
JavaScript
Image
```

반대로 다음 요청은 조금 다르다.

```http
GET /api/users/10
```

단순히 파일 하나를 반환하는 것이 아니라 서버 내부 프로그램을 실행해야 한다.

```text
요청 수신

→ User 조회 로직 실행
→ DB 조회
→ 결과 객체 생성
→ JSON 변환
→ 응답
```

이처럼 **비즈니스 로직을 실행해서 동적으로 결과를 만들어주는 서버**가 WAS(Web Application Server)다.

Java 진영에서는 대표적으로 **Tomcat**이 있다.

```text
Web Server
정적 Resource 반환
        │
        │
        └─ Nginx, Apache


WAS
Application 실행
        │
        │
        └─ Tomcat
```

Spring Boot에서는 Tomcat이 내장되어 있기 때문에 별도의 WAS를 설치하지 않고도 애플리케이션을 실행할 수 있다.

```bash
java -jar myapp.jar
```

Spring Boot 애플리케이션이 실행되면서 내부 Tomcat도 같이 실행되고 HTTP 요청을 기다리게 된다.

---

## Frontend와 Backend의 분리

전통적인 웹 애플리케이션에서는 서버가 HTML까지 만들어 전달하는 경우가 많았다.

```text
Browser
   ↓
Server
   ↓
HTML 생성
   ↓
Browser
```

하지만 React나 Vue 같은 Frontend Framework를 사용하는 구조에서는 조금 다르다.

최초에는 HTML, JavaScript, CSS 같은 정적 Resource를 내려받고,

이후 데이터가 필요할 때 Backend API를 호출한다.

```text
Browser
   │
   │ HTML / JS / CSS
   ▼
Frontend Application
   │
   │ HTTP Request
   ▼
Backend REST API
   │
   ▼
DB
```

예를 들어 Vue나 React에서 다음 요청을 보낸다고 하자.

```javascript
fetch("/api/users/10")
```

Backend는 다음과 같은 JSON을 반환할 수 있다.

```json
{
  "id": 10,
  "name": "Alice"
}
```

Frontend는 이 데이터를 이용해 화면을 구성한다.

여기서 중요한 것은 **Frontend와 Backend가 서로의 내부 구현을 알 필요가 없다는 것**이다.

Frontend 입장에서는 Backend가

```text
Java인지
Python인지

MySQL인지
PostgreSQL인지

JPA인지
MyBatis인지
```

알 필요가 없다.

약속된 API로 데이터를 요청하고 약속된 형태의 응답만 받으면 된다.

이러한 Client와 Server의 역할 분리 역시 REST의 중요한 설계 원칙 중 하나다.

---

## REST란?

REST는

**Representational State Transfer**

의 약자다.

Roy Fielding이 웹 아키텍처를 설계하기 위한 원칙으로 제안한 개념이다.

REST에서는 웹을 수많은 **Resource의 집합**으로 바라본다.

예를 들어 서비스에 다음 데이터들이 있다고 하자.

```text
User
Product
Order
Article
Comment
```

REST에서는 이것들을 모두 하나의 **Resource**로 바라본다.

그리고 어떤 Resource를 대상으로 어떤 행동을 할 것인지를 HTTP를 이용해 표현한다.

핵심 개념을 간단하게 정리하면 다음과 같다.

```text
Resource
→ 무엇을 다룰 것인가?

URI
→ 그 Resource를 어떻게 식별할 것인가?

HTTP Method
→ 그 Resource에 어떤 행동을 할 것인가?

Representation
→ 그 Resource를 어떤 형태로 주고받을 것인가?
```

예를 들어 다음 요청을 보자.

```http
GET /users/10
```

이를 REST 관점으로 분해하면

```text
User
→ Resource

/users/10
→ 10번 User를 식별하는 URI

GET
→ 조회

JSON
→ Response Representation
```

이 된다.

---

### Resource

REST에서 가장 먼저 생각해야 하는 것이 **Resource**다.

Resource는 서버가 제공하고 클라이언트가 조작할 수 있는 대상을 의미한다.

예를 들어

```text
User
Product
Article
Order
Review
Image
```

등이 Resource가 될 수 있다.

여기서 중요한 것은 REST API를 **행동 중심이 아니라 자원 중심으로 설계한다는 것**이다.

예를 들어 사용자 조회 기능을 만든다고 해서

```text
getUser
```

라는 동작 자체를 Resource로 생각하는 것이 아니다.

Resource는

```text
User
```

이고,

조회라는 행위는 HTTP Method가 담당한다.

---

#### URI는 Resource를 식별한다

Resource가 있다면 각각의 Resource를 구분할 방법이 필요하다.

REST에서는 이를 URI로 표현한다.

예를 들어

```text
/users
```

는 User Resource의 집합을 의미할 수 있고,

```text
/users/10
```

은 10번 User를 의미할 수 있다.

```text
/users
     │
     └─ User Resource 전체

/users/10
         │
         └─ ID가 10인 User Resource
```

여기서 REST API의 중요한 설계 규칙 하나가 나온다.

> **URI에는 가능하면 행위가 아니라 Resource를 표현한다.**

그래서 다음과 같은 API는 REST스럽지 않다.

```text
/createUser
/getUser
/updateUser
/deleteUser
```

URI 자체에 이미 행동이 포함되어 있기 때문이다.

REST에서는 이를 다음과 같이 표현한다.

```text
POST    /users
GET     /users/10
PUT     /users/10
PATCH   /users/10
DELETE  /users/10
```

URI는 계속

```text
/users
/users/10
```

이라는 Resource를 가리킨다.

달라지는 것은 **HTTP Method**다.

그래서 REST API 설계에서 자주 사용하는 표현이 있다.

> **URI는 명사, 행위는 HTTP Method.**

---

### HTTP Method

URI로 Resource를 지정했다면 이제 그 Resource에 어떤 행동을 할지 결정해야 한다.

REST에서는 HTTP Method를 이용한다.

대표적으로 CRUD와 다음과 같이 대응된다.

| 기능    | HTTP Method | 예시                 |
| ----- | ----------- | ------------------ |
| 생성    | POST        | `POST /users`      |
| 조회    | GET         | `GET /users/10`    |
| 전체 수정 | PUT         | `PUT /users/10`    |
| 일부 수정 | PATCH       | `PATCH /users/10`  |
| 삭제    | DELETE      | `DELETE /users/10` |

---

#### GET

Resource를 조회한다.

```http
GET /users
```

전체 사용자 목록을 조회하거나,

```http
GET /users/10
```

특정 사용자를 조회한다.

---

#### POST

새로운 Resource를 생성할 때 주로 사용한다.

```http
POST /users
Content-Type: application/json
```

```json
{
  "name": "Alice",
  "email": "alice@example.com"
}
```

서버에서는 전달받은 데이터를 이용해 새로운 User를 생성한다.

---

#### PUT과 PATCH

둘 다 Resource를 수정할 때 사용한다.

다만 의미에 차이가 있다.

```text
PUT
→ Resource 전체 수정

PATCH
→ Resource 일부 수정
```

예를 들어 다음 User가 있다고 하자.

```json
{
  "id": 10,
  "name": "Alice",
  "email": "alice@example.com"
}
```

이름만 변경한다면 PATCH를 사용할 수 있다.

```http
PATCH /users/10
```

```json
{
  "name": "Bob"
}
```

반대로 Resource 전체를 새로운 표현으로 교체하는 의미라면 PUT을 사용한다.

---

#### DELETE

Resource를 삭제한다.

```http
DELETE /users/10
```

즉 REST에서는

```text
URI
→ 대상

HTTP Method
→ 행동
```

의 역할을 명확히 분리한다.

---

### Representation

REST의 이름에는 **Representational**이라는 단어가 들어간다.

서버에 존재하는 Resource 자체가 네트워크를 통해 이동하는 것은 아니다.

예를 들어 서버 내부에 Java 객체가 있다고 생각해보자.

```java
User user = new User(10L, "Alice");
```

이 Java 객체 자체가 Browser로 전달되는 것은 아니다.

클라이언트가 이해할 수 있는 형태로 표현해서 전달한다.

대표적으로 JSON을 많이 사용한다.

```json
{
  "id": 10,
  "name": "Alice"
}
```

이것이 **Representation**이다.

Representation은 JSON만 가능한 것은 아니다.

자료에서는 다음과 같은 형태를 소개한다.

```text
JSON
XML
YAML
HTML
Text
Image
Binary
PDF
```

Spring Boot REST API에서는 일반적으로 JSON을 가장 많이 사용한다.

나중에 Spring MVC를 살펴보면 이 과정 역시 Spring이 대신 처리해준다는 것을 알 수 있다.

```text
Java Object
     │
     ▼
HTTPMessageConverter
     │
     ▼
JSON
     │
     ▼
HTTP Response
```

개발자는 Controller에서 Java 객체를 반환하지만 실제 HTTP Response에서는 JSON Representation이 전달되는 것이다.

---

### 제약조건

REST를 처음 배우면 보통

```text
GET
POST
PUT
DELETE
```

정도로 이해하기 쉽다.

하지만 REST는 단순한 API URL 작성법이 아니라 **웹 시스템을 설계하기 위한 아키텍처 스타일**이다.

REST에는 다음 6개의 제약 조건이 있다.

```text
1. Client-Server
2. Stateless
3. Cacheable
4. Uniform Interface
5. Layered System
6. Code on Demand (선택사항)
```

---

#### Client-Server

Client와 Server의 역할을 분리한다.

```text
Client
→ UI
→ 사용자 입력
→ 화면 표현

Server
→ 비즈니스 로직
→ 데이터 처리
→ DB 접근
```

두 영역은 API라는 계약을 기준으로 통신한다.

예를 들어 Client는

```http
GET /users/10
```

이라고 요청하고,

Server가

```json
{
  "id": 10,
  "name": "Alice"
}
```

를 반환하기만 하면 된다.

Server 내부에서

```text
Spring Boot를 사용하든
Node.js를 사용하든

MySQL을 사용하든
PostgreSQL을 사용하든
```

Client는 알 필요가 없다.

반대로 서버 역시 Client가 React인지 Vue인지 알 필요가 없다.

이렇게 역할을 분리함으로써 Frontend와 Backend를 독립적으로 개발하고 변경하기 쉬워진다.

---

#### Stateless

REST에서 굉장히 중요한 원칙이다.

Stateless는 말 그대로

> **서버가 클라이언트의 이전 요청 상태를 기억하지 않는 것**

을 의미한다.

예를 들어

```text
Request A
Request B
Request C
```

가 있다고 하자.

서버가

```text
"A 요청 때 이 사용자가 로그인했으니까
B 요청에서는 그걸 기억해서 처리해야겠다."
```

처럼 이전 요청의 상태에 의존하지 않는다는 것이다.

각 Request는 자신의 요청을 처리하는 데 필요한 정보를 가지고 있어야 한다.

예를 들어 인증이 필요한 API라면

```http
GET /api/users/me
Authorization: Bearer eyJ...
```

처럼 현재 요청에 인증 정보를 포함시킨다.

그러면 서버는

```text
"이 사용자가 이전 요청에서 로그인했었나?"
```

를 기억하는 대신

```text
"이번 Request가 가진 인증 정보가 유효한가?"
```

를 확인한다.

---

##### Stateless와 서버확장

Stateless의 장점은 서버를 여러 대로 확장할 때 더욱 명확해진다.

```text
Client
   │
   ▼
Load Balancer
   │
   ├── Server A
   ├── Server B
   └── Server C
```

만약 사용자 상태가 Server A 내부에만 저장되어 있다면 문제가 생길 수 있다.

```text
첫 번째 Request
→ Server A

두 번째 Request
→ Server B
```

Server B는 Server A가 가지고 있는 상태를 모른다.

반대로 각각의 요청이 필요한 정보를 가지고 있다면

```text
Request
+ Authorization
+ 필요한 Parameter
```

어느 서버가 받아도 동일하게 처리할 수 있다.

```text
Server A  가능
Server B  가능
Server C  가능
```

그래서 Stateless 구조는 **Scale-out에 유리하다.**

---

#### Cacheable

모든 요청을 항상 서버까지 전달해야 하는 것은 아니다.

변경 가능성이 낮은 데이터라면 일정 시간 동안 기존 응답을 재사용할 수 있다.

HTTP에서는 이를 위한 캐시 기능을 제공한다.

예를 들어 서버가 다음과 같이 응답할 수 있다.

```http
HTTP/1.1 200 OK
Content-Type: application/json
Cache-Control: max-age=600
```

이는 해당 응답을 일정 시간 동안 캐시해서 사용할 수 있음을 나타낸다.

```text
첫 번째 요청
Client → Server

응답 Cache 저장

두 번째 요청
Client → Cache
```

적절한 캐시를 사용하면

```text
네트워크 요청 감소
서버 부하 감소
응답 속도 증가
```

효과를 얻을 수 있다.

REST에서는 서버 응답이 캐시 가능한지 여부가 명확하게 표현되어야 한다.

---

#### Uniform Interface

REST API는 서비스 전체에서 일관된 인터페이스를 사용해야 한다.

예를 들어 User API가

```text
GET /users/10
```

인데 Product API는

```text
/getProduct?id=10
```

처럼 전혀 다른 규칙으로 만들어져 있다면 API를 사용하는 입장에서 구조를 예측하기 어렵다.

REST에서는 Resource와 HTTP 표준을 중심으로 일관성 있는 인터페이스를 만들려고 한다.

대표적인 규칙은 다음과 같다.

##### Resource는 명사로 표현한다.

```text
/users
/products
/orders
```

##### 행위는 HTTP Method로 표현한다.

```text
GET     /products
POST    /products
PUT     /products/10
DELETE  /products/10
```

##### Resource 사이 관계도 URI로 표현할 수 있다.

```text
/users/10/orders
```

이는

> **10번 User의 Order 목록**

이라는 관계를 자연스럽게 표현한다.

좀 더 구체적으로는

```text
/users/10/orders/3
```

처럼 표현할 수도 있다.

---

##### Query Parameter

Resource 자체가 달라지는 것이 아니라 **조회 조건만 달라진다면 Query Parameter**를 사용할 수 있다.

예를 들어

```http
GET /users?age=20
```

은 새로운 종류의 Resource를 의미하는 것이 아니라

```text
users라는 동일한 Resource 집합 중
age가 20인 데이터
```

를 조회한다는 의미다.

정렬 역시 마찬가지다.

```http
GET /users?sort=name
```

여러 조건을 함께 사용할 수도 있다.

```http
GET /users?age=20&sort=name
```

일반적으로

```text
Path
→ Resource 식별

Query Parameter
→ 검색 / 필터 / 정렬 조건
```

정도로 생각하면 이해하기 쉽다.

---

##### HTTP Status Code

REST API는 요청 처리 결과도 HTTP가 제공하는 표준을 활용한다.

대표적으로 다음과 같은 상태 코드가 있다.

```text
200 OK
→ 요청 성공

201 Created
→ Resource 생성 성공

400 Bad Request
→ 잘못된 요청

404 Not Found
→ Resource를 찾을 수 없음
```

예를 들어 새로운 User를 성공적으로 생성했다면

```http
HTTP/1.1 201 Created
Location: /users/10
Content-Type: application/json
```

처럼 응답할 수 있다.

HTTP 메시지 자체만 보더라도

```text
요청이 성공했는가?
Resource가 생성되었는가?
어디에 생성되었는가?
어떤 형태의 데이터인가?
```

를 어느 정도 파악할 수 있게 만드는 것이다.

---

#### Layered System

REST에서 Client는 Server 내부가 어떤 계층으로 구성되어 있는지 알 필요가 없다.

실제 서비스는 다음과 같이 구성될 수도 있다.

```text
Client
   │
   ▼
Load Balancer
   │
   ▼
API Gateway
   │
   ▼
Authentication Server
   │
   ▼
Backend Server
   │
   ▼
Database
```

하지만 Client는 내부에

```text
Load Balancer가 있는지
Gateway가 있는지
Backend Server가 몇 개인지
```

알 필요가 없다.

그저 하나의 API Endpoint에 요청하면 된다.

이런 구조 덕분에 서버 내부에는 필요에 따라

```text
인증
인가
캐싱
로드밸런싱
프록시
모니터링
```

같은 계층을 추가할 수 있다.

---

##### Monolith와 MSA에서도 동일하다

Layered System이라는 개념은 Monolith와 MSA에도 동일하게 적용된다.

Monolith라면 Backend 하나 안에 여러 기능이 들어갈 수 있다.

```text
Client
   │
   ▼
Spring Boot
 ├─ User
 ├─ Order
 ├─ Payment
 └─ Product
```

MSA라면 서비스를 각각 분리할 수 있다.

```text
Client
   │
   ▼
API Gateway
   │
   ├─ User Service
   ├─ Order Service
   ├─ Payment Service
   └─ Product Service
```

하지만 Client의 입장에서는 내부 서비스 구조를 직접 알아야 할 필요가 없다.

그리고 기억할만한 것은 **MSA가 Monolith보다 무조건 좋은 구조는 아니라는 것**이다.

작은 규모의 프로젝트라면 Monolith가

```text
배포가 단순하고
디버깅하기 쉽고
트랜잭션 관리가 쉽고
운영 복잡도가 낮다.
```

라는 명확한 장점이 있다.

서비스 규모와 요구사항에 따라 적합한 아키텍처를 선택하는 것이 중요하다.

---

#### Code on Demand

REST의 6가지 원칙 중 선택적인 원칙이다.

서버가 클라이언트에게 단순 데이터가 아니라 **실행 가능한 코드**를 내려주는 방식이다.

웹에서는 JavaScript가 대표적인 예가 될 수 있다.

```text
Server
   │
   │ JavaScript
   ▼
Browser
   │
   └─ 코드 실행
```

이를 통해 서버가 내려주는 코드에 따라 클라이언트 기능을 동적으로 확장할 수 있다.

---

## 정리

REST를 단순히

```text
GET
POST
PUT
DELETE
```

를 사용하는 방식으로만 이해하면 이후 Spring Boot의 여러 기능이 따로 놀기 시작한다.

REST의 핵심은 **Resource를 중심으로 HTTP 인터페이스를 설계하는 것**이다.

```text
Resource
   │
   ├─ URI로 식별하고
   │
   ├─ HTTP Method로 행동을 표현하고
   │
   └─ JSON 등의 Representation으로 전달한다.
```

그리고 Spring Boot는 바로 이 HTTP 기반 API 서버를 쉽게 만들기 위해 수많은 작업을 대신 처리해준다.

앞으로 우리가 살펴볼 것은 그 내부다.

```text
HTTP Request
     │
     ▼
Tomcat
     │
     ▼
DispatcherServlet
     │
     ├─ HandlerMapping
     └─ HandlerAdapter
     │
     ▼
Controller
     │
     ▼
Service
     │
     ▼
Repository
     │
     ▼
JPA
     │
     ▼
DB
```

그리고 그 모든 객체의 생성과 연결을 뒤에서 담당하는

```text
Spring IoC Container
```

까지 이해하면,

`@RestController`, `@Service`, `@Transactional`, `JpaRepository` 같은 Spring의 기능들이 더 이상 서로 다른 기술이 아니라 **하나의 요청을 처리하기 위해 연결된 구조**로 보이기 시작한다.

다음에는 HTTP Request가 Spring Boot에 들어온 이후, **Tomcat과 Servlet, DispatcherServlet을 거쳐 Controller가 호출되는 과정**을 따라가 볼 수 있다.
