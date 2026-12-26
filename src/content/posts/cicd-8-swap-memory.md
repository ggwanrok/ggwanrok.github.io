---
title: "번외) SWAP MEMORY"
date: 2026-05-04T19:11:49.730+09:00
series: cicd
description: "메모리가 작은 EC2에서 Swap Memory를 설정한 이유와 방법, 주의할 점."
---

## EC2 환경에서 Swap Memory를 설정한 이유와 방법

Spring Boot 애플리케이션을 EC2에 배포하면서 Docker, Docker Compose, MySQL, RabbitMQ 등을 함께 실행하다 보면 생각보다 메모리 사용량이 커질 수 있다. 특히 프리티어 또는 저사양 EC2 인스턴스처럼 기본 메모리가 1GB 정도인 환경에서는 다음과 같은 문제가 발생할 수 있다.

- 서버에서 직접 빌드할 경우 Gradle 빌드 중 메모리 부족
- Docker 컨테이너 실행 중 OOM 발생
- MySQL 또는 RabbitMQ 컨테이너 비정상 종료
- 서버가 갑자기 느려지거나 SSH 접속이 불안정해짐

이런 문제를 완화하기 위해 EC2에 **Swap Memory**를 설정할 수 있다.

---

## Swap Memory란?

Swap Memory는 디스크의 일부 공간을 메모리처럼 사용하는 기능이다. 일반적으로 프로그램은 RAM을 사용해서 실행된다. 하지만 RAM이 부족해지면 운영체제는 사용 빈도가 낮은 메모리 데이터를 디스크의 Swap 영역으로 옮겨서 RAM 공간을 확보할 수 있다. 즉, Swap은 물리 메모리가 부족할 때 사용할 수 있는 **보조 메모리 공간**이라고 볼 수 있다.

```text
RAM 부족
  ↓
덜 자주 사용하는 메모리 데이터를 디스크 Swap 영역으로 이동
  ↓
RAM 공간 확보
  ↓
프로세스가 바로 종료되는 상황 완화
```

다만 Swap은 디스크를 사용하기 때문에 RAM보다 훨씬 느리다. 따라서 Swap은 성능을 높이기 위한 기능이라기보다는, **메모리 부족으로 인한 프로세스 종료를 방지하기 위한 안전장치**에 가깝다.

---

## 왜 EC2에 Swap Memory를 설정했는가?

이번 배포 환경에서는 EC2 인스턴스 위에서 Docker Compose를 사용해 여러 컨테이너를 실행한다. 예를 들어 다음과 같은 서비스가 함께 실행될 수 있다.

- Spring Boot Application
- MySQL
- RabbitMQ
- Dozzle

각 서비스는 독립적인 컨테이너로 실행되지만, 실제 메모리는 모두 하나의 EC2 인스턴스에서 사용한다. 즉, 컨테이너가 여러 개라고 해서 메모리가 분리되어 새로 생기는 것이 아니라, EC2의 제한된 RAM을 나눠 쓰는 구조다.

```text
EC2 인스턴스 메모리
  ├─ Spring Boot 컨테이너
  ├─ MySQL 컨테이너
  ├─ RabbitMQ 컨테이너
  └─ Dozzle 컨테이너
```

따라서 EC2의 RAM이 부족하면 컨테이너가 강제로 종료될 수 있다. 이때 Swap Memory를 설정해두면, 순간적인 메모리 부족 상황에서 서버가 바로 죽는 것을 어느 정도 완화할 수 있다.

---

## 현재 Swap 상태 확인

먼저 EC2 서버에 접속한 뒤 현재 Swap이 설정되어 있는지 확인한다.

```bash
free -h
```

출력 예시는 다음과 같다.

```bash
              total        used        free      shared  buff/cache   available
Mem:          949Mi        350Mi       120Mi        10Mi       478Mi       430Mi
Swap:            0B          0B          0B
```

여기서 `Swap: 0B`로 표시된다면 현재 Swap이 설정되어 있지 않은 상태다.

또는 다음 명령어로도 확인할 수 있다.

```bash
swapon --show
```

