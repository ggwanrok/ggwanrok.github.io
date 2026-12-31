---
title: "Kubernetes 기반 Container Platform 구성 이해하기"
date: 2026-08-23T13:23:50.125+09:00
series: cloud-native
description: "Kubernetes만으로 채워지지 않는 기능을 K-PaaS Container Platform의 전체 구성과 배포 방식, 역할별 Software로 나눠 정리한다."
---

Kubernetes Cluster를 만들었다고 바로 서비스를 운영할 수 있는 것은 아니다. 실제 운영 환경에서는 Kubernetes 외에도 다음과 같은 기능이 필요하다.

- Container Image 저장
- Kubernetes Cluster 설치
- Pod 사이의 통신
- 외부 Traffic 수신
- Data 저장
- Secret과 사용자 인증 관리
- Application 배포 자동화

[Container Orchestration과 Kubernetes 이해하기](/posts/kubernetes-basics/)에서는 Kubernetes가 여러 Container 기반 Workload를 Cluster 단위에서 어떻게 관리하는지 다뤘다. 이 글에서는 이런 기능을 모은 **Container Platform의 구성**을 실습에서 사용할 **K-PaaS Container Platform** 중심으로 다룬다. 전체 구성을 여섯 층으로 나눠 보고, 층마다 어떤 Software가 어떤 일을 맡는지 설명한다.

## Container Platform의 역할

### Container Platform의 정의

**Container Platform**은 Kubernetes와 같은 Container Orchestrator를 중심으로 Container Runtime, Network, Storage, Registry, Security, Deployment 등의 기술을 결합하여 **Container 기반 Application을 개발·배포·운영할 수 있도록 구성한 통합 환경**이다.

Container 자체는 Application과 실행에 필요한 종속성을 Image로 패키징하여 환경 간 이식성을 높여준다. Container Platform은 여기에 다음과 같은 기능들을 더해 하나의 운영 환경으로 결합한다.

```text
Container Platform

├─ Infrastructure / Provisioning
├─ Container Runtime
├─ Container Orchestration (배치, Scaling, 장애 복구)
├─ Network / Traffic (Load Balancing)
├─ Storage
├─ Registry (Image 저장, 배포)
├─ Configuration 관리
├─ Monitoring / Logging
├─ Security / IAM
└─ Deployment / Operation (Application 배포 관리)
```

### Kubernetes와의 관계

Container Runtime은 Container 자체를 실행하고, Kubernetes는 **많은 Container 기반 Workload를 어떻게 배치하고 원하는 상태로 유지할 것인가**를 담당한다. Container Platform은 그 Kubernetes가 실제 운영 환경에서 동작할 수 있도록 필요한 여러 기술들을 함께 제공하는 더 넓은 개념이고, Container Orchestration은 그 안에서 여러 Container의 배치와 상태를 조정하는 핵심 영역이다.

## K-PaaS Container Platform

### K-PaaS의 목적과 구성

Container Platform은 목적과 운영 환경에 따라 다양한 구성으로 만들어질 수 있다. 이 시리즈에서는 그중 **K-PaaS Container Platform**을 이용하여 실제 Container Platform 환경을 구성하고 사용한다.

**K-PaaS(Korean PaaS)** 는 Cloud Infrastructure 위에서 Software나 Service를 개발하고 실행하고 운영하고 관리하는 기반 Software 환경이다. Cloud Native Application을 위한 Platform Service의 주요 기능을 담고 있고, 여러 상용 PaaS 사이의 호환성을 보장하기 위해 공통된 기능을 Open Source로 개발해 공개한다.

클라우드에서는 오픈소스가 널리 쓰이고, 상용 서비스도 오픈소스를 조합해 만든 경우가 많다. 한국 정부도 공공 부문에 클라우드를 도입하고 있지만, 공공기관이 민간 클라우드를 쓰려면 클라우드 보안인증(CSAP) 같은 조건을 맞춰야 해서 외국 기업의 서비스를 그대로 쓰기 어려운 경우가 있다. 이런 환경에서 오픈소스를 조합해 상용 서비스처럼 쓸 수 있도록 만든 PaaS가 K-PaaS다. 범용성을 높이고 데이터 주권을 확보하려는 목적도 있다.

