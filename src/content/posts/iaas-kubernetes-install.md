---
title: "IaaS 환경 구성과 Kubernetes Cluster 설치"
date: 2025-11-03T04:08:18.873+09:00
series: cloud-native
description: "NHN Cloud에 인스턴스 5대를 만들고 K-PaaS 컨테이너 플랫폼으로 쿠버네티스 클러스터를 설치한 과정"
---

빈 서버로 쿠버네티스 클러스터를 만들려면 설치 스크립트를 실행하기 전에 네트워크, 노드 사이의 SSH 접속, 공유 스토리지가 준비되어 있어야 한다. 설치가 끝나 노드가 모두 `Ready`로 보여도, 외부 주소를 연결하지 않으면 클러스터 밖에서 Ingress로 들어올 수 없다.

이 글에서는 NHN Cloud에 인스턴스 다섯 대를 만들어 컨트롤 플레인 1대, 워커 3대, NFS 서버 1대로 쓰고, 그 위에 K-PaaS 컨테이너 플랫폼으로 쿠버네티스 클러스터를 설치한다. 노드 구성과 설치 조건을 먼저 확인한 뒤 인스턴스 생성, SSH 연결, NFS 서버 설치, 클러스터 설치, 외부 접속 연결 순서로 진행한다. 설치되는 소프트웨어의 역할은 [Kubernetes 기반 Container Platform 구성 이해하기](/posts/container-platform-architecture/)에서 다뤘다.

## 전체 구성과 설치 순서

### NHN Cloud 구조

NHN Cloud에서 외부 요청을 받는 서비스를 구성하는 예시는 다음과 같다.

![External User의 요청이 Floating IP와 Internet Gateway, VPC-Hub의 Network Firewall, VPC Peering을 거쳐 VPC-Spoke의 WEB, WAS, DB로 차례로 전달되는 NHN Cloud 구조](./images/container-platform-architecture-5.svg)

외부 요청은 VPC-Hub의 Network Firewall을 먼저 지나고, VPC Peering으로 연결된 VPC-Spoke에서 WEB, WAS, DB Subnet 순서로 들어간다. WEB, WAS, DB는 각각 두 가용 영역(AZ-A, AZ-B)에 나뉘어 있다. 이 글의 실습은 이보다 단순하게, 디폴트 VPC 안에 만든 서브넷 하나에 인스턴스 다섯 대를 둔다.

VPC, Subnet, Compute Instance, Load Balancer, Storage, Network 같은 리소스를 먼저 구성하고, 그 위에 Kubernetes Cluster와 Container Platform을 올린다.

### 노드 구성

클러스터를 이루는 인스턴스의 역할과 필요한 수는 다음과 같다.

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

이 밖의 구성은 K-PaaS GitHub 가이드에 나와 있다. 실습은 단일 Control Plane에 NFS 스토리지를 쓰는 구성으로 진행하고, Install 인스턴스는 따로 두지 않는다.

### 설치 순서

K-PaaS Container Platform은 다음 순서로 구축한다.

![K-PaaS Container Platform을 인스턴스 환경 구성, 클러스터 설치, 포털 설치, 필요한 서비스 설치 순서로 구축하는 과정](./images/iaas-kubernetes-install-3.svg)

이 글에서는 앞의 두 단계인 인스턴스 환경 구성과 클러스터 설치를 다룬다. IaaS 위에 클러스터를 올리고 리소스를 배포하는 흐름은 다음과 같다.

![IaaS 위에 Kubespray와 Kubernetes Cluster를 올리고 클러스터 정보를 변경한 뒤 Container Platform 패키지를 배포해 리소스를 생성하는 흐름](./images/iaas-kubernetes-install-4.svg)

이 흐름을 설치하는 순서로 적으면 다음과 같다.

1. 시스템 환경 구성, (NFS) 서버 설치
2. SSH KEY 생성 및 배포
3. K-PaaS CP 클러스터 Deployment 다운로드 및 설치(Kubespray 설치)
4. 환경변수 설정
5. Shell 스크립트 배포
6. 리소스 생성 확인

## 설치 조건 확인하기

### 운영체제와 사양

노드 수는 앞의 표와 같고, 머신마다 아래 조건을 갖춰야 한다.

