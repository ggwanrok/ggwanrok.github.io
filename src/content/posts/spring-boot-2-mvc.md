---
title: "Spring Boot 백엔드 이해하기 2 - Spring MVC와 요청 처리 흐름"
date: 2026-08-15T01:08:07.539+09:00
series: spring-boot
description: "HTTP 요청이 Tomcat과 DispatcherServlet을 거쳐 Controller Method 호출이 되기까지의 과정."
---

지난 글 [REST API](/posts/spring-boot-1-rest-api/)에서는 클라이언트와 서버가 어떤 방식으로 통신하는지 살펴봤다. 이번에는 한 단계 안쪽으로 들어가 보자. 클라이언트가 다음과 같은 요청을 보냈다고 하자.

```http
GET /api/users/10
```

Spring Boot에서는 보통 이런 코드를 작성한다.

```java
@RestController
@RequestMapping("/api")
public class UserController {

    ...

    @GetMapping("/users/{id}")
    public UserResponse getUser(@PathVariable Long id) {
        return userService.getUser(id);
    }
}
```

코드만 보면 자연스럽다. 하지만 조금만 생각해보면 이상하다. 브라우저는 Java의 `getUser()`라는 Method를 모른다. Tomcat도 우리가 만든 `@GetMapping("/users/{id}")`이라는 Spring Annotation의 의미를 직접 알고 있는 것은 아니다.

그런데 어떻게 `GET /api/users/10`이라는 **HTTP Request**가 `getUser(10L)`이라는 **Java Method 호출**로 연결되는 걸까? 이 과정의 중심에 **Spring MVC**가 있다. Spring Boot 백엔드 전체 흐름을 먼저 보면 다음과 같다.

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
  ├─ HandlerMapping: "어느 Controller Method가 처리하지?"
  │
  ├─ HandlerAdapter: "이 Method를 어떻게 실행하지?"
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

이번 글에서는 HTTP Request 하나가 이 구조를 어떻게 통과하는지 따라가 본다.

요청이 들어오는 순간 갑자기 `UserController`와 `UserService` 객체가 만들어지는 것은 아니다. Spring이 애플리케이션을 시작할 때 미리 만들어 두고 관리하며, 이런 객체를 **Bean**이라고 한다. Spring이 Bean을 찾고 만들고 연결하는 과정은 다음 글 [IoC와 DI](/posts/spring-boot-3-ioc-di/)에서 다룬다.

## Spring MVC

MVC는 **Model - View - Controller**의 약자다. Spring만의 개념은 아니며 각 역할을 분리하기 위한 전통적인 Architecture Pattern이다. 기본 구조는 다음과 같다.

```text
Client
  │
  │ Request
  ▼
Controller
  │
  ▼
Model
  │
  ▼
View
  │
  │ Response
  ▼
Client
```

역할을 나누면 다음과 같다.

```text
Controller
→ 요청을 받고 전체 흐름을 제어

Model
→ 데이터와 비즈니스 로직

View
→ 사용자에게 보여줄 결과
```

이 MVC 구조를 Web Application 개발에 맞게 구현한 Spring의 Framework가 **Spring MVC**다.

### 전통적인 Spring MVC

전통적인 MVC Web Application에서는 서버가 HTML까지 만들어 반환하는 경우가 많았다. 예를 들어 다음 Controller를 보자.

```java
@Controller
public class UserController {

    @GetMapping("/users")
    public String users(Model model) {

        model.addAttribute("name", "Alice");

        return "users";
    }
}
```

여기서 `return "users";`는 단순한 문자열 응답이 아니다. Spring은 이를 View 이름으로 해석한다.

```text
Controller
    │
    │ "users"
    ▼
ViewResolver
    │
    ▼
Thymeleaf / JSP
    │
    ▼
HTML
```

즉 Controller가 데이터와 View 이름을 넘기면 ViewResolver가 그 이름에 맞는 View를 찾고, Thymeleaf나 JSP 같은 View가 HTML을 만드는 구조다.

