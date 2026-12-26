---
title: "Spring Boot 백엔드 이해하기 3 - IoC와 DI"
date: 2026-08-15T11:33:12.252+09:00
series: spring-boot
description: "의존성과 의존성 주입, 제어의 역전, Spring Container가 객체를 만들고 연결하는 방법."
---

지난 글에서는 Spring MVC에서 HTTP Request가 어떻게 우리가 작성한 Controller까지 도달하는지 살펴봤다.

```text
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
Controller
   │
   ▼
Service
   │
   ▼
Repository
```

그리고 한 가지 질문이 남았다.

```java
@RestController
public class UserController {

    private final UserService userService;

    public UserController(UserService userService) {
        this.userService = userService;
    }
}
```

우리는 어디에서도 다음과 같이 객체를 직접 생성하지 않았다.

```java
UserService userService = new UserService();
UserController controller = new UserController(userService);
```

그런데 Spring Boot를 실행하면 `UserController`도 존재하고 `UserService`도 존재한다.

심지어 `UserController` 안에는 필요한 `UserService`까지 이미 들어가 있다.

```text
UserController
      │
      ▼
UserService
```

**이 객체들은 누가 만들고, 누가 서로 연결해주는 걸까?**

이 질문에서 Spring의 핵심 개념인 **DI와 IoC**가 시작된다.

---

## Dependency

DI를 이해하려면 먼저 **Dependency**, 즉 의존성부터 알아야 한다.

의존성이란

> **어떤 객체가 자신의 기능을 수행하기 위해 다른 객체를 필요로 하는 관계**

를 의미한다.

예를 들어 `UserController`가 사용자 조회를 직접 처리하지 않고 `UserService`에게 요청한다고 하자.

```java
public class UserController {

    private UserService userService;

    public User getUser(Long id) {
        return userService.getUser(id);
    }
}
```

`UserController`가 자신의 기능을 수행하려면 `UserService`가 필요하다.

```text
UserController
      │
      │ 사용
      ▼
UserService
```

그래서

> **UserController는 UserService에 의존한다.**

라고 표현한다.

Spring Application에서는 이런 의존 관계가 계속 이어진다.

```text
Controller
   │
   │ 의존
   ▼
Service
   │
   │ 의존
   ▼
Repository
```

Controller는 Service가 필요하고,

Service는 Repository가 필요하다.

여기까지는 자연스럽다.

문제는 다른 곳에 있다.

> **그 필요한 객체를 누가 만들 것인가?**

---

### 직접 객체 생성

Spring이 없는 일반적인 Java 프로그램에서는 필요한 객체를 직접 만들 수 있다.

간단한 예제를 하나 생각해보자.

```java
public interface Americano {
    void get();
}
```

두 가지 구현체가 존재한다.

```java
public class HotAmericano implements Americano {

    @Override
    public void get() {
        System.out.println("Hot Americano");
    }
}
```

```java
public class IceAmericano implements Americano {

    @Override
    public void get() {
        System.out.println("Ice Americano");
    }
}
```

그리고 `Coffee`가 Americano를 사용한다.

Coffee가 사용할 객체까지 직접 만든다면 다음처럼 구현할 수 있다.

```java
public class Coffee {

    private Americano americano;

    public Coffee(String type) {

        if (type.equals("hot")) {
            americano = new HotAmericano();
        } else if (type.equals("ice")) {
            americano = new IceAmericano();
        }
    }

    public void coffeeType() {
        americano.get();
    }
}
```

구조를 보면 Coffee가 Americano를 **사용하면서 동시에 생성까지 담당**하고 있다.

```text
Coffee
   │
   ├─ new HotAmericano()
   │
   └─ new IceAmericano()
```

Coffee는 자신의 기능을 수행하기 위해

```text
Americano를 사용한다.
```

뿐만 아니라

```text
어떤 Americano가 존재하는지

어떤 구현체를 사용할지

그 객체를 어떻게 생성할지
```

까지 알아야 한다.

---

#### 직접 생성의 문제점

새로운 구현체가 추가됐다고 하자.

```java
public class ThinIceAmericano implements Americano {

    @Override
    public void get() {
        System.out.println("Thin Ice Americano");
    }
}
```

그러면 Coffee 역시 수정해야 한다.

```java
if (type.equals("hot")) {

    americano = new HotAmericano();

} else if (type.equals("ice")) {

    americano = new IceAmericano();

} else if (type.equals("thinIce")) {

    americano = new ThinIceAmericano();
}
```

변경된 것은 Americano의 종류인데,

이를 사용하는 Coffee까지 영향을 받았다.

```text
Americano 구현 변경
        │
        ▼
Coffee 수정
```

Coffee가 두 가지 책임을 가지고 있기 때문이다.

```text
Americano 사용
+
Americano 생성
```

그렇다면 이 둘을 분리해볼 수 있다.

