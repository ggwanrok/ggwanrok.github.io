---
title: "EC2에 Swap 메모리 설정하기"
date: 2026-05-04T19:11:49.730+09:00
series: cicd
description: "메모리가 작은 EC2에 Swap Memory를 설정하는 방법과, Swap으로 충분한지 RAM을 늘려야 하는지 구분하는 기준."
---

Spring Boot 애플리케이션을 EC2에 배포하면서 Docker, Docker Compose, MySQL, RabbitMQ 등을 함께 실행하다 보면 생각보다 메모리 사용량이 커질 수 있다. 특히 프리티어 또는 저사양 EC2 인스턴스처럼 기본 메모리가 1GB 정도인 환경에서는 다음과 같은 문제가 발생할 수 있다.

- 서버에서 직접 빌드할 경우 Gradle 빌드 중 메모리 부족
- Docker 컨테이너 실행 중 OOM 발생
- MySQL 또는 RabbitMQ 컨테이너 비정상 종료
- 서버가 갑자기 느려지거나 SSH 접속이 불안정해짐

이런 문제를 완화하기 위해 EC2에 **Swap Memory**를 설정할 수 있다.

이 글에서는 [EC2와 Docker Compose 배포 환경 구성](/posts/cicd-4-ec2/)에서 만든 서버를 예로, Swap이 메모리 부족을 완화하는 방식을 먼저 보고 2GB Swap 파일을 만들어 켠다. 이어서 재부팅 후에도 설정이 유지되게 하고, Swap으로 충분한지 RAM을 늘려야 하는지 구분하는 방법을 다룬다.

## Swap을 설정한 이유

이번 배포 환경에서는 EC2 인스턴스 위에서 Docker Compose를 사용해 여러 컨테이너를 실행한다. 각 서비스는 독립적인 컨테이너로 실행되지만, 실제 메모리는 모두 하나의 EC2 인스턴스에서 사용한다. 즉, 컨테이너가 여러 개라고 해서 메모리가 분리되어 새로 생기는 것이 아니라, EC2의 제한된 RAM을 나눠 쓰는 구조다.

```text
EC2 인스턴스 메모리
  ├─ Spring Boot 컨테이너
  ├─ MySQL 컨테이너
  ├─ RabbitMQ 컨테이너
  └─ Dozzle 컨테이너
```

따라서 EC2의 RAM이 부족하면 컨테이너가 강제로 종료될 수 있다. 이때 Swap Memory를 설정해두면, 순간적인 메모리 부족 상황에서 서버가 바로 죽는 것을 어느 정도 완화할 수 있다. 그래서 이 서버에 Swap Memory를 설정했다.

## Swap Memory의 동작 방식

Swap Memory는 디스크의 일부 공간을 메모리처럼 사용하는 기능이다. 일반적으로 프로그램은 RAM을 사용해서 실행된다. 하지만 RAM이 부족해지면 운영체제는 사용 빈도가 낮은 메모리 데이터를 디스크의 Swap 영역으로 옮겨서 RAM 공간을 확보할 수 있다. 즉, Swap은 물리 메모리가 부족할 때 사용할 수 있는 **보조 메모리 공간**이다.

```text
RAM 부족
  ↓
덜 자주 사용하는 메모리 데이터를 디스크 Swap 영역으로 이동
  ↓
RAM 공간 확보
  ↓
프로세스가 바로 종료되는 상황 완화
```

다만 Swap은 디스크를 사용하기 때문에 RAM보다 훨씬 느리다. 따라서 Swap으로 성능이 좋아지지는 않는다. **메모리 부족으로 인한 프로세스 종료를 완화하기 위한 안전장치**로 쓴다. 자주 쓰는 메모리까지 Swap으로 나갔을 때 서버가 느려지는 이유는 [TLB와 페이지 교체](/posts/os-tlb-page-replacement/)에서 다룬다.

## Swap 파일 만들고 켜기

### 현재 Swap 상태 확인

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

### Swap 파일 생성

일반적으로 EC2에서는 별도의 Swap 파티션을 만들기보다, 파일 기반 Swap을 설정하는 방식이 간단하다. 예를 들어 2GB Swap 파일을 생성하려면 다음 명령어를 실행한다.

```bash
sudo fallocate -l 2G /swapfile
```

파일시스템에 따라 `fallocate`로 만든 파일은 뒤에서 실행할 `swapon`에서 거부될 수 있다. 이런 환경이라면 다음 명령어로 만든다.

```bash
sudo dd if=/dev/zero of=/swapfile bs=128M count=16
```

위 명령은 128MB 블록을 16개 생성하므로 총 2GB 크기의 Swap 파일을 만든다.

