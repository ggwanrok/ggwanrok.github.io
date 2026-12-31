---
title: "서버 위치를 옮겨 응답 시간 줄이기"
date: 2027-01-01T00:02:00+09:00
series: solvesync
description: "응답 헤더로 서버가 실행되는 위치를 찾아 데이터베이스 가까이 옮기고, 필요 없는 프록시를 빼도 안전한지 확인해 응답 시간을 줄이는 방법."
---

알고리즘 문제 풀이를 기록하고 스터디의 목표를 관리하는 SolveSync에 처음 접속하면 화면이 늦게 나타났다. 데이터베이스는 서울에 있고, 코드에서는 필요한 조회를 동시에 실행하고 있었다. 그런데 데이터를 조회하지 않고 바로 오류를 돌려주는 요청에도 340ms가 걸렸다.

이 글에서는 응답 헤더로 서버가 실행되는 위치를 찾고, 데이터베이스가 있는 서울로 옮긴다. 이어서 API 요청이 거치던 프록시를 빼고 응답 시간을 67ms까지 줄인다. 프록시를 빼도 인증에 빈틈이 생기지 않는지 확인하는 과정도 함께 다룬다.

## 요청이 지나는 곳

SolveSync는 Next.js로 만들어 Vercel에 배포했고, 데이터베이스는 Supabase의 서울 리전에 있다. Vercel에 도착한 요청은 사용자와 가까운 입구가 먼저 받아, 정해진 리전에서 실행되는 함수로 넘긴다.

![옮기기 전에는 서울의 입구가 받은 요청이 미국 동부의 함수로 갔다가 다시 서울의 데이터베이스를 조회하고, 옮긴 뒤에는 입구와 함수와 데이터베이스가 모두 서울에 있는 비교](./images/solvesync-2-region-latency-1.svg)

입구는 세계 여러 곳에 있어 사용자의 위치에 따라 자동으로 정해지지만, 함수의 위치는 프로젝트 설정을 따른다. 그래서 서울에서 접속해도 함수는 다른 나라에서 실행될 수 있다.

## 응답 시간 재기

오가는 데 걸리는 시간을 보려면 서버에서 하는 일이 거의 없는 요청이 필요하다. 당시 알림 API에는 알림을 읽음으로 바꾸는 `PATCH`만 있어서, `GET`으로 호출하면 `405`를 바로 돌려주었다. 이 요청을 보내 첫 바이트를 받을 때까지의 시간을 쟀다.

```bash
$ curl -s -o /dev/null -w '%{time_starttransfer} %{http_code}\n' https://app.example.com/api/notifications
```

```console
0.337131 405
```

같은 요청이라도 잴 때마다 값이 달라지므로 여러 번 재서 중앙값을 사용한다. 아무 일도 하지 않는 이 요청의 중앙값이 약 340ms였다.

## 실행된 위치 확인하기