---

## Dependency Injection

Coffee가 Americano를 직접 생성하지 않고 외부에서 받도록 바꿔보자.

```java
public class Coffee {

    private final Americano americano;

    public Coffee(Americano americano) {
        this.americano = americano;
    }

    public void coffeeType() {
        americano.get();
    }
}
```

이제 Coffee 안에는

```java
new HotAmericano();
new IceAmericano();
```

같은 코드가 존재하지 않는다.

Coffee가 아는 것은 단순하다.

```java
americano.get();
```

자신에게 들어온 Americano를 사용하면 된다.

어떤 구현체를 사용할지는 외부에서 결정한다.

```java
Coffee hot =
        new Coffee(new HotAmericano());

Coffee ice =
        new Coffee(new IceAmericano());
```

기존 구조가

```text
Coffee
  │
  │ 직접 생성
  ▼
IceAmericano
```

였다면,

이제는

```text
외부
 │
 │ IceAmericano 생성
 │
 ▼
Coffee
```

가 된다.

이렇게

> **객체가 필요한 의존 객체를 직접 생성하지 않고 외부에서 전달받는 것**

을 **Dependency Injection, DI**라고 한다.

이것이 **의존성 주입**이다.

---

### 생성과 사용의 분리

DI를 단순히

> "`new`를 사용하지 않는 방식"

이라고 이해하면 조금 부족하다.

핵심은 **객체를 생성하는 책임과 사용하는 책임을 분리하는 것**이다.

Coffee는 Americano를 사용한다.

```text
Coffee
→ Americano를 사용
```

하지만 어떤 Americano를 생성할지는 다른 곳에서 결정한다.

```text
외부
→ Americano 생성 및 선택
```

따라서 구현체가 바뀌더라도 Coffee 자체를 수정하지 않고 외부의 객체 연결만 바꿀 수 있다.

```text
HotAmericano
      │
      ▼
    Coffee
```

또는

```text
IceAmericano
      │
      ▼
    Coffee
```

처럼 말이다.

객체가 자신의 역할에 조금 더 집중할 수 있게 되는 것이다.

---

### Spring 더하기

여기서 중요한 점이 있다.

다음 코드도 분명 DI다.

```java
Coffee coffee =
        new Coffee(new IceAmericano());
```

Coffee가 IceAmericano를 직접 만들지 않고 외부에서 전달받았기 때문이다.

하지만 아직 객체를 생성하고 연결하는 것은 **개발자**다.

```text
개발자

├─ IceAmericano 생성
├─ Coffee 생성
└─ 두 객체 연결
```

Spring에서는 이 역할까지 Framework가 가져간다.

여기서 **IoC**가 등장한다.

---

## IoC - 제어의 역전

일반적인 Java 프로그램에서는 개발자가 객체의 생성과 연결을 직접 제어한다.

```java
UserRepository repository =
        new UserRepository();

UserService service =
        new UserService(repository);

UserController controller =
        new UserController(service);
```

개발자가

```text
어떤 객체를 만들지

어떤 순서로 만들지

어떤 객체를 넣어줄지

객체를 어떻게 연결할지
```

를 모두 결정한다.

```text
개발자

├─ Repository 생성
├─ Service 생성
├─ Controller 생성
└─ 객체 연결
```

즉 **객체에 대한 제어권이 개발자에게 있다.**

Spring에서는 다르다.

우리는 다음처럼 객체와 객체 사이의 관계만 표현한다.

```java
@Service
public class UserService {

    private final UserRepository userRepository;

    public UserService(UserRepository userRepository) {
        this.userRepository = userRepository;
    }
}
```

`UserService`는

```text
"나는 UserRepository가 필요하다."
```

라는 사실만 표현한다.

실제로

```text
UserRepository를 만들고

UserService를 만들고

UserRepository를 UserService에 넣는 것
```

은 Spring이 담당한다.

```text
Spring Framework

├─ Repository 생성
├─ Service 생성
├─ Controller 생성
└─ 객체 연결
```

즉 객체 생성과 관리에 대한 제어권이

```text
개발자
   │
   ▼
Spring Framework
```

로 넘어간다.

이것이 **Inversion of Control**, 즉 **제어의 역전**이다.

---

## IoC와 DI의 차이

IoC와 DI는 항상 같이 등장하기 때문에 같은 말처럼 느껴지기 쉽다.

하지만 둘은 **같은 상황을 서로 다른 관점에서 바라본 개념**이다.

다음 코드를 다시 보자.

```java
public UserController(UserService userService) {
    this.userService = userService;
}
```

#### UserController의 입장에서 보면

```text
"UserService가 필요한데

내가 만들지 않았다.

밖에서 들어왔다."
```

즉 **의존성을 주입받았다.**

이 관점이 **DI**다.

반대로 Spring Framework의 입장에서 보면

