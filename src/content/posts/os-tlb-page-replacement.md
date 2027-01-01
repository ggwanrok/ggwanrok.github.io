---
title: "TLB와 페이지 교체"
date: 2027-01-01T00:12:00+09:00
series: os
description: "주소 변환을 빠르게 하는 TLB와 다단계 Page Table, 메모리가 모자랄 때의 페이지 교체와 스래싱."
---

메모리 제한이 256MB인 컨테이너에서 200MB를 처음부터 끝까지 4KB마다 한 번씩 쓰는 일을 반복하면 한 번에 0.01초쯤 걸린다. 크기를 300MB로 늘리면 한 번에 0.3초에서 0.8초가 걸린다. 데이터는 1.5배로 늘었는데 시간은 수십 배로 늘었다. 메모리 접근은 언제 빠르고, 언제 이렇게 느려질까?

[가상 메모리](/posts/virtual-memory/)에서는 프로세스의 가상 주소가 Page Table을 거쳐 물리 주소로 바뀌는 과정을 다뤘다. 이 글에서는 그 변환에 드는 비용을 줄이는 다단계 Page Table과 TLB를 먼저 보고, 물리 메모리가 모자랄 때 어떤 Page를 내보내는지, 내보낸 Page를 곧바로 다시 읽어야 하면 어떤 일이 생기는지를 다룬다.

## 다단계 Page Table

Page Table을 가상 Page 번호 순서대로 늘어놓은 표 하나로 만들면 찾기는 쉽지만 크기가 문제다. 48비트 가상 주소를 4KB Page로 나누면 Page가 2의 36제곱 개이고, 항목 하나가 8바이트이므로 표만 512GB가 된다. 프로세스마다 이런 표를 둘 수는 없다.

프로세스는 주소 공간의 대부분을 쓰지 않는다. 그래서 표를 Page 크기로 잘라 여러 단계로 나누고, 쓰지 않는 범위의 표는 만들지 않는다. x86-64의 4단계 구조는 가상 주소를 9비트씩 넷으로 나누어 각 단계의 번호로 쓴다. 9비트는 항목 512개를 가리키고, 512개에 8바이트를 곱하면 표 하나가 Page 하나 크기인 4KB가 된다.

![48비트 가상 주소를 9비트씩 넷과 12비트 Offset으로 나누어 네 단계의 Page Table을 차례로 찾고 Page Frame에 도달하는 구조](./images/os-tlb-page-replacement-1.svg)

