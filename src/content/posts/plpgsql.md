---
title: "PostgreSQL PL/pgSQL 정리"
date: 2026-07-31T00:21:47.464+09:00
series: database
description: "Function, Procedure, Trigger의 차이와 성능, 보안, 객체를 고르는 기준."
---

주문을 만들 때 재고 확인, 재고 차감, 주문 저장처럼 여러 SQL을 한 번에 실행해야 하거나, 테이블이 바뀔 때마다 이력을 남기는 것처럼 같은 일을 해야 할 때가 있다. 이럴 때 데이터베이스 안에 로직을 둘 수 있고, PostgreSQL에서는 이 로직을 PL/pgSQL로 작성한다. 그런데 같은 로직도 함수, 프로시저, 트리거로 만들 수 있다. 무엇으로 만들어야 할까?

* **PL/pgSQL**: 함수·프로시저·트리거 함수의 내부 로직을 작성하는 언어
* **Function**: 값을 계산하거나 조회 결과를 반환
* **Procedure**: 여러 SQL을 하나의 업무 절차로 묶어 실행
* **Trigger**: 테이블 이벤트가 발생했을 때 자동 실행

이 글에서는 PL/pgSQL의 문법을 먼저 보고, 이 문법으로 함수, 프로시저, 트리거를 차례로 만든다. 이어서 성능과 보안에서 주의할 점과 객체를 고르는 기준을 다룬다. 앞의 [MVCC, Snapshot Isolation, 낙관적 잠금](/posts/mvcc-snapshot-isolation/)까지 다룬 트랜잭션과 잠금은 데이터베이스 안의 로직에도 그대로 적용된다.

## PL/pgSQL의 블록과 변수

PL/pgSQL은 일반 SQL에 다음 기능을 추가한 PostgreSQL의 절차형 언어다.

- 변수
- 조건문
- 반복문
- 예외 처리
- 동적 SQL

함수나 프로시저 본문의 기본 구조는 다음과 같다.

```sql
DECLARE
    v_total numeric := 0;
BEGIN
    -- 실제 실행 로직

EXCEPTION
    WHEN OTHERS THEN
        -- 오류 처리
        RAISE;
END;
```

### 블록 구조

블록은 네 구역으로 나뉜다.

| 구역          | 역할               |
| ----------- | ---------------- |
| `DECLARE`   | 지역 변수 선언, 생략 가능  |
| `BEGIN`     | 실행 로직 시작         |
| `EXCEPTION` | 발생한 오류 처리, 생략 가능 |
| `END`       | 블록 종료            |

매개변수는 `CREATE FUNCTION`이나 `CREATE PROCEDURE`에서 선언하고, 내부에서만 사용할 변수는 `DECLARE`에 선언한다.

### 조회 결과를 변수에 저장

조회한 값은 `INTO` 뒤에 적은 변수에 담는다.

```sql
SELECT total_amount
INTO v_total
FROM orders
WHERE order_id = p_order_id;
```

`SELECT INTO`는 조회 결과를 화면에 출력하는 것이 아니라 **PL/pgSQL 변수에 저장**한다. 결과가 0행이면 변수는 `NULL`이 되고, 여러 행이면 첫 행만 저장되며 오류가 나지 않는다.

결과가 정확히 한 행이어야 한다면 `INTO STRICT`를 사용한다.

```sql
SELECT *
INTO STRICT v_order
FROM orders
WHERE order_id = p_order_id;
```

* 결과가 0행이면 `NO_DATA_FOUND`
* 결과가 2행 이상이면 `TOO_MANY_ROWS`
* 정확히 1행이어야 정상 처리

### `%TYPE`과 `%ROWTYPE`

변수의 자료형은 테이블에서 가져올 수 있다.

```sql
v_price products.unit_price%TYPE;
v_order orders%ROWTYPE;
```

* `%TYPE`: 특정 컬럼과 같은 자료형
* `%ROWTYPE`: 테이블 한 행 전체와 같은 구조

테이블 컬럼 타입이 변경돼도 변수 타입을 일일이 수정할 필요가 줄어든다.

## 조건 처리와 오류 처리

