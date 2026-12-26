---
title: "Kubernetes 기반 Container Platform 구성 이해하기"
date: 2026-08-23T13:23:50.125+09:00
series: cloud-native
description: "K-PaaS Container Platform을 이루는 Software를 역할별로 나누고, 배포 방식과 Cloud Infrastructure 구조까지 정리한다."
---

앞에서는 Kubernetes가 여러 Container 기반 Workload를 Cluster 단위에서 어떻게 관리하는지 살펴봤다.

```text
Desired State
      ↓
Kubernetes
      ↓
Cluster
├─ Control Plane
└─ Worker Node
      ↓
     Pod
      ↓
 Container
```

그런데 Kubernetes Cluster 하나를 구성했다고 해서 실제 서비스를 운영하기 위한 환경이 모두 완성되는 것은 아니다.

실제 운영 환경에서는 Kubernetes 외에도 여러 기능이 필요하다.

```text
Container Image는 어디에 저장할까?

Kubernetes Cluster는 어떻게 설치할까?

Pod끼리는 어떻게 통신할까?

외부 Traffic은 어떻게 받을까?

Data는 어디에 저장할까?

Secret과 사용자 인증은 어떻게 관리할까?

Application 배포를 어떻게 자동화할까?
```

결국 Kubernetes를 중심으로 여러 Software와 Infrastructure를 결합해야 실제 Container 기반 서비스를 운영할 수 있다.

이번에는 이러한 **Container Platform의 구성**을 실제 실습에서 사용하게 될 **K-PaaS Container Platform**을 중심으로 살펴보자.

---

## Container Platform

### 정의

**Container Platform**은 Kubernetes와 같은 Container Orchestrator를 중심으로 Container Runtime, Network, Storage, Registry, Security, Deployment 등의 기술을 결합하여 **Container 기반 Application을 개발·배포·운영할 수 있도록 구성한 통합 환경**이다.

Container 자체는 Application과 실행에 필요한 종속성을 Image로 패키징하여 환경 간 이식성을 높여준다.

하지만 실제 서비스에서는 Container만으로 모든 것이 해결되지 않는다.

```text
Application
     │
     ▼
Container
     │
     ├─ Network 필요
     ├─ Storage 필요
     ├─ Registry 필요
     ├─ Security 필요
     ├─ Monitoring 필요
     └─ Orchestration 필요
```

따라서 Container Platform은 이러한 기능들을 하나의 운영 환경으로 결합한다.

```text
Container Platform

├─ Infrastructure / Provisioning
├─ Container Runtime
├─ Container Orchestration
├─ Network / Traffic
├─ Storage
├─ Registry
├─ Security / IAM
└─ Deployment / Operation
```

### Kubernetes와의 관계

Kubernetes와 Container Platform은 완전히 같은 개념은 아니다.

```text
Kubernetes
→ Container Orchestration의 중심


Container Platform
→ Kubernetes를 포함하여
   실제 Container 기반 서비스를
   운영하기 위한 전체 환경
```

즉 Kubernetes가

> **많은 Container 기반 Workload를 어떻게 배치하고 원하는 상태로 유지할 것인가**

를 담당한다면,

Container Platform은 그 Kubernetes가 실제 운영 환경에서 동작할 수 있도록 필요한 여러 기술들을 함께 제공하는 더 넓은 개념이다.

K-PaaS Container Platform의 구성을 보면 Kubernetes Cluster 위에 Portal, Pipeline, Harbor 같은 구성 요소가 올라가고, Storage는 NFS나 Ceph를 Storage Class로 연결한다.

![Storage Class인 NFS와 Ceph를 쓰는 Kubernetes Cluster 위에 Portal, Pipeline, Source Control, Harbor, KeyCloak, Kubeflow, Vault가 배포된 구성](./images/container-platform-architecture-1.svg)

---

## K-PaaS Container Platform

Container Platform은 목적과 운영 환경에 따라 다양한 구성으로 만들어질 수 있다.

이번 과정에서는 그중 **K-PaaS Container Platform**을 이용하여 실제 Container Platform 환경을 구성하고 사용한다.

**K-PaaS(Korean PaaS)** 는 Cloud Infrastructure 위에서 Software나 Service를 개발하고 실행하고 운영하고 관리하는 기반 Software 환경이다.

Cloud Native Application을 위한 Platform Service의 주요 기능을 담고 있고, 여러 상용 PaaS 사이의 호환성을 보장하기 위해 공통된 기능을 Open Source로 개발해 공개한다.

