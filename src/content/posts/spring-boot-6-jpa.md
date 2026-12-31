---
title: "Spring Boot 백엔드 이해하기 6 - JPA와 영속성 컨텍스트"
date: 2026-08-17T00:19:36.738+09:00
series: spring-boot
description: "Entity와 연관관계를 정의하고, Persistence Context가 Entity의 변경을 Database에 반영하는 과정."
---

지난 글 [DTO와 Validation](/posts/spring-boot-5-dto-validation/)에서 DTO가 외부와 데이터를 주고받기 위한 객체라면, **Entity**는 Application 내부의 데이터를 표현하면서 Database와 연결되는 객체라고 했다. 다음은 이 Entity의 이름을 바꾸는 코드다.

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
SET email = ?, name = ?
WHERE id = ?;
```

심지어 변경한 객체를 다시 `userRepository.save(user);` 하지도 않았다. 그런데 Transaction이 정상적으로 종료되면 Database의 `name`이 변경될 수 있다. 우리가 한 일이라고는 `user.changeName(newName);`으로 **Java Object의 상태를 변경한 것뿐이다.** 어떻게 객체의 변경이 Database의 변경으로 이어지는 걸까? 이름만 바꿨는데 SQL에 `email`은 왜 들어 있을까?

이 글에서는 먼저 객체와 Table을 Entity로 연결하고, Entity 사이의 관계를 정의하는 방법을 본다. 이어서 JPA가 Entity를 관리하는 Persistence Context에서 두 질문의 답을 찾고, 그 관리가 Transaction과 어떻게 이어지는지 다룬다.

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

하지만 관계형 Database는 객체를 알지 못한다. Database는 데이터를 Table과 Row로 표현한다.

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

| 구분 | 표현하는 단위 |
| --- | --- |
| Java | Object, Reference, Collection |
| Database | Table, Row, Foreign Key |

이 차이를 개발자가 직접 해결한다고 생각해보자. Java에서 `User user = new User("Alice");`라는 객체를 만들었다면 Database에 저장하기 위해 직접 INSERT SQL을 작성해야 한다.

```sql
INSERT INTO users(name)
VALUES ('Alice');
```

`user.changeName("Bob");`으로 객체의 상태를 변경한다면 이번에는 UPDATE SQL을 작성해야 한다.

```sql
UPDATE users
SET name = 'Bob'
WHERE id = 1;
```

Java에서는 객체를 중심으로 개발하고 싶은데 Database와 이야기할 때마다 다시 Table, Column, Foreign Key, SQL의 관점으로 내려가야 한다. 이 둘 사이를 연결하기 위해 등장한 것이 **ORM**이다.

## 객체와 Table을 연결하는 ORM

ORM은 **Object-Relational Mapping**의 약자다. 말 그대로 객체와 관계형 Database를 연결한다. 예를 들어 Java에 다음 객체가 있다고 하자.

```java
public class User {

    private Long id;
    private String name;
    private String email;
}
```

Database에는 다음 Table이 있다.

**users**

- id
- name
- email

ORM은 둘 사이의 대응 관계를 정의한다.

| Java의 User | Database의 users |
| --- | --- |
| id | id |
| name | name |
| email | email |

그러면 Application에서는 Database Row보다 Java Object를 중심으로 코드를 작성할 수 있다.

```java
User user = ...;

user.changeName("Bob");
```

ORM이 이 객체와 Database 사이의 관계를 관리한다. SQL을 덜 작성하게 되는 것보다, **관계형 Database의 데이터를 Application에서 객체로 다룰 수 있게 만드는 것**이 ORM의 목적이다. Java에서는 이러한 ORM 사용 방법을 표준화한 **JPA**를 사용한다.

## JPA, Hibernate, Spring Data JPA

JPA를 공부하면 다음 이름들이 함께 등장한다.

- Spring Data JPA
- JPA
- Hibernate
- JDBC

비슷해 보이지만 역할은 서로 다르다. **JPA**는 Java에서 ORM을 사용하기 위한 표준이다. `@Entity`, `@Id`, `@ManyToOne`, `@OneToMany` 같은 Annotation이나 `EntityManager` 같은 핵심 API의 규칙을 정의한다. 하지만 JPA 자체가 실제로 SQL을 만들고 Database와 통신하는 Engine은 아니다. JPA는 "Java ORM은 이런 방식으로 동작하자."라는 규칙이다. 그 규칙을 실제로 구현하는 대표적인 구현체가 **Hibernate**다.

Hibernate는 실제로 Entity의 상태를 관리하고, 필요한 SQL을 만들고, 연관 Entity의 Loading 등을 처리한다. 그리고 최종적으로 Database와 통신할 때는 JDBC를 사용한다.

Spring에서는 그 위에 **Spring Data JPA**라는 추상화를 하나 더 제공한다. 우리가 흔히 사용하는 것이 바로 Repository다.

```java
public interface UserRepository
        extends JpaRepository<User, Long> {
}
```

구현 Class를 작성하지 않았는데도 다음 Method를 사용할 수 있다.

```java
userRepository.save(user);
userRepository.findById(id);
userRepository.findAll();
userRepository.delete(user);
```

큰 구조는 다음과 같다.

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

정리하면 다음과 같다.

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

    protected User() {
    }

    public User(String name) {
        this.name = name;
    }

    public void changeName(String name) {
        this.name = name;
    }
}
```