### 조건문과 반복문

조건에 따라 다른 처리를 하려면 `IF`를 사용한다.

```sql
IF p_quantity <= 0 THEN
    RAISE EXCEPTION '수량은 1 이상이어야 합니다.';
ELSIF p_quantity >= 100 THEN
    ...
ELSE
    ...
END IF;
```

반복문은 `LOOP`, `WHILE`, `FOR` 등을 사용할 수 있다. 다만 여러 행에 같은 처리를 적용한다면 반복문보다 다음과 같은 **집합 기반 SQL**을 우선한다.

```sql
UPDATE products
SET unit_price = unit_price * 0.9
WHERE unit_price >= 70000;
```

반복문은 행마다 서로 다른 판단이나 순차 의존성이 있을 때 사용한다.

### `FOUND`와 `PERFORM`

`FOUND`는 직전에 실행한 SQL이 행을 처리했는지 확인한다. 동적 SQL을 실행하는 `EXECUTE`는 `FOUND`를 바꾸지 않는다.

```sql
UPDATE products
SET stock_qty = stock_qty - p_quantity
WHERE product_id = p_product_id
  AND stock_qty >= p_quantity;

IF NOT FOUND THEN
    RAISE EXCEPTION '상품이 없거나 재고가 부족합니다.';
END IF;
```

`PERFORM`은 함수의 반환값이 필요하지 않고 실행만 필요할 때 사용한다.

```sql
PERFORM fn_reserve_stock(p_product_id, p_quantity);
```

### `RAISE`와 `EXCEPTION`

둘은 반드시 함께 사용할 필요가 없다.

```text
RAISE
→ 메시지나 오류를 발생시킴

EXCEPTION
→ 발생한 오류를 잡아 처리함
```

입력값이 잘못되었다면 `RAISE EXCEPTION`으로 직접 오류를 발생시킨다.

```sql
IF p_quantity <= 0 THEN
    RAISE EXCEPTION '수량 오류: %', p_quantity
        USING ERRCODE = '22003';
END IF;
```

`EXCEPTION`에서는 오류를 잡아 대체 처리를 할 수 있다.

```sql
BEGIN
    SELECT total_amount
    INTO STRICT v_total
    FROM orders
    WHERE order_id = p_order_id;

EXCEPTION
    WHEN NO_DATA_FOUND THEN
        v_total := 0;
END;
```

오류를 잡으면 그 블록 안에서 바꾼 데이터는 모두 되돌려진다. `EXCEPTION`이 있는 블록은 없는 블록보다 실행 비용이 크므로 필요한 곳에만 쓴다.

오류를 잡은 뒤 다시 전달할 수도 있다.

```sql
EXCEPTION
    WHEN OTHERS THEN
        RAISE NOTICE '처리 중 오류 발생';
        RAISE;
```

마지막의 인수 없는 `RAISE;`는 현재 잡은 원래 오류를 다시 외부로 전달한다.

## Function

함수는 주로 **값을 계산하거나 데이터를 조회해 결과를 반환**한다.

```sql
SELECT fn_name(...);
```

함수는 SQL 문 안에서 사용할 수 있다.

```sql
SELECT
    customer_name,
    fn_grade_discount_rate(customer_grade)
FROM customers;
```

### `RETURN` 문

함수 안에서 결과를 내보내는 방법은 세 가지다. `RETURN 값`은 값 하나를 반환하고 함수를 즉시 종료한다.

```sql
RETURN round(v_result, 2);
```

`RETURN QUERY`는 SELECT 결과 전체를 함수 결과에 추가한다.

```sql
RETURN QUERY
SELECT p.product_id, p.product_name, p.stock_qty
FROM products AS p
WHERE p.stock_qty < p_threshold;
```

`RETURN QUERY` 이후에도 다음 문장이 계속 실행된다.

`RETURN NEXT`는 현재 출력 변수에 담긴 값을 한 행으로 추가한다.

```sql
product_name := '키보드';
discount_percent := 10;
discounted_price := 80000;

RETURN NEXT;
```

세 가지를 비교하면 다음과 같다.