K-PaaS Container Platform 역시 Kubernetes를 중심으로 여러 Open Source Software를 결합하여 구성된다.

큰 그림은 다음과 같다.

```text
Cloud Infrastructure
        │
        ▼
Infrastructure Provisioning
        │
        ▼
Kubernetes Cluster
        │
        ├─ Container Runtime
        ├─ Network
        ├─ Storage
        ├─ Registry
        ├─ Security
        └─ Deployment Tool
        │
        ▼
Container Platform
        │
        ▼
Application
```

이후 등장하는 Software들은 각각 이 구조 안에서 특정한 문제를 해결한다.

---

## K-PaaS Container Platform 배포 방식

K-PaaS Container Platform에서는 환경에 따라 여러 형태로 Platform을 배포할 수 있다.

### 단독형 배포

![Kubernetes를 배포해 만든 Kubernetes Cluster의 정보로 컨테이너 플랫폼 패키지를 그 Cluster에 배포하는 단독형 배포 구조](./images/container-platform-architecture-2.svg)

* 독립된 Kubernetes Cluster 구성
* Container Platform 단독 운영
* 일반적인 Cloud / Data Center 환경에 적용

```text
Infrastructure
      ↓
Kubernetes Cluster
      ↓
Container Platform
      ↓
Application
```

> **하나의 독립적인 Kubernetes 환경을 구성하여 Container Platform을 운영하는 방식**

---

### Edge 배포

![Kubernetes를 배포한 Cluster에 KubeEdge의 CloudCore와 EdgeCore를 배포하고, 그 Cluster 정보로 컨테이너 플랫폼 패키지를 배포하는 Edge 배포 구조](./images/container-platform-architecture-3.svg)

KubeEdge는 Cloud 쪽의 CloudCore와 Edge 쪽의 EdgeCore로 나뉜다. Cloud에 만든 Kubernetes Cluster에 Edge Node를 연결하는 구조다.

* Cloud에 구성한 Kubernetes Cluster에 Edge 환경의 Node 연결
* 중앙 Cloud와 떨어진 위치에서 Workload 실행
* 현장 중심의 Data 처리
* Network 지연 감소가 필요한 환경에 활용

```text
Central Cloud
Kubernetes Cluster (CloudCore)
      │
      │ 관리 / 연동
      ▼
Edge Environment
Edge Node (EdgeCore)
      │
      ▼
Application
```

> **Kubernetes Cluster의 Node를 Edge 환경에 배치하여 현장에 가까운 위치에서 Application을 실행하는 방식**

---

## Container Platform 주요 Software

K-PaaS Container Platform에는 다양한 Open Source Software가 사용된다.

> **Container Platform 주요 Software 목록**

| 구분 | 이름 | 라이선스 |
| --- | --- | --- |
| 클러스터 구성 | Kubespray | Apache License 2.0 |
| 클러스터 구성 | Kubernetes | Apache License 2.0 |
| 클러스터 구성 | CRI-O | Apache License 2.0 |
| 클러스터 구성 | Calico | Apache License 2.0 |
| 클러스터 구성 | MetalLB | Apache License 2.0 |
| 클러스터 구성 | Ingress Nginx Controller | Apache License 2.0 |
| 클러스터 구성 | Helm | Apache License 2.0 |
| 클러스터 구성 | Istio | Apache License 2.0 |
| 클러스터 구성 | Podman | Apache License 2.0 |
| 클러스터 구성 | OpenTofu | Mozilla Public License 2.0 |
| 클러스터 구성 | Kubeflow | Apache License 2.0 |
| 클러스터 구성 | NFS | Apache License 2.0 |
| 클러스터 구성 | Rook Ceph | Apache License 2.0 |
| 포털 구성 | Vault | Business Source License 1.1 |
| 포털 구성 | Harbor | Apache License 2.0 |
| 포털 구성 | MariaDB | General Public License 2.0 |
| 포털 구성 | Keycloak | Apache License 2.0 |

* Vault의 Business Source License 1.1은 Source를 공개하지만 Open Source License로 분류되지는 않는다.
* NFS는 Protocol 이름이고, 표의 라이선스는 Kubernetes에 NFS를 연결하는 `nfs-subdir-external-provisioner`의 것이다.
* Rook Ceph의 Apache License 2.0은 Rook의 라이선스이고, Ceph 자체는 LGPL 2.1 또는 3.0을 따른다.

처음 보면 Software의 종류가 많아 보인다.

하지만 이름을 하나씩 외우기보다,