```text
"UserService를 내가 만들고

UserController도 내가 만들고

둘을 내가 연결했다."
```

객체에 대한 제어권을 Framework가 가지고 있다.

이 관점이 **IoC**다.

정리하면 다음과 같다.

```text
IoC
→ 객체 생성과 관리의 제어권은 누구에게 있는가?

DI
→ 객체가 필요한 의존성을 어떻게 전달받는가?
```

즉 Spring에서는

> **IoC라는 큰 원칙을 구현하기 위한 핵심 방법으로 DI를 사용한다.**

라고 이해할 수 있다.

---

## Spring IoC Container

IoC는 하나의 **원칙**이다.

그렇다면 실제로

```text
객체를 생성하고

객체를 저장하고

객체를 연결하고

객체를 관리하는
```

주체가 필요하다.

그것이 **Spring Container**, 정확히는 **IoC Container**다.

```text
Spring IoC Container

┌───────────────────────────────┐
│                               │
│   UserController Bean         │
│           │                   │
│           ▼                   │
│   UserService Bean            │
│           │                   │
│           ▼                   │
│   UserRepository Bean         │
│                               │
└───────────────────────────────┘
```

Spring Container가 담당하는 일을 크게 보면 다음과 같다.

```text
Bean 생성
     │
     ▼
의존 관계 확인
     │
     ▼
DI
     │
     ▼
Bean 보관 및 제공
     │
     ▼
생명주기 관리
```

즉

```text
IoC
→ 객체 제어권을 Framework에 맡기는 원칙

IoC Container
→ 그 원칙을 실제로 수행하는 Spring의 Container
```

라고 구분할 수 있다.

---

### Bean

앞선 글에서 Bean을

> **Spring Container가 관리하는 객체**

라고 설명했다.

이제 왜 Spring이 Bean을 관리하는지가 조금 더 명확해진다.

예를 들어

```java
@Service
public class UserService {
}
```

라는 클래스가 있다고 하자.

Component Scan을 통해 Spring이 이 클래스를 관리 대상으로 발견한다.

```text
@Service
    │
    ▼
Component Scan
    │
    ▼
Bean 대상 발견
    │
    ▼
객체 생성
    │
    ▼
IoC Container에 등록
```

즉 우리가 지금까지 본 내용이 하나로 연결된다.

```text
@Component
@Service
@Controller
@Repository
      │
      ▼
Component Scan
      │
      ▼
Bean 대상 발견
      │
      ▼
IoC Container
      │
      ├─ 객체 생성
      ├─ DI
      └─ Bean 관리
```

Bean이라는 특별한 종류의 Java 객체가 따로 존재하는 것은 아니다.

결국 일반 Java Object지만,

**Spring Container의 관리 대상이 되면 Bean이라고 부르는 것**이다.

---

## DI 방식

Spring에서는 대표적으로 세 가지 방식으로 의존성을 주입할 수 있다.

```text
생성자 주입
필드 주입
Setter 주입
```

각 방식은 결국 같은 일을 한다.

```text
필요한 Bean
    │
    ▼
다른 Bean에 연결
```

하지만 의존성을 표현하는 방법이 다르다.

---

### 생성자 주입

가장 일반적으로 권장되는 방식이다.

```java
@Service
public class StockService {

    private final StockRepository stockRepository;

    public StockService(
            StockRepository stockRepository
    ) {
        this.stockRepository = stockRepository;
    }
}
```

생성자를 보면 바로 알 수 있다.

```text
StockService를 만들기 위해서는
StockRepository가 필요하다.
```

즉 객체가 가진 **필수 의존성**이 생성자에 명확하게 나타난다.

Spring은 `StockService` Bean을 생성할 때 필요한 `StockRepository` Bean을 찾아 전달한다.

```text
StockRepository Bean
        │
        │ 생성자 주입
        ▼
StockService Bean
```


---

#### 생성자 주입과 final

생성자 주입에서는 다음처럼 `final`을 자주 사용한다.

```java
private final StockRepository stockRepository;
```

`StockRepository`는 `StockService`가 만들어질 때 한 번 전달되고 이후 다른 객체로 변경되지 않는다.

```text
StockService 생성
       │
       ▼
StockRepository 주입
       │
       ▼
이후 변경하지 않음
```

의존성이

```text
반드시 존재해야 하고
+
객체가 살아 있는 동안 유지되어야 한다.
```

는 의도를 코드로 명확하게 표현할 수 있다.

---

#### 의존성 가독성

다음 클래스를 보자.

```java
public OrderService(
        UserRepository userRepository,
        ProductRepository productRepository,
        OrderRepository orderRepository
) {
}
```

생성자만 봐도 `OrderService`가 무엇을 필요로 하는지 알 수 있다.

```text
OrderService

├─ UserRepository 필요
├─ ProductRepository 필요
└─ OrderRepository 필요
```