```text
RETURN 값
→ 결과 하나 반환 + 함수 종료

RETURN QUERY
→ SELECT 결과 전체 추가 + 함수 계속 실행

RETURN NEXT
→ 현재 행 하나 추가 + 함수 계속 실행
```

### 함수의 반환 형태

함수가 무엇을 반환하는지는 `RETURNS`로 선언한다. 단일 값을 반환하면 자료형을 적는다.

```sql
RETURNS numeric
RETURNS text
RETURNS jsonb
```

본문은 그 자료형의 값을 반환하며 끝난다.

```sql
RETURN v_result;
```

여러 행과 컬럼을 반환하면 `RETURNS TABLE`에 컬럼을 적는다.

```sql
CREATE FUNCTION fn_products_below_stock(p_threshold integer)
RETURNS TABLE (
    product_id bigint,
    product_name varchar,
    stock_qty integer
)
LANGUAGE plpgsql
AS $$
BEGIN
    RETURN QUERY
    SELECT p.product_id, p.product_name, p.stock_qty
    FROM products AS p
    WHERE p.stock_qty < p_threshold;
END;
$$;
```

`RETURNS TABLE`의 컬럼 이름은 함수 안에서 변수로도 쓰인다. 테이블 컬럼과 이름이 같을 때 별칭 없이 `product_id`라고 쓰면 `column reference "product_id" is ambiguous` 오류가 나므로, `p.product_id`처럼 테이블 별칭을 붙인다.

호출 결과는 일반 테이블처럼 사용할 수 있다.

```sql
SELECT *
FROM fn_products_below_stock(70);
```

### `LANGUAGE SQL`과 `LANGUAGE plpgsql`

`LANGUAGE SQL`은 한두 개의 단순한 SQL 문으로 끝날 때 적합하다.

```sql
CREATE FUNCTION fn_tax_amount(
    p_amount numeric,
    p_rate numeric
)
RETURNS numeric
LANGUAGE sql
AS $$
    SELECT round(p_amount * p_rate, 2);
$$;
```

`LANGUAGE plpgsql`은 다음 기능이 필요할 때 사용한다.

- 지역 변수
- `IF`, `CASE`
- 반복문
- 예외 처리
- 동적 SQL

가장 복잡한 언어를 쓰는 것이 아니라 **가장 단순하게 표현 가능한 언어를 선택**하는 것이 원칙이다.

### 함수 변동성

변동성은 옵티마이저에게 함수의 동작 특성을 알려주는 약속이다.

| 속성          | 의미                       | 예시              |
| ----------- | ------------------------ | --------------- |
| `IMMUTABLE` | 같은 입력이면 항상 같은 결과         | 세금·할인율 계산       |
| `STABLE`    | 하나의 SQL 문 안에서 결과가 안정적    | 테이블 조회 함수       |
| `VOLATILE`  | 호출마다 결과나 DB 상태가 달라질 수 있음 | DML, `random()` |

```text
순수 계산 → IMMUTABLE
테이블 조회 → STABLE
INSERT·UPDATE·DELETE → VOLATILE
```

기본값은 `VOLATILE`이며, 확실할 때만 더 강한 속성을 지정한다.

### `STRICT`

함수를 만들 때 다음 속성을 붙일 수 있다.

```sql
STRICT
```

인자 중 하나라도 `NULL`이면 함수 본문을 실행하지 않고 바로 `NULL`을 반환한다. 따라서 `NULL` 자체를 특별한 의미로 사용해야 하는 함수에는 `STRICT`를 붙이면 안 된다. 예를 들어 `fn_orders_by_status(NULL)`에서 `NULL`을 “전체 상태 조회”로 사용한다면 `STRICT`를 붙이지 않아야 한다.

### 함수 안의 DML

PostgreSQL 함수도 권한이 있다면 데이터를 변경할 수 있다. 다음은 앞의 재고 차감에 `RETURNING ... INTO`를 붙여 차감한 뒤의 재고를 변수에 저장하는 예다.

```sql
UPDATE products
SET stock_qty = stock_qty - p_quantity
WHERE product_id = p_product_id
  AND stock_qty >= p_quantity
RETURNING stock_qty
INTO v_remaining;
```

