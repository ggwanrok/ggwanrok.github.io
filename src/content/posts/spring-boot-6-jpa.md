---
title: "Spring Boot 백엔드 이해하기 6 - JPA와 영속성 컨텍스트"
date: 2026-08-17T00:19:36.738+09:00
series: spring-boot
description: "ORM과 JPA, Hibernate, Entity, EntityManager와 Persistence Context."
---

지난 글에서는 외부에서 들어온 데이터를 DTO로 받고, Validation을 거쳐 Application 내부로 전달하는 과정을 살펴봤다.

```text
Client
  │
  ▼
Request DTO
  │
  ▼
Controller
  │
  ▼
Service
  │
  ▼
Entity
```

여기서 마지막에 **Entity**라는 객체가 등장했다.

DTO가 외부와 데이터를 주고받기 위한 객체라면, Entity는 Application 내부의 데이터를 표현하면서 Database와 연결되는 객체라고 했다.

그런데 아직 중요한 질문이 남아 있다.

다음 코드를 보자.

```java
@Transactional
public void changeName(
        Long userId,
        String newName
) {

    User user = userRepository
            .findById(userId)
            .orElseThrow();

    user.changeName(newName);
}
```

우리는 직접 다음 SQL을 작성하지 않았다.

```sql
UPDATE users
SET name = ?
WHERE id = ?;
```

심지어 변경한 객체를 다시

```java
userRepository.save(user);
```

하지도 않았다.

그런데 Transaction이 정상적으로 종료되면 Database의 `name`이 변경될 수 있다.

우리가 한 일이라고는

```java
user.changeName(newName);
```

으로 **Java Object의 상태를 변경한 것뿐이다.**

어떻게 객체의 변경이 Database의 변경으로 이어지는 걸까?

이번 글에서는 이 질문을 중심으로 JPA를 살펴본다.

---

## Java Object와 관계형 Database

Java Application은 데이터를 객체로 다룬다.

```java
User user;
Product product;
Order order;
```

그리고 객체끼리 관계를 맺을 때도 다른 객체를 직접 참조한다.

```java
product.getUser();
```

Java 입장에서는 자연스럽게 다음처럼 생각할 수 있다.

```text
Product Object
      │
      │ reference
      ▼
User Object
```

하지만 관계형 Database는 객체를 알지 못한다.

Database는 데이터를 Table과 Row로 표현한다.

```text
users

id | name
---+------
1  | Alice
```

```text
products

id | name     | user_id
---+----------+--------
10 | Keyboard | 1
```

그리고 두 데이터 사이의 관계도 객체 Reference가 아니라 **Foreign Key**로 표현한다.

```text
products.user_id
       │
       ▼
users.id
```

즉 같은 데이터를 다루고 있지만 두 세계의 표현 방식은 다르다.

```text
Java
─────────────────
Object
Reference
Collection
```

```text
Database
─────────────────
Table
Row
Foreign Key
```

이 차이를 개발자가 직접 해결한다고 생각해보자.

Java에서

```java
User user = new User("Alice");
```

라는 객체를 만들었다면 Database에 저장하기 위해 직접 INSERT SQL을 작성해야 한다.

```sql
INSERT INTO users(name)
VALUES ('Alice');
```

객체의 상태를 변경한다면

```java
user.changeName("Bob");
```

이번에는 UPDATE SQL을 작성해야 한다.

```sql
UPDATE users
SET name = 'Bob'
WHERE id = 1;
```

Java에서는 객체를 중심으로 개발하고 싶은데 Database와 이야기할 때마다 다시 Table, Column, Foreign Key, SQL의 관점으로 내려가야 한다.

이 둘 사이를 연결하기 위해 등장한 것이 **ORM**이다.

---

## ORM과 JPA

ORM은 **Object-Relational Mapping**의 약자다.

말 그대로 객체와 관계형 Database를 연결한다.

예를 들어 Java에 다음 객체가 있다고 하자.

```java
public class User {

    private Long id;
    private String name;
    private String email;
}
```

Database에는 다음 Table이 있다.

```text
users

id
name
email
```

ORM은 둘 사이의 대응 관계를 정의한다.

```text
Java                     Database

User                     users
────                     ─────

id       ──────────────▶ id

name     ──────────────▶ name

email    ──────────────▶ email
```

그러면 Application에서는 Database Row보다 Java Object를 중심으로 코드를 작성할 수 있다.

```java
User user = ...;

user.changeName("Bob");
```

ORM이 이 객체와 Database 사이의 관계를 관리한다.

따라서 ORM을 단순히

> SQL을 작성하지 않아도 되는 기술

이라고만 이해하면 조금 부족하다.

ORM의 더 중요한 목적은

> **관계형 Database의 데이터를 Application에서는 객체로 다룰 수 있게 만드는 것**

이다.

Java에서는 이러한 ORM 사용 방법을 표준화한 **JPA**를 사용한다.

---

## JPA, Hibernate, Spring Data JPA

