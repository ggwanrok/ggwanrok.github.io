---
title: "IaaS 환경 구성과 Kubernetes Cluster 설치"
date: 2025-11-03T04:08:18.873+09:00
series: cloud-native
description: "NHN Cloud에 인스턴스 5대를 만들고 K-PaaS 컨테이너 플랫폼으로 쿠버네티스 클러스터와 포털을 설치한 과정"
---

지금까지 클라우드 네이티브 어플리케이션에 대해서 개념적으로 알아보았다. 이제 NHN 클라우드를 더 자세히 알아보고 실습을 진행해보자.

## 환경 설정

본격적인 쿠버네티스 실습 진행을 위한 **IaaS 설정**을 진행하자.

![대시보드 접속, 네트워크 설정, 인스턴스 생성 및 설정, 네트워크 인터페이스 설정, 인스턴스 접속 순서로 이어지는 환경 설정 과정](./images/iaas-kubernetes-install-1.svg)

### 대시보드

![NHN Cloud 콘솔 위쪽에서 조직 이노그리드 클라우드 OPA와 프로젝트 숭실대학교1을 고른 화면](./images/iaas-kubernetes-install-2.png)

실습자(글 작성자)는 **OPA(조직이름)**, **숭실대학교1(프로젝트이름)**에서 실습한다.

### 네트워크 설정

#### 서브넷 생성

1. Network > Subnet으로 들어간다.
2. **+ 서브넷 생성**을 누르고 아래 값을 넣는다.
3. **확인**을 누른다.

| 항목 | 입력값 |
| --- | --- |
| 이름 | `edu{교육생 번호}-subnet` |
| VPC | `Default Network (192.168.0.0/16)` |
| IP 버전 | IPv4 |
| CIDR | `192.168.1.0/24` |

- 서브넷의 CIDR은 VPC의 CIDR 범위 안에 있어야 한다. VPC가 `192.168.0.0/16`이면 `192.168.0.0`부터 `192.168.255.255`까지다.
- `192.168.1.0/24`로 정하면 `192.168.1.0`부터 `192.168.1.255`까지, `192.168.2.0/24`로 정하면 `192.168.2.0`부터 `192.168.2.255`까지가 서브넷 범위가 된다.
- 가장 작게 나눌 수 있는 크기는 `/28`이다.
- 서브넷은 VPC 하나에 최대 10개까지 만들 수 있다.

디폴트 vpc 내에서 서브넷을 생성할 것이다.
> 커스텀 vpc을 사용한다면 **보안/격리/확장/하이브리드**를 염두에 둔 **정석 설계**가 가능하지만, 초기 구성에 손이 많이 가기에,
디폴트 vpc를 사용하여 빠르게 실습할 것이다.

사용하는 vpc 주소에서 더욱 세분화된 내가 사용할 영역을 지정한다.

**필수 작업**
- 또한 생성한 서브넷이 접근한 vpc로부터 트래픽 경로가 의도대로 이어질 수 있도록 **라우팅 테이블**에 연결해준다. 

1. 만든 서브넷을 고르고 **라우팅 테이블 연결**을 누른다.
2. 연결할 라우팅 테이블을 고른다(예: `vpc-5bc5ca0c-b696`). 같은 VPC 안에 있는 라우팅 테이블에만 연결할 수 있다.
3. **확인**을 누른다.

#### 인스턴스 설정

본 실습은 5개의 인스턴스를 만들어 단일 마스터플레인 구조로,
마스터노드(1개), 워커노드(3개), NFS(1개) 로 작업/진행한다.

Compute > Instance로 들어가 **+ 인스턴스 생성**을 누른다.

##### 이미지 선택

- 인스턴스 템플릿은 **사용 안 함**으로 둔다.
- 공용 이미지에서 `ubuntu`를 검색하면 빨리 찾을 수 있다. **Ubuntu Server 22.04 LTS**를 고른다.

| 이미지 이름 | 설명 | 최소 블록 스토리지 | 비트 |
| --- | --- | --- | --- |
| Ubuntu Server 22.04 LTS | Ubuntu Server 22.04.3 LTS (2024.02.20) | 20 GB | 64 Bit |

##### 인스턴스 정보 입력

| 항목 | 입력값 | 참고 |
| --- | --- | --- |
| 가용성 영역 | `kr-pub-a` | |
| 인스턴스 이름 | `edu{교육생 번호}-cluster` | 예: `edu1-cluster`, 90자 이내 |
| 인스턴스 타입 | `r2.c2m8` | Memory Optimized, 2 vCPU, 8 GB. `r2`로 검색 |
| 인스턴스 수 | 5 | 컨트롤 플레인 1, 워커 3, NFS 1 |
| 키 페어 | 기존 키 페어 선택 또는 생성 | 이름은 32자 이내, 영문자, 숫자, `-`, `_` |
| 루트 블록 스토리지 타입 | SSD | |
| 루트 블록 스토리지 크기 | 50 GB | 20~1000 GB |

- 키페어 등록
  - 위와 같이 진행해도 무방하나, 본 실습은 미리 생성된 키페어를 등록하여 사용했다.
    - **키페어**는 인스턴스 접속할 때, 반드시 필요하니 분실하지 말자.

##### 네트워크 설정

1. 네트워크 설정에서 **네트워크 인터페이스 생성**을 고른다.
2. **설정 변경**을 누른다.
3. 선택된 서브넷(eth0)이 내 번호로 만든 서브넷인지 확인한다. 예시는 `edu1-subnet (192.168.1.0/24)`이다. 사용 가능한 서브넷 쪽에 있으면 눌러서 옮긴다.
4. **닫기**를 누른다.

- 설정해둔 subnet내에서 생성될 수 있도록 설정해주자.
- 인스턴스 하나에 여러 VPC의 서브넷을 연결할 수도 있다. 여러 네트워크를 연결하면 eth0이 기본 게이트웨이가 된다.
- Windows 이미지(MS-SQL 포함)는 정품 인증을 받아야 하므로 인터넷 게이트웨이가 연결된 서브넷을 eth0으로 둔다.

##### 플로팅 IP 설정