이 Entity는 Database의 `users` Table과 연결된다. `@Entity`는 해당 Class를 JPA Entity로 사용한다는 의미다. `@Id`는 Entity를 식별할 값을 지정하고, `@GeneratedValue`는 ID 생성 전략을 지정한다. JPA는 조회한 Entity를 만들 때 Parameter가 없는 생성자를 사용하므로, 다른 생성자를 추가했다면 기본 생성자도 `protected`로 남겨 둔다.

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

그러면 Database에는 `ON_SALE`, `SOLD_OUT`, `DISCONTINUED`처럼 값 자체가 저장된다. Enum 순서를 숫자로 저장하는 `ORDINAL`은 Enum의 순서가 바뀌면 기존 데이터의 의미까지 달라질 수 있기 때문에 일반적으로 `STRING`을 사용하는 편이 안전하다. 여기까지 보면 JPA가 Java Field와 DB Column을 연결한다는 것은 이해할 수 있다. 하지만 실제 Application의 객체는 혼자 존재하지 않는다.

객체는 다른 객체와 관계를 가지고, ORM은 이 관계를 표현하는 방법을 정해 둔다.

## Entity의 연관관계

사용자와 상품이 있다고 해보자. 한 사용자가 여러 상품을 등록할 수 있다. Database에서는 이런 구조가 된다.

`users`

| id | name |
| --- | --- |
| 1 | Alice |

`products`

| id | name | user_id |
| --- | --- | --- |
| 10 | Keyboard | 1 |
| 11 | Mouse | 1 |

`products.user_id`가 `users.id`를 가리킨다.

Database에서는 아주 자연스럽다. 그런데 Java Entity에서도 이 관계를 그대로 ID로 표현한다고 해보자.

```java
@Entity
@Table(name = "products")
public class Product {

    @Id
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

Product를 등록한 사용자가 필요하다. 하지만 Product가 가지고 있는 것은 `Long userId;` 뿐이다. 따라서 다시 User를 조회해야 한다.

```java
Long userId = product.getUserId();

User user = userRepository
        .findById(userId)
        .orElseThrow();
```

코드의 흐름은 이렇다.

```text
이 Product의 사용자는 누구지?
        ↓
user_id가 몇 번이지?
        ↓
그 ID로 User를 다시 조회하자.
```

Java Object를 사용하고 있지만 여전히 **Database의 Foreign Key를 중심으로 사고하고 있는 것**이다. ORM을 사용하는 목적을 생각하면 조금 아쉽다. Product와 User가 실제로 관계가 있다면 Java에서도 그냥 **Product가 User 객체를 참조하도록 만들면 되지 않을까?** JPA의 연관관계 Mapping이 여기서 등장한다.

### Foreign Key를 Object Reference로

Product를 다음과 같이 만들 수 있다.

```java
@Entity
@Table(name = "products")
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

이제 `Product`는 `userId`라는 숫자를 가지고 있지 않다. 대신 실제 `User` 객체를 참조한다. Database 구조는 그대로다. Database에서는 여전히 `products.user_id`라는 Foreign Key가 `users.id`를 가리킨다. JPA는 이 두 표현을 연결한다.

| 구분 | 참조하는 쪽 | 참조되는 쪽 |
| --- | --- | --- |
| Java | Product.user | User |
| Database | products.user_id | users.id |

즉 **연관관계 Mapping은 Database의 Foreign Key 관계를 Java에서는 Object Reference로 사용할 수 있도록 연결하는 것**이다. 이제 사용자가 필요하면 `User user = product.getUser();`라고 하면 된다. 이름까지 필요하다면 다음과 같이 객체의 관계를 따라갈 수 있다.