### REST API 기반 Spring MVC

하지만 Spring Boot로 REST API 서버를 만들 때는 일반적으로 HTML을 반환하지 않는다.

```java
@RestController
public class UserController {

    @GetMapping("/users/1")
    public UserResponse getUser() {
        return response;
    }
}
```

`UserResponse` 객체를 반환하면 Spring은 이를 View 이름으로 해석하지 않는다. HTTP Response Body에 들어갈 데이터로 처리한다. 개념적으로 다음과 같이 이해할 수 있다.

```text
@RestController

=

@Controller
+
@ResponseBody
```

그리고 Java Object는 JSON 같은 형태로 변환된다.

```text
Java Object
     │
     ▼
HttpMessageConverter
     │
     ▼
JSON
     │
     ▼
HTTP Response
```

지난 글에서 살펴본 REST의 **Representation**이 실제 Spring MVC 안에서는 이런 방식으로 만들어진다. 크게 보면 `@Controller`는 ViewResolver와 View를 거쳐 HTML을 응답하고, `@RestController`는 HttpMessageConverter를 거쳐 JSON을 응답한다.

## HTTP Request 처리 과정

애플리케이션이 실행된 상태에서 다음 요청이 들어왔다고 하자.

```http
GET /api/users/10
```

가장 먼저 요청을 받는 것은 `UserController`가 아니다. Spring MVC 기반 Spring Boot Web Application에서는 기본적으로 **Tomcat**과 같은 Servlet Container가 요청을 받는다.

### Tomcat

Spring Boot Web Application을 실행하면 흔히 다음과 같은 로그를 볼 수 있다.

> Tomcat started on port 8080

Tomcat은 지정된 Port를 열고 Client의 연결을 기다린다.

```text
Client
   │
   │ TCP
   ▼
Tomcat :8080
```

HTTP는 TCP 위에서 전달된다. 따라서 Tomcat은 TCP Connection을 통해 전달된 데이터를 HTTP Protocol에 맞게 해석한다.

```text
TCP Data
   │
   ▼
HTTP Parsing
```

그리고 HTTP Request와 Response를 Java 환경에서 다룰 수 있도록 Servlet API 객체를 준비한다. 대표적인 것이 HttpServletRequest, HttpServletResponse다.

#### HttpServletRequest

다음 HTTP Request를 생각해보자.

```http
GET /api/users/10?detail=true HTTP/1.1
Host: localhost:8080
Authorization: Bearer abc...
```

Request 안에는 여러 정보가 존재한다.

- HTTP Method
- Path
- Query Parameter
- Header
- Cookie
- Body

Tomcat은 HTTP Message를 Parsing해서 Spring이 사용할 수 있는 `HttpServletRequest` 형태로 전달한다.

```text
HTTP Request
     │
     ▼
Tomcat
     │
     ▼
HttpServletRequest
```

즉 이후 Spring MVC가 GET, `/api/users/10`, `detail=true`, Authorization 같은 정보를 Java 환경에서 다룰 수 있게 된다.

#### HttpServletResponse

반대로 Client에게 반환할 HTTP Response를 표현하는 객체가 `HttpServletResponse`다. Response에는 대표적으로 HTTP Status, Header, Body 등이 들어간다. 전체 흐름은 다음과 같다.

```text
Application
     │
     ▼
HttpServletResponse
     │
     ▼
Tomcat
     │
     ▼
HTTP Response
     │
     ▼
Client
```

#### Tomcat은 @GetMapping을 모른다

여기서 중요한 경계가 하나 있다. Tomcat은 TCP, HTTP, Servlet 영역을 담당한다. 하지만 `@GetMapping("/users/{id}")`이라는 Spring MVC Annotation의 의미를 직접 처리하는 것은 아니다. 그래서 Tomcat이 받은 Request는 Spring MVC의 핵심 Servlet에게 전달된다. 바로 **DispatcherServlet**이다.

