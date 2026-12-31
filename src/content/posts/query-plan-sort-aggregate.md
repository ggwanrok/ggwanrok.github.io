---
title: "실행계획의 정렬, 집계, 서브쿼리 노드"
date: 2026-07-31T00:18:46.491+09:00
series: database
description: "Sort와 work_mem, Aggregate, WindowAgg, Append, SubPlan, CTE가 PostgreSQL 실행계획에 나타나는 방식과 디스크 사용, 반복 실행을 확인하는 방법."
---

행을 읽고 연결하는 데는 문제가 없는데 `ORDER BY`나 `GROUP BY`를 붙이면 느려지는 쿼리가 있다. 행을 모아서 처리하는 노드는 메모리를 사용하고, 메모리가 부족하면 임시 디스크를 사용하기 때문이다. 서브쿼리도 한 번만 실행될 때와 행마다 반복될 때의 비용이 크게 다르다.

[실행계획의 스캔과 조인 노드](/posts/query-plan-scan-join/)에 이어, 이 글에서는 읽어 온 행을 정렬하고 집계하고 합치는 노드를 다루고, 서브쿼리와 CTE가 실행계획에 나타나는 방식을 다룬다. cost, rows, loops를 읽는 방법은 [EXPLAIN 읽는 법](/posts/postgresql-query-plan/)에 있다.

## 행을 정렬하는 Sort

정렬이 필요하면 `Sort` 노드가 나타난다.

```text
Sort
  Sort Key: salary DESC
  → Seq Scan on employees
```

다음 항목을 확인한다.

- Sort Key
- Sort Method
- Memory
- Disk
- 실제 행 수

### 메모리에서 끝나는 Quicksort

메모리 안에서 전체를 정렬하면 `Sort Method`에 quicksort가 나온다.

```text
Sort Method: quicksort  Memory: 2048kB
```

### 디스크를 사용하는 External Merge

메모리가 부족하면 external merge와 디스크 사용량이 나온다.

```text
Sort Method: external merge  Disk: 204800kB
```

정렬 데이터가 허용된 메모리를 초과해 임시 디스크 파일을 사용한 것이다. 성능 저하의 중요한 단서다. 다음 항목을 검토한다.

- 정렬 대상 행을 먼저 줄일 수 있는가?
- 불필요한 컬럼을 제거할 수 있는가?
- ORDER BY를 지원하는 인덱스가 있는가?
- `work_mem`이 지나치게 작은가?
- 행 수 추정이 잘못되었는가?

### 일부만 정렬하는 Top-N Heapsort

`Sort Method: top-N heapsort`는 다음과 같이 정렬 후 일부 행만 필요한 경우 사용할 수 있다.

```sql
SELECT *
FROM employees
ORDER BY salary DESC
LIMIT 10;
```

전체 결과를 완전히 정렬하지 않고 상위 N개를 유지한다.

### 정렬된 부분을 이용하는 Incremental Sort

입력 데이터가 정렬 키의 앞부분에 대해서 이미 정렬되어 있다면 Incremental Sort를 사용할 수 있다.

```text
Incremental Sort
  Sort Key: department_id, salary
  Presorted Key: department_id
```

입력은 `department_id` 순서로 정렬되어 있으므로 각 부서 그룹 안에서 `salary`만 추가로 정렬한다. 전체 데이터를 처음부터 정렬하는 것보다 메모리와 연산량을 줄일 수 있다.

### 필요한 만큼만 읽는 Limit

`LIMIT`이 있는 쿼리는 인덱스를 이용해 정렬 노드 없이 처리할 수도 있다.

```sql
SELECT *
FROM orders
ORDER BY created_at DESC
LIMIT 10;
```

`ORDER BY`를 지원하는 인덱스가 있으면 실행계획은 다음과 같을 수 있다.

```text
Limit
  → Index Scan Backward using idx_orders_created_at
```

`Limit`의 자식 노드는 전체 데이터를 모두 반환하지 않고 필요한 행이 충족되면 조기에 멈출 수 있다. `LIMIT` 쿼리에서 [Startup Cost](/posts/postgresql-query-plan/)가 중요한 이유다.

### work_mem 설정

`work_mem`은 Sort, Hash, Materialize 등의 연산이 사용할 수 있는 메모리 크기에 영향을 준다. Hash 연산은 `work_mem`에 `hash_mem_multiplier`(기본값 2.0)를 곱한 만큼 사용할 수 있다. 쿼리 하나당 `work_mem`을 한 번 사용한다고 이해하면 안 된다.

