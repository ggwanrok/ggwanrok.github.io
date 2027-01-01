---
title: "TLS와 HTTPS"
date: 2027-01-01T00:14:00+09:00
series: network
description: "TLS 1.3 핸드셰이크와 인증서 검증, SNI, TLS 종료 지점, openssl과 curl로 연결을 확인하는 방법."
---

브라우저는 처음 접속하는 서버와 암호 키를 미리 나눠 가진 적이 없다. 그런데도 `https://`로 접속하면 중간에서 패킷을 모두 모아도 내용을 읽을 수 없다. 처음 만난 두 쪽이 남이 보는 앞에서 어떻게 같은 키를 정하고, 상대가 접속하려던 그 서버인지는 무엇으로 확인할까?

[TCP와 소켓](/posts/network-tcp-socket/)에서 다룬 연결은 바이트를 순서대로 나르지만 내용은 그대로 드러낸다. 이 글에서는 HTTPS가 지켜 주는 것과 지켜 주지 못하는 것을 먼저 나누고, TLS 1.3이 키를 정하는 과정과 인증서를 검증하는 방법을 다룬다. 이어서 한 서버에서 여러 도메인을 쓰는 SNI, 암호화를 어디에서 풀지 정하는 방법, `openssl`과 `curl`로 확인하는 방법으로 이어 간다.

## HTTPS가 지키는 것

HTTPS는 HTTP와 다른 프로토콜이 아니라, HTTP를 TLS 위에서 주고받는 것이다. TCP로 연결을 맺고, 그 위에서 TLS로 키를 정한 뒤, HTTP 요청과 응답을 암호화해 보낸다. TLS가 맡는 일은 세 가지다.

| 지키는 것 | 뜻 | 쓰는 방법 |
| --- | --- | --- |
| 기밀성 | 중간에서 내용을 읽을 수 없음 | 대칭키 암호화 |
| 무결성 | 중간에서 내용을 바꾸면 드러남 | 인증된 암호화(AEAD)의 인증 태그 |
| 서버 인증 | 접속하려던 서버가 맞음 | 인증서와 서명 |

모든 것이 숨겨지지는 않는다. 다음 정보는 HTTPS를 써도 네트워크 중간에서 보인다.

- 접속한 서버의 IP 주소와 포트
- 접속하려는 도메인 이름. 뒤에서 다룰 SNI에 들어 있다.
- 주고받은 데이터의 양과 시각

경로, 쿼리 문자열, 헤더, 쿠키, 본문은 모두 암호화된다. 다만 URL은 서버의 접근 로그와 브라우저 기록에 그대로 남으므로, HTTPS를 쓰더라도 비밀값을 URL에 넣지 않는다.

## TLS 1.3 핸드셰이크

