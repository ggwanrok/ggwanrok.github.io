---
title: "Spring Boot 백엔드 이해하기 4 - Proxy와 AOP"
date: 2026-08-15T16:20:39.821+09:00
series: spring-boot
description: "Proxy Pattern과 AOP, Spring이 Bean 앞에 Proxy를 세우는 구조."
---

지난 글에서는 Spring의 IoC와 DI를 살펴봤다.

Spring에서는 개발자가 객체를 직접 생성하고 연결하는 것이 아니라 IoC Container가 Bean을 생성하고 의존 관계를 구성한다.

```text
Spring IoC Container

┌──────────────────────────────┐
│                              │
│  UserController Bean         │
│          │                   │
│          ▼                   │
│  UserService Bean            │
│          │                   │
│          ▼                   │
│  UserRepository Bean         │
│                              │
└──────────────────────────────┘
```

그런데 Spring은 Bean을 단순히 생성하고 보관하는 것에서 끝나지 않는다.

때로는 우리가 만든 객체를 그대로 제공하지 않고 **그 객체 앞에 또 다른 객체를 하나 세운다.**

```text
호출자
  │
  ▼
Proxy
  │
  ▼
실제 Bean
```

왜 굳이 중간에 객체를 하나 더 둘까?

예를 들어 모든 Service Method가 호출될 때마다 실행 시간을 측정하고 싶다고 해보자.

```java
public User getUser(Long id) {

    long start = System.currentTimeMillis();

    User user = ...

    long end = System.currentTimeMillis();

    System.out.println(end - start);

    return user;
}
```

다른 Method에도 동일한 기능이 필요하다면?

```java
public void createUser(...) {

    long start = System.currentTimeMillis();

    ...

    long end = System.currentTimeMillis();

    System.out.println(end - start);
}
```

```java
public void deleteUser(...) {

    long start = System.currentTimeMillis();

    ...

    long end = System.currentTimeMillis();

    System.out.println(end - start);
}
```

비즈니스 로직 사이에 실행 시간 측정 코드가 계속 섞이기 시작한다.

```text
UserService

비즈니스 로직
실행 시간 측정

OrderService

비즈니스 로직
실행 시간 측정

ProductService

비즈니스 로직
실행 시간 측정
```

우리가 정말 작성하고 싶은 것은

```text
사용자 조회
주문 처리
상품 처리
```

같은 비즈니스 로직이다.

그런데

```text
Logging
성능 측정
Transaction
Validation
Security
```

같은 부가 기능들이 여러 Class에 반복해서 들어온다.

이런 문제를 해결하는 중요한 기반이 **Proxy Pattern**이다.

---

## Proxy Pattern

Proxy는 한국어로 **대리자** 정도로 이해할 수 있다.

Client가 실제 객체를 직접 호출하지 않고,

**실제 객체와 동일한 역할을 하는 Proxy 객체를 먼저 호출하는 구조**다.

```text
Client
  │
  ▼
Proxy
  │
  ▼
RealSubject
```

여기서 각 역할을 나누면 다음과 같다.

```text
Client
→ 기능을 사용하는 객체

Proxy
→ 실제 객체를 대신해서 호출을 받는 객체

RealSubject
→ 실제 기능을 수행하는 객체
```

중요한 것은 Client 입장에서 Proxy와 실제 객체를 비슷한 방식으로 사용할 수 있어야 한다는 것이다.

그래서 전형적인 Proxy Pattern에서는 같은 Interface를 구현한다.

```text
             Subject
                ▲
        ┌───────┴───────┐
        │               │
      Proxy         RealSubject
```

코드로 보면 다음과 같다.

```java
public interface Subject {

    String operation(String name);
}
```

실제 기능을 담당하는 객체가 있다.

```java
public class RealSubject implements Subject {

    @Override
    public String operation(String name) {

        System.out.println("실제 작업 수행");

        return name;
    }
}
```

그리고 Proxy도 동일한 Interface를 구현한다.

```java
public class SubjectProxy implements Subject {

    private final Subject target;

    public SubjectProxy(Subject target) {
        this.target = target;
    }

    @Override
    public String operation(String name) {

        System.out.println("실행 전");

        String result = target.operation(name);

        System.out.println("실행 후");

        return result;
    }
}
```

Client는 실제 객체 대신 Proxy를 사용한다.

```java
Subject target = new RealSubject();

Subject proxy = new SubjectProxy(target);

proxy.operation("Alice");
```

실제 흐름은 다음과 같다.

```text
Client
  │
  │ operation()
  ▼
Proxy
  │
  ├─ 실행 전 처리
  │
  ▼
RealSubject
  │
  │ 실제 작업
  ▼
Proxy
  │
  ├─ 실행 후 처리
  │
  ▼
Client
```

Proxy가 실제 객체를 내부에 가지고 있다가 요청을 넘기는 것이다.

이런 구조를 흔히 **Wrapping**한다고 표현한다. Proxy가 RealSubject를 감싸고 실제 Method 호출을 위임하면서 호출 전후에 추가 작업을 수행할 수 있다.

---

### Proxy가 중요한 이유

Proxy의 핵심은 단순히 객체를 한 번 더 거쳐간다는 데 있지 않다.

**실제 객체를 수정하지 않고 호출 과정에 새로운 기능을 삽입할 수 있다는 것**이 중요하다.

기존 구조가

```text
Client
   │
   ▼
UserService
   │
   ▼
Business Logic
```

이었다면 Proxy를 이용해 다음처럼 만들 수 있다.

```text
Client
   │
   ▼
UserServiceProxy
   │
   ├─ Logging
   ├─ Time Check
   ├─ Security
   │
   ▼
UserService
   │
   ▼
Business Logic
```