클래스의 의존 관계가 명확하게 드러나는 것이다.

---

#### 테스트 편리성

Spring Container가 없어도 직접 객체를 만들 수 있다.

```java
UserService userService =
        new UserService(fakeUserRepository);
```

운영 환경에서는 실제 Repository를 전달하고

```text
UserService
    │
    ▼
Real Repository
```

테스트에서는 테스트용 객체를 전달할 수 있다.

```text
UserService
    │
    ▼
Fake Repository
```

객체가 자신의 의존성을 직접 생성하지 않기 때문에 가능한 구조다.

---

### Field Injection

Field에 직접 Bean을 주입할 수도 있다.

```java
@Service
public class StockService {

    @Autowired
    private StockRepository stockRepository;
}
```

코드는 굉장히 간단하다.

하지만 의존성이 생성자에 드러나지 않는다.

```java
new StockService();
```

라는 코드만 보면 아무런 의존성이 없는 객체처럼 보이지만,

실제로는 `StockRepository` 없이는 정상적으로 동작하지 않는다.

또한 Field를 `final`로 두기 어렵고,

Spring Container 없이 순수 Java 객체로 테스트하기도 상대적으로 불편하다.

그래서 일반적인 Application 코드에서는 **생성자 주입을 더 권장**한다.

---

### Setter Injection

Setter Method를 통해 의존성을 주입할 수도 있다.

```java
@Service
public class StockService {

    private StockRepository stockRepository;

    @Autowired
    public void setStockRepository(
            StockRepository stockRepository
    ) {
        this.stockRepository = stockRepository;
    }
}
```

흐름은 다음과 같다.

```text
StockService 생성
       │
       ▼
Setter 호출
       │
       ▼
StockRepository 주입
```

생성자 주입과 달리 객체가 먼저 만들어진 후 의존성이 들어간다.

그리고 Setter가 존재하기 때문에 이후 다른 값으로 변경할 수도 있다.

그래서 보통

```text
필수 의존성
→ 생성자 주입

선택적으로 변경 가능한 의존성
→ Setter 주입
```

이라는 식으로 생각할 수 있다.

---

### 세 가지 주입 방식

정리하면 다음과 같다.

| 방식        | 특징                            |
| --------- | ----------------------------- |
| 생성자 주입    | 필수 의존성이 명확하고 `final` 사용 가능    |
| Field 주입  | 코드가 간단하지만 의존성이 숨겨지고 테스트가 불편   |
| Setter 주입 | 객체 생성 이후 선택적으로 의존성을 넣거나 변경 가능 |

일반적인 Spring Application에서는

> **필수 의존성은 생성자 주입을 기본으로 사용한다.**

라고 생각하면 된다.

---

### @Autowired

그렇다면 `@Autowired`는 무엇일까?

간단하게 말하면 Spring에게

> **여기에 필요한 Bean을 주입해야 한다.**

고 알려주는 Annotation이다.

Field Injection에서는

```java
@Autowired
private StockRepository stockRepository;
```

처럼 사용한다.

Setter Injection에서는

```java
@Autowired
public void setStockRepository(
        StockRepository stockRepository
) {
    this.stockRepository = stockRepository;
}
```

처럼 사용할 수 있다.

일반 Java Method는 Spring이 임의로 호출하지 않기 때문에,

Setter Injection에서는 이 Method가 의존성 주입을 위한 Method라는 것을 알려줘야 한다.

---

#### 생성자에는 왜 @Autowired가 없을까?

Spring 코드에서는 다음 형태를 자주 볼 수 있다.

```java
@Service
public class UserService {

    private final UserRepository userRepository;

    public UserService(
            UserRepository userRepository
    ) {
        this.userRepository = userRepository;
    }
}
```

`@Autowired`가 없다.

클래스에 생성자가 하나만 존재하는 경우 Spring은 해당 생성자를 사용해 의존성을 주입할 수 있기 때문에 `@Autowired`를 생략할 수 있다.

그래서 요즘 흔히 보게 되는 구조가

```java
private final UserRepository userRepository;

public UserService(
        UserRepository userRepository
) {
    this.userRepository = userRepository;
}
```

다.

중요한 것은 `@Autowired`라는 Annotation 자체가 아니다.

핵심은

```text
UserService
      │
      │ 필요
      ▼
UserRepository
```

라는 의존 관계가 존재하고,

Spring Container가 그 관계를 찾아 실제 Bean을 연결한다는 것이다.

---

## Spring Container의 실제 모습

지금까지 계속 **Spring Container**라고 불렀다.

Spring에서는 Container 기능의 중심에 `BeanFactory`와 `ApplicationContext`가 있다.

---

### BeanFactory

`BeanFactory`는 Spring Container의 가장 기본적인 Bean 관리 기능을 제공한다.

이름 그대로

```text
Bean 생성
Bean 조회
Bean 관리
```

