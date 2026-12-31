---
title: "EXPLAIN 읽는 법"
date: 2026-07-31T00:18:46.491+09:00
series: database
description: "PostgreSQL에서 실행계획을 출력하고 cost, rows, loops, Buffers를 읽어 어느 노드에서 일이 많았는지 찾는 방법."
---

인덱스를 만들었는데도 쿼리가 느리면 데이터베이스가 그 인덱스를 사용했는지부터 궁금해진다. 쿼리 앞에 `EXPLAIN`을 붙이면 처리 방법이 나오지만, 들여쓰기된 노드와 cost, rows, loops 같은 숫자의 뜻을 모르면 어디에서 오래 걸렸는지 찾기 어렵다.

이 글에서는 실행계획이 만들어지는 과정과 출력하는 방법을 먼저 다루고, 출력에 나오는 cost, rows, loops, Buffers를 차례로 읽은 뒤 계획 하나를 처음부터 끝까지 읽어 본다. [인덱스 몰아보기](/posts/database-index/)에서 다룬 인덱스가 언제 쓰이고 언제 쓰이지 않는지도 이 출력에서 확인할 수 있다.

실행계획은 네 편으로 나누어 다룬다. 이 글에서 읽는 법을 익힌 뒤 [실행계획의 스캔과 조인 노드](/posts/query-plan-scan-join/)와 [실행계획의 정렬, 집계, 서브쿼리 노드](/posts/query-plan-sort-aggregate/)에서 노드별 동작을 보고, [느린 쿼리 진단](/posts/query-plan-slow-query/)에서 문제를 찾아 고치는 순서로 이어진다.

## 실행계획이 만들어지는 과정

### 실행계획이 정하는 것

SQL은 사용자가 원하는 결과를 선언하는 언어다. 다음 SQL은 어떤 데이터를 원하는지, 어떤 테이블을 연결하는지, 어떤 조건을 적용하는지만 표현한다.

```sql
SELECT e.employee_id, e.first_name, d.department_name
FROM employees e
JOIN departments d
    ON d.department_id = e.department_id
WHERE e.salary >= 5000;
```

하지만 다음 내용은 직접 지정하지 않는다.

- 어느 테이블부터 읽을 것인가?
- 전체 테이블을 읽을 것인가?
- 인덱스를 사용할 것인가?
- 어떤 조인 알고리즘을 사용할 것인가?
- 어느 조건을 먼저 적용할 것인가?
- 정렬은 메모리에서 처리할 것인가?
- 병렬 처리를 사용할 것인가?

이러한 실행 방법은 DBMS의 옵티마이저가 결정한다.

```text
SQL
→ 여러 실행 방법 탐색
→ 각 방법의 예상 비용 계산
→ 가장 비용이 낮다고 판단한 계획 선택
→ 실제 실행
```

옵티마이저가 선택한 실행 방법을 **실행계획**(Query Plan 또는 Execution Plan)이라고 한다. 실행계획은 DBMS가 SQL을 처리하기 위해 선택한 물리적 연산들의 트리다. 예를 들어 다음 SQL이 있다고 하자.

```sql
SELECT *
FROM employees
WHERE employee_id = 100;
```

DBMS는 다음과 같은 방법을 고려할 수 있다.

1. employees 테이블 전체를 순차적으로 읽는다.
2. employee_id 인덱스에서 100을 찾고 해당 행이 저장된 위치로 이동한다.
3. 병렬로 테이블을 나누어 읽는다.

필요한 컬럼이 모두 인덱스에 있다면 인덱스에서 값을 얻고 테이블 접근을 생략할 수도 있다. 위 쿼리는 `SELECT *`라서 해당하지 않지만, `employee_id`만 조회한다면 가능하다.

어떤 방법이 항상 정답인 것은 아니다. 테이블 크기, 조건을 만족하는 행 수, 데이터 분포, 인덱스 상태, 메모리 크기, 캐시 상태, 디스크 접근 비용, 병렬 처리 가능 여부에 따라 최적의 실행 방법은 달라진다. 따라서 실행계획을 볼 때는 인덱스를 사용했는지보다 다음 질문이 더 중요하다.

