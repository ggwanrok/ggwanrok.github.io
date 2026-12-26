---
title: "Spring Boot 백엔드 이해하기 5 - DTO와 Validation"
date: 2026-08-16T20:09:58.192+09:00
series: spring-boot
description: "외부 데이터를 DTO로 받는 이유와 @Valid, @Validated의 차이."
---

지난 글에서는 Spring의 **Proxy와 AOP**를 살펴봤다.

Spring은 우리가 만든 Bean을 그대로 사용하는 것에서 끝나지 않는다.

필요하다면 Bean 앞에 Proxy를 두고 Method 호출을 먼저 가로챌 수 있다.

```text
Caller
  │
  ▼
Proxy
  │
  ├─ 부가 기능
  ▼
Target
```

그래서 핵심 비즈니스 로직을 직접 수정하지 않고도 Transaction이나 Logging 같은 부가 기능을 적용할 수 있었다.

그리고 마지막에는 중요한 원칙 하나를 확인했다.

> **Proxy 기반 기능은 실제 호출이 Proxy를 통과해야 적용된다.**

이번에는 Spring이 처리해주는 또 다른 중요한 기능인 **입력값 검증, Validation**을 살펴본다.

그런데 Validation부터 바로 시작하기 전에 먼저 한 가지 질문을 해보자.

Client가 다음 데이터를 보냈다고 하자.

```json
{
  "name": "Alice",
  "email": "alice@example.com",
  "age": 25
}
```

Spring Application에서는 이 데이터를 **어떤 객체에 담아야 할까?**

그리고 더 중요한 질문이 있다.

> **Client가 보내준 값을 그대로 믿어도 될까?**

이번 글은 이 두 질문에서 시작한다.

---

## 믿을 수 없는 외부 데이터

정상적인 요청만 들어온다면 큰 문제가 없다.

```json
{
  "name": "Alice",
  "email": "alice@example.com",
  "age": 25
}
```

하지만 Client는 다음과 같은 값도 얼마든지 보낼 수 있다.

```json
{
  "name": "",
  "email": "hello",
  "age": -100
}
```

혹은 필수 데이터 자체가 누락될 수도 있다.

```json
{
  "name": null,
  "email": null
}
```

이런 값이 아무런 검사 없이 Application 안쪽까지 흘러간다면

```text
Client
  │
  │ 잘못된 입력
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

잘못된 데이터를 기준으로 비즈니스 로직이 실행되거나 DB에 저장될 수도 있다.

따라서 Application의 경계에서는 최소한 다음과 같은 조건을 검사해야 한다.

```text
이름이 비어 있지는 않은가?

Email 형식이 올바른가?

나이가 허용된 범위인가?

반드시 있어야 하는 값이 누락되지는 않았는가?
```

이것이 **Validation**, 유효성 검증이다.

그런데 Validation의 대상이 되려면 먼저 Client의 데이터를 받아줄 객체가 필요하다.

여기서 **DTO**가 등장한다.

---

## DTO

DTO는 **Data Transfer Object**의 약자다.

이름 그대로

> **데이터를 전달하기 위한 객체**

다.

예를 들어 사용자 생성 API가 다음 JSON을 받는다고 하자.

```json
{
  "name": "Alice",
  "email": "alice@example.com",
  "age": 25
}
```

이에 대응하는 Java 객체를 만들 수 있다.

```java
public record UserCreateRequest(
        String name,
        String email,
        Integer age
) {
}
```

Request가 들어오면 Spring은 JSON 데이터를 Java Object로 변환한다.

```text
HTTP Request

JSON
 │
 ▼
UserCreateRequest
 │
 ▼
Controller
```

즉 DTO는 외부에서 들어온 데이터를 Application 내부로 전달하는 **데이터 상자** 역할을 한다.

DTO 자체가 할인율을 계산하거나,

DB를 조회하거나,

주문 가능 여부를 판단할 필요는 없다.

```text
DTO
→ 데이터 전달

Service / Domain
→ 비즈니스 로직
```

으로 책임을 나누는 것이 자연스럽다.

---

### DTO를 쓰는 이유

여기서 가장 많이 드는 의문이 있다.

Application 내부에 이미 `User`라는 객체가 있다고 해보자.

```java
public class User {