하나의 쿼리에 여러 Sort와 Hash 노드가 있으면 각 노드가 별도로 메모리를 사용할 수 있다. 병렬 Worker도 각자 메모리를 사용할 수 있다. Sort 3개, Hash 2개, Worker 4개인 경우 전체 메모리 사용량이 크게 증가할 수 있다. 따라서 디스크 Spill이 보인다는 이유만으로 전역 `work_mem`을 과도하게 높이면 동시 요청이 많은 환경에서 메모리 부족이 발생할 수 있다. 동시 쿼리와 병렬 Worker 수를 고려해 조정해야 한다.

## 행을 묶는 Aggregate

집계는 데이터 형태와 그룹 수에 따라 여러 방식으로 실행된다.

### Plain Aggregate

그룹이 없는 전체 집계에 사용될 수 있다. 하나의 최종 집계 결과를 만든다.

```sql
SELECT COUNT(*)
FROM employees;
```

```text
Aggregate
  → Seq Scan on employees
```

### HashAggregate

그룹 키를 Hash Table에 저장하여 집계한다. 입력을 정렬하지 않아도 되는 것이 장점이다.

```text
HashAggregate
  Group Key: department_id
  → Seq Scan on employees
```

동작 순서는 다음과 같다.

```text
department_id를 Hash Key로 사용
→ 그룹별 집계 상태 저장
→ 입력 행을 해당 그룹에 누적
```

그룹 수가 많거나 행이 크거나 메모리가 부족하면 여러 Batch와 임시 디스크 사용이 발생할 수 있다.

```text
Batches: 8  Memory Usage: ...  Disk Usage: ...
```

### GroupAggregate

입력이 그룹 키 순서로 정렬되어 있을 때 연속된 행을 집계한다.

```text
GroupAggregate
  Group Key: department_id
  → Sort
       Sort Key: department_id
       → Seq Scan on employees
```

입력이 이미 인덱스나 Merge Append를 통해 정렬되어 있다면 별도 Sort가 필요하지 않을 수 있다.

### Partial Aggregate와 Finalize Aggregate

병렬 집계에서는 각 Worker가 일부 집계를 수행하고 Leader가 최종 결과를 결합할 수 있다.

```text
Finalize Aggregate
  → Gather
       → Partial Aggregate
            → Parallel Seq Scan
```

노드마다 하는 일은 다음과 같다.

```text
각 Worker
→ 자신의 데이터 범위에서 부분 집계

Gather
→ 부분 결과 수집

Finalize Aggregate
→ 최종 합계 계산
```

### 중복을 제거하는 Unique

중복 제거가 필요한 경우 `Unique` 노드가 나타날 수 있다.

```sql
SELECT DISTINCT department_id
FROM employees;
```

```text
Unique
  → Sort
       Sort Key: department_id
       → Seq Scan on employees
```

또는 HashAggregate를 이용해 중복을 제거할 수도 있다.

```text
HashAggregate
  Group Key: department_id
```

불필요한 `DISTINCT`는 정렬이나 Hash 비용을 발생시킬 수 있으므로 조인에서 중복이 발생한 원인을 먼저 확인해야 한다.

## 행을 유지하는 WindowAgg

윈도우 함수를 사용하면 `WindowAgg` 노드가 나타날 수 있다. 윈도우 함수는 `GROUP BY`와 달리 행을 그룹당 한 행으로 줄이지 않고 원래 행에 계산 결과를 추가한다. 자세한 차이는 [SQL 실전 코드](/posts/sql-practice/)의 윈도우 함수 절에 있다.

```sql
SELECT
    employee_id,
    department_id,
    salary,
    RANK() OVER (
        PARTITION BY department_id
        ORDER BY salary DESC
    )
FROM employees;
```

```text
WindowAgg
  → Sort
       Sort Key: department_id, salary DESC
       → Seq Scan on employees
```

정렬이 필요한 Window 정의가 여러 개라면 여러 Sort가 발생할 수 있다.

## 여러 입력을 합치는 Append

### Append와 Merge Append

파티션 테이블이나 `UNION ALL`에서 여러 하위 계획의 결과를 합칠 때 `Append`가 나타날 수 있다.

```text
Append
  → Seq Scan on orders_2025
  → Seq Scan on orders_2026
```

각 입력이 정렬되어 있고 정렬 순서를 유지하며 합쳐야 한다면 `Merge Append`가 사용될 수 있다.

```text
Merge Append
  Sort Key: created_at
  → Index Scan on orders_2025
  → Index Scan on orders_2026
```

### Partition Pruning

파티션 키 조건으로 불필요한 파티션을 제외할 수 있다.

```sql
SELECT *
FROM orders
WHERE ordered_at >= DATE '2026-07-01'
  AND ordered_at < DATE '2026-08-01';
```