다만 `SELECT fn_reserve_stock(...)`이 실제 데이터를 변경한다는 부작용이 있으므로 이름과 문서에서 명확히 드러내야 한다.

## Procedure

프로시저는 **여러 SQL 문을 하나의 업무 절차로 묶는 객체**다.

```sql
CALL pr_name(...);
```

예를 들어 주문 생성 프로시저는 다음 작업을 순서대로 수행한다.

```text
입력값 검증
→ 고객 확인
→ 상품 확인 및 잠금
→ 재고 확인
→ 재고 차감
→ 주문 생성
→ 주문 상세 생성
→ 주문 번호 반환
```

### 매개변수

프로시저의 매개변수에는 값이 오가는 방향을 적는다.

| 종류      | 의미             |
| ------- | -------------- |
| `IN`    | 입력값            |
| `OUT`   | 처리 결과 출력       |
| `INOUT` | 입력받은 값을 수정해 출력 |

```sql
CREATE PROCEDURE pr_create_order(
    IN p_customer_id bigint,
    IN p_product_id bigint,
    IN p_quantity integer,
    INOUT p_order_id bigint
)
```

`p_order_id`는 호출할 때 입력되지만, 프로시저 내부에서 생성된 주문 번호로 변경되어 반환된다.

### 동시성 제어

재고 차감만 한다면 앞에서 본 조건부 `UPDATE` 한 문장으로 충분하다. `UPDATE`가 행을 잠그고, 기본 격리수준인 Read Committed에서는 다른 트랜잭션을 기다린 뒤 `WHERE` 조건을 다시 검사하기 때문이다. 같은 방식을 [이상 현상과 격리수준](/posts/isolation-and-concurrency/)의 원자적 갱신에서도 다룬다. 가격이나 판매 상태까지 먼저 조회해 판단한 뒤 변경한다면 조회할 때 행을 잠가야 한다.

```sql
SELECT *
INTO v_product
FROM products
WHERE product_id = p_product_id
FOR UPDATE;
```

이후 재고를 확인하고 차감한다.

```text
상품 행 잠금
→ 재고 확인
→ 재고 차감
→ 주문 생성
```

잠금 없이 조회한 뒤 나중에 수정하면 여러 트랜잭션이 같은 재고를 동시에 사용했다고 판단할 수 있다.

### UPSERT와 멱등성

같은 요청이나 배치가 다시 들어올 수 있다면 `INSERT`에 `ON CONFLICT`를 붙인다.

```sql
INSERT INTO customers(...)
VALUES (...)
ON CONFLICT (email_normalized)
DO UPDATE
SET customer_name = EXCLUDED.customer_name
RETURNING customer_id;
```

`UPSERT`를 사용하면 같은 요청이 반복돼도 중복 고객을 생성하지 않을 수 있다. 이때 `ON CONFLICT`에 적은 컬럼에는 `UNIQUE` 제약조건이나 고유 인덱스가 있어야 한다. 배치 작업에서는 배치 실행마다 정하는 고유한 값(`batch_key`)을 별도 테이블에 먼저 기록해 같은 배치가 다시 실행되는 것을 막을 수 있다. 같은 키로 다시 요청이 왔을 때는 다음처럼 처리한다.

```text
같은 키 + 같은 조건
→ 재실행하지 않고 기존 결과 반환

같은 키 + 다른 조건
→ 오류 처리
```

### 트랜잭션 경계

기본적으로 프로시저 내부에 `COMMIT`을 넣지 않고 호출자가 전체 트랜잭션을 관리한다.

```sql
BEGIN;

CALL pr_create_order(...);

COMMIT;
```

중간에 오류가 발생하면 `ROLLBACK;`으로 재고 차감, 주문 생성, 주문 상세 생성을 모두 취소할 수 있다.

> 업무의 원자성은 프로시저 자체가 아니라 프로시저를 감싸는 트랜잭션 경계에서 만들어진다.