- deb나 rpm 패키지를 쓰는 Linux OS. 지원 OS는 Ubuntu 22.04이므로 설치 전에 꼭 확인한다.
- RAM 16 GB 이상 (최소 8 GB)
- CPU 4개 이상 (최소 2개)
- 클러스터의 모든 시스템이 서로 네트워크로 연결되고, 인터넷 연결도 원활해야 한다.

### 소프트웨어 버전

설치 스크립트가 사용하는 Python 패키지의 버전은 다음과 같다.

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

함께 설치되는 주요 소프트웨어의 버전은 다음과 같다.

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

두 표는 참고용이고, OpenTofu를 빼면 K-PaaS v1.5.0 가이드의 버전과 같다. 그 가이드에는 OpenTofu 자리에 Terraform 1.3.4가 있다. v1.6.1 가이드에는 Kubespray 2.27.0, Kubernetes 1.31.4로, v1.6.2 가이드에는 Kubespray 2.28.0, Kubernetes 1.32.5로 적혀 있다.

### 방화벽

노드 사이의 통신과 외부 접속에 필요한 포트는 반드시 열어야 한다.

| 프로토콜 | 포트 | 여는 노드 | 용도 |
| --- | --- | --- | --- |
| TCP | 80, 443 | 모두 | Ingress Nginx Controller |
| TCP | 111 | 모두 | NFS PortMapper |
| TCP | 2049 | 모두 | NFS |
| TCP | 2379-2380 | Control Plane | etcd server client API |
| TCP | 6443 | Control Plane | Kubernetes API Server |
| TCP | 10250 | 모두 | Kubelet API |
| TCP | 10255 | 모두 | Read-Only Kubelet API |
| TCP | 10257 | Control Plane | kube-controller-manager |
| TCP | 10259 | Control Plane | kube-scheduler |
| TCP | 30000-32767 | 모두 | NodePort Services |
| UDP | 4789 | 모두 | Calico networking VXLAN |

NHN Cloud에서는 인스턴스의 보안 그룹에서 이 포트를 연다. 10255는 K-PaaS 가이드의 표에 있지만, 가이드의 설치 스크립트는 인증 없이 읽을 수 있는 이 포트를 꺼 둔다(`kube_read_only_port: 0`).

### External IP와 로드밸런서

쿠버네티스 서비스의 External IP는 반드시 준비한다.

- 포털 서비스를 Ingress로 외부에 노출하려면 Ingress Nginx Controller가 쓸 네트워크 인터페이스를 1개 만들고 Public IP를 할당해야 한다.
- 가이드에는 NHN Cloud와 KT Cloud의 설정 예시가 있다.

로드밸런서는 HA Control Plane으로 구성할 때만 필요하다.

- Public 클라우드에서는 각 CSP의 로드밸런서 서비스를 쓴다.
- Private 환경에서는 Keepalived와 HAProxy로 로드밸런서 인스턴스를 구성한다.
- HA Control Plane이 아니면 이 과정은 건너뛴다.
- 가이드에는 Public과 Private 각각의 설정 예시가 있다.

## NHN Cloud에 인스턴스 만들기

쿠버네티스를 올릴 IaaS는 다음 순서로 설정한다.

![대시보드 접속, 네트워크 설정, 인스턴스 생성 및 설정, 네트워크 인터페이스 설정, 인스턴스 접속 순서로 이어지는 환경 설정 과정](./images/iaas-kubernetes-install-1.svg)

네트워크 인터페이스 설정은 컨트롤 플레인으로 쓸 인스턴스에 ingress-nginx의 IP를 등록하는 작업이라, 클러스터를 설치한 뒤에 진행한다.

### 조직과 프로젝트 선택

실습은 조직 OPA, 프로젝트 숭실대학교1에서 진행했다.

![NHN Cloud 콘솔 위쪽에서 조직 이노그리드 클라우드 OPA와 프로젝트 숭실대학교1을 고른 화면](./images/iaas-kubernetes-install-2.png)

### 서브넷 생성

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

서브넷은 디폴트 VPC 안에 만든다. 커스텀 VPC를 쓰면 보안, 격리, 확장, 하이브리드를 염두에 두고 설계할 수 있지만 초기 구성에 손이 많이 간다.