와 같은 기본적인 역할을 담당한다.

---

### ApplicationContext

실제 Spring Application에서는 일반적으로 **ApplicationContext**를 중심으로 동작한다.

ApplicationContext는 BeanFactory의 Bean 관리 기능을 포함하면서

```text
환경 설정

Event

Message 처리

AOP 지원

다양한 Spring 기능
```

등을 함께 제공한다.

따라서 Spring Boot를 사용하면서 우리가 흔히 말하는

```text
Spring Container
IoC Container
```

는 실제 Application에서는 **ApplicationContext를 중심으로 이해하면 된다.**

---

## Spring Boot가 시작될 때

이제 이전 글에서 봤던 Component Scan과 IoC를 하나로 연결할 수 있다.

Spring Boot Application을 실행하면

```java
SpringApplication.run(
        MyappApplication.class,
        args
);
```

Spring이 Application을 실행하기 위한 Container를 준비한다.

큰 흐름만 보면 다음과 같다.

```text
Spring Boot 실행
      │
      ▼
ApplicationContext 준비
      │
      ▼
Component Scan
      │
      ▼
Bean 대상 탐색
      │
      ▼
Bean 생성
      │
      ▼
의존 관계 확인
      │
      ▼
DI
      │
      ▼
Application 준비 완료
```

즉 HTTP Request가 들어온 뒤에 `UserController`와 `UserService`를 만드는 것이 아니다.

Request가 들어오기 전에 이미 Application의 주요 Bean들이 준비되어 있다.

```text
Application 시작

UserRepository Bean 생성
        │
        ▼
UserService Bean 생성
        │
        ▼
UserController Bean 생성
```

그 이후 HTTP Request가 들어오면 이미 만들어진 Bean들이 사용된다.

```text
HTTP Request
      │
      ▼
UserController Bean
      │
      ▼
UserService Bean
```

---

### Singleton Bean

Spring Container는 기본적으로 Bean을 **Singleton 방식으로 관리**한다.

예를 들어 `UserService`가 여러 곳에서 필요하다고 해보자.

```text
UserController

AdminController

OrderController
```

각각 UserService를 새로 생성한다면

```text
UserService #1
UserService #2
UserService #3
```

처럼 여러 객체가 필요하다.

Spring Container에서는 기본적으로 하나의 Bean을 만들어 여러 곳에서 사용한다.

```text
             UserService Bean
                   ▲
                   │
        ┌──────────┼──────────┐
        │          │          │
UserController  Admin      Order
```

즉 Container가 이미 만들어 놓은 Bean을 필요한 객체에 전달한다.

```text
Bean을 요청할 때마다 새로 생성
X

Container가 관리하는 기존 Bean 제공
O
```

이 구조 덕분에 객체를 반복해서 생성하지 않고 재사용할 수 있다.

---

#### 유의할 점

하나의 Bean을 여러 곳에서 공유한다는 것은 주의할 점도 만든다.

다음과 같은 Service가 있다고 하자.

```java
@Service
public class UserService {

    private String currentUser;
}
```

여러 Request가 동시에 같은 `UserService` Bean을 사용한다면

```text
Request A ──┐
            │
            ▼
       UserService
            ▲
            │
Request B ──┘
```

같은 Field를 공유하게 된다.

따라서 일반적인 Service에서는 Request마다 달라지는 값을 Bean Field에 저장하기보다

```java
public User getUser(Long id) {

    String name = ...;

    ...
}
```

처럼 Method Parameter와 지역 변수를 중심으로 처리하는 것이 자연스럽다.

Spring Bean이 기본적으로 Singleton이라는 사실은 이후 동시성을 이해할 때도 중요한 부분이다.

---

## [참고] 순환 참조

Container가 의존 관계를 자동으로 연결해준다고 해서 어떤 관계든 정상적으로 만들 수 있는 것은 아니다.

다음 구조를 생각해보자.

```text
AService
   │
   ▼
BService
```

그런데 BService 역시 AService를 필요로 한다.

```text
AService
   │
   ▼
BService
   │
   ▼
AService
```

코드로 보면 다음과 같다.

```java
@Service
public class AService {

    private final BService bService;

    public AService(BService bService) {
        this.bService = bService;
    }
}
```

```java
@Service
public class BService {

    private final AService aService;

    public BService(AService aService) {
        this.aService = aService;
    }
}
```

Spring이 `AService`를 만들려고 한다.

```text
AService 생성
   │
   ▼
BService 필요
```

그래서 BService를 만들려고 한다.

```text
BService 생성
   │
   ▼
AService 필요
```

그런데 AService는 아직 만들어지지 않았다.

```text
AService
  ↓
BService
  ↓
AService
  ↓
BService
  ↓
...
```

객체를 정상적으로 조립할 수 없다.

이것을 **Circular Dependency, 순환 참조**라고 한다.

---