    private Long id;
    private String name;
    private String email;
    private String passwordHash;
    private LocalDateTime createdAt;
}
```

그렇다면 굳이 `UserCreateRequest`를 하나 더 만들지 않고

```java
@PostMapping("/users")
public void createUser(
        @RequestBody User user
) {
}
```

처럼 바로 받아도 되는 것 아닐까?

기술적으로 가능할 수는 있다.

하지만 **외부 API에서 필요한 데이터와 Application 내부에서 관리해야 하는 데이터는 목적이 다르다.**

예를 들어 사용자 생성 요청에 필요한 값은

```text
name
email
age
```

뿐일 수 있다.

반면 내부 User 객체에는

```text
id
name
email
passwordHash
createdAt
updatedAt
status
```

같은 데이터가 존재할 수 있다.

Client에게 내부 객체를 그대로 열어주면 두 영역이 강하게 연결된다.

```text
Client
   │
   ▼
Internal Model
   │
   ▼
DB
```

API의 입력 형식이 Application 내부 데이터 구조와 동일해지는 것이다.

그래서 두 영역 사이에 DTO라는 경계를 둔다.

```text
Client
   │
   │ JSON
   ▼
Request DTO
   │
   ▼
Application
```

---

### DTO와 Entity

이 시점에서 DTO와 함께 자주 등장하는 개념이 **Entity**다.

JPA를 사용하는 Application이라면 Entity는 보통 **Application 내부에서 영속화되는 데이터를 표현하는 객체**라고 생각할 수 있다.

예를 들어 다음과 같은 User Entity가 있다고 하자.

```java
@Entity
public class User {

    @Id
    private Long id;

    private String name;

    private String email;

    private String passwordHash;
}
```

개념적으로는

```text
Java Application

User Entity
    │
    ▼
Database
```

처럼 Application의 객체와 DB의 데이터를 연결하는 모델이다.

아직까진 JPA의 세부 동작까지 알 필요는 없다.

중요한 것은 **DTO와 Entity가 만들어진 목적이 다르다**는 점이다.

| 구분        | DTO              | Entity                     |
| --------- | ---------------- | -------------------------- |
| 목적        | 데이터 전달           | 내부 데이터 상태 표현 및 영속화         |
| 주요 위치     | API / 계층 경계      | Application 내부             |
| Client 노출 | 필요한 데이터를 선택하여 사용 | 직접 노출은 가급적 피함              |
| 변경 이유     | API 요구사항 변경      | 내부 Domain / Persistence 변경 |

쉽게 말하면

```text
DTO
→ 밖과 이야기하기 위한 객체

Entity
→ 안에서 데이터를 관리하기 위한 객체
```

라고 볼 수 있다.

---

#### Entity를 DTO처럼 사용할 때

예를 들어 User Entity가 다음 정보를 가지고 있다고 하자.

```text
User Entity

id
name
email
passwordHash
createdAt
updatedAt
```

그런데 Client에게 필요한 정보는

```text
id
name
email
```

뿐이다.

Entity를 그대로 반환한다면 내부에 존재하는 데이터가 의도하지 않게 API에 포함될 위험이 있다.

또한 Entity에 필드가 추가될 때

```text
Entity 변경
     │
     ▼
API Response 변경
```

처럼 API의 구조까지 영향을 받을 수 있다.

반대로 DTO를 하나 두면

```text
Entity
  │
  │ 필요한 데이터만 선택
  ▼
Response DTO
  │
  ▼
Client
```

라는 경계가 생긴다.

Application 내부 구조와 외부 API 구조가 분리되는 것이다.

---

## Request DTO와 Response DTO

DTO도 하나를 모든 상황에서 재사용하기보다 목적에 따라 나누는 것이 좋다.

사용자 생성 요청을 생각해보자.

Client가 보내야 하는 정보는

```text
name
email
age
```

이다.

따라서 Request DTO는

```java
public record UserCreateRequest(
        String name,
        String email,
        Integer age
) {
}
```

처럼 구성할 수 있다.

그런데 사용자 생성이 완료된 뒤 Client에게 반환할 정보는 다를 수 있다.

```java
public record UserResponse(
        Long id,
        String name,
        String email
) {
}
```

`id`는 DB에 저장되는 과정에서 만들어질 수 있기 때문에 Request에는 필요하지 않았지만 Response에는 필요하다.

```text
UserCreateRequest

name
email
age
```

```text
UserResponse