K-PaaS Container Platform 역시 Kubernetes를 중심으로 여러 Open Source Software를 결합하여 구성된다. 구성을 보면 Kubernetes Cluster 위에 Portal, Pipeline, Harbor 같은 구성 요소가 올라가고, Storage는 NFS나 Ceph를 Storage Class로 연결한다.

![Storage Class인 NFS와 Ceph를 쓰는 Kubernetes Cluster 위에 Portal, Pipeline, Source Control, Harbor, KeyCloak, Kubeflow, Vault가 배포된 구성](./images/container-platform-architecture-1.svg)

K-PaaS Container Platform에서는 환경에 따라 여러 형태로 Platform을 배포할 수 있다.

### 단독형 배포

하나의 독립적인 Kubernetes Cluster를 구성하여 Container Platform을 단독으로 운영하는 방식이다. 일반적인 Cloud나 Data Center 환경에 적용한다.

![Kubernetes를 배포해 만든 Kubernetes Cluster의 정보로 컨테이너 플랫폼 패키지를 그 Cluster에 배포하는 단독형 배포 구조](./images/container-platform-architecture-2.svg)

### Edge 배포

KubeEdge는 Cloud 쪽의 CloudCore와 Edge 쪽의 EdgeCore로 나뉜다. Cloud에 만든 Kubernetes Cluster에 Edge Node를 연결하는 구조다.

![Kubernetes를 배포한 Cluster에 KubeEdge의 CloudCore와 EdgeCore를 배포하고, 그 Cluster 정보로 컨테이너 플랫폼 패키지를 배포하는 Edge 배포 구조](./images/container-platform-architecture-3.svg)

중앙 Cloud와 떨어진 현장 가까이에서 Application을 실행하고 Data를 처리하므로, Network 지연을 줄여야 하는 환경에 활용한다.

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

## Container Platform의 전체 구성

### 층별 구성

K-PaaS Container Platform을 이루는 Software를 맡는 일에 따라 여섯 층으로 나누면 다음과 같다.

![Container Platform을 인프라, 클러스터와 런타임, 네트워크와 트래픽, 스토리지, 애플리케이션과 배포, 플랫폼 서비스 여섯 층으로 나누고 층마다 쓰는 도구를 적은 구조](./images/container-platform-architecture-8.svg)

### 주요 Software와 라이선스

K-PaaS Container Platform에는 다양한 Open Source Software가 사용된다.

| 구분 | 이름 | 맡는 일 | 라이선스 |
| --- | --- | --- | --- |
| 클러스터 구성 | Kubespray | Kubernetes Cluster 설치 | Apache License 2.0 |
| 클러스터 구성 | Kubernetes | Workload 관리 | Apache License 2.0 |
| 클러스터 구성 | CRI-O | Container 실행 | Apache License 2.0 |
| 클러스터 구성 | Calico | Pod Network | Apache License 2.0 |
| 클러스터 구성 | MetalLB | 외부 LoadBalancer | Apache License 2.0 |
| 클러스터 구성 | Ingress Nginx Controller | HTTP / HTTPS Traffic | Apache License 2.0 |
| 클러스터 구성 | Helm | Application Package 배포 | Apache License 2.0 |
| 클러스터 구성 | Istio | Service Mesh | Apache License 2.0 |
| 클러스터 구성 | Podman | Container Image Build와 관리 | Apache License 2.0 |
| 클러스터 구성 | OpenTofu | Infrastructure 생성 | Mozilla Public License 2.0 |
| 클러스터 구성 | Kubeflow | Machine Learning 작업 환경 (이 글에서는 다루지 않는다) | Apache License 2.0 |
| 클러스터 구성 | NFS | Persistent Storage | Apache License 2.0 |
| 클러스터 구성 | Rook Ceph | Persistent Storage | Apache License 2.0 |
| 포털 구성 | Vault | Secret | Business Source License 1.1 |
| 포털 구성 | Harbor | Container Image 저장 | Apache License 2.0 |
| 포털 구성 | MariaDB | Portal Data | General Public License 2.0 |
| 포털 구성 | Keycloak | Identity / Access | Apache License 2.0 |

