---
title: "느린 쿼리 진단"
date: 2026-07-31T00:18:46.491+09:00
series: database
description: "실행계획의 경고 신호와 문제 사례에서 느린 쿼리의 원인을 찾고, 통계정보와 비용 설정, SQL과 인덱스를 고치는 순서."
---

쿼리가 느리다고 인덱스부터 추가하면 문제가 그대로 남을 수 있다. 행 수를 잘못 예상한 쿼리, 서브쿼리가 행마다 반복되는 쿼리, 정렬이 디스크를 쓰는 쿼리는 똑같이 느리게 보여도 고치는 방법이 서로 다르다. 원인을 먼저 찾아야 무엇을 고칠지 정할 수 있다.

이 글에서는 실행계획에서 경고 신호를 찾고, 세 가지 사례로 원인과 개선 방법을 연결한 뒤, 통계정보와 비용 설정, 전체 개선 순서로 이어 간다. cost, rows, loops, Buffers를 읽는 방법은 [EXPLAIN 읽는 법](/posts/postgresql-query-plan/)에, 노드별 동작은 [실행계획의 스캔과 조인 노드](/posts/query-plan-scan-join/)와 [실행계획의 정렬, 집계, 서브쿼리 노드](/posts/query-plan-sort-aggregate/)에 있다.

## 실행계획의 경고 신호

실행계획에서는 먼저 다음 세 가지를 본다.

```text
행 수
→ 각 단계에서 얼마나 많은 데이터가 이동하는가?

반복 횟수
→ 같은 작업이 몇 번 수행되는가?

페이지 접근
→ 실제로 얼마나 많은 데이터를 읽고 쓰는가?
```

가장 느린 노드를 찾기보다, 데이터가 처음 예상보다 커지기 시작한 지점과 그 데이터가 반복 처리되는 구조를 찾는다. 다음 항목이 나타나면 상세히 확인해야 한다.

- 예상 rows와 actual rows가 크게 다름
- Nested Loop 내부 노드의 loops가 지나치게 큼
- Rows Removed by Filter가 매우 많음
- Rows Removed by Join Filter가 매우 많음
- Sort Method가 external merge임
- Hash의 Batches가 여러 개임
- HashAggregate에서 Disk Usage가 발생함
- Index Only Scan인데 Heap Fetches가 많음
- Bitmap Heap Scan에서 Lossy Block이 많음
- 상관 SubPlan이 외부 행마다 반복됨
- 불필요한 파티션을 모두 읽음
- 같은 대형 테이블을 여러 번 반복 스캔함
- 중간 결과의 rows와 width가 지나치게 큼
- Workers Planned보다 Workers Launched가 적음

하지만 하나의 신호나 노드 이름만 보고 결론을 내리면 안 된다. 작은 테이블의 Sequential Scan은 가장 효율적인 계획일 수 있고, 반대로 Index Scan이 100만 번 반복된다면 큰 병목이 될 수 있다. 행 수, 반복 횟수, 버퍼 접근량, 필터 제거량, 정렬과 Hash의 메모리 사용, 디스크 Spill, 전체 실행시간, 통계 추정 정확도를 함께 본다.

## 사례로 보는 원인과 개선

### 행 수 추정이 틀린 Nested Loop

예를 들어 조건에 맞는 `orders`를 `order_items`와 조인하는 실행계획이 다음과 같다고 하자.

```text
Nested Loop
  → Seq Scan on orders
       (cost=0.00..18500.00 rows=10)
       (actual rows=100000 loops=1)
       Filter: (status = 'PENDING')

  → Index Scan on order_items
       (cost=0.30..5.00 rows=2)
       (actual rows=3 loops=100000)
```

옵티마이저는 다음과 같이 예상했다.

```text
orders 10행
→ order_items 인덱스 탐색 10회
```

실제로는 다음과 같이 실행되었다.

```text
orders 100,000행
→ order_items 인덱스 탐색 100,000회
```

병목의 원인은 Index Scan 자체가 아니라 외부 행 수 추정 오류다. 외부 결과를 적은 행으로 예상하면 Hash Join이 더 적합한 상황에서도 Nested Loop가 선택될 수 있다. 다음 내용을 검토한다.

- orders 조건의 통계정보
- 조건식이 인덱스와 통계에 적합한가?
- 데이터가 특정 값에 치우쳤는가?
- 다중 컬럼 통계가 필요한가?
- Hash Join이 더 적합한가?
- 조인 전에 orders를 줄일 수 있는가?

