---
title: "Spring Boot 백엔드 이해하기 1 - REST API"
date: 2026-08-14T23:57:50.427+09:00
series: spring-boot
description: "REST가 Resource, URI, HTTP Method로 요청을 나타내는 방법과 6가지 제약 조건, REST API 서버의 위치."
---

10번 사용자를 조회하는 API의 주소는 `/getUser?id=10`으로도, `/users/10`으로도 만들 수 있다. 둘 다 동작하지만 REST API에서는 뒤의 방식을 쓴다. 주소에 동작을 적지 않으면 무엇을 하는 요청인지 어떻게 알 수 있고, 왜 이런 규칙을 따를까?

이 글에서는 REST가 Resource, URI, HTTP Method, Representation으로 요청과 응답을 나타내는 방법을 먼저 본다. 이어서 REST의 6가지 제약 조건이 서버 구조와 어떻게 이어지는지, 이 API를 제공하는 서버가 웹 애플리케이션의 어디에 있는지 다룬다.

이 시리즈는 HTTP 요청 하나가 들어와 DB에 도달하고 다시 HTTP 응답으로 나가기까지 **Spring이 어떤 일을 대신해주는가**를 따라간다. Spring Boot로 주로 만드는 것이 **HTTP를 통해 클라이언트와 데이터를 주고받는 REST API 서버**이므로 REST API부터 시작한다.

## REST란?

REST는 **Representational State Transfer**의 약자다. Roy Fielding이 웹 아키텍처를 설계하기 위한 원칙으로 제안한 개념이다. REST에서는 웹을 수많은 **Resource의 집합**으로 바라본다. 예를 들어 서비스에 다음 데이터들이 있다고 하자.

- User
- Product
- Order
- Article
- Comment

REST에서는 이것들을 모두 하나의 **Resource**로 바라본다. 그리고 어떤 Resource를 대상으로 어떤 행동을 할 것인지를 HTTP를 이용해 표현한다. 핵심 개념을 간단하게 정리하면 다음과 같다.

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

이를 REST 관점으로 분해하면 다음과 같다.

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

## Resource를 식별하는 URI

Resource는 서버가 제공하고 클라이언트가 조작할 수 있는 대상을 의미한다. 예를 들어 User, Product, Article, Order, Review, Image 등이 Resource가 될 수 있다. REST API는 행동이 아니라 이 **자원**을 중심으로 설계한다.

예를 들어 사용자 조회 기능을 만든다고 해서 `getUser`라는 동작 자체를 Resource로 생각하는 것이 아니다. Resource는 `User`이고, 조회라는 행위는 HTTP Method가 담당한다.

### 명사로 적는 URI

Resource가 있다면 각각의 Resource를 구분할 방법이 필요하다. REST에서는 이를 URI로 표현한다. 예를 들어 `/users`는 User Resource의 집합을 의미할 수 있고, `/users/10`은 10번 User를 의미할 수 있다.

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

URI 자체에 이미 행동이 포함되어 있기 때문이다. REST에서는 이를 다음과 같이 표현한다.

```text
POST    /users
GET     /users/10
PUT     /users/10
PATCH   /users/10
DELETE  /users/10
```

URI는 계속 `/users`, `/users/10`이라는 Resource를 가리킨다. 달라지는 것은 **HTTP Method**다. 그래서 REST API 설계에서 자주 사용하는 표현이 있다.

> **URI는 명사, 행위는 HTTP Method.**

### 관계를 나타내는 URI

Resource 사이 관계도 URI로 표현할 수 있다.

```text
/users/10/orders
```

이는 **10번 User의 Order 목록**이라는 관계를 자연스럽게 표현한다. 좀 더 구체적으로는 `/users/10/orders/3`처럼 표현할 수도 있다.

### 조회 조건을 나타내는 Query Parameter

같은 Resource 집합에서 **조회 조건만 달라진다면 Query Parameter**를 사용할 수 있다. 예를 들어 `GET /users?age=20`은 users라는 Resource 집합 중 age가 20인 데이터를 조회한다는 의미다. 정렬 역시 마찬가지다.

```http
GET /users?sort=name
```

여러 조건을 함께 사용할 수도 있다.

```http
GET /users?age=20&sort=name
```

URI 표준에서는 Query도 Path와 함께 Resource를 식별하는 값이지만, REST API에서는 일반적으로 다음과 같이 나누어 쓴다.

