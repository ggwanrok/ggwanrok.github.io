---
title: "SQL 실전 코드"
date: 2026-07-29T00:25:06.328+09:00
series: database
description: "집계 함수, JOIN, 서브쿼리와 집합 연산자, CTE와 VIEW, 윈도우 함수를 원하는 결과의 모양에 따라 골라 쓰는 방법."
---

`SELECT`, `INSERT`, `UPDATE`, `DELETE`를 익히면 직원 목록을 조회하고 고칠 수 있다. 하지만 각 직원 옆에 부서 이름과 부서 평균 급여를 함께 보여 주거나, 부서마다 급여가 높은 세 명만 고르려면 기본 문법만으로는 부족하다. 조회할 때 자주 만나는 요구는 다음과 같다.

* 여러 행을 하나의 통계값으로 요약해야 한다.
* 여러 테이블을 연결해야 한다.
* 한 쿼리의 결과를 다른 쿼리에서 활용해야 한다.
* 복잡한 쿼리를 단계별로 나누거나 반복해서 사용해야 한다.
* 기존 행을 유지한 채 순위나 누적 합계를 계산해야 한다.

이 글에서는 이런 요구를 처리하는 SQL 기능을 집계 함수, JOIN, 서브쿼리와 집합 연산자, CTE와 VIEW, 윈도우 함수 순서로 다룬다.

예시는 PostgreSQL의 `employees`, `departments` 테이블을 기준으로 작성한다. JOIN과 집합 연산자 예시에서는 설명용 테이블을 더 쓰고, 그중 학생과 학과 테이블은 [실전압축 RDBMS 개념](/posts/rdbms-concepts/)의 학사관리 구조를 따른다.

## 여러 행을 요약하는 집계 함수

집계 함수는 여러 행의 데이터를 하나의 결과값으로 요약할 때 사용한다. 예를 들어 직원 테이블에 여러 직원의 급여가 저장되어 있을 때 다음과 같은 정보를 구할 수 있다.

* 전체 직원 수
* 전체 급여 합계
* 평균 급여
* 최고 급여
* 최저 급여

### 대표적인 집계 함수

자주 쓰는 집계 함수는 다섯 가지다.

| 함수        | 역할             |
| --------- | -------------- |
| `COUNT()` | 행 또는 값의 개수를 계산 |
| `SUM()`   | 값의 합계를 계산      |
| `AVG()`   | 값의 평균을 계산      |
| `MAX()`   | 최댓값을 반환        |
| `MIN()`   | 최솟값을 반환        |

다음 쿼리는 전체 직원의 통계를 한 번에 구한다.

```sql
SELECT
    COUNT(*) AS employee_count,
    SUM(salary) AS total_salary,
    AVG(salary) AS average_salary,
    MAX(salary) AS maximum_salary,
    MIN(salary) AS minimum_salary
FROM employees;
```

집계 함수는 여러 행을 입력받지만 하나의 결과 행을 반환한다.

```text
여러 직원 행
    ↓
집계 함수
    ↓
전체 직원 수, 급여 합계, 평균 급여
```

### COUNT(*)와 COUNT(column)의 차이

`COUNT(*)`는 조건을 만족하는 모든 행의 개수를 센다.

```sql
SELECT COUNT(*)
FROM employees;
```

반면 `COUNT(column)`은 해당 컬럼이 `NULL`이 아닌 행만 센다.

```sql
SELECT
    COUNT(*) AS total_count,
    COUNT(department_id) AS assigned_department_count
FROM employees;
```

부서가 배정되지 않은 직원의 `department_id`가 `NULL`이라면 다음과 같은 차이가 발생한다.

- 전체 직원 수: 107
- 부서가 배정된 직원 수: 106

`SUM`, `AVG`, `MAX`, `MIN` 역시 기본적으로 `NULL`을 집계 대상에서 제외한다.

### GROUP BY

전체 데이터를 하나로 집계하는 것이 아니라 특정 기준별로 집계하려면 `GROUP BY`를 사용한다.

```sql
SELECT
    department_id,
    COUNT(*) AS employee_count,
    AVG(salary) AS average_salary
FROM employees
GROUP BY department_id;
```

위 쿼리는 직원을 부서별로 묶은 뒤 각 부서의 직원 수와 평균 급여를 계산한다.

```text
employees 전체 행
      ↓ department_id 기준 그룹화
- 10번 부서 그룹
- 20번 부서 그룹
- 30번 부서 그룹
      ↓ 집계
부서별 직원 수와 평균 급여
```

`GROUP BY`를 사용하는 쿼리의 `SELECT` 절에는 일반적으로 다음 두 종류의 표현만 사용할 수 있다.

1. `GROUP BY`에 포함된 컬럼
2. 집계 함수가 적용된 컬럼

다음 쿼리는 올바르지 않다.

```sql
SELECT
    department_id,
    employee_id,
    AVG(salary)
FROM employees
GROUP BY department_id;
```

하나의 부서에는 여러 직원이 존재하기 때문에 DBMS는 어떤 `employee_id`를 출력해야 할지 결정할 수 없다. 따라서 다음처럼 작성해야 한다.

```sql
SELECT
    department_id,
    AVG(salary) AS average_salary
FROM employees
GROUP BY department_id;
```

### WHERE와 HAVING

`WHERE`와 `HAVING`은 모두 데이터를 필터링하지만 적용되는 시점이 다르다.

`WHERE`는 그룹화하기 전의 개별 행을 필터링한다.

```sql
SELECT
    department_id,
    AVG(salary) AS average_salary
FROM employees
WHERE salary >= 5000
GROUP BY department_id;
```

동작 과정은 다음과 같다.

1. 급여가 5,000 이상인 직원만 남긴다.
2. 남은 직원을 부서별로 그룹화한다.
3. 부서별 평균 급여를 계산한다.

`HAVING`은 그룹화와 집계가 완료된 결과를 필터링한다.

```sql
SELECT
    department_id,
    COUNT(*) AS employee_count
FROM employees
GROUP BY department_id
HAVING COUNT(*) >= 5;
```

