---
title: "Spring Boot 백엔드 이해하기 2 - Spring MVC와 요청 처리 흐름"
date: 2026-08-15T01:08:07.539+09:00
series: spring-boot
description: "Bean과 Component Scan, 그리고 HTTP 요청이 Controller에 도달하기까지의 과정."
---

지난 글에서는 REST API를 통해 클라이언트와 서버가 어떤 방식으로 통신하는지 살펴봤다.

이번에는 한 단계 안쪽으로 들어가 보자.

클라이언트가 다음과 같은 요청을 보냈다고 하자.

```http
GET /api/users/10
```

Spring Boot에서는 보통 이런 코드를 작성한다.

```java
@GetMapping("/users/{id}")
public UserResponse getUser(@PathVariable Long id) {
    return userService.getUser(id);
}
```

코드만 보면 자연스럽다.

하지만 조금만 생각해보면 이상하다.

브라우저는 Java의 `getUser()`라는 메서드를 모른다.

Tomcat도 우리가 만든

```java
@GetMapping("/users/{id}")
```

이라는 Spring Annotation의 의미를 직접 알고 있는 것은 아니다.

그런데 어떻게

```text
GET /api/users/10
```

이라는 **HTTP Request**가

```java
getUser(10L)
```

이라는 **Java Method 호출**로 연결되는 걸까?

이 과정의 중심에 **Spring MVC**가 있다.

Spring Boot 백엔드 전체 흐름을 먼저 보면 다음과 같다.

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
  │      "어느 Controller Method가 처리하지?"
  │
  ├─ HandlerAdapter
  │      "이 Method를 어떻게 실행하지?"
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

---

## 요청이 들어오기 전에

HTTP Request가 들어오는 순간 갑자기 `UserController`와 `UserService` 객체가 만들어지는 것은 아니다.

Spring Boot 애플리케이션이 시작될 때 Spring은 먼저 자신이 사용할 객체들을 찾아 생성하고 관리할 준비를 한다.

여기서 먼저 알아야 하는 개념이 **Bean**이다.

---

## Bean이란?

일반적인 Java에서는 필요한 객체를 개발자가 직접 만든다.

```java
UserService userService = new UserService();
```

즉 객체의

```text
생성
사용
관리
```

를 개발자가 직접 담당한다.

Spring에서는 조금 다르다.

```java
@Service
public class UserService {
}
```

이처럼 Spring이 관리 대상으로 인식한 객체는 개발자가 직접 `new` 하지 않아도 Spring이 생성하고 관리할 수 있다.

이렇게

> **Spring IoC Container가 생성하고 관리하는 객체를 Bean이라고 한다.**

간단하게 비교하면 다음과 같다.

```text
일반 Java

개발자
  │
  │ new
  ▼
UserService


Spring

Spring IoC Container
  │
  │ 생성 및 관리
  ▼
UserService Bean
```

Spring이 Bean을 관리한다는 것은 단순히 객체를 하나 만들어 보관한다는 의미만은 아니다.

필요한 객체끼리 연결할 수도 있다.

예를 들어 다음 Controller가 있다고 하자.

```java
@RestController
public class UserController {

    private final UserService userService;

    public UserController(UserService userService) {
        this.userService = userService;
    }
}
```

우리는 다음과 같은 코드를 직접 작성하지 않았다.

```java
UserService userService = new UserService();
UserController controller = new UserController(userService);
```

대신 Spring이 관리하고 있는 `UserService Bean`을 `UserController`가 필요로 하는 위치에 연결해준다.

```text
Spring IoC Container

┌────────────────────────────┐
│                            │
│  UserService Bean          │
│         │                  │
│         │ 주입             │
│         ▼                  │
│  UserController Bean       │
│                            │
└────────────────────────────┘
```

이러한 의존성 연결이 이후 살펴볼 **DI(Dependency Injection)**다.

지금은 일단

```text
Bean
=
Spring이 생성하고 관리하는 객체
```

정도로 잡으면 충분하다.

그렇다면 새로운 질문이 생긴다.

> Spring은 우리가 작성한 수많은 클래스 중에서 무엇을 Bean으로 만들어야 하는지 어떻게 알아낼까?

정답은 **Component Scan**이다.

---

## Component Scan

Component Scan은 Spring이 지정된 Package를 탐색하면서 **Bean으로 관리해야 할 클래스들을 자동으로 찾는 기능**이다.

대표적으로 다음 Annotation들이 대상이 된다.

```text
@Component
@Controller
@RestController
@Service
@Repository
@Configuration
```

예를 들어 다음 클래스가 있다고 하자.

```java
@Service
public class UserService {
}
```

Spring은 애플리케이션을 시작하면서 Package를 탐색하다가 `@Service`가 붙은 클래스를 발견한다.