VPC에서 서브넷으로 트래픽 경로가 이어지려면 서브넷이 **라우팅 테이블**에 연결되어 있어야 한다. 서브넷을 만들면 VPC의 기본 라우팅 테이블에 자동으로 연결되고, 다른 라우팅 테이블을 쓰려면 다음과 같이 직접 연결한다.

1. 만든 서브넷을 고르고 **라우팅 테이블 연결**을 누른다.
2. 연결할 라우팅 테이블을 고른다(예: `vpc-5bc5ca0c-b696`). 같은 VPC 안에 있는 라우팅 테이블에만 연결할 수 있다.
3. **확인**을 누른다.

### 이미지 선택

Compute > Instance로 들어가 **+ 인스턴스 생성**을 누른다.

- 인스턴스 템플릿은 **사용 안 함**으로 둔다.
- 공용 이미지에서 `ubuntu`를 검색하면 빨리 찾을 수 있다. **Ubuntu Server 22.04 LTS**를 고른다.

| 이미지 이름 | 설명 | 최소 블록 스토리지 | 비트 |
| --- | --- | --- | --- |
| Ubuntu Server 22.04 LTS | Ubuntu Server 22.04.3 LTS (2024.02.20) | 20 GB | 64 Bit |

### 인스턴스 정보 입력

인스턴스 정보에는 다음 값을 넣는다.

| 항목 | 입력값 | 참고 |
| --- | --- | --- |
| 가용성 영역 | `kr-pub-a` | |
| 인스턴스 이름 | `edu{교육생 번호}-cluster` | 예: `edu1-cluster`, 90자 이내 |
| 인스턴스 타입 | `r2.c2m8` | Memory Optimized, 2 vCPU, 8 GB. `r2`로 검색 |
| 인스턴스 수 | 5 | 컨트롤 플레인 1, 워커 3, NFS 1 |
| 키 페어 | 기존 키 페어 선택 또는 생성 | 이름은 32자 이내, 영문자, 숫자, `-`, `_` |
| 루트 블록 스토리지 타입 | SSD | |
| 루트 블록 스토리지 크기 | 50 GB | 20~2000 GB |

인스턴스를 여러 대 한 번에 만들면 이름 뒤에 `-1`, `-2` 같은 번호가 붙는다. 이 글에서는 다섯 대를 `edu1-cluster1`부터 `edu1-cluster5`까지로 적는다.

실습에서는 미리 만들어 둔 키 페어를 등록해 썼다. 키 페어는 인스턴스에 접속할 때 반드시 필요하므로 잃어버리지 않게 보관한다.

### 인스턴스 네트워크 선택

1. 네트워크 설정에서 **네트워크 인터페이스 생성**을 고른다.
2. **설정 변경**을 누른다.
3. 선택된 서브넷(eth0)이 내 번호로 만든 서브넷인지 확인한다. 예시는 `edu1-subnet (192.168.1.0/24)`이다. 사용 가능한 서브넷 쪽에 있으면 눌러서 옮긴다.
4. **닫기**를 누른다.

- 인스턴스 하나에 여러 VPC의 서브넷을 연결할 수도 있다. 여러 네트워크를 연결하면 eth0이 기본 게이트웨이가 된다.
- Windows 이미지(MS-SQL 포함)는 정품 인증을 받아야 하므로 인터넷 게이트웨이가 연결된 서브넷을 eth0으로 둔다.

### 플로팅 IP 연결

1. 인스턴스 목록에서 컨트롤 플레인으로 쓸 cluster1을 고르고 **플로팅 IP 관리**를 누른다.
2. 쓸 수 있는 플로팅 IP가 없으면 **+ 생성**으로 만든다.
3. 플로팅 IP와 네트워크 인터페이스(예: `edu1-cluster1: 192.168.1.14`)를 골라 **연결**을 누른다.

