---
title: "데이터베이스에서 행 단위로 권한 나누기"
date: 2027-01-01T00:03:00+09:00
series: solvesync
description: "브라우저가 데이터베이스에 바로 접속하는 구조에서 행 단위 보안, 컬럼 권한, security definer 함수로 읽기와 쓰기의 권한을 나누는 방법."
---

SolveSync의 채팅과 스터디 라운지는 서버를 거치지 않고 브라우저에서 Supabase의 데이터베이스를 바로 조회한다. 브라우저에서 실행하는 조회는 사용자가 개발자 도구로 얼마든지 바꿀 수 있다. 화면의 코드가 `where user_id = 내 아이디`로 조회하더라도, 조건을 지우고 다시 보내면 다른 사람의 기록까지 요청할 수 있다.

이런 구조에서는 요청을 보낸 쪽이 아니라 데이터베이스가 권한을 확인해야 한다. 이 글에서는 볼 수 있는 행과 컬럼을 나누고, 여러 행을 함께 바꾸는 작업은 정해진 함수로만 실행하게 만든다. 정책이 자기 자신을 다시 부르는 문제와 권한을 확인하는 방법도 다룬다.

## 요청이 데이터베이스에 닿기까지

브라우저는 로그인할 때 받은 토큰을 담아 Supabase의 Data API를 호출한다. Data API는 토큰을 확인한 뒤 데이터베이스의 역할(Role)을 바꿔 쿼리를 실행한다.

| 역할 | 사용하는 때 |
| --- | --- |
| `anon` | 로그인하지 않은 요청 |
| `authenticated` | 로그인한 사용자의 요청 |
| `service_role` | 서버가 비밀 키로 보내는 요청. 행 단위 보안을 적용받지 않음 |

로그인한 사용자는 모두 같은 `authenticated` 역할을 사용한다. 누가 요청했는지는 토큰에 들어 있는 사용자 아이디를 돌려주는 `auth.uid()`로 구분한다.

![로그인한 사용자의 조회는 테이블과 컬럼의 권한, 행 정책을 차례로 통과해 테이블에 닿고, 여러 행을 바꾸는 작업은 함수의 실행 권한과 함수 안의 검사를 통과해 테이블에 닿는 구조](./images/solvesync-3-rls-1.svg)

조회는 테이블과 컬럼의 권한을 확인한 뒤 행 정책으로 걸러진다. 친구를 삭제하거나 스터디에 참여하는 작업은 테이블을 직접 바꾸지 못하게 막고 함수로만 실행한다.

## 볼 수 있는 행 나누기

### 본인의 행만 보여 주기