id
name
email
```

따라서

```text
Request DTO
→ Client가 Server에게 보내야 하는 데이터

Response DTO
→ Server가 Client에게 공개해야 하는 데이터
```

라고 역할을 분리할 수 있다.

`UserDto`라는 하나의 객체를 모든 곳에서 사용하는 것보다

```text
UserCreateRequest
UserUpdateRequest
UserResponse
```

처럼 목적을 이름에 드러내면 그 객체가 왜 존재하는지도 코드에서 바로 알 수 있다.

---

## Validation

이제 다시 처음의 문제로 돌아가 보자.

Client가 보내는 데이터를 Request DTO로 받기로 했다.

```text
Client
  │
  │ JSON
  ▼
UserCreateRequest
  │
  ▼
Controller
```

그렇다면

> **Client가 반드시 지켜야 하는 입력 조건도 Request DTO에 표현할 수 있지 않을까?**

예를 들어 사용자 생성 조건이 다음과 같다고 하자.

```text
name
→ 반드시 존재
→ 공백 불가

email
→ 반드시 존재
→ Email 형식

age
→ 반드시 존재
→ 18 이상
```

Bean Validation을 이용하면 이 규칙을 DTO에 직접 표현할 수 있다.

```java
public record UserCreateRequest(

        @NotBlank
        String name,

        @NotBlank
        @Email
        String email,

        @NotNull
        @Min(18)
        Integer age
) {
}
```

DTO만 봐도 이 API가 요구하는 입력 조건을 알 수 있다.

```text
name
→ @NotBlank

email
→ @NotBlank
→ @Email

age
→ @NotNull
→ @Min(18)
```

이런 Annotation을 **Constraint**라고 한다.

---

### Bean Validation

물론 직접 `if`문으로 값을 검사할 수도 있다.

```java
if (name == null || name.isBlank()) {
    throw new IllegalArgumentException();
}

if (age < 18) {
    throw new IllegalArgumentException();
}
```

하지만 API가 많아질수록 이런 코드가 반복된다.

```text
Controller A
→ null 검사
→ 길이 검사
→ Email 검사

Controller B
→ null 검사
→ 길이 검사
→ 숫자 검사
```

그리고 실제 비즈니스 로직보다 입력 검사 코드가 더 많이 보이기 시작한다.

Bean Validation은 이런 **일반적인 값 검증 규칙을 Annotation으로 선언할 수 있도록 하는 방식**이다.

대표적인 Constraint는 다음과 같다.

| Annotation        | 의미                       |
| ----------------- | ------------------------ |
| `@NotNull`        | `null` 금지                |
| `@NotEmpty`       | `null`, 빈 값 금지           |
| `@NotBlank`       | `null`, 빈 문자열, 공백 문자열 금지 |
| `@Size`           | 문자열·Collection 등의 길이 제한  |
| `@Min`            | 최소 숫자                    |
| `@Max`            | 최대 숫자                    |
| `@Positive`       | 양수                       |
| `@PositiveOrZero` | 0 이상                     |
| `@Email`          | Email 형식                 |
| `@Pattern`        | 정규표현식 조건                 |
| `@Past`           | 과거 날짜                    |
| `@Future`         | 미래 날짜                    |

예를 들어 상품 생성 요청이라면

```java
public record ProductCreateRequest(

        @NotBlank
        @Size(max = 100)
        String name,

        @Positive
        Integer price,

        @PositiveOrZero
        Integer stockQuantity
) {
}
```

처럼 입력 조건 자체를 DTO에 선언할 수 있다.

---

#### NotNull, NotEmpty, NotBlank

이 세 Annotation은 이름이 비슷해서 특히 많이 헷갈린다.

먼저 `@NotNull`이다.

```java
@NotNull
String name;
```

말 그대로 `null`만 허용하지 않는다.

```text
null     → X
""       → O
"   "    → O
"Alice"  → O
```

---

`@NotEmpty`는 값이 비어 있는 것도 허용하지 않는다.

```java
@NotEmpty
String name;
```

```text
null     → X
""       → X
"   "    → O
"Alice"  → O
```

공백 문자열은 길이가 존재하기 때문에 통과할 수 있다.

---

`@NotBlank`는 문자열의 공백까지 확인한다.

```java
@NotBlank
String name;
```

```text
null     → X
""       → X
"   "    → X
"Alice"  → O
```

그래서 이름이나 제목처럼 **실제 문자가 반드시 들어와야 하는 문자열**에는 `@NotBlank`가 자주 사용된다.

---

### 활용법

여기서 중요한 부분이 있다.

DTO에 다음과 같이 Constraint를 붙였다고 하자.

```java
public record UserCreateRequest(

        @NotBlank
        String name,

        @Email
        String email
) {
}
```

이 Annotation은

```text
어떤 조건을 만족해야 하는가?
```

를 정의한다.

하지만 아직

```text
지금 이 객체를 검증해라.
```

라는 요청은 하지 않았다.

실제로 Validation을 실행시킬 진입점이 필요하다.

Controller에서는 보통 **`@Valid`**가 그 역할을 한다.

---

### @Valid

다음 Controller를 보자.

```java
@PostMapping("/users")
public UserResponse createUser(
        @Valid
        @RequestBody UserCreateRequest request
) {

    return userService.createUser(request);
}
```

여기에는 두 Annotation이 붙어 있다.

```java
@RequestBody
```

와

```java
@Valid
```

이다.

둘의 역할은 다르다.

```text
@RequestBody
→ HTTP Request Body를 Java Object로 변환

