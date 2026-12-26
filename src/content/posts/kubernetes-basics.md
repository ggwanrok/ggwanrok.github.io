---
title: "Container Orchestration과 Kubernetes 이해하기"
date: 2026-08-23T03:06:41.289+09:00
series: cloud-native
description: "Container Orchestration이 필요한 이유와 Kubernetes의 구조, Resource, 선언적 관리 방식 이해하기."
---

앞서 Container와 Docker를 살펴보면서 하나의 Application 실행 환경이 어떻게 Image로 만들어지고, Container로 실행되는지 알아봤다.

```text
Dockerfile
    ↓
Image
    ↓
Container
```

Container 몇 개 정도라면 Docker를 통해 직접 관리하는 것도 어렵지 않다.

```bash
docker run ...
docker stop ...
docker start ...
```

하지만 실제 서비스에서는 Container 하나만 실행되는 경우가 드물다.

```text
Frontend × N
Backend × N
AI Server × N
Cache
Database
Monitoring
...
```

Container가 여러 Server에 걸쳐 실행되기 시작하면 새로운 문제가 생긴다.

```text
어디에서 실행할까?

몇 개를 실행할까?

하나가 죽으면?

Traffic이 증가하면?

새 Version은 어떻게 배포할까?

각 Container는 어떻게 통신할까?
```

즉 관심사가 바뀐다.

```text
Container 하나를 실행
        ↓
Docker / Container Runtime


많은 Container를 운영
        ↓
Container Platform / Orchestration
```

이번에는 Container 기반 Application을 운영하기 위한 **Container Platform**과, 그 중심에서 Container Orchestration을 담당하는 **Kubernetes**를 알아보자.

---

## Container Platform

Container Runtime이 있다고 해서 실제 서비스 운영 환경이 완성되는 것은 아니다.

Container 기반 Application을 운영하려면 여러 기능이 함께 필요하다.

### 필요한 기능

* Container 실행
* Image 저장 / 배포
* Container 배치
* Network 연결
* Load Balancing
* Storage 연결
* Configuration 관리
* 장애 복구
* Scaling
* Monitoring / Logging
* Application 배포 관리

이러한 기능들을 결합하여 **Container 기반 Application을 개발하고 배포하고 운영할 수 있도록 구성한 환경**을 넓은 의미에서 Container Platform이라고 볼 수 있다.

```text
Container Platform

├─ Container Runtime
├─ Image Registry
├─ Network
├─ Storage
├─ Configuration
├─ Monitoring / Logging
└─ Container Orchestration
```

---

```text
Container Runtime
→ Container 자체를 실행

Container Platform
→ Container 기반 서비스를 운영할 환경 제공
```

그중에서도 여러 Container의 배치와 상태를 조정하는 핵심 영역이 **Container Orchestration**이다.

---

### Container Orchestration

`Orchestration`은 여러 요소를 하나의 목적에 맞게 **조율하고 관리하는 것**을 의미한다.

Container 환경에서는 다음과 같은 문제를 다룬다.

```text
Container를 어느 Node에 배치할까?

몇 개를 유지할까?

죽은 Container는 어떻게 복구할까?

Traffic 증가 시 어떻게 확장할까?

새 Version은 어떻게 교체할까?
```

#### 역할

* Workload 배치
* 실행 개수 유지
* Scaling
* 장애 복구
* Rollout / Rollback
* Network 연결
* Storage 연결
* Lifecycle 관리

정리하면,

```text
Container Runtime
→ "Container를 실행한다."


Container Orchestration
→ "많은 Container를 어떤 상태로 운영할지 관리한다."
```

이러한 Container Orchestration을 대표하는 플랫폼이 **Kubernetes**다.

---

## Kubernetes

### 정의

**Kubernetes(K8s)** 는 Container 기반 Application의 배포와 운영을 자동화하기 위한 **Open Source Container Orchestration Platform**이다.

컨테이너화된 애플리케이션을 자동으로 배포하고 스케일링하고 관리해 주며, 이식성이 있고 확장할 수 있다.

### 주요 기능

* Service Discovery / Load Balancing
* Scheduling
* Scaling
* Storage Orchestration
* Automated Rollout / Rollback
* Self-Healing
* Secret / Configuration 관리