각 단계의 항목은 다음 단계 표의 위치를 담고, 마지막 단계의 항목이 Page Frame을 가리킨다. 이름은 [Linux에서 쓰는 이름](https://docs.kernel.org/mm/page_tables.html)이고, 57비트 주소를 쓰는 CPU에서는 한 단계가 더 있다. 프로세스의 Page Table이 차지하는 크기는 `/proc/<pid>/status`에서 확인한다. 다음은 `grep` 프로세스 자신의 값이다.

```console
$ grep VmPTE /proc/self/status
VmPTE:	      52 kB
```

512GB가 필요했던 표가 52KB로 줄었다. 대신 주소 하나를 바꾸려면 표를 네 번 읽어야 한다. 데이터를 한 번 읽는 데 메모리 접근이 다섯 번 드는 셈이다.

## TLB

### 변환 결과를 기억하는 캐시

**TLB(Translation Lookaside Buffer)**는 최근에 변환한 결과를 담아 두는 CPU 안의 캐시다. 가상 Page 번호와 Page Frame 번호의 짝을 저장하고, 여기에 있으면 Page Table을 읽지 않는다.

![가상 주소를 TLB에서 찾으면 바로 물리 주소가 되고, 없으면 Page Table을 읽으며, 그곳에도 없으면 Page Fault로 커널이 Page를 준비한 뒤 다시 실행하는 흐름](./images/os-tlb-page-replacement-2.svg)

TLB에 없는 것과 Page Fault는 다르다. TLB에 없으면 Page Table에서 찾아 채우면 되고, x86-64와 ARM64에서는 CPU가 커널을 거치지 않고 처리한다. Page Table에도 쓸 수 있는 항목이 없을 때 Page Fault가 생기고 커널이 처리한다.

같은 가상 주소도 프로세스마다 다른 물리 주소를 뜻하므로, 프로세스가 바뀌면 TLB에 남은 결과를 그대로 쓸 수 없다. TLB를 비우거나, 항목마다 주소 공간 번호를 붙여 구분한다. [프로세스와 CPU 스케줄링](/posts/os-process-scheduling/)에서 다룬 문맥 교환 직후에 실행이 느려지는 이유 가운데 하나다.

### TLB가 덮는 범위

TLB의 항목 수는 정해져 있다. 항목이 2,048개라면 4KB Page로는 8MB까지만 변환 결과를 담는다. 그보다 넓은 범위를 여기저기 읽으면 데이터가 메모리에 있어도 Page Table을 자주 읽게 된다. Page 하나의 크기를 2MB로 키우면 같은 항목 수로 4GB를 덮고, 거쳐야 하는 단계도 하나 줄어든다. 이렇게 큰 Page를 [Huge Page](https://docs.kernel.org/admin-guide/mm/transhuge.html)라고 한다.

같은 주소를 같은 순서로 읽으면서 Page 크기만 바꾸면 주소 변환에 드는 시간의 차이를 볼 수 있다. 다음은 4KB마다 한 곳씩, 무작위 순서로 2,000만 번 읽을 때 한 번에 걸리는 시간이다(arm64 Linux, 7회의 중앙값). 주소가 CPU 캐시의 같은 자리에 몰리지 않도록 4KB 안에서의 위치는 조금씩 다르다.

| 읽은 주소의 수 | 범위 | 4KB Page | 2MB Page |
| ---: | ---: | ---: | ---: |
| 64 | 256KB | 0.7ns | 0.7ns |
| 256 | 1MB | 2.1ns | 0.7ns |
| 1,024 | 4MB | 6.0ns | 4.6ns |
| 4,096 | 16MB | 22.9ns | 6.9ns |
| 16,384 | 64MB | 28.0ns | 12.3ns |

256KB에서는 차이가 없고 1MB부터 벌어지는데, TLB도 CPU 캐시처럼 작고 빠른 1단계와 크고 느린 2단계로 나뉘기 때문이다. 1MB와 4MB에서는 1단계에 없는 결과를 2단계에서 찾고, 16MB부터는 2단계에도 다 담기지 않아 Page Table을 읽는다. 4MB에서는 데이터가 1단계 캐시를 벗어나 두 열이 함께 느려지므로 차이가 1.3배로 줄고, 16MB에서는 3배가 넘게 벌어진다.

큰 메모리를 여기저기 읽는 데이터베이스나 JVM은 이 차이를 줄이려고 Huge Page 설정을 따로 둔다. 반대로 조금씩 쓰는 프로그램에 큰 Page를 주면 쓰지 않는 부분까지 메모리를 차지한다.

## 디스크를 읽는 Page Fault

Page Fault가 모두 느린 것은 아니다. 필요한 내용이 어디에 있느냐에 따라 둘로 나뉜다.

| 종류 | 생기는 때 | 처리 |
| --- | --- | --- |
| minor | 처음 쓰는 힙 메모리, 이미 메모리에 있는 공유 라이브러리 | 빈 Frame을 주거나 있는 Frame을 연결 |
| major | 아직 읽지 않은 파일, Swap으로 내보낸 Page | 디스크에서 읽을 때까지 프로세스가 대기 |

minor는 커널이 표를 고치면 끝나지만 major는 디스크를 기다린다. 메모리 접근은 수십에서 수백 나노초이고 SSD를 읽는 데는 수십 마이크로초가 넘게 걸리므로, major가 조금만 섞여도 평균이 크게 늘어난다. 메모리가 모자랄 때 어떤 Page를 내보낼지가 성능을 정하는 것도 이 차이 때문이다.

## 페이지 교체

### 내보낼 Page 고르기

빈 Frame이 없는데 새 Page가 필요하면 기존 Page 하나를 내보내야 한다. 곧 다시 쓸 Page를 내보내면 바로 다시 읽어야 하므로, 앞으로 가장 오래 쓰지 않을 Page를 고르는 것이 가장 좋다. 정책마다 이것을 짐작하는 방법이 다르다.

Frame이 3개일 때 Page를 `1 2 3 4 2 1 2 4 3 4 5 3` 순서로 읽으면 Page Fault 수는 다음과 같다.

| 정책 | 내보내는 Page | Page Fault | 특징 |
| --- | --- | ---: | --- |
| OPT | 앞으로 가장 늦게 쓸 것 | 6 | 미래를 알아야 하므로 비교 기준으로만 사용 |
| LRU | 가장 오래 쓰지 않은 것 | 7 | 접근할 때마다 순서를 기록해야 함 |
| Clock | 사용 비트가 0인 것 | 8 | LRU를 적은 비용으로 흉내 |
| FIFO | 가장 먼저 들어온 것 | 9 | 자주 쓰는 Page도 내보냄 |

LRU는 최근에 쓴 것을 곧 다시 쓴다는 성질을 이용한다. FIFO는 들어온 순서만 보므로 Frame을 늘렸는데 Page Fault가 늘어나는 일도 있다. `1 2 3 4 1 2 5 1 2 3 4 5`를 FIFO로 처리하면 Frame이 3개일 때 9번, 4개일 때 10번이다. 이 현상을 Belady의 모순이라고 하고, LRU와 OPT에서는 생기지 않는다.

### Clock

LRU를 그대로 구현하려면 메모리를 읽을 때마다 시각을 남겨야 한다. **Clock**은 Page마다 사용 비트 하나만 둔다. CPU가 Page에 접근하면 비트를 1로 바꾸고, 커널은 Frame을 원처럼 돌며 다음 규칙으로 고른다.

1. 바늘이 가리키는 Page의 비트가 1이면 0으로 바꾸고 다음으로 넘어간다.
2. 비트가 0이면 그 Page를 내보내고 새 Page를 넣는다.

![바늘이 사용 비트가 1인 Page 1과 Page 2의 비트를 0으로 바꾸며 지나가고, 비트가 0인 Page 3을 Page 5로 바꾼 뒤 Page 4로 옮겨 가는 Clock의 전후 비교](./images/os-tlb-page-replacement-3.svg)

바늘이 한 바퀴 도는 동안 다시 쓰인 Page는 비트가 1로 돌아와 남고, 쓰이지 않은 Page는 다음 차례에 나간다. 정확한 순서는 모르지만 최근에 쓴 것과 아닌 것은 구분할 수 있다.

### Linux의 메모리 회수

Linux도 접근 표시를 보고 최근에 쓴 Page와 오래된 Page를 나눈다. 기존 방식은 active와 inactive 두 목록을 쓰고, 커널 6.1에 들어온 [Multi-Gen LRU](https://docs.kernel.org/admin-guide/mm/multigen_lru.html)는 여러 세대로 더 잘게 나누어 오래된 세대부터 내보낸다.

내보내는 방법은 Page의 내용에 따라 다르다.

| Page | 내보내는 방법 | 다시 필요할 때 |
| --- | --- | --- |
| 실행 파일, 고치지 않은 파일 내용 | 버림 | 파일에서 다시 읽음 |
| 고친 파일 내용 | 파일에 쓴 뒤 버림 | 파일에서 다시 읽음 |
| 힙과 스택 | Swap에 쓴 뒤 버림. Swap이 없으면 내보내지 못함 | Swap에서 다시 읽음 |

빈 메모리가 정해진 선 아래로 내려가면 `kswapd`가 [뒤에서 미리 회수](https://docs.kernel.org/admin-guide/mm/concepts.html)한다. 회수가 따라가지 못해 더 낮은 선까지 내려가면, 메모리를 요청한 프로세스가 직접 회수를 마칠 때까지 멈춘다. 그래도 확보하지 못하면 OOM Killer가 프로세스를 골라 종료한다.

## 스래싱

자주 쓰는 Page의 합이 물리 메모리보다 크면 어떤 정책을 써도 곧 다시 쓸 Page를 내보내게 된다. 프로세스는 Page를 내보내고 다시 읽는 데 대부분의 시간을 쓰고, 읽어 온 Page가 또 다른 Page를 밀어낸다. 이 상태가 **스래싱(Thrashing)**이다.

처음에 본 컨테이너가 이 상태였다. 다음 코드는 정해진 크기의 메모리를 4KB마다 한 번씩 쓰는 일을 네 번 반복하고, 걸린 시간과 Page Fault 수를 출력한다.

```python
import mmap
import resource
import sys
import time

size = int(sys.argv[1]) * 1024 * 1024
memory = mmap.mmap(-1, size)
for turn in range(1, 5):
    before = resource.getrusage(resource.RUSAGE_SELF)
    start = time.monotonic()
    for offset in range(0, size, 4096):
        memory[offset] = turn
    seconds = time.monotonic() - start
    after = resource.getrusage(resource.RUSAGE_SELF)
    minor = after.ru_minflt - before.ru_minflt
    major = after.ru_majflt - before.ru_majflt
    print(f"{turn}회 {seconds:.2f}초 minor {minor} major {major}")
```

`touch.py`로 저장하고 메모리 256MB, Swap 512MB로 제한한 컨테이너에서 크기만 바꿔 실행한다. `--memory-swap`은 메모리와 Swap을 더한 값이고, 서버에 Swap이 켜져 있어야 적용된다.

```console
$ docker run --rm -i -m 256m --memory-swap 768m python:3.13-slim python3 - 200 < touch.py
1회 0.07초 minor 51200 major 1
2회 0.02초 minor 0 major 0
3회 0.01초 minor 0 major 0
4회 0.01초 minor 0 major 0
$ docker run --rm -i -m 256m --memory-swap 768m python:3.13-slim python3 - 300 < touch.py
1회 0.12초 minor 76818 major 65
2회 0.84초 minor 57561 major 19302
3회 0.32초 minor 67687 major 9215
4회 0.43초 minor 62407 major 14495
```

200MB는 첫 번째에만 Page Fault가 51,200번 생기고, 그 뒤로는 모두 메모리에 있다. 300MB는 매번 76,800개 Page 전부에서 Page Fault가 다시 생긴다. 앞에서부터 차례로 쓰기 때문에, 다음에 쓸 Page가 늘 가장 오래된 Page여서 먼저 나간다. major가 전체보다 적은 것은 커널이 Swap에서 [이웃한 Page를 함께 읽어 두기](https://docs.kernel.org/admin-guide/sysctl/vm.html) 때문이다.

Swap을 끄면 힙은 내보낼 곳이 없다. 위의 300MB 예제를 `--memory-swap 256m`으로 실행하면 느려질 틈도 없이 OOM Killer가 종료한다. 그렇다고 스래싱이 없어지는 것은 아니다. 파일을 많이 읽는 프로그램에서는 실행 파일과 파일 내용의 Page가 대신 나가고, 이것을 디스크에서 다시 읽으며 느려진 상태가 이어지다가 종료되기도 한다.

## Linux에서 메모리 부족 확인하기

스래싱이 생긴 서버는 CPU가 남는데 느리다. 300MB를 계속 쓰는 컨테이너를 실행한 상태에서 `vmstat`을 본다. 첫 줄은 부팅한 뒤의 평균이다.

```console
$ vmstat 1 3
procs -----------memory---------- ---swap-- -----io---- -system-- -------cpu-------
 r  b   swpd   free   buff  cache   si   so    bi    bo   in   cs us sy id wa st gu
 3  0  53992 4371812 423596 2153148 5578 5854  7155  8739 5006    7  3  1 96  0  0  0
 0  1  55108 4380160 423596 2152080 456400 458752 456400 458752 65066 65391  1  4 89  6  0  0
 1  1  54696 4386312 423608 2152288 439720 440984 439720 441044 59292 62503  0  4 89  6  0  0
```

`si`와 `so`가 함께 크면 내보낸 Page를 곧바로 다시 읽고 있다는 뜻이다. `free`는 4GB가 넘게 남아 있는데, 서버가 아니라 컨테이너의 제한에 걸렸기 때문이다. 어느 컨테이너인지는 cgroup 파일로 좁힌다. 다음은 40초 넘게 실행한 뒤의 값이다.

```console
$ docker exec <컨테이너> cat /sys/fs/cgroup/memory.pressure
some avg10=9.80 avg60=4.88 avg300=1.28 total=4274823
full avg10=9.80 avg60=4.88 avg300=1.28 total=4274823
$ docker exec <컨테이너> grep -E 'pgmajfault|workingset_refault_anon' /sys/fs/cgroup/memory.stat
workingset_refault_anon 4889541
pgmajfault 1295291
```

`memory.pressure`의 [`some`](https://docs.kernel.org/accounting/psi.html)은 메모리를 기다리느라 멈춘 작업이 하나라도 있었던 시간의 비율이고, `full`은 모든 작업이 함께 멈춘 비율이다. 메모리가 넉넉하면 둘 다 0에 머문다. `workingset_refault_anon`은 내보냈다가 다시 읽은 힙 Page의 수다. 두 값이 계속 오르면 자주 쓰는 Page가 메모리에 다 들어가지 않는다고 본다.

## 정리

메모리 접근은 변환 결과가 TLB에 있을 때 가장 빠르고, Page Table을 읽으면 몇 배, 디스크를 읽으면 수백 배 넘게 느려진다. 느려진 단계에 따라 고칠 곳이 다르다.

| 보이는 것 | 느려진 이유 | 할 일 |
| --- | --- | --- |
| Page Fault는 없는데 넓은 메모리를 읽을 때 느림 | TLB에 변환 결과가 없음 | 데이터를 모아 읽도록 바꾸거나 Huge Page 사용 |
| minor만 늘어남 | 메모리를 새로 할당하는 중 | 정상으로 보고, 계속 늘면 할당을 줄임 |
| major와 `si`가 계속 0보다 큼 | 자주 쓰는 Page가 메모리에 다 들어가지 않음 | 메모리를 늘리거나 캐시와 동시 작업 수를 줄임 |

Swap은 잠깐 모자란 메모리를 채우는 데는 도움이 되지만, 자주 쓰는 Page까지 나가기 시작하면 해결책이 되지 못한다. 서버에 Swap을 만들고 충분한지 판단하는 방법은 [EC2에 Swap 메모리 설정하기](/posts/cicd-8-swap-memory/)에서 다룬다.

CPU가 남는데 느린 서버가 모두 메모리 문제인 것은 아니다. 다음 글 [스레드 풀과 이벤트 루프](/posts/os-thread-pool-event-loop/)에서는 응답을 기다리는 요청이 스레드를 모두 차지해 느려지는 경우를 다룬다.
