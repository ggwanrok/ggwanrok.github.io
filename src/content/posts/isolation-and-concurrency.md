---
title: "이상 현상과 격리수준"
date: 2026-07-30T11:34:25.875+09:00
series: database
description: "동시 실행에서 생기는 이상 현상과 SQL 격리수준별 보장, 격리수준 선택 기준."
---

여러 트랜잭션을 동시에 실행하면 어떤 잘못된 결과가 생기고, 격리수준은 그 가운데 무엇을 막아 줄까? 이 글에서는 이상 현상을 하나씩 살펴본 뒤, SQL의 네 가지 격리수준이 어디까지 보장하는지와 격리수준을 고르는 기준을 정리한다. 동시 실행의 결과가 하나씩 실행한 결과와 같은지를 따지는 직렬 가능성은 [트랜잭션과 직렬 가능성](/posts/transaction-serializability/)에서 다뤘다.

## 동시성 제어의 목표

데이터베이스에는 여러 사용자가 동시에 접근한다. 예를 들어 은행 시스템에서는 한 사용자가 계좌이체를 수행하는 동안 다른 사용자가 같은 계좌의 잔액을 조회하거나 결제할 수 있다. 쇼핑몰에서는 여러 사용자가 동시에 마지막 재고 한 개를 주문할 수 있고, 예약 시스템에서는 같은 좌석을 동시에 선택할 수 있다.

이러한 요청을 하나씩 순서대로 처리하면 정합성은 유지하기 쉽지만 처리량이 크게 떨어진다. 반대로 아무런 제어 없이 동시에 실행하면 다음 문제가 발생할 수 있다.

- 아직 확정되지 않은 값을 읽음
- 다른 트랜잭션의 변경을 덮어씀
- 한 트랜잭션 안에서 같은 값을 다르게 읽음
- 서로 연관된 데이터가 일관되지 않은 시점으로 조회됨
- 업무 규칙을 위반하는 상태로 두 트랜잭션이 함께 커밋됨

데이터베이스의 동시성 제어는 다음 두 목표를 동시에 달성하려는 기술이다.

```text
정확성
→ 동시 실행 결과가 데이터 정합성을 해치지 않아야 함

동시성
→ 가능한 많은 트랜잭션을 서로 기다리지 않고 실행해야 함
```

동시성 제어는 모든 작업을 막지 않고 다음 질문에 답한다.

> 어떤 작업은 동시에 허용하고, 어떤 작업은 기다리게 하며, 어떤 작업은 실패시켜야 하는가?

## 동시 실행에서 발생하는 이상 현상

`BEGIN`과 `COMMIT`으로 묶으면 원자성과 복구 경계는 생기지만, 그것만으로 모든 동시성 문제가 해결되지는 않는다. 트랜잭션이 적절히 격리되지 않으면 여러 형태의 데이터 이상이 발생할 수 있다. SQL 표준의 대표 현상 외에도 실제 애플리케이션에서는 Lost Update, Read Skew, Write Skew 등을 함께 이해해야 한다.

### Dirty Write

Dirty Write는 한 트랜잭션이 아직 커밋하지 않은 값을 다른 트랜잭션이 덮어쓰는 현상이다. 초기값:

```text
X = 100
```

실행:

```text
T₁: X = 200으로 변경
T₂: T₁이 끝나기 전에 X = 300으로 변경
T₁: ROLLBACK
```

이제 복구 과정에서 X를 어떤 값으로 되돌려야 하는지 문제가 생긴다.

- T₁ 이전 값인 100?
- T₂가 기록한 300?

Dirty Write는 복구와 정합성을 심각하게 훼손하므로 대부분의 트랜잭션 시스템이 가장 기본적으로 방지한다.

### Dirty Read

Dirty Read는 다른 트랜잭션이 아직 커밋하지 않은 값을 읽는 현상이다. 초기 상태:

```text
X = 100
```

실행:

```text
T₁: X를 200으로 변경
T₂: X를 읽음 → 200
T₁: ROLLBACK
```

T₂는 최종적으로 존재하지 않게 된 값을 읽었다.

- T₂가 읽은 값: 200
- 실제 확정된 값: 100

이후 T₂가 읽은 값을 기준으로 다른 작업까지 수행했다면 연쇄적인 오류가 발생할 수 있다.

### Non-Repeatable Read

Non-Repeatable Read는 한 트랜잭션이 동일한 행을 두 번 읽었는데 값이 달라지는 현상이다. 초기 상태:

```text
employee_id = 1
salary = 5000
```

