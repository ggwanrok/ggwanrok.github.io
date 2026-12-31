---
title: "실행계획의 스캔과 조인 노드"
date: 2026-07-31T00:18:46.491+09:00
series: database
description: "Sequential Scan, Index Scan, Bitmap Scan과 Nested Loop, Hash Join, Merge Join이 동작하는 방식, 유리한 상황, 노드마다 확인할 값."
---

인덱스가 있는 테이블인데 실행계획에 `Seq Scan`이 나오거나, 비슷한 조인 쿼리인데 어떤 때는 Nested Loop가, 어떤 때는 Hash Join이 나오기도 한다. 노드 이름만 보면 잘못된 계획처럼 보이지만, 행 수와 데이터가 놓인 모양에 따라 그 선택이 가장 빠를 수 있다.

[EXPLAIN 읽는 법](/posts/postgresql-query-plan/)에서는 cost, rows, loops, Buffers를 읽었다. 이 글에서는 그 값이 붙는 노드 가운데 테이블을 읽는 스캔 노드를 먼저 다루고, 읽은 행을 연결하는 조인 노드를 이어서 다룬다. 노드마다 어떻게 동작하고 언제 유리한지 알면, 계획에 나온 노드가 적절한지 판단할 수 있다.

## 테이블을 직접 읽는 스캔

### Sequential Scan

Sequential Scan은 테이블의 페이지를 처음부터 끝까지 순차적으로 읽는다. 실행계획에는 `Seq Scan on employees`로 나타나고, 조건이 있으면 다음과 같이 표시된다.

```text
Seq Scan on employees
  Filter: (salary >= 5000)
```

다음과 같은 경우에 적합하다.

- 테이블이 작음
- 조회 대상이 전체에서 차지하는 비율이 큼
- 적절한 인덱스가 없음
- 대부분의 페이지를 읽어야 함
- 순차 I/O가 무작위 I/O보다 효율적임

예를 들어 전체 행의 90%를 조회해야 한다면 인덱스로 각 행의 위치를 찾아가는 것보다 테이블을 한 번 순차적으로 읽는 것이 빠를 수 있다. 작은 코드 테이블을 읽는 경우에도 **Seq Scan으로 2페이지 읽기**가 인덱스 탐색과 Heap 접근보다 빠를 수 있다.

따라서 `Seq Scan = 무조건 나쁨`은 잘못된 판단이다. 중요한 것은 노드 이름이 아니라 다음 정보다.

- 테이블 크기
- 실제 반환 행 수
- 읽은 페이지 수
- 필터 제거 행 수
- 반복 횟수
- 전체 실행시간

### Filter와 Rows Removed by Filter

조건으로 제거한 행 수는 `Rows Removed by Filter`에 나온다.

```text
Seq Scan on employees
  Filter: (salary >= 5000)
  Rows Removed by Filter: 900000
```

테이블의 행을 읽은 뒤 90만 행을 Filter에서 제거했다는 뜻이다. 다음 가능성을 검토할 수 있다.

- 조건에 적합한 인덱스가 없는가?
- 컬럼을 함수나 계산식으로 감싸서 인덱스로 찾을 수 없는 조건(SARGable하지 않은 조건)인가?
- 조회 결과는 실제로 적은가?
- 통계정보가 잘못되었는가?
- Sequential Scan이 여전히 합리적인가?

`Rows Removed by Filter`가 많다고 무조건 인덱스가 필요한 것은 아니다. 전체 1억 건 중 9천만 건을 제거하고 1천만 건을 반환한다면 여전히 Sequential Scan이 합리적일 수 있다.

### Parallel Sequential Scan과 Gather

대용량 테이블은 여러 Worker가 나누어 읽을 수 있다. 각 Worker가 만든 결과는 `Gather` 또는 `Gather Merge`가 수집한다.

```text
Gather
  Workers Planned: 2
  Workers Launched: 2
  → Parallel Seq Scan on large_table
```

Gather는 각 Worker가 만든 결과를 순서 보장 없이 모은다.

```text
Leader와 Worker가 테이블 블록을 나누어 읽음
→ 각 프로세스가 조건 검사
→ Gather가 결과를 모음
```

`Gather Merge`는 각 Worker의 정렬된 결과를 전체 정렬 순서를 유지하면서 병합한다. `ORDER BY` 결과를 병렬로 처리할 때 나타날 수 있다.

```text
Gather Merge
  Workers Planned: 2
  → Sort
       → Parallel Seq Scan
```