```text
Package 탐색
      │
      ▼
@Service 발견
      │
      ▼
UserService를 Bean 대상으로 인식
      │
      ▼
Spring IoC Container에서 관리
```

즉 Component Scan을 한 문장으로 정리하면

> **개발자가 작성한 클래스 중 Spring이 관리해야 하는 대상을 찾아 Bean으로 등록하기 위한 기능**

이라고 볼 수 있다.

---

### @SpringBootApplication

Spring Boot 프로젝트의 시작 클래스에는 보통 다음 Annotation이 붙어 있다.

```java
@SpringBootApplication
public class MyappApplication {

    public static void main(String[] args) {
        SpringApplication.run(MyappApplication.class, args);
    }
}
```

`@SpringBootApplication`은 Spring Boot 실행에 필요한 여러 기능을 묶은 Meta Annotation이다.

큰 틀에서 보면 다음 역할들이 포함되어 있다.

```text
@SpringBootApplication
        │
        ├─ @Configuration
        │
        ├─ @EnableAutoConfiguration
        │
        └─ @ComponentScan
```

#### @Configuration

Spring 설정 정보를 정의하는 클래스임을 나타낸다.

Java 코드 기반으로 Bean을 구성할 수 있다.

#### @EnableAutoConfiguration

프로젝트에 포함된 Library와 환경을 기반으로 필요한 Spring 설정을 자동으로 구성한다.

예를 들어 Spring Web 관련 Dependency가 있다면 Web Application을 실행하기 위한 여러 설정을 Spring Boot가 자동으로 준비한다.

#### @ComponentScan

개발자가 작성한 Spring Component를 탐색하고 Bean 대상으로 등록한다.

---

### Component Scan의 범위

Component Scan은 기본적으로

```java
@SpringBootApplication
```

이 선언된 클래스의 Package를 기준으로 **하위 Package 전체**를 탐색한다.

다음과 같은 구조를 생각해보자.

```text
com.sk.skala.myapp
│
├─ MyappApplication.java
│
├─ controller
│   └─ UserController.java
│
├─ service
│   └─ UserService.java
│
└─ repository
    └─ UserRepository.java
```

`MyappApplication`이

```text
com.sk.skala.myapp
```

에 있으므로

```text
controller
service
repository
```

도 모두 탐색 범위에 포함된다.

따라서 각각의

```text
@RestController
@Service
@Repository
```

등을 Spring이 찾아낼 수 있다.

반대로 Component Scan 범위 밖에 클래스를 만들어버리면 Annotation을 붙여도 자동 등록되지 않을 수 있다.

필요한 경우 범위를 직접 지정할 수도 있다.

```java
@SpringBootApplication(
    scanBasePackages = {
        "com.skala.stock",
        "com.sk.common"
    }
)
public class StockApiApplication {
}
```

Spring Boot 프로젝트에서 Application 클래스를 보통 상위 Package에 두는 이유 중 하나가 바로 Component Scan 때문이다.

---

## Spring MVC

필요한 Bean들이 준비됐으니 이제 HTTP Request가 들어왔을 때의 흐름을 살펴보자.

먼저 MVC는

> **Model - View - Controller**

의 약자다.

Spring만의 개념은 아니며 각 역할을 분리하기 위한 전통적인 Architecture Pattern이다.

기본 구조는 다음과 같다.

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

Spring은 이 MVC 구조를 Web Application 개발에 맞게 Framework로 구현한 것이 **Spring MVC**다.

---

### 전통적인 Spring MVC

전통적인 MVC Web Application에서는 서버가 HTML까지 만들어 반환하는 경우가 많았다.

예를 들어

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

여기서

```java
return "users";
```

는 단순한 문자열 응답이 아니다.

Spring은 이를 View 이름으로 해석한다.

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

즉 Controller가 데이터를 준비하고 ViewResolver가 적절한 View를 찾아 HTML을 만들어 응답하는 구조다.

---

### REST API 기반 Spring MVC

하지만 Spring Boot로 REST API 서버를 만들 때는 일반적으로 HTML을 반환하지 않는다.

```java
@RestController
public class UserController {

    @GetMapping("/users/1")
    public User getUser() {
        return user;
    }
}
```

`User` 객체를 반환하면 Spring은 이를 View 이름으로 해석하지 않는다.

HTTP Response Body에 들어갈 데이터로 처리한다.

개념적으로

```text
@RestController

=

@Controller
+
@ResponseBody
```

로 이해할 수 있다.

그리고 Java Object는 JSON 같은 형태로 변환된다.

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

지난 글에서 살펴본 REST의 **Representation**이 실제 Spring MVC 안에서는 이런 방식으로 만들어진다.

따라서 크게 보면

```text
@Controller
     │
     ▼
ViewResolver
     │
     ▼
HTML
```

