---
title: "Container와 Docker 이해하기"
date: 2026-08-23T02:42:52.665+09:00
series: cloud-native
description: "Container가 가벼운 이유와 Image Layer, Dockerfile, Volume, Docker CLI, Podman 정리하기."
---

앞서 클라우드 네이티브에 대해 다루며, **Container와 Container Orchestration**에 대해서 간단하게 알아본 바 있다.

당시에는

> Container는 VM보다 가볍고, 애플리케이션을 빠르고 일관된 환경에서 실행할 수 있게 해준다.

정도로 큰 그림을 살펴봤다.

이번에는 여기서 조금 더 들어가,

> **Container는 왜 가벼운지, Docker Image와 Container는 실제로 어떤 관계인지, Dockerfile은 왜 필요한지**

를 중심으로 알아보자.

---

## 컨테이너 기술 및 도구 이해

### Container

#### 정의

Container는 애플리케이션과 실행에 필요한 환경을 **격리된 하나의 실행 단위**로 구성하는 기술이다.

이 단위에는 애플리케이션 코드와 함께 관련 구성 파일, 라이브러리, 실행에 필요한 종속성이 묶여 있다.

그런데 단순히

> "VM보다 가벼운 실행 환경"

정도로만 이해하면 Container의 특징이 왜 만들어지는지 잘 와닿지 않는다.

이를 이해하기 위해서는 VM과 Container가 **각각 무엇을 해결하려 했는지**부터 볼 필요가 있다.

---

#### VM은 무엇을 해결했고, Container는 무엇을 해결했을까?

##### Hypervisor vs Container

![VM은 Hypervisor 위에서 앱마다 Guest OS를 두고 Container는 Container Engine 위에서 앱과 Bin/Libs만 두는 구조 비교](./images/container-docker-1.svg)

Hypervisor 기반 VM은 하나의 물리 서버를 여러 개의 가상 서버처럼 사용할 수 있도록 만든다.

```text
Physical Server
      ↓
Hypervisor
      ↓
 ┌────┼────┐
VM 1  VM 2  VM 3
```

즉,

> **VM은 물리적인 Infrastructure 자원을 효율적으로 나누어 사용하는 문제를 해결했다.**

하지만 각각의 VM은 자신만의 Guest OS와 Kernel을 가지기 때문에,

```text
VM 1
Application
Runtime
Guest OS
Guest Kernel

VM 2
Application
Runtime
Guest OS
Guest Kernel
```

처럼 각각 하나의 독립된 컴퓨터를 실행하는 것에 가깝다.

Application 관점에서는 VM을 하나 만들 때마다 여전히

```text
OS 환경 준비
    ↓
Runtime 설치
    ↓
Library 설치
    ↓
환경 설정
    ↓
Application 배포
```

와 같은 과정이 필요하다.

Container는 여기에서 접근 방법을 바꾼다.

---

#### Container는 Linux Kernel을 공유한다

Container는 VM처럼 실행 단위마다 자신의 Kernel을 하나씩 가지지 않는다.

대신 여러 Container가 **Host의 Linux Kernel을 공유한다.**

```text
Container A      Container B      Container C
───────────      ───────────      ───────────
Application      Application      Application
Runtime / Lib    Runtime / Lib    Runtime / Lib
────────────────────────────────────────────
                Linux Kernel
────────────────────────────────────────────
                    Host
```

Container Image에는

* Application
* Runtime
* Library
* Binary
* 각종 User Space File

등이 들어가지만, VM처럼 별도의 Guest Kernel을 하나씩 실행하지 않는다.

이 때문에 Container를 실행하는 것은

> 새로운 컴퓨터 하나를 Boot하는 것

보다

> **이미 실행 중인 Linux Kernel 위에 격리된 Application Process를 하나 더 실행하는 것**

에 가깝다.

그래서 일반적으로 VM에 비해

* 실행이 빠르고
* 필요한 용량이 작으며
* 하나의 Host에서 더 많은 실행 단위를 운영할 수 있다.

> 즉 Container가 가벼운 핵심적인 이유는 단순히 파일 몇 개가 적어서가 아니라,
> **각 Container마다 OS Kernel을 별도로 Boot하지 않고 Host Kernel을 공유하기 때문이다.**

---

#### mac 에서 Docker의 동작방식

여기서 한 가지 의문이 생긴다.

Linux Container가 Linux Kernel을 공유한다면,

```bash
docker run ubuntu
```

를 macOS에서는 어떻게 실행할 수 있을까?

macOS는 Linux Kernel이 아니라 **XNU Kernel**을 사용한다.

따라서 Linux Container가 macOS Kernel 위에서 직접 실행되는 것은 아니다.