### DispatcherServlet

`DispatcherServlet`은 Spring MVC의 **Front Controller**다. Front Controller란 여러 Controller 앞에 하나의 공통 진입점을 두는 구조다. 예를 들어 다음 Controller들이 있다고 하자.

- UserController
- OrderController
- ProductController

각 Controller가 Client Request를 직접 받는 것이 아니다. Spring MVC에서는 모든 요청을 먼저 DispatcherServlet이 받는다.

![Client의 요청을 DispatcherServlet이 받아 UserController, OrderController, ProductController로 나누어 보내는 구조](./images/spring-boot-2-mvc-2.svg)

즉 DispatcherServlet은 **Spring MVC의 모든 HTTP Request를 받아 적절한 Controller로 연결해주는 중앙 진입점**이라고 볼 수 있다.

### HandlerMapping

DispatcherServlet이 `GET /api/users/10`을 받은 시점에는 아직 어떤 Controller Method를 실행해야 하는지 모른다. 이를 찾는 역할이 **HandlerMapping**이다.

HandlerMapping은 현재 Request를 처리할 **Handler**를 찾는다. Spring MVC에서 일반적인 Handler는 Controller Method라고 이해하면 된다. 다음 Controller가 있다고 하자.

```java
@RestController
@RequestMapping("/api")
public class UserController {

    @GetMapping("/users/{id}")
    public UserResponse getUser(
            @PathVariable Long id
    ) {
        ...
    }
}
```

Spring 입장에서는 다음 Mapping 관계가 존재한다.

```text
GET /api/users/{id}

        ↓

UserController.getUser()
```

실제 Request가 들어오면 HandlerMapping은 등록된 Mapping 정보를 확인한다.

```text
GET /api/users/10
        │
        ▼
HandlerMapping
        │
        ▼
UserController.getUser(...)
```

대표적으로 `RequestMappingHandlerMapping`이 이러한 역할을 한다. 즉 HandlerMapping의 역할을 한 문장으로 정리하면 **누가 이 Request를 처리할 것인가?**이다.

### HandlerAdapter

Handler를 찾았다고 바로 Controller Method를 실행하는 것은 아니다. DispatcherServlet이 모든 Handler의 구체적인 호출 방법까지 직접 알고 있게 만들면 DispatcherServlet이 너무 많은 구현에 의존하게 된다. 그래서 Handler 실행을 별도의 Adapter에게 맡긴다. 바로 **HandlerAdapter**다.

```text
DispatcherServlet
       │
       │ "누가 처리하지?"
       ▼
HandlerMapping
       │
       │ UserController.getUser()
       ▼
DispatcherServlet
       │
       │ "어떻게 실행하지?"
       ▼
HandlerAdapter
       │
       ▼
Controller Method
```

둘을 비교하면 명확하다.

```text
HandlerMapping
→ 누구를 실행할 것인가?

HandlerAdapter
→ 그 Handler를 어떻게 실행할 것인가?
```

### Controller

Controller는 **HTTP Request와 Application 내부 로직을 연결하는 진입점**이다. 예를 들어 다음과 같은 Controller가 있다고 하자.

```java
@RestController
@RequestMapping("/api")
public class UserController {

    private final UserService userService;

    public UserController(UserService userService) {
        this.userService = userService;
    }

    @GetMapping("/users/{id}")
    public UserResponse getUser(
            @PathVariable Long id
    ) {
        return userService.getUser(id);
    }
}
```

Client가 `GET /api/users/10`을 요청하면 Spring MVC가 이 Request를 위 Method와 연결하고, `getUser(10L)` 형태로 실행할 수 있도록 처리한다. Controller는 결국 HTTP 세계와 Application 내부 사이의 경계라고 볼 수 있다. Controller에서는 주로 다음과 같은 일을 담당한다.