```text
128MB × 16 = 2048MB = 2GB
```

### Swap 파일 권한 설정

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

### Swap 영역으로 변환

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

### Swap 활성화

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

## 재부팅 후에도 Swap 유지하기

지금까지의 설정은 서버가 켜져 있는 동안에만 유지된다. 재부팅하면 Swap이 다시 활성화되지 않는다. 재부팅 후에도 자동으로 Swap이 활성화되도록 `/etc/fstab` 파일에 등록해야 한다.

```bash
sudo nano /etc/fstab
```

파일 맨 아래에 다음 줄을 추가한다.

```bash
/swapfile swap swap defaults 0 0
```

저장 후 종료한다. 이 설정은 서버가 부팅될 때 `/swapfile`을 자동으로 Swap으로 켜라는 의미다. Swap은 디렉토리에 마운트하는 것이 아니라 `swapon`으로 켠다.

## swappiness 낮추기

Linux에는 `swappiness`라는 설정값이 있다. `swappiness`는 Swap 입출력과 파일 캐시 입출력의 비용을 비교하는 값이다. 현재 커널 문서 기준으로 범위는 0부터 200까지이고, 100이면 둘의 비용을 같게 본다. 값이 낮을수록 Swap이 비싸다고 보고 메모리가 부족할 때 파일 캐시를 먼저 비우며, 값이 클수록 Swap을 더 적극적으로 사용한다.

현재 값을 확인하려면 다음 명령어를 사용한다.

```bash
cat /proc/sys/vm/swappiness
```

기본값은 보통 `60`인 경우가 많다. 서버 애플리케이션 환경에서는 Swap을 너무 적극적으로 사용하면 성능이 떨어질 수 있기 때문에, 보통 낮은 값으로 조정한다. 예를 들어 `10`으로 설정할 수 있다.

```bash
sudo sysctl vm.swappiness=10
```

다만 이 설정도 재부팅하면 초기화될 수 있으므로 영구 적용하려면 `/etc/sysctl.d/` 아래에 설정 파일을 만든다.

```bash
sudo nano /etc/sysctl.d/99-swappiness.conf
```

파일에 다음 내용을 넣는다.

```bash
vm.swappiness=10
```

이렇게 하면 재부팅 후에도 `swappiness` 값이 유지된다. `/etc/sysctl.conf`에 적는 방법도 있지만, Debian 13처럼 부팅할 때 이 파일을 읽지 않는 배포판이 있다.

## Swap 사용 상태 확인하기

최종적으로 `free -h`와 `swapon --show`에서 Swap 영역이 2GB로 잡혀 있고, `cat /proc/sys/vm/swappiness`의 값이 10이면 정상적으로 적용된 상태다.

Swap Memory는 RAM보다 훨씬 느리므로 RAM을 대체하는 완전한 해결책은 아니다. 순간적인 메모리 부족을 넘기는 데 쓰고, 부족한 RAM을 장기적으로 대신하거나 메모리 사용량이 큰 서비스를 무리하게 실행하는 데는 쓰지 않는다. 다만 Swap 사용량이 높다는 것만으로 물리 메모리가 부족하다고 판단할 수는 없다. 한 번 Swap으로 나간 메모리는 다시 쓰일 때까지 그대로 남아 있을 수 있기 때문이다. 봐야 할 것은 Swap으로 들어오고 나가는 양이다.

```bash
vmstat 1
```

`si`(Swap에서 읽어 온 양)와 `so`(Swap으로 내보낸 양)가 계속 0보다 크면 메모리가 부족한 상태다. 사용량은 높지만 두 값이 0이면 오래 쓰지 않은 메모리가 나가 있는 것일 수 있다. 첫 줄은 부팅한 뒤의 평균이므로 둘째 줄부터 본다.

## 정리

Swap을 켠 뒤 `vmstat 1`의 `si`와 `so`를 보고 다음 할 일을 정한다. 비용이 들지 않는 방법부터 시도한다.

| 상태 | 할 일 |
|---|---|
| 잠깐 올랐다가 0으로 돌아옴 | Swap만으로 충분하므로 그대로 둠 |
| 계속 0보다 큼 | 애플리케이션 메모리 사용량 분석, 컨테이너별 메모리 제한 설정, MySQL과 RabbitMQ 설정 최적화 |
| 설정을 줄여도 계속 0보다 큼 | 불필요한 서비스 분리, EC2 인스턴스 사양 업그레이드 |

쿠버네티스에서 컨테이너가 쓸 메모리를 정하는 방법은 [ResourceQuota에 맞춰 requests와 limits 정하기](/posts/eks-3-requests-limits/)에서 다룬다.