`UserService` 입장에서는 자신이 Proxy에 감싸져 있다는 사실조차 알 필요가 없다.

```java
public class UserService {

    public User getUser(Long id) {

        // 사용자 조회라는
        // 자신의 비즈니스 로직에만 집중

        return ...;
    }
}
```

부가 기능은 밖으로 빠진다.

```text
Proxy
→ 부가 기능

Target
→ 핵심 기능
```

이 분리가 이후 AOP로 이어진다.

---

### 실제 객체를 대신한다

Proxy Pattern에서 중요한 포인트가 하나 더 있다.

Client는 실제 객체를 직접 사용하지 않는다.

```text
X

Client
   │
   ▼
RealSubject
```

Proxy를 사용하기로 했다면

```text
O

Client
   │
   ▼
Proxy
   │
   ▼
RealSubject
```

가 되어야 한다.

왜냐하면 Client가 원본 객체를 직접 호출해버리면 Proxy가 끼어들 기회 자체가 없기 때문이다.

```text
Client ─────────────▶ RealSubject
                         ▲
                         │
                       Proxy

Proxy 우회
→ 부가 기능 실행 X
```

이 사실이 Spring Proxy를 이해할 때 굉장히 중요하다.

---

### Proxy Bean 직접 만들기

지난 글에서 `@Configuration`과 `@Bean`을 살펴봤다.

Spring Bean은 Component Scan으로만 만들 수 있는 것이 아니다.

```java
@Configuration
public class AppConfig {

    @Bean
    public UserService userService() {

        return new UserService();
    }
}
```

처럼 직접 Bean을 등록할 수도 있다.

그렇다면 Container에 실제 `UserService`가 아니라 Proxy를 넣는 것도 가능하다.

```java
@Configuration
public class AppConfig {

    @Bean
    public UserService userService(
            UserRepository userRepository
    ) {

        UserService target =
                new UserService(userRepository);

        return new UserServiceProxy(target);
    }
}
```

구조적으로 보면

```text
UserService
실제 객체 생성
      │
      ▼
UserServiceProxy가 감쌈
      │
      ▼
Spring Container에 등록
```

이 된다.

여기서 중요한 점은 **다른 Bean이 받아가는 객체가 무엇인가**다.

예를 들어 Controller가

```java
public UserController(
        UserService userService
) {
    this.userService = userService;
}
```

라고 해도,

실제로 Container에서 전달받는 객체는 우리가 등록한 Proxy일 수 있다.

```text
Spring IoC Container

UserService Bean
       │
       ▼
┌─────────────────────┐
│ UserServiceProxy    │
│                     │
│   ┌─────────────┐   │
│   │ UserService │   │
│   │   Target    │   │
│   └─────────────┘   │
│                     │
└─────────────────────┘
```


**Container에서 다른 객체에게 제공되는 Bean Reference가 Proxy일 수 있다.**

그 Proxy 내부에 실제 Target 객체가 존재하는 구조다.

---

### 호출 흐름

Controller에서는 여전히 평범하게 호출한다.

```java
userService.getUser(id);
```

하지만 `userService`에 들어 있는 Reference가 Proxy라면 실제 흐름은

```text
Controller
    │
    │ userService.getUser()
    ▼
Proxy
    │
    ├─ 실행 전 처리
    │
    ▼
Target UserService
    │
    │ getUser()
    ▼
Proxy
    │
    ├─ 실행 후 처리
    ▼
Controller
```

가 된다.

Controller는 Proxy 존재 여부를 몰라도 된다.

이것이 Proxy Pattern의 장점이다.

---

### 동적 Proxy Class 생성

여기까지의 Proxy는 개발자가 직접 작성했다.

```java
public class UserServiceProxy
        implements UserService {

    private final UserService target;

    ...
}
```

그런데 Service가 100개라면?

```text
UserServiceProxy
OrderServiceProxy
ProductServiceProxy
PaymentServiceProxy
...
```

비슷한 Proxy Class를 계속 만들어야 한다.

그리고 각각

```text
Logging
실행 시간 측정
Transaction
Security
```

같은 동일한 코드를 반복하게 될 수 있다.

이러면 Proxy Pattern으로 중복을 제거하려다가 **Proxy 자체의 중복 코드가 생긴다.**

그래서 Java와 Spring은 Proxy를 동적으로 생성하는 방법을 사용한다.

---

#### Dynamic Proxy

Dynamic Proxy는 이름 그대로

> **개발자가 구체적인 Proxy Class를 직접 작성하지 않고 Runtime에 Proxy 객체를 생성하는 방식**

이다.

Spring AOP에서 대표적으로 사용되는 Proxy 방식은 두 가지다.

```text
Spring AOP Proxy

├─ JDK Dynamic Proxy
│
└─ CGLIB Proxy
```

둘 다 목적은 같다.

```text
호출자
   │
   ▼
동적으로 생성된 Proxy
   │
   ├─ 부가 기능
   │
   ▼
Target
```

차이는 **Proxy 객체를 어떤 타입 구조로 만들어내느냐**에 있다.

---

##### JDK Dynamic Proxy

JDK Dynamic Proxy는 **Interface를 기준으로 Proxy 객체를 생성하는 방식**이다.

다음 구조를 보자.

```text
              UserService
              Interface
              ▲       ▲
              │       │
              │       │
UserServiceImpl      JDK Proxy
    Target
```

Target과 Proxy가 서로 상속 관계인 것은 아니다.

둘 다 **같은 Interface를 구현한다.**

예를 들어 다음 Interface와 구현체가 있다고 하자.

```java
public interface UserService {

    User getUser(Long id);
}
```

