---
title: "Container와 Docker 이해하기"
date: 2026-08-23T02:42:52.665+09:00
series: cloud-native
description: "Container가 VM보다 가벼운 이유와 Image Layer, Dockerfile로 Image를 만들고 실행하는 방법, 데이터를 보존하는 방법 정리하기. 부록으로 Docker CLI와 Podman."
---

같은 Application을 서버 여러 대에 올리려면 서버마다 OS를 준비하고 Runtime과 Library를 설치해야 한다. VM으로 서버를 나눠도 VM마다 같은 과정을 되풀이한다. Container는 실행 환경을 Image 하나로 묶어 이 과정을 줄이고, VM보다 빠르게 시작한다.

[클라우드 네이티브 이해하기](/posts/cloud-native-basics/)에서 Container와 Container Orchestration을 간단하게 알아봤다. 이 글에서는 Container가 VM보다 가벼운 이유, Docker Image와 Container의 관계, Dockerfile의 역할을 다루고, Container를 실행하고 데이터를 보존하는 방법으로 이어 간다. 자주 쓰는 Docker CLI 명령과 Podman은 부록에 모았다.

## Container가 VM보다 가벼운 이유

### Container의 정의

Container는 Application과 실행에 필요한 환경을 **격리된 하나의 실행 단위**로 구성하는 기술이다. 이 단위에는 Application 코드와 함께 관련 구성 파일, 라이브러리, 실행에 필요한 종속성이 묶여 있다.

### VM과 Container의 구조

VM은 앱마다 Guest OS를 두고, Container는 앱과 실행에 필요한 파일만 둔다.

![VM은 Hypervisor 위에서 앱마다 Guest OS를 두고 Container는 Container Engine 위에서 앱과 Bin/Libs만 두는 구조 비교](./images/container-docker-1.svg)

**Hypervisor**는 물리 서버의 자원을 나눠 여러 가상 머신(VM)을 만들고 실행하는 소프트웨어다. VM마다 자기 OS가 있어 독립된 컴퓨터처럼 동작한다. AWS의 EC2처럼 물리적 하드웨어를 분할해 제공하는 서비스가 여기에 해당한다.

![물리 서버 위의 Hypervisor가 VM 세 대를 나누어 실행하는 구조](./images/container-docker-8.svg)

VM은 물리적인 Infrastructure 자원을 효율적으로 나누어 쓰게 해 준다. 하지만 VM마다 Guest OS와 Kernel을 따로 가지기 때문에, Application 관점에서는 VM을 하나 만들 때마다 여전히 다음과 같은 과정이 필요하다.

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

Container는 Host Kernel을 공유하면서 Application과 실행에 필요한 환경을 작은 단위로 패키징함으로써 이 문제를 보완한다.

### Linux Kernel 공유

Container는 VM처럼 실행 단위마다 자신의 Kernel을 하나씩 가지지 않는다. 대신 여러 Container가 **Host의 Linux Kernel을 공유한다.**

![Container A, B, C가 각자 Application과 Runtime, Library를 가지고 Host의 Linux Kernel 하나를 함께 쓰는 구조](./images/container-docker-13.svg)

Container Image에 들어가는 것은 Application, Runtime, Library, Binary, 각종 User Space File 등이다. Container를 실행하면 새로운 컴퓨터를 Boot하지 않고, 이미 실행 중인 Linux Kernel 위에 격리된 Application Process를 하나 더 실행한다. 그래서 일반적으로 VM에 비해 실행이 빠르고, 필요한 용량이 작으며, 하나의 Host에서 더 많은 실행 단위를 운영할 수 있다.

### VM과 Container의 항목별 비교

Hypervisor를 하드웨어 위에 바로 올리면 구조가 조금 달라진다.

![Hypervisor는 하드웨어를 가상화해 OS와 애플리케이션을 함께 올리고, Container는 호스트 OS 하나 위에서 Application과 실행 환경만 묶는다](./images/cloud-services-4.svg)