Docker Desktop이 내부적으로 Linux 환경을 제공한다.

```text
macOS
XNU Kernel
    │
    ▼
Docker Desktop
    │
    ▼
Linux VM
Linux Kernel
    │
    ├── Container A
    ├── Container B
    └── Container C
```

여기서 중요한 것은

> **Container가 반드시 VM을 요구하는 것이 아니다.**

Linux Container가 필요로 하는 것은 **Linux Kernel**이다.

Linux Server에서는 Host Kernel을 그대로 사용할 수 있고,

macOS처럼 Linux Kernel이 없는 환경에서는 Docker Desktop이 Linux VM을 이용해 필요한 Kernel 환경을 만들어주는 것이다.

따라서 VM과 Container는 반드시 경쟁 기술이라고 볼 필요도 없다.

```text
VM
→ Infrastructure를 가상화

Container
→ Application 실행 환경을 격리
```

서로 다른 계층의 문제를 해결한다고 보는 것이 더 정확하다.

---

#### 특징

이러한 구조를 바탕으로 Container는 다음과 같은 특징을 가진다.

* Application과 실행 환경을 하나의 Image로 만들 수 있다.
* Image를 이용해 개발/테스트/운영 환경의 일관성을 높일 수 있다.
* VM에 비해 가볍고 빠르게 생성·종료할 수 있다.
* 각각의 Application을 서로 격리된 실행 단위로 관리할 수 있다.
* Image 단위로 빌드하고 배포할 수 있어 CI/CD와 잘 결합된다.
* 실행 단위를 빠르게 추가하거나 제거할 수 있어 Cloud 환경의 확장 방식과 잘 어울린다.

Container를 사용할 때 얻는 장점으로는 다음과 같은 것도 있다.

* 개발과 운영의 관심사 분리 : Image를 빌드 시점에 만들어 Application을 Infrastructure와 분리한다.
* 가시성(observability) : OS 수준의 정보뿐 아니라 Application의 상태까지 볼 수 있다.
* 클라우드 및 OS 배포판 간 이식성 : 여러 OS 배포판과 클라우드 환경에서 실행할 수 있다.
* 애플리케이션 중심 관리 : 가상 하드웨어 위의 OS가 아니라 OS 위의 Application을 기준으로 관리한다.
* 느슨하게 연결되고, 분산되고, 유연한 구성 : Application을 작고 독립적인 단위로 나누어 배포하고 관리할 수 있다.

---

### Container Engine & Container Runtime

앞에서 Container는

> Host Kernel을 공유하면서 격리된 Process를 실행한다.

고 했다.

그렇다면 실제로

```text
Image를 가져오고
↓
격리 환경을 만들고
↓
Process를 실행하는 작업
```

은 누가 수행할까?

여기에서 **Container Engine과 Container Runtime**이 등장한다.

---

#### Container Engine

Container Engine은 사용자가 Container를 편하게 다룰 수 있도록 API나 CLI 등을 제공하는 관리 계층이다.

예를 들어 사용자가

```bash
docker run nginx
```

를 실행하면 Container Engine은

```text
Image 존재 여부 확인
        ↓
필요하면 Registry에서 Pull
        ↓
Container 실행 설정 구성
        ↓
Runtime에 실행 요청
```

과 같은 작업을 처리한다.

Docker Engine이나 Podman 등이 이런 Container 관리 도구에 해당한다.

> **Container Engine은 사용자의 요청을 받아 Image, Container, Network, Volume 등의 자원을 관리하고 실제 Container 실행을 Runtime에 요청하는 계층**이라고 이해할 수 있다.

---

#### Container Runtime

Container Runtime은 실제 Container 실행에 더 가까운 역할을 담당한다.

Engine으로부터

* Root File System
* 실행할 Process
* Container 설정

등을 전달받고, Linux Kernel 기능을 이용해 격리 환경을 구성한 뒤 Process를 실행한다.

```text
사용자
  │
  ▼
Docker CLI
  │
  ▼
Docker Engine
  │
  ▼
Container Runtime
  │
  ▼
Linux Kernel
  │
  ▼
Application Process
```

대표적으로 OCI 표준을 구현하는 `runc`가 실제 Container Process 생성에 사용되며, `containerd`와 같은 상위 Runtime이 Container Lifecycle을 관리한다.

결국 Container Runtime의 가장 중요한 역할을 단순화하면

> **Image를 기반으로 격리된 실행 환경을 만들고 그 안에서 Process를 시작하는 것**

이라고 할 수 있다.

---

##### 결국 Container는 Process를 실행한다

이 관점을 잡으면 Docker 명령도 조금 다르게 보인다.