```java
public class UserServiceImpl
        implements UserService {

    @Override
    public User getUser(Long id) {
        ...
    }
}
```

Java에서는 `java.lang.reflect.Proxy`를 이용해 `UserService` Interface를 구현하는 Proxy 객체를 Runtime에 생성할 수 있다.

개념적인 형태는 다음과 같다.

```java
UserService target =
        new UserServiceImpl();

UserService proxy =
        (UserService) Proxy.newProxyInstance(
                UserService.class.getClassLoader(),
                new Class[]{UserService.class},
                (proxyObject, method, args) -> {

                    System.out.println("실행 전");

                    Object result =
                            method.invoke(target, args);

                    System.out.println("실행 후");

                    return result;
                }
        );
```

개발자가 다음 Class를 직접 작성하지 않았는데도

```java
class UserServiceProxy
        implements UserService
```

`UserService`처럼 사용할 수 있는 Proxy 객체가 만들어진다.

실제 호출은 다음처럼 생각할 수 있다.

```text
Controller
    │
    │ UserService.getUser()
    ▼
JDK Dynamic Proxy
    │
    │ InvocationHandler
    ├─ 실행 전 처리
    │
    ▼
UserServiceImpl
    │
    │ 실제 Method 실행
    ▼
JDK Dynamic Proxy
    │
    ├─ 실행 후 처리
    ▼
Controller
```

여기서 중요한 것이 `InvocationHandler`다.

Proxy가 Method 호출을 받으면

```text
어떤 Method가 호출됐는지
어떤 Argument가 들어왔는지
```

를 전달받고, 필요한 부가기능을 수행한 뒤 실제 Target으로 호출을 넘긴다.

```java
method.invoke(target, args);
```

이전 글에서 살펴본 **Reflection**이 여기서 다시 등장한다.

```text
JDK Dynamic Proxy

Interface
   +
InvocationHandler
   +
Reflection
```

을 이용해 호출을 중간에서 가로채고 Target에게 위임할 수 있는 것이다.

즉 JDK Dynamic Proxy의 핵심은 단순히

```text
Interface가 있으면 사용한다.
```

가 아니라,

> **Target과 Proxy가 같은 Interface를 구현하고, Runtime에 만들어진 Proxy가 Method 호출을 가로챈다.**

는 구조다.

---

##### CGLIB Proxy

CGLIB는 접근 방식이 다르다.

Interface를 기준으로 별도의 Proxy 객체를 만드는 대신 **Target Class를 상속한 Subclass를 Runtime에 생성한다.**

예를 들어 다음 Class가 있다고 하자.

```java
public class UserService {

    public User getUser(Long id) {
        ...
    }
}
```

CGLIB 방식은 개념적으로 다음과 같은 Proxy Class를 동적으로 만드는 것과 비슷하다.

```java
public class UserServiceProxy
        extends UserService {

    @Override
    public User getUser(Long id) {

        // 실행 전 부가기능

        User result =
                super.getUser(id);

        // 실행 후 부가기능

        return result;
    }
}
```

구조를 보면

```text
UserService
   Target
     ▲
     │ extends
     │
UserService Proxy
```

가 된다.

JDK Dynamic Proxy와 비교하면 차이가 분명해진다.

```text
JDK Dynamic Proxy

Interface
   ▲       ▲
   │       │
Target   Proxy

→ 같은 Interface 구현
```

```text
CGLIB Proxy

Target Class
     ▲
     │ 상속
     │
Proxy Subclass

→ Target Class를 상속
```

따라서 CGLIB는 별도의 Interface가 없어도 Class 자체를 기준으로 Proxy를 만들 수 있다.

호출을 단순화하면

```text
Controller
    │
    ▼
UserService의 Subclass Proxy
    │
    ├─ Method 호출 가로채기
    │
    ▼
Target의 실제 Logic
```

형태로 이해할 수 있다.

즉 CGLIB의 핵심은

```text
Target Class 상속
        │
        ▼
Method Override
        │
        ▼
호출 가로채기
```

다.

Spring Framework의 Spring AOP는 JDK Dynamic Proxy와 CGLIB 방식을 모두 사용할 수 있다.

다만 **Spring Boot의 AOP Auto Configuration은 기본적으로 CGLIB 기반 Class Proxy를 사용한다.**

따라서 Spring Boot 기준으로

```text
Interface가 있으면 무조건 JDK Proxy
Interface가 없으면 무조건 CGLIB
```

라고 외우는 것은 정확하지 않다.

JDK Proxy를 사용하도록 바꾸고 싶다면 다음 설정을 사용할 수 있다.

```properties
spring.aop.proxy-target-class=false
```

정리하면

```text
Spring AOP가 지원하는 Proxy 방식

JDK Dynamic Proxy
→ Interface 기반

CGLIB
→ Target Class 상속 기반
```

그리고

```text
Spring Boot AOP 기본 설정
→ CGLIB 기반 Class Proxy
```

라고 구분해서 이해하면 된다.

---

##### CGLIB의 상속 제약

CGLIB가 Target Class를 상속하고 Method를 Override하는 방식이라는 점을 이해하면 제약도 자연스럽게 따라온다.

예를 들어

```java
public final class UserService {
}
```

처럼 Class 자체가 `final`이면 상속할 수 없다.

Method 역시

```java
public final void updateUser() {
}
```

라면 Override할 수 없다.

`private` Method도 Subclass에서 Override할 수 없기 때문에 일반적인 CGLIB Proxy 방식으로 Advice를 적용할 수 없다.

결국 CGLIB의 제약은 전부

```text
Target 상속
      │
      ▼
Method Override
      │
      ▼
호출 가로채기
```

라는 동작 원리에서 나온다.

