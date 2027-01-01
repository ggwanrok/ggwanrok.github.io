---
title: "WAL과 장애 복구"
date: 2027-01-01T00:15:00+09:00
series: database
description: "커밋이 디스크에 남는 원리와 WAL, 체크포인트, 재시작할 때의 redo와 undo, PostgreSQL의 복구 과정."
---

`COMMIT`이 끝났다는 응답을 받은 직후 데이터베이스 서버가 꺼져도 이체한 결과는 남아 있어야 한다. 그런데 PostgreSQL에서 커밋 직후에 확인해 보면, 고친 페이지는 아직 메모리에만 있고 데이터 파일에는 쓰이지 않은 상태다. 데이터 파일에 없는 변경을 다시 켜진 데이터베이스는 어디에서 가져올까?

[트랜잭션과 직렬 가능성](/posts/transaction-serializability/)에서 커밋된 결과가 장애 뒤에도 남는 성질을 Durability라고 했다. 이 글에서는 그 성질을 지키는 방법을 다룬다. 커밋할 때 디스크에 무엇을 쓰는지 먼저 보고, WAL의 규칙과 체크포인트, 다시 켤 때 변경을 적용하고 되돌리는 순서로 이어 간다. 마지막으로 PostgreSQL을 강제로 종료하고 복구되는 과정을 확인한다.

## 커밋할 때 디스크에 쓰는 것

데이터베이스는 디스크의 데이터를 페이지 단위로 메모리에 올려 두고 고친다. PostgreSQL의 페이지는 8KB다. 커밋할 때마다 고친 페이지를 모두 데이터 파일에 쓰면 두 가지가 문제다.

- 몇 바이트를 고쳐도 8KB를 써야 하고, 고친 페이지가 파일 곳곳에 흩어져 있어 느리다.
- 여러 페이지를 쓰는 도중에 꺼지면 일부만 바뀐 상태로 남는다.

그래서 페이지는 나중에 쓰고, 무엇을 어떻게 바꿨는지 적은 기록을 먼저 파일 하나에 이어서 쓴다. 이 방식이 **WAL(Write-Ahead Logging)**이다.

![트랜잭션이 고친 내용이 메모리의 공유 버퍼와 WAL 버퍼에 남고, 커밋할 때 WAL 파일에 먼저 쓰이고 데이터 파일에는 나중에 쓰이는 구조](./images/wal-recovery-1.svg)