실행:

```text
T₁: salary 조회 → 5000

T₂: salary를 6000으로 변경
T₂: COMMIT

T₁: salary 다시 조회 → 6000
```

T₁ 내부에서 동일한 행의 값이 달라졌다.

- 첫 번째 읽기: 5000
- 두 번째 읽기: 6000

이를 Fuzzy Read라고 부르기도 한다.

### Phantom Read

Phantom Read는 같은 조건으로 범위 조회를 반복했을 때 조건에 포함되는 행의 집합이 달라지는 현상이다.

```text
T₁:
salary >= 5000인 직원 조회
→ 10명
```

그 사이 다른 트랜잭션이 새로운 행을 추가한다.

```text
T₂:
salary = 7000인 직원 INSERT
COMMIT
```

T₁이 동일한 조건을 다시 실행한다.

```text
T₁:
salary >= 5000인 직원 조회
→ 11명
```

Non-Repeatable Read가 기존 행의 값 변경에 초점을 둔다면 Phantom Read는 **조건을 만족하는 행 집합의 변화**에 초점을 둔다.

```text
Non-Repeatable Read
→ 같은 행의 값이 변함

Phantom Read
→ 같은 조건의 결과 집합이 변함
```

Phantom을 막으려면 현재 존재하는 행만 잠그는 것으로 충분하지 않을 수 있다. 아직 존재하지 않는 행이 조건 범위에 삽입되는 것도 막아야 하므로 Predicate Lock이나 Key-Range Lock과 같은 범위 보호가 필요할 수 있다.

### Lost Update

Lost Update는 두 트랜잭션이 같은 값을 읽고 각각 수정한 뒤, 한쪽 변경이 다른 변경을 덮어쓰는 현상이다. 초기값:

```text
X = 100
```

실행:

```text
T₁: X를 읽음 → 100
T₂: X를 읽음 → 100

T₁: X에 10을 더함 → 110
T₂: X에 20을 더함 → 120

T₁: X = 110 기록
T₂: X = 120 기록
```

최종값:

```text
X = 120
```

정상적으로 두 변경이 모두 반영되었다면 다음 값이 되어야 한다.

```text
X = 130
```

하지만 T₁의 `+10` 변경이 사라졌다.

Dirty Read는 커밋되지 않은 값을 읽는 문제이고, Lost Update는 두 변경 중 하나가 덮어써져 사라지는 문제다. 두 트랜잭션이 모두 정상적으로 커밋된 값 100을 읽고 각각 결과를 저장해도 한쪽 변경이 유실될 수 있으므로, Lost Update는 Dirty Read 없이도 발생할 수 있다.

#### Read-Modify-Write 패턴

Lost Update는 다음 패턴에서 자주 발생한다.

1. 현재 값 읽기
2. 애플리케이션에서 계산
3. 계산 결과를 다시 저장

```sql
SELECT quantity
FROM products
WHERE product_id = 1;

-- 애플리케이션에서 quantity - 1 계산

UPDATE products
SET quantity = 계산된_값
WHERE product_id = 1;
```

동시에 여러 트랜잭션이 같은 값을 읽으면 갱신이 유실될 수 있다.

#### 원자적 갱신

가능하면 계산을 데이터베이스 내부의 하나의 연산으로 표현하는 것이 안전하다.

```sql
UPDATE products
SET quantity = quantity - 1
WHERE product_id = 1;
```

이 경우 읽기와 쓰기를 분리하지 않고 하나의 갱신 연산으로 처리할 수 있다. 다만 업무 조건까지 함께 검사해야 한다면 다음과 같이 작성할 수 있다.

```sql
UPDATE products
SET quantity = quantity - 1
WHERE product_id = 1
  AND quantity > 0;
```

영향받은 행 수를 확인하여 재고 부족 여부를 판단한다.

```text
1
→ 구매 성공

0
→ 재고 부족 또는 상품 없음
```

원자적인 조건부 갱신으로 조회와 변경 사이의 경쟁을 줄인다.

### Read Skew

Read Skew는 하나의 트랜잭션이 서로 관련된 여러 데이터를 서로 다른 시점의 상태로 읽는 현상이다. 다음 불변식이 있다고 하자.

```text
A 계좌 잔액 + B 계좌 잔액 = 100만 원
```

초기 상태:

```text
A = 500,000
B = 500,000
```

T₂가 A에서 B로 100,000원을 이체한다.

```text
A: 500,000 → 400,000
B: 500,000 → 600,000
```