```bash
docker run -it ubuntu /bin/bash
```

를 실행했다고 하자.

이것은

> Ubuntu 컴퓨터 한 대를 켰다.

보다는,

```text
Ubuntu Image 준비
      ↓
격리된 Container 환경 구성
      ↓
/bin/bash Process 실행
```

에 가깝다.

Container의 중심이 되는 Process가 종료되면 Container 역시 더 이상 실행 상태를 유지하지 않는다.

그래서 `/bin/bash`를 Main Process로 실행한 Container에서

```bash
exit
```

를 입력하면 Bash가 종료되고 Container도 `Exited` 상태가 된다.

이러한 **Process 관점**은 이후 `docker run`, `docker exec`, `CMD`, `ENTRYPOINT`를 이해할 때 중요하다.

---

### Docker

앞서 Container 자체의 동작 구조를 알아봤다면, 이제 대표적인 Container Platform인 **Docker**를 살펴보자.

#### 정의

Docker는 Application과 실행 환경을 **Image로 만들고**, 이를 이용하여 Container를 생성하고 실행할 수 있도록 도와주는 Container Platform이다.

Docker의 바탕이 되는 Docker Engine은 오픈 소스로 공개되어 있다.

Docker의 전체 흐름은 크게 다음과 같다.

```text
Dockerfile
    │
    │ build
    ▼
Docker Image
    │
    │ run
    ▼
Docker Container
```

그런데 이 세 가지를 단순히 정의로만 외우기보다 실제 관계를 이해하는 것이 중요하다.

---

#### Docker Image

![Dockerfile을 Build하면 Docker Image가 되고 Run하면 Docker Container가 되는 흐름 가운데 Docker Image 단계](./images/container-docker-2.svg)

Docker Image는 Container 실행에 필요한 File과 설정을 담아둔 **재사용 가능한 실행 환경**이다.

예를 들어

```bash
docker pull nginx
```

를 실행했다고 해서 Nginx가 실행된 것은 아니다.

단지

> Nginx Container를 만들 수 있는 Image를 가져온 것

이다.

---

#### Docker Container

![Dockerfile을 Build하면 Docker Image가 되고 Run하면 Docker Container가 되는 흐름 가운데 Docker Container 단계](./images/container-docker-3.svg)

Image를

```bash
docker run nginx
```

과 같이 실행하면 실제 Container가 만들어진다.

```text
Image
  │
  │ docker run
  ▼
Container
```

하나의 Image에서는 여러 개의 Container를 만들 수도 있다.

```text
               ┌─ Container A
Docker Image ──┼─ Container B
               └─ Container C
```

그런데 여기서 중요한 질문이 하나 생긴다.

> **하나의 Image를 여러 Container가 함께 사용한다면 각각의 Container에서 파일을 수정할 수 있는 이유는 무엇일까?**

이를 이해하려면 Docker Image의 **Layer 구조**를 알아야 한다.

---

#### Image의 Layer 구성

Docker Image는 하나의 거대한 덩어리라기보다 여러 개의 **Read Only Layer**가 쌓여 만들어진 구조에 가깝다.

```text
Docker Image

┌─────────────────┐
│ Application     │
├─────────────────┤
│ Runtime / Lib   │
├─────────────────┤
│ Base Image      │
└─────────────────┘

      Read Only
```

예를 들어

```dockerfile
FROM ubuntu:22.04

RUN apt-get update && apt-get install -y nginx

COPY index.html /var/www/html/
```

처럼 Image를 만들었다면,

개념적으로

```text
┌────────────────────┐
│ index.html         │ ← COPY
├────────────────────┤
│ nginx 관련 변경      │ ← RUN
├────────────────────┤
│ Ubuntu Base Layer  │ ← FROM
└────────────────────┘
```

와 같이 변경 내용이 Layer 형태로 쌓인다.

Layer를 사용하는 중요한 이유 중 하나는 **재사용**이다.

```text
Image A             Image B

Layer C             Layer D
Layer B ─────────── Layer B
Layer A ─────────── Layer A
```

동일한 Layer가 이미 존재한다면 다른 Image도 이를 재사용할 수 있다.

이 때문에 Image를 Pull할 때 이미 가지고 있는 Layer를 다시 받을 필요가 없고, Build 과정에서도 이전 Layer Cache를 활용할 수 있다.

---

##### Container의 수정 방법

Image 자체의 Layer는 기본적으로 Read Only다.

하지만 Image로 Container를 만들면 가장 위에 **Container만의 Writable Layer**가 추가된다.