직원이 5명 이상인 부서만 결과에 포함된다.

두 조건을 함께 사용하면 행을 먼저 거르고, 남은 행으로 만든 그룹을 다시 거른다.

```sql
SELECT
    department_id,
    COUNT(*) AS employee_count,
    AVG(salary) AS average_salary
FROM employees
WHERE salary >= 3000
GROUP BY department_id
HAVING COUNT(*) >= 5;
```

이 쿼리는 다음 순서로 이해할 수 있다.

```text
FROM employees
    ↓
salary가 3,000 이상인 행만 선택
    ↓
department_id 기준 그룹화
    ↓
직원 수와 평균 급여 집계
    ↓
직원 수가 5명 이상인 그룹만 선택
```

SQL의 논리적 실행 순서는 대략 다음과 같다.

```text
FROM
→ JOIN
→ WHERE
→ GROUP BY
→ HAVING
→ SELECT
→ ORDER BY
→ LIMIT
```

아직 집계가 수행되지 않은 `WHERE`에서는 `COUNT(*)`, `AVG()` 같은 집계 결과를 조건으로 사용할 수 없다.

### CASE WHEN, COALESCE, EXTRACT

조회 결과를 가공하기 위한 표현식과 함수다. 조회한 데이터를 사용자에게 의미 있는 형태로 표현하는 데 쓰고, 뒤의 조건부 집계와 JOIN 결과에서도 사용한다.

`CASE WHEN`은 조건에 따라 출력값을 변환한다. 다음은 학생의 학년을 바꿔 출력하는 예다.

```sql
CASE
    WHEN grade = 1 THEN 'Freshman'
    WHEN grade = 2 THEN 'Sophomore'
END
```

`COALESCE`는 여러 값 중 첫 번째 NULL이 아닌 값을 반환한다. 다음은 학과가 없는 학생에게 대신 보여 줄 값을 정하는 예다.

```sql
COALESCE(majors.name, '학과 미배정')
```

`EXTRACT`는 날짜에서 연도나 월을 추출한다.

```sql
EXTRACT(YEAR FROM enrolled_at)
```

### 조건부 집계

하나의 그룹 안에서 여러 조건의 통계를 함께 구할 수도 있다. 다음은 `CASE`로 급여가 10,000 이상인 직원만 따로 세는 쿼리다.

```sql
SELECT
    department_id,
    COUNT(*) AS total_count,
    COUNT(
        CASE
            WHEN salary >= 10000 THEN 1
        END
    ) AS high_salary_count
FROM employees
GROUP BY department_id;
```

PostgreSQL에서는 `FILTER`를 사용해 조건을 더 명확하게 표현할 수 있다.

```sql
SELECT
    department_id,
    COUNT(*) AS total_count,
    COUNT(*) FILTER (
        WHERE salary >= 10000
    ) AS high_salary_count,
    COUNT(*) FILTER (
        WHERE salary < 10000
    ) AS normal_salary_count
FROM employees
GROUP BY department_id;
```

`WHERE`가 전체 집계 대상 행을 결정한다면, `FILTER`는 각각의 집계 함수에 별도의 조건을 적용한다.

### ROLLUP과 CUBE

일반적인 `GROUP BY`는 지정한 컬럼 조합의 집계만 반환한다.

```sql
GROUP BY hire_year, department_id
```

연도별, 부서별 상세 집계뿐 아니라 연도 소계와 전체 합계까지 함께 구하려면 `ROLLUP`을 사용할 수 있다.

```sql
SELECT
    EXTRACT(YEAR FROM hire_date) AS hire_year,
    department_id,
    COUNT(*) AS employee_count,
    SUM(salary) AS total_salary
FROM employees
GROUP BY ROLLUP(
    EXTRACT(YEAR FROM hire_date),
    department_id
);
```

`ROLLUP(a, b)`가 만드는 그룹은 다음과 같다.

- (a, b)
- (a)
- 전체 합계

`CUBE(a, b)`는 가능한 모든 조합을 만든다.

- (a, b)
- (a)
- (b)
- 전체 합계

```sql
SELECT
    EXTRACT(YEAR FROM hire_date) AS hire_year,
    department_id,
    COUNT(*) AS employee_count
FROM employees
GROUP BY CUBE(
    EXTRACT(YEAR FROM hire_date),
    department_id
);
```

두 방식 모두 소계와 전체 합계 행에서는 묶지 않은 컬럼이 `NULL`로 나온다. 부서가 배정되지 않은 직원의 `NULL`과 구분해야 한다면 `GROUPING(department_id)`가 1인지 확인한다.

둘 중 무엇을 쓸지는 필요한 소계에 따라 정한다.

```text
ROLLUP
→ 계층적인 소계가 필요할 때

CUBE
→ 여러 차원의 모든 소계가 필요할 때
```

## 테이블을 연결하는 JOIN

JOIN은 **둘 이상의 테이블을 공통된 컬럼이나 조건을 기준으로 연결해 하나의 조회 결과로 만드는 연산**이다. 종류는 어떤 행을 결과에 남길 것인지에 따라 구분할 수 있다. 이 절의 예시는 학생(`students`)과 학과(`majors`) 테이블을 사용한다. 필요한 컬럼만 적으면 다음과 같다.

`students`

| name | major_id |
| --- | --- |
| 김철수 | 1 |
| 이영희 | 2 |
| 서지훈 | NULL |

`majors`

| id | name |
| --- | --- |
| 1 | 컴퓨터공학과 |
| 2 | 인공지능학과 |
| 3 | 경영학과 |

### INNER JOIN

두 테이블에서 **JOIN 조건을 만족하는 행만 조회**한다. 실제 업무에서 가장 자주 사용하는 JOIN이다.

```sql
SELECT
    students.name AS 학생,
    majors.name AS 학과
FROM students
INNER JOIN majors
    ON students.major_id = majors.id;
```

학생에게 학과가 배정되어 있고, 해당 학과 정보도 실제로 존재하는 경우에만 결과에 포함된다.