@Valid
→ 만들어진 객체의 Constraint를 검증
```

즉 요청이

```json
{
  "name": "Alice",
  "email": "alice@example.com",
  "age": 25
}
```

라면

```text
HTTP Request Body
       │
       ▼
JSON
       │
       ▼
UserCreateRequest
       │
       ▼
Validation
       │
       ▼
Controller
```

순서로 처리된다.

---

#### @Valid 동작위치

이 부분은 앞에서 Spring MVC를 공부했던 내용과 연결하면 이해하기 쉽다.

Controller Method가 실행되기 전에 Spring MVC는 Method Parameter를 준비한다.

```java
@PostMapping("/users")
public UserResponse createUser(
        @Valid
        @RequestBody UserCreateRequest request
) {
}
```

Spring은 `request` Parameter를 그냥 만들어주는 것이 아니다.

개념적으로는

```text
HTTP Request
     │
     ▼
DispatcherServlet
     │
     ▼
HandlerAdapter
     │
     ▼
Argument Resolver
     │
     ├─ Request Body 읽기
     ├─ JSON → DTO 변환
     └─ Validation
     │
     ▼
Controller
```

라는 흐름을 거친다.

즉

```text
DTO + @Valid
```

검증은 **IoC Container가 Bean을 생성하는 과정이 아니라 Spring MVC가 Controller Argument를 준비하는 과정**에 속한다.

이 구분이 중요하다.

---

#### 검증에 실패하면?

다음 Request를 보내보자.

```json
{
  "name": "",
  "email": "hello",
  "age": 10
}
```

DTO는 다음 조건을 요구한다.

```java
@NotBlank
String name;

@Email
String email;

@Min(18)
Integer age;
```

그러면

```text
name
→ 실패

email
→ 실패

age
→ 실패
```

한다.

전체 흐름은 다음과 같다.

```text
HTTP Request
     │
     ▼
DTO Binding
     │
     ▼
Validation
     │
     X
Controller
```

검증을 통과하지 못했기 때문에 Controller의 비즈니스 처리까지 진행하지 않는다.

일반적인 DTO 검증 실패에서는 `MethodArgumentNotValidException`과 같은 Validation 관련 예외가 발생할 수 있고, 결과적으로 Client에게 잘못된 요청임을 알릴 수 있다.

즉 잘못된 데이터가

```text
Controller
    ↓
Service
    ↓
Repository
```

안쪽으로 흘러가기 전에 막는 것이다.

---

#### @Valid가 검증 규칙을 만드는 것은 아니다

여기서 또 하나 많이 헷갈리는 부분이 있다.

```java
@Valid
```

자체가

```text
이름은 비어 있으면 안 된다.

Email 형식이어야 한다.

나이는 18 이상이어야 한다.
```

라고 판단하는 것은 아니다.

실제 검증 규칙은

```java
@NotBlank
@Email
@Min
```

같은 Constraint가 가지고 있다.

`@Valid`는 쉽게 말하면

> **“이 객체에 정의된 Validation 규칙을 지금 검사해라.”**

라는 역할이다.

따라서 DTO가

```java
public record UserRequest(
        String name,
        String email
) {
}
```

처럼 아무런 Constraint를 가지고 있지 않다면

```java
@Valid
@RequestBody UserRequest request
```

라고 작성해도 검사할 규칙이 없다.

```text
@Valid
  │
  ▼