PostgreSQL의 [행 단위 보안](https://www.postgresql.org/docs/current/ddl-rowsecurity.html)(Row Level Security, RLS)을 켜면 정책(Policy)을 통과한 행만 조회된다. 풀이 기록은 본인의 것만 볼 수 있게 한다.

```sql
alter table public.solve_events enable row level security;

create policy solve_events_read_self on public.solve_events
  for select to authenticated
  using (user_id = (select auth.uid()));

grant select on public.solve_events to authenticated;
```

`using`에 적은 조건은 모든 조회에 자동으로 더해진다. 브라우저가 조건 없이 전체를 조회해도 본인의 행만 돌아온다. 오류가 나지 않고 다른 사람의 행이 없는 것처럼 보인다. RLS는 테이블마다 켜야 하며, 켜지 않은 테이블에서는 정책을 만들어도 적용되지 않는다.

`auth.uid()`를 `(select auth.uid())`로 감싸면 [행마다 부르지 않고 쿼리마다 한 번만](https://supabase.com/docs/guides/database/postgres/row-level-security) 실행된다. 쿼리를 실행하는 동안 사용자가 바뀌지 않으므로 결과는 같다.

RLS를 켠 테이블에서는 정책이 없는 작업을 할 수 없다. 행을 추가하면 오류가 나고, 수정과 삭제는 대상이 없는 것으로 처리되어 아무 행도 바뀌지 않는다. 여기에는 `select` 정책만 있으므로 사용자는 풀이를 직접 추가할 수 없다. 풀이는 [이전에 만든 수집 API](/posts/solvesync-1-retry-queue/)가 `service_role`로 저장한다.

### 추가하는 행 확인하기

라운지의 글은 그 스터디의 멤버만 읽고 쓸 수 있다. 이미 있는 행은 `using`으로 고르고, 새로 넣을 행은 `with check`로 검사한다.

```sql
create policy study_comments_read_members on public.study_comments
  for select to authenticated
  using (public.is_study_member(study_id));

create policy study_comments_create_members on public.study_comments
  for insert to authenticated
  with check (
    author_id = (select auth.uid())
    and public.is_study_member(study_id)
  );

grant select, insert on public.study_comments to authenticated;
```

`author_id`를 확인하지 않으면 멤버가 다른 사람의 이름으로 글을 쓸 수 있다. `is_study_member`는 요청한 사람이 스터디의 멤버인지 확인하는 함수다. 조건을 정책마다 적지 않고 함수로 모아 두면 멤버를 판단하는 기준이 바뀌어도 한 곳만 고친다. 이런 함수를 만드는 방법은 채팅방의 정책을 다룰 때 살펴본다.

## 볼 수 있는 컬럼 나누기

스터디룸의 목록은 로그인한 사용자라면 누구나 볼 수 있어야 한다. 하지만 비공개 방의 비밀번호 해시도 같은 테이블에 들어 있다. RLS는 행을 통째로 보여 주거나 숨기므로 컬럼 하나만 가릴 수 없다.

컬럼은 `grant`로 나눈다. 테이블 전체의 권한을 거둔 뒤 보여 줄 컬럼만 다시 준다.

```sql
create policy study_rooms_read_authenticated on public.study_rooms
  for select to authenticated using (true);

revoke all on public.study_rooms from authenticated;
grant select (id, owner_id, name, description, is_private, goal_count)
  on public.study_rooms to authenticated;
```

`revoke`를 먼저 하지 않으면 효과가 없다. 테이블 전체의 `select` 권한이 남아 있으면 모든 컬럼을 볼 수 있기 때문이다. 권한이 없는 컬럼을 조회하면 행이 숨겨지는 대신 오류가 난다.

```console
app=> select name, is_private from study_rooms;
    name     | is_private
-------------+------------
 알고리즘 방 | t
(1 row)

app=> select name, password_hash from study_rooms;
ERROR:  permission denied for table study_rooms
```

`select *`도 모든 컬럼을 조회하므로 같은 오류가 난다. 필요한 컬럼의 이름을 적어야 한다. 나중에 테이블에 컬럼을 추가하면 권한을 따로 주기 전까지 보이지 않으므로, 실수로 공개되는 일도 줄어든다.

수정할 수 있는 컬럼도 같은 방법으로 나눈다. 프로필은 로그인한 사용자가 모두 볼 수 있지만 본인만 고칠 수 있고, 그중에서도 별명과 소개, 사진처럼 정해 둔 컬럼만 바꿀 수 있다. 아이디는 중복과 형식을 검사하는 함수로만 정한다.

```sql
create policy profiles_read_authenticated on public.profiles
  for select to authenticated using (true);

create policy profiles_update_self on public.profiles
  for update to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

revoke all on public.profiles from authenticated;
grant select on public.profiles to authenticated;
grant update (nickname, bio, avatar_url) on public.profiles to authenticated;
```

## 여러 행은 함수로 바꾸기

### 정책만으로 부족한 작업

친구 관계는 두 행으로 저장한다. A와 B가 친구면 A의 목록에 B가, B의 목록에 A가 한 행씩 있다. 친구를 삭제하려면 상대의 행도 지워야 하는데, 정책으로 이를 허용하면 상대의 목록을 마음대로 바꿀 수 있게 된다.

비공개 방에 참여할 때도 비슷하다. 비밀번호가 맞는지 확인하려면 해시를 읽어야 하지만, 앞에서 사용자가 해시를 읽지 못하게 막았다.

이런 작업은 함수로 만들고 [`security definer`](https://www.postgresql.org/docs/current/sql-createfunction.html#SQL-CREATEFUNCTION-SECURITY)를 붙인다. 이 함수는 부른 사람이 아니라 함수를 소유한 사람의 권한으로 실행되므로, 사용자에게 테이블의 권한을 주지 않고도 정해진 작업만 허용할 수 있다.

```sql
create function public.remove_friend(target_user uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := auth.uid();
  removed_rows integer;
begin
  if current_user_id is null then
    raise exception '로그인이 필요해요.' using errcode = '42501';
  end if;

  delete from public.friendships
  where (user_id = current_user_id and friend_id = target_user)
     or (user_id = target_user and friend_id = current_user_id);
  get diagnostics removed_rows = row_count;
  return removed_rows > 0;
end;
$$;
```

### 함수 안에서 확인할 것

함수 안에서는 RLS가 적용되지 않는다. 테이블의 소유자는 정책을 거치지 않기 때문이다. 그래서 막아야 할 조건을 함수가 직접 확인해야 한다.

- 누가 요청했는지는 `auth.uid()`로 확인한다. 사용자 아이디를 매개변수로 받으면 다른 사람의 아이디를 넣어 부를 수 있다.
- `set search_path = ''`로 이름을 찾을 스키마를 비우고, 테이블의 이름에 `public.`을 붙인다. 그러지 않으면 다른 스키마에 만든 같은 이름의 테이블이 사용될 수 있다.

실행 권한도 따로 정한다. PostgreSQL은 [새 함수의 실행 권한을 모든 역할에게 준다](https://www.postgresql.org/docs/current/sql-createfunction.html#SQL-CREATEFUNCTION-SECURITY). Supabase는 기본 설정에서 `anon`에게도 권한을 따로 주므로 [둘을 함께 거둔 뒤](https://supabase.com/docs/guides/database/functions) 로그인한 사용자에게만 다시 준다.

```sql
revoke execute on function public.remove_friend(uuid) from public, anon;
grant execute on function public.remove_friend(uuid) to authenticated;
```

PL/pgSQL로 함수를 작성하는 방법은 [PostgreSQL PL/pgSQL 정리](/posts/plpgsql/)에서 다뤘다.

## 정책이 자기 자신을 부를 때

채팅방의 멤버 목록은 그 방의 멤버에게만 보여야 한다. 요청한 사람이 멤버인지 확인하려면 멤버 테이블을 조회해야 하므로, 정책을 다음과 같이 작성하기 쉽다.

```sql
create policy "chat members are visible to room members" on public.chat_members
  for select to authenticated
  using (
    exists (
      select 1 from public.chat_members me
      where me.room_id = chat_members.room_id and me.user_id = auth.uid()
    )
  );
```

이 정책이 있는 테이블을 조회하면 오류가 난다.

```console
app=> select user_id from chat_members;
ERROR:  infinite recursion detected in policy for relation "chat_members"
```

`chat_members`를 조회하면 정책이 실행되고, 정책 안에서 `chat_members`를 조회하므로 다시 정책이 실행된다.

![정책에서 같은 테이블을 조회하면 정책이 다시 실행되어 끝나지 않고, security definer 함수로 조회하면 정책을 거치지 않아 한 번에 끝나는 비교](./images/solvesync-3-rls-2.svg)

멤버인지 확인하는 부분을 `security definer` 함수로 옮기면 함수 안의 조회에는 정책이 적용되지 않아 반복이 끊긴다. 앞의 정책을 지우고 다음과 같이 바꾼다.

```sql
create function public.is_chat_member(target_room_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.chat_members
    where room_id = target_room_id
      and user_id = auth.uid()
      and left_at is null
  );
$$;

revoke execute on function public.is_chat_member(uuid) from public, anon;
grant execute on function public.is_chat_member(uuid) to authenticated;

drop policy "chat members are visible to room members" on public.chat_members;
create policy "chat members are visible to room members" on public.chat_members
  for select to authenticated
  using (public.is_chat_member(room_id));

grant select on public.chat_members to authenticated;
```

`left_at`은 방을 나간 시각이다. 나간 사람은 멤버로 보지 않으므로 목록과 대화를 더 볼 수 없다. 함수는 요청한 사람이 멤버인지만 알려 주고 다른 사람의 정보는 돌려주지 않는다. 메시지와 방의 정책에서도 같은 함수를 사용하므로 멤버를 판단하는 기준이 한곳에 모인다.

## 서버만 사용하는 테이블 닫기

푸시 구독 정보나 발송 기록처럼 브라우저가 직접 볼 필요가 없는 테이블은 권한을 모두 거두고 `service_role`에만 준다.

```sql
alter table public.push_subscriptions enable row level security;
revoke all on public.push_subscriptions from public, anon, authenticated;
grant all on public.push_subscriptions to service_role;
```

RLS도 켜 두면 나중에 실수로 권한을 주더라도 정책이 없어 행이 보이지 않는다. `service_role`로 접속하는 비밀 키는 RLS를 적용받지 않으므로 서버의 환경 변수에만 저장하고 브라우저로 보내지 않는다.

## 권한 확인하기

Supabase의 SQL 편집기는 정책을 적용받지 않는 역할로 실행되므로, 그대로 조회하면 모든 행이 보인다. 트랜잭션 안에서 역할과 사용자 아이디를 바꾸면 로그인한 사용자가 보는 결과를 확인할 수 있다.

```sql
begin;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "<사용자 아이디>"}', true);
select count(*) from public.solve_events;
rollback;
```

사용자 아이디를 바꿔 실행했을 때 개수가 달라져야 한다. 빠뜨린 곳은 시스템 카탈로그에서 찾는다. 첫 번째 쿼리는 RLS를 켜지 않은 테이블을, 두 번째 쿼리는 로그인하지 않아도 실행할 수 있는 함수를 보여 준다.

```sql
select relname from pg_class
where relnamespace = 'public'::regnamespace and relkind = 'r' and not relrowsecurity;

select proname from pg_proc
where pronamespace = 'public'::regnamespace and has_function_privilege('anon', oid, 'execute');
```

첫 번째 결과에 나온 테이블은 RLS를 켜고, 두 번째 결과에 의도하지 않은 함수가 있으면 실행 권한을 거둔다.

## 정리

브라우저가 데이터베이스에 바로 접속하면 화면의 코드는 권한을 지켜 주지 못한다. 무엇을 나눌지에 따라 사용하는 방법이 다르다.

| 나누려는 것 | 방법 | 막혔을 때 |
| --- | --- | --- |
| 볼 수 있는 행 | RLS의 `using` | 행이 없는 것처럼 보임 |
| 추가하거나 바꾼 뒤의 행 | RLS의 `with check` | 오류 |
| 보거나 바꿀 수 있는 컬럼 | 컬럼 단위 `grant` | 오류 |
| 다른 사람의 행까지 바꾸는 작업 | `security definer` 함수 | 함수가 직접 확인해 거절 |
| 서버만 사용하는 테이블 | `service_role`에만 권한 부여 | 오류 |

조건이 요청한 사람과 행의 값만으로 정해지면 정책으로 충분하다. 다른 테이블을 확인하거나 여러 행을 함께 바꿔야 하면 함수로 옮긴다. `security definer` 함수는 정책을 건너뛰므로, 사용자를 확인하는 코드와 실행 권한을 함께 작성해야 한다.

다음 글 [예약 알림을 두 번 보내지 않기](/posts/solvesync-4-scheduled-notification/)에서는 서버만 실행할 수 있는 함수로 매일 알림을 보낸다.