| 학생 | 학과 |
| --- | --- |
| 김철수 | 컴퓨터공학과 |
| 이영희 | 인공지능학과 |

`major_id`가 NULL인 서지훈은 연결할 학과가 없으므로 제외된다. 소속 학생이 없는 경영학과도 제외된다. `INNER`는 생략할 수 있어서 `JOIN majors`와 `INNER JOIN majors`는 같은 의미다.

### LEFT OUTER JOIN

OUTER JOIN은 **JOIN 조건에 맞지 않는 행도 결과에 남긴다**. 어느 쪽 행을 남기는지에 따라 `LEFT`, `RIGHT`, `FULL`로 나뉜다.

```text
INNER JOIN
→ 양쪽에서 일치하는 행만 유지

OUTER JOIN
→ 일치하지 않는 행도 특정 방향에 따라 유지
```

`OUTER`는 생략할 수 있다. `LEFT JOIN`과 `LEFT OUTER JOIN`은 같은 의미다.

LEFT OUTER JOIN은 왼쪽 테이블의 행을 **모두 유지**하고, 오른쪽 테이블에서는 조건이 일치하는 데이터만 연결한다.

```sql
SELECT
    students.name AS 학생,
    majors.name AS 학과
FROM students
LEFT JOIN majors
    ON students.major_id = majors.id;
```

| 학생 | 학과 |
| --- | --- |
| 김철수 | 컴퓨터공학과 |
| 이영희 | 인공지능학과 |
| 서지훈 | NULL |

서지훈은 연결되는 학과가 없지만, 왼쪽 테이블인 `students`의 행은 유지된다. 오른쪽 테이블인 `majors`의 컬럼만 NULL로 표시된다. 미배정, 미등록, 주문하지 않은 고객처럼 관계가 없는 데이터까지 조회할 때 사용한다.

### RIGHT OUTER JOIN

LEFT JOIN과 방향만 반대다. 오른쪽 테이블의 행은 **모두 유지**하고, 왼쪽 테이블에서는 조건이 일치하는 데이터만 연결한다.

```sql
SELECT
    students.name AS 학생,
    majors.name AS 학과
FROM students
RIGHT JOIN majors
    ON students.major_id = majors.id;
```

경영학과에 소속된 학생이 한 명도 없더라도 경영학과 자체는 결과에 포함되고, 왼쪽 컬럼이 NULL이 된다.

| 학생 | 학과 |
| --- | --- |
| 김철수 | 컴퓨터공학과 |
| 이영희 | 인공지능학과 |
| NULL | 경영학과 |

실무에서는 테이블 순서를 바꾸고 LEFT JOIN으로 표현하는 경우가 많다. 쿼리를 왼쪽에서 오른쪽으로 읽기 쉽기 때문이다.

```sql
FROM majors
LEFT JOIN students
    ON students.major_id = majors.id;
```

### FULL OUTER JOIN

왼쪽과 오른쪽 테이블의 행을 **모두 유지**한다.

```sql
SELECT
    students.name AS 학생,
    majors.name AS 학과
FROM students
FULL OUTER JOIN majors
    ON students.major_id = majors.id;
```

JOIN 조건이 일치하는 행은 연결하고, 일치하지 않는 행도 각각 결과에 포함한다.

| 학생 | 학과 |
| --- | --- |
| 김철수 | 컴퓨터공학과 |
| 이영희 | 인공지능학과 |
| 서지훈 | NULL |
| NULL | 경영학과 |

학과가 없는 학생인 서지훈과 소속 학생이 없는 학과인 경영학과가 모두 결과에 남는다. 한쪽에만 존재하는 데이터도 확인할 수 있어 두 데이터 집합의 차이나 누락 데이터를 비교할 때 유용하다.

### CROSS JOIN

두 테이블의 모든 행을 가능한 모든 조합으로 연결한다. JOIN 조건을 사용하지 않고 두 테이블의 데카르트 곱을 만든다.

```sql
SELECT
    students.name AS 학생,
    courses.name AS 과목
FROM students
CROSS JOIN courses;
```

학생이 10명이고 과목이 6개라면 결과는 다음과 같다.

```text
10 × 6 = 60행
```

| 학생 | 과목 |
| --- | --- |
| 김철수 | Java 프로그래밍 |
| 김철수 | Python 프로그래밍 |
| 김철수 | 데이터베이스 |
| ... | ... |
| 이영희 | Java 프로그래밍 |
| 이영희 | Python 프로그래밍 |
| ... | ... |

주로 다음 상황에서 사용한다.

* 모든 가능한 조합 생성
* 날짜와 상품의 전체 조합 생성
* 테스트 데이터 생성
* 기준값 조합 생성

행 수가 매우 빠르게 증가할 수 있다. 의도하지 않게 JOIN 조건을 빠뜨려도 CROSS JOIN과 비슷하게 행 수가 폭증할 수 있으므로 주의해야 한다.

### SELF JOIN

하나의 테이블을 **자기 자신과 JOIN**하는 방식이다. SELF JOIN은 별도의 SQL 키워드가 아니라, 같은 테이블에 서로 다른 별칭을 붙여 JOIN하는 패턴이다. 예를 들어 직원 테이블에 직원과 상사의 관계가 있다고 하자.

```text
employees
├─ employee_id
├─ first_name
└─ manager_id
```

`manager_id`는 같은 테이블의 `employee_id`를 참조한다.

```sql
SELECT
    employee.first_name AS 직원명,
    manager.first_name AS 상사명
FROM employees employee
LEFT JOIN employees manager
    ON employee.manager_id = manager.employee_id;
```

같은 `employees` 테이블을 두 역할로 사용한다.

```text
employee
→ 직원 역할

manager
→ 상사 역할
```

직원과 상사, 카테고리와 상위 카테고리, 댓글과 부모 댓글 같은 계층 구조를 표현할 때 사용한다. 같은 테이블을 구분하기 위해 별칭이 중요하다.

## JOIN 조건과 실행 방식

JOIN의 종류를 골랐다면 어떤 컬럼을 어떤 조건으로 연결할지 적어야 한다.