```text
Path
→ Resource 식별

Query Parameter
→ 검색 / 필터 / 정렬 조건
```

## 행위를 나타내는 HTTP Method

URI로 Resource를 지정했다면 이제 그 Resource에 어떤 행동을 할지 결정해야 한다. REST에서는 HTTP Method를 이용한다.

### CRUD와 HTTP Method

HTTP Method는 대표적으로 CRUD와 다음과 같이 대응된다.

| 기능    | HTTP Method | 예시                 |
| ----- | ----------- | ------------------ |
| 생성    | POST        | `POST /users`      |
| 목록 조회 | GET         | `GET /users`       |
| 한 건 조회 | GET         | `GET /users/10`    |
| 전체 교체 | PUT         | `PUT /users/10`    |
| 일부 수정 | PATCH       | `PATCH /users/10`  |
| 삭제    | DELETE      | `DELETE /users/10` |

생성 요청에는 만들 데이터를 Body에 담아 보낸다. 서버에서는 전달받은 데이터를 이용해 새로운 User를 생성한다.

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

### PUT과 PATCH

둘 다 Resource를 수정할 때 사용한다. 다만 의미에 차이가 있다.

```text
PUT
→ Resource 전체 교체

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

반대로 Resource 전체를 새로운 표현으로 교체하는 의미라면 PUT을 사용한다. 그래서 이름만 바꾸더라도 `email`까지 함께 보낸다.

```http
PUT /users/10
```

```json
{
  "name": "Bob",
  "email": "alice@example.com"
}
```

## 응답을 나타내는 Representation과 Status Code

URI와 HTTP Method로 무엇을 할지 정했다면, 데이터를 어떤 형태로 주고받고 처리 결과를 어떻게 알릴지 정한다.

### Representation

REST의 이름에는 **Representational**이라는 단어가 들어간다. 서버에 존재하는 Resource 자체가 네트워크를 통해 이동하는 것은 아니다. 예를 들어 서버 내부에 Java 객체가 있다고 생각해보자.

```java
User user = new User(10L, "Alice");
```

이 Java 객체 자체가 Browser로 전달되는 것은 아니다. 클라이언트가 이해할 수 있는 형태로 표현해서 전달한다. 대표적으로 JSON을 많이 사용한다.

```json
{
  "id": 10,
  "name": "Alice"
}
```

이것이 **Representation**이다. Representation은 JSON만 가능한 것은 아니다. 다음과 같은 형태도 Representation이 될 수 있다.

- JSON
- XML
- YAML
- HTML
- Text
- Image
- Binary
- PDF

Spring Boot REST API에서는 일반적으로 JSON을 가장 많이 사용한다. 개발자는 Controller에서 Java 객체를 반환하지만 실제 HTTP Response에서는 JSON Representation이 전달된다. 이 변환은 다음 글에서 살펴볼 Spring MVC가 대신 처리해준다.

### HTTP Status Code

REST API는 요청 처리 결과도 HTTP가 제공하는 표준을 활용한다. 대표적으로 다음과 같은 상태 코드가 있다.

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

예를 들어 새로운 User를 성공적으로 생성했다면 다음과 같이 응답할 수 있다.

```http
HTTP/1.1 201 Created
Location: /users/10
Content-Type: application/json
```

HTTP 메시지 자체만 보더라도 다음 내용을 어느 정도 파악할 수 있게 만드는 것이다.

- 요청이 성공했는가?
- Resource가 생성되었는가?
- 어디에 생성되었는가?
- 어떤 형태의 데이터인가?

## REST의 6가지 제약 조건

REST를 처음 배우면 보통 GET, POST, PUT, DELETE 정도로 이해하기 쉽다. 하지만 REST는 단순한 API URL 작성법이 아니라 **웹 시스템을 설계하기 위한 아키텍처 스타일**이다. REST에는 다음 6가지 제약 조건이 있다.

1. Client-Server
2. Stateless
3. Cacheable
4. Uniform Interface
5. Layered System
6. Code on Demand (선택사항)

### Client-Server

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

두 영역은 API라는 계약을 기준으로 통신한다. 예를 들어 Client는 `GET /users/10`이라고 요청하고, Server가 다음과 같은 데이터를 반환하기만 하면 된다.

```json
{
  "id": 10,
  "name": "Alice"
}
```

Server 내부에서 Spring Boot를 사용하든 `Node.js`를 사용하든, MySQL을 사용하든 PostgreSQL을 사용하든, JPA를 사용하든 MyBatis를 사용하든 Client는 알 필요가 없다. 반대로 서버 역시 Client가 React인지 Vue인지 알 필요가 없다. 이렇게 역할을 분리함으로써 Frontend와 Backend를 독립적으로 개발하고 변경하기 쉬워진다.

### Stateless

Stateless는 **서버가 클라이언트의 이전 요청 상태를 기억하지 않는 것**을 의미한다.

예를 들어 Request A, Request B, Request C가 있다고 하자. 서버가 **"A 요청 때 이 사용자가 로그인했으니까 B 요청에서는 그걸 기억해서 처리해야겠다."**처럼 이전 요청의 상태에 의존하지 않는다는 것이다. 각 Request는 자신의 요청을 처리하는 데 필요한 정보를 가지고 있어야 한다. 예를 들어 인증이 필요한 API라면 다음과 같이 현재 요청에 인증 정보를 포함시킨다.

```http
GET /api/users/me
Authorization: Bearer eyJ...
```

그러면 서버는 "이 사용자가 이전 요청에서 로그인했었나?"를 기억하는 대신 "이번 Request가 가진 인증 정보가 유효한가?"를 확인한다.

Stateless의 장점은 서버를 여러 대로 확장할 때 더욱 명확해진다.

```text
Client
   │
   ▼
