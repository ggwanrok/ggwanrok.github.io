---
title: "예약 알림을 두 번 보내지 않기"
date: 2027-01-01T00:04:00+09:00
series: solvesync
description: "예약 작업이 겹치거나 다시 실행되어도 알림을 한 번만 만들고, 한 실행만 가져가 보내며, 만료된 푸시 구독을 정리하는 방법."
---

SolveSync는 매일 저녁 스터디의 목표를 채우지 못한 멤버에게 "목표 마감까지 6시간 남았어요"라는 알림을 보낸다. 정해진 시각에 대상을 조회해 푸시를 보내면 되지만, 같은 작업이 두 번 실행되면 같은 알림도 두 번 간다. 예약 작업은 겹쳐 실행되거나 [같은 시각의 실행이 두 번 호출될 수 있다](https://vercel.com/docs/schedules/cron-jobs/manage-cron-jobs#cron-job-delivery-and-idempotency).

이 글에서는 알림을 만드는 일과 보내는 일을 나누고, 데이터베이스에서 각각 한 번만 처리되게 한다. 푸시를 보내지 못했을 때 어떻게 남겨 둘지와 만료된 푸시 구독을 정리하는 방법도 다룬다.

## 알림이 도착하기까지

예약 작업은 `vercel.json`에 적는다. 정해진 시각이 되면 Vercel이 서버의 주소를 `GET`으로 호출한다.

```json
{
  "crons": [
    { "path": "/api/cron/study-goal-reminders", "schedule": "0 9 * * *" },
    { "path": "/api/cron/study-goal-briefings", "schedule": "0 21 * * *" }
  ]
}
```

시각은 [UTC 기준](https://vercel.com/docs/schedules/cron-jobs)이므로 서울 시각에서 9시간을 뺀 값을 적는다. 무료 요금제에서는 분까지 맞춰 실행되지 않고 [적은 시각부터 한 시간 안에](https://vercel.com/docs/schedules/cron-jobs/usage-and-pricing) 시작된다.

| 작업 | 서울 시각 | 받는 사람 |
| --- | --- | --- |
| 마감 알림 | 매일 18시대 | 오늘 목표를 채우지 못한 멤버. 주간 스터디는 일요일에 이번 주 목표를 확인 |
| 결과 알림 | 매일 06시대 | 어제 목표를 채우지 못한 멤버. 주간 스터디는 월요일에 지난주 목표를 확인 |

호출을 받은 서버는 데이터베이스 함수로 보낼 알림을 가져온 뒤 푸시 서비스에 전달한다.

![Vercel Cron이 서버를 호출하면 데이터베이스 함수가 알림 행을 추가하고 보낼 행을 가져와 돌려주고, 서버가 푸시 서비스에 보낸 뒤 보낸 시각을 기록하는 순서](./images/solvesync-4-scheduled-notification-1.svg)

푸시 서비스는 브라우저 회사가 운영하는 서버로, 받은 메시지를 사용자의 브라우저에 전달한다.

예약 작업의 주소는 누구나 호출할 수 있으므로 비밀값을 확인한다. 환경 변수 `CRON_SECRET`을 설정하면 Vercel이 호출할 때 `Authorization` 헤더에 담아 보낸다.

```ts
const cronSecret = process.env.CRON_SECRET
if (!cronSecret || request.headers.get("authorization") !== `Bearer ${cronSecret}`) {
  return NextResponse.json({ error: "허용되지 않은 요청이에요." }, { status: 401 })
}
```

`!cronSecret`을 함께 확인하지 않으면 환경 변수를 빠뜨렸을 때 `Bearer undefined`를 보낸 요청이 통과한다.

## 알림을 행으로 저장하기

푸시를 바로 보내지 않고 알림을 먼저 테이블에 저장한다. 보낼 알림과 보낸 알림이 행으로 남아야, 작업이 다시 실행되었을 때 어디까지 처리했는지 알 수 있다.

```sql
create table public.study_notifications (
  id uuid primary key default gen_random_uuid(),
  study_id uuid not null references public.study_rooms(id) on delete cascade,
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  type text not null,
  title text not null,
  body text not null,
  url text not null,
  deduplication_key text not null unique,
  push_attempted_at timestamptz,
  pushed_at timestamptz,
  created_at timestamptz not null default now()
);
```

이 행은 앱 안의 알림함에도 그대로 표시된다. 푸시를 허용하지 않은 멤버도 알림함에서 같은 내용을 볼 수 있다.

두 시각이 알림의 상태를 나타낸다. 상태 컬럼을 따로 두지 않고, 언제 시도했는지까지 함께 기록한다.

![알림 행이 처음에는 두 시각이 모두 비어 있고, 가져가면 시도 시각이 기록되며, 보내면 보낸 시각이 기록되고 실패하면 시도 시각을 비워 처음 상태로 돌아가는 변화](./images/solvesync-4-scheduled-notification-2.svg)

## 같은 알림을 한 번만 만들기

### 중복을 판단하는 값

같은 알림인지 판단하려면 기준이 되는 값이 있어야 한다. 마감 알림은 스터디와 받는 사람, 목표 기간이 같으면 같은 알림이다. 세 값을 이어 `deduplication_key`를 만들고 유일 제약을 건다.

```sql
insert into public.study_notifications
  (study_id, recipient_id, type, title, body, url, deduplication_key)
select study_id, user_id, 'goal_reminder', room_name,
  '목표 마감까지 6시간 남았어요. 달성까지 ' || (goal_count - solved_count) || '문제 남았어요.',
  '/study/' || study_id,
  'goal-reminder:' || study_id || ':' || user_id || ':' || extract(epoch from period_start)::bigint
from candidate
where now() >= period_end - interval '6 hours'
  and now() < period_end
  and solved_count < goal_count
on conflict (deduplication_key) do nothing;
```

`candidate`는 멤버마다 이번 기간의 시작과 끝, 푼 문제 수를 계산한 결과다. 작업이 다시 실행되면 같은 키가 만들어지고, `on conflict do nothing`이 이미 있는 알림을 건너뛴다. 먼저 조회하고 없으면 추가하는 방법과 달리 두 실행이 동시에 시작해도 한 행만 남는다.

키에 실행한 시각을 넣으면 실행할 때마다 다른 키가 되어 중복을 막지 못한다. 실행이 아니라 알림의 내용을 구분하는 값을 넣어야 한다.

### 기간의 시작을 서울 시각으로 계산하기

데이터베이스의 시간대는 UTC라서 `date_trunc('day', now())`는 서울의 오전 9시를 하루의 시작으로 본다. 서울 시각으로 바꿔 자정을 구한 뒤 다시 되돌린다.

```sql
select date_trunc('day', now() at time zone 'Asia/Seoul') at time zone 'Asia/Seoul' as period_start;
```

첫 번째 `at time zone`은 서울의 날짜와 시각을 꺼내고, 두 번째는 그 값이 서울 시각이라고 알려 실제 시점으로 바꾼다. 주간 목표는 `'day'` 대신 `'week'`를 사용하며, 이때 한 주는 월요일에 시작한다.

## 한 실행만 가져가게 하기

알림이 한 행만 있어도 두 실행이 같은 행을 읽으면 푸시는 두 번 간다. 읽는 일과 가져갔다고 표시하는 일을 `update` 하나로 처리해, 먼저 실행한 쪽이 행을 선점하게 한다.

```sql
update public.study_notifications notification
set push_attempted_at = now()
where notification.type = 'goal_reminder'
  and notification.pushed_at is null
  and notification.created_at >= now() - interval '12 hours'
  and (notification.push_attempted_at is null
    or notification.push_attempted_at < now() - interval '30 minutes')
  and exists (
    select 1 from public.study_members member
    where member.study_id = notification.study_id
      and member.user_id = notification.recipient_id
      and member.notifications_enabled)
  and exists (
    select 1 from public.push_subscriptions subscription
    where subscription.user_id = notification.recipient_id)
returning notification.id, notification.recipient_id, notification.type,
  notification.title, notification.body, notification.url;
```

두 실행이 동시에 이 쿼리를 실행하면 나중에 온 쪽은 행의 잠금이 풀릴 때까지 기다린 뒤 [조건을 다시 확인](https://www.postgresql.org/docs/current/transaction-iso.html#XACT-READ-COMMITTED)한다. 그때는 `push_attempted_at`이 방금 기록되었으므로 조건에 맞지 않는다. `returning`은 바꾼 행만 돌려주므로 한 실행만 알림을 받는다.

조건에 들어 있는 시간은 다음 기준으로 정했다.

- 가져간 지 30분이 지나면 다른 실행이 가져갈 수 있다. 서버의 함수는 60초 안에 끝나도록 제한했으므로, 30분 동안 결과가 없으면 도중에 종료된 것이다.
- 만든 지 12시간이 지난 알림은 가져가지 않는다. 정해진 실행은 하루에 한 번이므로, 어제 보내지 못한 알림을 오늘 실행이 다시 보내지 않게 하는 값이다.

`exists`로 적은 두 조건은 푸시를 받을 수 있는 사람만 고른다. 스터디의 알림을 켰고 푸시 구독이 하나라도 있는 멤버의 알림만 가져가고, 나머지는 행으로 남아 알림함에만 표시된다.

알림을 추가하는 쿼리와 가져오는 쿼리는 데이터베이스 함수 `claim_study_notifications` 하나에 넣었다. 이 함수는 [서버만 실행할 수 있게](/posts/solvesync-3-rls/) `service_role`에만 권한을 준다.

여러 서버가 서로 다른 행을 나눠 가져가야 한다면 기다리지 않고 다음 행으로 넘어가는 `skip locked`가 어울린다. 이 방법은 [Redis Pub/Sub으로 여러 서버에 알림 보내기](/posts/realtime-2-redis-pubsub/)에서 다뤘다. 여기서는 한 실행이 대상을 모두 가져가면 되므로 `update`만으로 충분하다.

## 보내고 결과 기록하기

### 알림마다 결과 남기기

서버는 가져온 알림을 보내고 결과에 따라 두 시각 중 하나를 바꾼다.

```ts
let sent = 0
await Promise.all(notifications.map(async (notification) => {
  let result: Record<string, string | null> = { push_attempted_at: null }
  try {
    const { sentCount } = await deliverPushToUser(admin, notification.recipient_id, {
      title: notification.title,
      body: notification.body,
      url: notification.url,
      tag: `study-${notification.type}-${notification.id}`,
    })
    if (sentCount > 0) {
      result = { pushed_at: new Date().toISOString() }
      sent += 1
    }
  } catch (error) {
    console.error("알림 발송 실패", notification.id, error)
  }
  await admin.from("study_notifications").update(result).eq("id", notification.id)
}))
const claimed = notifications.length
return NextResponse.json({ phase, claimed, sent, failed: claimed - sent })
```

한 사람이 노트북과 휴대폰에서 모두 알림을 켰다면 구독도 두 개다. 한 곳이라도 도착했으면 보낸 것으로 기록한다. 모두 실패하면 `push_attempted_at`을 비워 다시 가져갈 수 있는 상태로 되돌린다. 응답에는 이번 실행이 가져간 알림과 보낸 알림, 보내지 못한 알림의 수를 담는다. `phase`는 마감 알림(`reminder`)과 결과 알림(`briefing`)을 구분하는 값이다.

### 두 번 도착해도 하나만 보이게 하기

푸시를 보낸 뒤 `pushed_at`을 기록하기 전에 서버가 종료되면, 30분이 지나 다시 실행되었을 때 같은 알림을 한 번 더 보낼 수 있다. 외부 서비스에 보내는 일과 데이터베이스에 기록하는 일은 하나로 묶을 수 없기 때문이다.

이때를 위해 알림의 ID로 만든 `tag`를 함께 보낸다. 같은 알림은 몇 번을 보내도 `tag`가 같다. 브라우저에서 푸시를 받는 서비스 워커는 이 값을 넣어 알림을 표시한다.

```js
self.addEventListener("push", (event) => {
  const { title, body, url, tag } = event.data.json()
  event.waitUntil(self.registration.showNotification(title, { body, tag, data: { url } }))
})
```

먼저 온 알림이 남아 있으면 브라우저는 [`tag`가 같은 알림](https://developer.mozilla.org/en-US/docs/Web/API/Notification/tag)을 새로 쌓지 않고 바꾸므로 화면에는 하나만 보인다.

## 보내지 못한 알림

실패한 알림은 12시간 안에 함수가 다시 호출되면 보낼 대상이 된다. 예약 작업이 두 번 호출되었거나 직접 다시 호출했을 때가 여기에 해당한다. 정해진 실행은 하루에 한 번이라, 다음 날의 실행에서는 12시간이 지나 대상에서 빠진다.

마감 알림은 마감이 지나면 쓸모가 없으므로 다음 날의 실행에서 빠져도 된다. 푸시를 받지 못한 멤버는 앱의 알림함에서 같은 내용을 확인한다.

같은 이유로 푸시를 보낼 때 유효 시간(TTL)을 6시간으로 정한다. 사용자의 기기가 꺼져 있으면 푸시 서비스가 메시지를 보관하는데, [유효 시간이 지나면 전달하지 않는다](https://www.rfc-editor.org/rfc/rfc8030.html#section-5.2). 18시 무렵에 보낸 마감 알림은 자정 무렵까지만 유효하므로, 다음 날 아침에 기기를 켰을 때 뒤늦게 도착하지 않는다.

## 만료된 구독 정리하기

브라우저에서 알림 권한을 거두거나 구독이 만료되면 저장해 둔 구독 정보로는 더 보낼 수 없다. 푸시 서비스는 이런 구독에 [`404`나 `410`으로 응답한다](https://web.dev/articles/push-notifications-web-push-protocol). 다시 보내도 결과가 같으므로 구독을 지운다.

```ts
export async function deliverPushToUser(admin: SupabaseClient, userId: string, payload: WebPushPayload) {
  const { data, error } = await admin
    .from("push_subscriptions")
    .select("endpoint,p256dh,auth")
    .eq("user_id", userId)
  if (error) throw new Error(`푸시 구독을 조회하지 못했어요: ${error.message}`)

  const expiredEndpoints: string[] = []
  let sentCount = 0
  await Promise.all(data.map(async (subscription) => {
    try {
      await sendWebPush(subscription, payload)
      sentCount += 1
    } catch (pushError) {
      if (isExpiredPushSubscriptionError(pushError)) expiredEndpoints.push(subscription.endpoint)
      else console.error("푸시 발송 실패", userId, pushError)
    }
  }))

  if (expiredEndpoints.length > 0) {
    try {
      const { error: deleteError } = await admin.from("push_subscriptions").delete().in("endpoint", expiredEndpoints)
      if (deleteError) throw deleteError
      await disableStudyNotificationsWithoutSubscriptions(admin, userId)
    } catch (cleanupError) {
      console.error("만료된 구독 정리 실패", userId, cleanupError)
    }
  }
  return { sentCount }
}
```

`sendWebPush`는 `web-push` 라이브러리로 메시지를 암호화해 보내고, `isExpiredPushSubscriptionError`는 응답이 `404`나 `410`인지 확인한다. 서버 오류나 시간 초과처럼 잠시 생긴 문제에서는 구독을 남겨 둔다.

구독을 정리하다 생긴 오류는 기록만 하고 밖으로 던지지 않는다. 휴대폰에는 이미 도착했는데 만료된 노트북 구독을 지우다 실패했다고 예외를 던지면, 보내지 못한 알림으로 처리되어 휴대폰에 한 번 더 가게 된다.

`disableStudyNotificationsWithoutSubscriptions`는 남은 구독이 하나도 없으면 스터디의 알림 설정을 끈다. 설정이 켜진 채로 남아 있으면 사용자는 알림이 올 것으로 생각하지만 받을 기기가 없다. 설정을 꺼 두면 화면에서 상태를 보고 다시 켤 수 있다.

## 두 번 실행해 확인하기

마감 알림은 마감까지 6시간이 남지 않았을 때만 만들어진다. 목표는 서울 시각 자정에 끝나므로, 18시부터 자정 사이에 같은 주소를 이어서 두 번 호출해 확인한다. 그날의 예약 작업이 이미 알림을 보냈다면 첫 번째 응답부터 `claimed`가 `0`이다.

```bash
$ curl -s -H "Authorization: Bearer $CRON_SECRET" https://app.example.com/api/cron/study-goal-reminders
$ curl -s -H "Authorization: Bearer $CRON_SECRET" https://app.example.com/api/cron/study-goal-reminders
```

대상이 세 명이고 모두 도착했다면 두 번째 실행은 가져갈 알림이 없다.

```console
{"phase":"reminder","claimed":3,"sent":3,"failed":0}
{"phase":"reminder","claimed":0,"sent":0,"failed":0}
```

두 번째 응답의 `claimed`가 `0`이 아니면 첫 번째 응답의 `failed`를 먼저 본다. 보내지 못한 알림은 다시 가져갈 수 있게 되돌리므로, 그 수만큼 나오는 것은 정상이다. `failed`가 `0`인데도 알림을 가져갔다면 키에 실행할 때마다 바뀌는 값이 들어 있는지 확인한다.

## 정리

예약 작업은 한 번만 실행된다고 믿지 않고, 여러 번 실행되어도 결과가 같게 만든다. 단계마다 중복을 막는 방법이 다르다.

| 단계 | 두 번 처리되는 이유 | 막는 방법 |
| --- | --- | --- |
| 알림 만들기 | 작업이 다시 실행됨 | 알림의 내용으로 만든 키와 유일 제약 |
| 알림 가져오기 | 두 실행이 같은 행을 읽음 | `update`와 `returning`으로 한 실행만 가져감 |
| 푸시 보내기 | 보낸 뒤 기록하기 전에 종료됨 | 같은 `tag`로 화면에 하나만 표시 |

앞의 두 단계는 데이터베이스가 막아 주지만 마지막 단계는 완전히 막을 수 없다. 알림처럼 한 번 더 도착해도 괜찮은 일이면 겹쳐 보이지 않게 하는 정도로 충분하고, 결제처럼 두 번 처리되면 안 되는 일이면 받는 쪽도 같은 키로 중복을 걸러야 한다.

보내지 못했을 때는 나중에 도착해도 쓸모가 있는지를 먼저 생각한다. 쓸모가 있으면 다시 보낼 시점을 정하고, 없으면 유효 시간을 정해 버리고 다른 곳에서 확인할 수 있게 한다. 반드시 도착해야 하는 기록을 다시 보내는 방법은 [크롬 확장의 기록이 사라지지 않게 재전송하기](/posts/solvesync-1-retry-queue/)에서 다뤘다.
