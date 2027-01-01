---
title: "스레드 풀과 이벤트 루프"
date: 2027-01-01T00:16:00+09:00
series: os
description: "요청마다 스레드를 쓰는 Spring MVC와 이벤트 루프로 여러 요청을 처리하는 FastAPI를 비교하고, 루프를 막는 코드를 찾아 옮기는 방법."
---

요청을 처리할 때마다 외부 API를 호출하고 1초 동안 응답을 기다리는 API 서버가 있다고 하자. 요청이 1,000건 함께 들어오면 응답이 느려질 수 있는데, 이때도 CPU 사용률은 거의 오르지 않는다. 계산하는 요청은 없고 모두 기다리고만 있기 때문이다. 기다리는 요청을 몇 개까지 둘 수 있는지는 서버가 요청을 처리하는 구조에 따라 달라진다.

이 글에서는 요청마다 스레드를 하나씩 쓰는 스레드 풀과, 스레드 하나가 여러 요청을 번갈아 처리하는 이벤트 루프를 비교한다. Spring MVC와 FastAPI에서 각각 어떤 한도에 걸리는지 확인하고, 이벤트 루프를 멈추게 하는 코드를 찾아 옮기는 방법까지 다룬다.

## 기다리는 동안 잡고 있는 것

요청을 처리하는 시간은 CPU로 계산하는 시간과 데이터베이스나 외부 API의 응답을 기다리는 시간으로 나뉜다. 대부분의 API에서는 기다리는 시간이 훨씬 길다. 두 방식은 그 시간에 스레드를 어떻게 쓰는지가 다르다.

![스레드 풀에서는 요청 A, B, C가 스레드를 하나씩 차지한 채 응답을 기다리고, 이벤트 루프에서는 스레드 하나가 A, B, C를 차례로 시작한 뒤 응답이 온 요청부터 이어서 처리하는 비교](./images/os-thread-pool-event-loop-1.svg)

스레드 풀에서는 요청 하나가 스레드 하나를 끝날 때까지 차지한다. 기다리는 스레드는 [대기 상태](/posts/os-process-scheduling/)라 CPU를 쓰지 않지만, 다른 요청을 처리하지도 못한다. 이벤트 루프에서는 기다려야 하는 요청을 잠시 멈춰 두고 같은 스레드로 다른 요청을 처리한다. 멈춘 요청은 어디까지 실행했는지만 메모리에 남긴다.

## 스레드 풀

### 요청마다 스레드 하나

Spring MVC를 실행하는 Tomcat은 스레드를 몇 개 만들어 두고, 요청이 늘면 정해진 수까지 늘린다. 요청을 처리한 스레드는 바로 없애지 않고 다음 요청에 다시 쓴다. 이렇게 모아 둔 스레드를 **스레드 풀(Thread Pool)**이라고 한다. 요청마다 스레드를 새로 만드는 비용을 줄이고, 동시에 실행되는 스레드의 수도 제한한다.

```java
@GetMapping("/deliveries/{trackingNumber}")
public String getDelivery(@PathVariable String trackingNumber) {
    return deliveryClient.find(trackingNumber);
}
```

`deliveryClient.find()`는 외부 배송 API를 호출한다. 응답이 1초 걸리면 스레드도 이 줄에서 1초 동안 멈춘다.

### 스레드가 모자랄 때