두 방식을 최종적으로 비교하면 다음과 같다.

```text
JDK Dynamic Proxy
→ Interface를 구현하는 별도의 Proxy 객체를 Runtime에 생성

CGLIB
→ Target을 상속하는 Subclass Proxy를 Runtime에 생성
```

따라서 단순히 `Interface 있음 / 없음`으로 외우기보다

> **Proxy 객체가 실제로 어떤 타입 구조로 만들어지는가**

를 기준으로 이해하는 것이 좋다.

---

### Spring에서 Proxy

Spring에서는 Proxy 기반으로 다양한 기능을 적용할 수 있다.

대표적으로

```text
AOP

@Transactional

@Cacheable
@CacheEvict

@Async

@Validated
```

같은 기능들이 있다.

개발자가 Service에

```java
@Transactional
public void order() {
    ...
}
```

라고 작성했다고 해서 `order()` Method 안에

```java
transaction.begin();

...

transaction.commit();
```

코드가 자동으로 들어가는 것은 아니다.

큰 개념으로 보면

```text
호출자
   │
   ▼
Proxy
   │
   ├─ 부가 기능
   │
   ▼
Target
```

구조를 이용해서 Target Method 호출 전후에 Spring이 필요한 작업을 수행할 수 있게 된다.

이제 이 구조를 개발자가 매번 직접 Proxy로 구현하지 않고 **선언적으로 사용하고 싶다.**

여기서 AOP가 등장한다.

---

## AOP

AOP는

**Aspect-Oriented Programming**

즉 **관점 지향 프로그래밍**이다.

AOP가 해결하려는 문제부터 보는 것이 이해하기 쉽다.

다음과 같은 Service들이 있다고 하자.

```text
UserService
OrderService
PaymentService
DeliveryService
```

각 Service는 서로 다른 핵심 기능을 가지고 있다.

```text
UserService
→ 사용자 관리

OrderService
→ 주문 관리

PaymentService
→ 결제 관리

DeliveryService
→ 배송 관리
```

이것들이 **핵심 관심사(Core Concern)**다.

그런데 모든 Service에 공통적으로 필요한 기능도 존재한다.

```text
Logging
Transaction
Security
Performance Measurement
```

이러한 기능은 한 Class에만 속하지 않고 여러 비즈니스 영역을 가로질러 등장한다.

```text
                Logging
                   │
       ┌───────────┼───────────┐
       ▼           ▼           ▼

UserService   OrderService   PaymentService

       ▲           ▲           ▲
       └───────────┼───────────┘
                   │
              Transaction
```

이를 **횡단 관심사(Cross-Cutting Concern)**라고 한다. AOP는 이런 공통 관심사를 별도의 모듈로 분리하여 핵심 비즈니스 코드와 분리하는 방식이다.

---

### OOP와 AOP

AOP가 OOP를 대체하는 것은 아니다.

OOP에서는 보통 기능별로 객체의 역할을 분리한다.

```text
UserService

OrderService

PaymentService
```

하지만 Logging 같은 기능은 객체 하나에만 속하기 어렵다.

```text
UserService
 ├─ Business Logic
 └─ Logging

OrderService
 ├─ Business Logic
 └─ Logging

PaymentService
 ├─ Business Logic
 └─ Logging
```

OOP만으로도 해결할 수는 있지만 공통 코드가 여러 객체에 흩어지기 쉽다.

AOP는 이 횡단 관심사를 별도로 분리한다.

```text
          Logging Aspect
                │
      ┌─────────┼─────────┐
      ▼         ▼         ▼

 UserService OrderService PaymentService
```

따라서

```text
OOP
→ 핵심 비즈니스 객체를 역할별로 분리

AOP
→ 여러 객체를 가로지르는 공통 관심사를 분리
```

라고 이해하면 좋다.

---

### AOP와 Proxy의 관계

여기서 Proxy와 AOP가 연결된다.

AOP는

```text
"이 Method 실행 전에 Logging을 수행해."
```

라고 선언했다고 해서 Target Method의 Source Code를 직접 수정하는 것이 아니다.

Spring은 필요한 Bean에 Proxy를 적용하고,

호출을 Proxy가 먼저 받게 만든다.

```text
호출자
   │
   ▼
AOP Proxy
   │
   ├─ Logging
   │
   ▼
Target Bean
```

따라서 Spring AOP를 아주 크게 보면

> **Proxy Pattern을 이용해 공통 기능을 필요한 Method 호출 전후에 자동으로 적용하는 구조**

라고 볼 수 있다.

Spring의 `@AspectJ` 스타일도 런타임 자체는 Spring AOP의 Proxy 기반으로 동작한다.

---

### 직접 Proxy와 AOP의 차이

직접 Proxy를 만들었을 때는

```text
개발자

UserServiceProxy 직접 작성
        │
        ▼
Target 감싸기
        │
        ▼
Bean 등록
```

까지 개발자가 해야 했다.

AOP를 사용하면

```text
개발자

"어떤 Method에"

"어떤 부가기능을"

"언제 실행할지"

선언
      │
      ▼
Spring
      │
      ▼
Proxy 자동 생성
```

이 된다.

즉 AOP를 이해할 때는

```text
Proxy
→ 부가기능을 끼워 넣는 구조

AOP
→ 그 Proxy 적용을 선언적으로 관리하는 방식
```

으로 연결하면 훨씬 이해하기 쉽다.

---

### Spring AOP의 구성요소

Spring AOP 코드를 보면 처음에는 용어가 많아서 복잡해 보인다.

대표적인 용어는 다음과 같다.

```text
Aspect
Pointcut
Advice
JoinPoint
Target
Proxy
```

하나의 코드로 먼저 보자.