> **Container Platform을 구성하면서 어떤 문제를 해결하기 위해 사용되는가?**

를 기준으로 나누면 이해하기 쉽다.

```text
Infrastructure
    ↓
Cluster 구성
    ↓
Runtime
    ↓
Network
    ↓
Storage
    ↓
Application 배포
    ↓
Registry / Security / IAM
```

---

## Infrastructure / Provisioning

Container Platform을 만들기 위해서는 먼저 Kubernetes가 올라갈 Infrastructure가 필요하다.

```text
Compute
Network
Storage
   │
   ▼
Infrastructure 구성
   │
   ▼
Kubernetes Cluster
```

### OpenTofu

> 클라우드 환경의 Infrastructure를 Code로 생성하고 관리하기 위한 Open Source Provisioning Tool

Terraform의 라이선스가 Open Source에서 Business Source License로 바뀌자 그 대안으로 나온 Open Source다.

사람이 읽을 수 있는 구성 파일로 Cloud와 On-Premise Resource를 정의하므로 버전 관리, 재사용, 공유가 가능하다. Compute, Storage, Network 같은 하위 수준 구성 요소뿐 아니라 DNS 항목이나 SaaS 기능 같은 상위 수준 구성 요소도 다루고, 생성부터 폐기까지 같은 Workflow로 관리한다.

#### 역할

* Infrastructure as Code
* Compute Resource 구성
* Network 구성
* Storage 구성
* Infrastructure Provisioning 자동화

```text
Infrastructure 정의
        ↓
     OpenTofu
        ↓
Cloud Infrastructure 생성
```

Container Platform 관점에서는

> **Kubernetes Cluster가 올라갈 기반 Infrastructure를 준비하는 역할**

로 볼 수 있다.

---

### Kubespray

> Kubernetes Cluster 설치 및 구성을 자동화하는 도구

Ansible에 넣을 설정값만 환경에 맞게 바꿔 실행하면 Public Cloud나 Private Cloud에 Kubernetes Cluster를 자동으로 구축할 수 있다. GitHub에 Open Source로 공개되어 있어 누구나 사용할 수 있다.

Ansible Playbook, Inventory, Provisioning 도구에 운영체제와 Kubernetes Cluster 설정 관리에 대한 지식을 묶어 만든 도구다.

#### 역할

* Kubernetes Cluster 설치 자동화
* 여러 Node 구성
* Ansible 기반 자동화
* 반복 가능한 Cluster 구축

```text
Infrastructure
      │
      ▼
  Kubespray
      │
      ▼
Kubernetes Cluster
```

즉,

```text
OpenTofu
→ Infrastructure 준비

Kubespray
→ 그 Infrastructure 위에
  Kubernetes Cluster 구성
```

으로 연결해서 볼 수 있다.

---

## Cluster / Container Runtime

Infrastructure와 Cluster가 준비되었다면 실제 Workload를 관리하고 Container를 실행해야 한다.

### Kubernetes

> Container 기반 Application을 자동으로 배포하고 확장하며 관리하는 Container Orchestration Platform

실제 서비스는 여러 Container로 이루어지고, 이 Container들은 여러 서버에 나뉘어 배포된다. Kubernetes는 이런 규모의 배포에 필요한 Orchestration과 관리 기능을 제공한다.

여러 Container에 걸친 Application Service를 구성하고, Cluster 전체를 대상으로 Container를 Scheduling하고, 확장하면서 상태를 계속 관리한다. 보안을 강화하는 데에도 활용할 수 있다.

#### 역할

* Workload 배치
* Desired State 유지
* Scaling
* Self-Healing
* Rollout / Rollback

앞 글에서 구조를 자세하게 다뤘으므로 여기서는

```text
Kubernetes
→ Container Platform의
  Orchestration 중심
```

정도로 연결해서 이해하면 된다.

---

### CRI-O

> Kubernetes의 CRI(Container Runtime Interface)를 구현하는 Container Runtime

CRI-O라는 이름은 CRI와 OCI에서 왔다. CRI를 최소한의 Runtime으로 구현하고, OCI와 호환되는 Runtime과 Container Image를 모두 지원하는 데 중점을 둔다.

Container를 실행하는 데 필요한 기능만 남겨 가볍게 만들었기 때문에 Docker가 제공하는 Image Build나 Push, 사용자용 CLI는 없다. CRI-O를 쓰면 Kubernetes가 Container를 실행할 때 Docker가 필요 없고, Image Build처럼 Docker가 맡던 나머지 일은 Buildah, Podman, Skopeo 같은 도구가 역할별로 나눠 맡는다.