JPA를 공부하면 다음 이름들이 함께 등장한다.

```text
Spring Data JPA
JPA
Hibernate
JDBC
```

비슷해 보이지만 역할은 서로 다르다.

**JPA**는 Java에서 ORM을 사용하기 위한 표준이다.

```java
@Entity
@Id
@ManyToOne
@OneToMany
```

같은 Annotation이나

```java
EntityManager
```

같은 핵심 API의 규칙을 정의한다.

하지만 JPA 자체가 실제로 SQL을 만들고 Database와 통신하는 Engine은 아니다.

JPA는

```text
"Java ORM은 이런 방식으로 동작하자."
```

라는 규칙에 가깝다.

그 규칙을 실제로 구현하는 대표적인 구현체가 **Hibernate**다.

Hibernate는 실제로 Entity의 상태를 관리하고, 필요한 SQL을 만들고, 연관 Entity의 Loading 등을 처리한다.

그리고 최종적으로 Database와 통신할 때는 JDBC를 사용한다.

```text
JPA
 │
 │ 표준
 ▼
Hibernate
 │
 │ 구현
 ▼
JDBC
 │
 ▼
Database
```

Spring에서는 그 위에 **Spring Data JPA**라는 추상화를 하나 더 제공한다.

우리가 흔히 사용하는 것이 바로 Repository다.

```java
public interface UserRepository
        extends JpaRepository<User, Long> {
}
```

구현 Class를 작성하지 않았는데도

```java
userRepository.save(user);
userRepository.findById(id);
userRepository.findAll();
userRepository.delete(user);
```

를 사용할 수 있다.

결국 큰 구조는 다음과 같다.

```text
Service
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
Database
```

정리하면

```text
Spring Data JPA
→ JPA를 편리하게 사용하기 위한 Spring의 추상화

JPA
→ Java ORM 표준

Hibernate
→ JPA의 대표적인 구현체

JDBC
→ Java와 DB가 실제로 통신하기 위한 API
```

다.

---

## JPA가 관리하는 객체, Entity

JPA가 Database와 연결해서 관리하는 Java Object를 **Entity**라고 한다.

```java
@Entity
@Table(name = "users")
public class User {

    @Id
    @GeneratedValue(
        strategy = GenerationType.IDENTITY
    )
    private Long id;

    @Column(nullable = false)
    private String name;

    private String email;
}
```

이 Entity는 Database의 `users` Table과 연결된다.

```text
User Entity             users Table

id       ─────────────▶ id

name     ─────────────▶ name

email    ─────────────▶ email
```

`@Entity`는 해당 Class를 JPA Entity로 사용한다는 의미다.

`@Id`는 Entity를 식별할 값을 지정한다.

```java
@Id
private Long id;
```

`@GeneratedValue`를 사용하면 ID 생성 전략도 지정할 수 있다.

```java
@Id
@GeneratedValue(
    strategy = GenerationType.IDENTITY
)
private Long id;
```

Column의 세부 조건도 표현할 수 있다.

```java
@Column(
    name = "user_name",
    nullable = false,
    length = 50
)
private String name;
```

Enum도 Mapping할 수 있다.

```java
@Enumerated(EnumType.STRING)
private ProductStatus status;
```

```java
public enum ProductStatus {

    ON_SALE,
    SOLD_OUT,
    DISCONTINUED
}
```

그러면 Database에는

```text
ON_SALE
SOLD_OUT
DISCONTINUED
```

처럼 값 자체가 저장된다.

Enum 순서를 숫자로 저장하는 `ORDINAL`은 Enum의 순서가 바뀌면 기존 데이터의 의미까지 달라질 수 있기 때문에 일반적으로 `STRING`을 사용하는 편이 안전하다.

여기까지 보면 JPA가

```text
Java Field
    ↕

DB Column
```

을 연결한다는 것은 이해할 수 있다.

하지만 실제 Application의 객체는 혼자 존재하지 않는다.

**객체는 다른 객체와 관계를 가진다.**

그리고 이 관계를 어떻게 표현하는지가 ORM에서 굉장히 중요하다.

---

### Entity의 연관관계

사용자와 상품이 있다고 해보자.

한 사용자가 여러 상품을 등록할 수 있다.

Database에서는 이런 구조가 된다.

```text
users
────────────────
id | name

1  | Alice
```

```text
products
──────────────────────────
id | name     | user_id

10 | Keyboard | 1
11 | Mouse    | 1
```

`products.user_id`가 `users.id`를 가리킨다.

```text
products.user_id ──────▶ users.id
```

Database에서는 아주 자연스럽다.

그런데 Java Entity에서도 이 관계를 그대로 ID로 표현한다고 해보자.

```java
@Entity
public class Product {

    private Long id;

    private String name;

    private Long userId;
}
```

이제 Product를 조회했다.

```java
Product product = productRepository
        .findById(productId)
        .orElseThrow();
```

Product를 등록한 사용자가 필요하다.