단순히 Nested Loop를 비활성화하는 것보다 추정 오류의 원인을 해결하는 것이 우선이다. 추정 오류의 원인과 통계정보는 뒤에서 다룬다.

### 반복 실행되는 상관 서브쿼리

다음 쿼리는 자신이 속한 부서의 평균보다 급여가 높은 직원을 찾는다.

```sql
SELECT e.*
FROM employees e
WHERE e.salary > (
    SELECT AVG(e2.salary)
    FROM employees e2
    WHERE e2.department_id = e.department_id
);
```

실행계획은 다음과 같다.

```text
Seq Scan on employees e
  Filter: (salary > (SubPlan 1))
  SubPlan 1
    → Aggregate
         → Seq Scan on employees e2
              Filter:
              (department_id = e.department_id)
```

외부 employees가 10만 행이라면 SubPlan도 최대 10만 번 실행될 수 있다. employees 전체 스캔이 외부 행 수만큼 반복되어 작업량이 폭증한다. 부서별 평균을 한 번만 계산한 뒤 employees와 조인하면 반복을 없앨 수 있다.

```sql
WITH department_avg AS (
    SELECT
        department_id,
        AVG(salary) AS avg_salary
    FROM employees
    GROUP BY department_id
)
SELECT e.*
FROM employees e
JOIN department_avg a
    ON a.department_id = e.department_id
WHERE e.salary > a.avg_salary;
```

변경 후에는 반드시 실제 실행계획을 다시 측정해 다음을 확인한다.

- employees 반복 스캔 제거 여부
- 집계 실행 횟수
- Hash Join 또는 Merge Join 사용 여부
- 전체 Buffer 사용량
- Execution Time

### 디스크를 쓰는 정렬

다음 쿼리는 `logs` 전체를 최신순으로 정렬한다.

```sql
SELECT *
FROM logs
ORDER BY created_at DESC;
```

실행계획은 다음과 같다.

```text
Sort
  Sort Key: created_at DESC
  Sort Method: external merge  Disk: 512000kB
  → Seq Scan on logs
       actual rows=10000000
```

1,000만 행을 정렬하면서 `work_mem`을 초과해 512,000kB(500MB)의 임시 디스크를 사용했다. 다음과 같은 개선을 검토할 수 있다.

- 정렬 전에 WHERE 조건으로 행 수 감소
- 필요한 컬럼만 SELECT
- LIMIT과 정렬 인덱스 조합
- 쿼리 단위 `work_mem` 검토
- 파티셔닝 검토

예를 들어 화면에 필요한 것이 한 서비스의 최신 로그 100건이라면 전체를 정렬할 필요가 없다. 다음 쿼리는 위 쿼리와 반환하는 행이 다르므로, 100건만 보여 줘도 되는지 먼저 확인한다.

```sql
SELECT log_id, created_at, message
FROM logs
WHERE service_id = 10
ORDER BY created_at DESC
LIMIT 100;
```

다음 인덱스를 검토할 수 있다.

```sql
CREATE INDEX idx_logs_service_created
ON logs(service_id, created_at DESC);
```

실행계획이 다음처럼 바뀔 수 있다.

```text
Limit
  → Index Scan using idx_logs_service_created
```

전체 1,000만 행을 정렬하지 않고 인덱스에서 앞부분 100건만 읽을 수 있다.

## 행 수 추정과 통계정보

### 추정이 틀리는 원인

첫 번째 사례처럼 예상 행 수(estimated rows)와 실제 행 수(actual rows)가 크게 다르면 잘못된 실행계획 선택으로 이어질 수 있다. 추정이 틀리는 대표적인 원인은 다음과 같다.

- 통계정보가 오래됨
- 데이터가 특정 값에 집중됨
- 컬럼 간 강한 상관관계
- 복잡한 함수 또는 표현식
- 암시적 형변환
- OR 조건
- 복잡한 서브쿼리
- 조인 컬럼의 분포 차이
- 준비된 문장에서 파라미터 값을 모른 채 세운 일반 계획(generic plan)
- 테이블 값이 급격히 변경됨

### 옵티마이저가 사용하는 통계정보

옵티마이저는 테이블 전체 데이터를 매번 직접 확인하지 않는다. 대신 `ANALYZE`가 수집한 통계정보를 사용한다. 전체 행 수 추정과 페이지 수, 그리고 컬럼별 값의 분포가 대표적이다. 컬럼별 통계 일부는 `pg_stats` View에서 확인할 수 있다.

