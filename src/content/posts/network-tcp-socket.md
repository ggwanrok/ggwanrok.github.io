---
title: "TCP와 소켓"
date: 2027-01-01T00:13:00+09:00
series: network
description: "TCP 연결의 시작과 끝, 메시지 경계가 없는 바이트 스트림, 흐름 제어, TIME-WAIT를 소켓 코드와 함께 확인하는 방법."
---

서버를 껐다가 바로 켜면 `Address already in use` 오류가 날 수 있다. 17바이트를 보냈는데 받는 쪽의 첫 `recv()`가 2바이트만 돌려주는 일도 있다. 둘 다 네트워크 장애가 아니다. 앞의 것은 끝난 연결이 잠시 남아 있기 때문이고, 뒤의 것은 TCP가 메시지가 아니라 바이트를 나르기 때문이다. TCP가 대신해 주는 일은 어디까지이고, 애플리케이션이 직접 처리해야 하는 일은 무엇일까?

이 글에서는 소켓과 연결의 관계를 먼저 보고, 연결을 맺는 과정, 바이트 스트림에서 메시지를 나누는 방법, 받는 쪽이 느릴 때의 흐름 제어, 연결을 끝내는 과정을 차례로 다룬다. 이어서 서버와 클라이언트 코드를 작성하고 `ss`로 연결 상태를 확인한다.

## 소켓과 연결

**소켓(Socket)**은 프로세스가 네트워크로 데이터를 주고받을 때 쓰는 통로다. 프로세스에게는 파일처럼 번호로 다루는 파일 디스크립터이고, 커널에는 주소와 버퍼, 연결 상태를 담은 정보다. 서버에는 역할이 다른 소켓이 두 종류 있다.

| 소켓 | 만드는 방법 | 하는 일 |
| --- | --- | --- |
| 대기 소켓 | `socket()`, `bind()`, `listen()` | 연결 요청만 받음. 데이터를 주고받지 않음 |
| 연결 소켓 | `accept()`가 연결마다 하나씩 돌려줌 | 클라이언트 하나와 데이터를 주고받음 |

클라이언트 1,000명이 443번 포트에 접속하면 대기 소켓 하나와 연결 소켓 1,000개가 생기고, 모두 서버의 443번 포트를 쓴다. 커널은 출발지 IP, 출발지 포트, 목적지 IP, 목적지 포트의 네 값으로 연결을 구분하므로 서버 포트가 같아도 섞이지 않는다.

같은 클라이언트가 같은 서버에 여러 번 접속할 때는 출발지 포트가 달라진다. 클라이언트가 `connect()`를 부르면 커널이 비어 있는 포트를 골라 준다.

## 연결을 맺는 과정

TCP는 데이터를 보내기 전에 세 번의 메시지로 연결을 맺는다. 이 과정을 3-way handshake라고 한다.

![클라이언트의 SYN, 서버의 SYN과 ACK, 클라이언트의 ACK를 거쳐 양쪽이 ESTABLISHED가 되고 서버가 accept로 연결을 꺼내는 순서](./images/network-tcp-socket-1.svg)

양쪽은 `SYN`에 자기가 사용할 순서 번호의 시작값을 담아 보내고, 상대의 번호를 받았다는 `ACK`를 돌려받는다. TCP는 바이트마다 번호를 붙여 순서를 맞추고 빠진 데이터를 다시 보내므로, 시작 번호를 서로 확인해야 데이터를 보낼 수 있다. 서버가 `SYN`과 `ACK`를 한 번에 보내서 네 번이 아니라 세 번이 된다.