```java
String userName =
        product.getUser().getName();
```

이처럼 연관된 객체를 Reference를 따라 탐색하는 것을 **객체 그래프 탐색**이라고 한다. Database에서는 Foreign Key로 표현되는 관계를 Application에서는 `Product → User`라는 객체 관계로 사용할 수 있다.

연관관계가 없다면 앞에서 본 것처럼 다른 Entity가 필요할 때 ID를 꺼내 다시 Repository를 호출해야 한다.

반면 연관관계가 Mapping되어 있다면 Domain의 관계를 그대로 따라갈 수 있다. 즉 Application의 사고방식이 Product → userId → Repository → User에서 Product → User로 바뀐다. `product.getUser()`처럼 Domain의 관계가 코드에 그대로 드러나면서, 개발자는 Foreign Key를 직접 추적하기보다 객체 그래프를 따라 비즈니스 로직을 작성할 수 있게 된다.

### ManyToOne과 관계의 방향

한 User가 여러 Product를 등록할 수 있다고 하자.

![Product 여러 개가 User 하나에 이어지는 다대일 관계](./images/spring-boot-6-jpa-1.svg)

Product의 입장에서는 여러 Product가 하나의 User를 참조하므로 `ManyToOne` 관계다.

`@JoinColumn(name = "user_id")`은 이 객체 관계가 Database에서는 `products.user_id`라는 Foreign Key로 표현된다는 의미다. 즉 `@ManyToOne`은 Database의 다대일 관계를 **Product에서 User로 향하는 Object Reference**로 표현하는 방법이다.

### OneToMany와 양방향 연관관계

현재 `Product.user`만 존재한다면 객체를 탐색할 수 있는 방향은 다음과 같다.

```text
Product ─────▶ User
```

그런데 반대로 **이 User가 등록한 Product들은 무엇인가?**도 객체에서 탐색하고 싶을 수 있다. 이 경우 User에도 관계를 추가한다.

```java
@Entity
@Table(name = "users")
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

![Product에서 User로, User에서 products로 다시 Product로 이어지는 양방향 참조](./images/spring-boot-6-jpa-2.svg)

이처럼 같은 관계를 객체에서 양쪽 방향으로 탐색할 수 있도록 만든 것을 **양방향 연관관계**라고 한다. Database의 관계까지 두 개가 된 것은 아니다. Database에서는 여전히 하나의 Foreign Key만 관계를 표현한다.

Java에서 같은 관계를 양쪽으로 탐색하기 위해 `Product.user`와 `User.products`라는 두 Reference를 둔 것이다.

### 연관관계의 주인

객체에는 이제 관계가 `Product.user`와 `User.products` 두 군데 존재한다. 그런데 Database에서 실제 관계를 결정하는 값은 `products.user_id` 하나다. 그래서 JPA 입장에서는 문제가 생긴다. 예를 들어 `product.setUser(user);`로 `Product.user`를 변경했다. 동시에 `user.getProducts().add(product);`로 `User.products`도 변경할 수 있다. 그러면 JPA는 어느 변경을 기준으로 `products.user_id`를 수정해야 할까?

```text
Product.user 변경
        │
        ├──── 누가 FK를 바꾸지?
        │
User.products 변경
```

Database의 FK는 하나이기 때문에 **FK 변경의 기준도 하나로 정해야 한다.** 이 기준이 바로 **연관관계의 주인**이다. 현재 FK인 `products.user_id`는 `products` Table에 있다. 그래서 이 FK와 `@JoinColumn`으로 직접 연결된 `Product.user`가 기준이 되어 관계를 관리한다.

반대쪽은 `@OneToMany(mappedBy = "user")`처럼 `mappedBy`를 사용한다. 여기서 `user`는 `Product` Class 안에 있는 `private User user;` Field의 이름을 의미한다. 전체 구조를 보면 간단하다.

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

즉 `mappedBy`는 **내가 이 관계의 FK를 직접 관리하는 쪽이 아니다. 실제 관계는 상대 Entity의 `user` Field가 관리한다.**라는 뜻이다. 연관관계의 주인은 중요한 Entity를 고르는 개념이 아니다. **Database의 FK 값을 어떤 객체 Field의 변경을 기준으로 수정할 것인가?**를 결정하는 개념이다.

### DB 관계와 Java 객체 상태

FK를 관리하는 쪽이 `Product.user`라면 Database 관계는 다음 코드가 만든다.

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

왜 `User.products`까지 수정할까? **DB의 Foreign Key를 변경하기 위해서가 아니다.** 현재 Java Object의 상태를 일치시키기 위해서다.

예를 들어 `product.setUser(user);`만 실행했다고 하자. 현재 Product에서는 `product.getUser();`로 User를 정상적으로 볼 수 있다. 하지만 `user.getProducts();`로 얻은 Collection에는 아직 Product가 없을 수 있다. 즉 현재 Java Heap에서는 같은 관계를 바라보는 두 객체의 상태가 서로 맞지 않는다.

```text
Product
   │
   └─────▶ User

