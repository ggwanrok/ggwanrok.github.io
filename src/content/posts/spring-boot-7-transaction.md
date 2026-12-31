---
title: "Spring Boot 백엔드 이해하기 7 - Transaction과 동시성 제어"
date: 2026-08-17T01:05:05.081+09:00
series: spring-boot
description: "@Transactional의 전파와 Rollback 규칙, 동시에 수정되는 데이터를 낙관적 락과 비관적 락으로 지키는 방법."
---

주문 요청 하나가 상품을 조회하고 재고를 줄인 뒤 주문을 생성한다. 재고 감소에는 성공했는데 주문 생성이 실패한다면, 재고는 줄었는데 주문은 없는 상태가 된다. 각각의 Database 작업 자체는 성공했지만, 하나의 비즈니스 작업으로 보면 잘못된 결과다. 우리가 원하는 것은 모두 성공해 전체가 반영되거나, 하나라도 실패하면 전체가 취소되는 것이다.

이처럼 여러 Database 작업을 하나의 논리적인 작업 단위로 묶는 것이 Transaction이다. 그런데 Spring에서 Transaction을 사용하다 보면 곧 더 복잡한 문제가 생긴다.

- `@Transactional`은 어떻게 동작할까?
- Transaction 안에서 다른 `@Transactional` Method를 호출하면 둘은 같은 Transaction일까?
- 새로운 Transaction을 만들 수도 있을까?
- Exception이 발생하면 언제 Rollback될까?
- Transaction을 사용하면 동시성 문제도 해결될까?

지난 글 [JPA와 영속성 컨텍스트](/posts/spring-boot-6-jpa/)에서는 Persistence Context가 Entity를 관리하는 경계로 Transaction이 등장했다. 이 글에서는 위 질문에 차례로 답하고, Transaction만으로 막지 못하는 동시 수정을 Lock으로 제어한다.

## 작업을 하나로 묶는 Transaction

Transaction은 여러 Database 작업을 하나의 작업 단위로 묶는다. 예를 들어 주문을 생성하면서 재고도 감소시켜야 한다고 하자.

```java
public void order(
        Long productId,
        int quantity
) {

    decreaseStock(productId, quantity);

    createOrder(productId, quantity);
}
```

두 작업은 따로 성공해서는 안 된다.

```text
Transaction BEGIN
       │
       ▼
재고 감소
       │
       ▼
주문 생성
       │
       ▼
COMMIT
```

둘 다 정상적으로 수행되면 결과를 확정한다. 반대로 중간에 문제가 발생하면 이미 수행한 변경까지 취소한다.

```text
Transaction BEGIN
       │
       ▼
재고 감소
       │
       ▼
주문 생성
       │
       X
Exception
       │
       ▼
ROLLBACK
```

즉 Transaction은 **여러 Database 작업을 하나의 성공과 실패로 묶는다.**

Transaction의 성질은 흔히 ACID(Atomicity, Consistency, Isolation, Durability)로 표현한다. 각 성질은 [트랜잭션과 직렬 가능성](/posts/transaction-serializability/)에서 다룬다. 이번 글에서 중요하게 볼 것은 두 가지다.

```text
Atomicity
→ 하나의 업무를 어디까지 묶을 것인가?

Isolation
→ 여러 Transaction이 동시에 접근하면 어떻게 할 것인가?
```

첫 번째는 `@Transactional`과 Transaction 전파로 이어지고, 두 번째는 글 후반의 동시성 제어와 Lock으로 이어진다.

## Spring에서의 @Transactional

Spring에서는 Transaction을 직접 열고 닫는 대신 주로 `@Transactional`을 사용한다.

```java
@Transactional
public void order(
        Long productId,
        int quantity
) {

    decreaseStock(productId, quantity);

    createOrder(productId, quantity);
}
```

겉으로 보면 Annotation 하나만 붙였다. 하지만 실제로 필요한 작업은 훨씬 많다.