### 순환 참조는 단순한 Spring 설정 문제가 아니다

순환 참조가 발생하면

```text
@Autowired를 다른 곳에 붙여볼까?

Setter로 바꿀까?
```

부터 생각하기 쉽다.

하지만 더 중요한 질문이 있다.

> **왜 A와 B가 서로 없으면 존재할 수 없는 구조가 되었을까?**

순환 참조는 객체의 책임과 의존 관계가 지나치게 얽혀 있다는 신호일 수 있다.

```text
A가 B에 의존

B도 A에 의존
```

한다면

```text
공통 책임을 다른 객체로 분리하거나

의존 관계의 방향을 다시 잡거나

Interface나 Event 구조로 역할을 분리하는 것
```

을 고려할 수 있다.

즉 순환 참조는 단순히 Framework가 귀찮게 발생시키는 오류가 아니라,

**객체 설계를 다시 확인해보라는 신호**로 보는 것이 좋다.

---

## Spring의 관계 파악 방법

여기까지 보면 Spring Container가 해야 하는 일이 상당히 많다.

예를 들어 다음 코드를 보자.

```java
@Service
public class UserService {

    private final UserRepository userRepository;

    public UserService(
            UserRepository userRepository
    ) {
        this.userRepository = userRepository;
    }
}
```

Spring은 실행 중에

```text
이 Class가 Bean 대상인가?

어떤 생성자가 존재하는가?

생성자의 Parameter는 무엇인가?

UserRepository Bean이 존재하는가?
```

같은 정보를 알아야 한다.

Java에서는 이를 가능하게 하는 기능 중 하나로 **Reflection**이 있다.

---

## Spring은 객체의 정보를 어떻게 알 수 있을까?

지금까지 Spring Container가 다음과 같은 일을 한다고 했다.

```text
Bean 대상을 찾고

객체를 생성하고

필요한 의존성을 확인하고

다른 Bean을 주입한다.
```

그런데 생각해보면 이것도 신기하다.

다음 코드가 있다고 하자.

```java
@Service
public class UserService {

    private final UserRepository userRepository;

    public UserService(
            UserRepository userRepository
    ) {
        this.userRepository = userRepository;
    }
}
```

Spring은 이 코드를 보고 다음 사실들을 알아내야 한다.

```text
이 Class에는 @Service가 붙어 있다.

UserService에는 생성자가 있다.

생성자에는 UserRepository가 필요하다.

따라서 UserService를 만들기 전에
UserRepository가 필요하다.
```

개발자가 Spring에게 하나씩 알려준 것은 아니다.

그런데 Spring은 어떻게 **Class의 구조를 실행 중에 확인할 수 있을까?**

여기서 Java의 **Reflection**이 등장한다.

---

### Reflection

Reflection은 간단하게 말하면

> **실행 중인 Java 프로그램이 Class의 구조와 정보를 확인하고, 필요한 경우 동적으로 접근하거나 실행할 수 있도록 하는 기능**

이다.

보통 Java 코드를 작성할 때는 이미 어떤 객체와 Method를 사용할지 알고 있다.

```java
UserService userService = new UserService(userRepository);

userService.getUser(10L);
```

컴파일할 때부터

```text
UserService라는 Class를 사용할 것이고

어떤 Constructor를 호출할 것이고

getUser라는 Method를 호출할 것이다.
```

라는 내용이 코드에 직접 작성되어 있다.

하지만, 이를 실행하고자 하는 프레임워크는 이 맥락을 파악하기 위한 수단이 필요하다.

그 방법이 Reflection이다.

실행 중에 Class 자체를 하나의 정보로 가져와서

```text
이 Class의 이름은 무엇인가?

어떤 Constructor가 있는가?

어떤 Field가 있는가?

어떤 Method가 있는가?

어떤 Annotation이 붙어 있는가?
```

등을 확인할 수 있다.

---

#### Class 다루기

예를 들어 다음 Class가 있다고 하자.

```java
@Service
public class UserService {

    private final UserRepository userRepository;

    public UserService(
            UserRepository userRepository
    ) {
        this.userRepository = userRepository;
    }
}
```

Java에서는 다음과 같이 해당 Class의 정보를 가져올 수 있다.

```java
Class<?> clazz = UserService.class;
```

여기서 `clazz`가 `UserService` 객체 자체인 것은 아니다.

```text
UserService Object
→ 실제로 동작하는 객체

Class<UserService>
→ UserService라는 Class에 대한 정보
```

라고 구분하면 된다.

예를 들어

```java
System.out.println(clazz.getName());
```

을 이용하면 Class 이름을 확인할 수 있다.

```text
com.example.service.UserService
```

이제 이 `Class` 객체를 통해 UserService의 구조를 하나씩 들여다볼 수 있다.

---

#### Annotation 확인하기

먼저 Spring 입장에서 생각해보자.