Load Balancer
   │
   ▼
여러 대의 Server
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

Server B는 Server A가 가지고 있는 상태를 모른다. 반대로 각각의 요청이 Authorization과 필요한 Parameter를 함께 가지고 있다면 어느 서버가 받아도 동일하게 처리할 수 있다.

```text
Server A  가능
Server B  가능
Server C  가능
```

그래서 Stateless 구조는 **Scale-out에 유리하다.**

### Cacheable

모든 요청을 항상 서버까지 전달해야 하는 것은 아니다. 변경 가능성이 낮은 데이터라면 일정 시간 동안 기존 응답을 재사용할 수 있다. HTTP에서는 이를 위한 캐시 기능을 제공한다. 예를 들어 서버가 다음과 같이 응답할 수 있다.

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

적절한 캐시를 사용하면 네트워크 요청 감소, 서버 부하 감소, 응답 속도 증가 효과를 얻을 수 있다. REST에서는 서버 응답이 캐시 가능한지 여부가 명확하게 표현되어야 한다.

### Uniform Interface

REST에서 Uniform Interface는 다음 네 가지 조건으로 이루어진다.

- Resource를 URI로 식별한다.
- Representation으로 Resource를 조작한다.
- 메시지만 보고 처리 방법을 알 수 있게 한다(self-descriptive message). HTTP에서는 Method, Status Code, `Content-Type` 같은 Header가 이 정보를 담는다.
- 응답에 담긴 링크로 다음 행동을 안내한다(HATEOAS).

이 글의 JSON 예시에는 링크가 없으므로 마지막 조건까지 지킨 것은 아니다.

앞에서 본 URI와 Query Parameter, Status Code의 사용 방법은 이 네 가지 조건 자체가 아니라, HTTP API를 일관되게 만들기 위해 널리 쓰는 관례다. 예를 들어 User API가 `GET /users/10`인데 Product API는 `/getProduct?id=10`처럼 전혀 다른 규칙으로 만들어져 있다면 API를 사용하는 입장에서 구조를 예측하기 어렵다. 그래서 Resource와 HTTP 표준을 중심으로 일관성 있는 인터페이스를 만들려고 한다. URI에 명사로 Resource를 적고 행위를 HTTP Method로 표현하는 것이 대표적이다.

### Layered System

REST에서 Client는 Server 내부가 어떤 계층으로 구성되어 있는지 알 필요가 없다. 실제 서비스는 다음과 같이 구성될 수도 있다.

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

하지만 Client는 내부에 Load Balancer가 있는지, Gateway가 있는지, Backend Server가 몇 개인지 알 필요가 없다. 그저 하나의 API Endpoint에 요청하면 된다. 이런 구조 덕분에 서버 내부에는 필요에 따라 인증, 인가, 캐싱, 로드밸런싱, 프록시, 모니터링 같은 계층을 추가할 수 있다.

