---
title: "Spring Boot 백엔드 이해하기 5 - DTO와 Validation"
date: 2026-08-16T20:09:58.192+09:00
series: spring-boot
description: "외부 데이터를 DTO로 받는 이유, @Valid와 @Validated의 차이, 입력 형식 검증과 비즈니스 규칙을 나누는 기준."
---

사용자 생성 API에는 이름이 비어 있거나, Email이 아닌 문자열이 들어 있거나, 나이가 -100인 요청도 들어올 수 있다. Client가 보낸 데이터를 **어떤 객체에 담아야 할까?** 그리고 **Client가 보내준 값을 그대로 믿어도 될까?**

이 글에서는 요청 데이터를 담는 DTO를 먼저 보고, DTO에 입력 조건을 적는 방법과 Controller와 Service에서 그 조건을 검사하는 방법을 차례로 다룬다. Service의 검증에는 지난 글 [Proxy와 AOP](/posts/spring-boot-4-proxy-aop/)에서 본 Proxy가 다시 쓰인다.

## 믿을 수 없는 외부 데이터

정상적인 요청만 들어온다면 큰 문제가 없다. 하지만 Client는 다음과 같은 값도 얼마든지 보낼 수 있다.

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

이런 값이 아무런 검사 없이 Controller, Service, Repository를 지나 DB까지 흘러간다면, 잘못된 데이터를 기준으로 비즈니스 로직이 실행되거나 DB에 저장될 수도 있다. 따라서 Application의 경계에서는 최소한 다음과 같은 조건을 검사해야 한다.

- 이름이 비어 있지는 않은가?
- Email 형식이 올바른가?
- 나이가 허용된 범위인가?
- 반드시 있어야 하는 값이 누락되지는 않았는가?

이것이 **Validation**, 유효성 검증이다. Client의 데이터를 받아 Validation의 대상이 되는 객체가 **DTO**다.

## 데이터를 전달하는 DTO

DTO는 **Data Transfer Object**의 약자다. 이름 그대로 **데이터를 전달하기 위한 객체**다. 예를 들어 사용자 생성 API가 다음 JSON을 받는다고 하자.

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

즉 DTO는 외부에서 들어온 데이터를 Application 내부로 전달하는 **데이터 상자** 역할을 한다. DTO 자체가 할인율을 계산하거나, DB를 조회하거나, 주문 가능 여부를 판단할 필요는 없다. 다음과 같이 책임을 나누는 것이 자연스럽다.

```text
DTO
→ 데이터 전달

Service / Domain
→ 비즈니스 로직
```

### DTO를 쓰는 이유

여기서 가장 많이 드는 의문이 있다. Application 내부에 이미 `User`라는 객체가 있다고 해보자.

```java
public class User {

    private Long id;
    private String name;
    private String email;
    private Integer age;
    private String passwordHash;
    private LocalDateTime createdAt;
}
```

`UserCreateRequest`를 따로 만들지 않고 다음과 같이 이 `User`로 바로 받을 수도 있다.

```java
@PostMapping("/users")
public void createUser(
        @RequestBody User user
) {
}
```

하지만 **외부 API에서 필요한 데이터와 Application 내부에서 관리해야 하는 데이터는 목적이 다르다.** 예를 들어 사용자 생성 요청에 필요한 값은 name, email, age뿐일 수 있다. 반면 내부 User 객체에는 id, name, email, age, passwordHash, createdAt, updatedAt, status 같은 데이터가 존재할 수 있다. Client에게 내부 객체를 그대로 열어주면 두 영역이 강하게 연결된다.

```text
Client
   │
   ▼
Internal Model
   │
   ▼
DB
```

API의 입력 형식이 Application 내부 데이터 구조와 동일해지는 것이다. 그래서 두 영역 사이에 DTO라는 경계를 둔다.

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

### DTO와 Entity

이 시점에서 DTO와 함께 자주 등장하는 개념이 **Entity**다. JPA를 사용하는 Application이라면 Entity는 보통 **Application 내부에서 영속화되는 데이터를 표현하는 객체**라고 생각할 수 있다. 예를 들어 다음과 같은 User Entity가 있다고 하자.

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

개념적으로는 다음과 같이 Application의 객체와 DB의 데이터를 연결하는 모델이다.

```text
Java Application

User Entity
    │
    ▼
Database
```

**DTO와 Entity는 만들어진 목적이 다르다.**

| 구분        | DTO              | Entity                     |
| --------- | ---------------- | -------------------------- |
| 목적        | 데이터 전달           | 내부 데이터 상태 표현 및 영속화         |
| 주요 위치     | API / 계층 경계      | Application 내부             |
| Client 노출 | 필요한 데이터를 선택하여 사용 | 직접 노출은 가급적 피함              |
| 변경 이유     | API 요구사항 변경      | 내부 Domain / Persistence 변경 |