- Transaction 시작
- Business Logic 실행
- 성공 여부 확인
- flush
- Commit 또는 Rollback
- Transaction 종료

이 코드는 앞에서 본 Proxy가 실행한다.

### @Transactional의 Proxy

Spring에서 일반적인 `@Transactional`은 Proxy를 통해 동작한다.

```text
Caller
   │
   ▼
Transaction Proxy
   │
   ├─ Transaction BEGIN
   │
   ▼
Service Target
   │
   │ Business Logic
   ▼
Transaction Proxy
   │
   ├─ 성공 → COMMIT
   └─ 실패 → ROLLBACK
```

실제 Service Method에는 Transaction 관리 코드가 없다. Proxy가 Method 호출을 먼저 받아 Transaction을 시작하고 실제 Business Logic을 호출한다. 정상적으로 끝나면 Commit한다. RuntimeException이나 Error가 Method 밖으로 나오면 Rollback한다(자세한 규칙은 아래 Exception과 Rollback에서 다룬다).

### 조회만 하는 Transaction

모든 Transaction이 데이터를 변경하는 것은 아니다. 조회만 하는 Method에는 다음과 같이 사용할 수 있다.

```java
@Transactional(readOnly = true)
public User getUser(Long id) {

    return userRepository
            .findById(id)
            .orElseThrow();
}
```

`readOnly = true`는 **이 Transaction은 조회를 목적으로 사용한다.**는 의도를 전달한다. 그래서 조회가 많은 Service라면 Class Level에 기본 설정을 둘 수도 있다.

```java
@Service
@Transactional(readOnly = true)
public class UserService {

    public User getUser(Long id) {

        return userRepository
                .findById(id)
                .orElseThrow();
    }

    @Transactional
    public void changeName(
            Long id,
            String name
    ) {

        User user = userRepository
                .findById(id)
                .orElseThrow();

        user.changeName(name);
    }
}
```

기본적으로는 `UserService`가 `readOnly = true`로 동작하고, 변경이 필요한 Method만 `@Transactional`로 다시 지정하는 방식이다. 다만 `readOnly = true`를 **"INSERT / UPDATE를 절대 실행할 수 없게 Database를 잠가버리는 설정"**처럼 이해해서는 안 된다. Framework와 Persistence Provider에 조회 Transaction이라는 의도를 전달하고 최적화에 활용될 수 있는 설정에 가깝다. Hibernate는 이 설정에서 자동으로 flush하지 않으므로, 위 코드의 `changeName`에서 `@Transactional`을 빠뜨리면 예외도 없이 변경이 Database에 반영되지 않는다.

## Transaction 전파

이제 조금 더 실제적인 상황을 보자. 다음 두 Service가 있다.

```text
OrderService
     │
     ▼
PaymentService
```

둘 다 `@Transactional`이라면 어떻게 될까?

```java
@Transactional
public void order() {

    paymentService.pay();
}
```

```java
@Transactional
public void pay() {

    ...
}
```

질문은 이것이다.

> `pay()`를 호출할 때 새로운 Transaction을 만들까, 아니면 이미 실행 중인 `order()`의 Transaction을 그대로 사용할까?

이 동작을 결정하는 것이 Transaction Propagation, 트랜잭션 전파다.

### REQUIRED

`@Transactional`의 기본 전파 방식은 `REQUIRED`다.

```java
@Transactional(
    propagation = Propagation.REQUIRED
)
```

의미는 간단하다.

```text
기존 Transaction이 있다
→ 거기에 참여한다.

기존 Transaction이 없다
→ 새로운 Transaction을 만든다.
```

예를 들어 `OrderService`에서 Transaction A가 시작되었다.

```text
Transaction A

OrderService.order()
        │
        ▼
PaymentService.pay()
```

`pay()`도 `REQUIRED`라면 새로운 Transaction을 만들지 않는다.

![Transaction A 하나 안에서 OrderService.order()가 PaymentService.pay()를 부르는 구조](./images/spring-boot-7-transaction-1.svg)

