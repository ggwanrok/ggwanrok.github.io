---
title: "크롬 확장의 기록이 사라지지 않게 재전송하기"
date: 2027-01-01T00:01:00+09:00
series: solvesync
description: "크롬 확장에서 기록을 기기에 먼저 저장한 뒤 서버에 도착할 때까지 다시 보내고, 서버에서 같은 기록을 한 번만 저장하는 방법."
---

SolveSync는 프로그래머스와 백준에서 문제를 맞히면 크롬 확장이 정답 화면을 감지해 풀이를 기록하는 서비스다. 기록은 스터디의 목표와 랭킹, 알림에 사용된다. 확장은 정답 화면이 나타난 순간에만 풀이를 알 수 있어서, 그때 네트워크가 끊기거나 브라우저가 종료되면 풀이가 사라진다.

이 글에서는 풀이를 기기에 먼저 저장하고 서버에 도착할 때까지 다시 보내는 대기열을 만든다. 저장하는 순서와 실패를 나누는 기준, 다시 보내는 시점을 차례로 정하고, 같은 풀이가 두 번 도착해도 한 번만 저장되도록 서버를 맞춘다.

## 풀이가 서버에 도착하기까지

확장은 두 부분으로 나뉜다. 문제 화면에서 실행되는 content script는 정답을 감지해 풀이를 넘기고, 화면과 따로 실행되는 서비스 워커가 저장과 전송을 맡는다.

![content script가 풀이를 넘기면 서비스 워커가 대기열에 저장한 뒤 서버로 보내고, 응답을 받으면 대기열에서 지우며, 실패한 풀이는 1분마다 울리는 알람에 맞춰 다시 보내는 순서](./images/solvesync-1-retry-queue-1.svg)