과

```text
@RestController
     │
     ▼
HTTPMessageConverter
     │
     ▼
JSON
```

의 차이라고 볼 수 있다.

---

## HTTP Request 처리과정

애플리케이션이 실행된 상태에서 다음 요청이 들어왔다고 하자.

```http
GET /api/users/10
```

가장 먼저 요청을 받는 것은 `UserController`가 아니다.

Spring MVC 기반 Spring Boot Web Application에서는 기본적으로 **Tomcat**과 같은 Servlet Container가 요청을 받는다.

---

### Tomcat

Spring Boot Web Application을 실행하면 흔히 다음과 같은 로그를 볼 수 있다.

```text
Tomcat started on port 8080
```

Tomcat은 지정된 Port를 열고 Client의 연결을 기다린다.

```text
Client
   │
   │ TCP
   ▼
Tomcat :8080
```

HTTP는 TCP 위에서 전달된다.

따라서 Tomcat은 TCP Connection을 통해 전달된 데이터를 HTTP Protocol에 맞게 해석한다.

```text
TCP Data
   │
   ▼
HTTP Parsing
```

그리고 HTTP Request와 Response를 Java 환경에서 다룰 수 있도록 Servlet API 객체를 준비한다.

대표적인 것이

```text
HttpServletRequest
HttpServletResponse
```

다.

---

#### HttpServletRequest

다음 HTTP Request를 생각해보자.

```http
GET /api/users/10?detail=true HTTP/1.1
Host: localhost:8080
Authorization: Bearer abc...
```

Request 안에는 여러 정보가 존재한다.

```text
HTTP Method
Path
Query Parameter
Header
Cookie
Body
```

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

즉 이후 Spring MVC가

```text
GET
/api/users/10
detail=true
Authorization
```

같은 정보를 Java 환경에서 다룰 수 있게 된다.

---

#### HttpServletResponse

반대로 Client에게 반환할 HTTP Response를 표현하는 객체가 `HttpServletResponse`다.

Response에는 대표적으로

```text
HTTP Status
Header
Body
```

등이 들어간다.

전체 흐름은 다음과 같다.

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

---

#### Tomcat은 @GetMapping을 모른다

여기서 중요한 경계가 하나 있다.

Tomcat은

```text
TCP
HTTP
Servlet
```

영역을 담당한다.

하지만

```java
@GetMapping("/users/{id}")
```

이라는 Spring MVC Annotation의 의미를 직접 처리하는 것은 아니다.

그래서 Tomcat이 받은 Request는 Spring MVC의 핵심 Servlet에게 전달된다.

바로 **DispatcherServlet**이다.

---

### DispatcherServlet

`DispatcherServlet`은 Spring MVC의 **Front Controller**다.

Front Controller란 여러 Controller 앞에 하나의 공통 진입점을 두는 구조다.

예를 들어 다음 Controller들이 있다고 하자.

```text
UserController
OrderController
ProductController
```

각 Controller가 Client Request를 직접 받는 것이 아니다.

Spring MVC에서는 모든 요청을 먼저 DispatcherServlet이 받는다.

```text
                    ┌─ UserController
                    │
Client ──▶ DispatcherServlet ─── OrderController
                    │
                    └─ ProductController
```

즉 DispatcherServlet은

> **Spring MVC의 모든 HTTP Request를 받아 적절한 Controller로 연결해주는 중앙 진입점**

이라고 볼 수 있다.

현재까지 흐름은 다음과 같다.

```text
Client
  │
  │ HTTP Request
  ▼
Tomcat
  │
  ├─ TCP 처리
  ├─ HTTP Parsing
  ├─ HttpServletRequest
  └─ HttpServletResponse
  │
  ▼
DispatcherServlet
```

그런데 DispatcherServlet이 다음 Request를 받았다고 하자.

```http
GET /api/users/10
```

아직 어떤 Controller Method를 실행해야 하는지는 모른다.

이를 찾는 역할이 **HandlerMapping**이다.

---

### HandlerMapping

HandlerMapping은 현재 Request를 처리할 **Handler**를 찾는다.

Spring MVC에서 일반적인 Handler는 Controller Method라고 이해하면 된다.

다음 Controller가 있다고 하자.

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

대표적으로 `RequestMappingHandlerMapping`이 이러한 역할을 한다.

즉 HandlerMapping의 역할을 한 문장으로 정리하면

> **누가 이 Request를 처리할 것인가?**

이다.

---

### HandlerAdapter

Handler를 찾았다고 바로 Controller Method를 실행하는 것은 아니다.

DispatcherServlet이 모든 Handler의 구체적인 호출 방법까지 직접 알고 있게 만들면 DispatcherServlet이 너무 많은 구현에 의존하게 된다.

그래서 Handler 실행을 별도의 Adapter에게 맡긴다.