### ON, USING, NATURAL JOIN

JOIN 조건을 작성하는 방법은 세 가지다.

`ON`은 연결할 컬럼과 조건을 직접 적는다.

```sql
JOIN majors
    ON students.major_id = majors.id
```

* 연결 조건을 가장 명확하게 표현한다.
* 서로 다른 이름의 컬럼도 연결할 수 있다.
* 실무에서 가장 일반적이다.

`USING`은 두 테이블에 같은 이름으로 있는 컬럼을 적는다.

```sql
-- majors의 기본키 이름이 major_id일 때
JOIN majors
    USING (major_id)
```

* 같은 이름의 특정 컬럼을 명시적으로 사용한다.
* 공통 컬럼은 결과에 한 번만 출력된다.
* 두 테이블에 같은 이름으로 있는 컬럼만 쓸 수 있다. 이 글의 `majors`는 기본키가 `id`라서 `ON`을 써야 한다.

`NATURAL JOIN`은 조건을 적지 않는다.

```sql
NATURAL JOIN majors
```

* 같은 이름의 모든 컬럼을 자동으로 사용한다.
* 코드가 짧지만 조건이 암묵적이다.
* 테이블 변경에 따라 동작이 달라질 위험이 있다.
* 이 글의 두 테이블에 쓰면 `major_id`가 아니라 이름이 같은 `id`와 `name`으로 연결되어 원하는 결과가 나오지 않는다.

### EQUI JOIN과 NON-EQUI JOIN

JOIN은 결과를 유지하는 방식뿐 아니라 **어떤 조건으로 행을 연결하는지**에 따라서도 나눌 수 있다.

EQUI JOIN은 두 컬럼의 값이 같은지를 기준으로 연결한다.

```sql
ON students.major_id = majors.id
```

`=` 연산자를 사용하는 일반적인 JOIN이다. 대부분의 기본키와 외래키 JOIN이 EQUI JOIN에 해당한다.

NON-EQUI JOIN은 같음이 아니라 범위나 부등호 조건으로 연결한다.

```sql
SELECT
    employees.first_name,
    salary_grade.grade
FROM employees
JOIN salary_grade
    ON employees.salary
       BETWEEN salary_grade.min_salary
           AND salary_grade.max_salary;
```

직원의 급여가 어느 등급 구간에 포함되는지 조회하는 경우다.

`<`, `>`, `BETWEEN` 등을 사용할 수 있고, 가격 구간, 점수 등급, 날짜 범위 등을 연결할 때 사용한다.

### JOIN 종류와 실행 알고리즘

`INNER JOIN`, `LEFT JOIN`은 어떤 데이터를 결과에 포함할지를 결정한다. DBMS 내부에서는 이 결과를 만들기 위해 Nested Loop Join, Hash Join, Merge Join 같은 별도의 실행 알고리즘을 선택한다. 동일한 `INNER JOIN` SQL도 데이터 크기, 인덱스, 통계 정보 등에 따라 서로 다른 알고리즘으로 실행될 수 있고, 어떤 알고리즘을 쓸지는 DBMS의 옵티마이저가 정한다. 알고리즘별 동작과 실행계획에서 확인하는 방법은 [실행계획의 스캔과 조인 노드](/posts/query-plan-scan-join/)에서 다룬다.

## 다른 쿼리의 결과를 사용하는 서브쿼리

서브쿼리는 SQL 문 안에 포함된 또 다른 SQL 문이다.

```sql
SELECT
    employee_id,
    first_name,
    salary
FROM employees
WHERE salary > (
    SELECT AVG(salary)
    FROM employees
);
```

안쪽 쿼리가 전체 직원의 평균 급여를 계산하고, 바깥쪽 쿼리가 평균보다 높은 급여를 받는 직원을 조회한다.

```text
서브쿼리
→ 평균 급여 계산

메인 쿼리
→ 평균보다 높은 직원 조회
```

서브쿼리는 돌려주는 결과의 모양과 놓이는 자리에 따라 나뉜다.

### 스칼라 서브쿼리

스칼라 서브쿼리는 하나의 행과 하나의 컬럼, 즉 하나의 값을 반환한다.

```sql
SELECT
    employee_id,
    first_name,
    salary,
    (
        SELECT AVG(salary)
        FROM employees
    ) AS company_average_salary
FROM employees;
```

각 직원 행 옆에 전체 평균 급여가 표시된다. 스칼라 서브쿼리가 여러 행을 반환하면 단일 값으로 사용할 수 없기 때문에 오류가 발생한다.

### 다중 행 서브쿼리

여러 값을 반환하는 서브쿼리는 `IN`, `ANY`, `ALL` 등과 함께 사용할 수 있다.

```sql
SELECT
    employee_id,
    first_name,
    department_id
FROM employees
WHERE department_id IN (
    SELECT department_id
    FROM departments
    WHERE location_id = 1700
);
```

특정 지역에 존재하는 부서의 직원들을 조회한다.

### 인라인 뷰

`FROM` 절에서 사용하는 서브쿼리를 인라인 뷰 또는 파생 테이블이라고 한다.

```sql
SELECT
    department_id,
    employee_count
FROM (
    SELECT
        department_id,
        COUNT(*) AS employee_count
    FROM employees
    GROUP BY department_id
) department_summary
WHERE employee_count >= 5;
```

동작 과정은 다음과 같다.

1. 서브쿼리에서 부서별 직원 수 집계
2. 집계 결과를 임시 테이블처럼 사용
3. 직원이 5명 이상인 부서만 조회

### 상관 서브쿼리

상관 서브쿼리는 바깥쪽 쿼리의 현재 행을 참조한다.

```sql
SELECT
    e.employee_id,
    e.first_name,
    e.department_id,
    e.salary
FROM employees e
WHERE e.salary > (
    SELECT AVG(sub.salary)
    FROM employees sub
    WHERE sub.department_id = e.department_id
);
```

각 직원이 자신의 부서 평균보다 높은 급여를 받는지 확인한다. 서브쿼리 내부에서 바깥쪽 쿼리의 `e.department_id`를 사용하고 있다.