* Vault의 Business Source License 1.1은 Source를 공개하지만 Open Source License로 분류되지는 않는다. K-PaaS v1.6.1.1 가이드부터는 Vault 자리에 Vault에서 갈라져 나온 Open Source인 OpenBao를 쓴다.
* NFS는 Protocol 이름이고, 표의 라이선스는 Kubernetes에 NFS를 연결하는 `nfs-subdir-external-provisioner`의 것이다.
* Rook Ceph의 Apache License 2.0은 Rook의 라이선스이고, Ceph 자체는 LGPL 2.1 또는 3.0을 따른다.

## Cluster를 만들고 실행하는 Software

Container Platform을 만들기 위해서는 먼저 Kubernetes가 올라갈 Infrastructure가 필요하다. Container Platform도 Compute, Network, Storage라는 IaaS Resource 위에 구축된다.

### OpenTofu

> 클라우드 환경의 Infrastructure를 Code로 생성하고 관리하기 위한 Open Source Provisioning Tool

Terraform의 라이선스가 Open Source에서 Business Source License로 바뀌자 그 대안으로 나온 Open Source다. 앞의 배포 방식 그림에 Terraform으로 적힌 자리를 지금은 OpenTofu가 맡는다.

사람이 읽을 수 있는 구성 파일로 Cloud와 On-Premise Resource를 정의하므로 버전 관리, 재사용, 공유가 가능하다. Compute, Storage, Network 같은 하위 수준 구성 요소뿐 아니라 DNS 항목이나 SaaS 기능 같은 상위 수준 구성 요소도 다루고, 생성부터 폐기까지 같은 Workflow로 관리한다.

### Kubespray

> Kubernetes Cluster 설치 및 구성을 자동화하는 도구

Ansible에 넣을 설정값만 환경에 맞게 바꿔 실행하면 Public Cloud나 Private Cloud에 여러 Node로 된 Kubernetes Cluster를 자동으로, 반복해서 구축할 수 있다. GitHub에 Open Source로 공개되어 있어 누구나 사용할 수 있다. Ansible Playbook, Inventory, Provisioning 도구에 운영체제와 Kubernetes Cluster 설정 관리에 대한 지식을 묶어 만든 도구다.

둘은 다음과 같이 이어진다.

```text
OpenTofu
→ Infrastructure 준비

Kubespray
→ 그 Infrastructure 위에
  Kubernetes Cluster 구성
```

Infrastructure와 Cluster가 준비되었다면 실제 Workload를 관리하고 Container를 실행해야 한다.

### Kubernetes

> Container 기반 Application을 자동으로 배포하고 확장하며 관리하는 Container Orchestration Platform

여러 서버에 나뉘어 배포되는 Container를 Scheduling하고 확장하면서 상태를 계속 관리하는, Container Platform의 중심이다. Namespace와 RBAC, NetworkPolicy로 접근 범위를 나눠 보안을 강화할 수도 있다. 구조와 동작은 앞 글에서 다뤘다.

### CRI-O

> Kubernetes의 CRI(Container Runtime Interface)를 구현하는 Container Runtime

CRI-O라는 이름은 CRI와 OCI에서 왔다. CRI를 최소한의 Runtime으로 구현하고, OCI와 호환되는 Runtime과 Container Image를 모두 지원하는 데 중점을 둔다.

Container를 실행하고 Lifecycle을 관리하는 데 필요한 기능만 남겨 가볍게 만들었기 때문에 Docker가 제공하는 Image Build나 Push, 사용자용 CLI는 없다. Kubernetes는 1.24부터 Docker Engine을 직접 연결하던 dockershim을 없앴고, CRI-O나 containerd처럼 CRI를 구현한 Runtime으로 Container를 실행한다. 그래서 Cluster에 Docker가 필요 없고, Image Build처럼 Docker가 맡던 나머지 일은 Buildah, Podman, Skopeo 같은 도구가 역할별로 나눠 맡는다.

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
OCI Runtime (runc, crun)
     │
     ▼