```text
Container

┌─────────────────────┐
│ Writable Layer      │ ← Container 변경사항
├─────────────────────┤
│ Application Layer   │
├─────────────────────┤
│ Library Layer       │
├─────────────────────┤
│ Base Image Layer    │
└─────────────────────┘
        Read Only
```

그래서 Container 안에서

```bash
touch test.txt
```

를 하거나 파일을 수정할 수 있다.

원본 Image를 수정하는 것이 아니라,

> **해당 Container의 Writable Layer에 변경 내용을 기록하는 것**

이다.

따라서 같은 Image를 이용해 Container 두 개를 만들더라도

```text
Docker Image
   │
   ├─ Container A
   │     └─ Writable Layer A
   │
   └─ Container B
         └─ Writable Layer B
```

각 Container의 변경 사항은 서로 독립적이다.

이 구조가

> **Image는 실행 환경의 원본이고, Container는 그 위에 자신만의 변경 영역을 가진 실행 Instance다.**

라는 관계를 만들어준다.

---

### Dockerfile

#### Dockerfile 없이도 환경은 만들 수 있다

사실 Dockerfile이 없어도 Container 환경을 만들 수 있다.

예를 들어 Ubuntu Container를 실행한다.

```bash
docker run -it ubuntu:22.04 /bin/bash
```

그 안에서 직접

```bash
apt-get update
apt-get install -y python3
```

를 실행하고 Application File을 넣은 뒤

```bash
python3 webserver.py
```

를 실행하면 된다.

```text
Ubuntu
  +
Python
  +
Application
```

환경이 이미 만들어졌다.

즉,

> **Dockerfile이 없어서 Container를 구성하지 못하는 것은 아니다.**

문제는 이 과정을 사람이 직접 했다는 것이다.

새로운 Container에서도 같은 환경이 필요하다면 다시

```text
Container 실행
    ↓
Package 설치
    ↓
Runtime 설치
    ↓
File 복사
    ↓
환경 설정
    ↓
Application 실행
```

을 반복해야 한다.

다른 개발자가 같은 환경을 만들 때도 동일한 작업을 정확하게 수행해야 한다.

Dockerfile은 바로 이 문제를 해결한다.

---

#### Dockerfile

![Dockerfile을 Build하면 Docker Image가 되고 Run하면 Docker Container가 되는 흐름 가운데 Dockerfile 단계](./images/container-docker-4.svg)

Dockerfile은 **사람이 Container 안에서 직접 구성하던 Application 실행 환경을 코드로 선언하는 파일**이다.

앞에서 수동으로 했던 작업을

```dockerfile
FROM ubuntu:22.04

RUN apt-get update && \
    apt-get install -y python3

WORKDIR /app

COPY webserver.py .

CMD ["python3", "webserver.py"]
```

처럼 표현할 수 있다.

이후

```bash
docker build -t webserver:1.0 .
```

으로 Image를 만들면,

```bash
docker run webserver:1.0
```

만으로 동일한 실행 환경을 반복해서 만들 수 있다.

> **Dockerfile의 핵심은 단순히 Image를 만드는 것이 아니라, 사람이 수동으로 구성하던 Application 실행 환경을 재현 가능한 코드로 바꾸는 것에 있다.**

---

#### 주요 Dockerfile 명령

기존에 살펴본 주요 명령은 다음과 같다.

* `FROM` : Image의 기반이 되는 Base Image 지정
* `WORKDIR` : 이후 명령을 수행할 작업 Directory 설정
* `COPY` : Build Context의 File을 Image로 복사
* `RUN` : Image Build 과정에서 명령 실행
* `ARG` : Build 시점에 사용할 변수
* `ENV` : Image/Container에서 사용할 환경 변수
* `EXPOSE` : Container가 사용할 Port에 대한 정보를 Image에 기록
* `CMD` : Container 실행 시 사용할 기본 명령 또는 인자
* `ENTRYPOINT` : Container가 기본적으로 실행할 프로그램 지정

여기서 중요한 점이 하나 있다.

**모든 Dockerfile 명령이 동일한 종류의 Layer를 만드는 것은 아니다.**

```text
File System을 변경
→ RUN
→ COPY
→ ADD
```

와

```text
실행 설정을 기록
→ CMD
→ ENTRYPOINT
→ ENV
→ EXPOSE
→ USER
...
```

는 역할이 다르다.

즉 Dockerfile은 단순한 Shell Script라기보다,

> **Image의 File System과 Container 실행 설정을 함께 정의하는 명세서**

에 가깝다.

---
#### Layer와 Stage


Dockerfile을 배우면서 헷갈리기 쉬운 개념이 **Layer와 Stage**다.

둘은 전혀 같은 개념이 아니다.

##### Layer