하지만 Product가 가지고 있는 것은

```java
Long userId;
```

뿐이다.

따라서 다시 User를 조회해야 한다.

```java
Long userId = product.getUserId();

User user = userRepository
        .findById(userId)
        .orElseThrow();
```

코드의 사고방식도 결국 이렇다.

```text
이 Product의 사용자는 누구지?
        ↓
user_id가 몇 번이지?
        ↓
그 ID로 User를 다시 조회하자.
```

Java Object를 사용하고 있지만 여전히 **Database의 Foreign Key를 중심으로 사고하고 있는 것**이다.

ORM을 사용하는 목적을 생각하면 조금 아쉽다.

Product와 User가 실제로 관계가 있다면 Java에서도 그냥 **Product가 User 객체를 참조하도록 만들면 되지 않을까?**

JPA의 연관관계 Mapping이 여기서 등장한다.

---

#### Foreign Key를 Object Reference로

Product를 다음과 같이 만들 수 있다.

```java
@Entity
public class Product {

    @Id
    @GeneratedValue
    private Long id;

    private String name;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "user_id")
    private User user;
}
```

이제 `Product`는 `userId`라는 숫자를 가지고 있지 않는다.

대신 실제 `User` 객체를 참조한다.

Database 구조는 그대로다. Database에서는 여전히 `products.user_id`라는 Foreign Key가 `users.id`를 가리킨다.

JPA는 이 두 표현을 연결한다.

```text
Java                           Database

Product.user                  products.user_id
     │                              │
     ▼                              ▼
   User                           users.id
```

즉 **연관관계 Mapping은 Database의 Foreign Key 관계를 Java에서는 Object Reference로 사용할 수 있도록 연결하는 것**이다.

이제 사용자가 필요하면

```java
User user = product.getUser();
```

라고 하면 된다.

이름까지 필요하다면

```java
String userName =
        product.getUser().getName();
```

처럼 객체의 관계를 따라갈 수 있다.

이처럼 연관된 객체를 Reference를 따라 탐색하는 것을 **객체 그래프 탐색**이라고 볼 수 있다.

결국 Database에서는 Foreign Key로 표현되는 관계를 Application에서는 `Product → User`라는 객체 관계로 사용할 수 있게 되는 것이다.

##### ManyToOne은 관계를 바라보는 방향이다

한 User가 여러 Product를 등록할 수 있다고 하자.

```text
Product ─┐
Product ─┼──▶ User
Product ─┘
```

Product의 입장에서는 여러 Product가 하나의 User를 참조하므로 `ManyToOne` 관계다.

```java
@ManyToOne(fetch = FetchType.LAZY)
@JoinColumn(name = "user_id")
private User user;
```

`@JoinColumn(name = "user_id")`은 이 객체 관계가 Database에서는 `products.user_id`라는 Foreign Key로 표현된다는 의미다.

즉 `@ManyToOne`은 Database의 다대일 관계를 **Product에서 User로 향하는 Object Reference**로 표현하는 방법이다.

##### 반대 방향이 필요하면 OneToMany를 추가한다

현재 `Product.user`만 존재한다면 객체를 탐색할 수 있는 방향은 다음과 같다.

```text
Product ─────▶ User
```

그런데 반대로

> 이 User가 등록한 Product들은 무엇인가?

도 객체에서 탐색하고 싶을 수 있다.

이 경우 User에도 관계를 추가한다.

```java
@Entity
public class User {

    @Id
    private Long id;

    private String name;

    @OneToMany(mappedBy = "user")
    private List<Product> products
            = new ArrayList<>();
}
```

이제 `user.getProducts()`를 통해 반대 방향으로도 탐색할 수 있다.

```text
Product ─────▶ User
   ▲            │
   └────────────┘
      products
```

이처럼 같은 관계를 객체에서 양쪽 방향으로 탐색할 수 있도록 만든 것을 **양방향 연관관계**라고 한다.

여기서 중요한 것은 **Database의 관계까지 두 개가 된 것은 아니라는 점**이다.

Database에서는 여전히 하나의 Foreign Key만 관계를 표현한다.

```text
products.user_id ─────▶ users.id
```

Java에서 같은 관계를 양쪽으로 탐색하기 위해 `Product.user`와 `User.products`라는 두 Reference를 둔 것이다.

그렇다면 새로운 문제가 생긴다.

> 두 Reference 중 어느 쪽의 변경을 실제 Foreign Key 변경으로 봐야 할까?

여기서 **연관관계의 주인**이 필요해진다.

##### 왜 연관관계의 주인이 필요할까?

객체에는 이제 관계가 두 군데 존재한다.

```java
Product.user
```

```java
User.products
```

그런데 Database에서 실제 관계를 결정하는 값은 하나다.

```text
products.user_id
```

그렇다면 JPA 입장에서는 문제가 생긴다.

예를 들어

```java
product.setUser(user);
```

로 `Product.user`를 변경했다.