함수와 달리 프로시저 내부에서는 `COMMIT`과 `ROLLBACK`을 쓸 수 있다. 다만 최상위 `CALL` 등 여러 조건을 만족할 때만 가능하므로 일반적인 업무 프로시저에서는 신중하게 사용한다.

## Trigger

트리거는 테이블에서 특정 이벤트가 발생했을 때 **트리거 함수를 자동 실행**한다.

```text
INSERT, UPDATE, DELETE, TRUNCATE
→ Trigger
→ Trigger Function 실행
```

트리거는 두 단계로 만든다.

1. RETURNS trigger인 함수 작성
2. CREATE TRIGGER로 이벤트와 함수 연결

### 트리거 함수

먼저 `RETURNS trigger`로 선언한 함수를 만든다.

```sql
CREATE FUNCTION fn_audit_orders()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    -- 변경 내용을 기록하는 로직
    RETURN NEW;
END;
$$;
```

함수를 만든 뒤 `CREATE TRIGGER`로 이벤트와 연결한다.

```sql
CREATE TRIGGER trg_audit_orders
AFTER INSERT OR UPDATE OR DELETE ON orders
FOR EACH ROW
EXECUTE FUNCTION fn_audit_orders();
```

`AFTER` 트리거의 반환값은 무시되므로 `DELETE`에서도 `RETURN NEW`로 끝낼 수 있다. 반면 행 단위 `BEFORE` 트리거가 NULL을 반환하면 그 행의 작업이 취소된다. `DELETE`에서는 `NEW`가 NULL이므로 `BEFORE DELETE` 트리거라면 `RETURN OLD`를 써야 한다.

트리거 함수에는 일반 매개변수 대신 PostgreSQL이 특별한 값을 제공한다.

| 값                 | 의미                           |
| ----------------- | ---------------------------- |
| `OLD`             | 변경 전 행 (행 단위 트리거)            |
| `NEW`             | 변경 후 행 (행 단위 트리거)            |
| `TG_OP`           | `INSERT`, `UPDATE`, `DELETE`, `TRUNCATE` |
| `TG_TABLE_NAME`   | 이벤트가 발생한 테이블                 |
| `TG_TABLE_SCHEMA` | 테이블의 스키마                     |

### 실행 시점

`BEFORE`는 원본 작업 전에 실행한다.

- 입력값 수정
- 유효성 검사
- 작업 차단

`AFTER`는 원본 작업이 성공한 뒤 실행한다.

- 감사 로그
- 이력 저장
- 연관 테이블 동기화

`INSTEAD OF`는 원래 작업 대신 트리거 로직을 실행한다. 테이블에는 쓸 수 없고 뷰에만 만들 수 있다.

### 실행 단위

`FOR EACH ROW`는 변경된 각 행마다 실행된다.

```sql
FOR EACH ROW
```

100행이 변경되면 트리거 함수도 최대 100번 호출된다.

`FOR EACH STATEMENT`는 SQL 문 한 번당 한 번 실행된다.

```sql
FOR EACH STATEMENT
```

대량 작업에서 행마다 다른 판단이 필요 없다면 Statement 트리거나 집합 기반 처리를 검토한다. 문장 단위 트리거에서는 `OLD`와 `NEW`가 모두 NULL이다. 바뀐 행이 필요하면 `AFTER` 트리거에 `REFERENCING OLD TABLE AS ... NEW TABLE AS ...`를 지정해 바뀐 행 전체를 테이블처럼 조회한다. `INSERT`에는 `NEW TABLE`만, `DELETE`에는 `OLD TABLE`만 지정할 수 있다.

`TRUNCATE`에는 문장 단위 트리거만 만들 수 있다. 따라서 행 단위 감사 트리거에는 `TRUNCATE`로 비운 내역이 남지 않는다.

### `OLD`와 `NEW`

행 단위 트리거에서 두 값은 다음과 같다.

| 작업     | OLD    | NEW    |
| ------ | ------ | ------ |
| INSERT | 없음     | 새 행    |
| UPDATE | 변경 전 행 | 변경 후 행 |
| DELETE | 삭제 전 행 | 없음     |