```sql
SELECT *
FROM pg_stats
WHERE tablename = 'employees'
  AND attname = 'department_id';
```

| 컬럼 | 의미 |
| --- | --- |
| `null_frac` | 컬럼 값 중 NULL이 차지하는 비율 |
| `avg_width` | 평균 컬럼 크기 |
| `n_distinct` | 서로 다른 값의 개수. 음수로 표시되면 전체 행 수에 대한 비율 형태의 추정값을 의미할 수 있다 |
| `most_common_vals` | 가장 자주 등장하는 값들의 목록 |
| `most_common_freqs` | `most_common_vals`의 각 값이 등장하는 비율 |
| `histogram_bounds` | 자주 등장하는 값을 제외한 나머지 값의 분포를 여러 구간으로 요약한 히스토그램 |
| `correlation` | 컬럼 값의 정렬 순서와 테이블의 물리적 저장 순서가 얼마나 비슷한지 |

`most_common_freqs`는 데이터가 특정 값에 몰려 있을 때 옵티마이저가 단순한 균등 분포 가정을 하지 않도록 돕는다.

`histogram_bounds`는 다음과 같은 범위 조건의 선택도(조건을 만족하는 행의 비율)를 추정하는 데 사용된다.

```sql
WHERE salary BETWEEN 5000 AND 10000
```

`correlation` 값이 1 또는 -1에 가까우면 인덱스 순서로 접근할 때 관련 Heap 페이지도 비교적 순차적으로 접근할 가능성이 높다. 0에 가까우면 값과 물리적 위치의 상관관계가 낮아 무작위 접근이 많아질 수 있다.

### ANALYZE로 통계 갱신하기

통계정보가 오래되었거나 부정확하다면 `ANALYZE`를 실행할 수 있다.

```sql
ANALYZE employees;
```

특정 컬럼의 통계 수집량을 늘릴 수도 있다.

```sql
ALTER TABLE employees
ALTER COLUMN department_id
SET STATISTICS 1000;

ANALYZE employees;
```

통계 수집량을 늘리면 더 많은 표본과 분포 정보를 저장할 수 있어 선택도 추정이 개선될 수 있다. 하지만 다음 비용도 증가한다.

- ANALYZE 시간 증가
- 통계정보 저장량 증가
- Planning Time 증가 가능

따라서 무조건 최댓값으로 높이는 것이 아니라 추정 오류가 중요한 컬럼에 선택적으로 적용해야 한다.

### 다중 컬럼 통계 만들기

옵티마이저가 각 컬럼을 독립적이라고 가정하면 실제 결과를 크게 잘못 추정할 수 있다. 예를 들어 다음처럼 강하게 연결된 두 컬럼의 조건을 별도로 계산해 곱하면 실제 분포와 크게 달라질 수 있다.

```sql
WHERE country = 'KR'
  AND city = 'Seoul'
```

PostgreSQL에서는 Extended Statistics를 이용해 여러 컬럼의 관계를 수집할 수 있다.

```sql
CREATE STATISTICS st_customer_location
ON country, city
FROM customers;

ANALYZE customers;
```

수집 가능한 통계의 예는 다음과 같다.

```text
Dependencies
→ 컬럼 사이의 함수적 의존 관계

NDistinct
→ 컬럼 조합의 고유값 개수

MCV
→ 여러 컬럼 조합에서 자주 등장하는 값
```

다중 컬럼 조건의 행 수 추정이 크게 틀릴 때 검토할 수 있다.

## 비용 모델과 Planner 설정

통계정보가 맞는데도 계획이 적절하지 않다면 비용을 계산하는 설정을 살펴본다. PostgreSQL의 비용 계산에는 여러 설정값이 사용된다. 대표적인 항목은 다음과 같다.

- `seq_page_cost`
- `random_page_cost`
- `cpu_tuple_cost`
- `cpu_index_tuple_cost`
- `cpu_operator_cost`
- `effective_cache_size`
- `work_mem`
- `parallel_setup_cost`
- `parallel_tuple_cost`

이 가운데 `work_mem`은 정렬과 Hash 노드를 다룬 앞의 글에서 설명했다.

### seq_page_cost와 random_page_cost

`seq_page_cost`는 순차 페이지 읽기의 기준 비용이다. 다른 비용 설정의 기준점 역할을 한다. `random_page_cost`는 무작위 페이지 읽기의 예상 비용이다. 이 값이 높으면 많은 Heap 페이지를 무작위로 접근하는 Index Scan의 비용이 크게 계산될 수 있다. 스토리지 특성과 캐시 상태를 반영하지 않은 채 임의로 낮추면 옵티마이저가 인덱스를 과도하게 선택할 수 있다.