Backend 하나 안에 User, Order, Payment, Product 기능을 모두 담은 Monolith든, API Gateway 뒤에서 서비스를 각각 나눈 MSA든 Client는 같은 API Endpoint에 요청하면 된다. 다만 **MSA가 Monolith보다 무조건 좋은 구조는 아니다.** 작은 규모의 프로젝트라면 Monolith가 배포가 단순하고, 디버깅하기 쉽고, 트랜잭션 관리가 쉽고, 운영 복잡도가 낮다는 명확한 장점이 있다.

### Code on Demand

6가지 제약 조건 중 유일한 선택 사항이다. 서버가 클라이언트에게 단순 데이터가 아니라 **실행 가능한 코드**를 내려주는 방식이다. 웹에서는 JavaScript가 대표적인 예가 될 수 있다.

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

## REST API 서버의 위치

가장 기본적인 웹 애플리케이션 구조를 보면 다음과 같다.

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

Client는 Browser나 Mobile Application처럼 사용자가 접근하는 영역이다. Frontend에서는 보통 HTML, CSS, JavaScript와 Vue, React, Angular 같은 기술이 사용된다.

반대로 서버에서는 요청을 처리하기 위한 애플리케이션이 동작한다.

```text
Java        → Spring Boot
Python      → Django / FastAPI
JavaScript  → Node.js
```

Spring Boot도 **클라이언트의 HTTP 요청을 받아 필요한 로직을 수행하고 결과를 HTTP 응답으로 돌려주는 서버 애플리케이션**이다.

### Frontend와 Backend의 분리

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

하지만 React나 Vue 같은 Frontend Framework를 사용하는 구조에서는 조금 다르다. 최초에는 HTML, JavaScript, CSS 같은 정적 Resource를 내려받고, 이후 데이터가 필요할 때 Backend API를 호출한다.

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

Frontend는 이 데이터를 이용해 화면을 구성한다. Backend가 어떤 언어와 DB로 만들어졌는지는 몰라도 되고, 약속된 API로 데이터를 요청하고 약속된 형태의 응답만 받으면 된다. 앞에서 본 Client-Server 제약 조건이 이런 역할 분리를 말한다.

### Web Server와 WAS

웹 서버 구조를 보다 보면 **Web Server**와 **WAS**라는 용어를 자주 만나게 된다. 둘의 가장 큰 차이는 무엇을 처리하느냐다.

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

이런 작업에 특화된 것이 Web Server다. 대표적으로 다음과 같은 서버가 있다.

- Apache
- Nginx

주로 처리하는 자원 역시 이미 만들어져 있는 정적 파일이다.

- HTML
- CSS
- JavaScript
- Image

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

이처럼 **비즈니스 로직을 실행해서 동적으로 결과를 만들어주는 서버**가 WAS(Web Application Server)다. Java 진영에서는 대표적으로 **Tomcat**이 있다.

Spring Boot에서는 Tomcat이 내장되어 있기 때문에 별도의 WAS를 설치하지 않고도 애플리케이션을 실행할 수 있다.

```bash
java -jar myapp.jar
```

Spring Boot 애플리케이션이 실행되면서 내부 Tomcat도 같이 실행되고 HTTP 요청을 기다리게 된다.

## 정리

주소만 보고 대상을, HTTP Method만 보고 동작을 알 수 있으면 API를 쓰는 쪽이 다른 API의 모양도 예측할 수 있다. 기능 하나를 API로 만들 때는 이 기준으로 다음과 같이 정한다.

- 동작이 아니라 다룰 대상을 먼저 찾아 Path로 적는다. Path에 동사가 들어가려 하면 HTTP Method로 옮길 수 있는지 확인한다.
- 대상 하나를 가리키는 값은 Path에, 목록을 거르거나 정렬하는 값은 Query Parameter에 둔다.
- 수정할 때 보내지 않은 값을 그대로 두려면 PATCH, 보낸 내용으로 통째로 바꾸려면 PUT을 고른다.
- 서버를 여러 대로 늘려야 한다면 앞선 요청의 상태가 서버 한 대에만 남아 있지 않은지 확인한다.

다음 글 [Spring MVC와 요청 처리 흐름](/posts/spring-boot-2-mvc/)에서는 Tomcat이 받은 HTTP 요청이 Controller의 Method 호출로 이어지는 과정을 다룬다.