Kubernetes가 Workload를 어디에 배치할지 결정하더라도 실제 Container를 실행할 Runtime은 별도로 필요하다.

```text
Kubernetes
     │
     ▼
   kubelet
     │
     │ CRI
     ▼
   CRI-O
     │
     ▼
Container
```

#### 역할

* CRI로 kubelet의 요청을 받아 처리
* OCI Container 실행
* Container Lifecycle 관리

즉,

```text
Kubernetes
→ 무엇을 어디에서 실행할지 관리

CRI-O
→ 실제 Container 실행
```

으로 역할을 구분할 수 있다.

---

## Network / Traffic

Container Platform에서는 여러 Pod와 Service가 서로 통신해야 하며 외부 Traffic도 Cluster 내부로 전달해야 한다.

```text
Pod ↔ Pod
Service ↔ Service
External Client → Service
```

각 영역마다 서로 다른 Network Software가 사용된다.

---

### Calico

> Container 및 Kubernetes 환경에서 Network를 구성하는 Open Source Networking Solution

Kubernetes는 Pod 사이의 통신에 **CNI(Container Network Interface)** 를 사용한다. Calico는 대표적인 3rd-party CNI Plugin으로, Container와 VM 환경에서 L3 기반 Virtual Network를 만들고 Linux와 Windows를 모두 지원한다. 인터넷과 같은 IP Networking 원칙으로 Pod를 연결한다.

캡슐화(Overlay) 없이 구성하면 대규모 Data Center에서도 높은 성능을 낼 수 있고, 아래쪽 Network가 Pod IP를 알 수 없는 환경에서는 VXLAN이나 IP-in-IP로 캡슐화해서 쓴다. 분산 방화벽으로 Pod마다 세분화된 의도 기반 Network 보안 정책도 적용한다.

#### 역할

* Kubernetes Pod Network 구성
* Pod 간 통신
* Network Policy 적용
* CNI 기반 Network 제공

```text
Pod A
  │
  │ Calico Network
  ▼
Pod B
```

Container Platform 관점에서는

> **Kubernetes Pod들이 서로 통신할 수 있는 Network 기반을 제공**

하는 역할이다.

---

### MetalLB

> Kubernetes 환경에서 `LoadBalancer` Type Service를 사용할 수 있도록 지원하는 Load Balancer 구현체

MetalLB를 구축하면 Cluster의 Service를 Node IP 대신 LoadBalancer IP로 외부에 노출할 수 있어 운영 환경에서 유용하다.

특별한 Network 구성을 새로 만들지 않고 기존 L2 방식(ARP/NDP)과 L3 방식(BGP)으로 구현하기 때문에, 새로 배울 부담이 적고 연동하기 쉽다. 다만 BGP 방식은 각 Node와 BGP 세션을 맺을 수 있는 Router가 있어야 한다.

Cloud Provider에서는 LoadBalancer Service를 생성하면 Cloud의 Load Balancer와 연결되는 경우가 많다.

반면 자체 구축 환경이나 Bare Metal 환경에서는 이러한 기능을 별도로 제공해야 할 수 있다.

```text
External Client
      │
      │ MetalLB가 할당하고
      │ 외부에 알린 IP로 접속
      ▼
LoadBalancer Service
      │
      ▼
     Pod
```

#### 역할

* LoadBalancer Service 지원
* 외부 IP 제공
* Bare Metal / Private 환경의 Load Balancing 지원

---

### Ingress NGINX Controller

> Kubernetes Ingress 규칙을 실제 HTTP/HTTPS Traffic 처리로 구현하는 Ingress Controller

Ingress는 Cluster 안의 Service에 대한 외부 접근을 관리하는 API Object이고, 보통 HTTP를 다룬다. Ingress가 동작하려면 Ingress Controller가 반드시 있어야 하고, Ingress Resource를 등록하면 Controller가 그 규칙을 실제로 적용하고 관리한다.

NGINX는 대표적인 Ingress Controller로, 2019년 CNCF 설문에서는 응답자의 62%가 NGINX를 쓴다고 답해 다른 Controller보다 비중이 컸다.

이름이 비슷한 Controller가 둘 있다. 표에 있는 `Ingress NGINX Controller`는 Kubernetes 커뮤니티가 만든 `ingress-nginx`이고, `NGINX Ingress Controller`는 F5 NGINX가 만드는 별도 제품이다. `ingress-nginx`는 2026년 3월로 유지보수가 끝나 이후에는 보안 수정이 나오지 않는다.