바로 **HandlerAdapter**다.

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

간단하게는

```text
Mapping
→ 찾기

Adapter
→ 실행 연결
```

이라고 기억할 수 있다.

---

### 이제 Controller로

HandlerMapping이 요청을 처리할 Controller Method를 찾았고, HandlerAdapter가 해당 Handler를 실행할 준비를 했다.

지금까지의 흐름을 다시 보면 다음과 같다.

```text
GET /api/users/10
        │
        ▼
Tomcat
        │
        ▼
DispatcherServlet
        │
        ▼
HandlerMapping
        │
        │ 어떤 Method?
        ▼
UserController.getUser()
        │
        ▼
HandlerAdapter
        │
        │ Method 실행
        ▼
Controller
```

이제 드디어 우리가 직접 작성한 코드가 실행되는 영역으로 들어온다.

---

### Controller

Controller는 **HTTP Request와 Application 내부 로직을 연결하는 진입점**이다.

예를 들어 다음과 같은 Controller가 있다고 하자.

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

Client가

```http
GET /api/users/10
```

을 요청하면 Spring MVC가 이 Request를 위 Method와 연결하고,

```java
getUser(10L)
```

형태로 실행할 수 있도록 처리한다.

Controller는 결국

```text
HTTP 세계
   │
   ▼
Controller
   │
   ▼
Application 내부
```

사이의 경계라고 볼 수 있다.

Controller에서는 주로 다음과 같은 일을 담당한다.

```text
요청 URL 연결
HTTP Method 연결
Request 데이터 수신
입력값 검증
Service 호출
Response 반환
HTTP Status 결정
```

반대로 실제 비즈니스 규칙이나 DB 접근 로직까지 Controller에 몰아넣는 것은 피하는 것이 좋다.

```text
Controller
→ HTTP 요청 / 응답

Service
→ 비즈니스 로직

Repository
→ 데이터 접근
```

처럼 각 계층의 책임을 나누는 것이 기본적인 구조다.

---

#### @RestController

REST API를 만들 때 가장 흔하게 사용하는 것이 `@RestController`다.

```java
@RestController
public class UserController {
}
```

개념적으로는

```text
@RestController

=

@Controller
+
@ResponseBody
```

라고 이해할 수 있다.

`@Controller`가 기본적으로 View를 찾는 MVC Controller라면,

`@ResponseBody`가 붙은 반환값은 View 이름으로 해석하지 않고 **HTTP Response Body에 작성할 데이터**로 처리한다.

따라서

```java
@GetMapping("/users/10")
public UserResponse getUser() {
    return response;
}
```

처럼 Java Object를 반환하면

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
HTTP Response Body
```

형태로 변환된다.

즉 REST API에서 Controller의 반환 객체가 지난 글에서 살펴본 **Representation**으로 변환되는 지점이다.

---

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
    public UserResponse getUser(Long id) {
        ...
    }

    @PostMapping("/users")
    public UserResponse createUser(...) {
        ...
    }
}
```

Spring MVC는 HTTP Method와 URL을 이용해 어떤 Method를 실행할 것인지 구분한다.

REST API의 HTTP Method는 Spring에서는 다음 Annotation으로 표현할 수 있다.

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

예를 들어

```java
@GetMapping("/users")
```

은

```http
GET /users
```

와 연결된다.

```java
@PostMapping("/users")
```

은

```http
POST /users
```

와 연결된다.

지난 글에서 REST를 다음처럼 정리했다.

```text
URI
→ Resource

HTTP Method
→ Resource에 대한 행위
```

Spring MVC에서는 이 HTTP Method와 URI를 Mapping Annotation으로 코드에 표현하는 것이다.

---

##### @RequestMapping

`@RequestMapping`은 HTTP Request를 Controller와 연결하는 가장 기본적인 Mapping Annotation이다.

예를 들어

```java
@RequestMapping(
    value = "/users",
    method = RequestMethod.GET
)
```

은

```java
@GetMapping("/users")
```

과 같은 Request를 처리할 수 있다.

실제로는 클래스 단위로 공통 Path를 지정할 때도 많이 사용한다.

```java
@RestController
@RequestMapping("/api")
public class UserController {

    @GetMapping("/users")
    public List<UserResponse> getUsers() {
        ...
    }
}
```

이 경우 실제 Endpoint는

```text
@RequestMapping("/api")
+
@GetMapping("/users")

=

GET /api/users
```

가 된다.

즉 클래스에는 공통 영역을,

```java
@RequestMapping("/api")
```

각 Method에는 실제 Resource를

```java
@GetMapping("/users")
```

지정하는 방식이다.

---

#### HTTP 데이터를 Java Parameter로 어떻게 받을까?

여기서 다음 코드를 다시 보자.