Constraint 확인
  │
  └─ 없음
       │
       ▼
      통과
```

`@Valid`가 데이터의 옳고 그름을 스스로 추측하는 것이 아니다.

---

### Service 에서의 사용법

여기까지는 Controller의 Validation이었다.

```text
HTTP Request
      │
      ▼
Spring MVC
      │
      ├─ Binding
      └─ Validation
      │
      ▼
Controller
```

그런데 Service Method는 상황이 다르다.

```java
userService.createUser(request);
```

이건 HTTP Request Binding 과정이 아니다.

그냥 Java의 Method 호출이다.

```text
Controller
     │
     │ Java Method Call
     ▼
UserService
```

따라서 Spring MVC의 Argument Resolver가 중간에 나타나서 Service Parameter를 검증해주지 않는다.

예를 들어

```java
@Service
public class UserService {

    public void deleteUser(
            @Min(1) Long id
    ) {
        ...
    }
}
```

라고 작성했다고 해보자.

우리는 `id`가 1 이상인지 확인하고 싶다.

하지만 이 Method 호출은

```text
HTTP Request
→ Argument Resolver
```

과정을 거치는 호출이 아니다.

그렇다면 Spring은 Service Method의 Parameter를 어떻게 검증할까?

여기서 **`@Validated`**가 등장한다.

---

### @Validated

Service에 다음과 같이 적용할 수 있다.

```java
@Service
@Validated
public class UserService {

    public void deleteUser(
            @Min(1) Long id
    ) {
        ...
    }
}
```

이제 Service의 Method Parameter 자체를 Validation 대상으로 만들 수 있다.

```text
deleteUser(10L)
→ 검증 성공

deleteUser(0L)
→ 검증 실패
```

그런데 이 검증은 Controller의 `@Valid`와 동작하는 위치가 다르다.

그리고 여기서 바로 지난 글의 **Proxy**가 다시 등장한다.

---

#### @Validated와 Proxy

지난 글에서 Spring은 Bean 앞에 Proxy를 둘 수 있다고 했다.

```text
Caller
  │
  ▼
Proxy
  │
  ▼
Target
```

`@Validated`가 적용된 Service의 Method Validation도 같은 방식으로 이해할 수 있다.

```text
Controller
     │
     ▼
UserService Proxy
     │
     ├─ Parameter Validation
     │
     ▼
UserService Target
```

Controller가

```java
userService.deleteUser(0L);
```

을 호출하면 바로 Target Method가 실행되는 것이 아니라 Proxy가 먼저 호출을 받는다.

```text
deleteUser(0L)
      │
      ▼
Validation Proxy
      │
      ├─ @Min(1) 검사
      │
      └─ 실패
           X
        Target
```

반대로 검증에 성공하면

```text
deleteUser(10L)
      │
      ▼
Validation Proxy
      │
      ├─ 검증 성공
      ▼
Target.deleteUser()
```

실제 Service Method가 실행된다.

즉

```text
Controller의 @Valid
→ Spring MVC 요청 Binding 과정

Service의 @Validated
→ Bean Method 호출
→ AOP Proxy
```

라는 차이가 있다.

이 둘을 구분해서 이해하는 것이 중요하다.

---

#### Service에서 DTO 검증 방법

Service Parameter가 단순한 `Long`이 아니라 DTO일 수도 있다.

```java
@Service
@Validated
public class UserService {

    public void createUser(
            @Valid UserCreateRequest request
    ) {
        ...
    }
}
```

여기서는 두 Annotation의 역할이 나뉜다.

```text
@Validated
→ 이 Bean의 Method 호출을 Validation 대상으로 만든다.

@Valid
→ 전달받은 객체 내부의 Constraint까지 검증한다.
```

구조적으로 보면

```text
Controller
    │
    ▼
UserService Proxy
    │
    ├─ Method Validation
    │
    └─ @Valid
          │
          ▼
    UserCreateRequest
       ├─ @NotBlank
       ├─ @Email
       └─ @Min
    │
    ▼