앞에서 Kubernetes의 `Ingress`는 외부 HTTP/HTTPS Routing 규칙이라고 살펴봤다.

하지만 Ingress Resource 자체는 **규칙**이다.

실제 Traffic을 처리하는 Controller가 필요하다.

```text
Client
   │
   ▼
Ingress NGINX Controller
   │
   │ Ingress Rule
   ▼
Service
   │
   ▼
Pod
```

#### 역할

* HTTP / HTTPS Traffic 처리
* Host 기반 Routing
* Path 기반 Routing
* Ingress Resource 구현

---

### Istio

> Kubernetes 기반 Application을 위한 Service Mesh

Cloud 기반 Application을 이루는 여러 Microservice를 관리하고, 이들이 서로 통신하고 Data를 공유하는 방법을 지원한다. 플랫폼에 독립적으로 설계되어 Cloud와 On-Premise 환경에서 모두 쓸 수 있다. Control Plane은 Kubernetes에서 실행되고, 다른 Cluster나 VM까지 Mesh에 넣을 수 있다.

Traffic 관리, 인가, 암호화, 감사, 관측 같은 Service 간 Network 작업을 단순하게 만들어 분산 Application을 대규모로 제공할 수 있게 한다.

Application이 MSA 구조로 커지면 Service 사이의 통신 자체를 관리해야 하는 문제가 생긴다.

```text
Service A
   │
   ▼
Service B
   │
   ▼
Service C
```

Istio는 이러한 Service 간 통신에 대한 추가적인 관리 기능을 제공한다.

#### 역할

* Service 간 Traffic 관리
* Traffic Policy
* Observability
* Security Policy

정리하면 Network 영역은 다음처럼 볼 수 있다.

```text
Pod Network
→ Calico

외부 IP / LoadBalancer
→ MetalLB

HTTP / HTTPS 진입
→ Ingress NGINX Controller

Service 간 Traffic 관리
→ Istio
```

---

## Application / Deployment

Container Platform에서는 Application을 반복적으로 빌드하고 배포하기 위한 도구도 필요하다.

### Helm

> Kubernetes Application을 Package 형태로 관리하고 배포하기 위한 Package Manager

Helm Chart라는 Packaging 형식을 사용해 Application 배포를 자동화하고 과정을 간소화한다. Chart는 Container 사이의 일관성을 유지하면서 Application의 요구 사항을 어떻게 채울지 정한다.

환경에 따라 달라지는 값은 변수로 재정의할 수 있어, 여러 Instance에 같은 구성 틀을 적용할 수 있다.

Kubernetes Application이 커지면 여러 Manifest가 필요할 수 있다.

```text
Deployment.yaml
Service.yaml
ConfigMap.yaml
Secret.yaml
...
```

이를 Application 단위로 묶어 관리할 수 있도록 Helm에서는 **Chart**라는 Package 단위를 사용한다.

```text
Kubernetes Manifest
       │
       ▼
      Chart
       │
       ▼
      Helm
       │
       ▼
Application 배포
```

#### 역할

* Kubernetes Package 관리
* Manifest Template화
* 반복 배포
* 환경별 설정 관리

---

### Podman

> Linux 환경에서 Container Image와 Container를 개발·관리·실행하기 위한 Container Tool

`libpod` Library로 Container, Pod, Image, Volume을 관리한다. Docker와 다른 점은 Daemon이 없다는 것이고, 이 구조 덕분에 Container를 더 안전하고 손쉽게 관리할 수 있다.

Docker가 하나로 묶인 도구라면 Podman은 Container 생성, 실행, 관리와 Image Build를 맡고, Buildah와 Skopeo 같은 관련 도구를 함께 써서 환경을 필요에 맞게 구성한다. Buildah는 Image Build에, Skopeo는 Registry 사이의 Image 복사와 검사에 쓴다.

#### 역할

* Container Image Build
* Container 실행
* Container 관리
* Daemonless 방식 지원

Container Platform의 전체 흐름에서는

```text
Application
     │
     ▼
Container Image
     │
   Podman
     │
     ▼
Registry
     │
     ▼
Kubernetes
```

와 같이 Application을 Container Image로 만들고 관리하는 도구로 연결해서 볼 수 있다.

---

## Storage

Pod는 언제든지 재생성될 수 있기 때문에 Application과 Data의 생명주기를 분리할 Storage가 필요하다.

```text
Pod Lifecycle
      ≠
Data Lifecycle
```

K-PaaS Container Platform에서는 이를 위한 다양한 Storage Solution을 사용할 수 있다.