- PostgreSQL이 왜 이 계획을 선택했는가?
- 예상한 데이터 양과 실제 데이터 양이 일치하는가?
- 어느 노드에서 가장 많은 작업이 발생했는가?
- 더 적은 비용으로 같은 결과를 만들 수 있는가?

### 논리적 연산과 물리적 연산

논리적 연산은 SQL이 요구하는 관계형 연산이다. 조건에 맞는 행 선택, 필요한 컬럼 추출, 테이블 결합, 그룹별 집계, 정렬, 중복 제거가 여기에 속한다. 예를 들어 다음 SQL은 `salary >= 5000`인 행을 고르고, `department_id`별로 묶은 뒤, 각 그룹의 행 수를 세는 과정을 요구한다.

```sql
SELECT department_id, COUNT(*)
FROM employees
WHERE salary >= 5000
GROUP BY department_id;
```

같은 논리적 연산도 여러 물리적 방법으로 수행할 수 있다. 옵티마이저는 가능한 물리적 연산의 조합을 평가하고 그중 비용이 가장 낮다고 예상되는 계획을 선택한다.

| 논리적 연산 | 물리적 연산 |
| --- | --- |
| 조건 검색 | Sequential Scan, Index Scan, Index Only Scan, Bitmap Heap Scan, Parallel Sequential Scan |
| 조인 | Nested Loop Join, Hash Join, Merge Join |
| 집계 | HashAggregate, GroupAggregate, Plain Aggregate |
| 정렬 | 메모리 Quicksort, Top-N Heapsort, Incremental Sort, 디스크 External Merge |

### SQL이 실행되는 단계

PostgreSQL에서 SQL은 대략 다음 단계를 거친다.

```text
SQL 입력
  ↓
Parser
  ↓
Analyzer
  ↓
Rewriter
  ↓
Planner / Optimizer
  ↓
Executor
  ↓
결과 반환
```

Parser는 SQL의 문법 구조를 분석한다. SELECT, FROM, WHERE 절과 연산자, 상수, 테이블명, 컬럼명을 구분하고, 문법이 잘못되면 이 단계에서 오류가 발생한다.

Analyzer는 SQL에 등장한 객체와 자료형을 확인한다. `employee_id = 100`을 찾는 앞의 쿼리라면 다음을 확인한다.

- employees 테이블이 실제로 존재하는가?
- `employee_id` 컬럼이 존재하는가?
- 비교되는 값의 자료형이 호환되는가?

문자열로 작성한 테이블명과 컬럼명이 실제 데이터베이스 객체와 연결된다. 테이블 접근 권한은 이 단계가 아니라 실행을 시작할 때 확인한다.

Rewriter는 규칙과 뷰 정의 등을 바탕으로 쿼리를 다시 작성할 수 있다. 예를 들어 View를 조회하면 View 정의가 실제 기반 테이블 쿼리로 확장될 수 있다.

```text
View 조회
→ View 정의 전개
→ 기반 테이블을 대상으로 한 쿼리 생성
```

Planner / Optimizer는 실행계획을 고른다. 고르는 방법은 아래에서 다룬다.

Executor는 선택된 실행계획의 노드를 실제로 수행한다. 테이블 읽기, 인덱스 탐색, 조건 검사, 정렬, Hash Table 생성, 조인, 집계, 결과 반환이 이 단계에서 일어난다.

### 비용 기반 최적화

PostgreSQL에서 Planner와 Optimizer는 따로 실행되는 두 단계가 아니라 같은 단계를 가리킨다. 이 단계에서 스캔 방식, 조인 순서, 조인 알고리즘, 정렬 시점, 병렬 처리 여부를 바꿔 가며 실행 가능한 여러 계획을 탐색한다. 그리고 통계정보와 비용 모델을 이용하여 각 후보 계획의 비용을 계산한다. 계산에는 다음 정보를 활용한다.