- 요청 URL 연결
- HTTP Method 연결
- Request 데이터 수신
- 입력값 검증
- Service 호출
- Response 반환
- HTTP Status 결정

반대로 실제 비즈니스 규칙이나 DB 접근 로직까지 Controller에 몰아넣는 것은 피하는 것이 좋다.

#### HTTP Request와 Controller Method 연결하기

Controller 안에는 여러 Method가 존재할 수 있다.

```java
@RestController
@RequestMapping("/api")
public class UserController {

    @GetMapping("/users")
    public List<UserResponse> getUsers() {
        ...
    }

    @GetMapping("/users/{id}")
    public UserResponse getUser(
            @PathVariable Long id
    ) {
        ...
    }

    @PostMapping("/users")
    public UserResponse createUser(...) {
        ...
    }
}
```

Spring MVC는 HTTP Method와 URL을 이용해 어떤 Method를 실행할 것인지 구분한다. REST API의 HTTP Method는 Spring에서는 다음 Annotation으로 표현할 수 있다.

```text
GET
→ @GetMapping

POST
→ @PostMapping

PUT
→ @PutMapping

PATCH
→ @PatchMapping

DELETE
→ @DeleteMapping
```

클래스에 `@RequestMapping("/api")`가 붙어 있으므로 위 코드의 `@GetMapping("/users")`은 `GET /api/users`와, `@PostMapping("/users")`는 `POST /api/users`와 연결된다.

지난 글에서 본 것처럼 URI는 Resource를, HTTP Method는 Resource에 대한 행위를 나타낸다. Spring MVC에서는 이 HTTP Method와 URI를 Mapping Annotation으로 코드에 표현하는 것이다.

##### @RequestMapping

`@RequestMapping`은 HTTP Request를 Controller와 연결하는 가장 기본적인 Mapping Annotation이다. 예를 들어 다음 선언은 `@GetMapping("/users")`과 같은 Request를 처리할 수 있다.

```java
@RequestMapping(
    value = "/users",
    method = RequestMethod.GET
)
```

실제로는 앞의 `UserController`처럼 클래스 단위로 공통 Path를 지정할 때도 많이 사용한다. 이 경우 실제 Endpoint는 다음과 같다.

```text
@RequestMapping("/api")
+
@GetMapping("/users")

=

GET /api/users
```

즉 클래스에는 `@RequestMapping("/api")`처럼 공통 영역을, 각 Method에는 `@GetMapping("/users")`처럼 실제 Resource를 지정하는 방식이다.

#### HTTP 데이터와 Parameter Binding

앞의 `getUser(@PathVariable Long id)`를 다시 보자. Client가 실제로 보내는 것은 Java의 `Long` 타입이 아니다. `GET /api/users/10`이라는 HTTP Message 안에 `10`이라는 값이 들어 있을 뿐이다. 그런데 Controller Method가 실행될 때는 `Long id = 10L;`처럼 Java에서 사용할 수 있는 값이 들어온다. 즉 Spring MVC가 HTTP Request의 데이터를 읽어 **Controller Method의 Parameter에 연결해주는 과정**이 필요하다. 이것을 **Parameter Binding**이라고 한다.

```text
HTTP Request

/api/users/10
      │
      ▼
Spring MVC
      │
      ▼
Controller

Long id = 10L
```

개발자는 HTTP Request를 직접 Parsing하지 않고 Annotation을 이용해서 어떤 값을 받을지만 선언하면 된다.

##### @PathVariable

URL Path 자체에 포함된 값을 받는다.

```java
@GetMapping("/users/{id}")
public UserResponse getUser(
        @PathVariable Long id
) {
    ...
}
```

다음 Request가 들어왔다고 하자.

```http
GET /api/users/100
```

Spring은 이를 다음과 같이 연결한다.

```text
/api/users/{id}
        │
        ▼
       100
        │
        ▼
Long id = 100
```

보통 특정 Resource를 식별하는 값에 많이 사용한다.

```text
/users/10

/orders/20

/products/30
```