---

### NFS

> Network를 통해 여러 Host가 File을 공유할 수 있도록 하는 Network File System

Kubernetes는 Container의 File 손실을 막고 Container끼리 File을 공유하기 위해 Volume이라는 추상화를 사용하고, 여러 종류의 Network Volume을 Pod에 Mount할 수 있다. NFS도 그중 하나다.

![Node 안 여러 Pod의 Container Volume이 네트워크로 NFS Server의 /dev/sdb를 함께 쓰는 구조](./images/container-platform-architecture-4.svg)

NFS(Network File System)는 1984년 Sun Microsystems가 개발한 분산 File System이다. 대부분의 운영체제에서 쓸 수 있고, 여러 Client가 동시에 Mount할 수 있다.

여러 Storage를 Clustering하는 솔루션보다 안정성은 떨어질 수 있지만, Server 하나로 간편하게 구성하고 Local Storage처럼 사용할 수 있다.

#### 역할

* Network 기반 File 공유
* 여러 Node에서 공통 Storage 접근
* 비교적 단순한 Shared Storage 구성

```text
Node A ─┐
Node B ─┼──▶ NFS Storage
Node C ─┘
```

---

### Rook / Ceph

> Kubernetes 환경에서 분산 Storage를 구성하기 위한 Rook과 Ceph

Ceph는 대규모 Production Cluster에 배포되는 분산 Storage이고, Rook은 Cloud 환경에 맞춰 Ceph를 관리하는 Open Source 도구다.

Rook은 Kubernetes에서 Ceph의 배포, 구성, Provisioning, 확장, Upgrade, Monitoring을 자동화해 스스로 관리하고 확장하고 복구하는 Storage Service를 만든다. CNCF Graduated 프로젝트다.

둘은 역할이 다르다.

```text
Ceph
→ 실제 Distributed Storage System


Rook
→ Kubernetes에서 Ceph를
  배포하고 관리하는 Operator
```

#### Ceph

* Distributed Storage
* 높은 확장성
* Block / File / Object Storage 지원

#### Rook

* Kubernetes 기반 Storage Orchestration
* Ceph Cluster 배포 및 관리 자동화

전체적으로 보면

```text
Kubernetes
    │
    ▼
   Rook
    │
    ▼
   Ceph
    │
    ▼
Distributed Storage
```

구조로 볼 수 있다.

---

## Platform 운영 Software

Kubernetes Cluster가 동작하더라도 Platform 운영을 위해서는 Image 저장, Secret 관리, 사용자 인증 등의 기능이 추가로 필요하다.

---

### Harbor

> Open Source Container Registry

Docker Hub처럼 Image를 저장하는 저장소이고, Registry 기능에 Web UI가 더해져 Image를 효율적으로 관리할 수 있다.

Docker Hub에도 Private Repository가 있지만 외부에 있는 Registry이므로, 폐쇄망에서는 접근할 수 없고 회사 프로젝트의 자체 Image를 올리기에 적합하지 않을 수 있다. Harbor는 이런 폐쇄 환경 안에 직접 두고 쓰는 Private Registry로, 관리에 필요한 여러 기능을 제공한다.

#### 역할

* Container Image 저장
* Private Registry
* Image 관리
* Kubernetes에서 사용할 Image 제공

```text
Application
     │
     ▼
Container Image
     │
     ▼
   Harbor
     │
     ▼
Kubernetes Pull
```

---

### Vault

> Secret과 암호화 정보를 관리하는 System

UI, CLI, HTTP API를 제공하고, 접근을 엄격하게 제어해야 하는 모든 정보를 Secret으로 묶어 하나의 Interface로 다룬다.

사용자, System, Application 같은 Client가 Secret이나 저장된 민감한 Data에 접근하려고 하면, 권한을 주기 전에 먼저 검증하고 승인한다.

#### 관리 대상

* Password
* Token
* API Key
* Certificate
* Encryption Key

```text
Application
     │
     ▼
   Vault
     │
     ▼
Secret 제공
```

Container Platform의 여러 Component가 필요한 Secret을 중앙에서 안전하게 관리하기 위한 도구로 사용될 수 있다.

---

### Keycloak

> Open Source IAM(Identity and Access Management) Software

여러 Service와 Application의 사용자 인증과 권한 부여를 표준 Protocol 기반으로 한곳에서 관리한다. SSO를 쓰면 한 번 로그인한 뒤 연결된 다른 사이트도 다시 로그인하지 않고 이용할 수 있다. 여러 Container Orchestration System에서 실행할 수 있다.