병렬 처리에서는 다음 항목을 확인한다.

- Workers Planned
- Workers Launched
- 각 Worker의 실제 행 수
- 병렬 처리 시작 비용
- Gather 병목

병렬 처리는 항상 빠른 것은 아니다. 테이블이 작거나 결과가 매우 적을 때, 병렬 프로세스를 시작하거나 Leader가 결과를 모으는 비용이 클 때는 단일 프로세스가 더 효율적일 수 있다.

### TID Scan

TID Scan은 행의 물리적 위치를 직접 지정했을 때 사용할 수 있는 특수한 스캔이고, 실행계획에는 `Tid Scan on employees`로 나타난다. `ctid`는 행이 갱신되거나 테이블이 재작성되면 변경될 수 있으므로 영구적인 식별자로 사용하면 안 되고, 일반적인 업무 SQL에서 자주 사용할 방식도 아니다.

```sql
SELECT *
FROM employees
WHERE ctid = '(10,3)';
```

## 인덱스를 사용하는 스캔

### Index Scan

Index Scan은 인덱스에서 조건에 맞는 행의 위치를 찾고 해당 Heap 페이지로 이동한다.

```text
Index Scan using idx_employees_department
  on employees
```

동작 순서는 다음과 같다.

```text
인덱스 탐색
→ 행 위치 확인
→ Heap 페이지 접근
→ MVCC 가시성 확인
→ 행 반환
```

조회 행이 많고 데이터가 여러 Heap 페이지에 흩어져 있다면 무작위 페이지 접근이 증가한다.

```text
인덱스에서 TID 확인
→ Heap Page 10
→ Heap Page 915
→ Heap Page 42
→ Heap Page 700
```

이 경우 Sequential Scan이나 Bitmap Scan이 더 효율적일 수 있다.

### Index Cond와 Filter

`Index Cond: (department_id = 10)`은 인덱스 안에서 검사하는 조건이다. 이처럼 인덱스의 첫 컬럼에 걸린 조건은 인덱스를 읽는 범위를 좁힌다. 복합 인덱스에서 앞쪽 컬럼에 동등 조건이 없으면, 뒤쪽 컬럼의 조건은 `Index Cond`에 나오더라도 테이블 접근만 줄이고 인덱스를 읽는 범위는 줄이지 못할 수 있다. 실제로 읽은 페이지 수는 `Buffers`로 확인한다.

`Filter: (salary >= 5000)`은 인덱스에서 후보 행을 찾고 Heap 행을 읽은 뒤 적용한 조건이다. 두 조건이 함께 나오면 다음처럼 처리된다.

```text
Index Cond: (department_id = 10)
Filter: (salary >= 5000)
```

```text
department_id = 10인 인덱스 범위 탐색
→ 해당 행을 Heap에서 읽음
→ salary >= 5000인지 검사
```

`Filter`에서 많은 행이 제거된다면 복합 인덱스나 부분 인덱스, SQL 조건 재구성을 검토할 수 있다. 다만 Filter가 존재한다고 무조건 문제가 있는 것은 아니다.

### Index Only Scan

Index Only Scan은 필요한 컬럼을 인덱스에서 모두 얻을 수 있을 때 사용될 수 있다.

```text
Index Only Scan using idx_employees_department_cover
  on employees
```

필요 조건은 다음과 같다.

- 검색 조건에 필요한 컬럼이 인덱스에 있음
- 결과 반환에 필요한 컬럼도 인덱스에 있음
- 인덱스 접근 방식이 Index Only Scan을 지원함

### Heap Fetches와 Visibility Map

PostgreSQL에서는 인덱스 엔트리만 보고 행의 가시성을 항상 판단할 수 있는 것은 아니다. 따라서 Heap 페이지가 Visibility Map에서 `all-visible`로 표시되어 있지 않으면 Heap을 확인해야 한다.

```text
Index Only Scan
  Heap Fetches: 120
```

`Heap Fetches`가 많다면 실행계획 이름은 Index Only Scan이지만 실제 Heap 접근이 많이 발생한 것이다. 이상적인 형태는 `Heap Fetches: 0`이다. VACUUM이 적절히 수행되어 Visibility Map이 관리되면 Heap Fetches를 줄일 수 있다.

### Bitmap Index Scan과 Bitmap Heap Scan

Bitmap Scan은 조회 결과가 적지도 많지도 않은 중간 영역에서 유리할 수 있다.