- 테이블 행 수와 페이지 수
- 컬럼 값 분포, NULL 비율, 고유값 개수, 자주 등장하는 값
- 인덱스 정보와 정렬 여부
- 메모리 설정
- CPU 연산 비용과 디스크 페이지 접근 비용

후보 계획의 예상 비용이 다음과 같다면 일반적으로 계획 C가 선택된다.

- 후보 계획 A: 예상 비용 100
- 후보 계획 B: 예상 비용 350
- 후보 계획 C: 예상 비용 80

이 방식을 비용 기반 최적화라고 한다. 규칙 기반 최적화는 인덱스가 있으면 사용하고, 작은 테이블을 먼저 읽고, 특정 조인 방식을 우선하는 것처럼 미리 정한 규칙을 따른다. 구조는 단순하지만 데이터 분포와 실제 비용을 충분히 반영하기 어렵다. PostgreSQL은 비용 기반이므로, 인덱스가 존재하더라도 Sequential Scan의 비용이 더 낮다고 판단하면 인덱스를 사용하지 않는다.

다만 비용은 실제 실행시간이 아니라 **예측값**이다. 통계정보가 부정확하면 가장 낮은 비용으로 선택한 계획이 실제로는 느릴 수 있다.

## 실행계획 출력하기

### EXPLAIN

`EXPLAIN`은 SQL을 실행하지 않고 옵티마이저가 선택한 예상 계획을 보여준다.

```sql
EXPLAIN
SELECT *
FROM employees
WHERE employee_id = 100;
```

출력은 다음과 같은 모양이다.

```text
Index Scan using employees_pkey on employees
  (cost=0.29..8.31 rows=1 width=50)
  Index Cond: (employee_id = 100)
```

확인할 수 있는 내용은 다음과 같다.

- 선택된 실행 노드
- 예상 비용
- 예상 행 수
- 예상 행 크기
- 인덱스 조건
- 필터 조건
- 조인 방식

그러나 실제 반환 행 수, 실행시간, 반복 횟수, 버퍼 사용량은 나오지 않는다.

### EXPLAIN ANALYZE

`EXPLAIN ANALYZE`는 SQL을 실제로 실행하고 측정값을 추가한다.

```sql
EXPLAIN ANALYZE
SELECT *
FROM employees
WHERE employee_id = 100;
```

출력에는 `actual`로 시작하는 측정값과 전체 시간이 더해진다.

```text
Index Scan using employees_pkey on employees
  (cost=0.29..8.31 rows=1 width=50)
  (actual time=0.021..0.024 rows=1 loops=1)
  Index Cond: (employee_id = 100)
Planning Time: 0.120 ms
Execution Time: 0.041 ms
```

이를 통해 다음을 확인할 수 있다.

- 예상 행 수와 실제 행 수의 차이
- 노드별 실제 소요시간
- 노드별 실제 반복 횟수

예상 비용은 시간 단위가 아니므로 실제 소요시간과 직접 비교할 수 없다.

위 출력은 PostgreSQL 17까지의 모양이다. 18부터는 `Buffers` 줄이 기본으로 함께 나오고, 실제 행 수가 `rows=1.00`처럼 소수로 표시되며, Index Scan에는 인덱스를 탐색한 횟수인 `Index Searches` 줄이 붙는다.

### 데이터를 변경하는 SQL에 사용할 때

`EXPLAIN ANALYZE`는 실제로 SQL을 실행한다. 따라서 `INSERT`, `UPDATE`, `DELETE`, `MERGE`에 사용하면 실제 데이터가 변경된다. 테스트 목적으로 실행할 때는 트랜잭션에서 수행한 뒤 롤백할 수 있다.

```sql
BEGIN;

EXPLAIN ANALYZE
UPDATE employees
SET salary = salary + 100
WHERE department_id = 10;

ROLLBACK;
```

단, Sequence 증가나 외부 함수 호출처럼 트랜잭션 롤백으로 완전히 복원되지 않는 부작용이 있을 수 있으므로 운영 환경에서는 주의해야 한다.