아무 출력도 없다면 활성화된 Swap 영역이 없는 것이다.

---

## Swap 파일 생성

일반적으로 EC2에서는 별도의 Swap 파티션을 만들기보다, 파일 기반 Swap을 설정하는 방식이 간단하다. 예를 들어 2GB Swap 파일을 생성하려면 다음 명령어를 실행한다.

```bash
sudo fallocate -l 2G /swapfile
```

만약 `fallocate` 명령이 동작하지 않는 환경이라면 다음 명령어를 사용할 수도 있다.

```bash
sudo dd if=/dev/zero of=/swapfile bs=128M count=16
```

위 명령은 128MB 블록을 16개 생성하므로 총 2GB 크기의 Swap 파일을 만든다.

```text
128MB × 16 = 2048MB = 2GB
```

---

## Swap 파일 권한 설정

Swap 파일은 시스템 메모리와 관련된 민감한 파일이므로 권한을 제한해야 한다.

```bash
sudo chmod 600 /swapfile
```

권한을 확인해보면 다음과 같이 표시된다.

```bash
ls -lh /swapfile
```

```bash
-rw------- 1 root root 2.0G May  4 12:00 /swapfile
```

여기서 `rw-------`는 root 사용자만 읽고 쓸 수 있다는 의미다.

---

## Swap 영역으로 변환

생성한 파일을 Swap 영역으로 사용할 수 있도록 설정한다.

```bash
sudo mkswap /swapfile
```

출력 예시는 다음과 같다.

```bash
Setting up swapspace version 1, size = 2 GiB
no label, UUID=...
```

이제 `/swapfile`은 일반 파일이 아니라 Swap 용도로 사용할 수 있는 파일이 된다.

---

## Swap 활성화

다음 명령어로 Swap을 활성화한다.

```bash
sudo swapon /swapfile
```

설정이 잘 되었는지 확인한다.

```bash
free -h
```

예상 출력은 다음과 같다.

```bash
              total        used        free      shared  buff/cache   available
Mem:          949Mi        360Mi       110Mi        10Mi       479Mi       420Mi
Swap:         2.0Gi          0B       2.0Gi
```

또는 다음 명령어로 확인할 수 있다.

```bash
swapon --show
```

```bash
NAME       TYPE  SIZE USED PRIO
/swapfile  file    2G   0B   -2
```

이렇게 나오면 Swap 설정이 정상적으로 적용된 것이다.

---

## 서버 재부팅 후에도 Swap 유지하기

지금까지의 설정은 서버가 켜져 있는 동안에만 유지된다. 재부팅하면 Swap이 다시 활성화되지 않는다. 재부팅 후에도 자동으로 Swap이 활성화되도록 `/etc/fstab` 파일에 등록해야 한다.

```bash
sudo nano /etc/fstab
```

파일 맨 아래에 다음 줄을 추가한다.

```bash
/swapfile swap swap defaults 0 0
```

저장 후 종료한다. 이 설정은 서버가 부팅될 때 `/swapfile`을 자동으로 Swap으로 켜라는 의미다. Swap은 디렉토리에 마운트하는 것이 아니라 `swapon`으로 켠다.

---

## Swap 사용 성향 조정하기

Linux에는 `swappiness`라는 설정값이 있다. `swappiness`는 Swap 입출력과 파일 캐시 입출력의 비용을 비교하는 값이다. 현재 커널 문서 기준으로 범위는 0부터 200까지이고, 100이면 둘의 비용을 같게 본다. 값이 낮을수록 Swap이 비싸다고 보고 메모리가 부족할 때 파일 캐시를 먼저 비우며, 값이 클수록 Swap을 더 적극적으로 사용한다.

현재 값을 확인하려면 다음 명령어를 사용한다.

```bash
cat /proc/sys/vm/swappiness
```

기본값은 보통 `60`인 경우가 많다. 서버 애플리케이션 환경에서는 Swap을 너무 적극적으로 사용하면 성능이 떨어질 수 있기 때문에, 보통 낮은 값으로 조정한다. 예를 들어 `10`으로 설정할 수 있다.

