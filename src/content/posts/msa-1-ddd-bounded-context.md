---
title: "MSA 설계 이해하기 1 - DDD와 Bounded Context"
date: 2026-08-30T15:32:39.890+09:00
series: cloud-native
description: "Domain을 나누고 Bounded Context를 찾아 Microservice 후보를 도출하는 과정을 DDD와 Event Storming으로 정리한다."
---

## Microservice 경계의 출발점

Microservice Architecture를 처음 접하면 하나의 Application을 여러 Service로 나누는 모습을 먼저 떠올리게 된다.

```text
Monolith

┌─────────────────────────────┐
│ 회원 │ 주문 │ 결제 │ 배송 │
└─────────────────────────────┘

            ↓

Microservices

회원 Service
주문 Service
결제 Service
배송 Service
```

문제는 **무엇을 기준으로 나눌 것인가**다.

기능이나 화면을 기준으로 단순히 잘게 나누면 실제 Business에서는 항상 함께 움직이는 기능이 서로 다른 Service로 갈라질 수 있다.

반대로 하나의 Service 안에 서로 다른 Business 책임이 뒤섞일 수도 있다.

Microservice는 작은 Service를 많이 만드는 것이 아니라 **독립적으로 변경되고 배포될 수 있는 경계를 찾는 것**이 중요하다.

Microservice를 도출하는 방법은 크게 세 가지로 나눠 볼 수 있다.

| 방법 | 도출 과정 |
| --- | --- |
| 도메인 주도 설계(DDD, Domain Driven Design) | 세부 업무 단위인 Domain과 그 관계를 Modeling하고, 그 사이의 경계인 Bounded Context를 식별해 Microservice를 도출한다 |
| 이벤트 스토밍(Event Storming) | Domain 전문가와 개발자 등 모든 이해관계자가 모인 브레인스토밍 형태의 워크숍에서 Domain Event를 식별하고, 이를 바탕으로 Microservice를 도출한다 |
| 업무기능 분해(프로세스 모델링) | 경험적인 원칙으로 Application을 업무기능 단위로 분해해 계층으로 정렬한 뒤, 특정한 크기로 나눠 Microservice를 도출한다 |

그래서 MSA의 Service Boundary를 찾을 때는 기술 구조보다 먼저 Business Domain을 바라보게 된다.

---

## Domain 중심의 설계

예를 들어 쇼핑몰을 기술 구조로 바라보면 다음과 같이 나눌 수 있다.

```text
Controller
Service
Repository
Database
```

Application 구현에는 필요한 구조지만 이것만으로는 주문과 결제의 책임이 어디에서 나뉘는지, 재고와 주문이 얼마나 강하게 연결되는지 알 수 없다.

MSA에서 필요한 것은 기술 계층의 분리가 아니라 **Business Capability를 기준으로 독립적인 영역을 찾는 것**이다.

```text
Shopping Domain

├─ 회원
├─ 상품
├─ 주문
├─ 결제
└─ 배송
```

Software가 해결하려는 전체 Business 문제 영역을 **Domain**이라고 한다.

그리고 하나의 Domain 안에서도 서로 다른 Business 문제 영역을 나눌 수 있는데, 이를 **Subdomain**이라고 한다.

Subdomain은 세부 업무 영역이나 조직 단위로 볼 수 있다. Domain을 Subdomain으로 나눈 뒤 그 안에서 같은 맥락을 경계로 묶으면 뒤에서 살펴볼 Bounded Context가 된다. Bounded Context는 Domain의 문제를 해결하기 위한 솔루션 영역이고, Domain Model이 존재하는 명시적인 경계다.

![한 도메인 안의 네 서브 도메인에 바운디드 컨텍스트가 놓이고, ERP 컨텍스트는 재고와 구매 영역에도 걸쳐 있는 관계도](./images/msa-1-ddd-bounded-context-1.svg)

Subdomain과 Bounded Context는 1:1로 대응하는 것이 이상적이지만, Bounded Context가 커지면 더 작은 단위로 나눌 수 있어 1:N 관계가 되기도 한다. 그림의 재고 영역에는 재고 컨텍스트와 매핑 컨텍스트가 함께 있고, ERP 컨텍스트는 자원계획뿐 아니라 재고와 구매 영역에도 걸쳐 있다.

Subdomain은 Business에서 가지는 역할에 따라 다음과 같이 구분하기도 한다.

```text
Core Subdomain
Supporting Subdomain
Generic Subdomain
```

### Core Subdomain

Business의 핵심 경쟁력을 만드는 영역이다.