동시에

```java
user.getProducts().add(product);
```

로 `User.products`도 변경할 수 있다.

그러면 JPA는 어느 변경을 기준으로 `products.user_id`를 수정해야 할까?

```text
Product.user 변경
        │
        ├──── 누가 FK를 바꾸지?
        │
User.products 변경
```

Database의 FK는 하나이기 때문에 **FK 변경의 기준도 하나로 정해야 한다.**

이 기준이 바로 **연관관계의 주인**이다.

현재 FK는 `products` Table에 있다.

```text
products.user_id
```

그래서 이 FK와 직접 연결된

```java
@ManyToOne
@JoinColumn(name = "user_id")
private User user;
```

즉 `Product.user`가 관계를 관리한다.

반대쪽은

```java
@OneToMany(mappedBy = "user")
private List<Product> products;
```

처럼 `mappedBy`를 사용한다.

여기서

```java
mappedBy = "user"
```

의 `user`는 `Product` Class 안에 있는 다음 Field 이름을 의미한다.

```java
private User user;
```

전체 구조를 보면 간단하다.

```text
User

@OneToMany(mappedBy = "user")
List<Product> products
          │
          │ 반대편 관계
          ▼

Product

@ManyToOne
User user
          │
          │ FK 변경 기준
          ▼

products.user_id
```

즉 `mappedBy`는

> **내가 이 관계의 FK를 직접 관리하는 쪽이 아니다. 실제 관계는 상대 Entity의 `user` Field가 관리한다.**

라는 뜻이다.

연관관계의 주인은 이름 때문에 중요한 Entity를 고르는 개념처럼 보이지만 사실 훨씬 단순하다.

> **Database의 FK 값을 어떤 객체 Field의 변경을 기준으로 수정할 것인가?**

를 결정하는 개념이다.


---

#### DB 관계와 Java 객체 상태는 다른 문제다

여기서 자주 헷갈리는 부분이 하나 있다.

FK를 관리하는 쪽이 `Product.user`라면 Database 관계를 만들 때는 다음 코드가 중요하다.

```java
product.setUser(user);
```

그런데 실제 JPA 코드를 보면 양쪽을 모두 변경하는 경우가 많다.

```java
user.getProducts().add(product);

product.setUser(user);
```

혹은 아예 편의 Method를 만든다.

```java
public void addProduct(Product product) {

    products.add(product);
    product.setUser(this);
}
```

왜 `User.products`까지 수정할까?

**DB의 Foreign Key를 변경하기 위해서가 아니다.**

현재 Java Object의 상태를 일치시키기 위해서다.

예를 들어 이것만 실행했다고 하자.

```java
product.setUser(user);
```

현재 Product에서는 User를 정상적으로 볼 수 있다.

```java
product.getUser();
```

```text
Product ─────▶ User
```

하지만 User 객체의 Collection에는 아직 Product가 없을 수 있다.

```java
user.getProducts();
```

```text
User

products = []
```

즉 현재 Java Heap에서는 같은 관계를 바라보는 두 객체의 상태가 서로 맞지 않는다.

```text
Product
   │
   └─────▶ User

User
   │
   └─────▶ products에는 Product 없음
```

그래서 양방향 관계를 사용한다면 양쪽 Reference를 함께 맞춰준다.

```java
public void addProduct(Product product) {

    products.add(product);
    product.setUser(this);
}
```

그 결과

```text
Product ─────▶ User
   ▲             │
   └─────────────┘
     products
```

처럼 현재 Object Graph도 일관된 상태가 된다.

따라서 두 개를 구분하면 된다.

```text
Product.user 변경
→ Database FK 변경의 기준
```

```text
User.products도 함께 변경
→ 현재 Java Object 상태의 일관성 유지
```

**DB에 관계를 두 번 저장하는 것이 아니다.**
>실제 데이터베이스에는 연관관계의 주인만을 기준으로 반영된다.

이 구분이 양방향 연관관계를 이해할 때 가장 중요하다.

---

#### 연관관계는 결국 객체 중심의 코드를 만든다

결국 연관관계 Mapping의 효과는 단순히 Foreign Key를 감춰주는 데 있지 않다.

연관관계가 없다면 다른 Entity가 필요할 때 ID를 꺼내 다시 Repository를 호출해야 한다.

```java
Long userId = product.getUserId();

User user = userRepository
        .findById(userId)
        .orElseThrow();
```

반면 연관관계가 Mapping되어 있다면 Domain의 관계를 그대로 따라갈 수 있다.

```java
User user = product.getUser();
```

즉 Application의 사고방식이

```text
Product
   ↓
userId
   ↓
Repository
   ↓
User
```

에서

```text
Product
   ↓
User
```

로 바뀐다.

`product.getUser()`처럼 Domain의 관계가 코드에 그대로 드러나면서, 개발자는 Foreign Key를 직접 추적하기보다 객체 그래프를 따라 비즈니스 로직을 작성할 수 있게 된다.