둘은 같은 Transaction이다. 따라서 `pay()`에서 문제가 발생하고 Transaction이 Rollback되어야 한다면 주문 과정 전체도 영향을 받는다.

> **호출되는 Method가 Transaction을 하나 더 만드는 것이 아니라, 이미 존재하는 업무 단위에 참여한다.**

### REQUIRES_NEW

그런데 가끔은 내부 작업을 외부 Transaction과 분리하고 싶을 수 있다. 대표적인 예가 감사 기록이나 실패 Log 저장이다.

```text
주문 처리
    ↓
실패
    ↓
주문 Transaction은 Rollback

하지만
실패 기록은 DB에 남기고 싶다.
```

만약 Log 저장도 같은 Transaction을 사용하면 Business 데이터뿐 아니라 Log도 같이 Rollback될 수 있다.

```text
Main Business
      │
      ├─ 주문 변경
      ├─ Log 저장
      │
      X Exception
      │
      ▼
ROLLBACK
```

이럴 때 독립적인 Transaction이 필요할 수 있다.

```java
@Transactional(
    propagation = Propagation.REQUIRES_NEW
)
public void saveLog(...) {

    ...
}
```

`REQUIRES_NEW`는 이름 그대로 새로운 Transaction을 요구한다.

```text
Outer Transaction A
       │
       │ suspend
       ▼
Inner Transaction B
       │
       │ 작업
       ▼
COMMIT / ROLLBACK
       │
       ▼
Outer Transaction A
resume
```

Inner Transaction은 자신의 결과를 독립적으로 결정한다. 예를 들어 다음과 같은 상황이 발생했다고 하자.

```text
Transaction A
주문 처리
     │
     ▼

Transaction B
Audit Log 저장
     │
     ▼
COMMIT

     │
     ▼

Transaction A
Exception
     │
     ▼
ROLLBACK
```

결과는 다음과 같을 수 있다.

```text
주문 데이터
→ Rollback

Audit Log
→ 이미 별도 Transaction에서 Commit
```

Logging 같은 작업에서 독립 Transaction을 사용하는 이유도 바로 이것이다. 바깥 Transaction의 성공 여부와 관계없이 결과를 남겨야 하는 작업을 분리할 수 있다. 물론 새로운 Transaction은 별도의 Database Connection 같은 Resource를 추가로 사용할 수 있기 때문에 모든 내부 호출을 무조건 `REQUIRES_NEW`로 만드는 것은 좋지 않다.

### REQUIRED와 REQUIRES_NEW의 차이

두 개를 그림 하나로 비교하면 명확하다.

```text
# REQUIRED
Outer
  │
  ▼
Transaction A
  │
  ├─ 작업 1
  ├─ Inner
  │    └─ 작업 2
  └─ 작업 3
```

작업 1, 2, 3이 전부 하나의 Transaction이다.

반면 `REQUIRES_NEW`는 다음과 같이 동작한다.

![REQUIRES_NEW에서 Outer의 Transaction A가 작업 1 뒤에 멈추고, Inner의 Transaction B가 따로 COMMIT한 다음, Transaction A가 작업 3을 하고 COMMIT 또는 ROLLBACK하는 순서](./images/spring-boot-7-transaction-2.svg)

이 작업이 바깥 업무와 반드시 함께 성공하고 실패해야 한다면 같은 Transaction에 참여시키고, 정말 독립적으로 확정되어야 하는 작업이라면 별도의 Transaction 경계를 고려한다.

### Self Invocation과 Transaction 설정

여기서 한 가지 주의할 점이 있다. `@Transactional`은 Proxy 기반으로 동작하기 때문에 같은 객체 내부에서 Method를 직접 호출하면 Proxy를 다시 거치지 않는다.

```java
@Transactional
public void outer() {
    inner();
}

@Transactional(
    propagation = Propagation.REQUIRES_NEW
)
public void inner() {
}
```