User
   │
   └─────▶ products에는 Product 없음
```

그래서 양방향 관계를 사용한다면 앞의 `addProduct`처럼 양쪽 Reference를 함께 맞춰준다. 두 변경의 목적을 구분하면 다음과 같다.

```text
Product.user 변경
→ Database FK 변경의 기준

User.products도 함께 변경
→ 현재 Java Object 상태의 일관성 유지
```

**DB에 관계를 두 번 저장하는 것이 아니다.** 실제 데이터베이스에는 연관관계의 주인만을 기준으로 반영된다.

### 지연 로딩

연관관계를 만들면 `product.getUser();`로 User를 바로 볼 수 있어 상당히 편해진다. 하지만 Product를 조회한다고 해서 항상 User 정보까지 필요한 것은 아니다.

```java
Product product = productRepository
        .findById(id)
        .orElseThrow();

System.out.println(product.getName());
```

여기에서는 Product의 이름만 필요하다. 연관관계가 있다는 이유만으로 User까지 항상 조회하면 불필요한 Database 접근이 발생할 수 있다. 그래서 JPA에서는 **연관 Entity를 언제 가져올 것인지**도 결정할 수 있다. `@ManyToOne`의 기본값은 User까지 함께 가져오는 `EAGER`이므로 `LAZY`를 직접 지정한다.

```java
@ManyToOne(fetch = FetchType.LAZY)
@JoinColumn(name = "user_id")
private User user;
```

`LAZY`는 연관 Entity의 실제 조회를 필요한 시점까지 미룬다. Product를 조회한 시점에는 Product가 User를 가리킬 수 있지만 실제 User 데이터는 아직 필요하지 않은 상태로 둘 수 있다. 나중에 `product.getUser().getName();`처럼 실제 User 정보가 필요해지면 그때 데이터를 가져온다. 이 과정에는 Proxy가 사용될 수 있다.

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

`LAZY`는 필요할 때마다 조회하는 방식이므로 Product 목록을 돌면서 `getUser().getName()`을 부르면 User를 조회하는 Query가 User마다 하나씩 더 나갈 수 있다. 이를 **N+1 문제**라고 하며, User가 함께 필요한 목록은 JPA의 Query 언어인 JPQL에서 fetch join을 사용해 한 번에 조회한다.

## EntityManager와 Persistence Context

JPA에서 Entity를 관리하는 핵심 Interface가 `EntityManager`다. 대표적으로 다음 작업을 수행한다.

| Method | 하는 일 |
| --- | --- |
| `em.persist(user);` | 새로운 Entity를 관리 대상으로 만든다. |
| `em.find(User.class, id);` | Entity를 조회한다. |
| `em.remove(user);` | Entity를 삭제 대상으로 만든다. |
| `em.flush();` | 현재 변경 내용을 Database와 동기화한다. |

EntityManager는 Entity를 **Persistence Context**, 영속성 컨텍스트라는 공간에서 관리한다. 영속성 컨텍스트는 쉽게 말하면 **Entity를 보관하고 상태를 추적하면서 Database와 동기화하기 위한 JPA의 관리 공간**이다.

![EntityManager가 Persistence Context의 Entity를 관리하고 Database와 이어지며, Persistence Context가 1차 cache, 상태 추적, 변경 감지, 쓰기 지연을 맡는 구조](./images/spring-boot-6-jpa-4.svg)

이 구조 때문에 JPA는 단순한 SQL Mapper와 다르다. 단순히 Method 호출 → SQL 실행으로 끝나는 것이 아니다. JPA는 다음과 같은 흐름을 가진다.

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

### Entity의 상태

모든 Entity가 항상 Persistence Context의 관리 대상은 아니다. Entity와 Persistence Context의 관계에 따라 상태가 나뉜다.

![Transient가 persist로, Database의 Record가 find로 Managed가 되고, detach나 clear로 Detached가, remove로 Removed가 되는 Entity 상태 변화](./images/spring-boot-6-jpa-6.svg)

Java에서 객체만 생성한 상태는 **비영속**이다.

```java
User user = new User("Alice");
```

이 객체는 Java Heap에만 있고, 아직 JPA의 관리 대상이 아니다. 이 Entity를 `em.persist(user);`로 Persistence Context에 등록하거나 `em.find(User.class, 1L);`로 Database에서 조회하면 **영속 상태**가 된다.

![Persistence Context 안에 id가 1인 User가 들어 있는 모습](./images/spring-boot-6-jpa-5.svg)

영속 상태가 중요한 이유는 **JPA가 이 Entity의 상태를 계속 관리하기 시작하기 때문**이다. 반대로 `em.detach(user);` 하면 특정 Entity를 관리 대상에서 제외할 수 있고, `em.clear();` 하면 현재 Persistence Context를 비울 수 있다. 객체 자체가 사라지는 것은 아니지만 더 이상 현재 Persistence Context가 상태를 추적하지 않는다.

### Repository 뒤의 EntityManager

우리가 실제 Application에서 직접 `EntityManager`를 사용하는 경우는 많지 않을 수 있다. 보통 다음처럼 Repository를 사용한다.

```java
userRepository.save(user);
```

그 아래에서는 EntityManager가 동작한다.

```text
UserRepository
      │
      ▼