크롬은 서비스 워커가 [30초 동안 할 일이 없으면 종료한다](https://developer.chrome.com/docs/extensions/develop/concepts/service-workers/lifecycle). 이때 변수에 담아 둔 값도 사라지므로 대기열은 `chrome.storage.local`에 저장한다. 여기에 저장한 값은 브라우저를 다시 켜도 남고 확장을 삭제할 때 지워진다.

## 먼저 저장하고 보내기

풀이를 받으면 바로 보내고 실패했을 때만 저장하는 방법을 먼저 떠올릴 수 있다. 하지만 응답을 기다리는 동안 브라우저가 종료되면 실패했을 때의 코드도 실행되지 않아 기록이 남지 않는다.

![보내고 실패하면 저장하는 방식은 전송 중에 브라우저가 종료되면 기록이 남지 않고, 저장한 뒤 보내는 방식은 같은 때 종료되어도 기기에 기록이 남는 비교](./images/solvesync-1-retry-queue-2.svg)

순서를 바꿔 먼저 저장하면, 그 뒤에는 언제 종료되어도 풀이가 기기에 남는다.

```js
async function record(event) {
  const item = await enqueue(event);
  const { outcomes } = await flush({ force: true, onlyId: item.id });
  return { ok: true, queued: !outcomes[item.id]?.ok };
}
```

`enqueue`가 끝나면 전송에 실패해도 `ok: true`를 돌려준다. 화면에서는 기록이 접수된 것으로 처리하고, 남은 전송은 대기열이 맡는다.

대신 서버가 저장을 마쳤는데 확장이 응답을 받지 못하면 같은 풀이를 한 번 더 보내게 된다. 사라진 기록은 되찾을 수 없지만 두 번 도착한 기록은 서버에서 걸러낼 수 있으므로, 두 번 보내는 쪽을 고른다.

## 대기열에 저장하기

### 항목의 모양

대기열은 항목의 배열이다. 항목 하나에는 풀이와 함께 다음 전송에 필요한 값이 들어 있다.

| 필드 | 뜻 |
| --- | --- |
| `id` | `플랫폼:문제 번호` |
| `event` | 서버로 보낼 풀이. 문제 번호와 제목, 언어, 시작 시각과 정답 시각 등 |
| `attempts` | 전송을 시도한 횟수 |
| `nextAttemptAt` | 다시 보낼 수 있는 시각 |
| `status` | `pending`, `auth-required`, `rejected` |

정답 시각은 확장이 감지한 때의 값을 넣는다. 며칠 뒤에 전송되더라도 문제를 푼 날의 기록으로 저장된다.

풀이가 대기열에 남아 있을 때 같은 문제를 다시 맞히면 항목을 추가하지 않고 덮어쓴다. 다만 시각까지 덮어쓰면 월요일에 푼 문제가 화요일의 풀이로 바뀔 수 있다. 월요일의 풀이가 이미 전송되었다면 서버에는 월요일로 남았을 것이므로, 네트워크가 끊겨 있었는지에 따라 기록되는 날이 달라진다. 그래서 언어 같은 내용은 새것으로 바꾸고 시각은 처음 것을 남긴다.

```js
const QUEUE_KEY = 'pending-events';

async function enqueue(event) {
  return withQueueLock(async () => {
    const { [QUEUE_KEY]: queue } = await chrome.storage.local.get({ [QUEUE_KEY]: [] });
    const id = `${event.platform}:${event.problemId}`;
    const index = queue.findIndex((entry) => entry.id === id);
    const saved = queue[index];

    const { startedAt, acceptedAt, durationSeconds } =
      saved && saved.status !== 'rejected' ? saved.event : event;
    const item = {
      id,
      event: { ...event, startedAt, acceptedAt, durationSeconds },
      attempts: 0,
      nextAttemptAt: 0,
      status: 'pending',
    };

    if (index === -1) queue.push(item);
    else queue[index] = item;

    await chrome.storage.local.set({ [QUEUE_KEY]: queue });
    return item;
  });
}
```

시작 시각과 정답 시각, 걸린 시간은 서로 맞아야 하므로 함께 남긴다. 정답 시각만 남기면 새로 푼 시작 시각이 정답 시각보다 늦어진다. 서버가 거절한 풀이(`rejected`)는 저장된 시각이 잘못되었을 수 있으므로 새로 푼 시각을 사용한다.

### 동시에 저장할 때

`chrome.storage`에는 트랜잭션이 없다. `enqueue`가 배열을 읽고 다시 쓰는 사이에 다른 코드가 항목을 지우면, 나중에 쓴 배열이 먼저 쓴 배열을 덮어써 새 풀이가 사라지거나 지운 항목이 되살아난다.

읽고 쓰는 작업을 Promise로 이어 붙여 한 번에 하나씩 실행한다.

```js
let queueLock = Promise.resolve();

function withQueueLock(operation) {
  const result = queueLock.then(operation);
  queueLock = result.catch(() => {});
  return result;
}
```

앞의 작업이 끝나야 다음 `operation`이 시작된다. `catch`가 없으면 작업 하나가 실패했을 때 뒤의 작업도 모두 실행되지 않는다. 항목을 고치는 `updateQueueItem`과 지우는 `removeQueueItem`도 `withQueueLock` 안에서 실행한다.

변수로 만든 잠금은 같은 서비스 워커 안에서만 통한다. 확장의 팝업은 저장소를 직접 고치지 않고 서비스 워커에 메시지를 보내므로, 대기열을 바꾸는 코드는 한곳에만 있다.

## 실패를 셋으로 나누기

실패했다고 모두 다시 보내면 형식이 잘못된 풀이를 끝없이 보내게 된다. 다시 보냈을 때 결과가 달라질 수 있는지를 기준으로 나눈다.

| 상태 | 응답 | 처리 |
| --- | --- | --- |
| `pending` | 네트워크 오류, 시간 초과, `408`, `429`, `5xx` | 간격을 늘려 가며 다시 보냄 |
| `auth-required` | `401`, `403` | 30분 뒤로 미루고 사용자에게 다시 연결하도록 알림 |
| `rejected` | 그 밖의 `4xx` | 다시 보내지 않고 팝업에 이유를 표시 |

`408`과 `429`는 `4xx`지만 요청이 늦었거나 많았다는 뜻이라 나중에 보내면 성공할 수 있다. `401`은 기기 연결이 해제되었을 때 나오며, 사용자가 다시 연결해야 풀린다.

```js
const RETRY_DELAYS_MS = [60_000, 120_000, 300_000, 600_000, 1_800_000, 3_600_000];

async function markFailure(item, error) {
  const attempts = item.attempts + 1;
  const code = error.status ?? 0;
  const authRequired = code === 401 || code === 403;
  const rejected = code >= 400 && code < 500 && !authRequired && code !== 408 && code !== 429;
  const delay = authRequired
    ? 30 * 60_000
    : RETRY_DELAYS_MS[Math.min(attempts, RETRY_DELAYS_MS.length) - 1];

  await updateQueueItem(item.id, {
    attempts,
    status: authRequired ? 'auth-required' : rejected ? 'rejected' : 'pending',
    nextAttemptAt: rejected ? 0 : Date.now() + delay,
  });
  if (authRequired) await chrome.action.setBadgeText({ text: '!' });
  return { authRequired, rejected };
}
```

다시 보내는 간격은 1분에서 시작해 2분, 5분, 10분, 30분, 1시간으로 늘어난다. 서버가 오래 멈춰 있을 때 모든 확장이 1분마다 요청하는 일을 막기 위해서다.

다시 연결해야 하면 확장 아이콘에 `!`를 표시하고, 사용자가 팝업을 열거나 다시 연결하면 지운다.

## 대기열 보내기

`performFlush`는 보낼 때가 된 항목을 하나씩 전송하고, 성공한 항목만 지운다.

```js
async function performFlush({ force = false, onlyId = null } = {}) {
  const now = Date.now();
  const eligible = (await readQueue()).filter((item) =>
    (!onlyId || item.id === onlyId)
    && item.status !== 'rejected'
    && (force || item.nextAttemptAt <= now));

  const { token } = await chrome.storage.local.get({ token: '' });
  const outcomes = {};
  for (const [index, item] of eligible.entries()) {
    try {
      await sendEvent(token, item.event);
      await removeQueueItem(item.id);
      outcomes[item.id] = { ok: true };
    } catch (error) {
      const { authRequired, rejected } = await markFailure(item, error);
      outcomes[item.id] = { ok: false };
      if (authRequired) {
        for (const rest of eligible.slice(index + 1)) await markFailure(rest, error);
      }
      if (!rejected) break;
    }
  }
  return { outcomes };
}
```

`readQueue`는 잠금 안에서 대기열을 읽는 함수다. 네트워크나 서버의 문제라면 다음 항목도 같은 이유로 실패하므로 반복을 멈춘다. 인증이 필요하면 남은 항목도 `auth-required`로 바꾼다. `rejected`는 그 풀이만의 문제라 다음 항목으로 넘어간다.

`sendEvent`는 15초 안에 응답이 없으면 요청을 끊고, 오류 응답이면 `SyncRequestError`를 던진다. `Error`에 상태 코드를 담을 `status`를 더한 클래스로, 앞의 `markFailure`가 이 값을 보고 실패를 나눈다. 토큰은 확장을 계정에 연결할 때 받은 값이다.

```js
async function sendEvent(token, event) {
  if (!token) throw new SyncRequestError('기기 연결이 필요해요.', 401);
  const response = await fetch(`${API_BASE}/api/events/${event.platform}/accepted`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: JSON.stringify(event),
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) {
    throw new SyncRequestError('풀이 기록을 보내지 못했어요.', response.status);
  }
}
```

알람과 새 풀이가 겹치면 `performFlush`가 동시에 두 번 실행될 수 있다. 대기열의 잠금과 같은 방법으로 전송도 한 번에 하나씩 실행한다.

```js
let flushChain = Promise.resolve();

function flush(options) {
  const result = flushChain.then(() => performFlush(options));
  flushChain = result.catch(() => {});
  return result;
}
```

## 다시 보내는 시점

서비스 워커가 종료되면 `setTimeout`으로 예약한 작업도 사라진다. 대신 크롬이 정해진 시각에 서비스 워커를 깨우는 [`chrome.alarms`](https://developer.chrome.com/docs/extensions/reference/api/alarms)를 사용한다.

```js
const RETRY_ALARM = 'retry-pending-events';

async function ensureRetryAlarm() {
  const alarm = await chrome.alarms.get(RETRY_ALARM);
  if (!alarm) await chrome.alarms.create(RETRY_ALARM, { periodInMinutes: 1 });
}

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === RETRY_ALARM) void flush();
});

chrome.runtime.onStartup.addListener(() => {
  void ensureRetryAlarm();
  void flush({ force: true });
});

void ensureRetryAlarm();
```

알람은 1분마다 울리지만 `nextAttemptAt`이 지난 항목만 보낸다. 브라우저를 켤 때는 `force`로 간격을 무시하고 모두 보낸다. 껐다 켜는 동안 네트워크가 돌아왔을 수 있기 때문이다. 계정을 다시 연결했을 때도 같은 방법으로 쌓인 풀이를 보낸다.

알람은 확장을 업데이트하면 지워질 수 있으므로, 서비스 워커가 시작될 때마다 `ensureRetryAlarm`으로 확인하고 없으면 만든다.

## 같은 풀이를 두 번 받을 때

확장은 도착했는지 확실하지 않은 풀이를 다시 보내므로 서버는 같은 풀이를 여러 번 받을 수 있다. 풀이 테이블에는 사용자와 플랫폼, 문제 번호를 묶은 유일 제약이 있다.

```sql
create table public.solve_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  platform text not null default 'programmers',
  problem_id text not null,
  title text not null default '',
  accepted_at timestamptz not null,
  unique (user_id, platform, problem_id)
);
```

서버는 Supabase의 [`upsert`](https://supabase.com/docs/reference/javascript/upsert)로 저장한다. `ignoreDuplicates`를 켜면 `insert`에 `on conflict do nothing`이 붙어, 이미 있는 풀이는 바꾸지 않고 넘어간다. 이때는 돌려받는 행이 없으므로 `event`가 비어 있으면 이미 저장된 풀이다.

```ts
const { data: event, error } = await supabase
  .from("solve_events")
  .upsert({
    user_id: connection.user_id,
    platform: "programmers",
    problem_id: String(input.problemId),
    title,
    accepted_at: acceptedAt.toISOString(),
  }, { onConflict: "user_id,platform,problem_id", ignoreDuplicates: true })
  .select("id")
  .maybeSingle()
if (error) return NextResponse.json({ error: "풀이 기록을 저장하지 못했어요." }, { status: 500 })

const duplicate = !event
return NextResponse.json({ duplicate }, { status: duplicate ? 200 : 201 })
```

새로 저장하면 `201`, 이미 있으면 `200`으로 응답한다. 확장은 둘 다 성공으로 보고 대기열에서 지운다. 이미 있다고 오류로 응답하면 확장은 저장된 풀이를 실패로 처리하게 된다.

처음 저장한 정답 시각은 바뀌지 않으므로, 같은 풀이가 며칠 뒤에 다시 도착해도 다른 날의 풀이로 옮겨 가지 않는다. 같은 요청을 다시 처리해도 결과가 같게 만드는 다른 방법은 [작업이 중복되거나 사라지지 않게 처리하기](/posts/backend-3-job-recovery/)에서 다뤘다.

## 대기열 확인하기

크롬의 확장 프로그램 관리 화면에서 서비스 워커의 개발자 도구를 열면 대기열의 내용을 볼 수 있다. 이 도구의 네트워크 탭에서 오프라인을 선택하면 문제 화면은 그대로 두고 서비스 워커의 요청만 끊을 수 있다. 이 상태로 문제를 맞히면 풀이가 `pending`으로 남는다.

```console
> (await chrome.storage.local.get('pending-events'))['pending-events']
[
  {
    id: 'programmers:12906',
    event: { platform: 'programmers', problemId: '12906', ... },
    attempts: 1,
    nextAttemptAt: 1798700460000,
    status: 'pending'
  }
]
```

오프라인을 해제하고 `nextAttemptAt`이 지난 뒤의 알람을 기다리면 대기열이 빈다.

```console
> (await chrome.storage.local.get('pending-events'))['pending-events']
[]
```

## 정리

보내는 쪽에서 한 번만 보내려고 하면 응답을 받지 못했을 때 기록을 잃는다. 여러 번 보내도 되게 만들고, 받는 쪽에서 한 번만 저장하는 편이 안전하다.

- 다시 만들 수 없는 데이터는 보내기 전에 저장하고, 응답을 확인한 뒤에 지운다.
- 오류는 다시 보냈을 때 결과가 달라질 수 있는지로 나눈다. 달라지지 않으면 멈추고 사용자에게 알린다.
- 언제든 종료될 수 있는 환경에서는 대기열과 다음 실행 시각을 모두 메모리 밖에 둔다.
- 받는 쪽은 유일 제약으로 중복을 막고, 이미 저장된 요청에도 성공으로 응답한다.

다음 글 [서버 위치를 옮겨 응답 시간 줄이기](/posts/solvesync-2-region-latency/)에서는 이 요청을 받는 서버가 실행되는 위치를 확인하고 응답 시간을 줄인다.