Vercel은 응답의 [`x-vercel-id`](https://vercel.com/docs/headers/response-headers) 헤더에 요청이 지나간 리전을 적는다.

```bash
$ curl -s -o /dev/null -D - https://app.example.com/api/notifications | grep x-vercel-id
```

```console
x-vercel-id: icn1::iad1::<요청 ID>
```

앞의 `icn1`은 요청을 받은 서울이고, 뒤의 `iad1`은 함수를 실행한 미국 동부의 워싱턴 D.C.다. 리전을 정하지 않은 프로젝트의 함수는 [기본값인 `iad1`](https://vercel.com/docs/functions/configuring-functions/region)에서 실행된다. 코드에는 드러나지 않는 배포 설정의 기본값이 원인이었다.

## 왕복이 겹칠 때의 지연

서울과 미국 동부를 한 번 오가는 데 약 200ms가 걸린다. 이 왕복은 요청마다 한 번으로 끝나지 않는다.

| 구간 | 왕복하는 횟수 |
| --- | --- |
| 입구와 함수 | 요청마다 한 번 |
| 함수와 데이터베이스 | 차례로 실행하는 조회마다 한 번 |
| 함수가 새로 시작될 때의 준비 | 연결을 맺고 인증 키를 받을 때마다 |

조회를 동시에 실행하면 여러 조회가 왕복 한 번에 끝난다. 하지만 풀이 목록을 받은 뒤에 그 풀이의 북마크를 조회하는 것처럼 앞의 결과가 필요한 조회는 차례로 실행할 수밖에 없다. 이런 조회가 두 번 이어지면 400ms가 더해진다.

앞에서 잰 340ms에는 데이터베이스까지의 왕복이 들어 있지 않다. 로그인한 사용자의 화면은 여기에 조회 시간이 더해져 더 늦게 나타난다.

함수는 사용자보다 데이터베이스와 가까운 곳에 두는 편이 유리하다. 사용자와는 요청마다 한 번 오가지만 데이터베이스와는 여러 번 오가기 때문이다. SolveSync는 사용자가 한국에 있고 데이터베이스가 서울에 있으므로 함수도 서울에 둔다.

## 함수를 서울로 옮기기

`vercel.json`에 리전을 적고 다시 배포한다.

```json
{
  "$schema": "https://openapi.vercel.sh/vercel.json",
  "regions": ["icn1"]
}
```

배포한 뒤 헤더를 다시 확인하면 두 리전이 모두 서울이다.

```console
x-vercel-id: icn1::icn1::<요청 ID>
```

같은 요청의 응답 시간은 340ms에서 154ms로 줄었다.

## 프록시에 걸리는 시간 찾기

서울 안에서 오가는 요청치고 154ms는 여전히 길다. SolveSync에서는 화면이나 API를 실행하기 전에 Next.js의 프록시([`proxy.ts`](https://nextjs.org/docs/app/api-reference/file-conventions/proxy))가 먼저 실행된다. Next.js 15까지 미들웨어(`middleware.ts`)라고 부르던 코드다. 여기에서 시간이 걸리는지 보려고 프록시를 거치는 요청과 거치지 않는 요청을 비교했다.

| 요청 | 프록시 | 응답 시간 |
| --- | --- | --- |
| 정적 파일 | 거치지 않음 | 39ms |
| 로그인 화면 | 거침 | 131ms |
| 알림 API | 거침 | 154ms |

로그인 화면은 미리 만들어 둔 파일을 돌려주므로 정적 파일과 하는 일이 거의 같다. 그런데도 약 90ms가 더 걸렸으므로, 이 차이는 프록시를 거치는 데 걸린 시간이다.

## 프록시가 하는 일 확인하기

프록시를 빼면 빨라지지만, 로그인 여부를 확인하는 코드라면 함부로 뺄 수 없다. 먼저 지금 무엇을 막고 있는지 확인한다. SolveSync의 프록시에서 요청을 처리하는 부분을 줄이면 다음과 같다.

```ts
export async function updateSession(request: NextRequest) {
  let response = NextResponse.next({ request })
  const supabase = createServerClient(url, key, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value))
        response = NextResponse.next({ request })
        cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options))
      },
    },
  })
  const { data } = await supabase.auth.getClaims()

  const { pathname } = request.nextUrl
  const isPublic = pathname === "/about" || pathname.startsWith("/login") || pathname.startsWith("/auth")
  const isApi = pathname.startsWith("/api/")
  if (!data?.claims && !isPublic && !isApi) {
    return redirectWithCookies(request, "/login", response)
  }
  return response
}
```

`redirectWithCookies`는 새로 받은 쿠키를 그대로 담아 다른 주소로 이동시키는 함수다. 프록시가 하는 일은 두 가지다. 만료된 로그인 토큰을 새로 받아 쿠키에 저장하고, 로그인하지 않은 사용자를 로그인 화면으로 보낸다. 두 일이 화면과 API에 모두 필요한지 나눠 보면 다음과 같다.

| 하는 일 | 화면 요청 | API 요청 |
| --- | --- | --- |
| 쿠키의 토큰 갱신 | 필요함. 서버가 쿠키로 사용자를 확인해 화면을 그림 | 필요 없음. 브라우저가 갱신한 토큰을 헤더에 담아 보냄 |
| 로그인 화면으로 이동 | 필요함 | 하지 않음. `isApi`면 그대로 통과 |

API 요청은 로그인하지 않아도 프록시를 통과하고 있었다. 다른 주소로 보내는 `307` 응답은 요청 방식을 그대로 유지한다. `POST`로 부른 API를 로그인 화면으로 보내면 화면에 `POST`를 요청하게 되어 `405`로 실패하므로, 이동하지 않고 API가 직접 응답하게 해 두었다. 따라서 API 앞의 프록시를 빼도 막던 요청이 새로 통과하지는 않는다.

## API가 스스로 인증하는지 확인하기

프록시가 API를 막지 않았다면 API마다 인증을 확인하고 있어야 한다. 하나라도 빠졌다면 프록시와 관계없이 이미 열려 있던 것이므로 이 기회에 함께 고쳐야 한다. API를 부르는 쪽에 따라 확인하는 값이 다르다.

| 부르는 쪽 | 확인하는 값 |
| --- | --- |
| 화면 | 로그인한 사용자의 토큰 |
| 크롬 확장 | 확장을 연결할 때 발급한 기기 토큰 |
| 연결 중인 크롬 확장 | 한 번만 쓸 수 있는 연결 코드 |
| 예약 작업 | 서버에만 저장한 비밀값 |

화면이 부르는 API는 첫 부분에서 토큰을 확인하고, 사용자가 없으면 `401`로 응답한다.

```ts
export async function PATCH(request: Request) {
  const { supabase, accessToken } = await createRequestClient(request)
  const { data: { user } } = await supabase.auth.getUser(accessToken)
  if (!user) return NextResponse.json({ error: "로그인이 필요해요." }, { status: 401 })
  // 알림을 읽음으로 바꾼다
}
```

프록시가 실행되는 경로는 설정 한 줄로 바뀌므로, 프록시만 믿으면 경로를 고칠 때 인증도 함께 빠질 수 있다. Next.js 문서도 같은 이유로 `use server`로 만든 서버 함수의 인증과 권한을 [프록시에만 맡기지 말고 함수마다 확인하도록](https://nextjs.org/docs/app/api-reference/file-conventions/proxy#execution-order) 안내한다.

## API를 프록시에서 제외하기

프록시가 실행될 경로는 `proxy.ts`의 `matcher`로 정한다. 제외할 경로에 `api/`를 추가한다.

```ts
export const config = {
  matcher: [
    "/((?!api/|_next/static|_next/image|favicon.ico|push-sw.js|manifest.webmanifest|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
}
```

`(?!`로 시작하는 괄호는 그 안에 적은 문자열이 오지 않는 경로만 고르는 정규식이다. `/api/`로 시작하는 요청과 정적 파일은 프록시를 거치지 않는다. 이제 필요 없는 `isApi` 조건도 `updateSession`에서 지운다.

![화면 요청은 프록시에서 쿠키를 갱신하고 로그인을 확인한 뒤 화면으로 가고, API 요청은 프록시를 거치지 않고 API로 가서 토큰을 확인하는 구조](./images/solvesync-2-region-latency-2.svg)

배포한 뒤에는 응답 시간보다 인증을 먼저 확인한다. 토큰 없이 `PATCH`로 호출했을 때 API가 직접 `401`로 응답해야 한다.

```bash
$ curl -s -o /dev/null -w '%{http_code}\n' -X PATCH https://app.example.com/api/notifications
```

```console
401
```

## 응답 시간 비교

처음에 정한 요청의 응답 시간은 단계마다 다음과 같이 바뀌었다.

| 단계 | 응답 시간 | 줄어든 이유 |
| --- | --- | --- |
| 처음 | 340ms | - |
| 함수를 서울로 옮김 | 154ms | 서울과 미국 동부의 왕복이 사라짐 |
| API를 프록시에서 제외 | 67ms | 먼저 실행되던 코드가 사라짐 |

API를 프록시에서 제외하고 줄어든 87ms는 앞에서 비교한 프록시의 시간 약 90ms와 비슷하다.

화면 요청은 쿠키를 갱신해야 하므로 계속 프록시를 거친다. 배포한 직후처럼 함수가 새로 시작될 때의 첫 요청에는 0.5~1.1초가 걸린다. 리전을 옮기면 오가는 시간은 줄지만 함수를 시작하는 시간은 남기 때문이다.

## 정리

응답이 늦을 때는 코드를 고치기 전에 요청이 어디를 지나는지부터 확인한다. 아무 일도 하지 않는 요청까지 느리다면 코드보다 위치나 경로가 원인일 가능성이 크다.

- 함수는 가장 자주 오가는 상대와 가까운 곳에 둔다. 대부분은 데이터베이스다.
- 지나는 곳이 하나씩 다른 요청을 비교하면 시간이 걸리는 곳을 찾을 수 있다.
- 인증과 관련된 단계를 뺄 때는 그 단계가 지금 막고 있는 요청을 먼저 확인한다. 막는 것이 없고 뒤에서 다시 확인하고 있다면 뺄 수 있다.

다음 글 [데이터베이스에서 행 단위로 권한 나누기](/posts/solvesync-3-rls/)에서는 서버를 거치지 않고 브라우저가 데이터베이스에 바로 접속할 때 권한을 나누는 방법을 다룬다.