외부에서 `outer()`를 호출할 때는 Transaction Proxy를 통과하지만, `outer()` 안의 `inner();`는 같은 객체 안에서 직접 호출되므로 Proxy를 다시 통과하지 않는다. 그러면 Proxy가 `inner()`에 선언된 `Propagation.REQUIRES_NEW`를 확인하고 새로운 Transaction을 시작할 기회가 없고, `inner()`는 `outer()`의 Transaction 안에서 그대로 실행된다. [Proxy와 AOP](/posts/spring-boot-4-proxy-aop/)에서 본 **Self Invocation 문제**가 Transaction 설정에서도 그대로 나타난다.

해결 방법도 같다. `inner()`를 다른 Bean으로 옮기고 주입받아 호출하면 Proxy를 통과하므로 새로운 Transaction이 시작된다.

## Exception과 Rollback

Transaction을 사용하면 흔히 이렇게 생각한다.

```text
Exception 발생
→ Rollback
```

### Rollback되는 Exception

하지만 실제로는 조금 더 정확하게 이해해야 한다. Spring의 기본적인 선언적 Transaction에서는 일반적으로 RuntimeException, Error가 Method 밖으로 전파되면 Rollback 대상이 된다. 예를 들어 다음 코드에서는 Transaction이 Rollback된다.

```java
@Transactional
public void order() {

    decreaseStock();

    throw new IllegalStateException();
}
```

반면 Checked Exception은 기본 설정에서 Rollback되지 않고 COMMIT된다. 필요하다면 명시적으로 설정할 수 있다.

```java
@Transactional(
    rollbackFor = Exception.class
)
public void process()
        throws Exception {

    ...
}
```

즉 Transaction의 Rollback은 **Exception이 발생했는가?**만 보는 것이 아니라 어떤 Exception인지, 밖으로 전파되었는지, Rollback 정책은 어떻게 설정했는지도 함께 봐야 한다.

### Exception을 Catch했을 때

다음 코드를 보자.

```java
@Transactional
public void process() {

    try {

        dangerousOperation();

    } catch (Exception e) {

        log.error("작업 실패", e);
    }
}
```

내부에서는 분명 Exception이 발생했다. 하지만 Catch에서 처리한 뒤 Method가 정상적으로 끝났다. Proxy의 관점에서는 Target Method를 호출해 정상 Return한 것처럼 보일 수 있다. 따라서 **예외를 Catch했다고 해서 Transaction도 자동으로 실패 상태가 되는 것은 아니다.**는 점을 주의해야 한다. 데이터 변경을 Rollback해야 하는 실패라면 예외를 다시 던지거나, Transaction 정책을 의도에 맞게 설계해야 한다.

> `dangerousOperation()`이 다른 Bean에 있는 `@Transactional` Method라면 결과가 다르다.
> 기본 전파 방식(`REQUIRED`)에서는 두 Method가 같은 Transaction을 쓴다. 안쪽 Method 밖으로 RuntimeException이 나가면 그 Transaction은 rollback-only로 표시된다.
> 바깥에서 예외를 Catch해도 COMMIT할 때 `UnexpectedRollbackException`이 발생하고, 전체가 Rollback된다.

즉 **Exception 처리 전략**과 **Transaction Rollback 전략**은 서로 분리해서 생각할 수 없다.

## Transaction이 막지 못하는 동시 수정

Transaction으로 묶었다고 Database의 정합성이 모두 지켜지는 것은 아니다. 여러 Transaction이 동시에 같은 데이터를 수정하면 문제가 생긴다.

예를 들어 재고가 10개인 상품을 Transaction A와 B가 거의 동시에 조회하고, 각자 하나씩 줄여 `9`로 저장한다고 하자. 우리가 원하는 결과는 `stock = 8`이지만 최종 결과는 `stock = 9`가 될 수 있다. 하나의 변경 결과가 다른 변경을 덮어버린 것이다. 이를 Lost Update라고 한다.