REST에서 Path를 통해 특정 Resource를 식별했던 것과 자연스럽게 연결된다.

##### @RequestParam

Query Parameter를 받기 위해 사용한다.

```java
@GetMapping("/users")
public List<UserResponse> getUsers(
        @RequestParam String name
) {
    ...
}
```

다음 Request가 들어오면

```http
GET /api/users?name=alice
```

Spring은 이를 다음과 같이 연결한다.

```text
name=alice
     │
     ▼
String name = "alice"
```

Query Parameter는 보통 검색, 필터, 정렬, Paging 같은 조건을 전달하는 데 사용한다. 예를 들어 `GET /api/users?age=20&sort=name`처럼 사용할 수 있다. 필수가 아닌 Parameter에는 `required = false`를 지정하고, 기본값은 `defaultValue`로 지정한다. 기본값을 주면 `required = false`를 따로 적지 않아도 된다.

```java
@RequestParam(defaultValue = "all") String type
```

##### @RequestBody

POST나 PUT처럼 데이터를 전달해야 하는 Request에서는 HTTP Body가 많이 사용된다. 예를 들어 다음과 같은 요청이 들어온다고 하자.

```http
POST /api/users
Content-Type: application/json
```

```json
{
  "name": "Alice",
  "email": "alice@example.com"
}
```

Controller에서는 다음처럼 받을 수 있다.

```java
@PostMapping("/users")
public UserResponse createUser(
        @RequestBody UserCreateRequest request
) {
    ...
}
```

`UserCreateRequest`는 요청 데이터를 담는 record다. Spring은 JSON을 이 Java Object로 변환한다.

```text
HTTP Request Body

{ "name": "Alice", "email": "alice@example.com" }

        │
        ▼

HttpMessageConverter

        │
        ▼

UserCreateRequest
```

따라서 Controller에서는 이미 Java Object가 된 상태로 데이터를 사용할 수 있다.

```java
request.name();
request.email();
```

응답은 반대 방향으로 같은 HttpMessageConverter를 거쳐 Java Object가 JSON으로 바뀐다.

##### 그 밖의 Request 데이터

HTTP Header를 받아야 하는 경우에는 `@RequestHeader`를 사용할 수 있다.

```java
@GetMapping("/users/me")
public UserResponse getMe(
        @RequestHeader("Authorization") String token
) {
    ...
}
```

`Authorization: Bearer abc123`이라는 Header가 `String token`에 전달된다. Cookie 역시 `@CookieValue`를 이용해 받을 수 있다. 즉 Spring MVC가 제공하는 Binding 기능 덕분에 개발자가 매번 다음 작업을 할 필요가 없다.

```text
HttpServletRequest
├─ URL 직접 분석
├─ Query String 직접 분석
├─ Header 직접 분석
└─ Body 직접 Parsing
```

Controller Method에서 **필요한 데이터가 무엇인지 선언하기만 하면 된다.** 대표적인 Binding Annotation을 정리하면 다음과 같다.

| Annotation        | 가져오는 값                      |
| ----------------- | --------------------------- |
| `@PathVariable`   | URL Path                    |
| `@RequestParam`   | Query Parameter             |
| `@RequestBody`    | HTTP Body                   |
| `@RequestHeader`  | HTTP Header                 |
| `@CookieValue`    | Cookie                      |
| `@ModelAttribute` | Query/Form 데이터를 객체에 Binding |

모두 외우기보다는 **HTTP의 어느 부분에서 데이터를 가져오는가?**를 기준으로 이해하는 것이 좋다.

#### Spring의 Controller Method 실행 방법

`userController.getUser(10L);`처럼 Controller Method를 직접 호출하는 코드는 어디에도 없다. HandlerMapping이 찾은 Controller Method 정보를 HandlerAdapter가 받아 Parameter를 준비하고, Java의 **Reflection**으로 실행한다. Reflection은 **실행 중인 Java 프로그램이 클래스나 Method의 정보를 확인하고 동적으로 다룰 수 있도록 제공하는 기능**이다. 개념적인 형태는 다음과 같다.