Container
```

## Traffic을 전달하는 Software

Container Platform에서는 여러 Pod와 Service가 서로 통신해야 하며 외부 Traffic도 Cluster 내부로 전달해야 한다.

- Pod ↔ Pod
- Service ↔ Service
- External Client → Service

각 영역마다 서로 다른 Network Software가 사용된다.

### Calico

> Container 및 Kubernetes 환경에서 Network를 구성하는 Open Source Networking Solution

Kubernetes는 Pod 사이의 통신에 **CNI(Container Network Interface)** 를 사용한다. Calico는 대표적인 3rd-party CNI Plugin으로, Container와 VM 환경에서 L3 기반 Virtual Network를 만들고 Linux와 Windows를 모두 지원한다. 인터넷과 같은 IP Networking 원칙으로 Pod를 연결한다.

캡슐화(Overlay) 없이 구성하면 대규모 Data Center에서도 높은 성능을 낼 수 있고, 아래쪽 Network가 Pod IP를 알 수 없는 환경에서는 VXLAN이나 IP-in-IP로 캡슐화해서 쓴다. 분산 방화벽으로 Pod마다 세분화된 의도 기반 Network 보안 정책도 적용한다.

### MetalLB

> Kubernetes 환경에서 `LoadBalancer` Type Service를 사용할 수 있도록 지원하는 Load Balancer 구현체

MetalLB를 구축하면 Cluster의 Service를 Node IP 대신 LoadBalancer IP로 외부에 노출할 수 있어 운영 환경에서 유용하다. 특별한 Network 구성을 새로 만들지 않고 기존 L2 방식(ARP/NDP)과 L3 방식(BGP)으로 구현하기 때문에, 새로 배울 부담이 적고 연동하기 쉽다. 다만 L2 방식은 IP 하나로 들어오는 Traffic을 Node 한 대가 모두 받고 그 Node가 멈추면 다른 Node가 이어받는 구조라, 들어오는 Traffic을 여러 Node로 나누지는 못한다. BGP 방식은 각 Node와 BGP 세션을 맺을 수 있는 Router가 있어야 한다.

Cloud Provider에서는 LoadBalancer Service를 생성하면 Cloud의 Load Balancer와 연결되는 경우가 많다. 반면 자체 구축 환경이나 Bare Metal 환경에서는 이러한 기능을 별도로 제공해야 할 수 있다.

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

### Ingress NGINX Controller

> Kubernetes Ingress 규칙을 실제 HTTP/HTTPS Traffic 처리로 구현하는 Ingress Controller

Ingress는 Cluster 안의 Service에 대한 외부 접근을 관리하는 API Object이고, 보통 HTTP를 다룬다. Ingress가 동작하려면 Ingress Controller가 반드시 있어야 하고, Ingress Resource를 등록하면 Controller가 그 규칙(Host, Path 기반 Routing)을 실제로 적용하고 관리한다.

이름이 비슷한 Controller가 둘 있다. 표에 있는 `Ingress NGINX Controller`는 Kubernetes 커뮤니티가 만든 `ingress-nginx`이고, `NGINX Ingress Controller`는 F5 NGINX가 만드는 별도 제품이다. `ingress-nginx`는 2026년 3월로 유지보수가 끝나 이후에는 보안 수정이 나오지 않는다.

NGINX는 대표적인 Ingress Controller로, 2019년 CNCF 설문에서는 응답자의 62%가 NGINX를 쓴다고 답해 다른 Controller보다 비중이 컸다.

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

### Istio

> Kubernetes 기반 Application을 위한 Service Mesh

Application이 MSA 구조로 커지면 Service 사이의 통신 자체를 관리해야 하는 문제가 생긴다. Istio는 Cloud 기반 Application을 이루는 여러 Microservice를 관리하고, 이들이 서로 통신하고 Data를 공유하는 방법을 지원한다. Traffic 관리, 인가, 암호화, 감사, 관측 같은 Service 간 Network 작업을 단순하게 만들어 분산 Application을 대규모로 제공할 수 있게 한다.

플랫폼에 독립적으로 설계되어 Cloud와 On-Premise 환경에서 모두 쓸 수 있다. Control Plane은 Kubernetes에서 실행되고, 다른 Cluster나 VM까지 Mesh에 넣을 수 있다.

## Data를 저장하는 Software

Pod는 언제든지 재생성될 수 있기 때문에 Application과 Data의 생명주기를 분리할 Storage가 필요하다.

K-PaaS Container Platform에서는 이를 위한 다양한 Storage Solution을 사용할 수 있다.

### NFS

> Network를 통해 여러 Host가 File을 공유할 수 있도록 하는 Network File System

Kubernetes는 Container의 File 손실을 막고 Container끼리 File을 공유하기 위해 Volume이라는 추상화를 사용하고, 여러 종류의 Network Volume을 Pod에 Mount할 수 있다. NFS도 그중 하나로, 여러 Node의 Pod가 공통 Storage에 접근할 수 있다.

![Node 안 여러 Pod의 Container Volume이 네트워크로 NFS Server의 /dev/sdb를 함께 쓰는 구조](./images/container-platform-architecture-4.svg)

NFS(Network File System)는 1984년 Sun Microsystems가 개발한 분산 File System이다. 대부분의 운영체제에서 쓸 수 있고, 여러 Client가 동시에 Mount할 수 있다. 여러 Storage를 Clustering하는 솔루션보다 안정성은 떨어질 수 있지만, Server 하나로 간편하게 구성하고 Local Storage처럼 사용할 수 있다.

### Rook / Ceph

> Kubernetes 환경에서 분산 Storage를 구성하기 위한 Rook과 Ceph

Ceph는 대규모 Production Cluster에 배포되는 분산 Storage로, 확장성이 높고 Block, File, Object Storage를 지원한다. Rook은 Cloud 환경에 맞춰 Ceph를 관리하는 Open Source 도구다. Kubernetes에서 동작하는 Operator로서 Ceph의 배포, 구성, Provisioning, 확장, Upgrade, Monitoring을 자동화해 스스로 관리하고 확장하고 복구하는 Storage Service를 만든다. CNCF Graduated 프로젝트다.

## Application을 배포하는 Software

Container Platform에서는 Application을 반복적으로 빌드하고 배포하기 위한 도구도 필요하다.

### Helm

> Kubernetes Application을 Package 형태로 관리하고 배포하기 위한 Package Manager

Helm Chart라는 Packaging 형식을 사용해 Application 배포를 자동화하고 과정을 간소화한다. Chart는 Container 사이의 일관성을 유지하면서 Application의 요구 사항을 어떻게 채울지 정한다. 환경에 따라 달라지는 값은 변수로 재정의할 수 있어, 여러 Instance에 같은 구성 틀을 적용할 수 있다.

Kubernetes Application이 커지면 여러 Manifest가 필요할 수 있다.

- `Deployment.yaml`
- `Service.yaml`
- `ConfigMap.yaml`
- `Secret.yaml`
- ...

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

### Podman

> Linux 환경에서 Container Image와 Container를 개발·관리·실행하기 위한 Container Tool

`libpod` Library로 Container, Pod, Image, Volume을 관리한다. Docker와 다른 점은 Daemon이 없다는 것이고, 자세한 차이는 [Container와 Docker 이해하기](/posts/container-docker/)의 부록에서 다룬다.

Docker가 하나로 묶인 도구라면 Podman은 Container 생성, 실행, 관리와 Image Build를 맡고, Buildah와 Skopeo 같은 관련 도구를 함께 써서 환경을 필요에 맞게 구성한다. Buildah는 Image Build에, Skopeo는 Registry 사이의 Image 복사와 검사에 쓴다.

Container Platform의 전체 흐름에서 Podman은 다음과 같이 Application을 Container Image로 만들고 관리하는 단계를 맡는다.

```text
Application
  ▼