UserService Target
```

라고 볼 수 있다.

---

## @Valid와 @Validated 구분

둘이 이름도 비슷하고 Validation에 함께 등장하다 보니

```text
@Valid
→ Controller

@Validated
→ Service
```

라고 외우기 쉽다.

처음 방향을 잡을 때는 크게 틀린 접근은 아니지만, 조금 더 정확하게 구분할 필요가 있다.

`@Valid`는 **Jakarta Validation**에서 제공한다.

주요 역할은 객체의 Validation을 수행하고, 필요하다면 내부 객체까지 Validation을 이어가는 것이다.

반면 `@Validated`는 **Spring에서 제공하는 Annotation**이다.

Spring의 Method Validation과 연결하거나 Validation Group 같은 추가 기능을 사용할 때 활용된다.

따라서 이번 글의 흐름에서는 다음처럼 기억하면 충분하다.

```text
Controller

@Valid + Request DTO
       │
       ▼
Spring MVC Validation
```

```text
Service

@Validated
    │
    ▼
Method Validation Proxy
```

그리고 DTO 자체를 Service Method에서도 검증하고 싶다면

```text
@Validated
    +
@Valid DTO
```

를 함께 사용할 수 있다.

---

### Self Invocation 조심

지난 글에서 이런 코드를 봤다.

```java
@Service
public class UserService {

    public void outer() {
        inner();
    }

    @Transactional
    public void inner() {
        ...
    }
}
```

`outer()`에서 `inner()`를 호출하면

```text
Target.outer()
     │
     ▼
Target.inner()
```

로 직접 호출되어 Proxy를 다시 통과하지 않았다.

Method Validation도 Proxy 기반이라면 같은 원리를 생각할 수 있다.

```java
@Service
@Validated
public class UserService {

    public void outer() {

        deleteUser(0L);
    }

    public void deleteUser(
            @Min(1) Long id
    ) {

        ...
    }
}
```

외부 Bean에서 `deleteUser()`를 호출하면

```text
Caller
  │
  ▼
Validation Proxy
  │
  ▼
Target.deleteUser()
```

를 거친다.

하지만 같은 객체 내부에서 호출하면

```text
UserService.outer()
       │
       ▼
UserService.deleteUser()
```

가 된다.

Proxy가 다시 호출을 가로채지 못한다.

결국 지난 글에서 정리했던 질문이 그대로 돌아온다.

> **Annotation이 붙어 있는가?**

뿐만 아니라

> **이 호출이 실제로 어떤 처리 경로를 통과하는가?**

를 봐야 한다.

---

## Validation 오남용 금지

여기까지 보면 모든 검증을

```java
@NotBlank
@Email
@Min
```

으로 해결하면 될 것처럼 보인다.

하지만 Validation에도 종류가 있다.

예를 들어 다음 조건을 생각해보자.

```text
이름이 비어 있는가?

Email 형식이 올바른가?

수량이 1 이상인가?
```

이런 조건은 **현재 들어온 값만 보면 판단할 수 있다.**

DTO와 Bean Validation이 잘 어울린다.

```text
Request DTO
     │
     ├─ @NotBlank
     ├─ @Email
     └─ @Min
```

그런데 다음 조건은 어떨까?

```text
이미 가입된 Email인가?

상품 재고가 충분한가?

현재 사용자가 이 주문의 소유자인가?

현재 주문 상태에서 취소가 가능한가?
```

이건 단순히 Request 값 하나만 봐서는 판단할 수 없다.

DB 상태나 다른 객체, 현재 사용자, 현재 시점 등을 확인해야 한다.

이런 검증은 **비즈니스 규칙**이다.

그래서 보통 역할을 나눈다.

```text
DTO / Bean Validation

→ 값의 형태가 올바른가?
→ 필수값이 존재하는가?
→ 범위가 올바른가?
```

```text
Service / Domain

→ 이 작업이 비즈니스적으로 가능한가?
```

예를 들어 Email 중복 검사는

```java
public UserResponse createUser(
        UserCreateRequest request
) {

    if (userRepository.existsByEmail(
            request.email()
    )) {

        throw new DuplicateEmailException();
    }

    ...
}
```

처럼 Service에서 수행할 수 있다.

즉 Bean Validation은 **Service의 비즈니스 검증을 없애주는 기술이 아니다.**

서로 다른 종류의 검증을 서로 다른 책임에 배치하는 것이다.

---

### 방지 대책

사용자 생성 API의 조건이 다음과 같다고 하자.

```text
name
→ 필수