Docker와 비교하면 다루는 문제의 범위가 다르다.

```text
Docker / Container Runtime

Container를 어떻게 실행할까?


Kubernetes

어떤 Application을
어느 Node에
몇 개 실행하고
어떤 상태로 유지할까?
```

여기서 Kubernetes를 단순히

> Container를 많이 실행해주는 Tool

정도로 이해하면 조금 부족하다.

Kubernetes의 핵심은 **원하는 상태를 선언하고 그 상태를 계속 유지한다는 것**에 있다.

---

## Kubernetes의 관리 방식

### Desired State

예를 들어 Backend Application을 항상 3개 실행해야 한다고 해보자.

```text
Backend Application
        ↓
항상 3개 실행
```

Kubernetes 입장에서는 이것이 **Desired State**, 즉 원하는 상태다.

```text
Desired State

Backend Pod = 3
```

현재 상태도 3개라면 별다른 작업이 필요 없다.

```text
Desired State : 3
Current State : 3

        ↓

      일치
```

그런데 하나가 장애로 사라졌다.

```text
Desired State : 3
Current State : 2
```

두 상태 사이에 차이가 생긴다.

```text
Desired State
      3
      │
      │ ≠
      ▼
Current State
      2
```

Kubernetes는 필요한 작업을 수행하여 다시 3개로 맞춘다.

```text
Pod 1개 추가 생성
        ↓

Current State : 3
```

---

### Reconciliation

Kubernetes는 원하는 상태를 한 번 만들어놓고 끝나는 것이 아니다.

지속적으로 현재 상태를 관찰한다.

```text
Desired State
      │
      ▼
Current State 관찰
      │
      ▼
차이 확인
      │
      ▼
필요한 작업 수행
      │
      ▼
Desired State로 수렴
```

이처럼 **현재 상태와 원하는 상태의 차이를 계속 줄여가는 과정**을 `Reconciliation`이라고 한다.

#### 핵심

* Desired State 선언
* Current State 관찰
* 상태 비교
* 차이 발생 시 조정
* Desired State 유지

이러한 구조를 기반으로 Kubernetes의

* Self-Healing
* Replica 유지
* Scaling
* Rolling Update

등이 가능해진다.

```text
사용자가 작업 절차를 하나씩 명령
              X

사용자가 최종적으로 원하는 상태를 선언
              O
```

---

## Kubernetes Cluster

Kubernetes가 Workload를 관리하는 전체 운영 단위를 **Cluster**라고 한다.

![Cluster 안에서 Control Plane Node와 Worker Node 세 대가 서로 통신하는 구조](./images/kubernetes-basics-1.svg)

* Cluster: 컨테이너화된 애플리케이션을 실행하는 Node들의 집합
* Control Plane(Master): Cluster 전체를 제어하고 모든 Node를 관리하는 Node
* Worker: Control Plane의 명령을 받아 실제 Container가 생성되고 일을 하는 Node

Cluster는 크게 두 영역으로 나누어 볼 수 있다.

기존 자료에서는 `Master Node`라는 표현도 많이 사용했지만, 현재는 일반적으로 **Control Plane**이라는 표현을 사용한다.

---

### Control Plane

Cluster 전체를 판단하고 관리하는 영역.

#### 역할

* Cluster 상태 관리
* Kubernetes API 제공
* Workload 배치 결정
* Desired State 유지
* Worker Node 관리

```text
Control Plane

무엇을 실행할까?

몇 개가 필요할까?

어디에서 실행할까?

현재 상태는 정상인가?
```


---

### Worker Node

실제 Application Workload가 실행되는 영역.

#### 역할

* Pod 실행
* Container 실행
* Pod 상태 관리
* Network 처리

```text
Worker Node

├─ Pod
│   └─ Container
│
├─ Pod
│   └─ Container
│
└─ Pod
    └─ Container
```

Node는 반드시 물리 Server일 필요는 없다.

* Physical Server
* Virtual Machine
* Cloud VM

등이 Node가 될 수 있다.

### 정리

```text
Control Plane
→ 판단 / 관리

Worker Node
→ 실제 Workload 실행
```

---

## Cluster 내부 구성요소