예를 들어 앞에서 만든 감사 함수의 본문은 다음처럼 채울 수 있다. `audit_log`에는 `operation`(text), `old_data`(jsonb), `new_data`(jsonb) 컬럼이 있다고 가정한다.

```sql
CREATE OR REPLACE FUNCTION fn_audit_orders()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    INSERT INTO audit_log(
        operation,
        old_data,
        new_data
    )
    VALUES (
        TG_OP,
        CASE WHEN TG_OP IN ('UPDATE', 'DELETE')
             THEN to_jsonb(OLD) END,
        CASE WHEN TG_OP IN ('INSERT', 'UPDATE')
             THEN to_jsonb(NEW) END
    );
    RETURN NEW;
END;
$$;
```

### 대표 사용 사례

트리거로 주문 감사 로그를 남기는 흐름은 다음과 같다.

```text
orders INSERT·UPDATE·DELETE
→ OLD·NEW를 JSONB로 변환
→ audit_log에 저장
```

주문 상세가 바뀔 때 주문 총액을 자동으로 동기화할 수도 있다.

```text
order_items INSERT·UPDATE·DELETE
→ 해당 주문의 line_amount 합계 계산
→ orders.total_amount 갱신
```

`UPDATE`로 주문 상세의 `order_id`가 바뀌었다면 이전 주문과 새 주문의 총액을 모두 다시 계산해야 한다.

## 성능과 보안

### 성능

루틴의 성능은 PL/pgSQL 문법보다 내부 SQL에서 대부분 결정된다.

- 반복문보다 집합 SQL 우선
- WHERE 컬럼을 불필요한 함수로 감싸지 않기
- 동적 SQL 최소화
- 핵심 SQL을 밖으로 꺼내 EXPLAIN ANALYZE 확인
- 변동성 속성 정확히 지정

### 보안

기본값은 호출자의 권한으로 실행하는 `SECURITY INVOKER`다.

```text
SECURITY INVOKER
→ 호출자 권한

SECURITY DEFINER
→ 함수 소유자 권한
```

`SECURITY DEFINER`를 사용할 때는 함수를 정의하면서 `search_path`도 고정해야 한다.

```sql
CREATE FUNCTION fn_name(...)
RETURNS ...
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, app, pg_temp
AS $$
    ...
$$;
```

`search_path`를 고정하면 함수가 객체를 찾는 스키마가 한정된다. 고정하지 않으면 다른 사용자가 만든 같은 이름의 테이블이나 함수가 먼저 잡혀, 함수 소유자의 권한으로 실행될 수 있다.

그리고 불필요한 PUBLIC 실행 권한을 제거하고 필요한 사용자에게만 `GRANT EXECUTE`를 제공한다. 브라우저가 데이터베이스에 바로 접속하는 구조에서 이 함수로 권한을 나누는 방법은 [데이터베이스에서 행 단위로 권한 나누기](/posts/solvesync-3-rls/)에서 다룬다.

## 정리

먼저 표의 아래 세 줄에 해당하는지 본다. 여기에 해당하면 루틴을 만들지 않는다. 나머지는 누가 언제 실행하는지로 갈린다. SQL이 값을 요구하면 함수, 호출하는 쪽이 절차를 시작하면 프로시저, 테이블이 바뀔 때 저절로 실행되어야 하면 트리거다.

| 질문                   | 선택                       |
| -------------------- | ------------------------ |
| SELECT 안에서 값이 필요한가?  | Function                 |
| 여러 SQL을 업무 흐름으로 묶는가? | Procedure                |
| 처리 중간에 커밋해야 하는가?    | Procedure                |
| 테이블 변경에 자동 반응해야 하는가? | Trigger                  |
| 단순 조회를 재사용하는가?       | View 검토                  |
| 한 문장 SQL로 충분한가?      | 별도 루틴 불필요                |
| 단순 무결성 규칙인가?         | CHECK·UNIQUE·NOT NULL 우선 |

다음 글 [pgvector로 살펴보는 RDBMS 벡터 검색](/posts/pgvector/)에서는 PostgreSQL에 벡터 컬럼을 추가해 의미가 비슷한 데이터를 찾는 방법을 다룬다.