```bash
sudo sysctl vm.swappiness=10
```

다만 이 설정도 재부팅하면 초기화될 수 있으므로 영구 적용하려면 다음 파일을 수정한다.

```bash
sudo nano /etc/sysctl.conf
```

맨 아래에 다음 내용을 추가한다.

```bash
vm.swappiness=10
```

이렇게 하면 재부팅 후에도 `swappiness` 값이 유지된다.

---

## 설정 후 전체 확인

최종적으로 다음 명령어들을 통해 Swap 상태를 확인할 수 있다.

```bash
free -h
```

```bash
swapon --show
```

```bash
cat /proc/sys/vm/swappiness
```

예상 결과는 다음과 같다.

> Swap 영역이 2GB로 잡혀 있고,
> swappiness 값이 10으로 설정되어 있다면 정상적으로 적용된 상태다.

---

## 주의할 점

Swap Memory는 RAM을 대체하는 완전한 해결책은 아니다. Swap은 디스크 공간을 메모리처럼 사용하는 방식이기 때문에 실제 RAM보다 훨씬 느리다. 다만 Swap 사용량이 높다는 것만으로 물리 메모리가 부족하다고 판단할 수는 없다. 한 번 Swap으로 나간 메모리는 다시 쓰일 때까지 그대로 남아 있을 수 있기 때문이다. 봐야 할 것은 Swap으로 들어오고 나가는 양이다.

```bash
vmstat 1
```

`si`(Swap에서 읽어 온 양)와 `so`(Swap으로 내보낸 양)가 계속 0보다 크면 메모리가 부족한 상태다. 사용량은 높지만 두 값이 0이면 오래 쓰지 않은 메모리가 나가 있는 것일 수 있다. 첫 줄은 부팅한 뒤의 평균이므로 둘째 줄부터 본다.

즉, Swap은 다음과 같은 용도로 이해하는 것이 좋다.

> 좋은 사용:
> - 순간적인 메모리 부족 상황 완화
> - OOM으로 인한 프로세스 강제 종료 방지
> - 저사양 EC2에서 안정성 보완
>
> 나쁜 사용:
> - 부족한 RAM을 장기적으로 대체
> - 지속적으로 Swap에 의존하는 운영
> - 메모리 사용량이 큰 서비스를 무리하게 실행

만약 `vmstat 1`에서 `si`와 `so`가 계속 0보다 크다면, 다음과 같은 개선이 필요하다.

- EC2 인스턴스 사양 업그레이드
- 컨테이너별 메모리 제한 설정
- MySQL, RabbitMQ 설정 최적화
- 불필요한 서비스 분리
- 애플리케이션 메모리 사용량 분석

---

## 정리

EC2 환경에서 Swap Memory를 설정하면 제한된 RAM을 가진 인스턴스에서도 메모리 부족으로 인한 갑작스러운 프로세스 종료를 어느 정도 방지할 수 있다. 이번 배포 환경에서는 Docker Compose를 통해 Spring Boot, MySQL, RabbitMQ 등의 여러 컨테이너를 함께 실행하기 때문에 메모리 사용량이 커질 수 있다. 따라서 Swap Memory를 설정하여 운영 안정성을 보완했다.

전체 설정 흐름은 다음과 같다.

```bash
sudo fallocate -l 2G /swapfile
sudo chmod 600 /swapfile
sudo mkswap /swapfile
sudo swapon /swapfile
sudo nano /etc/fstab
```

`/etc/fstab`에는 다음 내용을 추가한다.

```bash
/swapfile swap swap defaults 0 0
```

그리고 Swap 사용 성향을 낮추기 위해 다음 설정을 적용한다.

```bash
sudo sysctl vm.swappiness=10
```

영구 적용을 위해 `/etc/sysctl.conf`에 다음 내용을 추가한다.

```bash
vm.swappiness=10
```

결과적으로 Swap은 EC2의 부족한 메모리를 보조하는 안전장치 역할을 하며, Docker 기반 배포 환경에서 서버 안정성을 높이는 데 도움이 된다.