![kubectl, Control Plane 구성요소, Cloud, Worker Node 세 대의 kubelet과 kube-proxy가 kube-apiserver를 중심으로 연결된 구조](./images/kubernetes-basics-2.svg)

`kubectl`과 Cloud는 Cluster 밖에 있고, Cluster 안의 Component는 kube-apiserver를 중심으로 통신한다.

Kubernetes Component를 이름부터 외우면 상당히 복잡하다.

각 Component가 **왜 필요한가**를 기준으로 보면 훨씬 단순해진다.

---

### Control Plane 구성요소

#### kube-apiserver

**Kubernetes Cluster의 API 진입점**

```text
사용자
   │
   │ kubectl
   ▼
kube-apiserver
```

##### 역할

* Kubernetes API 제공
* Resource 요청 처리
* Cluster 관리 요청의 진입점
* Kubernetes Component 간 통신 중심

```text
Cluster와 대화하려면?
        ↓
kube-apiserver
```

---

#### etcd

**Cluster 상태 저장소**

##### 역할

* Kubernetes Resource 정보 저장
* Cluster Configuration 저장
* Desired State 저장
* 각종 Metadata 저장

```text
Cluster State
      │
      ▼
     etcd
```

##### 특징

* Distributed Key-Value Store
* Kubernetes Cluster 상태의 핵심 저장소

```text
현재 Cluster가
어떤 상태인지 어디에 기억할까?
        ↓
       etcd
```

---

#### kube-scheduler

**새로운 Pod의 실행 위치 결정**

```text
Pod 실행 필요
      │
      ▼
  Scheduler
      │
      ▼
Worker Node 선택
```

##### 고려 대상

* CPU
* Memory
* Node 상태
* Resource 요구사항
* Scheduling 조건

```text
이 Pod를
어느 Node에 실행할까?
        ↓
kube-scheduler
```

---

#### kube-controller-manager

**Desired State 유지**

```text
Desired State
      │
      ▼
Controller
      │
      ▼
Current State
      │
      ▼
필요한 조정
```

예를 들어,

```text
Desired Pod : 3
Current Pod : 2
```

상태라면 필요한 Controller가 이를 확인하고 원하는 상태로 맞추도록 동작한다.

##### 핵심

```text
원하는 상태와
현재 상태가 다른데?
        ↓
Controller
        ↓
Reconciliation
```

---

#### cloud-controller-manager

**Kubernetes와 Cloud Provider 연동**

##### 연동 대상

* Load Balancer
* Cloud Node
* Route

```text
Kubernetes
     │
     ▼
Cloud Controller Manager
     │
     ▼
Cloud Infrastructure
```

Cloud 환경에서 필요한 Infrastructure 연동 기능을 담당한다.

---

### Worker Node 구성요소

#### kubelet

**Worker Node에서 Pod 상태를 관리**

```text
Control Plane
      │
      ▼
    kubelet
      │
      ▼
Container Runtime
      │
      ▼
Container
```

##### 역할

* Pod 실행 상태 관리
* Container Runtime과 연결
* Node 상태 확인
* Pod 상태 확인
* API Server에 상태 보고

앞서 Container를 공부하면서 배운 구조와 연결하면 다음과 같다.

```text
Kubernetes
→ "이 Pod가 필요하다."

kubelet
→ Node에서 Pod 상태 관리

Container Runtime
→ 실제 Container 실행

Linux Kernel
→ Process 실행
```

---

#### Container Runtime

**실제 Container 실행**

##### 대표적인 Runtime

* containerd
* CRI-O

```text
kubelet
   │
   ▼
Container Runtime
   │
   ▼
Container Process
```

즉 Kubernetes가 Container 실행 기술 자체를 새로 만드는 것은 아니다.

```text
Kubernetes
→ Workload 배치 / 관리

Container Runtime
→ 실제 Container 실행
```

---

#### kube-proxy

**Kubernetes Service Network 지원**

##### 역할

* Node Network Rule 구성
* Service Traffic 전달 지원

Service가 정확히 어떻게 Pod와 연결되는지는 이후 Kubernetes Network Resource에서 자세하게 다룬다.

---

## Cluster 전체 동작 흐름

각 Component를 하나의 흐름으로 연결하면 다음과 같다.