Spring Data JPA
      │
      ▼
EntityManager
JPA API, 구현은 Hibernate
      │
      └─ Persistence Context: Entity를 보관하고 상태를 추적
      │
      ▼
JDBC
      │
      ▼
Database
```

즉 Spring Data JPA가 EntityManager나 Persistence Context를 없앤 것이 아니다. 개발자가 편하게 사용할 수 있도록 그 위에 Repository라는 추상화를 제공한 것이다. Hibernate는 EntityManager 아래에 따로 있는 단계가 아니라 EntityManager와 Persistence Context를 구현한 것이다.

## Persistence Context가 Entity를 관리하는 이유

Persistence Context가 굳이 Entity를 계속 관리하는 이유가 있다. 대표적으로 다음 기능이 가능해진다.

- 1차 Cache
- Entity 동일성
- Dirty Checking
- Write-Behind
- Lazy Loading

이 기능들은 따로 떨어진 기능처럼 보이지만 사실 모두 **JPA가 Entity를 일회성 데이터가 아니라 관리 중인 객체로 취급한다.**는 하나의 특징에서 나온다.

### 1차 Cache와 동일성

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

Persistence Context

| PK | Entity |
| --- | --- |
| 1 | User(...) |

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

이것이 **1차 Cache**다. Redis처럼 여러 요청이 공유하는 별도의 Cache와는 다르다. 현재 Persistence Context 안에서 Entity를 관리하기 위한 Cache다. 또 같은 Persistence Context에서 같은 PK를 조회하면 하나의 관리 Entity를 사용한다. 그래서 앞의 `user1`과 `user2`는 일반적으로 `user1 == user2`가 성립한다. Database의 `users.id = 1`이라는 하나의 Record를 Application에서도 하나의 Entity Instance로 관리하는 것이다.

### Dirty Checking

이제 글 처음에 본 `changeName`으로 돌아가자. 조회된 `user`는 현재 Persistence Context가 관리하는 **Managed Entity**다. 처음 조회한 User의 상태가 `name = Alice`였다고 하자. Service에서 `user.changeName("Bob");`을 실행한다. 현재 객체의 상태는 User, `name = Bob`으로 바뀐다. JPA는 Managed Entity의 상태를 추적하고 있기 때문에 이 변경을 발견할 수 있다.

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
SET email = ?, name = ?
WHERE id = ?;
```

이것이 **Dirty Checking**, 변경 감지다. 따라서 JPA의 수정에서는 **UPDATE Method를 호출했는가?**보다 **현재 객체가 Managed Entity이고 그 상태가 변경되었는가?**가 중요하다. 그래서 이미 Managed 상태인 Entity는 수정 후 무조건 `userRepository.save(user);`를 다시 호출할 필요가 없다.

이름만 바꿨지만 Hibernate는 기본으로 수정할 수 있는 컬럼을 모두 UPDATE에 넣는다. 바뀐 컬럼만 넣으려면 Entity에 `@DynamicUpdate`를 붙인다.

### Write-Behind와 Flush