Component Scan을 통해 Class를 찾았다고 하더라도 모든 Class를 Bean으로 만들 필요는 없다.

예를 들어

```java
@Service
public class UserService {
}
```

처럼 Spring이 관리해야 할 대상인지 구분해야 한다.

Reflection을 이용하면 Class에 특정 Annotation이 존재하는지 확인할 수 있다.

개념적인 코드는 다음과 같다.

```java
Class<?> clazz = UserService.class;

boolean isService =
        clazz.isAnnotationPresent(Service.class);
```

결과가 `true`라면

```text
UserService
    │
    ▼
@Service 존재
    │
    ▼
관리할 대상
```

이라고 판단할 수 있다.

즉 우리가 코드에 작성한

```java
@Service
```

는 단순히 사람에게 보여주는 주석이 아니다.

Framework가 Runtime에 읽을 수 있는 **Metadata**로 사용할 수 있다.

---

#### Annotation 유효시점

모든 Annotation을 실행 중에 읽을 수 있는 것은 아니다.

Annotation에는 **Retention 정책**이 있다.

예를 들어 직접 Annotation을 만든다면 다음처럼 작성할 수 있다.

```java
@Retention(RetentionPolicy.RUNTIME)
@Target(ElementType.TYPE)
public @interface MyService {
}
```

여기서

```java
@Retention(RetentionPolicy.RUNTIME)
```

은 이 Annotation 정보를 **Runtime까지 유지하겠다**는 의미다.

그래야 프로그램이 실행된 이후에도 Reflection을 통해

```java
clazz.isAnnotationPresent(MyService.class);
```

처럼 Annotation을 확인할 수 있다. Java Reflection API에서도 런타임에 유지된 Annotation을 조회할 수 있다.

구조적으로 보면

```text
Source Code

@MyService
public class UserService
        │
        ▼
Compile
        │
        ▼
Runtime에도 Annotation 정보 유지
        │
        ▼
Reflection으로 조회
```

가 된다.

이런 Metadata 활용이 Spring의 여러 Annotation 기반 기능을 이해하는 데 중요하다.

---

#### Constructor 다루기

Bean 대상이라는 사실을 알았다고 끝이 아니다.

이제 실제 객체를 만들어야 한다.

Spring이 다음 `UserService`를 만들려고 한다고 하자.

```java
public class UserService {

    private final UserRepository userRepository;

    public UserService(
            UserRepository userRepository
    ) {
        this.userRepository = userRepository;
    }
}
```

그런데 그냥

```java
new UserService();
```

할 수 없다.

생성자에 `UserRepository`가 필요하기 때문이다.

Reflection을 사용하면 Class에 어떤 Constructor가 있는지 확인할 수 있다.

```java
Constructor<?>[] constructors =
        clazz.getDeclaredConstructors();
```

그리고 Constructor의 Parameter 정보도 확인할 수 있다.

```java
Constructor<?> constructor =
        constructors[0];

Class<?>[] parameterTypes =
        constructor.getParameterTypes();
```

`UserService`라면 개념적으로 다음 정보를 얻게 된다.

```text
UserService Constructor

UserService(UserRepository)

          │
          ▼

필요한 Parameter

UserRepository
```

이제 Container 입장에서는

> **"UserService를 만들려면 UserRepository가 필요하구나."**

라는 사실을 알 수 있다.

---

### DI와 Reflection이 연결되는 지점

여기서 앞에서 배운 DI와 연결된다.

Spring Container 안에 이미 다음 Bean이 있다고 해보자.

```text
IoC Container

UserRepository Bean
```

그리고 Reflection으로 `UserService` 생성자를 확인했더니

```text
UserService
     │
     └─ UserRepository 필요
```

라는 사실을 알아냈다.

그러면 Container가 관리하고 있는 Bean 중에서 해당 타입을 찾을 수 있다.

개념적으로는

```text
UserService 생성 필요
        │
        ▼
Constructor 확인
        │
        ▼
UserRepository Parameter 발견
        │
        ▼
Container에서 UserRepository Bean 탐색
        │
        ▼
발견
```

이라는 과정이다.

그리고 찾아낸 객체를 Constructor에 넣어준다.

```text
UserRepository Bean
        │
        │ DI
        ▼
UserService
```

앞에서 이야기했던

> **Spring이 생성자를 보고 필요한 Bean을 넣어준다.**

라는 말이 조금 더 구체적으로 보이기 시작한다.

---

#### Method 다루기

Reflection은 Constructor뿐 아니라 Method도 다룰 수 있다.

예를 들어

```java
public class UserService {

    public void hello() {
        System.out.println("hello");
    }
}
```

가 있다면 Method 정보를 가져올 수 있다.

```java
Method method =
        UserService.class.getDeclaredMethod("hello");
```

그리고 대상 객체를 전달해 Method를 실행할 수도 있다.