이것이 JPA가 단순한 SQL 생성 도구가 아니라 ORM인 이유 중 하나다.

#### 지연로딩

연관관계를 만들면서 객체 관점에서는 상당히 편해졌다.

```java
product.getUser();
```

하지만 새로운 문제가 생긴다.

Product를 조회한다고 해서 항상 User 정보까지 필요한 것은 아니다.

```java
Product product = productRepository
        .findById(id)
        .orElseThrow();

System.out.println(product.getName());
```

여기에서는 Product의 이름만 필요하다.

연관관계가 있다는 이유만으로 User까지 항상 조회하면 불필요한 Database 접근이 발생할 수 있다.

그래서 JPA에서는 **연관 Entity를 언제 가져올 것인지**도 결정할 수 있다.

```java
@ManyToOne(fetch = FetchType.LAZY)
@JoinColumn(name = "user_id")
private User user;
```

`LAZY`는 연관 Entity의 실제 조회를 필요한 시점까지 미룬다.

Product를 조회한 시점에는

```text
Product
   │
   ▼
User를 가리킬 수 있음

하지만 실제 User 데이터는
아직 필요하지 않음
```

상태로 둘 수 있다.

나중에

```java
product.getUser().getName();
```

처럼 실제 User 정보가 필요해지면 그때 데이터를 가져온다.

이 과정에는 Proxy가 사용될 수 있다.

```text
Product
   │
   ▼
User Proxy
   │
   │ 실제 정보 필요
   ▼
User Loading
```

앞에서 공부했던 Spring AOP Proxy와 이름은 같지만 목적은 다르다.

```text
Spring AOP Proxy
→ Method 호출을 가로채 부가기능 적용

JPA Lazy Proxy
→ 연관 Entity의 실제 조회 시점을 지연
```

그리고 여기서 자연스럽게 다음 질문이 생긴다.

우리는 지금

```text
User
Product
Product.user
User.products
```

처럼 여러 Entity와 그 관계를 객체로 다루고 있다.

또 JPA는 어떤 Entity는 이미 조회했다고 기억하고, 어떤 Entity는 나중에 조회하며, 객체의 변경까지 추적한다.

**대체 누가 이 Entity들을 계속 관리하고 있는 걸까?**

여기서 JPA의 핵심인 **EntityManager와 Persistence Context**가 등장한다.

---

## EntityManager와 Persistence Context

JPA에서 Entity를 관리하는 핵심 Interface가 `EntityManager`다.

대표적으로 다음 작업을 수행한다.

```java
em.persist(user);
```

새로운 Entity를 관리 대상으로 만든다.

```java
em.find(User.class, id);
```

Entity를 조회한다.

```java
em.remove(user);
```

Entity를 삭제 대상으로 만든다.

```java
em.flush();
```

현재 변경 내용을 Database와 동기화한다.

하지만 EntityManager 자체를 단순히

> SQL을 실행하는 객체

라고 이해하면 JPA의 핵심을 놓치게 된다.

EntityManager는 Entity를 **Persistence Context**, 영속성 컨텍스트라는 공간에서 관리한다.

영속성 컨텍스트는 쉽게 말하면

> **Entity를 보관하고 상태를 추적하면서 Database와 동기화하기 위한 JPA의 관리 공간**

이다.

```text
EntityManager
      │
      ▼
Persistence Context

┌───────────────────────────┐
│                           │
│ User Entity               │
│ Product Entity            │
│                           │
│ 1차 cache                 │
│ 상태 추적                   │
│ 변경 감지                   │
│ 쓰기 지연                   │
│                           │
└───────────────────────────┘
      │
      ▼
Database
```

이 구조 때문에 JPA는 단순한 SQL Mapper와 다르다.

단순히

```text
Method 호출
   ↓
SQL 실행
```

으로 끝나는 것이 아니다.

JPA는

```text
Entity 조회
   ↓
Persistence Context에서 관리
   ↓
Entity 사용
   ↓
상태 변경
   ↓
변경 추적
   ↓
Database와 동기화
```

라는 흐름을 가진다.

---

### Entity의 상태

모든 Entity가 항상 Persistence Context의 관리 대상은 아니다.

Entity와 Persistence Context의 관계에 따라 상태가 나뉜다.

```text
          persist / find

Transient ─────────────▶ Managed
비영속                    영속
                           │
                     detach / clear
                           │
                           ▼
                        Detached
                         준영속

Managed ── remove ─────▶ Removed
                         삭제
```

Java에서 객체만 생성한 상태는 **비영속**이다.

```java
User user = new User("Alice");
```

아직 JPA는 이 객체를 관리하지 않는다.

```text
Java Heap

User
```

이 Entity를

```java
em.persist(user);
```

로 Persistence Context에 등록하거나

```java
em.find(User.class, 1L);
```

로 Database에서 조회하면 **영속 상태**가 된다.

```text
Persistence Context

┌──────────────────┐
│ User(id = 1)     │
└──────────────────┘
```