```java
@GetMapping("/users/{id}")
public UserResponse getUser(
        @PathVariable Long id
) {
    return userService.getUser(id);
}
```

Client가 실제로 보내는 것은 Java의 `Long` 타입이 아니다.

```http
GET /api/users/10
```

단지 HTTP Message 안에 `10`이라는 값이 들어 있을 뿐이다.

그런데 Controller Method가 실행될 때는

```java
Long id = 10L;
```

처럼 Java에서 사용할 수 있는 값이 들어온다.

즉 Spring MVC가 HTTP Request의 데이터를 읽어 **Controller Method의 Parameter에 연결해주는 과정**이 필요하다.

이것을 **Parameter Binding**이라고 한다.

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

---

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
GET /users/100
```

Spring은

```text
/users/{id}
        │
        ▼
       100
        │
        ▼
Long id = 100
```

으로 연결한다.

보통 특정 Resource를 식별하는 값에 많이 사용한다.

```text
/users/10

/orders/20

/products/30
```

REST에서 Path를 통해 특정 Resource를 식별했던 것과 자연스럽게 연결된다.

---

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
GET /users?name=alice
```

Spring이

```text
name=alice
     │
     ▼
String name = "alice"
```

로 연결한다.

Query Parameter는 보통

```text
검색
필터
정렬
Paging
```

같은 조건을 전달하는 데 사용한다.

예를 들어

```http
GET /users?age=20&sort=name
```

처럼 사용할 수 있다.

필수가 아닌 Parameter나 기본값도 지정할 수 있다.

```java
@RequestParam(
    required = false,
    defaultValue = "all"
)
String type
```

---

##### @RequestBody

POST나 PUT처럼 데이터를 전달해야 하는 Request에서는 HTTP Body가 많이 사용된다.

예를 들어 다음과 같은 요청이 들어온다고 하자.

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

Controller에서는 다음처럼 받을 수 있다.

```java
@PostMapping("/users")
public UserResponse createUser(
        @RequestBody CreateUserRequest request
) {
    ...
}
```

Spring은 JSON을 Java Object로 변환한다.

```text
HTTP Request Body

{
  "name": "Alice",
  "email": "alice@example.com"
}

        │
        ▼

HTTPMessageConverter

        │
        ▼

CreateUserRequest
```

따라서 Controller에서는 이미 Java Object가 된 상태로 데이터를 사용할 수 있다.

```java
request.getName();
request.getEmail();
```

Request와 Response를 함께 보면 구조가 대칭적이다.

```text
Request

JSON
 │
 ▼
HTTPMessageConverter
 │
 ▼
Java Object
```

```text
Response

Java Object
 │
 ▼
HTTPMessageConverter
 │
 ▼
JSON
```

---

##### 그 밖의 Request 데이터

HTTP Header를 받아야 하는 경우에는

```java
@RequestHeader
```

를 사용할 수 있다.

```java
@GetMapping("/users/me")
public UserResponse getMe(
        @RequestHeader("Authorization") String token
) {
    ...
}
```

```http
Authorization: Bearer abc123
```

이라는 Header가

```java
String token
```

에 전달된다.

Cookie 역시

```java
@CookieValue
```

를 이용해 받을 수 있다.

즉 Spring MVC가 제공하는 Binding 기능 덕분에 개발자가 매번

```text
HttpServletRequest

→ URL 직접 분석
→ Query String 직접 분석
→ Header 직접 분석
→ Body 직접 Parsing
```

할 필요가 없다.

Controller Method에서 **필요한 데이터가 무엇인지 선언하기만 하면 된다.**

대표적인 Binding Annotation을 정리하면 다음과 같다.

| Annotation        | 가져오는 값                      |
| ----------------- | --------------------------- |
| `@PathVariable`   | URL Path                    |
| `@RequestParam`   | Query Parameter             |
| `@RequestBody`    | HTTP Body                   |
| `@RequestHeader`  | HTTP Header                 |
| `@CookieValue`    | Cookie                      |
| `@ModelAttribute` | Query/Form 데이터를 객체에 Binding |

모두 외우기보다는

```text
HTTP의 어느 부분에서 데이터를 가져오는가?
```

를 기준으로 이해하는 것이 좋다.

---

#### Spring의 Controller Method 실행 방법

여기까지 오면 한 가지 질문이 남는다.

우리는 코드 어디에서도 다음과 같이 직접 Controller Method를 호출하지 않았다.

```java
userController.getUser(10L);
```

그런데 Spring은 Request가 들어오면 적절한 Controller와 Method를 찾아 실제로 실행한다.

이 과정에서 Java의 **Reflection**이라는 기능이 활용된다.

개발자는 본인이 짠 코드에 대해서 어디서 뭘 사용해야하는지 파악하고 있지만,
스프링은 그런걸 모르기에, 해당 정보를 인지할 수 있게 해주는 작업이 **Reflection**이다.