데이터를 보내기 전에 키를 정하고 서버를 확인하는 과정을 **핸드셰이크(Handshake)**라고 한다. 현재 표준인 TLS 1.3은 [RFC 9846](https://www.rfc-editor.org/rfc/rfc9846.html)에 정의되어 있고, 메시지는 다음 순서로 오간다.

![TCP 연결 뒤 클라이언트가 ClientHello를, 서버가 ServerHello를 보내 키를 정하고, 그다음 인증서와 서명과 Finished, HTTP 요청과 응답이 암호화되어 오가는 순서](./images/network-tls-https-1.svg)

### 키를 정하는 방법

많은 데이터를 암호화할 때는 양쪽이 같은 키를 쓰는 대칭키 방식이 빠르다. 문제는 그 키를 상대에게 보내는 방법이다. 키를 그대로 보내면 중간에서 함께 읽힌다.

TLS 1.3은 키를 보내지 않고 양쪽에서 따로 계산한다. 클라이언트와 서버는 접속할 때마다 임시 비밀값을 하나씩 만들고, 그 값에서 계산한 공개값만 `ClientHello`와 `ServerHello`에 담아 교환한다. 자기 비밀값과 상대의 공개값을 합쳐 계산하면 양쪽에서 같은 결과가 나온다. 중간에서 공개값 두 개를 모두 보더라도 비밀값이 없으면 같은 결과를 계산할 수 없다. 이 방식을 Diffie-Hellman 키 교환이라고 한다.

임시 비밀값은 연결이 끝나면 버린다. 그래서 서버의 개인키가 나중에 유출되어도 전에 저장해 둔 통신을 풀 수 없다. 이 성질을 순방향 비밀성이라고 한다.

클라이언트가 첫 메시지에 공개값을 미리 담으므로 한 번 왕복하면 키가 정해지고, 두 번째로 보낼 때 HTTP 요청을 함께 보낼 수 있다. TLS 1.2에서는 키를 정하는 데 두 번 왕복했다. TCP 연결에도 한 번의 왕복이 들어가므로 서버가 멀수록 차이가 커지고, 한 번 맺은 연결을 다시 쓰는 효과도 커진다.

### 서버를 확인하는 방법

키를 정한 것만으로는 상대가 누구인지 알 수 없다. 중간에 있는 공격자와 키를 정했을 수도 있다. 그래서 서버는 암호화가 시작되자마자 세 가지 메시지를 보낸다.

| 메시지 | 내용 | 클라이언트가 확인하는 것 |
| --- | --- | --- |
| `Certificate` | 도메인 이름과 공개키가 적힌 인증서 | 믿을 수 있는 기관이 발급했는지 |
| `CertificateVerify` | 지금까지의 핸드셰이크 전체에 개인키로 한 서명 | 인증서의 주인이 맞는지 |
| `Finished` | 정한 키로 계산한 핸드셰이크 전체의 확인 값 | 중간에 바뀐 메시지가 없는지 |

인증서는 누구에게나 보내는 공개 문서이므로 인증서를 가지고 있다는 것만으로는 부족하다. 서버는 이번 핸드셰이크 내용에 개인키로 서명해야 하고, 클라이언트는 인증서에 적힌 공개키로 그 서명을 확인한다. 다른 곳에서 인증서를 복사해 온 서버는 개인키가 없으므로 여기에서 걸린다.

## 인증서 검증

클라이언트는 받은 인증서에서 세 가지를 확인한다. 하나라도 어긋나면 연결을 끊는다.

### 발급한 기관

클라이언트는 모든 서버의 인증서를 알 수 없으므로, 믿을 수 있는 인증 기관(CA)의 목록만 가지고 있다. 서버 인증서는 보통 이 목록의 루트 CA가 직접 서명하지 않고 중간 CA가 서명한다.

![서버가 보낸 서버 인증서를 중간 CA가, 중간 인증서를 루트 CA가 서명했고 루트 인증서는 클라이언트가 보관하는 인증서 체인](./images/network-tls-https-2.svg)

서버는 서버 인증서와 중간 인증서를 함께 보내고, 클라이언트는 서명을 따라가 자기 목록에 있는 루트 인증서에 닿는지 확인한다. 서버에 중간 인증서를 빠뜨리면 브라우저에서는 열리는데 `curl`이나 다른 서버에서는 실패할 수 있다. 일부 브라우저는 빠진 인증서를 따로 구해 오지만 대부분의 프로그램은 그렇게 하지 않는다.

### 이름과 기간

발급 기관을 믿을 수 있어도 다른 도메인의 인증서라면 소용이 없다. 클라이언트는 접속하려는 도메인이 인증서의 `subjectAltName`에 있는지 확인한다. 예전에는 `CN` 필드도 보았지만 [지금 표준](https://www.rfc-editor.org/rfc/rfc9525.html)에서는 쓰지 않는다. `*.example.com`은 `api.example.com`에 맞지만 `example.com`이나 `a.b.example.com`에는 맞지 않는다.

마지막으로 현재 시각이 `notBefore`와 `notAfter` 사이에 있는지 본다. 인증서는 기간이 정해져 있으므로 만료되기 전에 새로 받아 서버에 적용해야 한다. 새 인증서를 받아 두고도 서버 프로세스가 옛 파일을 계속 쓰면 만료 오류가 나므로, 갱신과 다시 읽기를 함께 자동화한다.

## SNI

IP 하나에서 여러 도메인을 서비스하면 서버는 인증서도 도메인마다 따로 가진다. HTTP의 `Host` 헤더는 암호화된 뒤에 도착하므로, 어떤 인증서를 보낼지 정하는 데 쓸 수 없다. 그래서 클라이언트는 `ClientHello`에 접속하려는 도메인 이름을 적어 보낸다. 이것이 [SNI(Server Name Indication)](https://www.rfc-editor.org/rfc/rfc6066.html)다.

`ClientHello`는 키를 정하기 전에 보내므로 SNI는 암호화되지 않는다. 회사 방화벽이 HTTPS 내용을 풀지 않고도 도메인별로 접속을 막을 수 있는 것은 이 때문이다. 이 이름까지 암호화하는 [ECH](https://www.rfc-editor.org/rfc/rfc9849.html)가 2026년에 표준이 되었으며, 클라이언트와 서버, DNS가 모두 지원해야 쓸 수 있다.

IP 주소로 접속하거나 오래된 클라이언트를 쓰면 SNI가 없을 수 있고, 이때 서버는 기본 인증서를 보낸다. 도메인을 새로 연결했는데 엉뚱한 인증서가 보인다면 서버에 그 이름의 설정이 없어 기본 인증서가 나온 경우가 많다.

## TLS 종료 지점

암호화를 푸는 곳을 TLS 종료 지점이라고 한다. 서비스 앞에는 보통 로드밸런서나 Ingress 같은 프록시가 있으므로, 프록시에서 풀지 뒤의 서버까지 가져갈지 정해야 한다.

![프록시에서 TLS를 끝내고 HTTP로 넘기는 구성, 프록시에서 풀었다가 다시 암호화하는 구성, 프록시가 풀지 않고 통과시키는 구성의 비교](./images/network-tls-https-3.svg)

세 구성은 프록시가 내용을 볼 수 있는지와 인증서를 어디에서 관리하는지가 다르다.

| 구성 | 장점 | 단점 | 맞는 경우 |
| --- | --- | --- | --- |
| 종료 | 인증서를 한곳에서 관리. 경로로 나눌 수 있음 | 프록시 뒤의 구간은 평문 | 프록시와 서버가 같은 내부 네트워크에 있음 |
| 다시 암호화 | 모든 구간을 암호화. 경로로 나눌 수 있음 | 서버마다 인증서가 필요하고 두 번 암호화 | 내부 구간도 암호화해야 함 |
| 통과 | 프록시도 내용을 볼 수 없음 | 도메인으로만 나눌 수 있고 헤더를 추가할 수 없음 | 서버가 클라이언트 인증서를 직접 확인해야 함 |

프록시에서 종료하면 뒤의 서버에는 HTTP 요청이 도착한다. 서버가 원래 요청이 HTTPS였는지 알아야 할 때는 프록시가 추가하는 `X-Forwarded-Proto` 헤더를 본다. 이 값을 읽지 않으면 HTTPS로 접속한 사용자를 다시 HTTPS로 보내는 리다이렉트가 끝없이 반복될 수 있다. 이 헤더는 누구나 보낼 수 있으므로 앞의 프록시가 덮어쓴 값만 믿도록 설정한다.

쿠버네티스에서는 Ingress가 종료 지점이 되는 구성이 많다. Ingress가 도메인과 경로로 요청을 나누는 방법은 [Kubernetes Resource 관리 3 - Service와 Ingress](/posts/kubernetes-3-service-ingress/)에서, 서비스끼리 인증서로 서로를 확인하는 방식과 다른 방법의 비교는 [서버끼리 보내는 요청 인증하기](/posts/backend-7-service-token/)에서 다룬다.

## openssl과 curl로 확인하기

### 인증서와 서버 준비하기

검증에 성공하는 경우와 실패하는 경우를 모두 보기 위해 CA와 인증서를 직접 만든다. 명령은 `openssl`과 `curl`을 설치한 `debian:trixie-slim` 컨테이너에서 실행한다. OpenSSL 버전은 3.5다.

먼저 CA를 만들고, `shop.test`와 `api.test`의 인증서에 서명한다. 기간이 지난 인증서도 하나 만든다.

```bash
openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:P-256 -noenc -days 365 \
  -subj "/CN=Local Test CA" -keyout ca.key -out ca.crt

for name in shop api; do
  openssl req -newkey ec -pkeyopt ec_paramgen_curve:P-256 -noenc -subj "/CN=$name.test" \
    -addext "subjectAltName=DNS:$name.test" -keyout $name.key -out $name.csr
  openssl x509 -req -in $name.csr -CA ca.crt -CAkey ca.key -days 30 \
    -copy_extensions copy -out $name.crt
done

openssl x509 -req -in shop.csr -CA ca.crt -CAkey ca.key -copy_extensions copy \
  -not_before 20260101000000Z -not_after 20260201000000Z -out expired.crt
```

9443번 포트의 서버는 기본으로 `api.test`의 인증서를 보내고, SNI가 `shop.test`이면 그 인증서를 보낸다. 9444번 포트의 서버는 기간이 지난 인증서를 보낸다.

```bash
openssl s_server -accept 9443 -www -cert api.crt -key api.key \
  -servername shop.test -cert2 shop.crt -key2 shop.key > server.log 2>&1 &
openssl s_server -accept 9444 -www -cert expired.crt -key shop.key > expired.log 2>&1 &
```

### 핸드셰이크 메시지 보기

`openssl s_client`의 `-msg`는 주고받은 메시지를 출력한다. `>>>`가 클라이언트가 보낸 것이다.

```console
$ openssl s_client -connect 127.0.0.1:9443 -servername shop.test -CAfile ca.crt -msg < /dev/null 2> /dev/null | grep Handshake
>>> TLS 1.3, Handshake [length 060a], ClientHello
<<< TLS 1.3, Handshake [length 04ba], ServerHello
<<< TLS 1.3, Handshake [length 000a], EncryptedExtensions
<<< TLS 1.3, Handshake [length 0197], Certificate
<<< TLS 1.3, Handshake [length 004f], CertificateVerify
<<< TLS 1.3, Handshake [length 0034], Finished
>>> TLS 1.3, Handshake [length 0034], Finished
```

`EncryptedExtensions`는 그림에서 뺀 메시지로, HTTP/2를 쓸지 같은 나머지 설정이 들어 있다. `-brief`를 붙이면 정해진 방식과 검증 결과만 볼 수 있다.

```console
$ openssl s_client -connect 127.0.0.1:9443 -servername shop.test -verify_hostname shop.test -CAfile ca.crt -brief < /dev/null
Protocol version: TLSv1.3
Ciphersuite: TLS_AES_256_GCM_SHA384
Peer certificate: CN=shop.test
Verification: OK
Verified peername: shop.test
Negotiated TLS1.3 group: X25519MLKEM768
```

출력에서 필요한 줄만 옮겼다. `X25519MLKEM768`은 기존 키 교환과 양자 컴퓨터에 대비한 키 교환을 함께 쓰는 방식이고, OpenSSL 3.5는 이것을 먼저 제안한다.

### SNI로 인증서 고르기

같은 IP와 포트에 SNI만 바꿔 접속하면 서로 다른 인증서가 온다.

```console
$ for name in shop api; do
>   openssl s_client -connect 127.0.0.1:9443 -servername $name.test < /dev/null 2> /dev/null | openssl x509 -noout -subject
> done
subject=CN=shop.test
subject=CN=api.test
```

운영 중인 서버의 인증서와 만료일을 확인할 때도 같은 방법을 쓴다. 뒤의 명령에 `-dates -ext subjectAltName`을 붙이면 기간과 도메인 목록이 나온다.

### 검증 실패 구분하기

`curl`로 성공하는 요청과 실패하는 요청을 차례로 보낸다. `--connect-to ::127.0.0.1:9443`은 도메인은 그대로 두고 접속할 곳만 바꾸는 옵션이다.

```console
$ curl -sS -o /dev/null -w '%{http_code}\n' --cacert ca.crt --connect-to ::127.0.0.1:9443 https://shop.test/
200
$ curl -sS --connect-to ::127.0.0.1:9443 https://shop.test/
curl: (60) SSL certificate problem: unable to get local issuer certificate
$ curl -sS --cacert ca.crt --connect-to ::127.0.0.1:9443 https://pay.test/
curl: (60) SSL: no alternative certificate subject name matches target hostname 'pay.test'
$ curl -sS --cacert ca.crt --connect-to ::127.0.0.1:9444 https://shop.test/
curl: (60) SSL certificate problem: certificate has expired
```

첫 번째 실패는 CA를 알려 주지 않아서, 두 번째는 인증서에 없는 이름이라서, 세 번째는 기간이 지나서 생겼다. 실패한 출력은 첫 줄만 옮겼다. 세 가지 모두 종료 코드는 60이므로 문장을 읽어야 원인을 알 수 있다.

`-k` 옵션을 붙이면 세 요청 모두 성공한다. 이때는 암호화만 되고 상대를 확인하지 않으므로, 중간에서 다른 서버가 대신 답해도 알 수 없다. 사설 CA를 쓰는 환경이라면 검증을 끄지 말고 `--cacert`나 시스템의 CA 목록에 그 CA를 추가한다.

## 정리

처음 만난 두 쪽은 임시 공개값을 교환해 같은 키를 계산하고, 서버는 인증서와 개인키 서명으로 자신이 그 도메인의 주인임을 보인다. HTTPS 연결이 실패하면 검증을 끄기 전에 어느 확인에서 막혔는지부터 본다.

| 오류 | 막힌 곳 | 할 일 |
| --- | --- | --- |
| `unable to get local issuer certificate` | 발급 기관 | 서버가 중간 인증서를 보내는지, 클라이언트에 CA가 있는지 확인 |
| `no alternative certificate subject name matches` | 이름 | 인증서의 `subjectAltName`과 서버의 도메인 설정 확인 |
| `certificate has expired` | 기간 | 새 인증서를 적용하고 서버가 다시 읽었는지 확인 |

암호화를 푸는 위치는 경로로 요청을 나눠야 하면 프록시로 정하고, 내부 구간까지 지켜야 하면 프록시에서 다시 암호화한다. 프록시에서 풀면 프록시의 시간 제한도 연결에 적용된다. 오래 열어 두는 연결에서 이 값을 맞추는 방법은 [SSE로 작업 완료 알림 보내기](/posts/realtime-1-sse/)에서 다룬다.