각 Transaction 내부에서는 문제가 없었다. 둘 다 조회 → 감소 → Commit을 마쳤고, 자신의 입장에서는 정상적인 Transaction이었다. 문제는 두 Transaction 사이의 경쟁이다.

![Transaction A와 Transaction B가 같은 데이터에 접근하는 상황](./images/spring-boot-7-transaction-3.svg)

따라서 `@Transactional`을 붙였다고 해서 모든 동시성 문제가 자동으로 해결되는 것은 아니다. Transaction은 **이 업무를 어디까지 하나의 성공/실패로 묶을 것인가?**를 해결한다. 동시성 제어는 **여러 Transaction이 같은 데이터에 접근할 때 어떻게 충돌을 제어할 것인가?**를 해결한다. 서로 관련되어 있지만 다른 문제다.

동시성 상황에서는 Lost Update뿐 아니라 Non-Repeatable Read, Phantom Read와 같은 여러 이상 현상이 발생할 수 있다. Database의 **Isolation Level**은 이러한 현상을 제어하는 중요한 수단이다. 현상별 예시와 격리수준, Lost Update를 `UPDATE` 한 문장으로 막는 방법은 [이상 현상과 격리수준](/posts/isolation-and-concurrency/)에 있다.

## Optimistic Lock과 Pessimistic Lock

이번 글에서 집중할 문제는 앞에서 살펴본 것처럼 **여러 Transaction이 같은 데이터를 동시에 수정할 때 발생하는 충돌**이다. 누가 먼저 수정했는지 감지해야 할 때가 있고, 내가 수정하는 동안 다른 Transaction이 그 Row를 건드리면 안 될 때가 있다. 이때 JPA에서는 대표적으로 **Optimistic Lock**과 **Pessimistic Lock**을 사용할 수 있다.

### Optimistic Lock

Optimistic Lock, 낙관적 락은 이름 그대로 조금 낙관적인 전략이다.

> **충돌이 자주 발생하지 않을 것이라고 보고, 먼저 Database Row를 잠그지 않은 채 작업한 뒤 수정 시점에 충돌 여부를 확인한다.**

JPA에서는 `@Version`을 사용할 수 있다.

```java
@Entity
public class Product {

    @Id
    private Long id;

    private Integer stock;

    @Version
    private Long version;
}
```

처음 Database 상태가 다음과 같다고 하자.

```text
stock = 10
version = 3
```

Transaction A와 B가 동시에 조회한다.

| Transaction A | Transaction B |
| --- | --- |
| stock = 10 | stock = 10 |
| version = 3 | version = 3 |

A가 먼저 수정한다.

```text
stock = 9
version = 4
```

이제 B가 자신의 변경을 반영하려 한다. B가 읽었던 Version은 `3`이다. 하지만 Database의 현재 Version은 `4`다.

```text
내가 조회했을 때
version = 3

        ↓

현재 Database
version = 4

        ↓

누군가 먼저 수정했다.
```

이 차이를 통해 충돌을 감지할 수 있다. Hibernate는 `UPDATE ... WHERE id = ? AND version = ?`처럼 읽었던 Version을 UPDATE의 조건에 넣고, 바뀐 Row가 없으면 충돌로 판단한다. 같은 방법을 SQL로 직접 작성한 예는 [MVCC, Snapshot Isolation, 낙관적 잠금](/posts/mvcc-snapshot-isolation/)에 있다.

낙관적 락은 처음부터 다른 Transaction의 접근을 막지 않는다.

![A와 B가 모두 조회하고 둘 다 작업할 수 있으며, 수정할 때 충돌을 확인하는 낙관적 락의 흐름](./images/spring-boot-7-transaction-4.svg)