Reflection은 간단하게 말하면

> **실행 중인 Java 프로그램이 클래스나 메서드의 정보를 확인하고 동적으로 다룰 수 있도록 제공하는 기능**

이다.

일반적으로 Java Method는 코드에 직접 작성해서 호출한다.

```java
userController.getUser(10L);
```

Reflection을 이용하면 실행 중에 Method 정보를 가져와 호출할 수도 있다.

개념적인 형태는 다음과 같다.

```java
Method method = ...;

method.invoke(controller, arguments);
```

Spring MVC 역시 미리 파악해둔 Controller와 Method 정보를 이용해 적절한 Method를 실행한다.

```text
HTTP Request
      │
      ▼
HandlerMapping
      │
      ▼
Controller Method 정보
      │
      ▼
HandlerAdapter
      │
      ├─ Parameter 준비
      │
      └─ Method 실행
      │
      ▼
Controller
```

여기서 Reflection의 내부 동작까지 알지 못하더라도,

Spring MVC 관점에서

> **Spring이 실행 시점에 Controller Method 정보를 알고 있기 때문에 Request에 맞는 Method를 직접 호출할 수 있다.**

정도로 이해해도 충분하다.

Reflection은 이후 Spring의 Annotation, IoC, DI 등의 내부 동작을 이해할 때 다시 등장한다.

---

### Controller에서 Service로

Controller는 Client의 HTTP Request를 Application 내부로 연결하는 계층이다.

그렇다고 실제 업무 로직까지 전부 Controller에 작성하는 것은 좋지 않다.

예를 들어 사용자 정보를 수정하는 API가 있다고 하자.

```java
@PutMapping("/users/{id}")
public UserResponse updateUser(
        @PathVariable Long id,
        @RequestBody UpdateUserRequest request
) {

    // 사용자가 존재하는지 확인
    // 수정 가능한 상태인지 확인
    // 전달받은 데이터 검증
    // 사용자 정보 변경
    // 저장
    // 응답 생성
}
```

기능이 단순할 때는 큰 문제가 없어 보인다.

하지만 Application이 커질수록 Controller가

```text
HTTP 처리
+
비즈니스 규칙
+
데이터 접근
```

을 모두 담당하게 된다.

그래서 일반적으로 역할을 다음과 같이 나눈다.

```text
Controller
→ HTTP 요청과 응답 처리

Service
→ 비즈니스 로직 처리

Repository
→ 데이터 접근
```

구조로 보면 다음과 같다.

```text
Client
   │
   │ HTTP
   ▼
Controller
   │
   │ Method 호출
   ▼
Service
   │
   │ 데이터 요청
   ▼
Repository
   │
   ▼
DB
```

Controller는 Client와 가까운 계층이고,

Service로 들어가는 순간부터는 HTTP보다 **Application이 수행해야 하는 업무 자체**에 집중하게 된다.

---

### Service

Service는 Application의 **핵심 비즈니스 로직을 담당하는 계층**이다.

예를 들어 주문을 생성한다고 생각해보자.

주문 생성은 단순히 데이터를 한 줄 저장하는 작업만을 의미하지 않는다.

실제로는 다음과 같은 여러 규칙이 존재할 수 있다.

```text
사용자가 존재하는가?

상품이 존재하는가?

현재 주문 가능한 상품인가?

재고가 충분한가?

구매 가능한 수량인가?

주문 정보를 어떻게 구성할 것인가?
```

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

즉 Service에서는

> **무엇을 해야 하는가**

에 집중한다.

---

#### Service는 여러 작업을 조합한다

하나의 비즈니스 기능이 하나의 데이터만 사용하는 것은 아니다.

예를 들어 주문 처리에는

```text
User
Product
Order
```

정보가 모두 필요할 수 있다.

Service는 필요한 데이터 접근 객체들을 조합해서 하나의 업무를 완성한다.

```text
                  ┌─ UserRepository
                  │
Controller ──▶ Service ──┼─ ProductRepository
                  │
                  └─ OrderRepository
```

즉 Service는 단순히

```text
Controller와 Repository 사이에 있으니까 Service
```

인 것이 아니다.

여러 데이터와 규칙을 조합해 **Application이 실제로 수행해야 하는 업무 단위**를 표현하는 계층이다.

---

### Repository

Service가 업무를 처리하려면 데이터가 필요하다.

예를 들어

```text
"10번 User가 존재하는가?"
```

를 확인해야 한다고 하자.

Service가 직접 SQL까지 작성할 수도 있다.

```sql
SELECT *
FROM users
WHERE id = 10;
```

하지만 이렇게 되면 Service가

```text
비즈니스 규칙
+
데이터베이스 접근 방법
```