```java
method.invoke(userService);
```

일반적인 호출은

```java
userService.hello();
```

지만 Reflection을 이용하면

```text
Method 이름 또는 Metadata 확인
        │
        ▼
Method 객체 획득
        │
        ▼
실행할 객체 전달
        │
        ▼
동적 호출
```

같은 구조를 만들 수 있다.

Java Reflection API는 Class뿐 아니라 Field, Method, Constructor 등을 조사하고 다룰 수 있도록 제공된다.

앞에서 Spring MVC를 살펴볼 때도

```text
HTTP Request
      │
      ▼
Controller Method 탐색
      │
      ▼
Method 실행
```

같은 구조가 있었다.

Framework가 **Runtime에 어떤 객체와 Method를 사용할지 결정해야 하는 곳**에서 Reflection이라는 기술이 중요한 기반 중 하나가 되는 이유다.

---

#### Reflection이 없었다면?

만약 Runtime에 Class 정보를 확인할 방법이 없다고 생각해보자.

그러면 Framework가 다음 코드를 자동으로 처리하기 어렵다.

```java
@Service
public class UserService {

    public UserService(
            UserRepository userRepository
    ) {
    }
}
```

Framework가

```text
@Service가 붙어 있는가?

생성자가 몇 개인가?

어떤 Parameter가 필요한가?

어떤 Method가 있는가?
```

를 알아낼 수 없기 때문이다.

개발자가 모든 관계를 직접 작성해야 할 것이다.

```java
UserRepository repository =
        new UserRepository();

UserService service =
        new UserService(repository);

container.put(
        "userRepository",
        repository
);

container.put(
        "userService",
        service
);
```

Reflection을 활용하면 Framework가 Class의 Metadata를 기반으로 이러한 반복 작업을 자동화할 수 있다.


물론 실제 Spring Container의 Bean 생성 과정은 훨씬 복잡하고, 단순히 Reflection 몇 줄만으로 구성되는 것은 아니다. Spring은 `ApplicationContext`를 통해 Bean의 생성·구성·조립을 관리하고 다양한 Bean lifecycle 및 확장 지점을 함께 제공한다.


여기서 중요한 것은 Spring 내부 구현을 전부 외우는 것이 아니다.

> **Reflection 덕분에 Framework가 개발자가 작성한 Class를 Runtime에 분석하고, 그 정보를 바탕으로 동적인 동작을 수행할 수 있다.**

정도로 이해하면 충분하다.

---

## 정리

이번 글에서 본 개념들은 따로 떨어져 있는 것이 아니다.

하나의 흐름으로 이어진다.

```text
Dependency

객체가 다른 객체를 필요로 한다.
      │
      ▼
DI

필요한 객체를 직접 만들지 않고
외부에서 전달받는다.
      │
      ▼
IoC

객체 생성과 관리의 제어권까지
Framework에게 넘긴다.
      │
      ▼
IoC Container

Bean을 생성하고
의존 관계를 확인하고
DI하고
관리한다.
```

가장 중요한 차이를 다시 정리하면 다음과 같다.

```text
DI
→ 객체 입장

"필요한 객체를 외부에서 받는다."
```

```text
IoC
→ 제어권의 관점

"객체 생성과 관리의 주체가
개발자에서 Framework로 바뀐다."
```

그리고 실제 Spring에서는

```text
ApplicationContext
        │
        ├─ Bean 관리
        ├─ 의존 관계 연결
        ├─ DI
        └─ 생명주기 관리
```

를 중심으로 Spring Container가 구성된다.

결국 우리가 다음과 같이 작성하면

```java
@Service
public class UserService {

    private final UserRepository userRepository;

    public UserService(
            UserRepository userRepository
    ) {
        this.userRepository = userRepository;
    }
}
```

개발자는

> **“UserService는 UserRepository가 필요하다.”**

라는 관계에 집중한다.

Spring이

```text
UserRepository를 찾고

Bean을 준비하고

UserService를 만들고

둘을 연결하고

만들어진 Bean을 관리하는 것
```

을 담당한다.

따라서 Spring의 IoC와 DI는

> **객체의 생성과 조립에 대한 책임을 Framework로 넘기고, 개발자가 각 객체의 역할과 비즈니스 로직에 집중할 수 있게 만드는 Spring의 핵심 구조다.**

그리고 Spring은 Container에서 Bean을 단순히 생성하고 보관하는 데서 끝나지 않는다.

필요하다면 우리가 만든 객체 앞에 **다른 객체를 하나 세워서 호출을 대신 받도록 만들 수도 있다.**

```text
호출자
  │
  ▼
Proxy
  │
  ▼
실제 Bean
```

Spring의

```text
@Transactional
@Async
@Validated
AOP
```

같은 여러 기능을 이해하려면 이 구조가 중요하다.

다음에는 **Proxy Pattern**을 살펴볼 것이다.