```text
사용자
   │
   │ 원하는 상태 전달
   ▼
kube-apiserver
   │
   ├──────────▶ etcd
   │             상태 저장
   │
   ├──────────▶ Scheduler
   │             Pod 배치 결정
   │
   ├──────────▶ Controller
   │             상태 비교 / 조정
   │
   └──────────▶ Worker Node
                       │
                     kubelet
                       │
                       ▼
               Container Runtime
                       │
                       ▼
                      Pod
                       │
                       ▼
                   Container
```

각 Component가 따로 움직이는 것처럼 보이지만 전체적으로는 하나의 흐름이다.

```text
원하는 상태 전달
      ↓
상태 저장
      ↓
실행 위치 결정
      ↓
실제 Workload 실행
      ↓
현재 상태 관찰
      ↓
차이 발생 시 조정
```

---

## Kubernetes의 관리 단위

Cluster의 구조를 알아봤다면 이제 Kubernetes가 **무엇을 관리하는지** 살펴보자.

---

### Pod

Docker에서는 Container 자체를 실행 단위로 다뤘다.

Kubernetes에서는 그 위에 **Pod**라는 개념이 추가된다.

![Pod 하나 안에 Container 세 개가 들어 있는 구조](./images/kubernetes-basics-3.svg)

Pod는 하나 이상의 Container를 묶은 그룹이고, Container가 실제로 실행되는 자리다.

```text
Docker

Container


Kubernetes

Pod
 ↓
Container
```

Pod는 Kubernetes의 **최소 배포 단위**다.

#### 특징

* 하나 이상의 Container 포함 가능
* 같은 Pod의 Container는 함께 배치
* 동일한 Network Namespace 공유
* Volume 공유 가능
* Pod 단위로 배치 / 관리

```text
Pod

├─ Container A
└─ Container B
```

실제로는 하나의 Application Container만 가진 Pod도 흔하게 사용된다.

#### 핵심

```text
Docker
→ Container를 실행

Kubernetes
→ Container를 Pod 단위로 관리
```

Pod의 구체적인 생성과 ReplicaSet, Deployment와의 관계는 이후 Resource 관리 글에서 자세하게 다룬다.

---

### Namespace

하나의 Cluster에는 많은 Resource가 존재할 수 있다.

이를 논리적인 영역으로 나누는 단위가 **Namespace**다.

![dev1, dev2, dev3 Namespace가 Control Plane과 Worker Node 세 대에 걸쳐 논리적으로 나뉜 모습](./images/kubernetes-basics-4.svg)

* Namespace는 Node를 나누는 것이 아니라 Resource를 논리적으로 묶는 단위다. Node는 어느 Namespace에도 속하지 않고, 한 Namespace의 Pod는 여러 Node에 걸쳐 실행될 수 있다.
* 사용자마다 권한을 받은 Namespace에만 접근하도록 제한할 수 있다. 예를 들어 dev1 Namespace의 권한만 받은 사용자는 dev1에만 접근할 수 있다.

```text
Kubernetes Cluster

├─ Namespace : dev
│
├─ Namespace : staging
│
└─ Namespace : prod
```

#### 역할

* Resource 논리적 분리
* Team 구분
* Environment 구분
* 권한 관리 기준
* ResourceQuota 적용
* NetworkPolicy 적용

#### 핵심

```text
Cluster
→ 전체 Kubernetes 운영 범위

Namespace
→ Cluster 내부의 논리적 관리 범위
```

대부분의 Application Resource는 Namespace에 속한다.

반면 Node와 같이 Cluster 전체 범위에서 관리되는 Resource도 존재한다.

Namespace의 실제 생성과 관리 방법은 이후 `Node / Namespace` 글에서 다룬다.

---

## Kubernetes Resource

Kubernetes에서는 Application 운영에 필요한 요소를 **Resource**라는 형태로 표현한다.

![Namespace 안에서 Service가 Deployment의 ReplicaSet이 관리하는 Pod 두 개로 연결되고 두 Pod가 Volume을 쓰는 구조](./images/kubernetes-basics-5.svg)

중요한 것은 Resource 이름을 모두 외우는 것이 아니다.

각 Resource는 **Application 운영에서 서로 다른 문제를 담당한다.**

---

### Workload Resource

**Application을 어떻게 실행하고 유지할 것인가**