```java
@Aspect
@Component
public class LoggingAspect {

    @Pointcut(
        "execution(* com.example.service.*.*(..))"
    )
    public void serviceMethods() {
    }

    @Before("serviceMethods()")
    public void before(
            JoinPoint joinPoint
    ) {

        System.out.println(
            joinPoint.getSignature()
        );
    }
}
```

각 요소를 하나씩 분리해보자.

---

#### Aspect

Aspect는 **공통 관심사를 모아놓은 단위**다.

예를 들어 Logging을 모아놓은 Class라면

```java
@Aspect
@Component
public class LoggingAspect {
}
```

가 된다.

```text
LoggingAspect

├─ 실행 전 Logging
├─ 실행 후 Logging
└─ 예외 Logging
```

같은 기능을 하나의 Aspect에서 관리할 수 있다.

여기서 `@Aspect`는

```text
"이 Class는 AOP 설정을 담고 있다."
```

는 의미다.

그리고 Spring AOP가 해당 Aspect를 사용하려면 Spring이 관리할 수 있는 Bean이어야 한다.

그래서 흔히

```java
@Aspect
@Component
```

를 함께 사용한다.

`@Aspect` 자체만으로 Component Scan의 대상이 되는 것은 아니기 때문에 Aspect를 일반 Bean처럼 등록하려면 `@Component` 또는 별도의 `@Bean` 등록이 필요하다.

---

#### Target

Target은 Advice가 적용되는 **실제 비즈니스 객체**다.

예를 들어

```java
@Service
public class UserService {

    public User getUser(Long id) {
        ...
    }
}
```

에 AOP를 적용했다면

```text
UserService
=
Target
```

이다.

Proxy가 감싸고 있는 실제 원본 객체라고 보면 된다.

---

#### Proxy

Proxy는 Target 앞에 만들어지는 대리 객체다.

```text
Controller
    │
    ▼
UserService Proxy
    │
    ▼
UserService Target
```

실제 호출을 먼저 받아 Advice를 실행하고 Target에게 요청을 위임한다.

---

#### JoinPoint

JoinPoint는

> **AOP를 적용할 수 있는 실행 지점**

을 의미한다.

일반적인 AOP 개념에서는 여러 실행 지점이 존재할 수 있지만 **Spring AOP는 Spring Bean의 Method 실행을 중심으로 JoinPoint를 제공한다.**

그래서 Spring AOP를 처음 이해할 때는

```text
JoinPoint
≈ 실행되고 있는 Method 지점
```

으로 생각해도 좋다.

예를 들어

```java
userService.getUser(10L);
```

이라는 호출이 있다면

```text
UserService.getUser()
```

Method 실행이 JoinPoint가 된다.

Advice에서는 `JoinPoint` 객체를 이용해서 현재 Method에 대한 정보를 얻을 수 있다.

```java
@Before("serviceMethods()")
public void before(
        JoinPoint joinPoint
) {

    String methodName =
            joinPoint
                    .getSignature()
                    .getName();
}
```

`JoinPoint`를 통해 대표적으로

```text
어떤 Method인지

어떤 Target인지

어떤 Argument가 들어왔는지
```

같은 정보를 확인할 수 있다.

---

#### Pointcut

JoinPoint가

```text
"AOP가 적용될 수 있는 Method 실행 지점"
```

이라면 Pointcut은

> **그중 실제로 Advice를 적용할 대상을 선택하는 조건**

이다.

예를 들어 Service Package의 모든 Method에 Logging을 적용하고 싶다고 하자.

```java
@Pointcut(
    "execution(* com.example.service.*.*(..))"
)
public void serviceMethods() {
}
```

이 Pointcut은

```text
수많은 Method 실행 지점
        │
        ▼
Pointcut 조건 적용
        │
        ▼
Service Method만 선택
```

하는 역할을 한다.

정리하면

```text
JoinPoint
→ 후보가 될 수 있는 실행 지점

Pointcut
→ 그중 어디에 적용할지 선택하는 조건
```

이다.

---

#### Advice

Pointcut을 통해

```text
어디에 적용할지
```

정했다면,

실제로 실행할 기능이 필요하다.

그것이 **Advice**다.

예를 들어

```java
@Before("serviceMethods()")
public void before(
        JoinPoint joinPoint
) {

    System.out.println("실행 전");
}
```

에서

```text
System.out.println("실행 전");
```

같은 실제 공통 기능이 Advice다.

즉

```text
Pointcut
→ 어디에?

Advice
→ 무엇을?
```

이라고 생각하면 쉽다.

---

#### Aspect 정리

예를 들어

```java
@Aspect
@Component
public class LoggingAspect {

    @Pointcut(
        "execution(* com.example.service.*.*(..))"
    )
    public void serviceMethods() {
    }

    @Before("serviceMethods()")
    public void before(
            JoinPoint joinPoint
    ) {

        System.out.println(
            "[Before] "
            + joinPoint.getSignature()
        );
    }
}
```

가 있다고 하자.

이를 해석하면

```text
Aspect
→ Logging이라는 공통 관심사를 모아둔 Class

Pointcut
→ Service의 Method를 선택

Advice
→ Method 실행 전에 Logging 수행

JoinPoint
→ 현재 실행 중인 Method에 대한 정보

Target
→ 실제 Service 객체

Proxy
→ Target 앞에서 Advice를 실행하는 객체
```

가 된다.

---

##### Pointcut 표현식

Pointcut에서 가장 많이 볼 수 있는 것이 `execution`이다.

```java
execution(* com.example.service.*.*(..))
```

처음 보면 암호처럼 보인다.

하나씩 쪼개보자.