email
→ 필수
→ Email 형식

age
→ 18 이상
```

이건 `User`라는 Entity 자체의 모든 상황에서 지켜야 할 규칙이라기보다

> **사용자 생성 API가 Client에게 요구하는 입력 계약**

에 가깝다.

따라서

```java
public record UserCreateRequest(

        @NotBlank
        String name,

        @NotBlank
        @Email
        String email,

        @Min(18)
        Integer age
) {
}
```

처럼 Request DTO에 두는 것이 자연스럽다.

특히 생성과 수정 API를 생각하면 더 명확해진다.

사용자 생성은

```text
name
→ 필수

email
→ 필수
```

일 수 있다.

하지만 수정에서는

```text
name
→ 선택

email
→ 선택
```

일 수도 있다.

그러면

```text
UserCreateRequest
```

와

```text
UserUpdateRequest
```

가 서로 다른 Validation 규칙을 가지게 된다.

```text
Create API 규칙
       │
       ▼
UserCreateRequest
```

```text
Update API 규칙
       │
       ▼
UserUpdateRequest
```

Entity 하나에 모든 외부 API Validation 규칙을 몰아넣으면

```text
Create 요구사항
Update 요구사항
Entity 내부 규칙
```

이 하나의 객체 안에 섞일 수 있다.

DTO를 나누는 이유가 여기서 다시 드러난다.

---

### 실행 흐름으로 이해하기

지금까지의 내용을 하나의 사용자 생성 요청으로 연결해보자.

Client가 다음 Request를 보낸다.

```json
{
  "name": "Alice",
  "email": "alice@example.com",
  "age": 25
}
```

Controller는 다음과 같다.

```java
@PostMapping("/users")
public UserResponse createUser(
        @Valid
        @RequestBody UserCreateRequest request
) {

    return userService.createUser(request);
}
```

먼저 Spring MVC가 Request Body를 읽는다.

```text
HTTP Request
     │
     ▼
JSON
```

그리고 DTO로 변환한다.

```text
JSON
 │
 ▼
UserCreateRequest
```

DTO의 Constraint를 검사한다.

```text
UserCreateRequest

name
└─ @NotBlank

email
├─ @NotBlank
└─ @Email

age
└─ @Min(18)
```

검증에 실패하면 Controller까지 들어오지 않는다.

```text
Request DTO
    │
    ▼
Validation
    │
    X
Controller
```

검증에 성공하면 Controller가 Service를 호출한다.

```text
Request DTO
    │
    ▼
Controller
    │
    ▼
Service
```

Service에서는 API 입력 형식이 아니라 실제 비즈니스 규칙을 처리한다.

```text
"Email 형식인가?"
→ 이미 DTO에서 검사

"이미 가입된 Email인가?"
→ Service에서 확인
```

그리고 필요하다면 DTO의 데이터를 이용해 Entity를 만든다.

```text
UserCreateRequest
        │
        ▼
      Service
        │
        ▼
    User Entity
```

Entity는 Repository를 통해 저장된다.

```text
Entity
  │
  ▼
Repository
  │
  ▼
DB
```

응답할 때는 Entity를 그대로 반환하지 않고 Client에게 필요한 데이터만 Response DTO로 만든다.

```text
DB
 │
 ▼
Entity
 │
 ▼
UserResponse
 │
 ▼
Controller
 │
 ▼
Client
```

결국 전체 구조는 다음과 같다.

```text
Client
  │
  │ JSON
  ▼
Request DTO
  │
  ├─ Bean Validation
  ▼
Controller
  │
  ▼
Service
  │
  ├─ Business Validation
  ▼
Entity
  │
  ▼
Repository
  │
  ▼
DB
```

응답은

```text
DB
 │
 ▼
Entity
 │
 ▼
Response DTO
 │
 ▼
Controller
 │
 ▼
Client
```

로 돌아간다.

---

## 앞서 배운 Spring 구조와 함께 이해하기

처음에는 각각 별개의 개념처럼 보였다.

```text
Spring MVC

DTO

Validation

IoC / DI

Proxy

AOP
```

하지만 지금까지 공부한 내용을 연결하면 그렇지 않다.

HTTP Request가 들어오면 Spring MVC가 요청을 처리한다.

```text
HTTP Request
     │
     ▼