- 외부에서 인스턴스로 접속하려면 인스턴스에 플로팅 IP를 연결해야 한다.
- 외부 네트워크로 나갈 수 없는 네트워크 인터페이스에는 연결할 수 없다. 서브넷에 인터넷 게이트웨이가 연결된 라우팅 테이블이 붙어 있어야 한다.
- 플로팅 IP는 연결하지 않아도 만들어 두면 요금이 나온다. 쓰지 않는 것은 지우는 편이 좋다.
- 다른 리전의 VPC와 통신하면 요금이 나온다. 리전 피어링을 쓰지 않으면 인터넷 트래픽으로, 쓰면 다른 리전 VPC 피어링 트래픽으로 계산되며 리전 피어링을 쓰는 쪽이 비용을 줄일 수 있다.

## SSH로 노드 연결하기

### 컨트롤 플레인 노드에 접속

접속 프로그램에는 아래 값을 넣는다.

| 항목 | Xshell | MobaXterm |
| --- | --- | --- |
| 이름 | `edu-cluster1` | |
| 프로토콜 | SSH | SSH |
| 호스트 | 컨트롤 플레인 노드(cluster1)의 플로팅 IP | 같은 플로팅 IP (Remote host) |
| 포트 | 22 | 22 |
| 사용자 이름 | `ubuntu` | `ubuntu` (Specify username) |
| 인증 | 사용자 인증에서 Public Key를 고르고 `K-PaaS-Key.pem` 지정 | Advanced SSH settings에서 Use private key를 켜고 `K-PaaS-Key.pem` 지정 |

### SSH 키 생성과 배포

플로팅 IP가 없는 인스턴스에는 컨트롤 플레인 노드에서 SSH로 접속한다. 컨트롤 플레인에서 RSA 키를 만들고, 그 공개키를 각 워커 노드에 등록한다. 설치 스크립트가 쓰는 Ansible도 이 키로 각 노드에 접속한다. 그다음 NFS 서버만 NFS 인스턴스에 접속해 설치하고, 나머지 과정은 모두 **Control Plane Node**에서 진행한다.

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

   워커 노드에 플로팅 IP가 없으면 처음 한 번은 컨트롤 플레인 노드에서 pem 파일로 접속한다. 먼저 로컬 PC에 있는 pem 파일을 컨트롤 플레인 노드로 복사한다.

   ```bash
   scp -i K-PaaS-Key.pem K-PaaS-Key.pem ubuntu@<공인 IP>:~/
   ```

   컨트롤 플레인 노드에서 `sudo ssh ubuntu@{inner-ip} -i {앞선 .pem파일}`을 입력해 워커 노드에 들어간 뒤 authorized_keys 파일을 고치면, 그다음부터 RSA 공개키로 접속할 수 있다.

5. 컨트롤 플레인에서 워커로 접속되는지 확인하기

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

## NFS 서버 설치하기

NFS 서버는 워커 노드로 쓰지 않으므로 authorized_keys 파일은 그대로 두고, `sudo ssh ubuntu@{inner-ip} -i {앞선 .pem파일}`로 접속한다. 이때 에러가 나면 `$ chmod 600 {pem파일}`로 pem 파일의 권한을 바꾼다. NFS 서버 설치까지 마치면 컨트롤 플레인 노드에 복사해 둔 pem 파일은 지운다.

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

   가이드에 실린 예시 출력이다. `<world>`는 모든 주소에 허용했다는 뜻이고, 위처럼 노드마다 적었다면 이 자리에 노드의 IP가 나온다.

## 클러스터 설치하기

클러스터 설치 작업은 일곱 단계로 이어진다.

![환경 구성, NFS 서버 설치, SSH key 생성 및 배포, Deployment 다운로드, 환경변수 입력, 쉘 스크립트 배포, 설치 확인으로 이어지는 일곱 단계](./images/iaas-kubernetes-install-7.svg)

앞서 환경 구성, NFS 서버 설치, SSH key 생성 및 배포를 완료했으므로 Deployment 다운로드부터 진행한다.

### Deployment 다운로드

여기부터의 작업은 v1.6.1 tag가 아닌, 실습 당시의 master branch에서 진행했다. 2026년 12월 기준 master는 v1.7.0이고 환경변수 파일의 구성이 아래와 다르므로, 따라 할 때는 v1.6.x 브랜치를 받는다.

```bash
git clone https://github.com/K-PaaS/cp-deployment.git -b branch_v1.6.x
```