쉽게 말하면 다음과 같다.

```text
DTO
→ 밖과 이야기하기 위한 객체

Entity
→ 안에서 데이터를 관리하기 위한 객체
```

### Entity를 DTO처럼 사용할 때

예를 들어 User Entity가 다음 정보를 가지고 있다고 하자.

**User Entity**

- id
- name
- email
- passwordHash
- createdAt
- updatedAt

그런데 Client에게 필요한 정보는 id, name, email뿐이다. Entity를 그대로 반환한다면 내부에 존재하는 데이터가 의도하지 않게 API에 포함될 위험이 있다. 또한 Entity에 필드가 추가될 때 API Response가 함께 변경되는 것처럼 API의 구조까지 영향을 받을 수 있다. 반대로 DTO를 하나 두면 다음과 같은 경계가 생긴다.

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

Application 내부 구조와 외부 API 구조가 분리되는 것이다.

### Request DTO와 Response DTO

DTO도 하나를 모든 상황에서 재사용하기보다 목적에 따라 나누는 것이 좋다. 사용자 생성 요청을 생각해보자. Client가 보내야 하는 정보는 name, email, age이다. 따라서 Request DTO는 앞의 `UserCreateRequest`로 충분하다.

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

따라서 다음과 같이 역할을 분리할 수 있다.

```text
Request DTO
→ Client가 Server에게 보내야 하는 데이터

Response DTO
→ Server가 Client에게 공개해야 하는 데이터
```

`UserDto`라는 하나의 객체를 모든 곳에서 사용하는 것보다 UserCreateRequest, UserUpdateRequest, UserResponse처럼 목적을 이름에 드러내면 그 객체가 왜 존재하는지도 코드에서 바로 알 수 있다.

## 입력 조건을 선언하는 Bean Validation

Client가 보내는 데이터를 Request DTO로 받기로 했다. Client가 지켜야 하는 입력 조건도 Request DTO에 적을 수 있다. 예를 들어 사용자 생성 조건이 다음과 같다고 하자.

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

DTO만 봐도 이 API가 요구하는 입력 조건을 알 수 있다. `@NotBlank`, `@Email` 같은 Annotation을 **Constraint**라고 한다.

### if문을 대신하는 Constraint

물론 직접 `if`문으로 값을 검사할 수도 있다.

```java
if (name == null || name.isBlank()) {
    throw new IllegalArgumentException();
}

if (age == null || age < 18) {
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

그리고 실제 비즈니스 로직보다 입력 검사 코드가 더 많이 보이기 시작한다. Bean Validation은 이런 **일반적인 값 검증 규칙을 Annotation으로 선언할 수 있도록 하는 방식**이다. Spring Boot에서는 `spring-boot-starter-validation` 의존성을 추가해 사용한다. 대표적인 Constraint는 다음과 같다.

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

예를 들어 상품 생성 요청이라면 다음과 같이 입력 조건 자체를 DTO에 선언할 수 있다.

```java
public record ProductCreateRequest(

        @NotBlank
        @Size(max = 100)
        String name,

        @NotNull
        @Positive
        Integer price,

        @NotNull
        @PositiveOrZero
        Integer stockQuantity
) {
}
```

`@Min`, `@Positive`, `@PositiveOrZero`는 값이 `null`이면 통과시킨다. 그래서 반드시 필요한 값에는 `@NotNull`을 함께 붙인다.

### NotNull, NotEmpty, NotBlank

이 세 Annotation은 이름이 비슷해서 특히 많이 헷갈린다. 먼저 `@NotNull`이다.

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

### 생성과 수정에서 다른 조건

앞에서 본 사용자 생성 조건은 `User`라는 Entity 자체의 모든 상황에서 지켜야 할 규칙이라기보다 **사용자 생성 API가 Client에게 요구하는 입력 계약**에 가깝다. 따라서 Entity가 아니라 Request DTO인 `UserCreateRequest`에 두는 것이 자연스럽다.

생성과 수정 API를 생각하면 더 명확해진다. 사용자 생성은 name과 email이 모두 필수일 수 있다. 하지만 수정에서는 name과 email이 모두 선택일 수도 있다. 그러면 `UserCreateRequest`와 `UserUpdateRequest`가 서로 다른 Validation 규칙을 가지게 된다.

Entity 하나에 모든 외부 API Validation 규칙을 몰아넣으면 Create 요구사항, Update 요구사항, Entity 내부 규칙이 하나의 객체 안에 섞일 수 있다. DTO를 나누는 이유가 여기서 다시 드러난다.

## Controller의 값을 검증하는 @Valid

앞의 `UserCreateRequest`처럼 DTO에 Constraint를 붙였다고 하자. 이 Annotation은 **어떤 조건을 만족해야 하는가?**를 정의한다. 하지만 아직 **지금 이 객체를 검증해라.**라는 요청은 하지 않았다. 실제로 Validation을 실행시킬 진입점이 필요하다. Controller에서는 보통 **`@Valid`**가 그 역할을 한다.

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

여기에는 두 Annotation이 붙어 있다. `@RequestBody`와 `@Valid`이다. 둘의 역할은 다르다.

```text
@RequestBody
→ HTTP Request Body를 Java Object로 변환