예를 들어 배송 최적화 자체가 서비스의 차별점이라면 배송 최적화가 Core Subdomain이 될 수 있다.

### Supporting Subdomain

Core Subdomain을 지원하는 Business 영역이다.

Business에 필요하지만 핵심적인 차별화 요소는 아닌 영역이다.

### Generic Subdomain

여러 Business에서 비슷한 형태로 사용할 수 있는 일반적인 영역이다.

인증이나 일반적인 알림 기능 등이 상황에 따라 여기에 해당할 수 있다.

이렇게 Domain을 나누는 이유는 단순히 기능을 분류하기 위해서가 아니다.

**서로 다른 Business 문제를 하나의 Model 안에 억지로 넣지 않기 위해서다.**

---

## Ubiquitous Language와 Domain Model

Domain을 나누다 보면 같은 단어가 영역에 따라 다른 의미로 사용되는 경우가 나타난다.

예를 들어 `상품`을 생각해보자.

```text
판매 영역의 상품

상품명
판매가
할인율
판매 상태
```

재고 영역에서는 같은 상품이라도 관심사가 다르다.

```text
재고 영역의 상품

SKU
창고 위치
현재 재고
안전 재고
```

`고객` 역시 마찬가지다.

```text
주문에서의 고객
→ 주문을 생성한 사람

배송에서의 고객
→ 상품을 전달받는 사람

마케팅에서의 고객
→ 구매 행동을 분석할 대상
```

이런 차이를 무시하고 하나의 `Customer`, `Product` Model에 모든 정보를 넣기 시작하면 Model의 책임과 의미가 계속 커진다.

DDD에서는 Domain 전문가와 개발자가 Business에서 사용하는 개념을 명확하게 정의하고, 그 언어를 대화뿐 아니라 Model과 Code에서도 일관되게 사용한다.

이를 **Ubiquitous Language**라고 한다.

Domain 전문가, 사용자, 분석가, 개발자(설계자)처럼 Modeling에 참여하는 사람들이 함께 쓰는 공통 언어라는 뜻이다.

| 구분 | 내용 |
| --- | --- |
| 필요성 | 개발할 때 의사소통 오류를 줄인다. Bounded Context를 Modeling할 때 이 언어로 정의된 Model을 바탕으로 경계를 만든다 |
| 관리 | Domain 전문가, 아키텍트, 개발자가 워크숍 형태로 모여 위키(Wiki) 등에 용어사전을 작성하고, 설계와 개발 과정에서 생기는 용어 변경을 계속 관리한다 |
| 활용 | 설계 Modeling, 문서 작성, 의사소통, Code 설계에 쓴다. 개발 중간에 참여한 개발자도 업무를 쉽게 이해할 수 있다 |

용어사전에는 이런 식으로 적는다.

```text
회원: 서비스 이용을 위해 사이트에 회원 가입을 한 사람

고객: 상품 및 서비스를 구매한 사람
```

예를 들어 Business에서 `주문 확정`이라고 부르는 개념이 있다면 Code에서도 그 의미가 드러나는 형태로 표현하는 것이다.

```java
order.confirm();
```

Ubiquitous Language의 목적은 단순한 용어 통일이 아니다.

> **Business에서 사용하는 언어와 Software가 표현하는 Domain Model 사이의 간격을 줄이는 것**

이 핵심이다.

---

## Bounded Context

같은 단어가 Domain에 따라 다른 의미를 가진다면 그 의미가 유효한 범위도 명확하게 나눌 필요가 있다.

이 경계가 **Bounded Context**다.

```text
┌──────── Order Context ────────┐

Order
Customer
OrderItem

Customer
→ 주문을 생성한 사용자

└──────────────────────────────┘


┌────── Delivery Context ───────┐

Delivery
Receiver
Address

Customer
→ 상품을 전달받는 대상

└──────────────────────────────┘
```

Bounded Context는 단순한 Package나 Directory 경계가 아니다.

> **특정 Domain Model과 Ubiquitous Language가 일관된 의미를 가지는 경계**

라고 볼 수 있다.

### Subdomain과 Bounded Context

Subdomain과 Bounded Context는 비슷해 보이지만 관점이 다르다.

```text
Subdomain
→ Business 문제 영역

Bounded Context
→ 해당 문제를 Software Model로 표현하는 경계
```

즉 Business에서 문제 영역을 발견하고, 이를 Software 안에서 명확한 Model의 경계로 표현하는 과정에서 Bounded Context가 등장한다.

하나의 Subdomain과 하나의 Bounded Context가 자연스럽게 대응될 수도 있지만 항상 1:1일 필요는 없다.