앞에서 VM과 Container를 비교한 그림은 호스트 OS 위에 Hypervisor를 설치하는 방식(Type 2)이고, 이 그림은 하드웨어 위에 Hypervisor를 바로 올리는 방식(Type 1)이다.

| 구분 | Hypervisor | Container |
|---|---|---|
| 방식 | 하드웨어를 가상화해 가상 서버마다 OS를 따로 둔다 | 호스트 OS 하나의 커널을 공유하면서 실행 환경만 나눈다 |
| 장점 | 가상 서버마다 OS를 고를 수 있다. 가상 서버들이 OS 단위로 완전히 분리된다 | 호스트 하나에서 여러 리눅스 배포판 기반의 이미지를 동시에 쓸 수 있다. 복제하고 옮기기 쉽다 |
| 단점 | 가상 서버마다 OS가 필요해 하드웨어 리소스를 많이 쓴다. 부팅에 시간이 걸린다 | 커널을 공유하므로 각 운영체제의 이미지는 그 운영체제에서만 실행된다. Container 하나가 공격을 받으면 같은 호스트의 다른 Container도 위험해질 수 있다 |

시작 속도, 격리 수준 같은 항목별로 나눠 보면 다음과 같다.

| 항목      | VM (Hypervisor)    | Container                   |
| ------- | ------------------ | --------------------------- |
| 시작/종료   | 느림(수십 초~분)         | 빠름(수 ms~수 초)                |
| 밀도/자원효율 | 낮음                 | 높음                          |
| 격리/보안경계 | 강함(하드웨어 가상화)       | 중간(프로세스 격리)                 |
| OS 다양성  | 높음(이종 OS 가능)       | 낮음(커널 공유)                   |
| 이식성/배포  | 이미지 단위 배포도 가능, 무거움 | **OCI 이미지**로 매우 용이          |
| 운영 패턴   | IaaS/전통 워크로드       | **Kubernetes/CaaS·PaaS** 친화 |

### macOS와 Windows에서의 동작 방식

macOS는 Linux Kernel이 아니라 **XNU Kernel**을 사용하므로 Linux Container가 macOS Kernel 위에서 직접 실행되지 않는다. macOS에서도 `docker run ubuntu`를 실행할 수 있는 것은 Docker Desktop이 내부적으로 Linux VM을 이용해 필요한 Kernel 환경을 제공하기 때문이다. Windows에서도 마찬가지다.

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

Container가 반드시 VM을 요구하는 것은 아니다. Linux Container에 필요한 것은 Linux Kernel이므로, Linux Server에서는 Host Kernel을 그대로 사용한다. VM은 Infrastructure를 가상화하고 Container는 Application 실행 환경을 격리하므로, 둘은 서로 다른 계층의 문제를 해결한다.

### Container의 특징

이러한 구조를 바탕으로 Container는 다음과 같은 특징을 가진다.

* Application과 실행 환경을 하나의 Image로 만들 수 있다.
* Image를 이용해 개발/테스트/운영 환경의 일관성을 높일 수 있다.
* VM에 비해 가볍고 빠르게 생성·종료할 수 있다.
* 각각의 Application을 서로 격리된 실행 단위로 관리할 수 있다.
* Image 단위로 빌드하고 배포할 수 있어 CI/CD와 잘 결합된다.
* 실행 단위를 빠르게 추가하거나 제거할 수 있어 Cloud 환경의 확장 방식과 잘 어울린다.

Container를 사용할 때 얻는 장점으로는 다음과 같은 것도 있다.

* 개발과 운영의 관심사 분리 : 개발자는 Image를 빌드해 넘기고, 운영자는 그 Image를 어떤 Infrastructure에서 실행할지만 정하면 된다.
* 가시성(observability) : OS 지표와 함께 Application이 정상인지도 확인할 수 있다.
* 클라우드 및 OS 배포판 간 이식성 : Linux 배포판이나 클라우드가 달라도 같은 Image를 실행한다.
* Application 중심 관리 : 서버와 OS를 한 대씩 관리하는 대신 그 위에서 실행할 Application을 단위로 관리한다.
* 느슨하게 연결되고, 분산되고, 유연한 구성 : Application을 작은 단위로 나눠 두면 필요한 부분만 따로 배포하고 교체할 수 있다.