@Valid
→ 만들어진 객체의 Constraint를 검증
```

### @Valid의 동작 위치

이 부분은 [Spring MVC와 요청 처리 흐름](/posts/spring-boot-2-mvc/)에서 본 내용과 연결하면 이해하기 쉽다. Controller Method가 실행되기 전에 Spring MVC는 Method Parameter를 준비한다. 앞의 `request` Parameter도 개념적으로는 다음과 같은 흐름을 거친다.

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

즉 `DTO + @Valid` 검증은 **IoC Container가 Bean을 생성하는 과정이 아니라 Spring MVC가 Controller Argument를 준비하는 과정**에 속한다.

### 검증에 실패했을 때

다음 Request를 보내보자.

```json
{
  "name": "",
  "email": "hello",
  "age": 10
}
```

앞의 `UserCreateRequest`에 붙인 조건을 지키지 않았으므로 name, email, age 검증이 모두 실패한다. 전체 흐름은 다음과 같다.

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

검증을 통과하지 못했기 때문에 Controller의 비즈니스 처리까지 진행하지 않는다. 이때 `MethodArgumentNotValidException`이 발생하고, Spring MVC는 기본으로 `400 Bad Request`를 응답해 Client에게 잘못된 요청임을 알린다. 즉 잘못된 데이터가 Controller → Service → Repository 안쪽으로 흘러가기 전에 막는 것이다.

### Constraint가 없는 DTO

여기서 또 하나 많이 헷갈리는 부분이 있다. `@Valid` 자체가 이름은 비어 있으면 안 되고, Email 형식이어야 하고, 나이는 18 이상이어야 한다고 판단하는 것은 아니다. 실제 검증 규칙은 `@NotBlank`, `@Email`, `@Min` 같은 Constraint가 가지고 있다. `@Valid`는 쉽게 말하면 **“이 객체에 정의된 Validation 규칙을 지금 검사해라.”**라는 역할이다. 따라서 DTO가 다음과 같이 아무런 Constraint를 가지고 있지 않다고 하자.

```java
public record UserRequest(
        String name,
        String email
) {
}
```

그러면 `@Valid @RequestBody UserRequest request`라고 작성해도 검사할 규칙이 없다.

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

## Service의 값을 검증하는 @Validated

여기까지는 Spring MVC가 요청을 Binding하면서 실행하는 Controller의 Validation이었다. 그런데 Service Method는 상황이 다르다. Controller가 `userService.createUser(request);`를 호출하는 것은 HTTP Request Binding 과정이 아니다. 그냥 Java의 Method 호출이다. 따라서 Spring MVC의 Argument Resolver가 중간에 나타나서 Service Parameter를 검증해주지 않는다.

예를 들어 Service의 `deleteUser(@Min(1) Long id)`에서 `id`가 1 이상인지 확인하고 싶다고 하자. 이 Method 호출도 HTTP Request → Argument Resolver 과정을 거치는 호출이 아니다. 그래서 Spring은 Service Method의 Parameter를 **`@Validated`**로 검증한다.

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

### @Validated와 Proxy

이 검증은 Controller의 `@Valid`와 동작하는 위치가 다르다. 지난 글에서 본 것처럼 Spring은 Bean 앞에 Proxy를 둘 수 있고, `@Validated`가 적용된 Service의 Method Validation도 같은 방식으로 이해할 수 있다. Controller가 `userService.deleteUser(0L);`을 호출하면 바로 Target Method가 실행되는 것이 아니라 Proxy가 먼저 호출을 받는다.

```text
deleteUser(0L)
  ▼
Validation Proxy
  ├─ @Min(1) 검사
  └─ 실패
  │
  X
Target
```

반대로 `deleteUser(10L)`처럼 검증에 성공하면 Proxy가 Target의 `deleteUser()`를 호출해 실제 Service Method가 실행된다. 즉 다음과 같은 차이가 있다.

```text
Controller의 @Valid
→ Spring MVC 요청 Binding 과정

Service의 @Validated
→ Bean Method 호출
→ AOP Proxy
```

검증에 실패했을 때의 결과도 다르다. Service에서는 `ConstraintViolationException`이 발생하고, 이 예외를 따로 처리하지 않으면 Client는 `400`이 아니라 `500 Internal Server Error`를 받는다.

### Service에서 DTO를 검증할 때

Service Parameter가 단순한 `Long`이 아니라 DTO일 수도 있다.

```java
@Service
@Validated
public class UserService {