영속 상태가 중요한 이유는 **JPA가 이 Entity의 상태를 계속 관리하기 시작하기 때문**이다.

반대로

```java
em.detach(user);
```

하면 특정 Entity를 관리 대상에서 제외할 수 있고,

```java
em.clear();
```

하면 현재 Persistence Context를 비울 수 있다.

객체 자체가 사라지는 것은 아니지만 더 이상 현재 Persistence Context가 상태를 추적하지 않는다.

---

### 왜 Entity를 관리할까?

Persistence Context가 굳이 Entity를 계속 관리하는 이유가 있다.

대표적으로 다음 기능이 가능해진다.

```text
1차 Cache
Entity 동일성
Dirty Checking
Write-Behind
Lazy Loading
```

이 기능들은 따로 떨어진 기능처럼 보이지만 사실 모두

> **JPA가 Entity를 일회성 데이터가 아니라 관리 중인 객체로 취급한다.**

는 하나의 특징에서 나온다.

---

#### 1차 Cache와 동일성

다음 Entity를 조회한다고 하자.

```java
User user1 =
        em.find(User.class, 1L);
```

Persistence Context에 해당 Entity가 없다면 Database에서 조회한다.

```text
Persistence Context
      │
      │ 없음
      ▼
Database
      │
      ▼
User(id = 1)
```

그리고 가져온 Entity를 Persistence Context에 보관한다.

```text
Persistence Context

PK       Entity
──────────────────
1        User(...)
```

같은 Entity를 다시 조회한다.

```java
User user2 =
        em.find(User.class, 1L);
```

이번에는 Persistence Context에서 먼저 찾을 수 있다.

```text
find(User, 1)
      │
      ▼
Persistence Context
      │
      ▼
User(id = 1)
```

이것이 **1차 Cache**다.

Redis처럼 여러 요청이 공유하는 별도의 Cache와는 다르다.

현재 Persistence Context 안에서 Entity를 관리하기 위한 Cache다.

또 같은 Persistence Context에서 같은 PK를 조회하면 하나의 관리 Entity를 사용한다.

```java
User user1 = em.find(User.class, 1L);
User user2 = em.find(User.class, 1L);
```

일반적으로

```java
user1 == user2
```

가 성립한다.

Database의

```text
users.id = 1
```

이라는 하나의 Record를 Application에서도 하나의 Entity Instance로 관리하는 것이다.

---

#### Dirty Checking

이제 글 처음에 봤던 코드로 돌아가자.

```java
@Transactional
public void changeName(
        Long userId,
        String newName
) {

    User user = userRepository
            .findById(userId)
            .orElseThrow();

    user.changeName(newName);
}
```

조회된 `user`는 현재 Persistence Context가 관리하는 **Managed Entity**다.

처음 조회한 상태가

```text
User

name = Alice
```

였다고 하자.

Service에서

```java
user.changeName("Bob");
```

을 실행한다.

현재 객체의 상태는

```text
User

name = Bob
```

으로 바뀐다.

JPA는 Managed Entity의 상태를 추적하고 있기 때문에 이 변경을 발견할 수 있다.

```text
처음 상태
Alice

    ↓

현재 상태
Bob

    ↓

변경 발견
```

그리고 Database와 동기화하는 과정에서 필요한 UPDATE SQL을 만든다.

```sql
UPDATE users
SET name = 'Bob'
WHERE id = 1;
```

이것이 **Dirty Checking**, 변경 감지다.

따라서 JPA의 수정에서는

```text
UPDATE Method를 호출했는가?
```

보다

> **현재 객체가 Managed Entity이고 그 상태가 변경되었는가?**

가 중요하다.

그래서 이미 Managed 상태인 Entity는 수정 후 무조건

```java
userRepository.save(user);
```

를 다시 호출할 필요가 없다.

---

#### Write-Behind와 Flush

Entity를 변경했다고 해서 SQL이 항상 즉시 Database로 전달되는 것도 아니다.

JPA는 Persistence Context 안에서 변경 사항을 관리하고 적절한 시점에 Database와 동기화할 수 있다.

```text
Entity 저장
Entity 변경
Entity 삭제

      │
      ▼

Persistence Context

      │
      ▼

flush

      │
      ├─ INSERT
      ├─ UPDATE
      └─ DELETE

      ▼
Database
```

이런 구조를 **쓰기 지연, Write-Behind**와 연결해서 이해할 수 있다.

다만 실제 SQL 실행 시점은 ID 생성 전략이나 Query 실행 등의 상황에 따라 달라질 수 있다.

핵심은

```text
Java Object 변경
→ 반드시 즉시 SQL 실행
```

이 아니라

> **JPA가 Entity 상태와 Database 동기화 시점을 관리한다.**

는 것이다.

Persistence Context의 변경 내용을 Database에 동기화하는 과정이 **Flush**다.

```text
Persistence Context
      │
      │ flush
      ▼
Database
```