```text
execution(
    *
    com.example.service.*
    .*
    (..)
)
```

대략 다음 의미다.

```text
*
→ 모든 반환 타입

com.example.service.*
→ 해당 Package의 Class

.*
→ 모든 Method

(..)
→ Parameter 개수와 타입에 관계없이
```

즉

> **`com.example.service` Package의 모든 Class에 있는 모든 Method 실행**

을 대상으로 한다.

Spring AOP에서 `execution`은 Method 실행을 선택하는 대표적인 Pointcut Designator다.

---

##### within

특정 Class 또는 Package 내부의 Method를 대상으로 할 수도 있다.

```java
@Pointcut(
    "within(com.example.service..*)"
)
public void serviceLayer() {
}
```

여기서

```text
*
→ 하나의 이름 영역

..
→ 하위 Package까지 포함
```

으로 이해할 수 있다.

따라서

```text
com.example.service..*
```

는 `service`와 하위 Package 영역을 대상으로 사용할 수 있다.

---

##### bean

Spring Bean의 이름을 기준으로 선택할 수도 있다.

```java
@Pointcut("bean(orderService)")
public void orderService() {
}
```

또는

```java
@Pointcut("bean(*Service)")
public void allServices() {
}
```

처럼 Pattern도 사용할 수 있다.

즉

```text
execution
→ Method Signature 기준

within
→ Class / Package 기준

bean
→ Spring Bean 이름 기준
```

으로 볼 수 있다.

---

##### @annotation

개인적으로 Spring AOP에서 굉장히 직관적인 방식이 Annotation 기반 Pointcut이다.

예를 들어 직접 Annotation을 만든다.

```java
@Retention(RetentionPolicy.RUNTIME)
@Target(ElementType.METHOD)
public @interface Metrics {
}
```

그리고 원하는 Method에 붙인다.

```java
@Metrics
public User getUser(Long id) {

    ...
}
```

Pointcut은 다음처럼 정의할 수 있다.

```java
@Pointcut(
    "@annotation(com.example.aop.Metrics)"
)
public void metrics() {
}
```

이제

```text
@Metrics가 붙은 Method
```

만 AOP 대상이 된다.


---

##### Advice의 종류

Spring AOP에서는 대표적으로 다섯 가지 Advice 유형을 사용한다.

| Advice            | 실행 시점                    |
| ----------------- | ------------------------ |
| `@Before`         | Method 실행 전              |
| `@After`          | Method 종료 후, 정상/예외와 관계없이 |
| `@AfterReturning` | 정상적으로 반환된 후              |
| `@AfterThrowing`  | 예외가 발생한 후                |
| `@Around`         | Method 전체 실행을 감쌈         |

하나씩 보면 더 쉽다.

---

###### @Before

Target Method가 실행되기 전에 실행한다.

```java
@Before("serviceMethods()")
public void before(
        JoinPoint joinPoint
) {

    System.out.println("Method 실행 전");
}
```

흐름은

```text
호출
 │
 ▼
Proxy
 │
 ▼
@Before
 │
 ▼
Target Method
```

이다.

로그를 남기거나 Method 실행 전에 필요한 정보를 확인할 때 사용할 수 있다.

---

###### @After

Target Method가 끝난 뒤 실행한다.

```java
@After("serviceMethods()")
public void after(
        JoinPoint joinPoint
) {

    System.out.println("Method 종료");
}
```

`@After`는 정상적으로 Return했든 예외가 발생했든 최종적으로 실행되는 성격이다.

```text
Target 성공 ──┐
              ├─▶ @After
Target 예외 ──┘
```

`finally`와 비슷한 느낌으로 이해할 수 있다.

---

###### @AfterReturning

Method가 **정상적으로 종료된 경우** 실행한다.

```java
@AfterReturning("serviceMethods()")
public void success() {

    System.out.println("정상 종료");
}
```

```text
Target Method
     │
     ├─ 정상 Return
     │      │
     │      ▼
     │ @AfterReturning
     │
     └─ Exception
            │
            └─ 실행 X
```

---

###### @AfterThrowing

반대로 예외가 발생한 경우 실행한다.

```java
@AfterThrowing("serviceMethods()")
public void error() {

    System.out.println("예외 발생");
}
```

```text
Target Method
     │
     ├─ 정상 Return
     │      │
     │      └─ 실행 X
     │
     └─ Exception
            │
            ▼
      @AfterThrowing
```

---

###### @Around

`@Around`는 다른 Advice보다 조금 특별하다.

Target Method 전체를 감싼다.

```java
@Around("serviceMethods()")
public Object around(
        ProceedingJoinPoint joinPoint
) throws Throwable {

    System.out.println("실행 전");

    Object result =
            joinPoint.proceed();

    System.out.println("실행 후");

    return result;
}
```

흐름은

```text
@Around 시작
     │
     ├─ 실행 전 작업
     │
     ▼
joinPoint.proceed()
     │
     ▼
Target Method
     │
     ▼
@Around 복귀
     │
     ├─ 실행 후 작업
     │
     ▼
Return
```

가 된다.

---

###### Around만 ProceedingJoinPoint인 이유

앞에서 `@Before`는 다음처럼 작성했다.

```java
@Before(...)
public void before(
        JoinPoint joinPoint
) {
}
```

그런데 `@Around`는

```java
@Around(...)
public Object around(
        ProceedingJoinPoint joinPoint
) {
}
```

를 사용한다.

왜 타입이 다를까?

`@Before`는 단순히 **현재 어떤 Method가 호출되는지에 대한 정보**가 필요하다.

```text
JoinPoint

→ Method 정보
→ Target 정보
→ Argument 정보
```

하지만 `@Around`는 Target Method의 실행 자체를 제어해야 한다.