받은 저장소에는 `applications`, `edge`, `multi`, `single`, `standalone`, `zim` 폴더가 있다.

### 환경변수 정의

설치 스크립트가 쓸 환경변수를 먼저 정의한다.

1. `$ cd cp-deployment/single/`로 클러스터 설치 경로로 이동한다.

2. `$ vi cp-cluster-vars.sh`로 파일을 열어 환경변수를 입력한다.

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

각 변수에 넣을 값은 다음과 같다.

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
| `INGRESS_NGINX_PRIVATE_IP` | `192.168.1.###` | Ingress Nginx Controller가 쓸 사설 IP. `METALLB_IP_RANGE`와 겹치지 않는 주소로 정한다 |

v1.6.0부터는 위 표의 마지막 변수 이름이 `INGRESS_NGINX_IP`다. v1.6.1부터는 아래 변수도 넣어야 한다. 비워 두거나 `Y`, `N`이 아닌 값을 넣으면 설치 스크립트가 멈춘다.

| 변수 | 입력값 | 뜻 |
| --- | --- | --- |
| `INSTALL_KYVERNO` | `Y` | Kyverno를 설치해 Pod 보안 표준(PSS)과 네임스페이스 사이의 네트워크 격리 정책을 적용할지 정한다 |

v1.6.2부터 있는 `CSP_TYPE`은 비워 둔다. `NHN`을 넣으면 MetalLB 대신 로드밸런서 컨트롤러가 설치되어, 아래에서 네트워크 인터페이스를 추가하는 방식과 맞지 않는다.

### 설치 스크립트 실행

`$ source deploy-cp-cluster.sh`를 실행한다. 스크립트가 필요한 패키지 설치, 클러스터 설치 환경변수 설정, Ansible playbook을 통한 컨테이너 플랫폼 클러스터 설치를 차례로 진행한다. 로그에 나오는 skipping은 실행 조건에 맞지 않아 건너뛴 작업이라 무시해도 된다.

### 설치 확인

아래 두 출력은 Kubernetes 1.28.6으로 설치한 클러스터의 결과다. 받은 버전에 따라 `VERSION`과 파드 목록이 다르게 나온다.

먼저 노드가 모두 `Ready`인지 확인한다.

```console
ubuntu@edu1-cluster1:~$ kubectl get nodes
NAME            STATUS   ROLES           AGE   VERSION
edu1-cluster1   Ready    control-plane   93m   v1.28.6
edu1-cluster2   Ready    <none>          92m   v1.28.6
edu1-cluster3   Ready    <none>          92m   v1.28.6
edu1-cluster4   Ready    <none>          92m   v1.28.6
```

이어서 `kube-system` 네임스페이스의 Pod가 모두 `Running`인지 확인한다.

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

## 외부에서 접속하도록 연결하기

여기까지 하면 클러스터 설치는 끝난다. 외부에서 Ingress로 들어오려면 네트워크 인터페이스를 하나 더 붙여야 한다.

먼저 `$ kubectl get svc -n ingress-nginx`로, 환경변수에 넣은 IP가 ingress-nginx 서비스에 붙어 있는지 확인한다.

```console
ubuntu@mgr-cluster1:~/cp-deployment/single$ kubectl get svc -n ingress-nginx
NAME                                 TYPE           CLUSTER-IP     EXTERNAL-IP     PORT(S)                      AGE
ingress-nginx-controller             LoadBalancer   <CLUSTER-IP>   <EXTERNAL-IP>   80:31080/TCP,443:31443/TCP   13d
ingress-nginx-controller-admission   ClusterIP      <CLUSTER-IP>   <none>          443/TCP                      13d
```

NGINX Ingress Controller는 바깥에서 들어오는 트래픽을 내부 서비스로 라우팅한다. 이 컨트롤러의 IP를 새 **네트워크 인터페이스**로 등록한다. 인터페이스를 추가할 때는 인스턴스를 중지하고 작업한다.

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

마지막 규칙은 TCP 포트 전체를 모든 주소에 연 것이다. 실제 서비스에서는 앞의 방화벽 표를 참고해 필요한 포트만 열어야 한다.