Container Image
  │ Podman
  ▼
Registry
  ▼
Kubernetes
```

## Platform을 운영하는 Software

Kubernetes Cluster가 동작하더라도 Platform 운영을 위해서는 Image 저장, Secret 관리, 사용자 인증 등의 기능이 추가로 필요하다.

### Harbor

> Open Source Container Registry

Docker Hub처럼 Image를 저장하는 저장소이고, Registry 기능에 Web UI가 더해져 Image를 효율적으로 관리할 수 있다.

Docker Hub에도 Private Repository가 있지만 외부에 있는 Registry이므로, 폐쇄망에서는 접근할 수 없고 회사 프로젝트의 자체 Image를 올리기에 적합하지 않을 수 있다. Harbor는 이런 폐쇄 환경 안에 직접 두고 쓰는 Private Registry로, 관리에 필요한 여러 기능을 제공한다.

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

### Vault

> Secret과 암호화 정보를 관리하는 System

UI, CLI, HTTP API를 제공하고, Password, Token, API Key, Certificate, Encryption Key처럼 접근을 엄격하게 제어해야 하는 모든 정보를 Secret으로 묶어 하나의 Interface로 다룬다. 사용자, System, Application 같은 Client가 Secret이나 저장된 민감한 Data에 접근하려고 하면, 권한을 주기 전에 먼저 검증하고 승인한다.

Container Platform에서는 여러 Component가 필요한 Secret을 중앙에서 안전하게 관리하는 데 쓸 수 있다. [Container Platform 설치와 애플리케이션 배포](/posts/container-platform-hands-on/)의 실습 환경에서는 OpenBao가 같은 일을 맡는다.

### Keycloak

> Open Source IAM(Identity and Access Management) Software

여러 Service와 Application의 사용자 인증과 권한 부여를 OAuth 2.0, OpenID Connect, SAML 같은 표준 Protocol 기반으로 한곳에서 관리한다. SSO를 쓰면 한 번 로그인한 뒤 연결된 다른 사이트도 다시 로그인하지 않고 이용할 수 있다. 여러 Container Orchestration System에서 실행할 수 있다.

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

### MariaDB

> Open Source Relational Database Management System

MySQL에서 갈라져 나온 Database다. MySQL의 Data File과 Table 정의 File을 받아들이고 Client Protocol, Client API, Port, Socket도 같아서 MySQL 사용자가 옮겨 오기 쉽다. 다만 그대로 바꿔 끼울 수 있던 것은 5.5까지이고, 10.0부터는 버전별로 호환 범위를 확인해야 한다.

MySQL처럼 Table마다 다른 Storage Engine을 고를 수 있고, `SEQUENCE` Storage Engine처럼 MySQL에 없는 것도 있다. K-PaaS Container Platform에서는 Portal 등 Platform 구성 요소가 필요한 관계형 Data를 저장하기 위한 Database로 사용된다.

## 정리

여섯 층을 처음부터 모두 갖출 필요는 없다. Cluster를 먼저 만들고, 지금 비어 있는 기능부터 더한다.

| 상황 | 고를 것 |
| --- | --- |
| Cloud가 아닌 곳에서 `LoadBalancer` Service를 써야 한다 | MetalLB |
| HTTP 요청을 Host와 Path에 따라 나눠야 한다 | Ingress Controller |
| Service 사이의 통신과 암호화까지 관리해야 한다 | Istio |
| 여러 Pod가 File을 함께 쓰고, 간편한 구성이 우선이다 | NFS |
| Storage도 스스로 확장하고 복구해야 한다 | Rook Ceph |
| 외부 Registry에 접근할 수 없다 | Harbor |

같은 일을 하는 Software가 여럿이면 라이선스와 유지보수 기간부터 확인한다. `ingress-nginx`는 유지보수가 끝났으므로 새로 구성한다면 다른 Ingress Controller도 함께 검토한다.

다음 글 [IaaS 환경 구성과 Kubernetes Cluster 설치](/posts/iaas-kubernetes-install/)에서는 NHN Cloud에 인스턴스를 만들고, 이 구성의 바탕이 되는 Kubernetes Cluster를 직접 설치한다.