```java
Method method = ...;

method.invoke(controller, arguments);
```

Reflection은 다음 글에서 IoC와 DI의 내부 동작을 볼 때 다시 다룬다.

## Framework 영역과 개발자 영역

이 흐름을 이해할 때 한 번 더 나누어 보면 좋다. 우리가 직접 구현하는 영역과 Tomcat, Spring MVC가 대신 처리하는 영역이다.

![Servlet Container인 Tomcat 다음에 Spring MVC의 DispatcherServlet, HandlerMapping, HandlerAdapter가 이어지고, Controller, Service, Repository는 개발자 영역이라는 구분](./images/spring-boot-2-mvc-4.svg)

물론 내부적으로는 훨씬 많은 Component들이 동작한다. 하지만 개발자 입장에서 중요한 것은 **Framework가 HTTP Request를 우리가 작성한 Controller Method까지 연결해준다는 것**이다. 그 이후부터 우리가 작성한 Controller, Service, Repository가 Application의 기능을 수행한다.

### Spring MVC를 직접 만든다면?

지금까지의 구조를 보면 Spring MVC가 굉장히 많은 일을 대신하고 있다는 것을 알 수 있다. Socket 연결과 HTTP Parsing은 Tomcat이 맡는다. Spring MVC 없이 Servlet만으로 만든다면 개발자가 그 뒤의 다음 작업들을 직접 구현해야 한다.

- URL과 Method를 비교하기
- 어떤 Controller를 실행할지 찾기
- Request 값을 Method Parameter로 변환하기
- Controller Method 실행하기
- 반환값을 JSON 같은 응답 형식으로 바꾸기

Spring MVC는 이 구조를 Framework 내부에 이미 구현해두고 `@GetMapping("/users/{id}")` 같은 선언만으로 사용할 수 있게 해준다. 따라서 Spring Boot가 편리하다는 것은 내부 과정이 사라졌다는 뜻이 아니라, **Spring MVC가 Servlet 위에서 요청을 Controller Method까지 이어 주는 일을 대신하고 있다는 의미다.**

## Controller, Service, Repository로 나누는 이유

Controller는 Client의 HTTP Request를 Application 내부로 연결하는 계층이다. 그렇다고 실제 업무 로직까지 전부 Controller에 작성하는 것은 좋지 않다. 예를 들어 사용자 정보를 수정하는 API가 있다고 하자.

```java
@PutMapping("/users/{id}")
public UserResponse updateUser(
        @PathVariable Long id,
        @RequestBody UserUpdateRequest request
) {

    // 사용자가 존재하는지 확인
    // 수정 가능한 상태인지 확인
    // 전달받은 데이터 검증
    // 사용자 정보 변경
    // 저장
    // 응답 생성
}
```

기능이 단순할 때는 큰 문제가 없어 보인다. 하지만 Application이 커질수록 Controller가 HTTP 처리, 비즈니스 규칙, 데이터 접근을 모두 담당하게 된다. 그래서 일반적으로 역할을 Controller, Service, Repository로 나눈다.

Controller는 Client와 가까운 계층이고, Service로 들어가는 순간부터는 HTTP보다 **Application이 수행해야 하는 업무 자체**에 집중하게 된다.

### Service

Service는 Application의 **핵심 비즈니스 로직을 담당하는 계층**이다. 예를 들어 주문을 생성한다고 생각해보자. 주문 생성은 단순히 데이터를 한 줄 저장하는 작업만을 의미하지 않는다. 실제로는 다음과 같은 여러 규칙이 존재할 수 있다.

- 사용자가 존재하는가?
- 상품이 존재하는가?
- 현재 주문 가능한 상품인가?
- 재고가 충분한가?
- 구매 가능한 수량인가?
- 주문 정보를 어떻게 구성할 것인가?