```text
Pod
ReplicaSet
Deployment
StatefulSet
DaemonSet
Job
CronJob
```

#### 역할

* `Pod`

  * Container 실행 단위
* `ReplicaSet`

  * Pod 개수 유지
* `Deployment`

  * Application 배포 / 업데이트 관리
* `StatefulSet`

  * 상태와 정체성이 필요한 Workload
* `DaemonSet`

  * Node 단위 Workload
* `Job / CronJob`

  * 일회성 / 주기적 작업

---

### Network Resource

**Application에 어떻게 접근할 것인가**

```text
Service
Ingress
```

#### 역할

* `Service`

  * Pod 집합의 안정적인 접근점
* `Ingress`

  * 외부 HTTP / HTTPS Routing

---

### Storage Resource

**Application의 Data를 어떻게 유지할 것인가**

```text
Volume
PersistentVolume
PersistentVolumeClaim
StorageClass
```

Docker에서도 다음과 같은 문제를 살펴봤다.

```text
Container Lifecycle
        ≠
Data Lifecycle
```

Kubernetes에서도 Pod와 Data의 생명주기를 분리하기 위한 Storage Resource가 존재한다.

---

### Configuration Resource

**Application 설정을 어떻게 분리할 것인가**

```text
ConfigMap
Secret
```

#### 역할

* `ConfigMap`

  * 일반 Configuration
* `Secret`

  * 민감한 Configuration

---

### Resource 전체 구조

![Container, Container 세 개를 담은 Pod, Pod를 담은 ReplicaSet, ReplicaSet을 담은 Deployment로 커지는 포함 관계](./images/kubernetes-basics-6.svg)

Deployment의 Pod 템플릿을 바꾸면 새 ReplicaSet이 만들어지고, 이전 ReplicaSet의 Pod가 새 ReplicaSet의 Pod로 조금씩 교체된다.

![Ingress와 Service가 Pod를 노출하고, Pod는 ConfigMap, Secret, PVC를 쓰며, Deployment 등 다섯 가지 Resource가 Pod 실행을 제어하는 관계](./images/kubernetes-basics-7.svg)

Pod 실행을 제어하는 Resource 가운데 Deployment는 ReplicaSet을, CronJob은 Job을 거쳐 Pod를 만든다.

각 Resource의 관계를 크게 보면 다음과 같다.

```text
Application 실행
        ↓
       Pod
        ↓
    Container


배포 / 개수 관리
        ↓
   Deployment
        ↓
   ReplicaSet
        ↓
       Pod


Network 접근
        ↓
     Ingress
        ↓
     Service
        ↓
       Pod


Data 관리
        ↓
 Storage Resource


Configuration
        ↓
ConfigMap / Secret
        ↓
       Pod
```

### 핵심

> **Kubernetes는 하나의 거대한 Resource로 Application을 관리하는 것이 아니라, 각각의 문제를 담당하는 Resource들을 조합하여 Application의 상태를 표현한다.**

각 Resource의 세부적인 동작과 사용 방법은 이후 Resource별 글에서 하나씩 살펴본다.

---

## Kubernetes의 선언적 관리

앞에서 Kubernetes는 **Desired State**를 유지한다고 했다.

그렇다면 사용자는 원하는 상태를 Kubernetes에 어떻게 전달할까?

Kubernetes에서는 주로 **선언적 관리(Declarative Management)** 방식을 사용한다.

---

### 명령형 관리

수행할 작업을 하나씩 지정한다.

```text
Pod 하나 만들어

하나 더 만들어

하나 삭제해

죽으면 다시 만들어
```

---

### 선언형 관리

최종적으로 원하는 상태를 지정한다.

```text
Backend Pod가
항상 3개 존재해야 한다.
```

그 이후 상태 조정은 Kubernetes가 담당한다.

```text
Desired State 선언
        ↓
Current State 관찰
        ↓
차이 비교
        ↓
Reconciliation
        ↓
Desired State 유지
```

### 핵심

```text
명령형
→ "어떻게 할 것인가?"


선언형
→ "어떤 상태여야 하는가?"
```

---

## Kubernetes Manifest

원하는 Resource의 상태는 일반적으로 YAML 또는 JSON 형태의 **Manifest**로 정의한다.