#### 역할

* Authentication
* Authorization
* SSO
* Identity 관리
* OAuth 2.0 / OpenID Connect / SAML 지원

```text
User
  │
  ▼
Keycloak
  │
  ▼
Authentication / Authorization
  │
  ▼
Platform
```

---

### MariaDB

> Open Source Relational Database Management System

MySQL에서 갈라져 나온 Database다. MySQL의 Data File과 Table 정의 File을 받아들이고 Client Protocol, Client API, Port, Socket도 같아서 MySQL 사용자가 옮겨 오기 쉽다. 다만 그대로 바꿔 끼울 수 있던 것은 5.5까지이고, 10.0부터는 버전별로 호환 범위를 확인해야 한다.

MySQL보다 확장성이 좋고 Query가 빨라 대용량 Data 관리에 유용하다고 소개된다. `SEQUENCE` Storage Engine처럼 MySQL에 없는 기능이 있고, Table마다 다른 Storage Engine을 고를 수 있다.

K-PaaS Container Platform에서는 Portal 등 Platform 구성 요소가 필요한 관계형 Data를 저장하기 위한 Database로 사용된다.

#### 역할

* Portal Data 저장
* Platform 관련 관계형 Data 관리

여기서는 MariaDB 자체의 동작보다

> **Platform 내부 Application 역시 Data 저장을 위한 Database가 필요하다**

는 관점으로 이해하면 된다.

---

## Container Platform 전체 구성

지금까지 살펴본 Software들을 다시 합쳐보면 각각의 역할이 보인다.

```text
                     Container Platform

┌─────────────────────────────────────────────────┐
│ Infrastructure                                  │
│                                                 │
│ OpenTofu                                        │
│    ↓                                            │
│ Cloud Infrastructure                            │
│    ↓                                            │
│ Kubespray                                       │
│    ↓                                            │
│ Kubernetes Cluster                              │
├─────────────────────────────────────────────────┤
│ Cluster / Runtime                               │
│                                                 │
│ Kubernetes                                      │
│ CRI-O                                           │
├─────────────────────────────────────────────────┤
│ Network / Traffic                               │
│                                                 │
│ Calico                                          │
│ MetalLB                                         │
│ Ingress NGINX Controller                        │
│ Istio                                           │
├─────────────────────────────────────────────────┤
│ Storage                                         │
│                                                 │
│ NFS                                             │
│ Rook / Ceph                                     │
├─────────────────────────────────────────────────┤
│ Application / Deployment                        │
│                                                 │
│ Podman                                          │
│ Helm                                            │
├─────────────────────────────────────────────────┤
│ Platform Service                                │
│                                                 │
│ Harbor   Vault   Keycloak   MariaDB             │
└─────────────────────────────────────────────────┘
```

각 Software를 따로 외우기보다는 다음 흐름으로 이해하는 것이 좋다.

```text
Infrastructure 생성
→ OpenTofu

Kubernetes Cluster 설치
→ Kubespray

Workload 관리
→ Kubernetes

Container 실행
→ CRI-O

Pod Network
→ Calico

외부 LoadBalancer
→ MetalLB

HTTP / HTTPS Traffic
→ Ingress NGINX Controller

Service Mesh
→ Istio

Application Package 배포
→ Helm

Container Image 관리
→ Podman / Harbor

Persistent Storage
→ NFS / Rook / Ceph

Secret
→ Vault

Identity / Access
→ Keycloak

Portal Data
→ MariaDB
```

결국 Container Platform은 특정 Software 하나를 의미하는 것이 아니다.

> **Kubernetes를 중심으로 Container 기반 서비스를 실제로 운영하는 데 필요한 Infrastructure, Network, Storage, Security, Registry, Deployment 등의 기술을 하나의 환경으로 조립한 것**

으로 이해할 수 있다.

---

## Container Platform이 올라갈 Cloud Infrastructure

지금까지는 Container Platform 내부에 어떤 Software가 존재하는지 살펴봤다.

하지만 이러한 Platform도 결국 실제 Infrastructure 위에서 실행된다.

```text
Cloud Infrastructure
        ↓
VM / Network / Storage
        ↓
Kubernetes Cluster
        ↓
Container Platform
        ↓
Application
```

이후 실습에서는 실제 Cloud Infrastructure를 구성하고 그 위에 Kubernetes Cluster와 Container Platform을 배포해본다.

### NHN Cloud

실습은 **NHN Cloud** 환경에서 진행한다.