Layer는 앞에서 살펴본 것처럼

> **Image File System의 변경 단위** (주로 RUN, COPY, ADD 로 쌓인다)

다.

---

##### Stage

Stage는 Dockerfile에서 **`FROM`을 기준으로 시작되는 하나의 Build 환경**이다.

예를 들어,

```dockerfile
FROM node:22-alpine AS builder

WORKDIR /app

COPY package.json .
RUN npm install

COPY . .
RUN npm run build


FROM nginx:alpine

COPY --from=builder /app/dist /usr/share/nginx/html
```

가 있다고 하자.

구조는 다음과 같다.

```text
Stage 1 : Builder

Node Base
├─ WORKDIR Layer (/app 생성)
├─ COPY Layer
├─ npm install Layer
├─ Source Layer
└─ Build Layer
       │
       │ dist만 전달
       ▼

Stage 2 : Runtime

Nginx Base
└─ dist Layer
```

즉,

```text
Stage
└─ Layer
└─ Layer
└─ Layer
```

처럼 **하나의 Stage 안에 여러 Layer가 존재할 수 있다.**

---

#### Multi-Stage Build

위처럼 여러 Stage를 사용하는 방식을 **Multi-Stage Build**라고 한다.

Vue Application을 Build할 때는

```text
Node.js
npm
Source
node_modules
```

가 필요하지만,

Build가 끝난 운영 환경에서는 실제로

```text
dist/
```

안의 HTML, CSS, JavaScript만 있으면 된다.

따라서

```text
Stage 1

Build를 위해 필요한 모든 환경
        │
        │ build
        ▼
      dist
        │
        │ 필요한 결과물만 전달
        ▼

Stage 2

Nginx
+
dist
```

형태로 분리할 수 있다.

> **Multi-Stage의 핵심은 Stage를 여러 개 사용하는 것 자체가 아니라, Build에만 필요한 환경과 실제 Runtime 환경을 분리하여 최종 Image에는 필요한 결과물만 남기는 것이다.**

이를 통해

* 최종 Image 크기를 줄이고
* 불필요한 Build Tool을 제거하며
* Runtime Image의 구성을 단순하게 만들 수 있다.

---

### Container의 실행

앞에서 Container는 결국 **Process를 실행하는 환경**이라고 했다.

이 관점으로 Docker CLI의 몇 가지 명령을 보면 훨씬 이해하기 쉽다.

---

#### docker run

```bash
docker run -it ubuntu /bin/bash
```

은

```text
Ubuntu Image
     ↓
Container 생성
     ↓
/bin/bash Process 실행
```

을 의미한다.

`run`은 기존 Container를 단순히 켜는 것이 아니라,

> **Image를 기반으로 새로운 Container를 생성하고 Main Process를 실행한다.**

---

##### `-it`

여기서

```text
-i
→ STDIN을 열린 상태로 유지한다.

-t
→ Pseudo-TTY를 할당한다.

/bin/bash
→ 실제로 실행하는 Process다.
```

이다.

그래서

```bash
docker run -it ubuntu /bin/bash
```

를 실행하면

> 내 Terminal의 입력과 Container 안에서 실행되는 Bash Process를 연결하여 대화형으로 사용할 수 있다.

중요한 점은

> **`-it`가 Bash를 실행시키는 것이 아니다.**

Bash를 실행하는 것은 `/bin/bash`이고,

`-it`는 그 Process와 상호작용할 수 있는 Terminal 환경을 제공하는 옵션이다.

---

#### docker exec

이미 Nginx Container가 실행 중이라고 하자.

```text
Container
└─ nginx
```

여기에

```bash
docker exec -it nginx-container /bin/bash
```

를 실행한다.

이것은 기존 Nginx Process에 접속하는 것이 아니다.

같은 Container 안에서 **새로운 `/bin/bash` Process를 하나 더 실행하는 것**이다.

```text
Container

PID 1  nginx

PID N  /bin/bash
           ↑
        내 Terminal
```

그래서 Bash에서 `exit` 하더라도 Nginx Process가 살아 있다면 Container는 계속 실행된다.

```text
docker run
→ Container 생성 + Main Process 실행

docker exec
→ 실행 중인 Container 안에서 추가 Process 실행
```

으로 구분하면 된다.

---

#### CMD와 ENTRYPOINT

Container가 실행될 때 어떤 Process를 시작할 것인지 Docker Image에 기본값을 지정할 수 있다.

대표적인 것이 `CMD`와 `ENTRYPOINT`다.

예를 들어,

```dockerfile
ENTRYPOINT ["ping"]
CMD ["-c", "3", "localhost"]
```

라고 작성했다고 하자.