```text
현재 직원의 부서 확인
→ 해당 부서의 평균 급여 계산
→ 현재 직원의 급여와 비교
```

### EXISTS

`EXISTS`는 서브쿼리의 실제 반환값보다 행의 존재 여부를 확인할 때 사용한다.

```sql
SELECT
    d.department_id,
    d.department_name
FROM departments d
WHERE EXISTS (
    SELECT 1
    FROM employees e
    WHERE e.department_id = d.department_id
);
```

직원이 한 명 이상 존재하는 부서만 조회한다. 반대로 직원이 없는 부서를 찾으려면 `NOT EXISTS`를 사용한다.

```sql
SELECT
    d.department_id,
    d.department_name
FROM departments d
WHERE NOT EXISTS (
    SELECT 1
    FROM employees e
    WHERE e.department_id = d.department_id
);
```

### NOT IN과 NULL 주의점

다음처럼 `NOT IN`을 이용해 직원이 없는 부서를 찾을 수도 있어 보인다.

```sql
SELECT
    department_id,
    department_name
FROM departments
WHERE department_id NOT IN (
    SELECT department_id
    FROM employees
);
```

하지만 서브쿼리 결과에 `NULL`이 하나라도 있으면 `NOT IN`은 어떤 부서에 대해서도 참이 되지 않는다. 같은 값이 있으면 거짓이고, 같은 값이 없어도 `NULL`과 비교한 결과가 UNKNOWN이라 전체가 UNKNOWN이 되기 때문이다.

```text
3 NOT IN (1, 2, NULL)

=
3 <> 1 AND 3 <> 2 AND 3 <> NULL

=
TRUE AND TRUE AND UNKNOWN

=
UNKNOWN
```

`WHERE` 절은 TRUE인 행만 반환한다. 앞의 예처럼 `employees`에 `department_id`가 `NULL`인 직원이 있으면, 직원이 없는 부서가 있어도 이 쿼리의 결과는 0행이다. 존재하지 않는 데이터를 찾는 경우에는 의미가 더 안전하고 명확한 `NOT EXISTS`를 사용한다.

## 결과를 이어 붙이는 집합 연산자

집합 연산자도 서브쿼리처럼 여러 `SELECT` 문을 함께 사용한다. 하지만 목적은 다르다.

```text
서브쿼리
→ 한 쿼리의 결과를 다른 쿼리의 조건이나 데이터로 사용

집합 연산자
→ 여러 SELECT 결과를 하나의 결과 집합으로 결합
```

집합 연산자는 여러 `SELECT` 문의 결과를 행 단위로 결합한다. 대표적인 집합 연산자는 다음과 같다.

| 연산자         | 역할                |
| ----------- | ----------------- |
| `UNION`     | 두 결과를 합치고 중복 제거   |
| `UNION ALL` | 두 결과를 중복 제거 없이 합침 |
| `INTERSECT` | 양쪽 결과에 모두 존재하는 행  |
| `EXCEPT`    | 첫 번째 결과에만 존재하는 행  |

`INTERSECT`와 `EXCEPT`도 `UNION`처럼 중복 행을 제거하며, 중복을 남기려면 `ALL`을 붙인다.

집합 연산자를 사용하려면 일반적으로 다음 조건을 만족해야 한다.

* 각 `SELECT`가 반환하는 컬럼 수가 같아야 한다.
* 같은 위치의 컬럼 자료형이 서로 호환되어야 한다.

결과의 컬럼명은 첫 번째 `SELECT`의 컬럼명을 따른다.

### UNION과 UNION ALL

`UNION`은 두 결과를 합친 뒤 중복 행을 제거한다.

```sql
SELECT email
FROM customers

UNION

SELECT email
FROM employees;
```

고객과 직원의 이메일을 합치되 동일한 이메일은 한 번만 반환한다. 중복 제거를 위해 추가 비교나 정렬 작업이 필요할 수 있다.

`UNION ALL`은 중복을 제거하지 않고 두 결과를 그대로 연결한다.

```sql
SELECT email
FROM customers

UNION ALL

SELECT email
FROM employees;
```

중복 제거가 필요하지 않다면 `UNION ALL`이 불필요한 중복 제거 작업을 수행하지 않기 때문에 더 적합할 수 있다.

### INTERSECT와 EXCEPT

`INTERSECT`는 두 결과에 모두 존재하는 행만 반환한다.

```sql
SELECT email
FROM customers

INTERSECT

SELECT email
FROM employees;
```

직원이면서 고객으로도 등록된 이메일을 찾는 것과 같은 의미다.

`EXCEPT`는 첫 번째 결과에는 존재하지만 두 번째 결과에는 존재하지 않는 행을 반환한다.

```sql
SELECT department_id
FROM departments

EXCEPT

SELECT department_id
FROM employees
WHERE department_id IS NOT NULL;
```

직원이 배정되지 않은 부서 번호를 찾을 수 있다.

### JOIN과 집합 연산자의 차이

JOIN과 집합 연산자는 모두 여러 테이블을 활용하지만 결합 방향이 다르다.

```text
JOIN
→ 컬럼을 옆으로 결합

집합 연산자
→ 행을 아래로 결합
```

예를 들어 다음 JOIN은 직원 정보 옆에 부서명을 붙인다.

```sql
SELECT
    e.employee_id,
    e.first_name,
    d.department_name
FROM employees e
JOIN departments d
    ON e.department_id = d.department_id;
```

반면 다음 `UNION ALL`은 두 조회 결과를 위아래로 이어 붙인다.

```sql
SELECT employee_id, first_name
FROM current_employees

UNION ALL

SELECT employee_id, first_name
FROM retired_employees;
```

## 쿼리에 이름을 붙이는 CTE와 VIEW

CTE와 VIEW는 모두 쿼리 결과에 이름을 붙여 테이블처럼 사용할 수 있게 한다. 하지만 사용 범위와 목적이 다르다.

```text
CTE
→ 하나의 SQL 문 안에서만 사용하는 임시 이름

VIEW
→ 데이터베이스에 저장해 여러 SQL에서 재사용하는 객체
```