1. 인스턴스 목록에서 컨트롤 플레인으로 쓸 cluster1을 고르고 **플로팅 IP 관리**를 누른다.
2. 쓸 수 있는 플로팅 IP가 없으면 **+ 생성**으로 만든다.
3. 플로팅 IP와 네트워크 인터페이스(예: `edu1-cluster1: 192.168.1.14`)를 골라 **연결**을 누른다.

위 작업으로 생성된 인스턴스에 접근하기 위한 수단으로 **플로팅 IP**를 설정해주자.

- 외부에서 인스턴스로 접속하려면 인스턴스에 플로팅 IP를 연결해야 한다.
- 외부 네트워크로 나갈 수 없는 네트워크 인터페이스에는 연결할 수 없다. 서브넷에 인터넷 게이트웨이가 연결된 라우팅 테이블이 붙어 있어야 한다.
- 플로팅 IP는 연결하지 않아도 만들어 두면 요금이 나온다. 쓰지 않는 것은 지우는 편이 좋다.
- 다른 리전의 VPC와 통신하면 요금이 나온다. 리전 피어링을 쓰지 않으면 인터넷 트래픽으로, 쓰면 다른 리전 VPC 피어링 트래픽으로 계산되며 리전 피어링을 쓰는 쪽이 비용을 줄일 수 있다.

#### 네트워크 인터페이스 설정

추가적으로 마스터 노드에 사용할 인스턴스에 **새로운 네트워크 변수**를 추가할 것인데, 이는 다음 장에서 ingress-nginx-ip를 등록하여 사용할 것이기에 지금은 넘어가자.

#### 인스턴스 접속

접속 프로그램에는 아래 값을 넣는다.

| 항목 | Xshell | MobaXterm |
| --- | --- | --- |
| 이름 | `edu-cluster1` | |
| 프로토콜 | SSH | SSH |
| 호스트 | 컨트롤 플레인 노드(cluster1)의 플로팅 IP | 같은 플로팅 IP (Remote host) |
| 포트 | 22 | 22 |
| 사용자 이름 | `ubuntu` | `ubuntu` (Specify username) |
| 인증 | 사용자 인증에서 Public Key를 고르고 `K-PaaS-Key.pem` 지정 | Advanced SSH settings에서 Use private key를 켜고 `K-PaaS-Key.pem` 지정 |

앞서 저장해둔 **키페어 정보**와 **플로팅 IP**정보를 통해서 인스턴스에 접속할 수 있다.

##### SSH 생성 및 배포

플로팅 IP가 별도로 존재하지 않는 인스턴스는 별도의 과정을 통해서 접속할 수 있다. 일련의 과정에 대해서 알아보자.

**방법** : RSA 공개키를 이용하여 SSH 접속 설정하기.
- SSH Key 생성 및 배포 이후의 모든 설치과정은 **Control Plane Node**에서 진행한다.

1. Control Plane 노드에서 RSA 공개키 생성

   ```console
   $ ssh-keygen -t rsa
   Generating public/private rsa key pair.
   Enter file in which to save the key (/home/ubuntu/.ssh/id_rsa): [엔터키 입력]
   Enter passphrase (empty for no passphrase): [엔터키 입력]
   Enter same passphrase again: [엔터키 입력]
   ```

2. RSA 공개키 출력 및 복사

   ```console
   $ cat ~/.ssh/id_rsa.pub
   ssh-rsa <공개키 본문>
   ```

3. Control Plane의 authorized_keys 파일 본문 마지막 줄 하단에 붙여넣기

   ```console
   $ vi .ssh/authorized_keys
   ssh-rsa <원래 있던 공개키 본문>
   ssh-rsa <복사한 공개키 본문>
   ```

4. 해당 값을 워커노드의 각 authorized_keys 파일에 추가하기

5. 이를 통한 성공적인 (마스터->워커)로의 접속 확인하기

   ```console
   ubuntu@mgr-cluster1:~$ sudo ssh ubuntu@<인스턴스 IP> -i .ssh/id_rsa
   Welcome to Ubuntu 22.04.5 LTS (GNU/Linux 5.15.0-139-generic x86_64)

    * Documentation:  https://help.ubuntu.com
    * Management:     https://landscape.canonical.com
    * Support:        https://ubuntu.com/pro

    System information as of Mon Nov  3 00:02:45 KST 2025

     System load:  0.09               Processes:             191
     Usage of /:   24.1% of 48.27GB   Users logged in:       0
     Memory usage: 30%                IPv4 address for eth0: <인스턴스 IP>
     Swap usage:   0%

    * Strictly confined Kubernetes makes edge and IoT secure. Learn how MicroK8s
      just raised the bar for easy, resilient and secure K8s cluster deployment.

      https://ubuntu.com/engage/secure-kubernetes-at-the-edge

   Expanded Security Maintenance for Applications is not enabled.

   109 updates can be applied immediately.
   84 of these updates are standard security updates.
   To see these additional updates run: apt list --upgradable

   1 additional security update can be applied with ESM Apps.
   Learn more about enabling ESM Apps service at https://ubuntu.com/esm


   The list of available updates is more than a week old.
   To check for new updates run: sudo apt update
   New release '24.04.3 LTS' available.
   Run 'do-release-upgrade' to upgrade to it.


   Last login: Sun Nov  2 22:05:20 2025 from <접속한 IP>
   ubuntu@mgr-cluster3:~$
   ```

> 물론 워커노드에 플로팅 IP가 존재하지 않는다면, 최초 접근은 다른 방식으로 해야한다.
**sudo ssh ubuntu@{inner-ip} -i {앞선 .pem파일}**
마스터 노드에서 위와 같은 입력을 통해서 워커노드에 접근할 수 있고,
authorized_keys 파일 수정을 통해서 rsa 공개키를 통해서 접속할 수 있게 된다.

#### NFS 서버 설치

워커노드로 사용하지 않을 것이기 때문에, authorized_keys파일을 건들지 않고,
**sudo ssh ubuntu@{inner-ip} -i {앞선 .pem파일}** 을 입력하여 인스턴스에 접속한다.
> 이때, 에러가 뜰 수 있는데
pem 파일의 권한을 **$ chmod 600 {pem파일}** 명령을 입력하여 파일 권한모드를 변경해주자.

##### 설치 가이드