커밋이 기다리는 것은 WAL이 디스크에 기록되는 일뿐이다. 기록은 작고 파일 끝에 이어 쓰므로 빠르며, 동시에 커밋하는 트랜잭션이 많으면 [한 번의 디스크 쓰기로 여러 커밋을 함께 처리](https://www.postgresql.org/docs/17/wal-configuration.html)할 수 있다.

## WAL의 규칙

### 먼저 써야 하는 것

WAL이 제 역할을 하려면 쓰는 순서가 지켜져야 한다. 규칙은 두 가지다.

1. 고친 페이지를 데이터 파일에 쓰기 전에, 그 변경의 WAL이 먼저 디스크에 있어야 한다.
2. 커밋했다고 응답하기 전에, 그 트랜잭션의 WAL이 커밋 기록까지 디스크에 있어야 한다.

첫 번째를 어기면 데이터 파일에는 변경이 있는데 무엇이 바뀌었는지 알려 줄 기록이 없다. 되돌릴 수도 없고, 인덱스처럼 함께 바뀌어야 할 다른 페이지를 맞출 수도 없다. 두 번째를 어기면 성공했다고 응답한 변경을 잃는다.

운영체제에 파일 쓰기를 맡긴 것만으로는 디스크에 남았다고 볼 수 없다. 데이터가 운영체제의 메모리에만 있을 수 있기 때문이다. PostgreSQL은 `fsync` 같은 호출로 디스크에 기록될 때까지 기다린다. 이 동작을 끄는 `fsync = off`는 빨라지는 대신 전원이 꺼졌을 때 데이터베이스 전체가 망가질 수 있으므로, 잃어도 되는 임시 데이터베이스가 아니면 쓰지 않는다.

### LSN

WAL에 적힌 기록마다 위치를 나타내는 번호가 붙는다. 이 번호를 **LSN(Log Sequence Number)**이라고 하고, 뒤에 쓴 기록일수록 크다. 데이터 페이지에도 마지막으로 반영한 기록의 LSN을 적어 둔다.

두 번호를 비교하면 페이지에 어떤 변경까지 반영되었는지 알 수 있다. 페이지의 LSN이 기록의 LSN보다 작으면 아직 반영되지 않은 변경이고, 같거나 크면 이미 반영되었다. 복구하는 도중에 다시 꺼져도 같은 변경을 두 번 적용하지 않는 것은 이 비교 덕분이다.

## 체크포인트

WAL을 처음부터 모두 다시 적용하면 데이터베이스를 오래 쓸수록 복구가 길어지고, 파일도 계속 쌓인다. 그래서 주기적으로 고친 페이지를 데이터 파일에 모두 쓰고, 그 위치를 WAL에 남긴다. 이 지점이 **체크포인트(Checkpoint)**다. 복구는 마지막 체크포인트를 기준으로 시작하고, 그보다 오래된 WAL은 지우거나 다시 쓸 수 있다.

![체크포인트 전에 끝난 T1은 할 일이 없고, 그 뒤에 커밋한 T2와 T3은 다시 적용하며, 체크포인트 전에 시작해 장애 때까지 커밋하지 못한 T4는 되돌리는 시간 순서](./images/wal-recovery-2.svg)

T1의 변경은 이미 데이터 파일에 있다. T2와 T3은 커밋했지만 페이지가 쓰였는지 알 수 없으므로 WAL을 보고 다시 적용한다. T4는 커밋하지 못했으므로 변경이 없었던 것이 되어야 한다. 체크포인트는 커밋 여부를 가리지 않고 고친 페이지를 모두 쓰므로, T4의 변경도 데이터 파일에 들어가 있을 수 있다.

PostgreSQL은 [5분이 지나거나 WAL이 1GB에 가까워지면](https://www.postgresql.org/docs/17/wal-configuration.html) 체크포인트를 시작한다. `checkpoint_timeout`과 `max_wal_size`로 바꿀 수 있고, 간격에 따라 다음이 달라진다.

| 간격 | 복구 시간 | 평소 부담 |
| --- | --- | --- |
| 짧음 | 다시 적용할 양이 적어 짧음 | 페이지를 자주 쓰고 WAL의 양도 늘어남 |
| 김 | 길어짐 | 줄어듦 |

간격이 짧으면 WAL이 늘어나는 이유는 페이지 전체를 기록하는 동작에 있다. 8KB 페이지를 쓰는 도중에 전원이 꺼지면 앞부분은 새 내용이고 뒷부분은 옛 내용인 페이지가 남는다. 이런 페이지에는 변경만 다시 적용해도 바르게 돌아오지 않는다. 그래서 PostgreSQL은 [체크포인트 뒤에 처음 고치는 페이지](https://www.postgresql.org/docs/17/runtime-config-wal.html)를 통째로 WAL에 남기며, 이 기록을 Full Page Image(FPI)라고 한다.

## 재시작할 때의 복구 과정

### ARIES의 세 단계

커밋한 변경을 다시 적용하는 일을 redo, 커밋하지 못한 변경을 되돌리는 일을 undo라고 한다. 여러 데이터베이스의 복구 방식에 영향을 준 [ARIES](https://web.stanford.edu/class/cs345d-01/rl/aries.pdf)는 이 일을 세 단계로 나눈다.

![로그에서 분석은 체크포인트부터 끝까지, redo는 가장 오래된 RecLSN부터 끝까지 앞으로, undo는 끝에서 미완료 트랜잭션의 시작까지 거꾸로 진행하는 범위](./images/wal-recovery-3.svg)

각 단계에서 하는 일은 다음과 같다.

| 단계 | 하는 일 |
| --- | --- |
| 분석 | 체크포인트부터 읽어 끝나지 않은 트랜잭션과, 데이터 파일에 아직 쓰이지 않았을 수 있는 페이지를 찾음 |
| redo | 그 페이지들의 가장 오래된 변경(RecLSN)부터 모든 변경을 다시 적용 |
| undo | 앞 그림의 T4처럼 끝나지 않은 트랜잭션의 변경을 최신 것부터 거꾸로 되돌림 |

redo는 커밋하지 못한 트랜잭션의 변경까지 다시 적용한다. 되돌릴 것을 왜 적용하는지 이상해 보이지만, 장애가 난 순간의 상태를 그대로 만들어 놓으면 undo는 평소의 롤백과 같은 방법으로 처리할 수 있다. ARIES의 체크포인트는 고친 페이지를 모두 쓰지 않고 목록만 남기므로, redo의 시작점이 체크포인트보다 앞에 있을 수 있다.

undo로 되돌린 일도 로그에 남긴다. 복구하는 도중에 다시 꺼지면 어디까지 되돌렸는지 이 기록으로 알 수 있어, 이미 되돌린 변경을 또 되돌리지 않는다.

### PostgreSQL에 undo 단계가 없는 이유

PostgreSQL의 복구에는 redo만 있다. 행을 고칠 때 옛 값을 덮어쓰지 않고 새 버전을 따로 만들기 때문이다. 되돌릴 옛 값이 테이블에 그대로 남아 있으므로, 커밋하지 못한 트랜잭션이 만든 버전을 보이지 않게 하면 된다.

어떤 버전이 보이는지는 트랜잭션의 상태로 정한다. 버전마다 만든 트랜잭션 번호(`xmin`)와 지운 트랜잭션 번호(`xmax`)가 있고, 각 트랜잭션이 커밋했는지는 [`pg_xact`](https://www.postgresql.org/docs/17/transaction-id.html)에 따로 기록된다. 다시 켜진 뒤 커밋 기록이 없는 트랜잭션은 중단된 것으로 보므로, 그 트랜잭션이 만든 버전은 읽지 않고 지운 버전은 계속 읽는다. 버전으로 읽을 값을 고르는 방법은 [MVCC, Snapshot Isolation, 낙관적 잠금](/posts/mvcc-snapshot-isolation/)에서 다뤘다.

두 방식은 롤백에 걸리는 시간과 평소에 할 일이 다르다.

| 방식 | 롤백 | 평소에 할 일 |
| --- | --- | --- |
| 제자리에서 고치고 옛 값을 undo 로그에 저장 | 옛 값을 다시 써야 하므로 긴 트랜잭션일수록 오래 걸림 | 필요 없어진 undo 로그를 정리 |
| 새 버전을 추가(PostgreSQL) | 상태만 기록하므로 바로 끝남 | 테이블에 남은 버전을 `VACUUM`으로 정리 |

## 강제 종료하고 복구 확인하기

### 커밋한 변경과 커밋하지 않은 변경 만들기

PostgreSQL 17 컨테이너를 만들고, 계좌 두 개를 넣은 뒤 체크포인트를 실행한다.

```bash
docker run -d --name wal-test -e POSTGRES_HOST_AUTH_METHOD=trust postgres:17
until docker exec wal-test pg_isready -q -h 127.0.0.1; do sleep 1; done
docker exec -it wal-test psql -U postgres
```

버퍼의 상태를 보기 위해 `pg_buffercache` 확장도 설치한다.

```sql
CREATE EXTENSION pg_buffercache;
CREATE TABLE accounts (id int PRIMARY KEY, balance int NOT NULL);
INSERT INTO accounts VALUES (1, 1000), (2, 1000);
CHECKPOINT;
```

300을 이체하고 커밋한 직후 버퍼와 WAL의 위치를 확인한다.

```sql
BEGIN;
UPDATE accounts SET balance = balance - 300 WHERE id = 1;
UPDATE accounts SET balance = balance + 300 WHERE id = 2;
COMMIT;

SELECT relblocknumber, isdirty
FROM pg_buffercache
WHERE relfilenode = pg_relation_filenode('accounts') AND relforknumber = 0;

SELECT redo_lsn, pg_current_wal_flush_lsn() AS flush_lsn FROM pg_control_checkpoint();
```

두 조회의 결과는 다음과 같다.

```console
 relblocknumber | isdirty
----------------+---------
              0 | t
(1 row)

 redo_lsn  | flush_lsn
-----------+-----------
 0/1553478 | 0/1553680
(1 row)
```

`isdirty`가 `t`이므로 커밋한 변경은 아직 데이터 파일에 없다. 복구를 시작할 위치인 `redo_lsn` 뒤로 `flush_lsn`까지의 WAL이 디스크에 있을 뿐이다.

다른 터미널에서 트랜잭션을 하나 더 시작하고, 1번 계좌를 0으로 바꾼 뒤 커밋하지 않고 둔다.

```sql
BEGIN;
UPDATE accounts SET balance = 0 WHERE id = 1;
```

### WAL에 남은 기록 보기

`pg_waldump`는 WAL 파일의 내용을 사람이 읽을 수 있게 출력한다. 테이블 변경과 트랜잭션 기록만 골라 본다.

```bash
docker exec wal-test pg_waldump -p /var/lib/postgresql/data/pg_wal -s 0/1553478 -r Heap -r Transaction
```

출력은 WAL의 끝에 닿았다는 `invalid record length` 오류로 끝난다. 필요한 열만 옮기면 다음과 같다.

| LSN | 트랜잭션 | 기록 | 크기 |
| --- | ---: | --- | ---: |
| 0/01553548 | 742 | `HOT_UPDATE`, 페이지 전체 포함(`FPW`) | 197바이트 |
| 0/01553610 | 742 | `HOT_UPDATE` | 72바이트 |
| 0/01553658 | 742 | `COMMIT` | 34바이트 |
| 0/01557390 | 743 | `HOT_UPDATE` | 72바이트 |

이체 한 번에 남은 기록은 모두 303바이트로 8KB 페이지 하나보다 훨씬 작다. 첫 번째 기록만 큰 것은 체크포인트 뒤에 처음 고친 페이지를 통째로 담았기 때문이고, 페이지의 빈 부분은 빼고 저장한다. `HOT_UPDATE`는 같은 페이지에 새 버전을 넣어 [인덱스를 고치지 않은 수정](/posts/database-index/)이다. 커밋하지 않은 743번의 변경도 WAL에 있지만 커밋 기록은 없다.

### 강제로 종료한 뒤 다시 켜기

`docker kill`은 정리할 시간을 주지 않고 프로세스를 끝낸다. 다시 켠 뒤 로그를 확인한다.

```console
$ docker kill wal-test
$ docker start wal-test
$ docker logs wal-test 2>&1 | grep -A 4 interrupted
2026-12-31 15:05:55.121 UTC [29] LOG:  database system was interrupted; last known up at 2026-12-31 15:05:48 UTC
2026-12-31 15:05:55.148 UTC [29] LOG:  database system was not properly shut down; automatic recovery in progress
2026-12-31 15:05:55.148 UTC [29] LOG:  redo starts at 0/1553478
2026-12-31 15:05:55.148 UTC [29] LOG:  invalid record length at 0/15573D8: expected at least 24, got 0
2026-12-31 15:05:55.148 UTC [29] LOG:  redo done at 0/1557390 system usage: CPU: user: 0.00 s, system: 0.00 s, elapsed: 0.00 s
```

복구는 앞에서 본 `redo_lsn`에서 시작해 743번 트랜잭션의 변경까지 적용하고 끝났다. `invalid record length`는 앞의 `pg_waldump`와 같이 더 읽을 기록이 없다는 뜻이다. 이제 계좌를 조회한다.

```console
$ docker exec wal-test psql -U postgres -c "SELECT id, balance, xmin, xmax FROM accounts ORDER BY id"
 id | balance | xmin | xmax
----+---------+------+------
  1 |     700 |  742 |  743
  2 |    1300 |  742 |    0
(2 rows)
$ docker exec wal-test psql -U postgres -c "SELECT pg_xact_status('743')"
 pg_xact_status
----------------
 aborted
(1 row)
```

이체한 결과인 700과 1,300이 남았고, 1번 계좌를 0으로 바꾼 변경은 보이지 않는다. 1번 행의 `xmax`에 743이 남아 있으므로 743번의 변경도 다시 적용되었다. 다만 이 트랜잭션이 중단된 것으로 처리되어, 1번 행은 지워지지 않은 행으로 읽힌다.

`docker kill`은 프로세스만 끝내므로 운영체제의 메모리에 있던 파일 내용은 그대로 남는다. 전원이 꺼지는 경우까지 지켜 주는 것은 커밋할 때 기다리는 `fsync`다.

## 커밋이 기다리는 시간 줄이기

작은 트랜잭션에서는 WAL이 디스크에 기록되기를 기다리는 시간이 실행 시간의 큰 부분을 차지한다. `synchronous_commit`을 `off`로 바꾸면 기다리지 않고 바로 응답하고, WAL은 잠시 뒤에 한꺼번에 쓴다. 그 사이에 서버가 꺼지면 성공했다고 응답한 커밋을 잃는다.

한 연결에서 한 건씩 커밋하는 `INSERT`를 약 5초 동안 반복하다가 PostgreSQL을 강제로 종료하면, 클라이언트가 받은 성공 응답의 수와 복구된 행의 수는 다음과 같다.

| `synchronous_commit` | 성공 응답 | 복구된 행 | 잃은 행 |
| --- | ---: | ---: | ---: |
| `on` | 41,012 | 41,012 | 0 |
| `off` | 81,488 | 79,107 | 2,381 |

기다리지 않으면 같은 시간에 두 배쯤 커밋하지만, 그중 2,381건은 성공했다고 응답하고도 남지 않았다. 잃는 것은 꺼지기 직전에 커밋한 것들이고, 데이터가 서로 어긋나지는 않는다. 앞의 커밋을 잃고 뒤의 커밋만 남는 일은 없다. 이 점이 데이터베이스가 망가질 수 있는 `fsync = off`와 다르다. [잃을 수 있는 시간은 최대 `wal_writer_delay`의 세 배](https://www.postgresql.org/docs/17/wal-async-commit.html)이고 기본값으로 계산하면 0.6초다.

이 설정은 트랜잭션마다 바꿀 수 있다. 데이터베이스 전체는 `on`으로 두고, 잃어도 되는 기록을 넣는 트랜잭션에만 적용한다.

```sql
BEGIN;
SET LOCAL synchronous_commit = off;
INSERT INTO page_views (path) VALUES ('/posts/wal-recovery/');
COMMIT;
```

## 정리

커밋한 변경은 데이터 파일이 아니라 WAL에서 되살아난다. 데이터 파일은 언제든 뒤처져 있을 수 있고, WAL이 디스크에 남아 있으면 마지막 체크포인트부터 다시 만들 수 있다. 관련 설정은 잃어도 되는 것이 무엇인지에 따라 정한다.

- 결제나 재고처럼 응답한 결과를 잃으면 안 되는 데이터는 `synchronous_commit`을 `on`으로 둔다.
- 조회 기록이나 수집 로그처럼 꺼지기 직전의 기록을 잃어도 되는 데이터는 그 트랜잭션에만 `off`를 쓴다.
- 복구가 너무 오래 걸리면 체크포인트 간격을 줄이고, 평소에 쓰기가 몰려 느리면 늘린다.
- `fsync`와 `full_page_writes`는 성능 때문에 끄지 않는다.

WAL은 서버가 꺼졌을 때를 위한 것이고 디스크가 고장 나면 함께 사라진다. 그 경우에는 다른 곳에 둔 [백업과 보관한 WAL](https://www.postgresql.org/docs/17/continuous-archiving.html)이 있어야 한다.

쿼리 하나가 WAL을 얼마나 만드는지는 [EXPLAIN 읽는 법](/posts/postgresql-query-plan/)의 `WAL` 옵션으로 볼 수 있고, 여러 SQL로 이루어진 로직을 데이터베이스 안에 두는 방법은 다음 글 [PostgreSQL PL/pgSQL 정리](/posts/plpgsql/)에서 다룬다.