을 동시에 알아야 한다.

그래서 데이터 접근 역할을 별도의 계층으로 분리한다.

그 계층이 **Repository**다.

```text
Service

"10번 User를 찾아줘."

        │
        ▼

Repository

"어떤 방식으로 데이터를 가져올지는
내가 담당할게."
```

Service는 데이터를 **왜 필요한지**에 집중하고,

Repository는 데이터를 **어떻게 가져올지**를 담당한다.

---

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

```text
데이터 조회
데이터 저장
데이터 수정
데이터 삭제
```

즉 기본적인 CRUD를 담당한다.

예를 들어 Repository를 다음과 같은 형태로 생각할 수 있다.

```java
public interface UserRepository {

    List<User> findAll();

    Optional<User> findById(Long id);

    User save(User user);

    void deleteById(Long id);
}
```

Service 입장에서는 실제 데이터가 어떤 방법으로 저장되어 있는지보다

```java
userRepository.findById(id);
```

처럼 필요한 기능을 사용할 수 있다는 것이 중요하다.

구체적인 데이터 저장 기술은 이후 별도의 영역에서 다룰 수 있다.

이번 글에서는

> **Repository가 데이터 접근 책임을 다른 계층으로부터 분리해준다.**

정도로 이해하면 충분하다.

---

#### 왜 Controller가 Repository를 바로 호출하지 않을까?

그렇다면 이런 의문이 생길 수 있다.

```text
Controller
    │
    ▼
Repository
```

로 바로 호출하면 더 간단하지 않을까?

기술적으로는 가능하다.

단순히 모든 사용자를 조회하는 정도라면

```text
Controller
→ Repository
```

만으로도 동작할 수 있다.

문제는 Application이 커졌을 때다.

예를 들어 회원 가입 기능에서

```text
이메일 중복 확인
닉네임 중복 확인
회원 생성
초기 권한 설정
가입 이력 생성
```

이라는 작업이 필요하다고 하자.

이를 Controller가 직접 처리하면

```text
Controller

├─ UserRepository 호출
├─ RoleRepository 호출
├─ HistoryRepository 호출
├─ 중복 검사
├─ 회원 생성 규칙
└─ 응답 처리
```

처럼 Controller가 HTTP뿐만 아니라 비즈니스 로직까지 모두 알게 된다.

반대로 Service를 사이에 두면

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

로 역할을 분리할 수 있다.

Controller는 여전히 HTTP에 집중하고,

Service는 회원 가입이라는 업무에 집중한다.

---

### 계층을 분리하는 이유

결국 Controller, Service, Repository를 나누는 핵심은 **역할 분리**다.

```text
Controller

HTTP를 이해한다.
Application의 업무를 직접 구현하지 않는다.


Service

Application의 업무를 이해한다.
HTTP나 데이터 저장 방법에는 최대한 의존하지 않는다.


Repository

데이터 접근을 이해한다.
HTTP 요청 처리나 비즈니스 규칙을 담당하지 않는다.
```

각 계층이 자신의 책임에 집중하게 만드는 것이다.

이를 그림으로 보면 더 명확하다.

```text
HTTP 영역

Client
   │
   ▼
Controller
────────────────────
Application 영역

Service
────────────────────
Data Access 영역

Repository
   │
   ▼
DB
```

따라서 어느 한 영역이 바뀌더라도 다른 영역에 미치는 영향을 줄일 수 있다.

예를 들어 HTTP API 형식이 변경되어도 Service의 핵심 업무 로직은 그대로 유지할 수 있고,

데이터 저장 방식이 변경되어도 Controller가 직접 영향을 받을 필요는 없다.

---

### 연결 예시코드

실제 코드는 다음처럼 작성할 수 있다.

```java
@RestController
@RequestMapping("/api")
public class UserController {

    private final UserService userService;

    public UserController(UserService userService) {
        this.userService = userService;
    }

    @GetMapping("/users/{id}")
    public User getUser(
            @PathVariable Long id
    ) {
        return userService.getUserById(id)
                .orElse(null);
    }
}
```

Controller는 `UserService`에게 실제 작업을 요청한다.

```text
GET /api/users/10
        │
        ▼
UserController
        │
        │ getUserById(10)
        ▼
UserService
```

Service는 필요한 데이터를 Repository에게 요청한다.

```java
@Service
public class UserService {

    private final UserRepository userRepository;

    public UserService(
            UserRepository userRepository
    ) {
        this.userRepository = userRepository;
    }

    public Optional<User> getUserById(Long id) {
        return userRepository.findById(id);
    }
}
```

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

---

#### Bean으로 연결 이해하기

여기서 앞에서 살펴본 Bean 개념이 다시 등장한다.

```java
@RestController
public class UserController {
}
```

```java
@Service
public class UserService {
}
```