### CTE로 단계 나누기

CTE는 Common Table Expression의 약자다. `WITH` 절을 사용해 쿼리의 중간 결과에 이름을 지정한다.

```sql
WITH department_summary AS (
    SELECT
        department_id,
        COUNT(*) AS employee_count,
        AVG(salary) AS average_salary
    FROM employees
    GROUP BY department_id
)
SELECT
    department_id,
    employee_count,
    average_salary
FROM department_summary
WHERE employee_count >= 5;
```

`department_summary`는 실제 테이블이 아니라 이 SQL 문이 실행되는 동안만 사용할 수 있는 이름이다.

복잡한 쿼리를 인라인 뷰로 계속 중첩하면 구조를 파악하기 어려워진다.

```sql
SELECT *
FROM (
    SELECT
        department_id,
        COUNT(*) AS employee_count
    FROM employees
    WHERE salary >= 5000
    GROUP BY department_id
) summary
WHERE employee_count >= 5;
```

CTE를 사용하면 처리 단계에 이름을 붙일 수 있다.

```sql
WITH high_salary_employees AS (
    SELECT
        employee_id,
        department_id,
        salary
    FROM employees
    WHERE salary >= 5000
),
department_summary AS (
    SELECT
        department_id,
        COUNT(*) AS employee_count,
        AVG(salary) AS average_salary
    FROM high_salary_employees
    GROUP BY department_id
)
SELECT *
FROM department_summary
WHERE employee_count >= 5;
```

다음과 같은 흐름이 쿼리 자체에 드러난다.

1. 고액 급여 직원 추출
2. 부서별 통계 계산
3. 직원 수 조건 적용

CTE를 쓰면 **복잡한 처리 흐름을 단계별로 읽을 수 있다.**

### 여러 CTE 연결하기

하나의 `WITH` 절에서 여러 CTE를 정의할 수 있다.

```sql
WITH employee_base AS (
    SELECT
        employee_id,
        department_id,
        salary,
        EXTRACT(YEAR FROM hire_date) AS hire_year
    FROM employees
),
yearly_summary AS (
    SELECT
        hire_year,
        COUNT(*) AS employee_count,
        SUM(salary) AS total_salary
    FROM employee_base
    GROUP BY hire_year
)
SELECT *
FROM yearly_summary
ORDER BY hire_year;
```

뒤쪽 CTE에서 앞쪽 CTE의 결과를 사용할 수 있다.

### 재귀 CTE

재귀 CTE는 이전 단계에서 생성된 결과를 다시 참조하면서 반복적으로 데이터를 탐색한다. 조직도처럼 계층 구조를 조회할 때 사용할 수 있다.

```sql
WITH RECURSIVE organization AS (
    SELECT
        employee_id,
        first_name,
        manager_id,
        1 AS depth
    FROM employees
    WHERE manager_id IS NULL

    UNION ALL

    SELECT
        e.employee_id,
        e.first_name,
        e.manager_id,
        o.depth + 1
    FROM employees e
    JOIN organization o
        ON e.manager_id = o.employee_id
)
SELECT *
FROM organization
ORDER BY depth, employee_id;
```

재귀 CTE는 두 부분으로 구성된다.

```text
기준 쿼리
→ 탐색의 시작점

재귀 쿼리
→ 이전 결과와 연결되는 다음 데이터 탐색
```

재귀 쿼리가 새로운 행을 더 만들지 않으면 반복이 끝난다. 상사 관계가 서로를 가리키는 순환이 있으면 끝나지 않으므로, PostgreSQL에서는 `CYCLE` 절을 붙여 이미 지나온 행에서 멈추게 할 수 있다.

재귀 CTE는 다음과 같은 데이터에 활용할 수 있다.

* 조직도
* 카테고리 계층
* 게시글과 대댓글
* 폴더 구조
* 상위와 하위 항목 탐색

### VIEW

VIEW는 `SELECT` 쿼리에 이름을 붙여 데이터베이스 객체로 저장한 것이다.

```sql
CREATE VIEW employee_department_view AS
SELECT
    e.employee_id,
    e.first_name,
    e.salary,
    d.department_name
FROM employees e
LEFT JOIN departments d
    ON e.department_id = d.department_id;
```

생성한 VIEW는 테이블처럼 조회할 수 있다.

```sql
SELECT *
FROM employee_department_view;
```

일반 VIEW는 조회 결과 자체를 별도로 저장하는 것이 아니라, 조회에 사용할 SQL 정의를 저장한다. 따라서 기반 테이블의 데이터가 변경되면 VIEW 조회 결과에도 반영된다.

VIEW를 사용하면 다음과 같은 이점이 있다.

- 복잡한 쿼리 재사용: 여러 SQL에서 반복되는 JOIN이나 계산 로직을 VIEW로 만들 수 있다.
- 사용자에게 단순한 구조 제공: 사용자는 내부의 복잡한 JOIN 구조를 몰라도 VIEW를 일반 테이블처럼 조회할 수 있다.
- 컬럼 노출 제한: 민감하거나 불필요한 컬럼을 제외한 VIEW를 제공할 수 있다.

앞에서 만든 VIEW에 조건만 더하면 JOIN을 다시 쓰지 않아도 된다.

```sql
SELECT *
FROM employee_department_view
WHERE salary >= 10000;
```

다음 VIEW는 직원 테이블에서 필요한 컬럼만 노출한다.

```sql
CREATE VIEW public_employee_view AS
SELECT
    employee_id,
    first_name,
    department_id
FROM employees;
```

원본 테이블에 급여나 개인 정보가 있더라도 VIEW에서는 필요한 컬럼만 노출할 수 있다.

### 일반 VIEW와 Materialized View

Materialized View는 일반 VIEW와 달리 조회 결과를 실제로 저장한다.

```sql
CREATE MATERIALIZED VIEW department_salary_summary AS
SELECT
    department_id,
    COUNT(*) AS employee_count,
    AVG(salary) AS average_salary
FROM employees
GROUP BY department_id;
```