```java
joinPoint.proceed();
```

를 호출해야 실제 Target Method가 실행된다.

그래서 `ProceedingJoinPoint`에는

> **“이제 실제 Method를 계속 실행해라.”**

라는 의미의 `proceed()`가 존재한다.

```text
JoinPoint
→ 실행 지점에 대한 정보

ProceedingJoinPoint
→ 실행 지점 정보
  +
  실제 실행을 계속 진행하는 proceed()
```

라고 이해하면 된다.


---

#### 실행 시간 측정 예시

예를 들어 Service Method의 실행 시간을 측정한다고 하자.

```java
@Around(
    "execution(* com.example.service.*.*(..))"
)
public Object measure(
        ProceedingJoinPoint joinPoint
) throws Throwable {

    long start =
            System.currentTimeMillis();

    try {

        return joinPoint.proceed();

    } finally {

        long elapsed =
                System.currentTimeMillis()
                - start;

        System.out.println(
            joinPoint
                .getSignature()
                .getName()
            + " : "
            + elapsed
            + "ms"
        );
    }
}
```

실제 구조는

```text
Service Method 호출
        │
        ▼
AOP Proxy
        │
        ├─ start 시간 측정
        │
        ▼
Target Service Method
        │
        ▼
AOP Proxy
        │
        ├─ 종료 시간 측정
        ├─ 소요 시간 계산
        ▼
Return
```

이다.

비즈니스 Method는 실행 시간 측정에 대해 아무것도 알 필요가 없다.

```java
public User getUser(Long id) {

    return ...;
}
```

이게 AOP를 사용하는 이유를 아주 잘 보여주는 예다.

---
## Bean과 AOP

이제 IoC Container와 AOP를 하나로 연결해보자.

우리가 다음 Bean을 만들었다.

```java
@Service
public class UserService {

    public User getUser(Long id) {
        ...
    }
}
```

그리고 해당 Bean Method가 AOP 대상이라고 하자.

개념적으로 Spring은 Target Bean을 준비한 뒤 Proxy를 통해 호출이 가로채질 수 있는 구조를 만든다.

```text
원본

UserService Bean
```

AOP가 적용되면 호출 구조는

```text
Spring IoC Container

┌───────────────────────────────┐
│                               │
│   UserService Proxy           │
│          │                    │
│          ▼                    │
│   UserService Target          │
│                               │
└───────────────────────────────┘
```

가 된다.

다른 Bean이 `UserService`를 주입받아 호출하면 Proxy Reference를 통해 호출이 들어간다.

```text
Controller
     │
     ▼
UserService Proxy
     │
     ├─ Advice
     │
     ▼
UserService Target
```

AOP 대상 Bean이 Proxy로 Wrapping되어 외부 호출이 Proxy를 거치도록 하는 구조가 Spring AOP의 핵심이다.

---

### @Transactional

이제 Spring에서 자주 보게 되는 Annotation들이 왜 Proxy와 관련 있는지 이해할 수 있다.

예를 들어

```java
@Transactional
public void order() {

    ...
}
```

라는 Method가 있다.

개념적으로는

```text
호출자
   │
   ▼
Transactional Proxy
   │
   ├─ Transaction 시작
   │
   ▼
Target.order()
   │
   ▼
Transactional Proxy
   │
   ├─ Commit / Rollback
   ▼
호출자
```

같은 구조를 생각할 수 있다.

핵심 비즈니스 Method 안에는 Transaction 관리 코드가 없다.

```java
public void order() {

    decreaseStock();
    createOrder();
}
```

Transaction이라는 횡단 관심사가 Proxy 영역으로 분리된 것이다.

`@Async`, Method Validation, Cache 등도 이런 **Spring이 Bean 호출을 가로채 부가기능을 적용할 수 있는 구조**를 이해하고 나면 훨씬 자연스럽게 볼 수 있다.

---

### 유의사항

Proxy 구조를 이해하면 Spring에서 굉장히 유명한 문제 하나도 자연스럽게 이해할 수 있다.

**자기 자신 내부 호출(Self Invocation)**이다.

다음 코드가 있다고 하자.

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

외부 객체가 `inner()`를 호출하면

```text
Controller
    │
    ▼
UserService Proxy
    │
    ├─ @Transactional 처리
    │
    ▼
UserService.inner()
```

처럼 Proxy를 통과할 수 있다.

그런데 `outer()`가 실행된 뒤 내부에서

```java
inner();
```

를 호출하면 상황이 다르다.

이미 Target 객체 내부에 들어와 있다.

```text
Controller
    │
    ▼
Proxy
    │
    ▼
UserService Target
    │
    │ outer()
    │
    └──▶ inner()
```

`outer()`에서 `inner()`로 가는 호출은 다시 Proxy 밖으로 나갔다 들어오는 것이 아니다.

Target 내부에서

```text
this.inner()
```

에 가까운 직접 호출이 발생한다.

따라서

```text
Proxy
→ 우회
```

하게 된다.

Spring 공식 문서 역시 Proxy 기반 Spring AOP에서는 Target 내부에서 발생한 자기 호출이 Proxy에 의해 다시 intercept되지 않는다고 설명한다.

---

## AOP 사용 흐름 정리

다음 Aspect가 있다고 하자.

```java
@Aspect
@Component
public class LoggingAspect {

    @Pointcut(
        "execution(* com.example.service.*.*(..))"
    )
    public void serviceMethods() {
    }

    @Before("serviceMethods()")
    public void before(
            JoinPoint joinPoint
    ) {

        System.out.println(
            "Method 시작"
        );
    }

    @Around("serviceMethods()")
    public Object around(
            ProceedingJoinPoint joinPoint
    ) throws Throwable {

        long start =
                System.currentTimeMillis();

        try {

            return joinPoint.proceed();

        } finally {

            long elapsed =
                    System.currentTimeMillis()
                    - start;

            System.out.println(
                "실행 시간: "
                + elapsed
            );
        }
    }
}
```