Entity를 변경했다고 해서 SQL이 항상 즉시 Database로 전달되는 것도 아니다. JPA는 Persistence Context 안에서 변경 사항을 관리하고 적절한 시점에 Database와 동기화할 수 있다.

```text
- Entity 저장
- Entity 변경
- Entity 삭제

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

이런 구조를 **쓰기 지연, Write-Behind**와 연결해서 이해할 수 있다. 다만 이 글의 `User`처럼 ID를 `IDENTITY`로 만들면 Database가 ID를 정하므로 INSERT는 `persist()`할 때 바로 실행된다. Java Object를 변경했다고 바로 SQL이 실행되는 것이 아니라, **JPA가 Entity 상태와 Database 동기화 시점을 관리한다.** Persistence Context의 변경 내용을 Database에 동기화하는 과정이 **Flush**다. Flush는 보통 Commit 직전에 일어나고, JPQL을 실행하기 직전에도 일어날 수 있다.

Dirty Checking은 Flush가 시작될 때 일어난다. JPA는 이때 처음 상태와 현재 상태를 비교해 바뀐 Entity를 찾고 UPDATE SQL을 만든다.

```text
Managed Entity 변경
       │
       ▼
flush 시작
       │
       ▼
Dirty Checking
       │
       ▼
UPDATE SQL
```

### Flush와 Commit의 차이

**Flush와 Commit은 다르다.** Flush는 현재 변경 사항을 Database에 전달해 Persistence Context와 Database의 상태를 맞춘다.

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

Flush가 수행되었다고 Transaction이 성공한 것은 아니다. 이후 Rollback된다면 변경은 최종 확정되지 않는다. 따라서 다음과 같이 구분하면 된다.

```text
flush
→ Persistence Context와 DB 동기화

commit
→ Transaction 결과 최종 확정
```

## Persistence Context와 Transaction

JPA의 Persistence Context는 **Transaction과 강하게 연결된다.**

```text
Transaction BEGIN
      │
      ▼
Persistence Context
      │
      ├─ Entity 조회
      ├─ 연관관계 탐색
      └─ Entity 변경
      │
      ▼
flush
      │
      ├─ Dirty Checking
      └─ SQL 실행
      │
      ▼
COMMIT
```

Spring에서는 처음의 `changeName`처럼 주로 `@Transactional`을 통해 이 Transaction 경계를 만든다. `@Transactional`의 동작 방식 역시 [Proxy와 AOP](/posts/spring-boot-4-proxy-aop/)에서 본 Proxy와 연결된다. 호출을 먼저 받은 Transaction Proxy가 Transaction을 시작하고, Service Method가 끝나면 flush와 COMMIT을 한다.

JPA에서 `@Transactional`은 Persistence Context가 Entity를 하나의 업무 단위 안에서 관리하는 경계이기도 하다. 그래서 `changeName`에서는 UPDATE SQL을 작성하지 않아도 Transaction이 끝날 때 변경이 Database에 반영된다.

Spring Boot 웹 애플리케이션에서는 Open EntityManager in View가 기본으로 켜져 있어, Transaction이 끝난 뒤에도 요청이 끝날 때까지 Persistence Context가 열려 있다. `spring.jpa.open-in-view=false`로 끄면 Transaction이 끝난 뒤의 Lazy Loading은 `LazyInitializationException`으로 실패한다.

## 정리

`changeName`에 UPDATE SQL도 `save()`도 없는 것은, 조회한 `user`를 Persistence Context가 추적하다가 Transaction이 끝날 때 바뀐 값을 SQL로 보내기 때문이다. 저장하거나 수정하는 코드를 쓸 때는 다음을 확인한다.

- 같은 Transaction 안에서 조회한 Entity를 고친다면 `save()`를 부르지 않는다. 새로 만든 객체에는 `save()`가 필요하다.
- 변경이 반영되지 않으면 그 객체가 Managed 상태인지, Method가 Transaction 안에서 실행되는지 차례로 본다.
- 관계를 바꿨는데 Foreign Key가 그대로라면 연관관계의 주인인 Field를 바꿨는지 본다.
- 목록을 조회할 때는 연관 Entity까지 쓰는지 먼저 정하고, 쓴다면 fetch join으로 함께 가져온다.

다음 글 [Transaction과 동시성 제어](/posts/spring-boot-7-transaction/)에서는 Transaction의 전파 방식과 Rollback 규칙, 여러 요청이 같은 데이터를 수정할 때의 동시성 제어를 다룬다.