T₁의 조회가 다음처럼 실행될 수 있다.

```text
T₁: A 조회 → 500,000

T₂: 이체 수행 후 COMMIT

T₁: B 조회 → 600,000
```

T₁이 계산한 합계:

```text
500,000 + 600,000 = 1,100,000
```

실제로 어느 시점에도 총액이 1,100,000원이었던 적은 없다. T₁은 서로 다른 시점의 데이터를 조합해 일관되지 않은 상태를 관찰했다. 이를 Inconsistent Analysis라고도 한다.

### Write Skew

Write Skew는 서로 다른 행을 수정하는 두 트랜잭션이 같은 조건을 읽고 각각의 변경을 커밋하여 전체 업무 규칙을 위반하는 현상이다. Lost Update와 달리 두 트랜잭션이 같은 행을 덮어쓰지 않을 수도 있다.

#### 당직 의사 예시

다음 규칙이 있다고 하자.

> 항상 최소 한 명의 의사가 당직 상태여야 한다.

초기 상태:

- 의사 A: 당직
- 의사 B: 당직

각 의사는 자신이 퇴근해도 다른 의사가 남아 있다면 당직을 해제할 수 있다. T₁과 T₂가 동시에 실행된다.

| T₁ | T₂ |
| --- | --- |
| 현재 당직 의사 수 조회 → 2명 | 현재 당직 의사 수 조회 → 2명 |
| 의사 A를 당직 해제 | 의사 B를 당직 해제 |

각 트랜잭션은 자신이 읽은 시점에서는 규칙을 만족한다고 판단한다.

- T₁ 관점: B가 남아 있음
- T₂ 관점: A가 남아 있음

두 트랜잭션이 모두 커밋하면 의사 A와 B가 모두 당직이 아니게 되어 업무 규칙이 깨진다. 두 트랜잭션은 서로 다른 행을 변경했으므로 단순한 동일 행 Write-Write 충돌 검사만으로는 막히지 않을 수 있다.

#### Lost Update와 Write Skew 비교

```text
Lost Update
→ 같은 데이터 항목을 갱신
→ 한쪽 변경이 덮어써짐

Write Skew
→ 서로 다른 데이터 항목을 갱신할 수 있음
→ 읽은 조건 사이의 논리적 제약이 깨짐
```

Write Skew는 Snapshot Isolation과 Serializable의 차이를 설명할 때 매우 중요한 현상이다. Snapshot Isolation은 트랜잭션이 한 시점의 스냅샷만 보고 읽는 방식으로, [MVCC, Snapshot Isolation, 낙관적 잠금](/posts/mvcc-snapshot-isolation/)에서 자세히 다룬다.

### Serialization Anomaly

Serialization Anomaly는 동시 실행 결과를 어떤 직렬 실행 순서로도 설명할 수 없는 현상을 포괄한다. Dirty Read나 Non-Repeatable Read 같은 개별 현상이 나타나지 않더라도 여러 트랜잭션의 읽기·쓰기 의존 관계가 순환하면 직렬 가능하지 않을 수 있다.

> T₁은 T₂보다 먼저 실행된 것처럼 보이고
> T₂는 T₃보다 먼저 실행된 것처럼 보이며
> T₃는 다시 T₁보다 먼저 실행된 것처럼 보임

의존 관계:

```text
T₁ → T₂ → T₃ → T₁
```

이러한 순환은 어떤 단일한 직렬 순서로도 표현할 수 없다.

## SQL 격리수준

SQL 표준은 대표적으로 다음 네 가지 격리수준을 정의한다.

- READ UNCOMMITTED
- READ COMMITTED
- REPEATABLE READ
- SERIALIZABLE

격리수준은 트랜잭션이 동시에 실행될 때 어떤 현상을 허용할지를 나타낸다. 다만 중요한 주의점이 있다.

> 격리수준의 이름이 같더라도 실제 구현과 보장 범위는 DBMS마다 다를 수 있다.

SQL 표준의 현상 기반 정의와 실제 DBMS의 Lock, MVCC, Snapshot 구현은 반드시 구분해서 이해해야 한다. 예를 들어 어떤 시스템은 Repeatable Read를 Lock 기반으로 구현하고, 다른 시스템은 Snapshot Isolation과 유사하게 구현할 수 있다.

### SQL 표준 격리수준 비교

전통적인 SQL 표준 기준을 단순화하면 다음과 같다.