동시에 처리할 수 있는 요청 수는 스레드 수를 넘지 못한다. [Spring Boot](https://docs.spring.io/spring-boot/appendix/application-properties/index.html)에서 [Tomcat](https://tomcat.apache.org/tomcat-11.0-doc/config/http.html)의 기본값은 다음과 같다.

| 설정 | 기본값 | 뜻 |
| --- | ---: | --- |
| `server.tomcat.threads.min-spare` | 10 | 요청이 없어도 유지하는 스레드 수 |
| `server.tomcat.threads.max` | 200 | 요청을 처리하는 스레드의 최대 수 |
| `server.tomcat.max-connections` | 8192 | 받아 둘 수 있는 연결 수 |
| `server.tomcat.accept-count` | 100 | 연결이 가득 찼을 때 [운영체제의 대기열](/posts/network-tcp-socket/)에서 기다리는 연결 수 |

요청마다 1초를 기다린다면 스레드 200개로는 1초에 200건까지 처리한다. 201번째 요청부터는 연결되어도 앞의 요청이 끝나 스레드가 빌 때까지 시작하지 못한다. 이때 CPU 사용률은 낮은데 응답 시간만 길어진다.

스레드를 늘리면 더 많은 요청을 받을 수 있지만, 스레드마다 스택 메모리가 필요하고 함께 실행하려는 스레드가 많아지면 [문맥 교환](/posts/os-process-scheduling/)도 늘어난다. 그래서 수천 개까지 늘리기보다 기다리는 시간을 줄이거나 뒤에서 다루는 가상 스레드를 쓴다.

### 스레드가 멈춘 줄 찾기

응답은 느린데 CPU 사용률이 낮으면 스레드가 무엇을 기다리는지 본다. `jcmd`로 스레드의 스택을 출력하고, 애플리케이션 코드에서 멈춰 있는 줄을 센다.

```console
$ jcmd <pid> Thread.print | grep 'at com.example' | sort | uniq -c | sort -rn
 200 	at com.example.DeliveryController.getDelivery(DeliveryController.java:13)
 200 	at com.example.DeliveryClient.find(DeliveryClient.java:14)
```

두 줄은 같은 스레드가 거쳐 온 호출이고, 멈춘 곳은 `DeliveryClient`의 14번째 줄이다. 스레드 200개가 모두 배송 API의 응답을 기다리고 있어 새 요청을 처리할 스레드가 없다. 이때는 스레드를 늘리기 전에 배송 API를 호출하는 곳에 제한 시간을 두고 응답이 느린 원인을 찾는다.

### 가상 스레드

Java 21의 [가상 스레드](https://openjdk.org/jeps/444)는 운영체제의 스레드와 일대일로 묶이지 않는다. 가상 스레드가 응답을 기다리면 JVM은 그 가상 스레드를 운영체제 스레드에서 떼어 내고, 비게 된 운영체제 스레드로 다른 가상 스레드를 실행한다.

Java 21에서 1초를 기다리는 작업 1,000개를 두 방식으로 실행해 비교한다.

```java
static void run(String name, ExecutorService pool) {
    Instant start = Instant.now();
    try (pool) {
        for (int i = 0; i < 1000; i++) {
            pool.submit(() -> { Thread.sleep(1000); return null; });
        }
    }
    System.out.printf("%s %.1f초%n", name, Duration.between(start, Instant.now()).toMillis() / 1000.0);
}

run("스레드 200개", Executors.newFixedThreadPool(200));
run("가상 스레드", Executors.newVirtualThreadPerTaskExecutor());
```

```text
스레드 200개 5.0초
가상 스레드 1.0초
```

스레드 200개는 작업을 200개씩 다섯 번에 나눠 처리하고, 가상 스레드는 1,000개를 한꺼번에 기다린다. Spring Boot 3.2부터는 Java 21 이상에서 설정 한 줄로 Tomcat이 요청마다 가상 스레드를 쓰게 할 수 있다.

```yaml
spring:
  threads:
    virtual:
      enabled: true
```

코드는 그대로 두고 기다리는 비용만 줄이는 방법이다. 스레드가 멈춘 줄을 찾는 명령은 달라진다. 응답을 기다리는 가상 스레드는 앞의 `Thread.print`에 나오지 않으므로, [`jcmd <pid> Thread.dump_to_file <파일>`](https://docs.oracle.com/en/java/javase/21/core/virtual-threads.html)로 저장하고 파일에서 `com.example`을 찾는다.

Java 23까지는 `synchronized` 블록 안에서 기다리면 운영체제 스레드도 함께 묶이므로, Spring Boot는 이 제한이 없어진 [Java 24 이상을 권장](https://docs.spring.io/spring-boot/reference/features/spring-application.html#features.spring-application.virtual-threads)한다.

### 오래 걸리는 계산

기다리지 않고 계산하는 요청은 스레드를 늘려도, 가상 스레드를 써도 빨라지지 않는다. 동시에 계산하는 수가 코어 수를 넘지 못하고, 그보다 많으면 CPU를 나눠 쓰느라 다른 요청까지 느려진다.

그래서 오래 걸리는 계산은 코어 수만큼의 스레드 풀에서 따로 실행한다. 컨트롤러가 나중에 결과를 받는 [`CompletableFuture`를 반환](https://docs.spring.io/spring-framework/reference/web/webmvc/mvc-controller/ann-methods/return-types.html)하면 계산하는 동안 요청 스레드를 잡고 있지 않는다.

## 이벤트 루프

### 한 스레드로 여러 요청 처리하기

FastAPI로 만든 앱은 uvicorn이라는 서버가 실행한다. uvicorn은 Tomcat처럼 HTTP 요청을 받지만, 요청마다 스레드를 쓰지 않고 **이벤트 루프(Event Loop)**에서 처리한다. 이벤트 루프는 지금 이어서 실행할 수 있는 작업을 하나씩 꺼내 실행하는 반복문이다.

```python
@app.get("/deliveries/{tracking_number}")
async def get_delivery(tracking_number: str, client: ClientDep) -> dict:
    response = await client.get(f"/deliveries/{tracking_number}")
    return response.json()
```

`client`는 외부 배송 API의 주소를 넣어 만든 `httpx.AsyncClient`이고, FastAPI가 함수를 실행하기 전에 넣어 주는 값(의존성)이다.

`await`는 결과가 아직 없으면 여기서 멈추고 루프로 돌아가도 된다는 표시다. 요청 A와 B가 함께 들어오면 다음과 같이 처리한다.

1. 요청 A가 `await client.get()`에서 응답을 기다리며 멈추고 루프로 돌아간다.
2. 루프는 요청 B를 시작한다. B도 응답을 기다리며 멈춘다.
3. A의 응답이 도착하면 루프가 A를 멈췄던 줄부터 이어서 실행한다.

### 여러 소켓을 한 번에 기다리기

[소켓](/posts/network-tcp-socket/) 하나를 `recv()`로 읽으면 데이터가 올 때까지 스레드가 대기 상태로 멈춘다. 스레드 하나로 여러 응답을 기다리려면 어느 소켓에 데이터가 왔는지 한 번에 알 수 있어야 한다.

Linux의 [`epoll`](https://man7.org/linux/man-pages/man7/epoll.7.html)이 이 일을 한다. 이벤트 루프는 기다리는 소켓을 모두 `epoll`에 등록하고, 그중 하나라도 읽을 수 있게 될 때까지 기다린다. 커널이 준비된 소켓을 알려 주면 그 응답을 기다리던 요청을 이어서 실행한다. 실행할 요청이 없으면 루프의 스레드도 대기 상태이므로 CPU를 쓰지 않는다.

그래서 스레드 하나로도 수많은 연결을 유지할 수 있다. 화면을 열어 둔 동안 연결을 계속 유지하는 [SSE](/posts/realtime-1-sse/)에 이벤트 루프가 잘 맞는 이유다.

### 루프가 멈추는 경우

이벤트 루프는 실행 중인 작업을 강제로 멈추지 못한다. 운영체제는 타이머 인터럽트로 CPU를 되찾지만, 루프는 작업이 `await`에서 멈춰 차례를 넘겨줄 때까지 기다린다. 그 사이에 `time.sleep()`처럼 스레드를 멈추는 코드나 오래 걸리는 계산이 있으면 다른 요청은 모두 멈춘다.

![요청 A가 await로 기다리면 그동안 B와 C를 실행하지만, 요청 A가 time.sleep으로 막으면 B는 A가 끝난 뒤에, C는 B까지 끝난 뒤에 시작하는 비교](./images/os-thread-pool-event-loop-2.svg)

`await`를 붙였다고 항상 루프로 돌아가는 것은 아니다. 다음 함수는 `await heavy()`로 불러도 3초 동안 루프를 막는다.

```python
async def heavy():
    time.sleep(3)
```

서버가 죽은 것처럼 보이기도 한다. 요청 하나가 이 함수를 실행하는 동안 상태 확인 주소를 호출하면 1초 안에 응답하지 못한다.

```console
$ curl -m 1 http://127.0.0.1:8000/healthz
curl: (28) Operation timed out after 1005 milliseconds with 0 bytes received
```

쿠버네티스에서는 이런 상태가 이어지면 프로브가 거듭 실패해 [실행 중이던 컨테이너가 다시 시작](/posts/eks-4-probe-rolling-update/)될 수 있다.

### def와 async def

FastAPI는 API 함수와 의존성을 `async def`로 선언했는지에 따라 실행하는 곳을 다르게 정한다. `def`로 선언하면 [별도의 스레드 풀에서 실행](https://fastapi.tiangolo.com/async/)하므로, 안에서 오래 기다려도 루프가 멈추지 않는다.

| 선언 | 실행하는 곳 | 함수 안에서 쓸 수 있는 것 |
| --- | --- | --- |
| `async def` | 이벤트 루프 | `await`를 지원하는 라이브러리 |
| `def` | 스레드 풀, [기본 40개](https://www.starlette.io/threadpool/) | 기다리는 동안 스레드를 막는 라이브러리 |

`def`로 선언한 API는 Spring MVC의 컨트롤러와 비슷하게 요청마다 스레드 하나를 쓴다. 다만 스레드가 기본 40개라 동시에 40건까지만 처리한다.

이 규칙은 FastAPI가 호출하는 함수에만 적용된다. `async def` 안에서 직접 호출한 `def` 함수는 루프에서 그대로 실행되므로, 오래 걸리면 루프를 막는다.

## 같은 요청으로 비교하기

### 걸린 시간

FastAPI에서 0.2초를 기다리는 API를 세 가지로 만들어 차이를 확인한다.

```python
@app.get("/await")
async def wait_async():
    await asyncio.sleep(0.2)


@app.get("/block")
async def block_loop():
    time.sleep(0.2)


@app.get("/thread")
def wait_in_thread():
    time.sleep(0.2)
```

주소마다 요청 50건을 함께 보내고 모두 끝날 때까지 걸린 시간을 잰다.

```python
async def main():
    async with httpx.AsyncClient(base_url="http://127.0.0.1:8000", timeout=60) as client:
        for path in ("/await", "/block", "/thread"):
            start = time.perf_counter()
            await asyncio.gather(*(client.get(path) for _ in range(50)))
            print(f"{path:8} {time.perf_counter() - start:5.1f}초")


asyncio.run(main())
```

```text
/await     0.3초
/block    10.3초
/thread    0.5초
```

`/await`는 50건이 함께 기다려 0.2초를 조금 넘긴다. `/thread`는 40건을 먼저 처리하고 남은 10건을 처리하느라 두 번 기다린다. `/block`은 한 건씩 차례로 처리해 0.2초의 50배가 걸린다. `async def`로 선언해도 안에서 막는 함수를 부르면 `def`보다 훨씬 느리다.

### 스레드 수

기다리는 시간을 2초로 늘리고, 요청 50건이 기다리는 동안 프로세스의 스레드 수를 Linux에서 확인한다.

```console
$ grep Threads /proc/<pid>/status    # 요청이 없을 때
Threads:	5
$ grep Threads /proc/<pid>/status    # /await 50건이 기다리는 동안
Threads:	5
$ grep Threads /proc/<pid>/status    # /thread 50건이 기다리는 동안
Threads:	45
```

요청이 없을 때의 5개는 루프를 실행하는 스레드 하나와, `uvicorn[standard]`에 들어 있는 이벤트 루프인 `uvloop`가 [만들어 둔 스레드](https://docs.libuv.org/en/v1.x/threadpool.html) 4개다. `/await`는 스레드를 늘리지 않고 50건을 모두 기다리고, `/thread`는 스레드를 40개 만들고도 10건을 기다리게 한다.

## 루프를 막는 코드 옮기기

### 막는 코드 찾기

함수 이름만 보고는 막는 코드인지 알기 어렵다. `asyncio`의 [디버그 모드](https://docs.python.org/3/library/asyncio-dev.html)를 켜면 루프를 0.1초 넘게 차지한 작업을 로그로 남긴다.

```console
$ PYTHONASYNCIODEBUG=1 uvicorn app:app
Executing <Task finished name='Task-7' coro=<RequestResponseCycle.run_asgi() ...> took 3.007 seconds
```

이 로그에는 요청을 처리한 작업만 있고 어느 API인지는 나오지 않는다. 개발 환경에서 API를 하나씩 호출해 이 로그가 남는 것을 찾고, 그 함수에서 다음 표의 코드를 찾는다. 디버그 모드는 실행이 느려지므로 개발할 때만 켠다.

| 막는 코드 | 바꾸는 방법 |
| --- | --- |
| `requests`, 동기 데이터베이스 드라이버 | `httpx.AsyncClient`, `asyncpg`처럼 `await`를 지원하는 라이브러리 |
| `time.sleep()` | `await asyncio.sleep()` |
| `await`를 지원하는 것으로 바꿀 수 없는 라이브러리 | `asyncio.to_thread()` |
| 비밀번호 해시, 모델 계산 | `asyncio.to_thread()` |
| 파이썬 코드로 하는 오래 걸리는 계산 | 별도 프로세스로 나누거나 작업으로 저장해 따로 처리 |

### 스레드로 옮기기

`asyncio.to_thread()`는 `def` 함수를 다른 스레드에서 실행하고, 끝날 때까지 루프에서는 `await`로 기다린다. [로그인할 때 비밀번호의 해시를 확인](/posts/backend-6-session-login/)하는 함수가 이 방법을 쓴다.

```python
async def verify_password(password_hash: str, password: str) -> bool:
    try:
        return await asyncio.to_thread(hasher.verify, password_hash, password)
    except (VerificationError, InvalidHashError):
        return False
```

이때 쓰는 스레드 풀은 `def`로 선언한 API의 풀과 다르다. 크기는 [코어 수에 4를 더한 값이고 최대 32개](https://docs.python.org/3/library/concurrent.futures.html#concurrent.futures.ThreadPoolExecutor)다. 코어가 10개인 환경에서 앞의 0.2초짜리 요청 50건을 `to_thread`로 처리하면 14건씩 세 번, 남은 8건을 한 번 더 처리해 0.8초를 조금 넘긴다. 기다리기만 하는 작업이 많다면 `to_thread`로 옮기는 것보다 `await`를 지원하는 라이브러리로 바꾸는 편이 낫다.

### 계산은 프로세스로 옮기기

기본 빌드의 파이썬에는 [GIL(Global Interpreter Lock)](https://docs.python.org/3/glossary.html#term-global-interpreter-lock)이 있어, 한 프로세스에서 한 번에 스레드 하나만 파이썬 코드를 실행한다. 그래서 계산하는 코드를 스레드로 옮겼을 때의 효과는 그 계산이 GIL을 놓는지에 따라 다르다.

- 해시나 모델 계산처럼 C 같은 언어로 미리 컴파일된 코드에서 실행되며 GIL을 놓는 것은 스레드로 옮기면 루프와 함께 실행된다.
- 반복문처럼 파이썬 코드로 계산하는 것은 스레드로 옮겨도 루프와 GIL을 번갈아 써 다른 요청이 느려진다. 프로세스마다 GIL이 따로 있으므로 `ProcessPoolExecutor`로 프로세스를 나누고, 몇 분씩 걸리면 [작업으로 저장해 따로 처리](/posts/backend-2-async-job/)한다.

## 스레드 다음의 한도

기다리는 요청을 많이 받을 수 있게 되면 이번에는 데이터베이스 연결이 모자란다. 요청 1,000건이 함께 기다려도 데이터베이스 연결이 10개라면 쿼리는 10건씩만 실행된다. 프로세스 하나를 기준으로 기본값은 다음과 같다.

| 자원 | Spring Boot | FastAPI와 SQLAlchemy |
| --- | --- | --- |
| 요청을 처리하는 곳 | Tomcat 스레드 200개 | 이벤트 루프 1개, `def`는 스레드 40개 |
| 데이터베이스 연결 | HikariCP 10개 | 풀 5개와 추가 10개 |

스레드 풀을 쓸 때는 스레드 200개가 동시에 들어오는 쿼리의 수도 함께 제한한다. 가상 스레드나 이벤트 루프로 바꾸면 이 제한이 사라져, 더 많은 요청이 정해진 수의 연결을 두고 기다린다. 이때는 연결 수를 늘리기 전에 [외부 응답을 기다리는 동안 연결을 잡고 있지 않은지](/posts/backend-8-db-connection/) 먼저 확인한다.

## 정리

스레드 풀에서는 기다리는 요청도 스레드를 하나씩 차지하므로 스레드 수가 한도가 된다. 가상 스레드와 이벤트 루프에서는 기다리는 동안 스레드를 내놓으므로 데이터베이스 연결 같은 다음 자원이 한도가 된다. 어느 쪽을 쓰든 기다리는 일과 계산하는 일을 나눠 보고 정한다.

| 작업 | Spring MVC | FastAPI |
| --- | --- | --- |
| 데이터베이스와 외부 API를 짧게 기다림 | 기본 스레드 풀 | `async def`와 `await` |
| 기다리는 요청이 스레드 수보다 많음 | 가상 스레드 | `async def`와 `await` |
| `await`를 지원하지 않는 라이브러리 사용 | 그대로 사용 | API를 `def`로 선언하거나 `to_thread` |
| 오래 걸리는 계산 | 코어 수만큼의 별도 스레드 풀 | GIL을 놓으면 `to_thread`, 놓지 않으면 별도 프로세스 |

서버가 느린데 CPU 사용률이 낮으면 Spring MVC에서는 `jcmd`로 스레드가 멈춘 줄을, FastAPI에서는 개발 환경에서 같은 요청을 보내 디버그 모드로 루프를 막는 코드를 먼저 찾는다.