1. k-paas container platform 레포지토리 v1.6.1 접속

   주소는 [github.com/K-PaaS/container-platform/tree/v1.6.1](https://github.com/K-PaaS/container-platform/tree/v1.6.1)이다. `architecture`, `check-guide`, `install-guide`, `tech-edge/linkerd`, `use-guide` 폴더가 있고, 설치 문서는 `install-guide`에 모여 있다.

2. Readme 파일 속 **클러스터 설치 가이드 -> 스토리지 -> NFS 서버 설치** 접근

   문서 파일은 `install-guide/nfs-server-install-guide.md`이고, 문서 개요(목적, 범위)와 NFS Server 설치(Prerequisite, 설치, 동작확인)로 나뉜다.

3. 제시된 과정을 수행

   패키지를 설치하고 공유할 디렉터리를 만든다.

   ```bash
   sudo apt-get update
   sudo apt-get install -y nfs-common nfs-kernel-server portmap

   sudo mkdir -p /home/share/nfs
   sudo chmod 777 /home/share/nfs
   ```

   `sudo vi /etc/exports`로 파일을 열어 공유할 디렉터리와 접근할 노드를 적는다.

   ```text
   ## 형식 : [/공유디렉토리] [접근IP] [옵션]
   ## 예시 : /home/share/nfs 10.0.0.1(rw,no_root_squash,async)
   ...
   /home/share/nfs {{MASTER_NODE_PRIVATE_IP}}(rw,no_root_squash,async)
   /home/share/nfs {{WORKER1_NODE_PRIVATE_IP}}(rw,no_root_squash,async)
   /home/share/nfs {{WORKER2_NODE_PRIVATE_IP}}(rw,no_root_squash,async)
   ...
   ```

   - `rw`: 읽기와 쓰기를 모두 허용한다.
   - `no_root_squash`: 클라이언트의 root 요청을 익명 사용자로 바꾸지 않고 root 권한 그대로 처리한다. 파일도 클라이언트의 권한으로 만들어진다.
   - `async`: 바뀐 내용이 저장소에 기록되기 전에 먼저 응답한다. 성능을 높이려고 쓴다.

   설정을 마치면 서비스를 다시 시작한다.

   ```bash
   sudo /etc/init.d/nfs-kernel-server restart
   sudo systemctl restart portmap
   ```

4. 동작 확인

   ```console
   $ sudo exportfs -v
   /home/share/nfs
                   <world>(rw,async,wdelay,no_root_squash,no_subtree_check,sec=sys,rw,secure,no_root_squash,no_all_squash)
   ```

위 동작까지 수행했다면,
클라우드 플랫폼 사용을 위한 **IaaS 환경 구축**은 완수했다고 할 수 있다.

## 컨테이너 플랫폼 구축

### 설치 과정

![K-PaaS Container Platform을 인스턴스 환경 구성, 클러스터 설치, 포털 설치, 필요한 서비스 설치 순서로 구축하는 과정](./images/iaas-kubernetes-install-3.svg)

- 앞서 인스턴스 환경을 구성해보았다.
이제는 클러스터를 설치해보자.

### 클러스터 설치 준비

#### 배포 흐름

![IaaS 위에 Kubespray와 Kubernetes Cluster를 올리고 클러스터 정보를 변경한 뒤 Container Platform 패키지를 배포해 리소스를 생성하는 흐름](./images/iaas-kubernetes-install-4.svg)

이 흐름을 설치하는 순서로 적으면 다음과 같다.

1. 시스템 환경 구성, (NFS) 서버 설치
2. SSH KEY 생성 및 배포
3. K-PaaS CP 클러스터 Deployment 다운로드 및 설치(Kubespray 설치)
4. 환경변수 설정
5. Shell 스크립트 배포
6. 리소스 생성 확인

#### 시스템 구성

| 구분 | 필요한 수 | 참고 |
| --- | --- | --- |
| Install | 1개 | Install 인스턴스를 따로 두기를 권장하지만 Control Plane 인스턴스로 대신할 수 있다 |
| Control Plane | 1개 이상 | 테스트 환경은 1개, 운영 환경은 3개 이상 권장 |
| Worker | 1~3개 이상 | NFS 스토리지는 1개 이상, Rook-Ceph는 3개 이상 |
| Storage | 1개 | NFS를 쓸 때 필요 |
| Load Balancer | 1~2개 | HA Control Plane으로 구성할 때 필요 |

단일 Control Plane에 NFS 스토리지를 쓰는 구성은 다음과 같다.

![단일 Control Plane이 Node 세 개와 통신하고 세 Node가 별도의 NFS Storage를 함께 쓰는 구성](./images/iaas-kubernetes-install-5.svg)

단일 Control Plane에 Rook-Ceph를 쓰면 볼륨이 각 Node 안에 있다.

![단일 Control Plane이 Node 세 개와 통신하고 각 Node가 Rook-Ceph에 쓰는 볼륨을 직접 갖는 구성](./images/iaas-kubernetes-install-6.svg)

이 밖의 구성은 K-PaaS GitHub 가이드에 나와 있다.

- 실습은 NFS 스토리지 구성의 단일 Control Plane 으로 진행한다.

> **설치 조건**
> 노드 수는 위 표와 같고, 머신마다 아래 조건을 갖춰야 한다.

- deb나 rpm 패키지를 쓰는 Linux OS. 지원 OS는 Ubuntu 22.04이므로 설치 전에 꼭 확인한다.
- RAM 16 GB 이상 (최소 8 GB)
- CPU 4개 이상 (최소 2개)
- 클러스터의 모든 시스템이 서로 네트워크로 연결되고, 인터넷 연결도 원활해야 한다.

**Python 패키지 버전** (참고)

| 이름 | 버전 |
| --- | --- |
| ansible | 7.6.0 |
| cryptography | 41.0.1 |
| jinja2 | 3.1.2 |
| jmespath | 1.0.1 |
| MarkupSafe | 2.1.3 |
| netaddr | 0.8.0 |
| pbr | 5.11.1 |
| ruamel.yaml | 0.17.31 |
| ruamel.yaml.clib | 0.2.7 |

**주요 소프트웨어 버전** (참고)

| 이름 | 버전 |
| --- | --- |
| Kubespray | 2.23.0 |
| Kubernetes Native | 1.27.5 |
| CRI-O | 1.27.1 |
| MetalLB | 0.13.9 |
| Ingress Nginx Controller | 1.8.2 |
| Helm | 3.12.3 |
| Istio | 1.19.0 |
| Podman | 3.4.4 |
| OpenTofu | 1.6.0 |
| NFS Common | - |
| nfs-provisioner | 4.0.2 |
| Rook Ceph | 1.12.3 |
| Kubeflow | 1.7.0 |

두 표는 OpenTofu를 빼면 K-PaaS v1.5.0 가이드의 버전과 같다. 그 가이드에는 OpenTofu 자리에 Terraform 1.3.4가 있다. v1.6.1 가이드에는 Kubespray 2.27.0, Kubernetes 1.31.4로 적혀 있다.

**방화벽: Control Plane 노드** (필수 설정)

| 프로토콜 | 포트 | 용도 |
| --- | --- | --- |
| TCP | 111 | NFS PortMapper |
| TCP | 2049 | NFS |
| TCP | 2379-2380 | etcd server client API |
| TCP | 6443 | Kubernetes API Server |
| TCP | 10250 | Kubelet API |
| TCP | 10255 | Read-Only Kubelet API |
| TCP | 10257 | kube-controller-manager |
| TCP | 10259 | kube-scheduler |
| UDP | 4789 | Calico networking VXLAN |

**방화벽: Worker 노드** (필수 설정)

| 프로토콜 | 포트 | 용도 |
| --- | --- | --- |
| TCP | 111 | NFS PortMapper |
| TCP | 2049 | NFS |
| TCP | 10250 | Kubelet API |
| TCP | 10255 | Read-Only Kubelet API |
| TCP | 30000-32767 | NodePort Services |
| UDP | 4789 | Calico networking VXLAN |

10255는 K-PaaS 가이드의 표에 있지만, 가이드의 설치 스크립트는 인증 없이 읽을 수 있는 이 포트를 꺼 둔다(`kube_read_only_port: 0`).

**쿠버네티스 서비스의 External IP** (필수 설정)

- 포털 서비스를 Ingress로 외부에 노출하려면 Ingress Nginx Controller가 쓸 네트워크 인터페이스를 1개 만들고 Public IP를 할당해야 한다.
- 가이드에는 NHN Cloud와 KT Cloud의 설정 예시가 있다.

**로드밸런서** (HA Control Plane으로 구성할 때 필수)

- Public 클라우드에서는 각 CSP의 로드밸런서 서비스를 쓴다.
- Private 환경에서는 Keepalived와 HAProxy로 로드밸런서 인스턴스를 구성한다.
- HA Control Plane이 아니면 이 과정은 건너뛴다.
- 가이드에는 Public과 Private 각각의 설정 예시가 있다.

#### 클러스터 설치 과정

![환경 구성, NFS 서버 설치, SSH key 생성 및 배포, Deployment 다운로드, 환경변수 입력, 쉘 스크립트 배포, 설치 확인으로 이어지는 일곱 단계](./images/iaas-kubernetes-install-7.svg)

- 앞서 환경 구성, NFS 서버 설치, SSH key 생성 및 배포를 완료한 상태.
- deployment 다운로드부터 진행한다.

##### Deployment 다운로드

여기부터의 작업은 v1.6.1 tag가 아닌, master branch에서 진행됩니다.

```bash
git clone https://github.com/K-PaaS/cp-deployment.git
```

git clone을 통해서 설치한다. 받은 저장소에는 `applications`, `edge`, `multi`, `single`, `standalone` 폴더가 있다. 이를 통해서 클러스터 설치에 필요한 Deployment를 다운로드했다.

##### 환경변수 정의

클러스터 설치에 필요한 환경변수를 사전 정의 후 쉘 스크립트를 통해 설치를 진행할 것이다.

1. **$ cd cp-deployment/single/** 명령을 입력하여 **클러스터 설치경로로 이동**한다.

2. **$ vi cp-cluster-vars.sh** 명령을 입력하여 **클러스터 설치에 필요한 환경변수 정보를 입력**한다.

**(예시)**

```bash
#!/bin/bash

# Control Plane Node Count Variable (eg. 1, 3, 5 ...)
export KUBE_CONTROL_HOSTS=

# if KUBE_CONTROL_HOSTS > 1 (eg. external, stacked)
export ETCD_TYPE=

# if KUBE_CONTROL_HOSTS > 1
# HA Control Plane LoadBalanncer IP or Domain
export LOADBALANCER_DOMAIN=

# if ETCD_TYPE=external
# The number of ETCD node variable is set equal to the number of KUBE_CONTROL_HOSTS
export ETCD1_NODE_HOSTNAME=
export ETCD1_NODE_PRIVATE_IP=
...
export ETCD{n}_NODE_HOSTNAME=
export ETCD{n}_NODE_PRIVATE_IP=
...
# Master Node Info Variable
# The number of MASTER node variable is set equal to the number of KUBE_CONTROL_HOSTS
export MASTER1_NODE_HOSTNAME=
export MASTER1_NODE_PUBLIC_IP=
export MASTER1_NODE_PRIVATE_IP=
...
export MASTER{n}_NODE_HOSTNAME=
export MASTER{n}_NODE_PRIVATE_IP=
...

# Worker Node Count Variable
export KUBE_WORKER_HOSTS=

# Worker Node Info Variable
# The number of Worker node variable is set equal to the number of KUBE_WORKER_HOSTS
export WORKER1_NODE_HOSTNAME=
export WORKER1_NODE_PRIVATE_IP=
...
export WORKER{n}_NODE_HOSTNAME=
export WORKER{n}_NODE_PRIVATE_IP=
...

# Storage Variable (eg. nfs, rook-ceph)
export STORAGE_TYPE=

# if STORATE_TYPE=nfs
export NFS_SERVER_PRIVATE_IP=

# MetalLB Variable (eg. 192.168.0.150-192.168.0.160)
export METALLB_IP_RANGE=

# MetalLB Ingress Nginx Controller LoadBalancer Service External IP
export INGRESS_NGINX_PRIVATE_IP=
```

- **설명**

| 변수 | 입력값 | 뜻 |
| --- | --- | --- |
| `KUBE_CONTROL_HOSTS` | `1` | 컨트롤 플레인 노드 수 |
| `ETCD_TYPE` | (생략) | 컨트롤 플레인이 2개 이상일 때만 넣는다 |
| `LOADBALANCER_DOMAIN` | (생략) | 로드밸런서를 쓸 때만 넣는다 |
| `ETCD1_NODE_HOSTNAME`, `ETCD1_NODE_PRIVATE_IP` | (생략) | 컨트롤 플레인이 2개 이상이고 `ETCD_TYPE`이 external일 때만 넣는다 |
| `ETCD{n}_NODE_HOSTNAME`, `ETCD{n}_NODE_PRIVATE_IP` | (생략) | 위와 같다 |
| `MASTER1_NODE_HOSTNAME` | `edu{교육생번호}-cluster1` | 컨트롤 플레인 노드 이름 |
| `MASTER1_NODE_PUBLIC_IP` | `<공인 IP>` | 컨트롤 플레인 노드의 플로팅 IP |
| `MASTER1_NODE_PRIVATE_IP` | `192.168.1.###` | 컨트롤 플레인 노드의 사설 IP |
| `MASTER{n}_NODE_HOSTNAME`, `MASTER{n}_NODE_PRIVATE_IP` | (생략) | 컨트롤 플레인이 2개 이상일 때만 넣는다 |
| `KUBE_WORKER_HOSTS` | `3` | 워커 노드 수 |
| `WORKER1_NODE_HOSTNAME` | `edu{교육생번호}-cluster2` | 워커 노드 1의 이름 |
| `WORKER1_NODE_PRIVATE_IP` | `###.###.###.###` | 워커 노드 1의 사설 IP |
| `WORKER2_NODE_HOSTNAME` | `edu{교육생번호}-cluster3` | 워커 노드 2의 이름 |
| `WORKER2_NODE_PRIVATE_IP` | `###.###.###.###` | 워커 노드 2의 사설 IP |
| `WORKER3_NODE_HOSTNAME` | `edu{교육생번호}-cluster4` | 워커 노드 3의 이름 |
| `WORKER3_NODE_PRIVATE_IP` | `###.###.###.###` | 워커 노드 3의 사설 IP |
| `STORAGE_TYPE` | `nfs` | 스토리지 유형 |
| `NFS_SERVER_PRIVATE_IP` | `192.168.1.###` | NFS 노드의 사설 IP |
| `METALLB_IP_RANGE` | `192.168.1.150-192.168.1.160` | MetalLB가 쓸 IP 대역 |
| `INGRESS_NGINX_PRIVATE_IP` | `192.168.1.###` | Ingress Nginx Controller가 쓸 사설 IP |

v1.6.0부터는 위 표의 마지막 변수 이름이 `INGRESS_NGINX_IP`다. v1.6.1부터는 아래 변수도 넣어야 한다. 비워 두거나 `Y`, `N`이 아닌 값을 넣으면 설치 스크립트가 멈춘다.

| 변수 | 입력값 | 뜻 |
| --- | --- | --- |
| `INSTALL_KYVERNO` | `Y` | Kyverno를 설치해 Pod 보안 표준(PSS)과 네임스페이스 사이의 네트워크 격리 정책을 적용할지 정한다 |

##### 쉘 스크립트 배포

**$ source deploy-cp-cluster.sh** 명령을 입력하여 진행한다.

- 쉘 스크립트를 통해 필요 패키지 설치, 클러스터 설치 환경변수 설정, Ansible playbook을 통한 컨테이너 플랫폼 클러스터 설치를 순차적으로 진행한다.
> 이때, skipping 로그를 확인할 수 있는데,
실행 조건에 맞지 않아 건너뛴 작업이라, 무시해도 된다.

여기까지 진행하면 클러스터 설치 완료~ 가 아니라 한가지 빠진 설명이 존재한다.

##### 네트워크 인터페이스 설정

앞서 추후에 다룬다고 언급했던 **새로운 네트워크 변수 추가**에 대한 작업을 진행해야 한다. 우선, 설치한 클러스터에서 **$ kubectl get svc -n ingress-nginx**를 입력하여 입력한 ip주소가 잘 붙어있는지 확인하자.

```console
ubuntu@mgr-cluster1:~/cp-deployment/single$ kubectl get svc -n ingress-nginx
NAME                                 TYPE           CLUSTER-IP     EXTERNAL-IP     PORT(S)                      AGE
ingress-nginx-controller             LoadBalancer   <CLUSTER-IP>   <EXTERNAL-IP>   80:31080/TCP,443:31443/TCP   13d
ingress-nginx-controller-admission   ClusterIP      <CLUSTER-IP>   <none>          443/TCP                      13d
```

> 이걸 사용하는 간단한 이유를 설명하자면
**NGINX Ingress Controller를 통해서 바깥에서 들어오는 트래픽을 내부 서비스로 라우팅 하기 위함**이다.
설치한 클러스터에 등록한 정보를 새로운 **네트워크 인터페이스**로 등록하여 사용하도록 한다.

새로운 네트워크 인터페이스를 추가하려면 인스턴스를 중지하고 수행해주자.

| 항목 | 입력값 |
| --- | --- |
| 이름 | `mgr-network-interface` |
| VPC | `Default Network (<VPC 대역>/16)` |
| 서브넷 | `<서브넷 이름> (<서브넷 대역>/24)` |
| 사설 IP | **지정**을 고르고 ingress-nginx의 IP를 넣는다. 서브넷의 CIDR 범위 안에 있어야 한다 |
| 가상 IP | 사용 안 함 |
| 보안 | 사용 |
| 보안 그룹 | `default` |

`default` 보안 그룹의 규칙은 다음과 같다.

| 방향 | IP 프로토콜 | 포트 범위 | Ether | 원격 |
| --- | --- | --- | --- | --- |
| 수신 | 임의 | - | IPv6 | default |
| 송신 | 임의 | - | IPv6 | ::/0 (CIDR) |
| 송신 | 임의 | - | IPv4 | 0.0.0.0/0 (CIDR) |
| 수신 | 임의 | - | IPv4 | default |
| 수신 | TCP | 1-65535 | IPv4 | 0.0.0.0/0 (CIDR) |

마지막 규칙은 TCP 포트 전체를 모든 주소에 연 것이다. 실제 서비스에서는 필요한 포트만 열어야 한다. 네트워크 인터페이스를 사용할 서브넷까지 지정해준 뒤, 마스터 노드의 네트워크 인터페이스에 추가적인 연결을 진행해준다.

![플로팅 IP 하나는 mgr-cluster1의 기본 인터페이스에, 다른 하나는 ingress-nginx-controller의 EXTERNAL-IP를 가진 인터페이스에 연결한 플로팅 IP 관리 화면](./images/iaas-kubernetes-install-8.png)

플로팅 IP 까지 추가해주면 된다. 여기까지 진행하여 클러스터 설치에 대한 작업이 완료되었다.

##### 클러스터 설치 확인

설치된 클러스터는 아래와 같이 확인해볼 수 있다.

Kubernetes Node 확인

```console
ubuntu@edu1-cluster1:~$ kubectl get nodes
NAME            STATUS   ROLES           AGE   VERSION
edu1-cluster1   Ready    control-plane   93m   v1.28.6
edu1-cluster2   Ready    <none>          92m   v1.28.6
edu1-cluster3   Ready    <none>          92m   v1.28.6
edu1-cluster4   Ready    <none>          92m   v1.28.6
```

kube-system 네임스페이스의 Pod 확인

```console
ubuntu@edu1-cluster1:~$ kubectl get pods -n kube-system
NAME                                      READY   STATUS    RESTARTS       AGE
calico-kube-controllers-648dffd99-bdmbn   1/1     Running   0              163m
calico-node-7l4r8                         1/1     Running   0              164m
calico-node-ctdff                         1/1     Running   0              164m
calico-node-j757z                         1/1     Running   0              164m
calico-node-qhh45                         1/1     Running   0              164m
coredns-77f7cc69db-9wvn6                  1/1     Running   0              163m
coredns-77f7cc69db-q6dgp                  1/1     Running   0              163m
dns-autoscaler-8576bb9f5b-hgzpj           1/1     Running   0              163m
kube-apiserver-edu1-cluster1              1/1     Running   0              160m
kube-controller-manager-edu1-cluster1     1/1     Running   3 (160m ago)   165m
kube-proxy-k8m2v                          1/1     Running   0              164m
kube-proxy-mfngc                          1/1     Running   0              164m
kube-proxy-tf2jt                          1/1     Running   0              164m
kube-proxy-wk7bh                          1/1     Running   0              164m
kube-scheduler-edu1-cluster1              1/1     Running   3 (160m ago)   165m
metrics-server-bd6df7764-5nfg4            1/1     Running   0              163m
nginx-proxy-edu1-cluster2                 1/1     Running   0              164m
nginx-proxy-edu1-cluster3                 1/1     Running   0              164m
nginx-proxy-edu1-cluster4                 1/1     Running   0              164m
nodelocaldns-5tkfm                        1/1     Running   0              163m
nodelocaldns-m8zwr                        1/1     Running   0              163m
nodelocaldns-txd6z                        1/1     Running   0              163m
nodelocaldns-xhvzx                        1/1     Running   0              163m
```

> **주의 사항**
> 리소스를 직접 만들 때 아래 이름은 접두어(prefix)로 쓰지 않는다.

| 리소스 | 쓰지 말아야 할 접두어 |
| --- | --- |
| 전체 Resource | `kube*` |
| Namespace | `all`, `kubernetes-dashboard`, `cp-portal-temp-namespace` |
| Role | `cp-init-role`, `cp-admin-role` |
| ResourceQuota | `cp-low-resourcequota`, `cp-medium-resourcequota`, `cp-high-resourcequota` |
| LimitRanges | `cp-low-limitrange`, `cp-medium-limitrange`, `cp-high-limitrange` |
| Pod | `nodes`, `resources` |

**생성된 파드 삭제법**
```bash
kubectl delete -f deployment.yaml -f service.yaml 
```
위 명령을 실행하여
- deployment.yaml
  - deployment 객체가 지워진다.
- service.yaml
  - service 객체가 지워진다.
  
파드를 삭제할 때에는
**kubectl delete pod {pod name}** 명령을 입력하자.

### 컨테이너 플랫폼 포털 구축

#### 시스템 구성도

![master와 여러 node로 된 Kubernetes Cluster에 Portal, Pipeline, Source Control, Harbor, Keycloak, Kubeflow, Vault가 올라가고 NFS나 Ceph를 쓰는 Storage Class가 연결된 구성](./images/iaas-kubernetes-install-9.svg)

각 서비스는 다음 요소로 이루어진다.

| 서비스 | 구성 요소 |
| --- | --- |
| Portal | Portal-API, Common-API, Web-UI, Terraman, Metrics-API, Portal-Broker |
| Pipeline | Pipeline-API, Common-API, Web-Pipeline, Inspection-API, Pipeline-Broker, Inspection-Svr, CI-Server, Config-Server, PostgreSQL |
| Source Control | SC-API, Web-SC, SC-Broker, SCM-Server |
| Harbor | Chartmuseum, Core, Portal, JobService, Nginx, Database, Redis 등 |
| Keycloak | Keycloak |
| Kubeflow | Ml-pipeline 등 |
| Vault | vault |

- portal, pipeline, source control 을 설치할 것이다.

> 방화벽 정보 설정
> 마스터 노드와 워커 노드에 열어 둘 포트는 앞의 설치 조건에 적은 방화벽 표와 같다.

#### 설치 진행방식

가이드의 Single Cloud 배포 항목에는 다음 문서와 파일이 있다.

| 구분 | 문서와 파일 |
| --- | --- |
| 클러스터 설치 | 클러스터 설치 가이드 |
| 포털 설치 | 포털 설치 가이드, 설치 및 배포 파일, 릴리즈 파일 |
| 서비스 설치 | 파이프라인 설치 가이드, 소스 컨트롤 설치 가이드 |
| Kubeflow 튜토리얼 | Kubeflow 파이프라인 튜토리얼 가이드 |

클러스터 설치와 같은 방식으로, **k-paas cloud platform - git** 에 접속하여 설치를 진행할 것이다.

> **알아두면 좋은 정보**
> 포털을 설치할 때 넣는 변수는 다음과 같다.

| 변수 | 넣을 값 | 참고 |
| --- | --- | --- |
| `K8S_MASTER_NODE_IP` | 마스터 노드의 Public IP | 마스터 노드에 접근하기 어려우면 워커 노드의 Public IP |
| `K8S_CLUSTER_API_SERVER` | Kubernetes API Server URL | 기본은 `https://${K8S_MASTER_NODE_IP}:6443`. 6443 포트로 받는 형식이 아니면 고친다 |
| `K8S_STORAGECLASS` | StorageClass 이름 | 기본은 `cp-storageclass`. 다른 StorageClass를 쓰면 그 이름 |
| `HOST_CLUSTER_IAAS_TYPE` | IaaS 번호 | `1` AWS, `2` OPENSTACK, `3` NAVER, `4` NHN, `5` KT |
| `HOST_DOMAIN` | 호스트 도메인 | `{ingress-nginx-controller 서비스의 EXTERNAL-IP}.nip.io`. EXTERNAL-IP에 외부에서 접속할 수 없으면 그 IP에 연결한 플로팅 IP를 넣는다 |
| `PROVIDER_TYPE` | 포털 제공 타입 | 단독 배포형이라 `standalone`. v1.6.0 가이드부터는 이 변수가 없다 |

#### 포털 설치

포털파트에 제공된 방식을 순차적으로 따라가면 된다. 패키지 압축파일 다운로드, 압축해제 및 확인을 진행한다.

> 봐둘만한 세부 과정

- 올바른 경로에 Deployment 파일이 다운로드 되도록 만든다.

  ```bash
  # Deployment 파일 다운로드 경로 생성
  mkdir -p ~/workspace/container-platform
  cd ~/workspace/container-platform
  ```

- deployment 파일 압축 해제를 해준다.

  ```bash
  # Deployment 파일 압축 해제
  tar -xvf cp-portal-deployment-v1.5.1.tar.gz
  ```

  파일 이름의 버전은 받은 릴리즈에 맞춘다. v1.6.1 가이드에서는 `cp-portal-deployment-v1.6.1.tar.gz`이다.

- deployment 파일 디렉토리는 이렇게 구성된다.

  ```text
  cp-portal-deployment
  ├── script          # 싱글 클러스터 컨테이너 플랫폼 포털 배포 관련 변수 및 스크립트 파일 위치
  ├── script_mc       # 멀티 클러스터 컨테이너 플랫폼 포털 배포 관련 변수 및 스크립트 파일 위치
  ├── images          # 컨테이너 플랫폼 포털 이미지 파일 위치
  ├── charts          # 컨테이너 플랫폼 포털 Helm Charts 파일 위치
  ├── values_orig     # 컨테이너 플랫폼 포털 Helm Charts values 파일 위치
  ├── vault_orig      # 컨테이너 플랫폼 포털 인증 데이터 관리를 위한 Vault 배포 파일 위치
  ├── keycloak_orig   # 컨테이너 플랫폼 포털 사용자 인증 관리를 위한 Keycloak 배포 파일 위치
  └── istio_mc        # 서비스 메시 관련 파일 위치
  ```

##### sh 파일 수정사항 반영

```bash
# COMMON VARIABLE (Please change the value of the variables below.)
K8S_MASTER_NODE_IP="<공인 IP>"                               # Kubernetes Master Node Public IP
K8S_CLUSTER_API_SERVER="https://${K8S_MASTER_NODE_IP}:6443"  # kubernetes API Server (e.g. https://${K8S_MASTER_NODE_IP}:6443)
K8S_STORAGECLASS="cp-storageclass"                           # Kubernetes StorageClass Name (e.g. cp-storageclass)
HOST_CLUSTER_IAAS_TYPE="4"                                   # Kubernetes Cluster IaaS Type ([1] AWS, [2] OPENSTACK, [3] NAVER, [4] NHN, [5] KT)
HOST_DOMAIN="<공인 IP>.nip.io"                               # Host Domain (e.g. xx.xxx.xxx.xx.nip.io)
```

K8S_MASTER_NODE_IP : 기존 플로팅 IP
IAAS_TYPE : 4 #(nhn cloud에 할당된 번호)
HOST_DOMAIN : 새로붙인 네트워크 인터페이스의 플로팅 IP

이때, host_domain 에서 ip 주소 뒤에 **.nip.io**를 붙이게 되면 "DNS 설정 없이도" 바로 도메인처럼 쓸 수 있게된다.

**$ kubectl get pods -n {네임스페이스명}**을 통해서 설치된 리소스가 정상적으로 동작하는지를 확인하자. ingress를 조회하면 .nip.io가 붙은 주소를 볼 수 있다.

```console
$ kubectl get pods -n keycloak
NAME                          READY   STATUS    RESTARTS   AGE
cp-keycloak-c6486d687-2xsdk   1/1     Running   0          4m40s
cp-keycloak-c6486d687-tl927   1/1     Running   0          4m40s
```

컨테이너 플랫폼 포털 **사용자 인증**을 관리하는 **Keycloak** 리소스까지 조회를 진행해보자.

> 이외에도 확인할 정보들

- 인증 데이터를 관리하는 **Vault**
- 메타 데이터(다른 데이터를 기술하기 위해 사용하는 데이터)를 관리하는 **MariaDB**
- 포털 리소스 삭제
  - 포털이 운영되는 상태에서 해당 스크립트 실행 시, 운영에 필요한 리소스가 모두 삭제되므로 유의.

  ```console
  $ cd ~/workspace/container-platform/cp-portal-deployment/script
  $ chmod +x uninstall-cp-portal.sh
  $ ./uninstall-cp-portal.sh
  Are you sure you want to delete the container platform portal? <y/n> y
  ```

이 과정을 진행하여, 설치된 포털 플랫폼은 **cp-portal-ingress의 hosts 정보**를 주소창에 입력하여 접속할 수 있게된다.

```console
ubuntu@mgr-cluster1:~$ kubectl get ingress -A
NAMESPACE     NAME                CLASS   HOSTS                          ADDRESS        PORTS     AGE
chartmuseum   chartmuseum         nginx   chartmuseum.<공인 IP>.nip.io   192.168.1.90   80, 443   28m
cp-portal     cp-portal-ingress   nginx   portal.<공인 IP>.nip.io        192.168.1.90   80, 443   28m
harbor        harbor-ingress      nginx   harbor.<공인 IP>.nip.io        192.168.1.90   80, 443   30m
keycloak      keycloak            nginx   keycloak.<공인 IP>.nip.io      192.168.1.90   80, 443   28m
openbao       openbao             nginx   openbao.<공인 IP>.nip.io       192.168.1.90   80, 443   31m
```

K-PaaS v1.6.1.1 가이드부터는 Vault 자리에 Vault에서 갈라져 나온 OpenBao를 쓴다. 그래서 조회 결과에도 `openbao`로 나온다.

- 해당 포털에 접속하여 **CRUD를 대시보드 상에서 처리**할 수 있다.

#### 파이프라인 설치, 소스컨트롤 설치

포털 설치와 같은 방식으로 각자에 맞게 진행해준다.
> host_domain 정보 잊지말고 변경해야 한다.

- pipeline deployment 파일 디렉토리는 이렇게 구성된다.

  ```text
  cp-pipeline-deployment
  ├── script        # 컨테이너 플랫폼 파이프라인 배포 관련 변수 및 스크립트 파일 위치
  ├── images        # 컨테이너 플랫폼 파이프라인 이미지 파일 위치
  ├── charts        # 컨테이너 플랫폼 파이프라인 Helm Charts 파일 위치
  └── values_orig   # 컨테이너 플랫폼 파이프라인 Helm Charts values 파일 위치
  ```

- source control deployment 파일 디렉토리는 이렇게 구성된다.

  ```text
  cp-source-control-deployment
  ├── script        # 컨테이너 플랫폼 소스 컨트롤 배포 관련 변수 및 스크립트 파일 위치
  ├── images        # 컨테이너 플랫폼 소스 컨트롤 이미지 파일 위치
  ├── charts        # 컨테이너 플랫폼 소스 컨트롤 Helm Charts 파일 위치
  └── values_orig   # 컨테이너 플랫폼 소스 컨트롤 Helm Charts values.yaml 파일 위치
  ```

파이프라인을 통해서는 **ci/cd 구성에 관여**할 수 있고,
소스컨트롤을 통해서는 **형상관리**를 할 수 있다. (GitHub과 비슷한 역할)

##### 각 요소 리소스 삭제

- 파이프라인

  ```console
  $ cd ~/workspace/container-platform/cp-pipeline-deployment/script
  $ chmod +x uninstall-cp-pipeline.sh
  $ ./uninstall-cp-pipeline.sh
  Are you sure you want to delete the container platform pipeline? <y/n> # y 입력
  ```

- 소스컨트롤

  ```console
  $ cd ~/workspace/container-platform/cp-source-control-deployment/script
  $ chmod +x uninstall-cp-source-control.sh
  $ ./uninstall-cp-source-control.sh
  Are you sure you want to delete the container platform source control? <y/n> # y 입력
  ```

두 서비스의 개념을 간단히 정리한다.

### 파이프라인 서비스

#### 정의

배포에서 말하는 파이프라인은 소스를 빌드해서 운영환경에 올리기까지의 단계다.

![소스 컴파일 및 바이너리 제작, 자동화가 불가능한 테스트 실행, 운영환경에 배포로 이어지는 배포 파이프라인](./images/iaas-kubernetes-install-11.svg)

- 배포 파이프라인은 지속적 제공(Continuous Delivery)의 중심이 되는 요소다.
- 자동화된 빌드와 테스트 환경을 만들 때 피드백을 빨리 받으려고 빌드를 여러 단계로 나눈다.
- 단계를 나누면 시간은 늘어나지만 단계마다 검증하므로 신뢰도가 높아진다.
- 각 단계는 설정에 따라 자동이나 수동으로 실행할 수 있다.
- 빌드 시간을 줄이려고 여러 서버에서 동시에 수행할 수 있다.

#### 이름이 같은 다른 파이프라인

파이프라인은 여러 공정을 이어 놓고 동시에 진행한다는 뜻으로 다른 곳에서도 쓰인다.

- 셸에서는 명령들 사이를 수직선(`|`)으로 이어, 왼쪽 명령의 출력을 오른쪽 명령의 입력으로 연결하는 것을 말한다.
- 하드웨어에서는 명령어를 겹쳐서 처리하는 방식을 말한다.

![파이프라인화가 안 된 프로세스는 명령어를 하나씩 차례로 처리하고 파이프라인화된 프로세스는 페치, 디코드, 실행, 주소변환 단계를 한 칸씩 어긋나게 겹쳐 처리하는 비교](./images/iaas-kubernetes-install-10.svg)

- 파이프라인화가 안 되면 한 번에 명령어 하나만 처리한다. 한 단계를 처리하는 동안 다른 부분은 쉰다.
- 파이프라인화하면 앞 명령어를 실행하는 중에 다음 명령어를 시작한다. 한 명령어의 한 단계를 처리하는 동안 다른 부분에서 다른 명령어의 다른 단계를 처리하므로 속도가 빨라진다.

### 소스컨트롤 서비스

#### 정의

- 시스템 형상 요소의 기능적 특성이나 물리적 특성을 문서화하고 그러한 특성의 변경을 관리하며, 변경의 과정이나 실현 상황을 기록 및 보고하여 지정된 요건이 충족되었다는 사실을 검증하는 것, 또는 그 과정

> 형상관리는 프로젝트를 개발하는 동안 생산성과 안정성을 높여 **좋은 품질의 소프트웨어를 생산**하고 **유지보수도 용이**하게 하는데 목적이 있다.

#### 기능 및 역할

SCM(Software Configuration Management)이 하는 일은 다음과 같다.

- 언제든 특정 시점의 가장 안정적인 버전을 유지할 수 있도록 변경 상태를 보이게 한다.
- 누가, 무엇을, 언제, 왜 바꿨는지 알려 준다.
- 변경을 관리해 무절제한 변경을 막고 변경에 따른 부작용을 줄인다.
- 프로젝트를 체계적이고 효율적으로 통제한다. 가시성과 추적성을 보장해 생산성과 품질을 높인다.