### 함께 쓰는 옵션

실행계획을 분석할 때 다음 형태가 유용하다.

```sql
EXPLAIN (
    ANALYZE,
    BUFFERS,
    TIMING OFF,
    SUMMARY
)
SELECT ...;
```

| 옵션 | 하는 일 | 쓰는 때 |
| --- | --- | --- |
| `ANALYZE` | 쿼리를 실제로 실행하여 실제 행 수와 반복 횟수를 측정한다 | 예상과 실제를 비교할 때 |
| `BUFFERS` | 각 실행 노드가 사용한 데이터 페이지 정보를 보여준다 | 실행시간뿐 아니라 얼마나 많은 페이지를 읽었는지 분석할 때 |
| `TIMING OFF` | 각 노드의 세밀한 시간 측정을 끈다. 실제 행 수와 반복 횟수, 전체 실행시간은 계속 측정한다 | 대량 데이터를 처리하는 실행계획을 비교하면서 각 행의 시간 측정 오버헤드를 줄일 때 |
| `SUMMARY` | Planning Time과 Execution Time 등의 요약 정보를 출력한다 | `ANALYZE`를 사용하면 일반적으로 함께 표시된다 |
| `VERBOSE` | 출력 컬럼, 스키마 이름, 내부 별칭, 표현식의 상세 구조를 표시한다 | 복잡한 View, 서브쿼리, 조인 결과의 실제 출력 구조를 확인할 때 |
| `WAL` | WAL Record 수, Full Page Image 수, 생성된 WAL 바이트를 보여준다 | 데이터 변경 쿼리를 분석할 때 |
| `SETTINGS` | 현재 계획에 영향을 미친 설정값을 표시한다 | 비기본값으로 변경된 Planner 설정을 확인할 때 |
| `FORMAT` | 출력 형식을 `TEXT`, `JSON`, `XML`, `YAML` 중에서 지정한다 | 자동화 도구나 시각화 도구에서 처리할 때(`JSON`) |

세부 노드 시간이 필요하다면 `TIMING OFF` 대신 `TIMING ON`을 사용한다. 나머지 옵션은 다음처럼 함께 쓴다.

```sql
EXPLAIN (ANALYZE, BUFFERS, VERBOSE) SELECT ...;

EXPLAIN (ANALYZE, BUFFERS, WAL) UPDATE ...;

EXPLAIN (ANALYZE, SETTINGS) SELECT ...;

EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) SELECT ...;
```

`WAL` 옵션에 나오는 기록과 Full Page Image가 무엇인지는 [WAL과 장애 복구](/posts/wal-recovery/)에서 다룬다.

## 실행계획의 트리 구조

실행계획은 위에서 아래로 실행되는 명령 목록이 아니다. 하위 노드가 데이터를 생성하고 상위 노드가 그 결과를 받는 트리다.

```text
Hash Join
  Hash Cond: (e.department_id = d.department_id)
  → Seq Scan on employees e
  → Hash
       → Seq Scan on departments d
```

실제 데이터 흐름은 다음과 같다.

```text
departments Seq Scan
→ departments 데이터로 Hash Table 생성

employees Seq Scan
→ employees 행을 하나씩 읽음

각 employees 행의 department_id로 Hash Table 탐색
→ 일치하는 departments 행과 결합
```

따라서 실행계획은 일반적으로 **가장 안쪽에 들여쓰기된 자식 노드부터 읽는다.**

```text
자식 노드
→ 부모 노드
→ 최상위 노드
→ 사용자에게 결과 반환
```

## 예상값 읽기

괄호 안의 숫자는 예상값과 실측값으로 나뉜다. 먼저 `EXPLAIN`만으로도 나오는 예상값을 읽는다.

```text
Index Scan using employees_pkey on employees
  (cost=0.29..8.31 rows=1 width=50)
```

### Startup Cost와 Total Cost