DispatcherServlet
     │
     ▼
HandlerAdapter
     │
     ▼
Argument Resolver
     │
     ├─ DTO Binding
     └─ @Valid Validation
     │
     ▼
Controller
```

Controller가 Service를 호출한다.

```text
Controller
    │
    ▼
Service Bean
```

Service에 Method Validation이 필요하다면 Proxy가 개입할 수 있다.

```text
Controller
    │
    ▼
Service Proxy
    │
    ├─ Method Validation
    ▼
Service Target
```

그리고 Service는 내부 데이터를 Entity로 다룬다.

```text
Service
  │
  ▼
Entity
  │
  ▼
Repository
```

결국 하나의 요청 안에서 지금까지 살펴본 개념들이 모두 다시 만난다.

```text
HTTP Request
      │
      ▼
Spring MVC
      │
      ├─ Request Mapping
      ├─ Argument Binding
      └─ @Valid
      │
      ▼
Controller Bean
      │
      ▼
Service Proxy
      │
      └─ @Validated Method Validation
      │
      ▼
Service Target
      │
      ▼
Entity
      │
      ▼
Repository
```

Spring을 공부할수록 Annotation 이름 자체보다

> **이 Annotation이 어느 처리 과정에 참여하는가?**

를 보는 것이 중요해진다.

---

## 정리

이번 글에서는 DTO와 Validation을 살펴봤다.

DTO는 단순히

```text
Java Object 하나 더 만드는 것
```

이 아니다.

외부 API와 Application 내부 사이에 경계를 만드는 객체다.

```text
Client
  │
  ▼
DTO
  │
  ▼
Application
```

Entity는 Application 내부에서 데이터를 표현하고 영속화하기 위한 모델이고,

DTO는 Client 또는 계층 사이에서 필요한 데이터만 전달하기 위한 모델이다.

```text
DTO
→ 전달을 위한 모델

Entity
→ 내부 데이터 모델
```

그래서 Request와 Response 역시 목적에 따라 분리할 수 있다.

```text
UserCreateRequest
→ Client 입력

UserResponse
→ Client 출력
```

그리고 Request DTO에는 Client가 지켜야 할 입력 조건을 표현할 수 있다.

```java
@NotBlank
@Email
@Min
@Size
```

이 Constraint들을 실제로 Controller Request에 적용할 때는 `@Valid`를 사용한다.

```text
HTTP Request
      │
      ▼
DTO Binding
      │
      ▼
@Valid
      │
      ▼
Bean Validation
      │
      ▼
Controller
```

여기서 중요한 것은

> **Controller의 `@Valid`는 Spring MVC의 요청 바인딩 과정에서 동작한다.**

는 점이다.

반면 Service의 Method Parameter를 검증하려면 Spring MVC가 아닌 다른 과정이 필요하다.

```text
Caller
  │
  ▼
Validation Proxy
  │
  ▼
Service Target
```

그래서 Service에서는 `@Validated` 기반 Method Validation이 등장하고,

이 구조는 지난 글에서 살펴본 **AOP Proxy**와 다시 연결된다.

```text
@Valid
→ Spring MVC의 Request Validation

@Validated
→ Service Bean의 Method Validation
→ Proxy와 연결
```

그리고 Validation 자체도 두 종류로 나눠서 생각해야 한다.

```text
입력 형식 검증

@NotBlank
@Email
@Min
...

→ DTO / Bean Validation
```

```text
비즈니스 규칙 검증

Email 중복
재고 부족
주문 상태
권한

→ Service / Domain
```

결국 이번 글의 핵심은 Annotation을 많이 외우는 것이 아니다.

```text
어떤 데이터가 외부에서 들어오는가?

그 데이터를 어떤 객체가 받아야 하는가?

어디까지가 API의 입력 규칙인가?

어느 시점에서 검증해야 하는가?

그 검증은 Spring MVC가 수행하는가?

아니면 Proxy가 Bean Method 호출을 가로채는가?
```

이 흐름을 이해하는 것이다.

Spring의 Validation 역시 독립적으로 존재하는 기능이 아니라,

지금까지 살펴본

```text
Spring MVC
IoC / DI
Proxy
AOP
```

위에서 자연스럽게 동작하고 있다.