Lock을 먼저 획득하는 대신 **Version을 이용해 내가 읽은 뒤 다른 Transaction이 먼저 수정했는지 확인한다.** 충돌이 발견되면 해당 작업은 `ObjectOptimisticLockingFailureException`으로 실패하게 되고 Application에서 다시 시도할지, 사용자에게 실패를 알릴지 결정해야 한다. 재시도는 `@Version`이 자동으로 해주는 것이 아니다. 필요하다면 별도의 Retry 정책을 만들어야 한다.

### Optimistic Lock이 맞는 상황

예를 들어 한 데이터에 대한 수정 충돌이 비교적 드물다고 하자.

- 조회는 많음
- 동시 수정은 드묾

이런 상황에서 모든 조회부터 Database Lock을 잡아버리면 불필요한 대기가 많아질 수 있다. 낙관적 락은 자유롭게 작업하도록 두고 충돌이 실제로 발생한 경우 감지해서 처리한다. 따라서 **충돌은 드물지만, 발생했을 때 조용히 덮어쓰는 것은 허용할 수 없는 경우**에 사용할 수 있는 전략이다.

### Pessimistic Lock

반대로 충돌 가능성이 높다면 처음부터 접근을 제어할 수도 있다. 이것이 Pessimistic Lock, 비관적 락이다.

> **충돌이 발생할 것이라고 보고, 데이터를 사용하는 동안 Database Lock을 확보하는 방식이다.**

Spring Data JPA에서는 예를 들어 다음처럼 표현할 수 있다.

```java
@Lock(LockModeType.PESSIMISTIC_WRITE)
@Query("""
    select p
    from Product p
    where p.id = :id
""")
Optional<Product> findByIdWithLock(
        @Param("id") Long id
);
```

그리고 Transaction 안에서 사용한다.

```java
@Transactional
public void decreaseStock(
        Long productId,
        int quantity
) {

    Product product =
            productRepository
                .findByIdWithLock(productId)
                .orElseThrow();

    product.decreaseStock(quantity);
}
```

개념적인 흐름은 다음과 같다.

```text
Transaction A
      │
      ▼
Product를 조회하면서 Lock 획득
select ... for update
      │
      ▼
재고 수정
      │
      ▼
COMMIT
      │
      ▼
Lock 해제
```

`select ... for update`는 문장 하나로 읽기와 잠금을 함께 한다. 정확한 SQL은 Database와 Hibernate 버전에 따라 다르다.

그 사이 같은 Row를 `PESSIMISTIC_WRITE`로 조회하려는 Transaction B는 조회에서 기다린다. A가 Commit한 뒤에야 조회가 끝나므로 B는 줄어든 재고를 읽는다.

```text
Transaction A

재고 10을 조회하면서 Row Lock 획득
      │
      │ 10 → 9
      ▼
    COMMIT
      │
      ▼
Lock 해제

Transaction B

findByIdWithLock()으로 같은 Row 조회 시도
      │
      ▼
    대기
      │
      │ A의 COMMIT
      ▼
Lock을 얻고 재고 9를 읽음
      │
      │ 9 → 8
      ▼
    COMMIT
```

B가 `10`을 읽은 채로 기다리는 것이 아니므로 앞의 Lost Update가 생기지 않는다. 이 순서는 PostgreSQL의 기본 격리수준인 Read Committed를 기준으로 한 것이다(PostgreSQL 19 문서). Repeatable Read 이상에서는 기다린 뒤 `9`를 읽는 대신 에러가 난다.

### Pessimistic Lock의 대가

비관적 락은 충돌을 강하게 제어할 수 있다. 하지만 공짜는 아니다. Lock을 잡고 있는 동안 같은 Row를 수정하거나 잠그려는 다른 Transaction은 기다려야 한다. PostgreSQL처럼 MVCC를 사용하는 Database에서 일반 조회는 기다리지 않는다.

```text
Lock 유지 시간 증가
        ↓
다른 Transaction 대기
        ↓
처리량 감소
```