cost의 앞쪽 값 `0.29`는 첫 번째 결과 행을 반환하기 전까지 필요한 예상 비용이다. 다음 작업은 Startup Cost가 클 수 있다.

- 전체 정렬
- Hash Table 생성
- 집계 준비
- Materialize

반면 인덱스에서 첫 행을 빠르게 찾을 수 있다면 Startup Cost가 낮을 수 있다. `LIMIT` 쿼리에서는 Startup Cost가 특히 중요하다.

```sql
SELECT *
FROM orders
ORDER BY created_at DESC
LIMIT 10;
```

모든 행을 처리하는 총비용보다 처음 10건을 얼마나 빨리 반환할 수 있는지가 중요하기 때문이다.

cost의 뒤쪽 값 `8.31`은 해당 노드가 예상되는 모든 결과를 반환할 때까지의 총비용이다. Total Cost에는 Startup Cost가 포함되므로 두 값을 더하지 않는다. 위 노드의 전체 예상 비용은 `0.29 + 8.31`이 아니라 `8.31`이다.

### cost의 단위

Cost는 밀리초가 아니다. PostgreSQL 내부의 상대적인 비용 단위다. 다음 요소를 조합하여 계산한다.

- 순차 페이지 읽기
- 무작위 페이지 읽기
- 행 처리 CPU 비용
- 인덱스 엔트리 처리 비용
- 조건식 계산 비용
- 함수 실행 비용
- 정렬 비용
- Hash 생성 비용

따라서 `cost=100`을 실행시간 100ms로 읽을 수 없다. Cost는 후보 계획끼리 비교하기 위한 값이다.

### rows

`rows=1`은 해당 노드가 반환할 것으로 옵티마이저가 예상한 행 수다. 이는 스캔한 행 수가 아니라 부모 노드로 전달할 것으로 예상한 행 수다. 예를 들어 테이블에서 100만 행을 읽고 Filter로 999,999행을 제거할 것으로 예상하면 `rows=1`이다.

### width

`width=50`은 한 행의 예상 평균 크기를 바이트 단위로 나타낸다. Width가 크면 다음 값도 커진다.

- 정렬 메모리
- Hash Table 크기
- Materialize 크기
- 네트워크 전송량
- 중간 결과 크기

이 가운데 네트워크 전송량은 cost에 반영되지 않는다. 불필요한 컬럼을 많이 조회하면 중간 행의 Width가 커질 수 있다. `SELECT *` 대신 필요한 컬럼만 조회하는 것이 실행 중 메모리와 데이터 이동 비용을 줄일 수 있다.

## 실측값 읽기

`EXPLAIN ANALYZE`에서는 다음 정보가 추가된다.

```text
(actual time=0.021..0.024 rows=1 loops=1)
```

### actual time

첫 번째 값 `0.021`은 해당 노드가 첫 번째 행을 반환하기까지 걸린 평균 시간이고, 두 번째 값 `0.024`는 모든 행을 반환하기까지 걸린 평균 시간이다. 단위는 밀리초이고, 한 번 실행할 때의 평균이므로 `loops`가 여러 번이면 곱해서 본다. 이 시간에는 일반적으로 자식 노드 수행시간도 포함된다. 따라서 부모 노드와 자식 노드의 시간을 단순히 전부 더하면 전체 실행시간보다 커질 수 있다.

### actual rows

`rows=1`은 한 번의 반복에서 해당 노드가 실제로 반환한 평균 행 수다. `loops`가 여러 번이면 전체 반환 행 수를 대략 다음처럼 판단할 수 있다.

> actual rows × loops

예를 들어 `rows=3 loops=100`이면 대략 300개의 행이 여러 반복에 걸쳐 반환된 것이다.

### loops

`loops=1`은 해당 노드가 실행된 횟수다. Nested Loop의 내부 노드는 외부 노드가 반환한 행 수만큼 반복될 수 있다.

```text
Nested Loop
  → Seq Scan on departments
       rows=100 loops=1

  → Index Scan on employees
       rows=20 loops=100
```