중요한 것은 개수가 아니라 **Context 내부에서 Language와 Model의 의미가 일관적인가**다.

### Context Map

Bounded Context를 나눴다고 Context들이 서로 완전히 독립되는 것은 아니다.

주문, 결제, 배송은 서로 다른 Context지만 하나의 Business Flow 안에서는 관계를 가진다.

```text
Order Context
      ↓
Payment Context
      ↓
Delivery Context
```

이처럼 Bounded Context 사이의 관계를 표현한 것이 **Context Map**이다.

Context Map은 두 개 이상의 Bounded Context 사이의 연관성을 보여주는 다이어그램이고, 문제를 해결하는 솔루션 공간에 초점을 맞춘다. Model과 Model이 만나는 경계를 서술하며, 항상 현재 상태를 그대로 표현한다. 특정한 형식으로 문서화할 필요는 없지만 모든 구성원이 경계가 어디에 있는지 알고 있어야 한다.

추상적인 수준에서는 다음과 같이 Context 사이의 업스트림과 다운스트림 관계를 표시한다.

![A 컨텍스트가 B와 C의 업스트림이고 B 컨텍스트가 C의 업스트림인 추상적 수준의 컨텍스트 맵](./images/msa-1-ddd-bounded-context-2.svg)

이 Map은 해당 프로젝트에 속한 팀의 것이다. 다른 프로젝트 팀이 참고할 수는 있지만 그 팀도 고유한 Map을 만들어야 한다. Context Map은 서로 교류하는 시스템의 목록을 제공하고, 팀 안의 의사소통을 돕는다.

Context마다 들어 있는 Model까지 그리면 다음과 같은 모습이 된다. 틀 하나가 Context 하나이고, 틀 사이의 선은 서로 맞닿은 Context를 나타낸다.

![Product와 BacklogItem, Sprint가 있는 가운데 컨텍스트에 Tenant, Forum, Account, SupportPlan, TimeConsumingResource가 있는 다섯 컨텍스트가 이어진 컨텍스트 맵](./images/msa-1-ddd-bounded-context-3.svg)

출처: 도메인 주도 설계 핵심(반 버논 지음, 박현철, 전장호 옮김, 에이콘출판사, 2017)

Context Map에서는 어떤 Context가 존재하고 서로 어떤 관계를 가지는지를 확인한다.

이 단계에서 REST나 Kafka 같은 실제 통신 기술까지 결정하는 것은 아니다.

먼저 **Business와 Domain Model 관점의 Dependency를 확인하는 것**이 중요하다.

---

## Event Storming

DDD의 개념을 이해했다고 해서 실제 프로젝트에서 Bounded Context가 바로 보이는 것은 아니다.

Business Rule은 문서에 명확하게 정리되어 있지 않을 수도 있고, 여러 업무 담당자의 경험 속에 흩어져 있을 수도 있다.

이런 Domain을 여러 이해관계자가 함께 펼쳐놓고 탐색하는 방법 중 하나가 **Event Storming**이다.

Event Storming에는 다음과 같은 특징이 있다.

* 사전에 훈련된 지식이나 도구 없이 할 수 있다.
* 짧은 시간 안에 업무 흐름을 표현하는 Model을 만들 수 있다.
* 복잡한 시스템의 동작과 결과를 눈으로 볼 수 있게 표현한다.
* 함께 작업하면서 업무 이해도를 높이고 오류나 빠진 개념을 찾는다.
* Bounded Context와 Microservice를 빠르게 도출한다.
* 디자인과 코딩으로 자연스럽게 넘어갈 수 있다.

현실 세계의 Business Domain을 의미가 다른 여러 스티커로 표현하면 다음과 같다.

![현실 비즈니스의 Actor가 Command를 내리면 Aggregate에서 Domain Event가 발생하고, 외부 시스템이나 Read Model과 User Interface를 거쳐 다시 Command로 이어지는 이벤트 스토밍 구성요소 그림](./images/msa-1-ddd-bounded-context-4.svg)

출처: Alberto Brandolini, "Introducing EventStorming"

사람(Actor)은 원하는 것을 얻기 위해 명령(Command)을 내리고, 이 명령으로 Domain Event가 발생한다. Domain Event가 발생한 뒤 다시 명령을 내리는 데 필요한 정보는 Read Model을 참고해 User Interface로 보여준다.

그림에서는 Policy가 Aggregate 옆에 붙어 있지만, Policy는 어떤 Domain Event가 발생했을 때 다음 Command로 이어지게 하는 규칙이다.

Event Storming에서는 처음부터

```text
Order Service
Payment Service
Inventory Service
```