기본 실행은

```text
ENTRYPOINT        CMD
    ↓              ↓

   ping + -c 3 localhost
```

즉,

```bash
ping -c 3 localhost
```

가 된다.

그런데 사용자가

```bash
docker run image google.com
```

이라고 실행하면 CMD의 기본값 대신 사용자가 넘긴 값이 사용된다.

```text
ENTRYPOINT       사용자 입력
    ↓                ↓

   ping      +   google.com
```

결과적으로

```bash
ping google.com
```

이 실행된다.

간단하게 구분하면

```text
ENTRYPOINT
→ 이 Container가 기본적으로 실행할 프로그램

CMD
→ 기본 명령 또는 ENTRYPOINT에 전달할 기본 인자
```

정도로 이해하면 좋다.

---

### Container와 데이터

Container에는 Image 위에 **Writable Layer**가 존재한다고 했다.

MariaDB가 Container 내부에 데이터를 저장한다고 생각해보자.

```text
Container

Writable Layer
└─ /var/lib/mysql
```

문제는 Container를 삭제하면 이 Writable Layer 역시 Container와 함께 사라진다는 것이다.

```text
Container 삭제
       ↓
Writable Layer 삭제
       ↓
DB Data 삭제
```

Application Container는 같은 Image로 다시 만들면 되지만,

DB의 중요한 Data까지 함께 사라지면 안 된다.

그래서

> **Application의 생명주기와 Data의 생명주기를 분리해야 한다.**

공식 MariaDB Image는 `/var/lib/mysql`을 Volume으로 선언해 두어서, 아무것도 지정하지 않으면 이름 없는 **익명 Volume**에 데이터가 저장된다. 하지만 새 Container를 만들면 새 익명 Volume이 생기고 이전 데이터가 자동으로 이어지지 않는다. 그래서 저장할 위치를 직접 정해 연결한다.

---

#### Volume

Volume은 Container 외부의 저장 공간을 Container 내부 Directory에 연결하는 방식이다.

예를 들어,

```bash
docker run -d \
  --name mariadb \
  -e MARIADB_ROOT_PASSWORD=<비밀번호> \
  -v $(pwd)/db-data:/var/lib/mysql \
  mariadb:latest
```

라고 실행하면

```text
Host

./db-data
    │
    │ Mount
    ▼

Container

/var/lib/mysql
```

형태로 연결된다.

MariaDB는 여전히 `/var/lib/mysql`에 데이터를 저장한다고 생각하지만,

실제 데이터는 Host의 `./db-data`에 유지된다.

따라서 Container를 삭제하더라도 데이터는 남을 수 있다.

> 위 예시처럼 Host의 경로를 직접 연결하는 방식을 Docker에서는 **Bind Mount**라고 부른다. `-v db-data:/var/lib/mysql`처럼 경로 대신 이름을 적으면 저장 위치까지 Docker가 관리하는 **Volume**이 연결된다.

Container와 Volume을 이해할 때 중요한 관점은 이것이다.

```text
Application 실행 환경
→ Container

보존해야 할 Data
→ Volume
```

> **Container를 오래 살려서 데이터를 보존하는 것이 아니라, Container는 언제든 다시 만들 수 있게 하고 보존해야 할 State는 외부로 분리한다.**

이러한 사고방식은 이후 Kubernetes의 Pod와 Persistent Volume을 이해할 때도 그대로 이어진다.

---

### 타사 Container Engine - Podman

> **Podman**

Podman은 Docker와 유사하게 Container와 Image를 관리할 수 있는 Container Engine이며, 대표적인 특징 중 하나로 **Daemonless 구조**를 가진다.

* Podman이라는 이름은 POD MANager에서 왔다.
* 리눅스 시스템에서 컨테이너와 컨테이너 이미지를 실행, 관리, 배포할 수 있도록 설계되었다.
* Daemon은 서비스 요청에 응답하기 위해 오랫동안(long-running) 실행되는 백그라운드 프로세스다. Podman은 이런 Daemon 없이 동작한다.
* root 권한이 없는(Rootless) 사용자도 컨테이너와 Pod를 실행할 수 있어 컨테이너 환경에 접근하기 쉽고 보안 리스크를 줄일 수 있다.
* OCI(Open Container Initiative) 표준을 준수하며, 거의 대부분의 CLI 명령이 Docker와 동일하다.
* 컨테이너를 관리하기 위한 RESTful API도 제공한다.

![Docker는 CLI가 Docker daemon을 거쳐 registry, image, container, kernel을 다루고 Podman은 daemon 없이 직접 다루는 구조 비교](./images/container-docker-5.svg)

**Docker 방식**