내부 Index Scan은 한 번에 평균 20행을 반환하고 총 100번 실행되었다. 대략적인 총 반환 행 수는 다음과 같다.

```text
20 × 100 = 2,000
```

한 번의 Index Scan이 빠르더라도 반복 횟수가 매우 크면 전체 비용이 커질 수 있다.

### Planning Time과 Execution Time

실행계획의 마지막에는 다음 정보가 표시될 수 있다.

```text
Planning Time: 1.200 ms
Execution Time: 35.500 ms
```

Planning Time은 분석이 끝난 쿼리로 실행계획을 만들고 선택하는 데 걸린 시간이다. 후보 계획 탐색, 조인 순서 탐색, 비용 계산, 최종 계획 생성이 포함되고, 파싱과 재작성에 걸린 시간은 들어가지 않는다. 테이블과 조인이 많고 후보 계획이 복잡하면 Planning Time이 증가할 수 있다.

Execution Time은 선택된 실행계획을 수행하는 데 걸린 전체 시간이다. 스캔, 필터, 조인, 정렬, 집계, 결과 생성 시간이 포함된다. 다만 클라이언트가 전체 결과를 네트워크로 전달받고 화면에 표시하는 시간과 완전히 같지는 않다.

## Buffers 읽기

시간은 실행할 때마다 달라지지만, 어떤 페이지를 얼마나 읽었는지는 `BUFFERS` 옵션으로 확인할 수 있다. 옵션을 켜면 노드마다 다음과 같은 줄이 붙는다.

```text
Buffers: shared hit=100 read=20
```

상위 노드의 값에는 자식 노드가 사용한 페이지도 포함된다. 따라서 노드별 값을 더하지 않는다.

### shared

`shared hit`은 필요한 페이지가 PostgreSQL Shared Buffer에 이미 존재해 메모리에서 찾은 횟수다. 같은 페이지를 여러 번 찾으면 그만큼 세므로, `shared hit=100`이 서로 다른 페이지 100개를 뜻하지는 않는다.

`shared read`는 필요한 페이지가 Shared Buffer에 없어 읽어 온 수다. 위 출력에서는 `read=20`이다. 주의할 점은 `shared read`가 반드시 물리 디스크에서 직접 읽었다는 뜻은 아니라는 것이다. 운영체제 파일 캐시에 존재했을 수도 있다.

`shared dirtied=10`은 실행 중 페이지가 수정되어 Dirty 상태가 된 수이고, `shared written=5`는 Dirty 페이지가 실행 과정에서 기록된 수다.

### local과 temp

`local`은 임시 테이블 등의 Local Buffer 사용량이다. shared와 마찬가지로 local hit, local read, local dirtied, local written으로 나뉜다.

`temp`는 정렬, Hash, Materialize 등이 메모리를 초과하여 임시 파일을 사용한 경우 나타난다.

```text
Buffers: temp read=5000 written=5000
```

임시 파일 사용은 중요한 성능 저하 신호다. 다음 원인을 검토한다.

- 정렬 대상이 너무 큼
- Hash Table이 메모리를 초과함
- 중간 결과 행 수가 예상보다 많음
- `work_mem`이 부족함
- 불필요하게 넓은 행을 처리함
- 잘못된 조인 순서

### 캐시 상태와 실행시간

같은 쿼리를 연속으로 실행하면 두 번째 실행이 더 빠를 수 있다.

```text
첫 번째 실행
→ 페이지를 파일 시스템 또는 디스크에서 읽음

두 번째 실행
→ Shared Buffer 또는 OS Cache에서 읽음
```

따라서 실행시간 한 번만 비교하면 잘못된 결론을 내릴 수 있다. 성능 비교 시 다음을 함께 확인한다.

- Execution Time
- `shared hit`
- `shared read`
- `temp read/write`
- 반복 실행 결과
- 동일한 파라미터
- 동일한 데이터 상태