위 쿼리처럼 날짜를 상수로 적으면 보통 계획을 세울 때 불필요한 파티션이 빠져서 필요한 파티션만 실행계획에 나타난다. 준비된 문장이 파라미터 값을 모른 채 세운 일반 계획(generic plan)을 쓴다면 실행을 시작할 때 파티션을 제외하고, 제외한 개수를 `Subplans Removed: N`으로 표시한다. 다음 내용을 확인한다.

- 필요한 파티션만 읽는가?
- 파티션 키 조건이 적절한가?
- 실행 시점 파티션 프루닝이 적용되는가?
- 모든 파티션을 반복해서 읽고 있지 않은가?

## 서브쿼리를 실행하는 InitPlan과 SubPlan

서브쿼리가 항상 독립적인 SubPlan으로 실행되는 것은 아니다. 옵티마이저는 일반 Join, Semi Join, Anti Join, InitPlan, SubPlan 가운데 하나로 변환할 수 있다.

### InitPlan

외부 행에 의존하지 않는 서브쿼리를 한 번 실행해 결과를 준비할 수 있다.

```sql
SELECT *
FROM employees
WHERE salary > (
    SELECT AVG(salary)
    FROM employees
);
```

실행 순서는 다음과 같다.

```text
InitPlan
→ AVG(salary) 한 번 계산
→ 결과를 파라미터로 저장
→ 외부 Scan에서 사용
```

서브쿼리가 외부 행과 무관하므로 매 행마다 다시 실행할 필요가 없다.

### SubPlan

서브쿼리가 외부 행을 참조하고 일반 조인으로 변환되지 않으면 SubPlan으로 남을 수 있다.

```sql
SELECT e.*
FROM employees e
WHERE e.salary > (
    SELECT AVG(e2.salary)
    FROM employees e2
    WHERE e2.department_id = e.department_id
);
```

```text
Seq Scan on employees e
  Filter: (salary > (SubPlan 1))
  SubPlan 1
    → Aggregate
         → Seq Scan on employees e2
              Filter:
              (department_id = e.department_id)
```

외부 행마다 SubPlan이 반복되면 `loops`가 크게 증가할 수 있다.

```text
SubPlan
  loops=100000
```

이 쿼리를 사전 집계 후 조인하는 방식으로 고치는 과정은 [느린 쿼리 진단](/posts/query-plan-slow-query/)에서 다룬다.

### Hashed SubPlan

상관되지 않은 `IN`, `NOT IN` 서브쿼리가 조인으로 변환되지 않으면 결과를 Hash 구조로 저장해 반복 비교할 수 있다. 실행계획의 `Filter`에는 `hashed SubPlan 1`로 표시된다. 서브쿼리 결과를 한 번 만들어 Hash로 조회하므로 매 외부 행마다 서브쿼리를 다시 실행하는 것보다 효율적일 수 있다.

## CTE가 나타나는 방식

CTE는 SQL의 가독성과 재귀 처리에 유용하다.

```sql
WITH high_salary AS (
    SELECT *
    FROM employees
    WHERE salary >= 5000
)
SELECT *
FROM high_salary;
```

PostgreSQL 12부터는 재귀가 아니고 부작용이 없는 CTE를 한 번만 참조하면 외부 쿼리와 통합해 최적화한다. 실행계획에는 다음 중 하나로 나타난다.

- 외부 쿼리에 Inline되어 CTE 노드가 보이지 않음
- 결과를 따로 계산해 저장하고(Materialize) `CTE Scan`으로 읽음

명시적으로 제어할 수도 있다.

```sql
WITH high_salary AS MATERIALIZED (
    ...
)
```

```sql
WITH high_salary AS NOT MATERIALIZED (
    ...
)
```

CTE로 바꾸면 무조건 빨라지거나 느려진다고 단정할 수 없다. 중간 결과 재사용, 필터 Pushdown, Materialize 비용, CTE 실행 횟수를 실행계획으로 확인해야 한다.

## 정리

- 정렬이나 집계가 느리면 `Disk`나 여러 개의 `Batches`가 보이는지 먼저 확인한다. 보인다면 들어오는 행과 컬럼을 줄이는 일이 먼저고, `work_mem`은 그다음이다.
- `LIMIT`이 있는데도 Sort가 남아 있다면 정렬 순서와 맞는 인덱스를 만들 수 있는지 본다.
- 서브쿼리는 InitPlan인지 SubPlan인지 구분한다. SubPlan의 `loops`가 외부 행 수만큼 크다면 조인으로 바꿀 수 있는지 검토한다.
- 파티션 테이블은 조건과 관계없는 파티션이 Append 아래에 남아 있는지 확인한다.

다음 글 [느린 쿼리 진단](/posts/query-plan-slow-query/)에서는 지금까지 본 노드와 값을 이용해 느린 쿼리의 원인을 찾고 고친다.