Dirty Checking 역시 Flush 과정과 연결된다.

```text
Managed Entity 변경
       │
       ▼
Dirty Checking
       │
       ▼
flush
       │
       ▼
UPDATE SQL
```

하지만 반드시 기억해야 할 것이 있다.

> **Flush와 Commit은 다르다.**

Flush는 현재 변경 사항을 Database에 전달해 Persistence Context와 Database의 상태를 맞춘다.

```text
Transaction BEGIN
      │
      ▼
Entity 변경
      │
      ▼
flush
      │
      ▼
SQL 실행
      │
      ▼
COMMIT
```

Flush가 수행되었다고 Transaction이 성공한 것은 아니다.

이후 Rollback된다면 변경은 최종 확정되지 않는다.

따라서

```text
flush
→ Persistence Context와 DB 동기화

commit
→ Transaction 결과 최종 확정
```

으로 구분하면 된다.

---

## Repository 뒤의 EntityManager

우리가 실제 Application에서 직접 `EntityManager`를 사용하는 경우는 많지 않을 수 있다.

보통 다음처럼 Repository를 사용한다.

```java
userRepository.save(user);
```

하지만 구조를 내려가 보면 결국 EntityManager가 존재한다.

```text
UserRepository
      │
      ▼
Spring Data JPA
      │
      ▼
EntityManager
      │
      ▼
Persistence Context
      │
      ▼
Hibernate
      │
      ▼
JDBC
      │
      ▼
Database
```

즉 Spring Data JPA가 EntityManager나 Persistence Context를 없앤 것이 아니다.

개발자가 편하게 사용할 수 있도록 그 위에 Repository라는 추상화를 제공한 것이다.

```text
JpaRepository
→ 개발자가 사용하는 고수준 API

EntityManager
→ JPA의 Entity 관리 API

Persistence Context
→ Entity가 실제로 관리되는 공간
```

그래서 JPA를 제대로 이해하려면 Repository Method만 보는 것보다 그 아래에 존재하는 EntityManager와 Persistence Context를 이해하는 것이 중요하다.

---

## Persistence Context와 Transaction

마지막으로 한 가지가 남는다.

Persistence Context에서는 지금까지 많은 일이 일어났다.

```text
Entity 조회
Entity 관계 탐색
1차 Cache
상태 변경
Dirty Checking
Write-Behind
Lazy Loading
```

그렇다면 이 관리가 언제 시작되고 언제 끝나야 할까?

예를 들어 주문 생성이라는 하나의 업무가 있다고 하자.

```text
상품 조회
   ↓
재고 감소
   ↓
주문 저장
```

재고 감소만 성공하고 주문 저장은 실패하면 안 된다.

우리가 원하는 것은

```text
모두 성공
→ 반영
```

하거나

```text
하나라도 실패
→ 전체 취소
```

하는 것이다.

그래서 JPA의 Persistence Context는 **Transaction과 강하게 연결된다.**

```text
Transaction BEGIN
      │
      ▼
Persistence Context
      │
      ├─ Entity 조회
      ├─ 연관관계 탐색
      ├─ Entity 변경
      └─ Dirty Checking
      │
      ▼
flush
      │
      ▼
COMMIT
```

Spring에서는 주로 `@Transactional`을 통해 이 Transaction 경계를 만든다.

```java
@Transactional
public void changeName(
        Long userId,
        String newName
) {

    User user = userRepository
            .findById(userId)
            .orElseThrow();

    user.changeName(newName);
}
```

그리고 `@Transactional`의 동작 방식 역시 앞에서 살펴본 Proxy와 연결된다.

```text
Caller
   │
   ▼
Transaction Proxy
   │
   ├─ Transaction BEGIN
   ▼
Service
   │
   ▼
Persistence Context
   │
   ├─ Entity 조회
   ├─ Managed 상태
   ├─ 변경 추적
   └─ Dirty Checking
   │
   ▼
flush
   │
   ▼
Transaction Proxy
   │
   ├─ COMMIT
   ▼
Caller
```

이제 `@Transactional`을 단순히

```text
Commit / Rollback을 자동으로 해주는 Annotation
```

으로만 볼 필요가 없다.

JPA의 관점에서는

> **Persistence Context가 Entity를 하나의 업무 단위 안에서 관리할 수 있도록 만드는 중요한 경계**

이기도 하다.

Transaction의 전파 방식이나 Rollback 규칙, 동시성 제어는 Transaction 자체를 다룰 때 더 자세히 살펴볼 수 있다.

---

## 처음의 코드로 돌아가 보자

이제 처음의 코드가 완전히 다르게 보인다.

```java
@Transactional
public void changeName(
        Long userId,
        String newName
) {

    User user = userRepository
            .findById(userId)
            .orElseThrow();

    user.changeName(newName);
}
```

겉으로 보면

```text
User 조회
   ↓
name 변경
```

이 전부다.

하지만 그 뒤에서는 다음 흐름이 움직이고 있다.