이런 규칙들을 판단하고 하나의 업무 흐름으로 구성하는 것이 Service의 역할이다.

```text
Controller

"이 사용자가 상품을 주문하려고 한다."

        │
        ▼

Service

사용자 확인
상품 확인
재고 확인
주문 가능 여부 판단
주문 처리
```

즉 Service에서는 **무엇을 해야 하는가**에 집중한다.

#### Service는 여러 작업을 조합한다

하나의 비즈니스 기능이 하나의 데이터만 사용하는 것은 아니다. 예를 들어 주문 처리에는 User, Product, Order 정보가 모두 필요할 수 있다. Service는 필요한 데이터 접근 객체들을 조합해서 하나의 업무를 완성한다.

![Controller가 부른 Service가 UserRepository, ProductRepository, OrderRepository를 조합해 쓰는 구조](./images/spring-boot-2-mvc-3.svg)

즉 Service는 단순히 **Controller와 Repository 사이에 있으니까 Service**인 것이 아니다. 여러 데이터와 규칙을 조합해 **Application이 실제로 수행해야 하는 업무 단위**를 표현하는 계층이다.

### Repository

Service가 업무를 처리하려면 데이터가 필요하다. 예를 들어 "10번 User가 존재하는가?"를 확인해야 한다고 하자. Service가 직접 SQL까지 작성할 수도 있다.

```sql
SELECT *
FROM users
WHERE id = 10;
```

하지만 이렇게 되면 Service가 비즈니스 규칙과 데이터베이스 접근 방법을 동시에 알아야 한다. 그래서 데이터 접근 역할을 별도의 계층으로 분리한다. 그 계층이 **Repository**다.

```text
Service

"10번 User를 찾아줘."

        │
        ▼

Repository

"어떤 방식으로 데이터를 가져올지는
내가 담당할게."
```

Service는 데이터를 **왜 필요한지**에 집중하고, Repository는 데이터를 **어떻게 가져올지**를 담당한다.

#### Repository의 역할

Repository는 Application과 데이터 저장소 사이의 경계라고 볼 수 있다.

```text
Application
     │
     ▼
Repository
     │
     ▼
Data Source
```

주요 역할은 다음과 같다.

- 데이터 조회
- 데이터 저장
- 데이터 수정
- 데이터 삭제

즉 기본적인 CRUD를 담당한다. 예를 들어 Repository를 다음과 같은 형태로 생각할 수 있다.

```java
public interface UserRepository {

    List<User> findAll();

    Optional<User> findById(Long id);

    User save(User user);

    void deleteById(Long id);
}
```

이 Interface를 구현하는 클래스는 다음과 같은 모양이다.

```java
@Repository
public class UserRepositoryImpl
        implements UserRepository {

    ...
}
```

Spring Data JPA를 사용하면 이 구현 클래스를 직접 작성하지 않는다. 이 내용은 [JPA와 영속성 컨텍스트](/posts/spring-boot-6-jpa/)에서 다룬다.

Service 입장에서는 실제 데이터가 어떤 방법으로 저장되어 있는지보다 `userRepository.findById(id);`처럼 필요한 기능을 사용할 수 있다는 것이 중요하다. 구체적인 데이터 저장 기술은 이후 별도의 영역에서 다룰 수 있다. 이번 글에서는 **Repository가 데이터 접근 책임을 다른 계층으로부터 분리해준다.** 정도로 이해하면 충분하다.

### Controller가 Repository를 바로 호출하지 않는 이유

Controller에서 Repository로 바로 호출하면 더 간단하지 않을까? 기술적으로는 가능하다. 단순히 모든 사용자를 조회하는 정도라면 Controller → Repository만으로도 동작할 수 있다. 문제는 Application이 커졌을 때다. 예를 들어 회원 가입 기능에서 이메일 중복 확인, 닉네임 중복 확인, 회원 생성, 초기 권한 설정, 가입 이력 생성이라는 작업이 필요하다고 하자. 이를 Controller가 직접 처리하면 다음과 같이 Controller가 HTTP뿐만 아니라 비즈니스 로직까지 모두 알게 된다.