![docker build, pull, run 요청이 모두 docker daemon으로 모이고 daemon이 Registry에서 이미지를 받아 Images와 Containers를 관리하는 구조](./images/container-docker-6.svg)

**Podman 방식**

![podman build와 pull은 Images로, podman run은 Containers로 바로 이어지고 Registry의 이미지가 Images를 거쳐 Container가 되는 구조](./images/container-docker-7.svg)

Docker와 내부 구조에는 차이가 있지만,

```text
Image
→ Container
→ Process
```

라는 Container의 기본적인 사고방식을 이해하고 있다면 다른 Container Engine 역시 훨씬 쉽게 이해할 수 있다.

---

### Docker CLI

Docker CLI는 일반적으로

```bash
docker [command] [options]
```

형태로 사용한다.

명령어 자체를 모두 외우기보다 **지금 내가 Image를 다루는지, Container를 다루는지**를 구분하는 것이 중요하다.

**버전 확인과 로그인**

```console
# Docker 버전 정보를 표시
# docker version [options]
$ docker version
Client: Docker Engine - Community
 Version:           26.1.3
 API version:       1.45
 Go version:        go1.21.10
 Git commit:        b72abbb
 Built:             Thu May 16 08:33:29 2024
 OS/Arch:           linux/amd64
 Context:           default
```

```console
# Container Registry에 로그인 (로그아웃은 docker logout)
# docker login [options] [registry]
$ docker login -u ubuntu docker.io
Password:
Login Succeeded
```

`-u`를 적지 않고 Docker Hub에 로그인하면 최근 버전에서는 웹 브라우저로 인증하는 방식이 기본이다.

**Image를 다루는 명령**

```bash
# Dockerfile을 사용하여 Image 빌드
# docker build [options] context
$ docker build .
$ docker build -f [Containerfile.simple] .
$ docker build --tag [imageName]:latest .
```

```bash
# 로컬 Image에 새로운 이름 추가
# docker tag image[:tag] target-name[:tag]
$ docker tag 0e3bbc2 fedora:latest
$ docker tag httpd myregistryhost:5000/fedora/httpd:v2
$ docker tag edu-msa-board ${도커허브 ID}/edu-msa-board
```

```bash
# Registry에서 Image 가져오기
# docker pull [options] name[:tag]
$ docker pull quay.io/username/myimage

# Registry를 적지 않으면 Docker Hub에서 가져온다
$ docker pull fedora
```

```bash
# 로컬 스토리지의 Image를 Registry로 보내기
# docker push [options] name[:tag]
$ docker push quay.io/docker/stable
$ docker push ${도커허브 ID}/edu-msa-board
```

**Container를 다루는 명령**

```bash
# Image로 새 Container 실행
# docker run [options] image [command [arg ...]]
$ docker run --read-only -i -t fedora /bin/bash
$ docker run -a stdin -a stdout -i -t fedora /bin/bash
$ docker run -it --ipc=host shm ipcs -m
```

```bash
# 실행 중인 Container에서 명령 실행
# docker exec [options] container command [arg ...]
$ docker exec -it [컨테이너 이름] bash
$ docker exec -it ctrID ls
$ docker exec -it -w /tmp myCtr pwd
$ docker exec --user root ctrID ls
```

```bash
# 실행 중인 Container 중지
# docker stop [options] container ...
$ docker stop [컨테이너 이름 / 컨테이너 ID]

# 실행 중인 Container 즉시 종료
# docker kill [options] container ...
$ docker kill [컨테이너 이름 / 컨테이너 ID]
$ docker kill --signal KILL [컨테이너 이름 / 컨테이너 ID]
```

```bash
# Container에 대한 정보 출력
# docker ps [options]
$ docker ps -a
$ docker ps -a -s

# Container 삭제
# docker rm [options] container ...
$ docker rm [컨테이너 이름]
$ docker rm -f [컨테이너 ID]
```

Podman은 명령이 거의 같지만 옵션까지 모두 같지는 않다. 아래 옵션과 표기는 Podman에만 있고 Docker에서 그대로 쓰면 오류가 난다.