```text
Bitmap Heap Scan on employees
  Recheck Cond: (department_id = 10)
  → Bitmap Index Scan on idx_employees_department
       Index Cond: (department_id = 10)
```

동작 순서는 다음과 같다.

1. 인덱스에서 조건에 맞는 TID 수집
2. TID를 Bitmap으로 구성
3. Heap 페이지 번호 기준으로 정리
4. 같은 페이지의 행을 묶어서 읽음
5. 필요한 경우 조건 재검사

일반 Index Scan보다 Heap 페이지에 대한 무작위 접근을 줄일 수 있다.

### BitmapAnd와 BitmapOr

여러 인덱스 결과를 결합할 수도 있다.

```text
BitmapAnd
  → Bitmap Index Scan on idx_users_region
  → Bitmap Index Scan on idx_users_grade
```

```text
BitmapOr
  → Bitmap Index Scan on idx_orders_paid
  → Bitmap Index Scan on idx_orders_pending
```

이를 통해 하나의 복합 인덱스가 없어도 여러 단일 인덱스의 결과를 결합할 수 있다. 하지만 항상 복합 인덱스보다 효율적인 것은 아니다.

### Exact Bitmap과 Lossy Bitmap

메모리가 충분하면 각 행 위치를 정확하게 저장할 수 있고, 부족하면 페이지 단위 정보만 저장할 수 있다.

```text
Exact Bitmap
→ 정확한 TID 저장

Lossy Bitmap
→ 이 페이지에 후보 행이 있다는 것만 저장
```

Lossy Bitmap에서는 페이지의 행을 다시 확인해야 한다. 실행계획에 다음 정보가 나타날 수 있다.

```text
Heap Blocks: exact=100 lossy=50
Rows Removed by Index Recheck: 1000
```

`work_mem`이 너무 작거나 후보 행이 지나치게 많을 때 Lossy Bitmap이 증가할 수 있다.

## 조인 종류와 조인 알고리즘

스캔으로 읽은 행은 조인 노드에서 연결된다. 조인에는 서로 다른 두 분류가 있다.

| 분류 | 정하는 것 | 해당하는 것 |
| --- | --- | --- |
| 논리적 조인 종류 | 어떤 행을 결과에 남길 것인가 | INNER JOIN, LEFT OUTER JOIN, RIGHT OUTER JOIN, FULL OUTER JOIN, SEMI JOIN, ANTI JOIN |
| 물리적 조인 알고리즘 | 실제 행을 어떻게 매칭할 것인가 | Nested Loop, Hash Join, Merge Join |

예를 들어 LEFT JOIN은 왼쪽 행을 모두 유지한다는 논리적 의미이고, Hash Join은 실제 행을 매칭하는 물리적 알고리즘이다. 따라서 다음과 같은 실행계획이 모두 가능하다.

- Nested Loop Left Join
- Hash Left Join
- Merge Left Join

논리적 조인 종류별 결과는 [SQL 실전 코드](/posts/sql-practice/)에서 다룬다.

## Nested Loop Join

Nested Loop Join(NLJ)은 외부 입력의 각 행마다 내부 입력을 반복 탐색한다. 개념적으로는 중첩 반복문과 비슷하다.

```text
for 외부 입력의 각 행:
    내부 입력에서 일치하는 행 탐색
```

예를 들어 부서 테이블의 각 행을 읽으면서 해당 부서에 속한 직원을 찾는 방식이다. 부서가 3개라면 직원 검색도 3회 일어난다.

```text
10번 부서 선택
→ employees에서 10번 부서 직원 검색

20번 부서 선택
→ employees에서 20번 부서 직원 검색

30번 부서 선택
→ employees에서 30번 부서 직원 검색
```

실행계획에는 다음과 같이 나타난다.

```text
Nested Loop
  → Seq Scan on departments d
  → Index Scan on employees e
       Index Cond: (department_id = d.department_id)
```

### Nested Loop Join이 적합한 상황

- 외부 결과 행 수가 적음
- 내부 테이블의 조인 컬럼에 적절한 인덱스가 있음
- 내부에서 일치하는 행이 적음
- LIMIT처럼 소수 결과나 첫 번째 결과를 빠르게 반환해야 함

내부 테이블에 다음과 같은 인덱스가 있다고 가정하자.

```sql
CREATE INDEX idx_employees_department_id
ON employees(department_id);
```