서브넷까지 지정해 네트워크 인터페이스를 만들었으면 컨트롤 플레인 노드에 추가로 연결하고, 중지했던 인스턴스를 다시 시작한다.

![플로팅 IP 하나는 mgr-cluster1의 기본 인터페이스에, 다른 하나는 ingress-nginx-controller의 EXTERNAL-IP를 가진 인터페이스에 연결한 플로팅 IP 관리 화면](./images/iaas-kubernetes-install-8.png)

마지막으로 새 인터페이스에 플로팅 IP를 연결한다.

## 리소스를 만들고 지울 때의 주의 사항

### 쓰지 말아야 할 이름

리소스를 직접 만들 때 아래 이름은 접두어(prefix)로 쓰지 않는다.

| 리소스 | 쓰지 말아야 할 접두어 |
| --- | --- |
| 전체 Resource | `kube*` |
| Namespace | `all`, `kubernetes-dashboard`, `cp-portal-temp-namespace` |
| Role | `cp-init-role`, `cp-admin-role` |
| ResourceQuota | `cp-low-resourcequota`, `cp-medium-resourcequota`, `cp-high-resourcequota` |
| LimitRanges | `cp-low-limitrange`, `cp-medium-limitrange`, `cp-high-limitrange` |
| Pod | `nodes`, `resources` |

### 리소스 삭제

YAML 파일로 만든 리소스는 만들 때 쓴 파일을 지정해 지운다.

```bash
kubectl delete -f deployment.yaml -f service.yaml 
```

위 명령을 실행하면 `deployment.yaml`의 Deployment 객체와 `service.yaml`의 Service 객체가 지워지고, Deployment가 관리하던 파드도 함께 지워진다. `kubectl delete pod {pod name}`은 직접 만든 파드를 지울 때 쓰고, Deployment가 관리하는 파드는 이 명령으로 지워도 다시 만들어진다.

## 정리

- 실습이나 테스트라면 컨트롤 플레인 1대와 NFS로 시작하고, 운영 환경이라면 컨트롤 플레인 3대와 로드밸런서부터 준비한다.
- 설치 스크립트를 실행하기 전에 두 가지를 확인한다. 컨트롤 플레인에서 모든 워커로 SSH 접속이 되는지, 받은 브랜치의 환경변수 파일에 빠진 변수가 없는지다.
- 노드는 `Ready`인데 외부에서 접속되지 않으면 ingress-nginx의 `EXTERNAL-IP`, 그 IP를 등록한 네트워크 인터페이스, 플로팅 IP, 보안 그룹 순서로 확인한다.

다음 글 [Container Platform 설치와 애플리케이션 배포](/posts/container-platform-hands-on/)에서는 이 클러스터에 포털을 설치하고 애플리케이션을 배포한다.

## 참고: AWS의 퍼블릭 서브넷과 프라이빗 서브넷

서브넷을 라우팅 테이블에 연결하는 방식은 AWS도 같다. 다음은 퍼블릭 서브넷과 프라이빗 서브넷을 하나씩 둔 AWS의 구조다.

![인터넷이 VPC 경계의 인터넷 게이트웨이와 라우터를 거쳐 프라이빗 서브넷 A에, 네트워크 ACL까지 거쳐 퍼블릭 서브넷 B에 연결되는 AWS 구조](./images/container-platform-architecture-6.svg)

두 서브넷의 라우팅 테이블은 다음과 같다. 인터넷 게이트웨이로 나가는 경로가 있는 쪽이 퍼블릭 서브넷이다.

| 라우팅 테이블 | 범위 | 타겟 |
| --- | --- | --- |
| 서브넷 A | `172.31.0.0/16` | Local |
| 서브넷 B | `172.31.0.0/16` | Local |
| 서브넷 B | `0.0.0.0/0` | 인터넷 게이트웨이 A |

프라이빗 서브넷의 Instance가 NAT 게이트웨이를 통해 외부로 나가려면 서브넷 A의 라우팅 테이블에 `0.0.0.0/0`을 NAT 게이트웨이로 보내는 경로가 더 필요하다. 그림에는 네트워크 ACL이 서브넷 B 앞에만 있지만, 실제로는 모든 서브넷이 네트워크 ACL과 연결된다.