| Podman | 하는 일 | Docker에서 같은 일을 할 때 |
|---|---|---|
| `podman stop -a` | 실행 중인 모든 Container 중지 | `docker stop $(docker ps -q)` |
| `podman stop --latest` | 마지막으로 만든 Container 중지 | `docker stop $(docker ps -lq)` |
| `podman stop --cidfile [파일 경로]` | 파일에 적힌 ID의 Container 중지 | `docker stop $(cat [파일 경로])` |
| `podman kill --cidfile [파일 경로]` | 파일에 적힌 ID의 Container 즉시 종료 | `docker kill $(cat [파일 경로])` |
| `podman kill --signal KILL -a` | 실행 중이거나 일시 정지된 모든 Container 즉시 종료 | `docker kill --signal KILL $(docker ps -q)` |
| `podman rm -f -a` | 모든 Container 강제 삭제 | `docker rm -f $(docker ps -aq)` |
| `podman rm -f --latest` | 마지막으로 만든 Container 강제 삭제 | `docker rm -f $(docker ps -lq)` |
| `podman ps --ns -a` | Namespace 정보까지 출력 | 같은 옵션 없음 |
| `podman push docker://quay.io/docker/stable` | 전송 방식을 적어 Push | `docker push quay.io/docker/stable` |

큰 흐름은 다음 정도로 기억하면 된다.

```text
Image
├─ pull
├─ build
├─ images
└─ rmi

Container
├─ run
├─ ps
├─ start
├─ stop
├─ exec
└─ rm
```

---

### Docker의 전체 흐름

지금까지의 내용을 한 번 연결해보자.

```text
Dockerfile
│
│ Application 실행 환경을 코드로 정의
▼

Docker Image
│
│ Read Only Layer들의 집합
▼

docker run
│
▼

Docker Container
│
├─ Main Process
│
└─ Writable Layer
│
├──── 필요한 외부 Data ────▶ Volume
│
└──── 여러 Container 운영 ─▶ Orchestration
```

결국 각 개념은 다음과 같이 연결된다.

> **Dockerfile은 사람이 수동으로 만들던 실행 환경을 재현 가능한 코드로 만든다.**

> **Image는 그 실행 환경을 Read Only Layer 형태로 저장한 결과물이다.**

> **Container는 Image를 기반으로 Writable Layer를 추가하고 실제 Process를 실행한다.**

> **Volume은 Container와 보존해야 할 Data의 생명주기를 분리한다.**

---

### Container가 많아진다면?

Container 몇 개 정도라면 Docker를 이용하여 직접 관리할 수 있다.

하지만 하나의 서비스가 수십, 수백 개의 Container로 구성되기 시작한다면 이야기가 달라진다.

```text
Frontend Container × N
Backend Container × N
AI Container × N
Database
Cache
...
```

관리자는

* 어떤 서버에서 Container를 실행할지
* Container가 죽으면 어떻게 복구할지
* 트래픽이 증가하면 몇 개를 더 실행할지
* 새로운 Version을 어떻게 배포할지
* Container 간 Network를 어떻게 연결할지

등을 지속적으로 관리해야 한다.

이러한 여러 Container의 **배포, 확장, 복구, 네트워크와 생명주기 관리 등을 자동화하는 것**을

**Container Orchestration**이라고 한다.

대표적인 플랫폼이 **Kubernetes**다.

Kubernetes는 컨테이너화된 워크로드와 서비스를 관리하기 위한 오픈소스 플랫폼이다. 이식성이 있고 확장 가능하며, 컨테이너화된 애플리케이션의 배포, 스케일링, 관리를 자동화한다.

```text
Docker / Container Runtime
→ Container를 실행

Kubernetes
→ 많은 Container가 원하는 상태로 동작하도록 관리
```

이번 글에서는 Kubernetes의 세부 리소스까지 들어가기보다는,

> **Docker를 통해 하나의 Container를 이해한 다음, 많은 Container를 운영하기 위해 Kubernetes가 등장한다.**

정도의 연결만 알아두자.

Kubernetes의 Cluster 구조와 Pod, Deployment, Service 등의 리소스는 이후 글에서 별도로 자세히 살펴본다.

---

### 마치며

Docker를 공부하기 전에는 Container를 단순히 VM보다 가벼운 가상환경 정도로 생각하기 쉽다.

하지만 실제 구조를 따라가보면,

```text
Linux Kernel 공유
        ↓
격리된 Process 실행
        ↓
Dockerfile로 실행 환경 정의
        ↓
Read Only Layer로 Image 구성
        ↓
Writable Layer를 가진 Container 실행
        ↓
State는 Volume으로 분리
```

라는 하나의 흐름으로 연결된다.

결국 Docker는 단순히 애플리케이션을 격리해서 실행하는 도구가 아니라,

**Application의 실행 환경을 재현 가능한 Image로 만들고,**
**이를 독립적인 Process 단위로 실행할 수 있도록 만드는 기술**

이라고 이해할 수 있다.

이제 하나의 Container가 어떻게 만들어지고 실행되는지는 알았다.

다음부터는 이러한 Container가 많아졌을 때,
이를 실제 서비스 환경에서 어떻게 관리할 것인지로 넘어가보자.