NHN Cloud Architecture의 예시는 다음과 같다.

![External User의 요청이 Floating IP와 Internet Gateway, VPC-Hub의 Network Firewall, VPC Peering을 거쳐 VPC-Spoke의 WEB, WAS, DB로 차례로 전달되는 NHN Cloud 구조](./images/container-platform-architecture-5.svg)

외부 요청은 VPC-Hub의 Network Firewall을 먼저 지나고, VPC Peering으로 연결된 VPC-Spoke에서 WEB, WAS, DB Subnet 순서로 들어간다. WEB, WAS, DB는 각각 두 가용 영역(AZ-A, AZ-B)에 나뉘어 있다.

Infrastructure 관점에서는

* VPC
* Subnet
* Compute Instance
* Load Balancer
* Storage
* Network

등의 Resource를 구성하고,

그 위에 Kubernetes Cluster 및 Container Platform을 올리는 흐름으로 이어진다.

---

### AWS Architecture 참고

Cloud Provider는 달라도 기본적인 Infrastructure 구성 관점은 유사하다.

![인터넷이 VPC 경계의 인터넷 게이트웨이와 라우터를 거쳐 프라이빗 서브넷 A에, 네트워크 ACL까지 거쳐 퍼블릭 서브넷 B에 연결되는 AWS 구조](./images/container-platform-architecture-6.svg)

두 서브넷의 라우팅 테이블은 다음과 같다. 인터넷 게이트웨이로 나가는 경로가 있는 쪽이 퍼블릭 서브넷이다.

| 라우팅 테이블 | 범위 | 타겟 |
| --- | --- | --- |
| 서브넷 A | `172.31.0.0/16` | Local |
| 서브넷 B | `172.31.0.0/16` | Local |
| 서브넷 B | `0.0.0.0/0` | 인터넷 게이트웨이 A |

프라이빗 서브넷의 Instance가 NAT 게이트웨이를 통해 외부로 나가려면 서브넷 A의 라우팅 테이블에 `0.0.0.0/0`을 NAT 게이트웨이로 보내는 경로가 더 필요하다. 그림에는 네트워크 ACL이 서브넷 B 앞에만 있지만, 실제로는 모든 서브넷이 네트워크 ACL과 연결된다.

```text
Cloud Provider

VPC
 ↓
Subnet
 ↓
Compute / Network / Storage
 ↓
Kubernetes
 ↓
Container Platform
```

즉 특정 Cloud Provider의 이름보다

> **Container Platform 역시 결국 Compute, Network, Storage라는 IaaS Resource 위에 구축된다**

는 점이 중요하다.

---

## 전체 흐름

앞 글에서 배웠던 Kubernetes부터 이번 글의 Container Platform까지 연결하면 다음과 같다.

```text
Container
    │
    ▼
Kubernetes
Container Orchestration
    │
    ▼
Cluster
    │
    │ 이것만으로 운영 환경이
    │ 완성되는 것은 아님
    ▼
Container Platform
    │
    ├─ Infrastructure
    ├─ Runtime
    ├─ Network
    ├─ Storage
    ├─ Registry
    ├─ Security
    └─ Deployment
    │
    ▼
실제 Container 기반 서비스 운영
```

K-PaaS Container Platform의 관점에서는 다음처럼 연결할 수 있다.

```text
Cloud Infrastructure
        │
        ▼
     OpenTofu
        │
        ▼
     Kubespray
        │
        ▼
 Kubernetes Cluster
        │
        ├─ CRI-O
        ├─ Calico
        ├─ MetalLB
        ├─ Ingress NGINX
        ├─ Istio
        ├─ NFS / Rook / Ceph
        ├─ Helm
        ├─ Harbor
        ├─ Vault
        └─ Keycloak
        │
        ▼
Container Platform
        │
        ▼
Application
```

---

## 마치며

앞에서는 Kubernetes가 Container 기반 Workload를 **어떻게 관리하는가**를 살펴봤다.

이번에는 한 단계 더 나아가,

> **그 Kubernetes를 실제 서비스 운영을 위한 Platform으로 만들기 위해 어떤 기술들이 필요한가**

를 살펴봤다.

Kubernetes는 Container Orchestration의 중심 역할을 하지만 실제 Platform을 구성하기 위해서는

```text
Infrastructure
Runtime
Network
Storage
Registry
Security
Deployment
```

등 여러 영역이 함께 필요하다.

그리고 K-PaaS Container Platform은 이러한 영역에 다양한 Open Source Software를 조합하여 하나의 Container 운영 환경을 구성한다.