처럼 기술 구조를 정하지 않는다.

### Domain Event 도출

먼저 실제 Business에서 발생한 사건을 찾는다.

```text
회원이 가입되었다.

주문이 생성되었다.

결제가 승인되었다.

재고가 차감되었다.

배송이 시작되었다.
```

이처럼 Business에서 이미 발생한 의미 있는 사건을 **Domain Event**라고 한다.

Domain Event는 이미 발생한 사실이므로 일반적으로 과거형으로 표현한다.

```text
주문 생성
X

주문이 생성되었다
O
```

이 Event들을 시간 순서로 펼쳐놓으면 Business의 전체 흐름이 나타나기 시작한다.

회원, 게시판, Q&A 기능이 있는 Application이라면 필요한 요구기능을 최대한 많이 도출하고, 도출한 요구기능 즉 Event를 시간 순서대로 배치한다.

![회원, 게시판, Q&A 기능에서 도출한 이벤트 아홉 개를 시간 순서대로 늘어놓은 이벤트 스토밍 첫 단계](./images/msa-1-ddd-bounded-context-5.svg)

그림은 요구기능 이름을 그대로 적은 것이고, 앞에서 본 규칙대로 쓰면 `회원 가입`은 `회원이 가입되었다`가 된다.

### Command와 Business Flow

Event가 정리되면 해당 Event를 발생시킨 행동을 찾는다.

이를 **Command**라고 한다.

각 Event를 발생시키는 Trigger, 즉 Command를 도출해 Event와 함께 시간 순서대로 배치한다.

![아홉 개 이벤트 왼쪽에 각 이벤트를 일으키는 커맨드 일곱 개를 붙인 이벤트 스토밍 둘째 단계](./images/msa-1-ddd-bounded-context-6.svg)

그림에는 명령을 내리는 화면 이름을 적었지만, Command는 화면 자체가 아니라 그 화면에서 내리는 행동이다. `가입 화면`이라면 Command는 `회원 가입`이다.

```text
주문 생성
    ↓
주문이 생성되었다


결제 승인
    ↓
결제가 승인되었다
```

여기에 Command를 실행한 Actor, 특정 Event 이후 다음 행동을 발생시키는 Policy, 외부 시스템 등을 붙이면 Business Flow가 구체화된다.

```text
Actor
  ↓
Command
  ↓
Aggregate
  ↓
Domain Event
  ↓
Policy
  ↓
Next Command
```

Event Storming의 핵심은 각각의 요소를 외우는 것이 아니다.

Business Flow를 펼쳐놓고

```text
이 Event는 왜 발생했는가

누가 이 행동을 시작했는가

어떤 Rule을 통과해야 하는가

이후에는 어떤 행동이 이어지는가

서로 다른 의미를 가진 영역은 어디에서 나뉘는가
```

를 찾아가는 데 있다.


### Aggregate

Command가 상태를 변경할 때 해당 Business Rule과 데이터 일관성을 책임지는 Domain Model의 경계가 필요하다.

이를 **Aggregate**라고 한다.

예를 들어 주문을 다음과 같이 구성할 수 있다.

```text
Order Aggregate

Order ← Aggregate Root
├─ OrderItem
└─ DeliveryAddress
```

외부에서는 Aggregate Root인 `Order`를 통해 주문 상태를 변경한다.

이를 통해

```text
취소된 주문에는 상품을 추가할 수 없다.

주문 금액은 OrderItem의 합계와 일치해야 한다.
```

같은 Business Rule을 하나의 일관성 경계 안에서 관리할 수 있다.

Aggregate는 Entity 하나와 같은 개념도 아니고 DB Table을 묶는 기준도 아니다.

> **함께 일관성을 지켜야 하는 Domain Object의 경계**

라고 보는 것이 적절하다.

### Bounded Context 후보 식별

Event와 Command, Aggregate를 전체 Business Flow에 배치하면 서로 강하게 관련된 영역이 보이기 시작한다.

하나 이상의 Aggregate가 포함되도록 경계를 나누면 그 경계가 Bounded Context이고, 이렇게 도출한 Bounded Context를 Microservice 후보로 본다.

![이벤트와 커맨드에 회원, 게시판, Q&A 애그리게잇을 더하고 점선으로 세 바운디드 컨텍스트를 나눈 이벤트 스토밍 결과](./images/msa-1-ddd-bounded-context-7.svg)

예를 들어

```text
회원 가입
회원 탈퇴
회원 정보 수정
```

과 관련된 Model과 Rule은 하나의 영역으로 묶일 수 있다.

반면