저장된 결과를 최신 데이터로 갱신하려면 새로고침이 필요하다.

```sql
REFRESH MATERIALIZED VIEW department_salary_summary;
```

두 방식을 비교하면 다음과 같다.

| 구분      | 일반 VIEW        | Materialized View |
| ------- | -------------- | ----------------- |
| 저장 대상   | SQL 정의         | SQL 실행 결과         |
| 데이터 최신성 | 조회 시 기반 테이블 반영 | 새로고침 전까지 기존 결과    |
| 조회 속도   | 원본 쿼리 비용 발생    | 미리 계산된 결과 조회      |
| 주요 용도   | 쿼리 재사용과 추상화    | 복잡한 집계 결과 캐싱      |

### CTE와 VIEW 비교

둘은 이름이 유지되는 범위와 기간이 다르다.

| 구분    | CTE         | VIEW           |
| ----- | ----------- | -------------- |
| 사용 범위 | 하나의 SQL 문   | 데이터베이스 전체      |
| 유지 기간 | SQL 실행 동안   | 삭제 전까지         |
| 주요 목적 | 쿼리 단계 구조화   | 반복 쿼리 재사용      |
| 저장 방식 | 쿼리 내부 정의    | DB 객체로 저장      |
| 재사용성  | 해당 SQL 안에서만 | 여러 SQL과 사용자 가능 |

## 행을 유지하며 계산하는 윈도우 함수

집계 함수와 `GROUP BY`를 사용하면 여러 행이 하나의 그룹 결과로 축약된다.

```sql
SELECT
    department_id,
    AVG(salary) AS average_salary
FROM employees
GROUP BY department_id;
```

이 결과에서는 개별 직원 행이 사라지고 부서별 한 행만 남는다. 하지만 다음과 같은 요구사항이 있을 수 있다.

> 직원 정보는 그대로 유지하면서 각 직원 옆에 부서 평균 급여를 표시하고 싶다.

이때 사용하는 것이 윈도우 함수다.

```sql
SELECT
    employee_id,
    department_id,
    salary,
    AVG(salary) OVER (
        PARTITION BY department_id
    ) AS department_average_salary
FROM employees;
```

결과는 직원별 행을 유지하면서 부서 평균을 추가한다.

```text
employee_id | department_id | salary | department_average_salary
------------+---------------+--------+--------------------------
101         | 10            | 9000   | 8000
102         | 10            | 7000   | 8000
103         | 20            | 6000   | 5500
104         | 20            | 5000   | 5500
```

### GROUP BY와 윈도우 함수의 차이

두 방식은 계산한 뒤에 원래 행이 남는지가 다르다.

```text
GROUP BY
→ 여러 행을 하나의 그룹 결과로 축약

Window Function
→ 기존 행을 유지하면서 분석 결과를 추가
```

### 윈도우 함수의 기본 구조

윈도우 함수는 `OVER` 안에 어떤 행을 어떤 순서로 계산할지 적는다.

```sql
윈도우함수() OVER (
    PARTITION BY 그룹 기준
    ORDER BY 정렬 기준
    ROWS 또는 RANGE 윈도우 범위
)
```

각 구성 요소의 역할은 다음과 같다.

`PARTITION BY`는 전체 행을 계산 단위별로 나눈다.

```sql
AVG(salary) OVER (
    PARTITION BY department_id
)
```

부서별로 각각 평균을 계산한다. `GROUP BY`와 비슷하게 그룹을 만들지만, 결과 행을 하나로 줄이지 않는다.

`ORDER BY`는 각 파티션 내부의 순서를 정한다.

```sql
RANK() OVER (
    PARTITION BY department_id
    ORDER BY salary DESC
)
```

부서별로 급여가 높은 순서대로 순위를 계산한다.

Window Frame은 현재 행을 기준으로 계산에 포함할 행의 범위를 결정한다.

```sql
ROWS BETWEEN UNBOUNDED PRECEDING
         AND CURRENT ROW
```

파티션의 첫 번째 행부터 현재 행까지를 계산 범위로 사용한다.

### 순위 함수

순위 함수는 동점을 처리하는 방법이 서로 다르다.

| 함수             | 동점 처리    | 다음 순위 |
| -------------- | -------- | ----- |
| `ROW_NUMBER()` | 서로 다른 번호 | 연속    |
| `RANK()`       | 같은 순위    | 건너뜀   |
| `DENSE_RANK()` | 같은 순위    | 연속    |

`ROW_NUMBER()`는 동점 여부와 관계없이 각 행에 고유한 번호를 부여한다.

```sql
SELECT
    employee_id,
    department_id,
    salary,
    ROW_NUMBER() OVER (
        PARTITION BY department_id
        ORDER BY salary DESC
    ) AS row_number
FROM employees;
```

```text
salary | ROW_NUMBER
-------+-----------
9000   | 1
8000   | 2
8000   | 3
7000   | 4
```

`RANK()`는 동일한 값에는 같은 순위를 부여하고 다음 순위를 건너뛴다.

```sql
SELECT
    employee_id,
    salary,
    RANK() OVER (
        ORDER BY salary DESC
    ) AS salary_rank
FROM employees;
```

```text
salary | RANK
-------+-----
9000   | 1
8000   | 2
8000   | 2
7000   | 4
```

`DENSE_RANK()`는 동일한 값에는 같은 순위를 부여하지만 다음 순위를 건너뛰지 않는다.

```text
salary | DENSE_RANK
-------+-----------
9000   | 1
8000   | 2
8000   | 2
7000   | 3
```

### 부서별 급여 상위 3명 조회

윈도우 함수는 `WHERE`, `GROUP BY`, `HAVING`이 끝난 뒤에 계산되므로 `WHERE`의 조건으로 바로 쓸 수 없다. 결과를 조건으로 필터링하려면 서브쿼리나 CTE로 한 번 감싸야 한다.