```text
Controller
    │
    ▼
Transaction Proxy
    │
    ├─ Transaction BEGIN
    ▼
Service
    │
    ▼
Repository
    │
    ▼
Spring Data JPA
    │
    ▼
EntityManager
    │
    ▼
Persistence Context
    │
    ├─ User 조회
    ├─ 1차 Cache
    └─ Managed 상태
    │
    ▼
user.changeName()
    │
    ▼
Entity 상태 변경
    │
    ▼
Dirty Checking
    │
    ▼
flush
    │
    ▼
UPDATE SQL
    │
    ▼
Database
    │
    ▼
COMMIT
```

우리가 직접 UPDATE SQL을 작성하지 않았는데도 Database가 변경될 수 있었던 이유다.

---

## 정리

JPA의 출발점은 Java Object와 관계형 Database가 데이터를 바라보는 방식이 다르다는 데 있다.

```text
Java
────────────────
Object
Reference

Database
────────────────
Table
Foreign Key
```

ORM은 이 차이를 연결하고, Java에서는 그 ORM 사용 방법에 대한 표준으로 JPA를 사용한다.

```text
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
Database
```

JPA가 관리하는 Java Object가 Entity다.

Entity는 단순히 Field와 Column만 Mapping하는 것이 아니다.

```text
Field
  ↕
Column
```

객체의 관계와 Database의 관계도 연결한다.

```text
Object Reference
       ↕

Foreign Key
```

예를 들어 Database에서는

```text
products.user_id
       │
       ▼
users.id
```

로 표현되는 관계를 Application에서는

```text
Product
   │
   ▼
User
```

로 사용할 수 있다.

따라서

```java
product.getUser();
```

처럼 객체 관계를 그대로 탐색할 수 있다.

양방향 탐색이 필요하다면

```text
Product → User
User → Products
```

두 Reference를 만들 수 있지만 Database의 FK는 여전히 하나뿐이다.

그래서 FK 변경의 기준이 되는 **연관관계의 주인**을 정한다.

```text
User.products
      │
      │ mappedBy
      ▼
Product.user
      │
      │ FK 변경 기준
      ▼
products.user_id
```

그리고 양쪽 Object Reference를 함께 맞추는 것은 Database에 관계를 두 번 저장하기 위해서가 아니다.

**현재 Java Object Graph의 상태를 일관되게 유지하기 위해서다.**

JPA는 이렇게 Mapping된 Entity를 단순히 생성하고 끝내지 않는다.

EntityManager와 Persistence Context를 통해 Entity를 계속 관리한다.

```text
EntityManager
      │
      ▼
Persistence Context
      │
      ├─ 1차 Cache
      ├─ Entity 동일성
      ├─ Dirty Checking
      ├─ Write-Behind
      └─ Lazy Loading
```

그래서 Managed Entity의 상태를

```java
user.changeName("Bob");
```

처럼 변경하면 JPA가 이를 추적할 수 있다.

```text
Managed Entity
      │
      ▼
상태 변경
      │
      ▼
Dirty Checking
      │
      ▼
flush
      │
      ▼
UPDATE
```

그리고

```text
flush
→ Persistence Context의 변경 사항을 DB와 동기화

commit
→ Transaction 결과를 최종 확정
```

이라는 차이가 있다.

이러한 Entity 관리의 중요한 작업 경계가 Transaction이다.

```text
@Transactional
      │
      ▼
Transaction BEGIN
      │
      ▼
Persistence Context
      │
      ├─ Entity 조회
      ├─ 객체 그래프 탐색
      ├─ Entity 변경
      └─ Dirty Checking
      │
      ▼
flush
      │
      ▼
COMMIT / ROLLBACK
```

결국 JPA를 단순히

> SQL을 자동으로 만들어주는 기술

이라고 이해하면 핵심을 놓치게 된다.

JPA를 한 문장으로 정리하면 다음과 같다.

> **JPA는 Java Object의 상태와 관계를 관계형 Database의 Table과 Foreign Key에 Mapping하고, Entity를 영속성 컨텍스트에서 관리하면서 객체의 상태를 Database와 동기화하기 위한 ORM 표준이다.**

Spring Data JPA는 그 위에서 Repository 사용을 한 단계 더 추상화한다.

```text
우리가 작성하는 코드

Service
Repository
Entity
Object Relationship


        ↓


Spring Data JPA / JPA

EntityManager
Persistence Context


        ↓


Hibernate
JDBC


        ↓


Database

Table
Foreign Key
```

Spring Data JPA가 편한 이유는 이 복잡한 과정이 사라졌기 때문이 아니다.

**Database의 Table과 Foreign Key를 Java에서는 Entity와 Object Reference로 다룰 수 있게 하고, 그 객체들의 상태를 JPA가 관리해주기 때문에 개발자는 Database 구조보다 객체와 비즈니스 로직을 중심으로 코드를 작성할 수 있는 것이다.**