```text
게시글 작성
게시글 수정
댓글 작성
```

은 다른 Business Language와 Model을 가질 수 있다.

이때 다음과 같은 기준을 함께 살펴볼 수 있다.

```text
같은 Business Language를 사용하는가

같은 Business Rule에 의해 변경되는가

함께 변경되는 Model인가

같은 용어가 다른 의미로 사용되기 시작하는가
```

이런 경계를 따라 Bounded Context 후보를 찾는다.

Event Storming에서 Bounded Context가 자동으로 계산되어 나오는 것은 아니다.

**Business Flow와 Model을 충분히 펼친 뒤 응집도가 높은 영역과 의미가 달라지는 지점을 발견하는 과정**이다.

Event Storming의 전체 순서를 정리하면 다음과 같다.

![이벤트 도출에서 커맨드 도출, 애그리게잇 식별, 바운디드 컨텍스트 식별, 마이크로서비스 도출로 이어지고 마지막 단계에서 애그리게잇 식별로 돌아가 반복하는 다섯 단계](./images/msa-1-ddd-bounded-context-8.svg)


---

## Bounded Context에서 Microservice로

Domain 분석을 통해 다음과 같은 Bounded Context가 나왔다고 해보자.

![회원관리, 게시판관리, Q&A관리 바운디드 컨텍스트를 상호 호출관계와 독립적 배포 가능성을 검토해 세 마이크로서비스로 전환하는 그림](./images/msa-1-ddd-bounded-context-9.svg)

한 팀이 원활하게 운영할 수 있도록 Microservice를 합치거나 나눌 수도 있다.

```text
회원 관리 Context

게시판 Context

Q&A Context
```

각 Context가 독립적인 Business 책임과 Domain Model을 가지고 있다면 자연스럽게 Microservice 후보가 될 수 있다.

```text
회원 관리 Context
        ↓
회원 Service

게시판 Context
        ↓
게시판 Service

Q&A Context
        ↓
Q&A Service
```

다만 다음처럼 기계적으로 대응시키는 것은 아니다.

```text
Bounded Context 1개
=
Microservice 1개
```

Bounded Context는 **Domain Model의 경계**이고 Microservice는 **독립적으로 개발하고 배포할 수 있는 Software Unit**이다.

실제 Service Boundary를 확정하려면 Domain Boundary뿐 아니라 다음과 같은 운영적인 조건도 함께 봐야 한다.

```text
변경 빈도

배포 단위

Data 관리

Transaction 범위

Service 간 통신량

팀 구조
```

Microservice를 지나치게 작게 나누면 오히려

```text
Service A
  ↓
Service B
  ↓
Service C
  ↓
Service D
```

처럼 계속 서로를 호출해야 하는 강하게 결합된 분산 시스템이 될 수도 있다.

따라서 Bounded Context는 Microservice의 정답이라기보다 **Service Boundary를 판단할 수 있는 강력한 후보 경계**라고 보는 것이 적절하다.

---

## MSA 설계의 다음 단계

지금까지의 흐름을 정리하면 다음과 같다.

```text
Business Domain
      ↓
Subdomain
      ↓
Ubiquitous Language
      ↓
Bounded Context
      ↓
Context Map
      ↓
Microservice 후보
```

Event Storming은 이 과정에서 실제 Business Flow를 펼쳐 Domain과 Boundary를 탐색하는 방법으로 활용할 수 있다.

```text
Event Storming
      ↓
Domain Event
      ↓
Command / Actor
      ↓
Aggregate
      ↓
Bounded Context 후보
```

결국 중요한 것은 기술 구조부터 먼저 나누는 것이 아니다.

**Business에서 함께 움직이는 Model과 Rule을 찾고, 서로 다른 의미와 책임이 나타나는 지점에서 경계를 만드는 것**이 먼저다.

이렇게 Microservice 후보를 도출하면 다음 단계부터는 다른 문제가 시작된다.

```text
Order Service
      │
      │ Network
      ▼
Payment Service
```

Application 내부에서 끝나던 호출이 Network를 넘어가고, 각 Service가 별도의 Database를 가지면서 Transaction의 범위도 달라진다.

즉 첫 번째 설계 단계가

> **어디까지 하나의 Service로 볼 것인가**

였다면,

다음 단계는

> **나뉜 Service들이 분산 환경에서 어떻게 협력할 것인가**

가 된다.

다음 글에서는 Service Dependency와 통신 방식, Circuit Breaker, Event 기반 통신, 분산 Transaction과 Saga 등 **Microservice를 나눈 이후의 설계**를 이어서 살펴본다.