| 격리수준             | Dirty Read | Non-Repeatable Read | Phantom Read |
| ---------------- | ---------: | ------------------: | -----------: |
| Read Uncommitted |         가능 |                  가능 |           가능 |
| Read Committed   |         방지 |                  가능 |           가능 |
| Repeatable Read  |         방지 |                  방지 |           가능 |
| Serializable     |         방지 |                  방지 |           방지 |

하지만 이 표만으로 모든 동시성 문제를 설명할 수는 없다. 예를 들어 다음 현상은 별도로 확인해야 한다.

- Dirty Write
- Lost Update
- Read Skew
- Write Skew
- Serialization Anomaly

특히 Snapshot Isolation은 전통적인 세 가지 현상을 상당 부분 막으면서도 Write Skew를 허용할 수 있다.

### Read Uncommitted

Read Uncommitted는 다른 트랜잭션이 아직 커밋하지 않은 변경을 읽을 수 있는 가장 낮은 격리수준이다. 앞의 Dirty Read 예처럼 T₁이 롤백하면 T₂는 존재하지 않게 된 값을 읽은 것이 된다. 허용될 수 있는 현상:

- Dirty Read
- Non-Repeatable Read
- Phantom Read
- Read Skew
- Lost Update
- 기타 직렬화 이상

Dirty Read는 잘못된 값을 기반으로 후속 작업을 수행하게 할 수 있고, 그 값을 읽은 트랜잭션까지 되돌려야 하는 연쇄 롤백 문제를 발생시킬 수 있다. 따라서 일반적인 업무 트랜잭션에서는 거의 사용하지 않는다. DBMS가 더 높은 수준으로 처리하기도 하는데, PostgreSQL은 이 격리수준을 요청해도 Read Committed로 동작한다.

### Read Committed

Read Committed는 커밋된 데이터만 읽을 수 있도록 보장한다.

```text
다른 트랜잭션의 미커밋 변경
→ 읽지 않음
```

따라서 Dirty Read는 방지한다. 하지만 하나의 트랜잭션 안에서도 각 명령이 서로 다른 커밋 상태를 볼 수 있다.

1. T₁의 첫 번째 SELECT는 해당 시점까지 커밋된 데이터를 읽는다.
2. 다른 트랜잭션이 COMMIT한다.
3. T₁의 두 번째 SELECT는 새로 커밋된 데이터까지 포함할 수 있다.

따라서 다음 현상이 발생할 수 있다.

- Non-Repeatable Read
- Phantom Read
- Read Skew
- Lost Update 가능성
- 기타 직렬화 이상

Read Committed는 비교적 높은 동시성을 제공하기 때문에 PostgreSQL을 비롯한 많은 시스템의 기본 격리수준으로 사용된다. 하지만 여러 SQL이 동일한 데이터 상태를 전제로 해야 하는 업무에서는 추가적인 동시성 제어가 필요하다.

### Repeatable Read

Repeatable Read는 하나의 트랜잭션 안에서 이미 읽은 행을 다시 읽었을 때 같은 값을 유지하는 것을 목표로 한다.

1. 첫 번째 읽기: `X = 100`
2. 다른 트랜잭션이 `X = 200`으로 변경 후 커밋
3. 두 번째 읽기: 여전히 `X = 100`

따라서 다음 현상을 방지한다.

- Dirty Read
- Non-Repeatable Read

전통적인 SQL 표준 정의에서는 Phantom Read는 발생할 수 있다. 기존 행의 값은 반복해서 같게 읽을 수 있지만, 검색 조건에 새로 포함되는 행은 나타날 수 있다.

다만 PostgreSQL처럼 Repeatable Read를 Snapshot Isolation 형태로 구현하면 같은 스냅샷을 계속 보기 때문에 Phantom도 보이지 않는다. 그러나 Phantom이 보이지 않는다고 해서 반드시 Serializable인 것은 아니다.

```text
같은 스냅샷 유지
≠
직렬 가능성 완전 보장
```

Snapshot 기반 Repeatable Read에서는 Write Skew가 발생할 수 있다. 같은 행을 동시에 수정할 때의 동작은 DBMS마다 다르다. PostgreSQL은 스냅샷을 만든 뒤 다른 트랜잭션이 커밋한 행을 수정하려 하면 오류로 실패시키지만, MySQL InnoDB에서는 조회에 보이지 않던 그 변경 위에 `UPDATE`가 적용될 수 있다.

### Serializable

Serializable은 동시에 실행된 트랜잭션의 결과가 어떤 직렬 실행 결과와 동일하도록 보장하는 가장 강한 격리수준이다.