자료: [Kubernetes 문서, 쿠버네티스 개요](https://kubernetes.io/ko/docs/concepts/overview/)의 컨테이너 장점 가운데 일부를 정리

## Container Engine과 Container Runtime

Image를 가져오고, 격리 환경을 만들고, Process를 실행하는 작업은 **Container Engine과 Container Runtime**이 나눠 맡는다.

Container Engine은 사용자가 Container를 편하게 다룰 수 있도록 API나 CLI 등을 제공하는 관리 계층이다. Image, Container, Network, Volume 등의 자원을 관리하고, 실제 실행은 Runtime에 요청한다. Docker Engine이나 Podman이 여기에 해당한다. 예를 들어 사용자가 `docker run nginx`를 실행하면 Container Engine은 Image 존재 여부 확인 → 필요하면 Registry에서 Pull → Container 실행 설정 구성 → Runtime에 실행 요청과 같은 작업을 처리한다.

Container Runtime은 Engine으로부터 Root File System, 실행할 Process, Container 설정 등을 전달받고, Linux Kernel 기능을 이용해 격리 환경을 구성한 뒤 Process를 실행한다. `containerd`와 같은 상위 Runtime이 Container Lifecycle을 관리하고, OCI(Open Container Initiative) 표준을 구현하는 `runc`가 실제 Container Process를 생성한다. 이 계층은 [Container 깊게 알아보기](/posts/container-internals/)에서 자세히 다룬다.

## Docker Image와 Container의 관계

Docker는 Application과 실행 환경을 **Image로 만들고**, 이를 이용하여 Container를 생성하고 실행할 수 있도록 도와주는 Container Platform이다. Docker의 바탕이 되는 Docker Engine은 오픈 소스로 공개되어 있다. Docker의 전체 흐름은 크게 다음과 같다.

![Dockerfile을 Build하면 Docker Image가 되고 Run하면 Docker Container가 되는 흐름](./images/container-docker-2.svg)

### Docker Image

Docker Image는 Container 실행에 필요한 File과 설정을 담아둔 **재사용 가능한 실행 환경**이다. 예를 들어 `docker pull nginx`는 Nginx를 실행하지 않고, Nginx Container를 만들 수 있는 Image를 가져온다.

### Docker Container

Image를 `docker run nginx`로 실행하면 실제 Container가 만들어진다. 하나의 Image에서는 여러 개의 Container를 만들 수도 있다.

![Docker Image 하나로 Container A, B, C를 만드는 관계](./images/container-docker-9.svg)

하나의 Image를 여러 Container가 함께 사용하면서도 각각의 Container에서 파일을 수정할 수 있는 이유는 Docker Image의 **Layer 구조**에 있다.

### Image의 Layer 구성

Docker Image는 여러 개의 **Read Only Layer**가 쌓여 만들어진다.

![Application, Runtime과 Lib, Base Image가 쌓인 읽기 전용 Docker Image](./images/container-docker-10.svg)

예를 들어 다음과 같이 Image를 만들었다고 하자.

```dockerfile
FROM ubuntu:22.04

RUN apt-get update && apt-get install -y nginx

COPY index.html /var/www/html/
```

개념적으로 변경 내용이 다음과 같이 Layer 형태로 쌓인다.

![Dockerfile의 FROM, RUN, COPY가 각각 만든 Layer가 아래에서부터 쌓인 모습](./images/container-docker-11.svg)

동일한 Layer가 이미 존재한다면 다른 Image도 이를 재사용할 수 있다.

![Image A는 Layer A, B, C로, Image B는 Layer A, B, D로 되어 있고 Layer A와 B를 함께 쓰는 구조](./images/container-docker-14.svg)

그래서 Image를 Pull할 때 이미 가지고 있는 Layer를 다시 받을 필요가 없고, Build 과정에서도 이전 Layer Cache를 활용할 수 있다.

### Container의 Writable Layer

Image 자체의 Layer는 기본적으로 Read Only다. 하지만 Image로 Container를 만들면 가장 위에 **Container만의 Writable Layer**가 추가된다.

![읽기 전용 Image Layer 세 개 위에 Container의 쓰기 가능한 Layer가 하나 올라간 모습](./images/container-docker-12.svg)

그래서 Container 안에서 `touch test.txt`를 하거나 파일을 수정할 수 있다. 원본 Image를 수정하는 것이 아니라, 해당 Container의 Writable Layer에 변경 내용을 기록한다. 따라서 같은 Image를 이용해 Container 두 개를 만들더라도 각 Container의 변경 사항은 서로 독립적이다.

```text
Docker Image
   │
   ├─ Container A
   │     └─ Writable Layer A
   │
   └─ Container B
         └─ Writable Layer B
```

Image는 실행 환경의 원본이고, Container는 그 위에 자신만의 변경 영역을 가진 실행 Instance다.

## Dockerfile로 Image 만들기

### Dockerfile 없이 환경을 만드는 과정

Dockerfile이 없어도 Container 환경을 만들 수 있다. 예를 들어 Ubuntu Container를 실행한다.

```bash
docker run -it ubuntu:22.04 /bin/bash
```

그 안에서 직접 다음 명령을 실행하고 Application File을 넣은 뒤 `python3 webserver.py`를 실행하면 된다.

```bash
apt-get update
apt-get install -y python3
```

이렇게 하면 Ubuntu 위에 Python과 Application이 갖춰진 환경이 만들어진다. 하지만 사람이 직접 한 작업이라, 새로운 Container에서도 같은 환경이 필요하다면 다음 과정을 다시 반복해야 한다.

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

다른 개발자가 같은 환경을 만들 때도 동일한 작업을 정확하게 수행해야 한다.

### Dockerfile의 역할

Dockerfile은 **사람이 Container 안에서 직접 구성하던 Application 실행 환경을 코드로 선언하는 파일**이다. 앞에서 수동으로 했던 작업을 다음과 같이 표현할 수 있다.

```dockerfile
FROM ubuntu:22.04

RUN apt-get update && \
    apt-get install -y python3

WORKDIR /app

COPY webserver.py .

CMD ["python3", "webserver.py"]
```

이후 `docker build -t webserver:1.0 .`으로 Image를 만들면, `docker run webserver:1.0`만으로 동일한 실행 환경을 반복해서 만들 수 있다.

### 주요 Dockerfile 명령

자주 쓰는 명령은 다음과 같다.

* `FROM` : Image의 기반이 되는 Base Image 지정
* `WORKDIR` : 이후 명령을 수행할 작업 Directory 설정
* `COPY` : Build Context의 File을 Image로 복사
* `ADD` : `COPY`처럼 복사하면서, URL의 File을 내려받거나 Local tar File을 풀어 넣을 수도 있음
* `RUN` : Image Build 과정에서 명령 실행
* `ARG` : Build 시점에 사용할 변수
* `ENV` : Image/Container에서 사용할 환경 변수
* `EXPOSE` : Container가 사용할 Port에 대한 정보를 Image에 기록
* `USER` : 이후의 `RUN`과 Container를 실행할 사용자 지정
* `CMD` : Container 실행 시 사용할 기본 명령 또는 인자
* `ENTRYPOINT` : Container가 기본적으로 실행할 프로그램 지정

모든 Dockerfile 명령이 동일한 종류의 Layer를 만드는 것은 아니다. File System을 변경하는 명령과 실행 설정을 기록하는 명령은 역할이 다르다.

```text
File System을 변경
├─ RUN
├─ COPY
├─ ADD
└─ WORKDIR (Directory가 없으면 만든다)
```

```text
실행 설정을 기록
├─ CMD
├─ ENTRYPOINT
├─ ENV
├─ EXPOSE
└─ USER 등
```

### Layer와 Stage

Layer는 **Image File System의 변경 단위**(주로 RUN, COPY, ADD로 쌓인다)이고, Stage는 Dockerfile에서 **`FROM`을 기준으로 시작되는 하나의 Build 환경**이다. 하나의 Stage 안에 여러 Layer가 존재할 수 있다.

예를 들어, 다음 Dockerfile이 있다고 하자.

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

### Multi-Stage Build

위처럼 여러 Stage를 사용하는 방식을 **Multi-Stage Build**라고 한다. 위 예제처럼 Vue로 만든 Frontend를 Build할 때는 `Node.js`, npm, Source, `node_modules`가 필요하지만, Build가 끝난 운영 환경에서는 실제로 **dist/** 안의 HTML, CSS, JavaScript만 있으면 된다. 따라서 Build에만 필요한 환경과 실제 Runtime 환경을 분리하여, 최종 Image에는 필요한 결과물만 남긴다.

이를 통해 최종 Image 크기를 줄이고, 불필요한 Build Tool을 제거하며, Runtime Image의 구성을 단순하게 만들 수 있다.

## Container 실행하기

### docker run

`docker run`은 기존 Container를 켜는 것이 아니라, Image를 기반으로 새로운 Container를 생성하고 Main Process를 실행한다. 다음 명령을 실행했다고 하자.

```bash
docker run -it ubuntu /bin/bash
```

이 명령은 Ubuntu Image를 준비하고 격리된 Container 환경을 구성한 뒤 `/bin/bash` Process를 실행한다. Container의 중심이 되는 Process가 종료되면 Container 역시 더 이상 실행 상태를 유지하지 않는다. 그래서 `/bin/bash`를 Main Process로 실행한 Container에서 `exit`를 입력하면 Bash가 종료되고 Container도 `Exited` 상태가 된다.

명령에서 `-it`와 `/bin/bash`의 의미는 다음과 같다.

```text
-i
→ STDIN을 열린 상태로 유지한다.

-t
→ Pseudo-TTY를 할당한다.

/bin/bash
→ 실제로 실행하는 Process다.
```

그래서 `docker run -it ubuntu /bin/bash`를 실행하면 내 Terminal의 입력과 Container 안에서 실행되는 Bash Process를 연결하여 대화형으로 사용할 수 있다. Bash를 실행하는 것은 `/bin/bash`이고, `-it`는 그 Process와 상호작용할 수 있는 Terminal 환경을 제공하는 옵션이다.

### docker exec

이미 Nginx Container가 실행 중이라고 하자.

```text
Container
└─ nginx
```

여기에 `docker exec -it nginx-container /bin/bash`를 실행하면 기존 Nginx Process에 접속하는 것이 아니라, 같은 Container 안에서 새로운 `/bin/bash` Process를 하나 더 실행한다.

```text
Container
├─ PID 1  nginx
└─ PID N  /bin/bash ← 내 Terminal
```

그래서 Bash에서 `exit` 하더라도 Nginx Process가 살아 있다면 Container는 계속 실행된다.

### CMD와 ENTRYPOINT

Container가 실행될 때 어떤 Process를 시작할 것인지 Docker Image에 기본값을 지정할 수 있다. 대표적인 것이 `CMD`와 `ENTRYPOINT`다. 예를 들어, 다음과 같이 작성했다고 하자.

```dockerfile
ENTRYPOINT ["ping"]
CMD ["-c", "3", "localhost"]
```

기본 실행은 다음과 같다.

```text
ping
ENTRYPOINT
+
-c 3 localhost
CMD
```

즉, `ping -c 3 localhost`가 된다. 그런데 사용자가 `docker run image google.com`이라고 실행하면 CMD의 기본값 대신 사용자가 넘긴 값이 사용된다.

```text
ping
ENTRYPOINT
+
google.com
사용자 입력
```

그래서 `ping google.com`이 실행된다. 둘은 다음과 같이 구분한다.

```text
ENTRYPOINT
→ 이 Container가 기본적으로 실행할 프로그램

CMD
→ 기본 명령 또는 ENTRYPOINT에 전달할 기본 인자
```

## Container의 데이터 보존하기

### Container와 함께 삭제되는 데이터

Application이 Container 내부의 `/app/data`에 파일을 저장하면 그 Container의 Writable Layer에 기록된다. Container를 삭제하면 Writable Layer도 함께 사라지므로 저장한 Data도 삭제된다.

Container는 같은 Image로 다시 만들면 되지만, 보존해야 할 Data까지 함께 사라지면 안 된다. 그래서 Application의 생명주기와 Data의 생명주기를 분리해야 한다.

공식 MariaDB Image는 데이터를 저장하는 `/var/lib/mysql`을 Volume으로 선언해 두었다. 그래서 아무것도 지정하지 않으면 Writable Layer가 아니라 이름 없는 **익명 Volume**에 데이터가 저장된다. 하지만 새 Container를 만들면 새 익명 Volume이 생기고 이전 데이터가 자동으로 이어지지 않는다. 그래서 저장할 위치를 직접 정해 연결한다.

### Volume과 Bind Mount

Container 외부의 저장 공간을 Container 내부 Directory에 연결하는 방식은 두 가지다. `-v db-data:/var/lib/mysql`처럼 이름을 적으면 저장 위치까지 Docker가 관리하는 **Volume**이 연결된다. `-v $(pwd)/db-data:/var/lib/mysql`처럼 Host의 경로를 적으면 그 경로를 직접 연결하며, Docker에서는 이 방식을 **Bind Mount**라고 부른다. 다음은 Bind Mount로 연결한 예다.

```bash
docker run -d \
  --name mariadb \
  -e MARIADB_ROOT_PASSWORD=<비밀번호> \
  -v $(pwd)/db-data:/var/lib/mysql \
  mariadb:latest
```

그러면 다음 형태로 연결된다.

```text
Host

./db-data
    │
    │ Mount
    ▼

Container

/var/lib/mysql
```

MariaDB는 여전히 `/var/lib/mysql`에 데이터를 저장한다고 생각하지만, 실제 데이터는 Host의 `./db-data`에 유지된다. 따라서 Container를 삭제하더라도 데이터는 남을 수 있다.

즉 Container는 언제든 다시 만들 수 있게 하고, **보존해야 할 State는 Volume이나 Host의 경로처럼 Container 외부로 분리한다.** 이 방식은 Kubernetes의 Pod와 Persistent Volume에도 그대로 이어진다.

## 정리

- OS를 직접 골라야 하거나 OS 단위로 완전히 분리해야 하면 VM을 쓴다. 같은 Kernel 위에서 Application을 자주 만들고 교체한다면 Container가 맞는다.
- 실행 환경을 바꿀 때는 실행 중인 Container에 들어가 고치지 않고, Dockerfile을 고쳐 Image를 다시 만든다. Image가 크다면 Build에만 쓰는 도구가 마지막 Stage에 남아 있는지부터 확인한다.
- Container를 실행하자마자 `Exited` 상태가 되면 Main Process가 무엇인지, 왜 끝났는지부터 확인한다.
- Container를 삭제하기 전에는 잃으면 안 되는 파일이 어디에 저장되는지 확인한다. Volume이나 Bind Mount로 연결한 경로 밖에 있다면 먼저 옮긴다.

다음 글 [Container 깊게 알아보기](/posts/container-internals/)에서는 Container를 격리하는 Linux Kernel 기능과, `docker run`을 실행했을 때 Container가 만들어지는 과정을 다룬다.

## 부록 1. Docker CLI 명령

Docker CLI는 일반적으로 `docker [command] [options]` 형태로 사용한다. 명령은 Image를 다루는 것과 Container를 다루는 것으로 나눠 보면 된다.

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

### 버전 확인과 로그인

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

### Image를 다루는 명령

```bash
# Dockerfile을 사용하여 Image 빌드
# docker build [options] context
$ docker build .
$ docker build -f [Containerfile.simple] .
$ docker build --tag webserver:1.0 .
```

```bash
# 로컬 Image에 새로운 이름 추가
# docker tag image[:tag] target-name[:tag]
$ docker tag 0e3bbc2 fedora:latest
$ docker tag webserver:1.0 myregistryhost:5000/webserver:1.0
$ docker tag webserver:1.0 ${도커허브 ID}/webserver:1.0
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
$ docker push myregistryhost:5000/webserver:1.0
$ docker push ${도커허브 ID}/webserver:1.0
```

### Container를 다루는 명령

```bash
# Image로 새 Container 실행
# docker run [options] image [command [arg ...]]
$ docker run --read-only -i -t fedora /bin/bash
$ docker run -a stdin -a stdout -i -t fedora /bin/bash
$ docker run -it --ipc=host webserver:1.0 ipcs -m
```

```bash
# 실행 중인 Container에서 명령 실행
# docker exec [options] container command [arg ...]
$ docker exec -it [Container 이름] bash
$ docker exec -it ctrID ls
$ docker exec -it -w /tmp myCtr pwd
$ docker exec --user root ctrID ls
```

```bash
# 실행 중인 Container 중지
# docker stop [options] container ...
$ docker stop [Container 이름 / Container ID]

# 실행 중인 Container 즉시 종료
# docker kill [options] container ...
$ docker kill [Container 이름 / Container ID]

# --signal로 다른 신호를 보낼 수도 있다
$ docker kill --signal HUP [Container 이름 / Container ID]
```

```bash
# Container에 대한 정보 출력
# docker ps [options]
$ docker ps -a
$ docker ps -a -s

# Container 삭제
# docker rm [options] container ...
$ docker rm [Container 이름]
$ docker rm -f [Container ID]
```

## 부록 2. Podman

Podman은 Docker와 유사하게 Container와 Image를 관리할 수 있는 Container Engine이며, 대표적인 특징 중 하나로 **Daemonless 구조**를 가진다. 서비스 요청에 응답하기 위해 백그라운드에서 오랫동안(long-running) 실행되는 프로세스인 Daemon을 두지 않고 동작한다.

* Podman이라는 이름은 POD MANager에서 왔다.
* 리눅스 시스템에서 Container와 Container 이미지를 실행, 관리, 배포할 수 있도록 설계되었다.
* root 권한이 없는(Rootless) 사용자도 Container와 Pod를 실행할 수 있어 Container 환경에 접근하기 쉽고 보안 리스크를 줄일 수 있다.
* OCI(Open Container Initiative) 표준을 준수하며, 거의 대부분의 CLI 명령이 Docker와 동일하다.
* Container를 관리하기 위한 RESTful API도 제공한다.

![Docker는 CLI가 Docker daemon을 거쳐 registry, image, container, kernel을 다루고 Podman은 daemon 없이 직접 다루는 구조 비교](./images/container-docker-5.svg)

### Docker 방식

Docker에서는 모든 요청이 Daemon을 거친다.

![docker build, pull, run 요청이 모두 docker daemon으로 모이고 daemon이 Registry에서 이미지를 받아 Images와 Containers를 관리하는 구조](./images/container-docker-6.svg)

### Podman 방식

Podman에서는 명령이 Image와 Container를 직접 다룬다.

![podman build와 pull은 Images로, podman run은 Containers로 바로 이어지고 Registry의 이미지가 Images를 거쳐 Container가 되는 구조](./images/container-docker-7.svg)

### Docker와 다른 옵션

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
| `podman push docker://quay.io/podman/stable` | 전송 방식을 적어 Push | `docker push quay.io/podman/stable` |