부서 한 행을 읽을 때마다 전체 직원 테이블을 처음부터 찾는 것이 아니라 인덱스를 이용해 해당 부서의 직원만 찾을 수 있다. 이를 Index Nested Loop Join이라고 한다.

### 반복 횟수가 커지는 경우

외부 테이블의 행이 많고 내부 테이블에서 인덱스를 사용할 수 없다면 반복적인 탐색 비용이 커진다. 최악의 경우 다음처럼 매우 많은 비교가 발생할 수 있다.

```text
외부 테이블 10,000행
×
내부 테이블 100,000행
```

인덱스가 있더라도 다음 신호가 보이면 반복 횟수를 확인한다.

- 외부 결과 행 수가 예상보다 많음
- 내부 노드 loops가 매우 큼
- 내부 인덱스 탐색이 수만~수백만 번 반복됨

```text
Index Scan
  actual rows=1 loops=500000
```

한 번의 인덱스 탐색은 빠르더라도 50만 번 수행하면 전체 비용이 커진다.

### Materialize와 Memoize

내부 결과가 반복적으로 필요하지만 매번 다시 계산할 필요가 없다면 `Materialize`가 나타날 수 있다. 자식 노드의 결과를 임시로 저장해 이후 반복에서 다시 사용한다.

```text
Nested Loop
  → Seq Scan on outer_table
  → Materialize
       → Seq Scan on small_inner_table
```

Nested Loop의 내부 결과를 반복 사용할 때 외에도, 자식 계획을 매번 다시 실행하는 것보다 저장이 저렴하거나 재스캔 가능한 결과가 필요할 때 나타날 수 있다. 결과가 메모리를 초과하면 임시 파일을 사용할 수 있다. Materialize가 있다고 무조건 나쁜 것은 아니다. 반복 계산을 줄여 전체 성능을 높일 수 있다.

같은 파라미터를 이용한 내부 조회가 반복되는 경우 `Memoize`가 사용될 수 있다.

```text
Nested Loop
  → Seq Scan on orders
  → Memoize
       Cache Key: orders.customer_id
       → Index Scan on customers
```

같은 `customer_id`가 반복되면 이전 조회 결과를 캐시에서 재사용할 수 있다. 다음 항목을 확인한다.

- Cache Hits
- Cache Misses
- Evictions
- Memory Usage

## Hash Join

Hash Join(HJ)은 한쪽 입력으로 Hash Table을 만들고 다른 쪽 입력의 조인 키로 Hash Table을 탐색한다.

```text
Hash Join
  Hash Cond: (e.department_id = d.department_id)
  → Seq Scan on employees e
  → Hash
       → Seq Scan on departments d
```

크게 두 단계로 진행된다.

1. Build 단계: 일반적으로 작은 쪽 입력을 읽어 조인 키를 기준으로 Hash Table을 생성한다.
2. Probe 단계: 다른 입력을 순서대로 읽으며 각 행의 조인 키로 Hash Table을 탐색하고, 일치하는 행을 결합한다.

위 실행계획에서는 `departments`로 다음과 같은 Hash Table을 만든다.

```text
10 → Sales
20 → Marketing
30 → IT
```

그리고 `employees`를 읽으면서 조인 키를 찾는다.

```text
employees.department_id = 20
→ Hash Table에서 20 검색
→ Marketing과 결합
```

### Hash Join이 적합한 상황

- 동등 조인
- 대량 데이터 조인
- Hash Table을 만들 입력이 비교적 작음
- 양쪽 입력이 정렬되어 있지 않음
- 적절한 인덱스가 없음

Hash Join은 다음과 같은 동등 비교가 있어야 사용할 수 있다.

```sql
ON a.key = b.key
```

해시값이 같은지로 찾기 때문에 다음과 같은 범위 조건만으로는 Hash Join을 사용할 수 없다. 이때는 Nested Loop Join 등 다른 방식을 사용한다.

```sql
ON e.salary > g.minimum_salary
```

### Buckets, Batches, Memory Usage

`Hash` 노드에는 Hash Table의 크기와 사용한 메모리가 나온다.

```text
Hash
  Buckets: 65536  Batches: 1  Memory Usage: 2048kB
```

`Batches: 1`이면 Hash Table이 한 번에 메모리에서 처리되었다는 의미다. 메모리가 부족하면 `Batches: 8`처럼 여러 Batch로 나뉠 수 있다. 이 경우 임시 디스크 I/O가 발생하고 성능이 크게 저하될 수 있다.

### Hash Table을 만드는 비용