```text
Controller

├─ UserRepository 호출
├─ RoleRepository 호출
├─ HistoryRepository 호출
├─ 중복 검사
├─ 회원 생성 규칙
└─ 응답 처리
```

반대로 Service를 사이에 두면 다음과 같이 역할을 분리할 수 있다.

```text
Controller

"회원 가입 요청이 들어왔다."
        │
        ▼
Service

"회원 가입 업무를 처리한다."
        │
        ├─ UserRepository
        ├─ RoleRepository
        └─ HistoryRepository
```

Controller는 여전히 HTTP에 집중하고, Service는 회원 가입이라는 업무에 집중한다.

### 계층별 역할 분리

결국 Controller, Service, Repository를 나누는 핵심은 **역할 분리**다. 각 계층이 자신의 책임에 집중하게 만드는 것이다.

- **Controller**: HTTP를 이해한다. Application의 업무를 직접 구현하지 않는다.
- **Service**: Application의 업무를 이해한다. HTTP나 데이터 저장 방법에는 최대한 의존하지 않는다.
- **Repository**: 데이터 접근을 이해한다. HTTP 요청 처리나 비즈니스 규칙을 담당하지 않는다.

이를 그림으로 보면 더 명확하다.

```text
Client
HTTP 영역
  ▼
Controller
HTTP 영역
  ▼
Service
Application 영역
  ▼
Repository
Data Access 영역
  ▼
DB
Data Access 영역
```

따라서 어느 한 영역이 바뀌더라도 다른 영역에 미치는 영향을 줄일 수 있다. 예를 들어 HTTP API 형식이 변경되어도 Service의 핵심 업무 로직은 그대로 유지할 수 있고, 데이터 저장 방식이 변경되어도 Controller가 직접 영향을 받을 필요는 없다.

### 사용자 조회 코드로 보는 세 계층

앞에서 본 `UserController`는 `userService.getUser(id)`로 `UserService`에게 실제 작업을 요청한다. Service는 필요한 데이터를 Repository에게 요청한다.

```java
@Service
public class UserService {

    private final UserRepository userRepository;

    public UserService(
            UserRepository userRepository
    ) {
        this.userRepository = userRepository;
    }

    public UserResponse getUser(Long id) {
        User user = userRepository.findById(id)
                .orElseThrow(UserNotFoundException::new);

        return new UserResponse(
                user.getId(),
                user.getName(),
                user.getEmail()
        );
    }
}
```

```java
@ResponseStatus(HttpStatus.NOT_FOUND)
public class UserNotFoundException
        extends RuntimeException {
}
```

Entity인 `User`를 그대로 반환하지 않고 `UserResponse`로 바꾼다. User가 없으면 `UserNotFoundException`이 발생하고, Spring MVC는 `@ResponseStatus`를 보고 `404 Not Found`로 응답한다. `null`을 그대로 반환하면 없는 User를 조회해도 `200 OK`가 나간다.

흐름은 다음과 같다.

```text
Controller

"10번 User 조회"
       │
       ▼
Service

"User 조회 업무 처리"
       │
       ▼
Repository

"10번 데이터를 가져온다."
```

## 정리

Tomcat이 받은 HTTP Request는 DispatcherServlet으로 전달된다. HandlerMapping이 요청을 처리할 Controller Method를 찾고, HandlerAdapter가 그 Method를 실행한다.

그런데 우리는 `UserController`도 직접 만들지 않았고, `UserService`도 직접 만들지 않았다. 그럼에도 두 객체는 생성되어 있고 서로 연결되어 있다. 이 객체의 생성과 연결에 대한 제어권을 누가 가지고 있는지는 다음 글에서 **IoC와 DI**로 살펴본다.