운영 환경의 실제 캐시 상태와 동시 부하도 고려해야 한다. Buffers는 실행시간보다 더 안정적으로 쿼리의 데이터 접근량을 보여줄 수 있다.

## 실행계획을 순서대로 읽기

### 확인할 순서

각 값의 뜻을 알았으니 이제 계획 전체를 읽는다. 다음 순서가 유용하다.

1. 최상위 노드가 무엇인지 확인한다.
2. 가장 깊은 자식 노드부터 읽는다.
3. 각 노드가 몇 행을 만들었는지 확인한다.
4. 예상 rows와 actual rows를 비교한다.
5. loops가 큰 노드를 찾는다.
6. Filter에서 많은 행이 제거되는지 확인한다.
7. Sort나 Hash가 디스크로 내려갔는지 확인한다.
8. Buffers에서 페이지 접근량을 확인한다.
9. 전체 Planning Time과 Execution Time을 확인한다.

### 예제 계획

앞에서 본 조인 쿼리를 다시 보자.

```sql
SELECT
    e.employee_id,
    e.first_name,
    d.department_name
FROM employees e
JOIN departments d
    ON d.department_id = e.department_id
WHERE e.salary >= 5000;
```

실행계획이 다음과 같다고 하자.

```text
Hash Join
  (cost=10.00..2000.00 rows=50000 width=80)
  (actual rows=45000 loops=1)
  Hash Cond: (e.department_id = d.department_id)

  → Seq Scan on employees e
       (cost=0.00..1800.00 rows=50000 width=60)
       (actual rows=45000 loops=1)
       Filter: (salary >= 5000)
       Rows Removed by Filter: 55000

  → Hash
       (cost=8.00..8.00 rows=100 width=20)
       (actual rows=100 loops=1)
       Buckets: 1024  Batches: 1  Memory Usage: 20kB

       → Seq Scan on departments d
            (cost=0.00..8.00 rows=100 width=20)
            (actual rows=100 loops=1)
```

### 노드별로 따라가기

먼저 가장 안쪽의 `departments`를 읽는다.

```text
Seq Scan on departments
→ 100행 반환
```

그 결과로 Hash Table을 만든다.

```text
Hash
├─ department_id 기준 Hash Table 생성
├─ Batches: 1
└─ 메모리에서 처리
```

이후 employees를 전체 스캔한다.

```text
100,000행 읽기
→ salary >= 5000 필터
→ 55,000행 제거
→ 45,000행 반환
```

각 employees 행의 `department_id`로 Hash Table을 탐색한다.

```text
Hash Join
→ 45,000행 결과 생성
```

### 계획 판단하기

예상 행 수는 50,000이고 실제 행 수는 45,000이라 추정이 크게 어긋나지 않는다. departments는 100행으로 작으므로 Sequential Scan과 Hash 생성이 합리적이다. employees 결과가 45%라면 인덱스로 수많은 Heap 페이지를 방문하는 것보다 Sequential Scan이 합리적일 수 있다. 따라서 이 계획에서 `Seq Scan`이 나타났다는 이유만으로 인덱스를 추가할 필요는 없다.

## 정리

- 데이터를 바꾸지 않고 오래 걸리지도 않는 쿼리는 `EXPLAIN (ANALYZE, BUFFERS)`로 바로 측정한다. 그렇지 않으면 `EXPLAIN`으로 계획부터 본다.
- 가장 먼저 볼 값은 예상 행 수와 실제 행 수의 차이다. 차이가 크면 옵티마이저가 잘못된 예상으로 계획을 골랐을 수 있으므로 통계정보를 의심한다.
- 예상이 맞는데도 느리면 반복 횟수까지 곱한 행 수와 페이지 수가 가장 큰 노드를 찾는다.
- 고친 효과는 실행시간 한 번이 아니라 읽은 페이지 수가 줄었는지로 비교한다.

다음 글 [실행계획의 스캔과 조인 노드](/posts/query-plan-scan-join/)에서는 트리를 이루는 노드 가운데 테이블을 읽고 연결하는 노드를 다룬다.