Hash Join은 Probe 입력을 처리하기 전에 Build 입력으로 Hash Table을 만들어야 한다.

```text
Build Side 전체 읽기
→ Hash Table 생성
→ 첫 조인 결과 반환
```

따라서 Nested Loop보다 Startup Cost가 클 수 있다. 하지만 대량 데이터 전체를 처리할 때는 효율적일 수 있다.

## Merge Join

Merge Join은 양쪽 입력을 조인 키 순서로 정렬한 뒤 함께 이동하면서 결합한다. Sort Merge Join(SMJ)이라고도 한다.

```text
Merge Join
  Merge Cond: (a.key = b.key)
  → Sort
       Sort Key: a.key
       → Seq Scan on a
  → Sort
       Sort Key: b.key
       → Seq Scan on b
```

동작 순서는 다음과 같다.

```text
왼쪽 입력 포인터
오른쪽 입력 포인터

두 키 비교
→ 같으면 결합
→ 작은 쪽 포인터 이동
→ 입력이 끝날 때까지 반복
```

예를 들어 두 테이블의 조인 키가 다음과 같다고 하자.

| 테이블 | JOIN 키 |
| --- | --- |
| employees | 10, 10, 20, 30, 30, 40 |
| departments | 10, 20, 30, 50 |

양쪽 데이터가 정렬되어 있으므로 현재 값을 비교하면서 위치를 이동한다. 다음에서 앞의 값은 `employees`, 뒤의 값은 `departments`다.

```text
10과 10 비교 → 일치, employees 이동
10과 10 비교 → 일치, employees 이동
20과 10 비교 → departments 이동
20과 20 비교 → 일치, employees 이동
30과 20 비교 → departments 이동
30과 30 비교 → 일치, employees 이동
30과 30 비교 → 일치, employees 이동
40과 30 비교 → departments 이동
40과 50 비교 → employees 이동, 남은 행이 없어 종료
```

이미 지나간 값을 다시 처음부터 검색할 필요가 없다.

### Merge Join이 적합한 상황

- 조인 조건이 동등 비교(=)
- 양쪽 입력이 이미 조인 키 순서로 정렬됨
- 대량 데이터를 순차적으로 처리하는 조인
- 정렬된 결과를 이후의 다른 연산에서도 활용할 수 있음

PostgreSQL의 Merge Join은 동등 조건에서만 쓸 수 있다. 범위 조건만으로 조인하면 선택되지 않는다. 인덱스를 통해 이미 정렬된 순서로 데이터를 읽을 수 있다면 별도의 Sort를 생략할 수 있다.

### 정렬 비용

입력 데이터가 정렬되어 있지 않다면 먼저 정렬 작업을 수행해야 한다.

```text
테이블 A 정렬
+
테이블 B 정렬
+
Merge 수행
```

정렬할 데이터가 많으면 다음처럼 성능이 떨어질 수 있다.

```text
대량 Sort
→ work_mem 초과
→ 임시 디스크 사용
→ 성능 저하
```

따라서 Merge Join 자체보다 입력 정렬이 병목이 될 수 있다.

## 조인 알고리즘 비교

세 알고리즘은 유리한 상황과 비용이 드는 곳이 서로 다르다.

| 구분 | Nested Loop Join | Hash Join | Merge Join |
| --- | --- | --- | --- |
| 기본 원리 | 행마다 상대 테이블 탐색 | 해시 테이블 생성 후 탐색 | 양쪽을 정렬한 뒤 병합 |
| 유리한 상황 | 작은 결과와 인덱스 | 대용량 동등 JOIN | 정렬된 대용량 데이터 |
| 인덱스 활용 | 매우 중요할 수 있음 | 없어도 동작 가능 | 정렬 인덱스 활용 가능 |
| 주요 조건 | 다양한 조건 | 동등 조건 | 동등 조건 (PostgreSQL) |
| 주요 비용 | 반복 탐색 | 해시 테이블 메모리 | 정렬 비용 |

작성자가 조인 알고리즘을 SQL 문법으로 직접 지정하는 것이 아니라, 일반적으로 옵티마이저가 선택한다. 어떤 알고리즘이 선택되었는지는 `EXPLAIN`으로 확인하고, 실제 실행 시간과 행 수까지 보려면 `EXPLAIN ANALYZE`를 사용한다.

```sql
EXPLAIN
SELECT
    e.employee_id,
    d.department_name
FROM employees e
JOIN departments d
    ON e.department_id = d.department_id;
```