**YAML**

```yaml
apiVersion: v1
kind: Pod
metadata:
  labels:
    run: nginx
  name: nginx
spec:
  containers:
  - image: nginx
    name: nginx
```

**JSON**

```json
{
    "kind": "Pod",
    "apiVersion": "v1",
    "metadata": {
        "name": "nginx",
        "labels": {
            "run": "nginx"
        }
    },
    "spec": {
        "containers": [
            {
                "name": "nginx",
                "image": "nginx"
            }
        ]
    }
}
```

**kubectl 커맨드**

```console
[root@k8s-master-01 ~]# kubectl create -f nginx.yaml
pod/nginx created
[root@k8s-master-01 ~]# kubectl get pod nginx
NAME    READY   STATUS    RESTARTS   AGE
nginx   1/1     Running   0          10s
```

대표적인 YAML 구조는 다음과 같다.

```yaml
apiVersion:
kind:
metadata:
spec:
```

### apiVersion

**사용할 Kubernetes API**

---

### kind

**Resource 종류**

```text
Pod
Deployment
Service
ConfigMap
...
```

---

### metadata

**Resource 식별 정보**

* name
* namespace
* labels
* annotations

---

### spec

**Resource의 Desired State**

개념적으로 보면 다음과 같다.

```text
apiVersion
→ 어떤 API를 사용할까?

kind
→ 무엇을 만들까?

metadata
→ 누구인가?

spec
→ 어떤 상태여야 하는가?
```

Manifest는 작업 순서를 기록한 Script라기보다

> **Kubernetes Resource가 가져야 할 원하는 상태를 표현한 선언문**

에 가깝다.

Deployment나 Service의 실제 YAML 구조는 이후 각 Resource를 직접 사용하면서 살펴본다.

---

## kubectl

Kubernetes Cluster와 통신할 때 사용하는 대표적인 CLI가 **kubectl**이다.

```text
사용자
   │
   │ kubectl
   ▼
kube-apiserver
   │
   ▼
Kubernetes Cluster
```

`kubectl`이 직접 Worker Node에 접속하여 Container를 실행하는 것은 아니다.

### 역할

* Kubernetes API 호출
* Resource 생성 / 조회 / 수정 / 삭제 요청
* Cluster 상태 확인

### 기본 형태

```bash
kubectl [command] [TYPE] [NAME] [flags]
```

> **kubectl 사용 자료**

| 명령 | 의미 | 기본 형태 |
| --- | --- | --- |
| apply (생성) | 파일이나 표준입력(stdin)으로 리소스에 구성 변경 사항을 적용한다. | `kubectl apply -f FILENAME [flags]` |
| create (생성) | 파일이나 표준입력에서 하나 이상의 리소스를 생성한다. | `kubectl create -f FILENAME [flags]` |

**yaml 파일의 리소스 생성**

파일 이름만 적을 때는 yaml 파일이 있는 위치에서 실행한다.

```console
I:\kubeyaml>kubectl apply -f nginx-deployment.yaml
deployment.apps/nginx created
```

```console
I:\kubeyaml>kubectl create -f nginx-deployment.yaml
deployment.apps/nginx created
```

| 명령 | 의미 | 기본 형태 |
| --- | --- | --- |
| get (조회) | 하나 이상의 리소스를 조회한다. | `kubectl get [TYPE] [flags]`<br>`kubectl get [TYPE] [NAME]`<br>`kubectl get [TYPE] [NAME] [flags]` |
| describe (상세조회) | 하나 이상의 리소스의 상세한 상태를 조회한다. | `kubectl describe -f FILENAME`<br>`kubectl describe [TYPE] [NAME]` |

**리소스 조회**

```console
I:\kubeyaml>kubectl get pods
NAME                     READY   STATUS    RESTARTS   AGE
nginx-559d75d76b-4zhsz   1/1     Running   0          2m2s
nginx-559d75d76b-7b8s2   1/1     Running   0          2m2s
```

**리소스 상세 조회**