여러 Row를 서로 다른 순서로 Lock하면 Deadlock 가능성도 생긴다. 따라서 **"정합성이 중요하니까 무조건 `PESSIMISTIC_WRITE`"**라고 접근해서는 안 된다. 충돌 빈도와 업무 특성을 보고 선택해야 한다. Deadlock이 생기는 과정과 줄이는 방법은 [Lock, 2PL, 데드락](/posts/lock-2pl-deadlock/)에서 다룬다.

### 두 Lock의 비교

낙관적 락은 **일단 작업하고 나중에 충돌을 확인한다.** 비관적 락은 **먼저 접근을 제어하고 작업한다.**

| 구분 | Optimistic Lock | Pessimistic Lock |
| --- | --- | --- |
| JPA 표현 | `@Version` | `@Lock(LockModeType.PESSIMISTIC_WRITE)` |
| 조회할 때 | Lock 없이 조회하고 자유롭게 작업 | 조회하면서 DB Lock 획득 |
| 수정하고 Commit할 때 | Version이 같으면 성공, 다르면 충돌 | Commit하면 Lock 해제 |
| 동시에 수정하면 | 나중에 반영하려던 작업이 실패 | 다른 Transaction이 Lock이 풀릴 때까지 대기 |
| 맞는 상황 | 동시 수정이 드묾 | 충돌 가능성이 높음 |

## Transaction의 범위

Transaction은 데이터를 안전하게 처리하기 위해 필요하다. 그렇다고 Method 전체를 무조건 길게 Transaction으로 묶는 것이 좋은 것은 아니다. 예를 들어 다음과 같이 진행된다고 하자.

```text
Transaction BEGIN
      │
      ▼
DB 조회
      │
      ▼
외부 API 호출
      │
      │ 5초 대기
      ▼
파일 작업
      │
      ▼
DB 수정
      │
      ▼
COMMIT
```

이처럼 Database와 직접 관계없는 긴 작업이 Transaction 안에 들어가면 Transaction이 필요 이상으로 오래 유지되고, 그동안 Database Connection도 돌려주지 못한다. 요청이 몰리면 다른 요청이 Connection을 기다리게 된다. 긴 Transaction이 Lock과 MVCC에 주는 영향은 [MVCC, Snapshot Isolation, 낙관적 잠금](/posts/mvcc-snapshot-isolation/)에서 다룬다.

그래서 외부 API 호출이나 파일 작업은 가능하면 Transaction 밖에서 처리하고, Transaction의 범위는 **같이 성공하고 실패해야 하는 Business Logic**만큼만 잡는다.

## 정리

`@Transactional`이 맡는 것은 한 Transaction 안의 작업을 함께 반영하거나 함께 취소하는 일까지다. 동시에 들어온 다른 Transaction과 충돌할 때 어떻게 할지는 따로 정해야 한다.

| 상황 | 선택 |
| --- | --- |
| 함께 성공하고 실패해야 함 | 같은 Transaction에 참여(`REQUIRED`) |
| 바깥이 실패해도 기록은 남아야 함 | 다른 Bean의 `REQUIRES_NEW` |
| 동시 수정이 드물고, 실패하면 다시 시도하거나 알릴 수 있음 | `@Version` |
| 같은 Row에 수정이 몰림 | `PESSIMISTIC_WRITE` |
| 외부 API나 파일을 기다려야 함 | Transaction 밖에서 처리 |

Rollback이 예상과 다르면 호출이 Proxy를 지났는지, 예외가 Method 밖으로 나갔는지, 그 예외가 Rollback 대상인지 차례로 확인한다.

HTTP 요청으로 시작한 변경은 이렇게 Controller와 Service를 거쳐 DB에 확정된다. 여러 Transaction을 동시에 실행해도 결과가 올바른지 판단하는 기준은 [트랜잭션과 직렬 가능성](/posts/transaction-serializability/)에서, Database가 Lock으로 순서를 지키는 방법은 [Lock, 2PL, 데드락](/posts/lock-2pl-deadlock/)에서 이어서 다룬다.