```sql
WITH ranked_employees AS (
    SELECT
        employee_id,
        first_name,
        department_id,
        salary,
        ROW_NUMBER() OVER (
            PARTITION BY department_id
            ORDER BY salary DESC
        ) AS salary_rank
    FROM employees
)
SELECT
    employee_id,
    first_name,
    department_id,
    salary
FROM ranked_employees
WHERE salary_rank <= 3;
```

이 쿼리는 부서별 급여 상위 3명을 조회한다. 세 번째와 급여가 같은 직원이 더 있으면 그중 누가 남을지는 정해져 있지 않다. 동점자를 모두 포함하려면 `ROW_NUMBER()` 대신 `RANK()`를 사용한다.

### LAG와 LEAD

`LAG()`는 현재 행을 기준으로 이전 행의 값을 가져온다.

```sql
SELECT
    employee_id,
    hire_date,
    salary,
    LAG(salary) OVER (
        ORDER BY hire_date
    ) AS previous_salary
FROM employees;
```

이전 행과 현재 행의 차이도 계산할 수 있다. 다음은 바로 앞에 입사한 직원과의 급여 차이를 구하는 예다.

```sql
SELECT
    employee_id,
    hire_date,
    salary,
    salary - LAG(salary) OVER (
        ORDER BY hire_date
    ) AS salary_difference
FROM employees;
```

`LEAD()`는 다음 행의 값을 가져온다.

```sql
SELECT
    employee_id,
    hire_date,
    salary,
    LEAD(salary) OVER (
        ORDER BY hire_date
    ) AS next_salary
FROM employees;
```

`LAG`와 `LEAD`는 다음과 같은 시계열 분석에 활용할 수 있다.

* 전월 대비 매출
* 전일 대비 접속자 수
* 이전 주문과의 시간 차이
* 다음 일정까지 남은 시간
* 이전 순위와 현재 순위 비교

### 누적 합계

집계 함수도 `OVER`와 함께 사용하면 윈도우 함수가 된다.

```sql
SELECT
    employee_id,
    hire_date,
    salary,
    SUM(salary) OVER (
        ORDER BY hire_date
        ROWS BETWEEN UNBOUNDED PRECEDING
                 AND CURRENT ROW
    ) AS cumulative_salary
FROM employees;
```

첫 번째 행부터 현재 행까지 급여를 누적한다.

```text
salary | cumulative_salary
-------+------------------
3000   | 3000
4000   | 7000
5000   | 12000
6000   | 18000
```

`ROWS`를 적지 않고 다음처럼 작성하는 경우도 있다.

```sql
SUM(salary) OVER (
    ORDER BY hire_date
)
```

다만 이것은 위 쿼리를 줄여 쓴 것이 아니다. `ORDER BY`만 쓰면 기본 Window Frame이 `RANGE BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW`가 되어, `hire_date`가 같은 행이 한꺼번에 더해진다. 한 행씩 누적하려면 `ROWS`로 Window Frame을 직접 작성해야 한다.

### 이동 평균

현재 행과 주변 행을 범위로 지정하면 이동 평균을 계산할 수 있다.

```sql
SELECT
    employee_id,
    hire_date,
    salary,
    AVG(salary) OVER (
        ORDER BY hire_date
        ROWS BETWEEN 2 PRECEDING
                 AND CURRENT ROW
    ) AS moving_average
FROM employees;
```

현재 행과 이전 두 행, 총 세 행의 평균을 계산한다. 이동 평균은 데이터의 단기적인 변화보다 전체적인 흐름을 확인할 때 유용하다.

### FIRST_VALUE와 LAST_VALUE

`FIRST_VALUE()`는 윈도우 범위의 첫 번째 값을 가져온다.

```sql
SELECT
    employee_id,
    department_id,
    salary,
    FIRST_VALUE(salary) OVER (
        PARTITION BY department_id
        ORDER BY salary DESC
    ) AS department_highest_salary
FROM employees;
```

부서별 최고 급여를 각 직원 행에 표시한다.

`LAST_VALUE()`는 윈도우 범위에 주의해야 한다. 다음처럼 작성하면 `LAST_VALUE()`는 파티션의 마지막 값이 아니라 현재 행의 값을 반환한다.

```sql
LAST_VALUE(salary) OVER (
    PARTITION BY department_id
    ORDER BY salary DESC
)
```

`ORDER BY`만 쓰면 기본 Window Frame이 파티션의 첫 행부터 현재 행(정렬 값이 같은 행 포함)까지이기 때문이다. 파티션 전체의 마지막 값을 조회하려면 범위를 직접 지정한다.

```sql
LAST_VALUE(salary) OVER (
    PARTITION BY department_id
    ORDER BY salary DESC
    ROWS BETWEEN UNBOUNDED PRECEDING
             AND UNBOUNDED FOLLOWING
)
```

윈도우 함수를 사용할 때는 함수 이름뿐 아니라 계산 범위가 어디까지인지도 함께 확인해야 한다.

## 정리

어떤 기능을 쓸지는 결과에 어떤 행을 남기고 무엇을 붙일지로 정한다.

| 원하는 결과 | 먼저 고를 기능 |
| --- | --- |
| 그룹마다 한 행 | `GROUP BY`, 그룹에 조건을 걸 때는 `HAVING` |
| 다른 테이블의 컬럼을 붙인 행 | `INNER JOIN`, 짝이 없는 행도 필요하면 `LEFT JOIN` |
| 다른 테이블에 짝이 있거나 없는 행 | `EXISTS`, `NOT EXISTS` |
| 컬럼 구성이 같은 두 결과를 합친 행 | `UNION ALL`, 중복을 없애야 하면 `UNION` |
| 원래 행에 순위, 누적 값, 이전 값을 붙인 행 | 윈도우 함수 |

쿼리가 길어지면 CTE로 나누고, 같은 쿼리를 여러 곳에서 쓰면 VIEW로 만든다. 행 수가 예상과 다르면 JOIN 조건이 빠졌는지, 비교하는 컬럼에 NULL이 있는지부터 확인한다.

다음 글 [인덱스 몰아보기](/posts/database-index/)에서는 이런 쿼리가 필요한 행을 빠르게 찾도록 돕는 인덱스의 구조와 설계를 다룬다.