그리고 다음 Method가 있다.

```java
@Service
public class UserService {

    public User getUser(Long id) {

        return ...;
    }
}
```

Controller에서 호출한다.

```java
userService.getUser(10L);
```

전체 흐름은 다음처럼 이해할 수 있다.

```text
Controller

userService.getUser(10)
        │
        ▼
──────────────────────────
      AOP Proxy
──────────────────────────
        │
        ├─ Pointcut 확인
        │
        ├─ @Around 시작
        │
        ├─ @Before 실행
        │
        ▼
──────────────────────────
      Target Bean
──────────────────────────
        │
        ▼
UserService.getUser(10)
        │
        ▼
Return
        │
        ▼
──────────────────────────
      AOP Proxy
──────────────────────────
        │
        ├─ Around 후처리
        │
        ▼
Controller
```

이제

```text
Aspect
Pointcut
Advice
JoinPoint
Target
Proxy
```

라는 용어가 하나의 구조 안에서 연결된다.

---

## 전체 구조

지금까지 배운 Spring의 흐름에 Proxy까지 추가하면 다음과 같이 볼 수 있다.

```text
                 Spring IoC Container

┌────────────────────────────────────────┐
│                                        │
│  Controller Bean                       │
│       │                                │
│       ▼                                │
│  Service Proxy                         │
│       │                                │
│       ├─ Advice                        │
│       │                                │
│       ▼                                │
│  Service Target                        │
│       │                                │
│       ▼                                │
│  Repository Bean                       │
│                                        │
└────────────────────────────────────────┘
```

HTTP Request 흐름으로 보면

```text
Client
  │
  ▼
Tomcat
  │
  ▼
DispatcherServlet
  │
  ▼
Controller
  │
  ▼
Service Proxy
  │
  ├─ Logging
  ├─ Transaction
  ├─ Validation
  ├─ Async
  │
  ▼
Service Target
  │
  ▼
Repository
```

정도로 큰 구조를 생각할 수 있다.

물론 모든 기능이 항상 같은 Proxy 하나에서 동일하게 처리된다는 의미는 아니다.

중요한 것은 **Spring의 여러 선언적 기능이 Bean Method 호출을 가로채는 Proxy 구조와 밀접하게 연결되어 있다**는 점이다.

---

## 정리

Proxy Pattern의 핵심부터 다시 보면

```text
Client
  │
  ▼
Proxy
  │
  ▼
Target
```

이다.

Proxy는 Target 대신 호출을 받아 실제 Method 호출 전후에 추가 기능을 수행할 수 있다.

```text
Proxy

실행 전 기능
     │
     ▼
Target Method
     │
     ▼
실행 후 기능
```

Spring은 이를 Dynamic Proxy 형태로 자동화할 수 있으며 대표적으로 JDK Dynamic Proxy와 CGLIB 기반 Proxy가 사용된다.

그리고 Proxy를 직접 하나씩 작성하지 않고

```text
어디에 적용할 것인가?

무엇을 실행할 것인가?

언제 실행할 것인가?
```

를 선언적으로 분리한 것이 Spring AOP를 이해하는 핵심이다.

```text
Aspect
→ 공통 관심사를 모아놓은 단위

JoinPoint
→ AOP가 적용될 수 있는 Method 실행 지점

Pointcut
→ 어떤 JoinPoint를 대상으로 할 것인지

Advice
→ 실제로 수행할 공통 기능

Target
→ 실제 비즈니스 객체

Proxy
→ Target을 감싸 호출을 가로채는 객체
```

Advice는 실행 시점에 따라

```text
@Before

@After

@AfterReturning

@AfterThrowing

@Around
```

으로 나눌 수 있다.

특히 `@Around`는

```java
joinPoint.proceed();
```

를 통해 실제 Target Method 실행 자체를 제어할 수 있기 때문에 Method 실행 전후를 모두 다룰 수 있다.

그리고 Spring Proxy에서 가장 중요한 주의점은 **Proxy를 통과해야 부가기능이 적용된다는 것**이다.

```text
외부 호출

Caller
  │
  ▼
Proxy
  │
  ▼
Target

→ AOP 적용 가능
```

반면

```text
내부 호출

Target.outer()
    │
    ▼
Target.inner()

→ Proxy 우회
```

가 될 수 있다.

그래서 `@Transactional`, AOP Advice와 같은 Proxy 기반 기능을 사용할 때

> **“Annotation이 붙어 있는가?”**

뿐만 아니라

> **“이 호출이 Proxy를 통과하는가?”**

를 함께 생각해야 한다.

지난 글에서 Spring Container가

```text
Bean 생성
DI
Bean 관리
```

를 담당한다고 했다.

이번 글까지 연결하면 한 단계 더 확장된다.

```text
Spring IoC Container
       │
       ├─ Bean 생성
       ├─ DI
       ├─ Bean 관리
       │
       └─ 필요하면 Proxy 적용
                    │
                    ├─ AOP
                    ├─ Transaction
                    ├─ Validation
                    ├─ Async
                    └─ Cache
```

즉 Spring에서 Proxy는 단순한 디자인 패턴 하나가 아니라,

**Spring의 여러 선언적 기능을 이해하기 위한 핵심 기반 구조**다.

다음에는 이 Proxy 구조 위에서 동작하는 기능 중 하나인 **입력값 검증과 Bean Validation**을 살펴본다.