조인 성능을 이해하려면 SQL 문법만 보는 것이 아니라 다음 요소를 함께 살펴봐야 한다.

- 테이블 크기
- 인덱스 존재 여부
- 필터링 이후의 행 수
- JOIN 조건
- 컬럼 값의 분포
- DBMS가 보유한 통계 정보

## Join Filter와 Semi Join, Anti Join

조인 노드에는 추가로 적용한 조건이 붙기도 하고, 짝이 있는지만 확인하는 조인이 나타나기도 한다.

### Join Filter

조인 노드에 다음과 같은 줄이 함께 나타날 수 있다.

```text
Hash Join
  Hash Cond: (a.id = b.id)
  Join Filter: (a.created_at < b.expired_at)
  Rows Removed by Join Filter: 100000
```

`Hash Cond`는 Hash Table 탐색에 사용된 조건이다. `Join Filter`는 조인 후보를 만든 뒤 추가로 적용한 조건이다.

```text
Hash Cond로 후보 결합
→ Join Filter 검사
→ 조건을 만족하지 않으면 제거
```

`Rows Removed by Join Filter`가 매우 크다면 다음을 검토할 수 있다.

- 더 적합한 조인 조건이 있는가?
- 조인 전에 데이터를 줄일 수 있는가?
- 조건을 더 이른 단계에 적용할 수 있는가?
- 잘못된 조인으로 중간 결과가 폭증하는가?

### Semi Join

Semi Join은 왼쪽 행에 대해 오른쪽에 일치하는 행이 존재하는지만 확인한다. 대표적인 SQL은 `EXISTS`다.

```sql
SELECT *
FROM employees e
WHERE EXISTS (
    SELECT 1
    FROM employee_training t
    WHERE t.employee_id = e.employee_id
);
```

실행계획에는 Hash Semi Join, Nested Loop Semi Join, Merge Semi Join으로 나타난다. 오른쪽의 모든 일치 행을 반환할 필요가 없다.

```text
첫 번째 일치 확인
→ 왼쪽 행 반환
→ 추가 오른쪽 행 탐색 불필요
```

### Anti Join

Anti Join은 왼쪽 행에 대해 오른쪽에 일치하는 행이 없는 경우만 반환한다. 대표적인 SQL은 `NOT EXISTS`다.

```sql
SELECT *
FROM employees e
WHERE NOT EXISTS (
    SELECT 1
    FROM employee_training t
    WHERE t.employee_id = e.employee_id
      AND t.completion_status = 'COMPLETED'
);
```

실행계획에는 Hash Anti Join, Nested Loop Anti Join, Merge Anti Join으로 나타난다. 다음 SQL도 Anti Join으로 최적화될 수 있다.

```sql
SELECT e.*
FROM employees e
LEFT JOIN employee_training t
    ON t.employee_id = e.employee_id
   AND t.completion_status = 'COMPLETED'
WHERE t.employee_id IS NULL;
```

안티 조인을 표현하려는 경우 `NOT IN`보다 `NOT EXISTS`가 의미적으로 더 안전하고 명확하다. `NOT IN`은 서브쿼리 결과에 NULL이 있으면 한 행도 반환하지 않기 때문이다. 자세한 이유는 [SQL 실전 코드](/posts/sql-practice/)의 "NOT IN과 NULL 주의점"에 있다.

## 정리

노드마다 먼저 볼 값과 그 값이 클 때 검토할 것이 다르다.

| 노드 | 먼저 볼 값 | 값이 클 때 검토할 것 |
| --- | --- | --- |
| Seq Scan | `Rows Removed by Filter` | 남은 행의 비율이 작으면 인덱스 |
| Index Scan | `Filter`로 제거한 행 | 복합 인덱스나 부분 인덱스 |
| Index Only Scan | `Heap Fetches` | VACUUM |
| Bitmap Heap Scan | `lossy` 페이지 수 | `work_mem`과 후보 행 수 |
| Nested Loop | 내부 노드의 `loops` | 외부 행 수의 예상, 내부 인덱스 |
| Hash Join | `Batches` | Hash Table을 만드는 입력의 크기 |
| Merge Join | 자식 Sort의 행 수 | 정렬된 순서로 읽을 인덱스 |

다음 글 [실행계획의 정렬, 집계, 서브쿼리 노드](/posts/query-plan-sort-aggregate/)에서는 읽고 연결한 행을 정렬하고 묶는 노드를 다룬다.