세 번째 메시지까지 확인해야 하는 이유는 늦게 도착한 옛 `SYN` 때문이기도 하다. 서버가 `SYN`만 받고 연결이 맺어졌다고 보면, 클라이언트가 이미 포기한 요청에도 연결을 열어 둔다. 클라이언트의 `ACK`를 기다리면 [상대가 지금도 연결을 원하는지](https://www.rfc-editor.org/rfc/rfc9293.html) 확인할 수 있다.

연결은 `accept()`를 부르기 전에 커널이 먼저 맺는다. 맺어진 연결은 대기열에 쌓이고, `accept()`는 여기서 하나를 꺼낸다. [`listen()`에 넘기는 값](https://man7.org/linux/man-pages/man2/listen.2.html)은 이 대기열의 길이이며, 동시에 처리할 수 있는 연결 수가 아니다. 커널 설정인 `net.core.somaxconn`보다 큰 값을 넘기면 그 설정값으로 줄어든다. 애플리케이션이 `accept()`를 늦게 부르면 클라이언트는 연결에 성공하고도 응답을 받지 못한다. 대기열까지 가득 차면 커널이 새 요청에 답하지 않아 연결도 맺어지지 않는다.

연결이 실패하는 모습으로 원인을 나눌 수 있다. 서버가 켜져 있는데 그 포트에서 기다리는 프로세스가 없으면 바로 `Connection refused`가 난다. 방화벽이 요청을 버리거나, 서버가 없거나, 서버의 대기열이 가득 차면 답이 오지 않아 시간 초과가 날 때까지 기다린다.

## 바이트 스트림과 메시지 경계

### send와 recv의 횟수

TCP는 보낸 바이트가 빠짐없이 순서대로 도착하게 한다. 몇 번에 나누어 보냈는지는 전달하지 않는다.

![first, second, third를 세 번에 나누어 보내면 TCP가 하나의 바이트 스트림으로 이어 나르고, 받는 쪽은 다른 자리에서 끊어 두 번에 읽는 예](./images/network-tcp-socket-2.svg)

한 프로세스 안에서 연결을 만들어 확인한다. 세 번에 나누어 보낸 뒤 한 번 읽고, 한 번에 보낸 10바이트를 4바이트씩 읽는다.

```python
import socket
import time

with socket.create_server(("127.0.0.1", 9001)) as listener:
    client = socket.create_connection(("127.0.0.1", 9001))
    conn, _ = listener.accept()

    for text in (b"first", b"second", b"third"):
        client.sendall(text)
    time.sleep(0.1)
    print(conn.recv(1024))

    client.sendall(b"0123456789")
    time.sleep(0.1)
    print(conn.recv(4), conn.recv(4), conn.recv(4))

    client.close()
    print(conn.recv(1024))
    conn.close()
```

실행 결과는 다음과 같다.

```console
b'firstsecondthird'
b'0123' b'4567' b'89'
b''
```

세 번 보낸 데이터가 한 번에 붙어 나왔고, 한 번 보낸 데이터는 세 번에 나뉘었다. 마지막의 빈 값은 데이터가 없다는 뜻이 아니라 상대가 연결을 닫았다는 뜻이다. 데이터가 아직 없을 때 `recv()`는 빈 값을 돌려주지 않고 기다린다.

### 메시지를 나누는 방법

받는 쪽이 메시지의 끝을 알 수 있도록 애플리케이션이 규칙을 정해야 한다. 많이 쓰는 방법은 세 가지다.

| 방법 | 예 | 조심할 점 |
| --- | --- | --- |
| 길이를 먼저 보냄 | HTTP의 `Content-Length`, 많은 바이너리 프로토콜 | 길이의 최댓값을 정해 두고 넘으면 거부 |
| 구분 문자를 넣음 | HTTP 헤더의 빈 줄, SSE의 빈 줄 | 본문에 구분 문자가 들어가지 않게 처리 |
| 연결을 닫음 | HTTP/1.0의 응답 | 연결을 다시 쓸 수 없고, 도중에 끊긴 것과 구분하기 어려움 |

HTTP 라이브러리나 데이터베이스 드라이버를 쓰면 이 처리는 라이브러리가 한다. 소켓을 직접 다룰 때는 필요한 만큼 모일 때까지 `recv()`를 반복해야 한다. 개발 환경에서는 작은 메시지가 한 번에 도착해 문제가 드러나지 않다가, 메시지가 커지거나 네트워크가 느려지면 오류가 나기 쉽다.

## 흐름 제어

받는 쪽이 데이터를 읽지 않으면 도착한 바이트는 커널의 수신 버퍼에 쌓인다. 받는 쪽은 `ACK`를 보낼 때 버퍼에 남은 크기를 함께 알리고, 보내는 쪽은 그만큼만 보낸다. 이것이 **흐름 제어(Flow Control)**다. 남은 크기가 0이면 보내는 쪽은 멈춘다.

읽지 않는 상대에게 계속 보내면 `send()`가 어떻게 되는지 확인한다. 연결을 만든 뒤 받는 쪽에서 `recv()`를 부르지 않고, 보내는 쪽은 1초 동안 진행되지 않으면 멈추게 했다.

```python
client.settimeout(1)
sent = 0
try:
    while True:
        sent += client.send(b"x" * 65536)
except TimeoutError:
    print("보낸 바이트", sent)
```

보낸 바이트 수와 이때의 연결 상태는 다음과 같다. 받는 쪽은 9002번 포트를 쓴다.

```console
보낸 바이트 1900544
$ ss -tn 'sport = :9002 or dport = :9002'
State Recv-Q Send-Q  Local Address:Port  Peer Address:Port
ESTAB 127680 0           127.0.0.1:9002     127.0.0.1:49364
ESTAB 0      1772864     127.0.0.1:49364    127.0.0.1:9002
```

`send()`는 약 1.9MB까지 성공한 뒤 멈췄다. 상대의 애플리케이션이 읽은 것은 한 바이트도 없다. 127,680바이트는 받는 쪽의 수신 버퍼에, 나머지 1,772,864바이트는 보내는 쪽의 송신 버퍼에 있다. `send()`의 성공은 커널이 데이터를 맡았다는 뜻이고, 상대가 처리했다는 뜻이 아니다. 처리 여부는 상대가 보낸 응답으로 확인해야 한다.

소켓에 시간 제한이 없으면 `send()`는 상대가 읽을 때까지 끝나지 않는다. 양쪽이 모두 보내기만 하고 읽지 않으면 서로를 영원히 기다릴 수 있다. 그래서 `connect()`, `send()`, `recv()` 모두에 시간 제한을 둔다.

흐름 제어는 받는 쪽의 버퍼를 지키고, 혼잡 제어는 중간의 네트워크를 지킨다. 보내는 쪽은 손실이나 지연을 보고 네트워크가 감당할 양을 짐작한 뒤, 받는 쪽의 남은 버퍼와 비교해 작은 쪽에 맞춘다.

## 연결을 끝내는 과정

### 양쪽이 따로 닫는 연결

연결은 방향마다 따로 닫는다. 한쪽이 더 보낼 것이 없다는 `FIN`을 보내고, 상대도 자기 데이터를 다 보낸 뒤 `FIN`을 보낸다.

![먼저 닫는 쪽이 FIN을 보내고 ACK를 받은 뒤, 상대의 FIN에 ACK로 답하고 TIME-WAIT 상태로 60초를 기다리는 순서](./images/network-tcp-socket-3.svg)

애플리케이션이 `FIN`을 보내는 방법은 두 가지다. `shutdown(SHUT_WR)`은 보내는 방향만 닫으므로 상대가 보내는 나머지 데이터를 계속 받을 수 있다. `close()`는 받는 것까지 그만둔다. 그 뒤에 데이터가 도착하면 커널이 `RST`로 연결을 끊고, 상대가 다시 보낼 때 `Broken pipe` 오류가 난다. 상대의 응답이 남아 있다면 `close()`를 먼저 부르지 않는다.

`CLOSE-WAIT`는 상대가 닫았는데 이쪽 애플리케이션이 아직 `close()`를 부르지 않은 상태다. 커널이 대신 닫아 주지 않으므로, 이 상태의 연결이 계속 늘어나면 코드에서 소켓을 닫지 않는 곳을 찾아야 한다.

### TIME-WAIT

먼저 닫은 쪽은 마지막 `ACK`를 보낸 뒤에도 연결 정보를 바로 지우지 않고 `TIME-WAIT`로 남긴다. 이유는 두 가지다.

- 마지막 `ACK`가 사라지면 상대가 `FIN`을 다시 보낸다. 정보가 남아 있어야 다시 답할 수 있다.
- 늦게 도착한 옛 데이터가 같은 IP와 포트를 쓰는 새 연결에 섞이지 않게 한다.

표준은 세그먼트가 네트워크에 남을 수 있는 최대 시간(MSL)의 두 배를 기다리게 하고, Linux는 [60초](https://github.com/torvalds/linux/blob/v6.10/include/net/tcp.h)로 고정해 두었다.

`TIME-WAIT`는 정상적인 상태지만 두 곳에서 문제가 된다. 하나는 서버를 다시 켤 때다. 서버가 먼저 닫은 연결이 `TIME-WAIT`로 남아 있으면 같은 포트에 `bind()`할 수 없다. [`SO_REUSEADDR`](https://man7.org/linux/man-pages/man7/socket.7.html)을 설정하면 기다리지 않고 다시 쓸 수 있다. 다른 하나는 한 서버에 연결을 자주 새로 맺을 때다. Linux가 출발지 포트로 쓰는 범위는 기본값이 32768부터 60999까지이므로, 같은 목적지로 초당 470번 넘게 연결하고 이쪽에서 먼저 닫으면 60초 안에 포트가 바닥난다. 이때는 커널 설정보다 연결을 다시 쓰는 방법을 먼저 찾는다. HTTP의 Keep-Alive와 데이터베이스의 커넥션 풀이 그 방법이다.

## 서버와 클라이언트 작성하기

앞의 내용을 코드로 옮긴다. 메시지는 길이 4바이트와 본문으로 이루어지고, 서버는 받은 본문을 그대로 돌려준다. 먼저 `server.py`다.

```python
import socket


def recv_exact(conn, size):
    data = b""
    while len(data) < size:
        chunk = conn.recv(size - len(data))
        if not chunk:
            raise EOFError("메시지를 다 받기 전에 연결이 닫혔다")
        data += chunk
    return data


with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as listener:
    listener.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    listener.bind(("127.0.0.1", 9000))
    listener.listen(128)
    while True:
        conn, peer = listener.accept()
        with conn:
            conn.settimeout(10)
            try:
                size = int.from_bytes(recv_exact(conn, 4), "big")
                if size > 1024 * 1024:
                    raise ValueError("메시지가 너무 크다")
                body = recv_exact(conn, size)
                conn.sendall(len(body).to_bytes(4, "big") + body)
                print(peer, len(body), "bytes", flush=True)
            except (EOFError, ValueError, OSError) as error:
                print(peer, error, flush=True)
```

`recv_exact()`는 필요한 크기가 모일 때까지 읽고, 도중에 연결이 닫히면 오류로 처리한다. 상대가 보낸 길이를 그대로 믿으면 큰 값을 보내 메모리를 차지할 수 있으므로 최댓값을 확인한다. 이 서버는 연결을 하나씩 처리하므로 여러 연결을 동시에 받으려면 [스레드나 이벤트 루프](/posts/os-thread-pool-event-loop/)가 필요하다.

`client.py`는 메시지를 일부러 세 조각으로 나누어 0.2초 간격으로 보낸다.

```python
import socket
import time

body = "주문 확인".encode()
message = len(body).to_bytes(4, "big") + body

with socket.create_connection(("127.0.0.1", 9000), timeout=5) as conn:
    for part in (message[:2], message[2:7], message[7:]):
        conn.sendall(part)
        time.sleep(0.2)
    with conn.makefile("rb") as reader:
        size = int.from_bytes(reader.read(4), "big")
        print(size, reader.read(size).decode())
```

길이조차 2바이트에서 끊기지만 서버는 17바이트를 모두 모아 본문 13바이트를 돌려준다.

## 연결 상태 확인하기

서버를 켜고 클라이언트를 한 번 실행한 뒤 9000번 포트의 상태를 본다.

```console
$ python3 server.py &
$ python3 client.py
13 주문 확인
$ ss -tan 'sport = :9000'
State     Recv-Q Send-Q Local Address:Port Peer Address:Port
LISTEN    0      128        127.0.0.1:9000      0.0.0.0:*
TIME-WAIT 0      0          127.0.0.1:9000    127.0.0.1:45166
```

서버가 응답을 보낸 뒤 먼저 닫았으므로 `TIME-WAIT`가 서버 쪽에 남았다. 이 상태에서 서버를 끄고 다시 켜면 `SO_REUSEADDR` 덕분에 바로 실행된다. 그 줄을 지우고 실행하면 `TIME-WAIT`가 없어질 때까지 다음 오류가 난다.

```console
OSError: [Errno 98] Address already in use
```

오가는 메시지는 `tcpdump`로 볼 수 있다. 다음은 위 클라이언트를 실행하는 동안의 기록에서 옵션을 뺀 것이다.

```console
$ tcpdump -i lo -nn -t port 9000
IP 127.0.0.1.36348 > 127.0.0.1.9000: Flags [S], seq 2682040612, win 65495, length 0
IP 127.0.0.1.9000 > 127.0.0.1.36348: Flags [S.], seq 2866671812, ack 2682040613, win 65483, length 0
IP 127.0.0.1.36348 > 127.0.0.1.9000: Flags [.], ack 1, win 512, length 0
IP 127.0.0.1.36348 > 127.0.0.1.9000: Flags [P.], seq 1:3, ack 1, win 512, length 2
IP 127.0.0.1.9000 > 127.0.0.1.36348: Flags [.], ack 3, win 512, length 0
```

처음 세 줄이 연결을 맺는 과정이다. `[S]`는 `SYN`, 점은 `ACK`다. 네 번째 줄에서 첫 조각 2바이트가 가고, 받는 쪽은 다음에 받을 번호인 3으로 답한다. `win`은 받는 쪽이 알리는 남은 버퍼 크기이고, 연결을 맺은 뒤에는 처음에 정한 배율을 곱해야 바이트 수가 된다.

## 정리

TCP는 바이트가 순서대로 빠짐없이 도착하는 것까지 맡는다. 메시지를 어디서 나눌지, 얼마나 기다릴지, 상대가 처리했는지는 애플리케이션이 정하고 확인한다. 문제가 생기면 오류와 `ss`에 보이는 상태로 원인을 좁힌다.

| 보이는 것 | 뜻 | 할 일 |
| --- | --- | --- |
| `CLOSE-WAIT`가 계속 늘어남 | 상대는 닫았는데 이쪽이 닫지 않음 | 소켓을 닫지 않는 코드를 찾음 |
| 다시 켤 때 `Address already in use` | 먼저 닫은 연결이 `TIME-WAIT`로 남음 | 서버 소켓에 `SO_REUSEADDR` 설정 |
| `TIME-WAIT`가 많음 | 이쪽에서 먼저 닫은 연결이 많음 | 연결을 다시 쓰게 바꿈 |
| `ESTAB`의 `Recv-Q`가 줄지 않음 | 이쪽 애플리케이션이 읽지 않음 | 멈춘 스레드나 느린 처리를 찾음 |
| `ESTAB`의 `Send-Q`가 줄지 않음 | 상대가 읽지 않거나 네트워크가 느림 | 시간 제한을 두고 상대를 확인 |

TCP는 내용을 숨기지 않으므로 `tcpdump`로 본문까지 읽을 수 있다. 이 연결 위에서 내용을 암호화하고 상대를 확인하는 방법은 다음 글 [TLS와 HTTPS](/posts/network-tls-https/)에서 다룬다.