    public UserResponse createUser(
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

구조적으로 보면 다음과 같다.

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

### 내부 호출과 Method Validation

Service의 Method Validation도 Proxy로 동작하므로 지난 글의 내부 호출 문제가 똑같이 나타난다. 같은 클래스의 `outer()`에서 `deleteUser(0L)`을 직접 부르면 Proxy를 거치지 않아 `@Min(1)`이 검증되지 않는다. 외부 Bean이 `deleteUser(0L)`을 호출할 때만 Proxy가 검증한다.

## @Valid와 @Validated의 차이

둘이 이름도 비슷하고 Validation에 함께 등장하다 보니 `@Valid`는 Controller, `@Validated`는 Service라고 외우기 쉽다. 처음 방향을 잡을 때는 크게 틀린 접근은 아니지만, 조금 더 정확하게 구분할 필요가 있다. `@Valid`는 **Jakarta Validation**에서 제공한다. 주요 역할은 객체의 Validation을 수행하고, 필요하다면 내부 객체까지 Validation을 이어가는 것이다.

반면 `@Validated`는 **Spring에서 제공하는 Annotation**이다. Spring의 Method Validation과 연결하거나 Validation Group 같은 추가 기능을 사용할 때 활용된다.

Controller라고 해서 항상 `@Valid`만 쓰는 것도 아니다. `@RequestParam @Min(1) int page`처럼 Parameter에 Constraint를 직접 붙일 수 있고, Spring Framework 6.1부터는 `@Validated` 없이도 Spring MVC가 이를 검증한다.

DTO 자체를 Service Method에서도 검증하고 싶다면 `@Validated`와 `@Valid DTO`를 함께 사용할 수 있다.

## 입력 형식 검증과 비즈니스 규칙

여기까지 보면 모든 검증을 `@NotBlank`, `@Email`, `@Min`으로 해결하면 될 것처럼 보인다. 하지만 Validation에도 종류가 있다. 예를 들어 다음 조건을 생각해보자.

- 이름이 비어 있는가?
- Email 형식이 올바른가?
- 수량이 1 이상인가?

이런 조건은 **현재 들어온 값만 보면 판단할 수 있다.** DTO와 Bean Validation이 잘 어울린다.

```text
Request DTO
     │
     ├─ @NotBlank
     ├─ @Email
     └─ @Min
```

그런데 다음 조건은 어떨까?

- 이미 가입된 Email인가?
- 상품 재고가 충분한가?
- 현재 사용자가 이 주문의 소유자인가?
- 현재 주문 상태에서 취소가 가능한가?

이건 단순히 Request 값 하나만 봐서는 판단할 수 없다. DB 상태나 다른 객체, 현재 사용자, 현재 시점 등을 확인해야 한다. 이런 검증은 **비즈니스 규칙**이다. 그래서 보통 역할을 나눈다.

```text
DTO / Bean Validation
├─ 값의 형태가 올바른가?
├─ 필수값이 존재하는가?
└─ 범위가 올바른가?
```

```text
Service / Domain

→ 이 작업이 비즈니스적으로 가능한가?
```

예를 들어 Email 중복 검사는 다음과 같이 Service에서 수행할 수 있다.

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

즉 Bean Validation은 **Service의 비즈니스 검증을 없애주는 기술이 아니다.** 서로 다른 종류의 검증을 서로 다른 책임에 배치하는 것이다.

Email 중복 검사를 통과하면 Service는 DTO의 데이터로 Entity를 만들어 Repository로 저장한다. 두 요청이 동시에 검사를 통과할 수도 있으므로 `email` 컬럼에는 UNIQUE 제약조건도 함께 둔다.

## 정리

요청 데이터는 Entity가 아니라 API의 목적에 맞춘 Request DTO로 받고, 믿기 전에 검사한다. 조건을 어디에 둘지는 그 조건을 판단하는 데 무엇이 필요한지로 정한다.

| 판단에 필요한 것 | 확인하는 곳 |
| --- | --- |
| 요청에 담긴 값 | Request DTO의 Constraint와 Controller의 `@Valid` |
| Service를 부를 때 넘긴 값 | Service의 `@Validated` |
| DB의 상태나 현재 사용자 | Service의 코드 |
| 동시에 저장되는 다른 데이터 | DB의 제약조건 |

조건을 적었는데 잘못된 값이 통과하면 Controller에서는 `@Valid`를 빠뜨리지 않았는지, Service에서는 호출이 Proxy를 지나는지 확인한다. Service에서 검증한다면 예외가 `500`으로 나가지 않도록 처리하는 코드도 함께 둔다.

다음 글 [JPA와 영속성 컨텍스트](/posts/spring-boot-6-jpa/)에서는 검증을 통과한 데이터가 Entity로 저장되는 과정을 다룬다.