### effective_cache_size

`effective_cache_size`는 PostgreSQL이 직접 확보하는 메모리 크기가 아니다. 옵티마이저에게 운영체제 캐시와 Shared Buffer를 포함해 얼마나 많은 데이터가 캐시될 것으로 기대하는지를 알려주는 추정값이다.

### 비용 설정을 바꾸기 전에 확인할 것

비용 설정은 인덱스를 강제로 사용하기 위한 도구가 아니다. 먼저 다음을 확인해야 한다.

- SQL 구조
- 통계정보
- 행 수 추정
- 데이터 분포
- 인덱스 설계
- 실제 저장장치 특성

비용 설정은 충분한 측정과 시스템 전반의 검토 후 조정해야 한다.

### 특정 실행 방법을 끄는 설정

PostgreSQL에는 다음과 같은 Planner 설정이 있다.

- `enable_seqscan`
- `enable_indexscan`
- `enable_bitmapscan`
- `enable_hashjoin`
- `enable_mergejoin`
- `enable_nestloop`

예를 들어 다음 설정은 옵티마이저가 특정 실행 방법을 되도록 고르지 않게 해서 다른 계획을 시험하는 데 사용할 수 있다. 다른 방법이 없으면 꺼 두어도 사용되고, PostgreSQL 18부터는 그 노드에 `Disabled: true`가 표시된다.

```sql
SET enable_seqscan = off;
```

하지만 운영 쿼리의 해결책으로 상시 비활성화하는 것은 일반적으로 적절하지 않다. 둘은 다음과 같이 구분해야 한다.

```text
진단 목적
→ 다른 계획의 가능성 비교

운영 해결책
→ SQL, 통계, 인덱스, 데이터 구조 개선
```

### JIT

복잡한 표현식 계산이나 대량 집계에서는 JIT 컴파일이 사용될 수 있다. PostgreSQL 18까지는 `jit` 설정이 기본으로 켜져 있고, 19부터는 꺼져 있다. JIT를 사용하면 실행계획에 다음과 같은 정보가 나타난다.

```text
JIT:
  Functions: ...
  Options: Inlining ..., Optimization ..., Expressions ...
  Timing: Generation ..., Optimization ..., Emission ...
```

JIT는 반복되는 표현식 평가를 기계어로 컴파일해 대량 처리 성능을 높일 수 있다. 하지만 컴파일 자체의 Startup Cost가 발생한다.

```text
짧은 쿼리
→ JIT 준비비용이 더 큼

대량 계산 쿼리
→ JIT 비용을 상쇄하고 이점 발생 가능
```

실행시간이 짧은 쿼리에서 JIT 준비시간이 큰 비율을 차지하는지 확인해야 한다.

## 성능을 개선하는 순서

실행계획 튜닝은 무조건 인덱스를 추가하는 작업이 아니다. 측정할 준비를 하고, 실행계획에서 원인을 찾고, SQL부터 고친 뒤 같은 조건으로 다시 측정한다.

### 측정 준비하기

먼저 SQL이 올바른 결과를 반환하는지 확인한다.

- 잘못된 JOIN 조건
- 중복 행 발생
- NOT IN의 NULL 문제
- LEFT JOIN 조건 위치 오류
- 잘못된 GROUP BY
- 불필요한 DISTINCT

잘못된 결과를 빠르게 반환하는 것은 최적화가 아니다.

측정할 데이터도 운영 환경과 비슷해야 한다. 실제 데이터 양과 분포, 대표적인 파라미터, 동시 요청 특성이 다르면 테스트 실행계획도 운영 환경과 달라질 수 있다.

### 실행계획에서 원인 찾기

다음 옵션으로 실행계획을 수집한다.

```sql
EXPLAIN (
    ANALYZE,
    BUFFERS,
    TIMING OFF,
    SUMMARY
)
SELECT ...;
```

Planning Time, Execution Time, Buffers와 앞의 경고 신호에 나온 값을 함께 기록한다.

가장 안쪽 노드부터 데이터의 흐름을 추적한다.

- 어디서 데이터를 읽는가?
- 각 노드는 몇 행을 생성하는가?
- 어디에서 행 수가 급증하는가?
- 어디에서 대부분의 행을 제거하는가?
- 조인 순서가 적절한가?