실제로는 동시에 실행하지만, 결과는 T₁ → T₂ 또는 T₂ → T₁과 같은 직렬 순서로 설명할 수 있다.

Serializable은 다음을 목표로 한다.

- Dirty Read 방지
- Non-Repeatable Read 방지
- Phantom Read 방지
- Lost Update 방지
- Write Skew 방지
- Serialization Anomaly 방지

하지만 Serializable이 모든 트랜잭션을 실제로 하나씩 실행한다는 뜻은 아니다. DBMS는 다음 방법 중 하나를 사용할 수 있다.

- Two-Phase Locking(2PL)과 Predicate 또는 Key-Range Locking을 함께 사용
- Serializable Snapshot Isolation(SSI)
- 기타 직렬 가능성 보장 알고리즘

충돌하는 트랜잭션을 기다리게 할 수도 있고, 직렬 가능성이 깨질 위험이 있으면 트랜잭션 하나를 실패시킬 수도 있다. 따라서 Serializable에서는 다음 상황을 애플리케이션이 고려해야 한다.

- 잠금 대기 증가
- 데드락 가능성
- 직렬화 실패
- 트랜잭션 재시도
- 동시성 감소

## 격리수준과 동시성 제어 방식의 관계

격리수준은 애플리케이션에 제공되는 **보장 수준**이다. Lock, MVCC(여러 버전 유지), Timestamp(타임스탬프로 순서 결정), OCC(커밋 전 충돌 검증)는 그 보장을 구현하는 **메커니즘**이다. Lock은 [Lock, 2PL, 데드락](/posts/lock-2pl-deadlock/)에서, 나머지 방식은 [MVCC, Snapshot Isolation, 낙관적 잠금](/posts/mvcc-snapshot-isolation/)에서 다룬다.

```text
격리수준
→ 무엇을 보장할 것인가?

동시성 제어 알고리즘
→ 그 보장을 어떻게 구현할 것인가?
```

따라서 다음과 같이 단순 연결하면 안 된다.

- Read Committed = Lock
- Repeatable Read = MVCC
- Serializable = 무조건 전체 잠금

같은 격리수준도 여러 방식으로 구현할 수 있다.

```text
Serializable
├─ 2PL에 Predicate Lock이나 Key-Range Lock을 더해 구현 가능
└─ SSI로 구현 가능
```

반대로 MVCC를 사용한다고 해서 자동으로 Serializable이 되는 것도 아니다.

## 격리수준 선택 기준

격리수준을 높이면 데이터 이상 가능성은 줄어들지만 비용이 발생할 수 있다.

- 잠금 범위 증가
- 잠금 유지시간 증가
- 대기 증가
- 충돌 증가
- 트랜잭션 실패 증가
- 처리량 감소 가능

반대로 낮은 격리수준은 동시성을 높일 수 있지만 애플리케이션이 직접 처리해야 하는 문제가 늘어난다.

- 재검증
- 버전 검사
- 명시적 잠금
- 원자적 UPDATE
- 제약조건
- 재시도

따라서 격리수준은 다음 기준으로 선택해야 한다.

- 업무 규칙의 중요도
- 동일 데이터에 대한 동시 접근 빈도
- 트랜잭션 길이
- 읽기 중심인지 쓰기 중심인지
- 충돌 발생 확률
- 재시도 가능 여부
- 허용 가능한 응답시간

### Read Committed가 적합할 수 있는 경우

- 각 SQL 문장의 일관성만 중요
- 트랜잭션 내 반복 조회가 같은 결과일 필요 없음
- 높은 동시성이 중요
- 변경 시 조건부 UPDATE나 명시적 잠금 사용 가능

예:

- 일반적인 단건 조회
- 독립적인 상태 변경
- 원자적 UPDATE

### Repeatable Read 또는 Snapshot이 적합할 수 있는 경우

- 트랜잭션 전체에서 동일한 데이터 Snapshot 필요
- 여러 번 조회해도 같은 분석 결과 필요
- 장시간 읽기 작업에서 일관된 시점 필요

주의:

- Write Skew 가능성
- 구현별 Phantom 처리 차이
- 쓰기 충돌 시 실패 가능

### Serializable이 적합할 수 있는 경우

- 여러 행과 조건에 걸친 업무 규칙이 중요
- Write Skew를 허용할 수 없음
- 동시 실행 결과가 반드시 직렬 가능해야 함
- 트랜잭션 재시도가 가능함

주의:

- 잠금 대기 또는 직렬화 실패
- 재시도 로직 필요
- 긴 트랜잭션에서 충돌 증가