```console
I:\kubeyaml>kubectl describe pod nginx-559d75d76b-4zhsz
Name:         nginx-559d75d76b-4zhsz
Namespace:    paas-83cc724a-4425-4f1e-aab4-63a4f23fcd99-caas
Priority:     0
Node:         playpark-caas-worker-6/10.0.50.254
Start Time:   Fri, 29 Oct 2021 14:47:49 +0900
Labels:       app=nginx
              pod-template-hash=559d75d76b
Annotations:  cni.projectcalico.org/podIP: 10.233.117.192/32
              cni.projectcalico.org/podIPs: 10.233.117.192/32
              kubernetes.io/limit-ranger: LimitRanger plugin set: cpu, memory request for container nginx; cpu, memory limit for container nginx
Status:       Running
IP:           10.233.117.192
IPs:
  IP:           10.233.117.192
Controlled By:  ReplicaSet/nginx-559d75d76b
Containers:
...
```

| 명령 | 의미 | 기본 형태 |
| --- | --- | --- |
| logs (로그조회) | 특정 이름을 가진 리소스의 로그를 출력한다. | `kubectl logs [flags] [NAME]` |
| edit (Editor 수정) | 특정 이름을 가진 리소스의 정보를 수정한다. | `kubectl edit [TYPE] [NAME]` |

**로그 조회**

```console
I:\kubeyaml>kubectl logs -f edu-msa-zuul-647b787d7-g5st7

  .   ____          _            __ _ _
 /\\ / ___'_ __ _ _(_)_ __  __ _ \ \ \ \
( ( )\___ | '_ | '_| | '_ \/ _` | \ \ \ \
 \\/  ___)| |_)| | | | | || (_| |  ) ) ) )
  '  |____| .__|_| |_|_| |_\__, | / / / /
 =========|_|==============|___/=/_/_/_/
 :: Spring Boot ::  (v2.3.8.BUILD-SNAPSHOT)

2021-10-29 09:15:55.805  INFO 1 --- [           main] paasta.msa.zuul.ZuulApplication          : No active profile set, falling back to default profiles: default
2021-10-29 09:17:06.104  WARN 1 --- [           main] o.s.boot.actuate.endpoint.EndpointId     : Endpoint ID 'hystrix.stream' contains invalid characters, please migrate to a valid format.
...
```

**리소스 수정**

```bash
$ kubectl edit deployment nginx
```

### 핵심

```text
Manifest
   │
   │ Desired State 정의
   ▼
kubectl
   │
   │ API 요청
   ▼
kube-apiserver
   │
   ▼
Kubernetes
```

즉,

```text
kubectl
= Kubernetes API Client
```

라고 이해하면 된다.

실제 `kubectl` 명령과 각 Resource 관리 방법은 이후 실습에서 다룬다.

---


## 전체 흐름

이번 글의 흐름을 처음부터 연결하면 다음과 같다.

```text
Container
    │
    │ 수가 증가
    ▼

Container Orchestration
    │
    ▼

Kubernetes
    │
    ├─ Desired State
    │
    ├─ Reconciliation
    │
    └─ Cluster
         │
         ├─ Control Plane
         │    ├─ API Server
         │    ├─ etcd
         │    ├─ Scheduler
         │    └─ Controller
         │
         └─ Worker Node
              ├─ kubelet
              ├─ Container Runtime
              └─ Pod
                   │
                   ▼
               Container
```

Application 관리 관점에서는 다음과 같다.

```text
Kubernetes Resource

├─ Workload
│
├─ Network
│
├─ Storage
│
└─ Configuration
```

그리고 사용자는 이를 직접 하나씩 조작하기보다,

```text
Manifest
   │
   │ Desired State 선언
   ▼
kubectl
   │
   ▼
API Server
   │
   ▼
Kubernetes
   │
   ▼
Desired State 유지
```

의 방식으로 관리한다.

---

## 마치며

Docker에서는 하나의 Container가 만들어지고 실행되는 구조를 살펴봤다면,
이번에는 그 실행 단위가 많아졌을 때 Kubernetes가 어떻게 이를 관리하는지 알아봤다.

사용자가 원하는 상태를 선언하면 Kubernetes는 Cluster의 현재 상태를 관찰하고,
Control Plane과 Worker Node의 여러 Component를 통해 실제 상태를 계속 원하는 상태에 맞춘다.

다음에는 이러한 Kubernetes를 중심으로 실제 Container Platform이 어떤 구성요소들로 만들어지는지 살펴보자.