```java
@Repository
public class UserRepository {
}
```

이 객체들은 모두 Spring이 관리하는 Bean이 될 수 있다.

그리고 각 객체는 자신이 필요한 객체를 생성자를 통해 요구하고 있다.

```text
UserController
      │
      │ 필요
      ▼
UserService
      │
      │ 필요
      ▼
UserRepository
```

코드로 보면

```java
public UserController(UserService userService) {
    this.userService = userService;
}
```

그리고

```java
public UserService(UserRepository userRepository) {
    this.userRepository = userRepository;
}
```

이다.

개발자가 직접

```java
new UserRepository();
new UserService(...);
new UserController(...);
```

를 반복하지 않는다.

Spring이 Bean을 생성하고 서로 필요한 객체를 연결해준다.

```text
Spring IoC Container

UserRepository
      │
      ▼
UserService
      │
      ▼
UserController
```

이것이 이후 자세히 살펴볼 **Dependency Injection**과 연결된다.

현재는

> Spring이 Bean을 만들고, Bean 사이의 필요한 관계도 연결할 수 있다.

정도로 이해하면 충분하다.

---



## Framework 영역과 개발자 영역

이 흐름을 이해할 때 한 번 더 나누어 보면 좋다.

우리가 직접 구현하는 영역과 Spring이 대신 처리하는 영역이다.

```text
┌──────────── Framework 영역 ────────────┐

Tomcat
  │
DispatcherServlet
  │
HandlerMapping
  │
HandlerAdapter

└───────────────────────────────────────┘
                 │
                 ▼
┌──────────── 개발자 영역 ───────────────┐

Controller
  │
Service
  │
Repository

└───────────────────────────────────────┘
```

물론 내부적으로는 훨씬 많은 Component들이 동작한다.

하지만 개발자 입장에서 중요한 것은

> **Framework가 HTTP Request를 우리가 작성한 Controller Method까지 연결해준다는 것**

이다.

그 이후부터 우리가 작성한 Controller, Service, Repository가 Application의 기능을 수행한다.

---

### Spring MVC를 직접 만든다면?

지금까지의 구조를 보면 Spring MVC가 굉장히 많은 일을 대신하고 있다는 것을 알 수 있다.

Spring Framework가 없다면 개발자가 직접

```text
Socket으로 요청 받기

HTTP Message 분석하기

URL과 Method를 비교하기

어떤 Controller를 실행할지 찾기

Request 값을 Method Parameter로 변환하기

Controller Method 실행하기

Response Message 만들기
```

같은 작업들을 구현해야 한다.

Spring MVC는 이 구조를 Framework 내부에 이미 구현해두고

```java
@GetMapping("/users/{id}")
```

같은 선언만으로 사용할 수 있게 해준다.

따라서 Spring Boot가 편리하다는 것은 내부 과정이 사라졌다는 뜻이 아니다.

> **복잡한 Web Server 처리 구조를 Framework가 대신 구현하고 연결해주고 있다는 의미다.**

---

## 정리

이번 글에서는 하나의 HTTP Request가 Spring Boot Application 내부에서 어떻게 처리되는지를 살펴봤다.

전체 구조는 다음과 같다.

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
DB
```

각 영역의 역할을 정리하면

```text
Tomcat
→ HTTP 요청을 받아 Servlet 환경으로 전달

DispatcherServlet
→ Spring MVC의 Front Controller

HandlerMapping
→ Request를 처리할 Controller Method 검색

HandlerAdapter
→ 찾아낸 Handler 실행

Controller
→ HTTP Request와 Application 연결

Service
→ 비즈니스 로직 수행

Repository
→ 데이터 접근
```

이라고 볼 수 있다.

그리고 Controller, Service, Repository 같은 객체들은 앞에서 살펴본 Component Scan을 통해 Spring Bean으로 관리될 수 있다.

```text
Component Scan
      │
      ▼
Bean 등록
      │
      ▼
Controller
Service
Repository
```

여기까지 보면 Spring Boot Backend의 큰 흐름은 다음처럼 정리된다.

```text
                     Spring Framework

Client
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
────────────────────────────────
                  개발자 코드
  │
Controller
  │
Service
  │
Repository
  │
DB
```

그리고 아직 남아 있는 중요한 질문이 있다.

우리는 다음 코드를 작성했을 뿐이다.

```java
public UserController(UserService userService) {
    this.userService = userService;
}
```

그런데 `UserController`도 직접 만들지 않았고,

`UserService`도 직접 만들지 않았다.

그럼에도 두 객체는 생성되어 있고 서로 연결되어 있다.

> **이 객체의 생성과 연결에 대한 제어권은 정확히 누가 가지고 있는 것일까?**

여기서부터 Spring의 핵심 개념인 **IoC와 DI**로 이어진다.