estimated rows와 actual rows의 차이가 크다면 먼저 통계와 조건을 확인한다.

- ANALYZE
- 통계 수집량
- Extended Statistics
- 함수와 형변환
- 데이터 편향

그다음 반복 횟수를 확인한다. 특히 Nested Loop와 SubPlan의 내부 노드에서 loops가 수만~수백만인지 본다. 한 번의 실행은 빨라도 반복 횟수가 크면 병목이 된다.

마지막으로 메모리를 넘겨 디스크를 사용했는지 확인한다. 다음 항목이 나타나는지 본다.

- `external merge`
- `temp read/write`
- Hash Batches > 1
- Disk Usage
- Lossy Bitmap

### SQL, 인덱스, 설정 순서로 고치기

원인을 찾으면 SQL 구조부터 고친다.

- 반복 상관 서브쿼리 → 조인 또는 사전 집계
- 필터를 더 이른 단계에 적용
- `SELECT *` 제거
- 불필요한 `DISTINCT` 제거
- `NOT IN` → 의미에 맞는 `NOT EXISTS`
- 불필요한 CTE Materialize 제거
- 중복 조인 제거

SQL을 고친 뒤에는 인덱스와 데이터 구조를 실제 쿼리 패턴을 기준으로 검토한다.

- 단일 인덱스
- 복합 인덱스
- 부분 인덱스
- 표현식 인덱스
- INCLUDE
- 파티셔닝
- 물리적 데이터 배치

SQL, 통계, 인덱스를 먼저 검토한 뒤 다음을 고려한다.

- `work_mem`
- `effective_cache_size`
- `random_page_cost`
- 병렬 처리 설정
- JIT 설정

### 같은 조건으로 다시 측정하기

개선 전후를 동일한 조건으로 비교한다.

- Execution Time
- Buffers
- `actual rows`
- `loops`
- temp I/O
- Heap Fetches

인덱스를 사용하게 되었는지가 아니라 실제 페이지 접근량과 실행시간이 줄었는지를 확인한다.

조회 성능 개선이 다음 문제를 만들 수 있으므로 운영에 미치는 영향도 확인한다.

- INSERT, UPDATE, DELETE 비용 증가
- 인덱스 저장 공간 증가
- VACUUM 부담 증가
- 메모리 사용량 증가
- 다른 쿼리의 계획 변화
- 동시 사용자 환경의 자원 부족

단일 쿼리만 빠르게 만드는 것이 아니라 시스템 전체의 처리량을 함께 봐야 한다.

## 실행계획이 보여주지 못하는 문제

실행계획은 SQL 내부의 데이터 처리 구조를 분석하는 도구라서 모든 성능 문제를 설명하지는 못한다. 다음 문제는 별도로 확인해야 할 수 있다.

- 잠금 대기
- 데드락
- 커넥션 풀 대기
- 네트워크 지연
- 클라이언트의 느린 결과 소비
- 스토리지 장애
- CPU 포화
- 메모리 압박
- 체크포인트 I/O
- 다른 쿼리와의 자원 경쟁

실행계획이 단순한데 실행시간이 길다면 다음도 확인한다.

- 현재 세션의 Wait Event
- Blocking Transaction
- 시스템 CPU와 I/O
- 동시 실행 중인 쿼리
- 커넥션 상태

## 정리

무엇부터 고칠지는 실행계획에서 본 신호에 따라 달라진다.

| 실행계획에서 본 것 | 먼저 할 일 |
| --- | --- |
| 예상 행 수와 실제 행 수의 큰 차이 | `ANALYZE` 실행, 여러 컬럼의 조건이면 다중 컬럼 통계 검토 |
| 안쪽 노드의 큰 `loops` | 외부 행을 줄이거나 반복되는 서브쿼리를 조인으로 변경 |
| 정렬이나 Hash의 디스크 사용 | 처리할 행과 컬럼을 줄이고, 부족하면 인덱스와 `work_mem` 검토 |
| 읽은 뒤 버리는 행이 많음 | 남는 행의 비율을 보고 인덱스 검토 |
| 신호가 없는데 긴 실행시간 | 잠금 대기와 동시에 실행 중인 쿼리 확인 |

실행계획을 다룬 네 편은 여기서 끝난다. 다음 글 [트랜잭션과 직렬 가능성](/posts/transaction-serializability/)에서는 여러 트랜잭션을 함께 실행할 때 무엇이 올바른 결과인지 다룬다.
