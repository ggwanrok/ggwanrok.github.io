---
title: "Container Orchestration과 Kubernetes 이해하기"
date: 2026-08-23T03:06:41.289+09:00
series: cloud-native
description: "Container Orchestration이 필요한 이유와 Kubernetes가 원하는 상태를 유지하는 방식, Cluster 구조, Resource, Manifest와 kubectl 이해하기."
---

Container 몇 개 정도라면 `docker run`, `docker stop`, `docker start`로 직접 관리하는 것도 어렵지 않다. 하지만 실제 서비스에서는 Frontend, Backend, AI Server가 여러 개씩 뜨고 Cache, Database, Monitoring도 함께 실행된다. Container가 여러 Server에 걸쳐 실행되면 실행 위치와 개수, 장애 복구, 확장, 새 Version 배포, Container 사이의 통신을 관리해야 한다. 이런 일을 맡는 것이 **Container Orchestration**이고, 이를 대표하는 플랫폼이 **Kubernetes**다.

[Container와 Docker 이해하기](/posts/container-docker/)와 [Container 깊게 알아보기](/posts/container-internals/)에서는 하나의 Application 실행 환경을 Image로 만들고 Container로 실행하는 과정을 다뤘다. 이 글에서는 Kubernetes가 여러 Container를 원하는 상태로 유지하는 방법을 다룬다. 관리 방식과 Cluster 구조, Resource를 차례로 보고, Deployment 하나가 Pod로 실행되는 과정을 따라간 뒤 Manifest와 `kubectl` 사용법으로 넘어간다.

## Container Orchestration과 Kubernetes

### Container Orchestration이 맡는 일

`Orchestration`은 여러 요소를 하나의 목적에 맞게 **조율하고 관리하는 것**을 의미한다. Container 환경에서는 여러 Container의 배치와 상태를 조정하며, 다음과 같은 일을 맡는다.

* Workload 배치
* 실행 개수 유지
* Scaling
* 장애 복구
* Rollout / Rollback
* Network 연결
* Storage 연결
* Lifecycle 관리

### Kubernetes의 기능

**Kubernetes(K8s)**는 Container 기반 Application의 배포와 운영을 자동화하기 위한 **Open Source Container Orchestration Platform**이다. Container화된 Application을 자동으로 배포하고 스케일링하고 관리해 주며, 이식성이 있고 확장할 수 있다.

주요 기능은 다음과 같다.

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
→ Container를 어떻게 실행할까?

Kubernetes
→ 어떤 Application을 어느 Node에 몇 개 실행하고
   어떤 상태로 유지할까?
```

Kubernetes는 사용자가 선언한 상태를 계속 유지한다.

## 원하는 상태를 유지하는 관리 방식

### 명령형과 선언형

사용자가 관리 대상을 지정하는 방식은 두 가지다. Kubernetes에서는 주로 **선언적 관리(Declarative Management)** 방식을 사용한다.

| 방식 | 지정하는 것 | 예 |
| --- | --- | --- |
| 명령형 | 수행할 작업을 하나씩 지정한다("어떻게 할 것인가?") | Pod 하나 만들어, 하나 더 만들어, 하나 삭제해, 죽으면 다시 만들어 |
| 선언형 | 최종적으로 원하는 상태를 지정한다("어떤 상태여야 하는가?") | Backend Pod가 항상 3개 존재해야 한다 |

선언형에서는 그 이후의 상태 조정을 Kubernetes가 담당한다.

### Desired State와 Reconciliation

위의 예에서 `Backend Pod = 3`이 **Desired State**, 즉 원하는 상태다. Kubernetes는 이것을 현재 상태(Current State)와 비교한다.

| Desired State | Current State | Kubernetes가 하는 일 |
| --- | --- | --- |
| 3 | 3 | 두 상태가 일치하므로 별다른 작업이 필요 없다 |
| 3 | 2 (하나가 장애로 사라졌다) | Pod 1개를 추가로 생성해 다시 3개로 맞춘다 |

Kubernetes는 지속적으로 현재 상태를 관찰하고 차이가 있으면 원하는 상태로 맞춘다.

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

이처럼 **현재 상태와 원하는 상태의 차이를 계속 줄여가는 과정**을 `Reconciliation`이라고 한다. 이러한 구조를 기반으로 Kubernetes의 Self-Healing, Replica 유지, Scaling, Rolling Update 등이 가능해진다.

## Kubernetes Cluster의 구조

### Control Plane과 Worker Node

Kubernetes가 Workload를 관리하는 전체 운영 단위를 **Cluster**라고 한다. Container화된 Application을 실행하는 Node들의 집합이고, 크게 두 영역으로 나누어 볼 수 있다.

![Cluster 안에서 Control Plane Node와 Worker Node 세 대가 서로 통신하는 구조](./images/kubernetes-basics-1.svg)

| 영역 | 맡는 일 |
| --- | --- |
| Control Plane (Master) | Cluster 전체를 제어하고 모든 Node를 관리한다. Kubernetes API를 제공하고, 무엇을 몇 개, 어디에서 실행할지 정하고, 현재 상태가 정상인지 보면서 Desired State를 유지한다 |
| Worker Node | 자기 Node에 배정된 Pod를 Kubernetes API로 확인해 실제 Application Workload를 실행한다. Pod와 그 안의 Container를 실행하고, Pod 상태 관리와 Network 처리를 맡는다 |

기존 자료에서는 `Master Node`라는 표현도 많이 사용했지만, 현재는 일반적으로 **Control Plane**이라는 표현을 사용한다.

Node는 반드시 물리 Server일 필요는 없다. Physical Server, Virtual Machine, Cloud VM 등이 Node가 될 수 있다.

### 구성요소의 연결

두 영역 안의 구성요소는 다음과 같이 연결된다.

![kubectl, Control Plane 구성요소, Cloud, Worker Node 세 대의 kubelet과 kube-proxy가 kube-apiserver를 중심으로 연결된 구조](./images/kubernetes-basics-2.svg)

`kubectl`과 Cloud는 Cluster 밖에 있고, Cluster 안의 Component는 kube-apiserver를 중심으로 통신한다. 각 Component가 하는 일은 다음과 같다.

### Control Plane 구성요소

| 구성요소 | 답하는 질문 | 하는 일 |
| --- | --- | --- |
| kube-apiserver | Cluster와 대화하려면? | **Kubernetes Cluster의 API 진입점**이다. Kubernetes API를 제공하고, `kubectl` 등으로 들어온 Resource 요청과 Cluster 관리 요청을 처리한다. Kubernetes Component 간 통신의 중심이기도 하다 |
| etcd | 현재 Cluster가 어떤 상태인지 어디에 기억할까? | **Cluster 상태 저장소**인 Distributed Key-Value Store다. Kubernetes Resource 정보, Cluster Configuration, Desired State, 각종 Metadata를 저장한다 |
| kube-scheduler | 이 Pod를 어느 Node에 실행할까? | **새로운 Pod의 실행 위치를 결정**한다. CPU, Memory, Node 상태, Resource 요구사항, Scheduling 조건을 고려해 Worker Node를 고른다 |
| kube-controller-manager | 원하는 상태와 현재 상태가 다른데? | **Desired State를 유지**한다. 필요한 Controller가 두 상태의 차이를 확인하고 원하는 상태로 맞춘다(Reconciliation) |
| cloud-controller-manager | Cloud의 Infrastructure와는 어떻게 연결할까? | **Kubernetes와 Cloud Provider를 연동**한다. Load Balancer, Cloud Node, Route 같은 Infrastructure 연동 기능을 담당한다. 선택 구성요소라서 Cloud와 연동하지 않는 Cluster에는 없다 |

### Worker Node 구성요소

| 구성요소 | 하는 일 |
| --- | --- |
| kubelet | **Worker Node에서 Pod 상태를 관리**한다. Container Runtime과 연결해 Pod를 실행하고, Node와 Pod의 상태를 확인해 API Server에 보고한다 |
| Container Runtime | **실제 Container를 실행**한다. 대표적인 Runtime은 containerd와 CRI-O다 |
| kube-proxy | **Kubernetes Service Network를 지원**한다. Node의 Network Rule을 구성하고 Service Traffic 전달을 지원한다 |

Kubernetes는 Container 실행 기술 자체를 새로 만들지 않고, 앞의 글에서 다룬 Container Runtime과 Linux Kernel을 쓴다.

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

## Pod와 Namespace

### Pod

Docker에서는 Container 자체를 실행 단위로 다뤘다. Kubernetes에서는 그 위에 **Pod**라는 개념이 추가된다.

![Pod 하나 안에 Container 세 개가 들어 있는 구조](./images/kubernetes-basics-3.svg)

Pod는 하나 이상의 Container를 묶은 그룹이고, Container가 실제로 실행되는 자리다. Kubernetes의 **최소 배포 단위**이기도 하다.

* 하나 이상의 Container 포함 가능
* 같은 Pod의 Container는 함께 배치
* 동일한 Network Namespace 공유
* Volume 공유 가능
* Pod 단위로 배치 / 관리

실제로는 하나의 Application Container만 가진 Pod도 흔하게 사용된다.

### Namespace

하나의 Cluster에는 많은 Resource가 존재할 수 있다. 이를 논리적인 영역으로 나누는 단위가 **Namespace**다.

![dev1, dev2, dev3 Namespace가 Control Plane과 Worker Node 세 대에 걸쳐 논리적으로 나뉜 모습](./images/kubernetes-basics-4.svg)

* Namespace는 Node를 나누는 것이 아니라 Resource를 논리적으로 묶는 단위다. Node는 어느 Namespace에도 속하지 않고, 한 Namespace의 Pod는 여러 Node에 걸쳐 실행될 수 있다.
* 사용자마다 권한을 받은 Namespace에만 접근하도록 제한할 수 있다. 예를 들어 dev1 Namespace의 권한만 받은 사용자는 dev1에만 접근할 수 있다.

Namespace는 다음과 같은 용도로 쓴다.

* Resource 논리적 분리
* Team 구분
* Environment 구분 (dev, staging, prod)
* 권한 관리 기준
* ResourceQuota 적용
* NetworkPolicy 적용

대부분의 Application Resource는 Namespace에 속한다. 반면 Node와 같이 Cluster 전체 범위에서 관리되는 Resource도 존재한다.

## Kubernetes Resource

### Resource의 종류

Kubernetes에서는 Application 운영에 필요한 요소를 **Resource**라는 형태로 표현한다. 각 Resource는 **Application 운영에서 서로 다른 문제를 담당**하고, 이들을 조합해 Application의 상태를 표현한다.

![Namespace 안에서 Service가 Deployment의 ReplicaSet이 관리하는 Pod 두 개로 연결되고 두 Pod가 Volume을 쓰는 구조](./images/kubernetes-basics-5.svg)

| 분류 | 담당하는 문제 | Resource |
| --- | --- | --- |
| Workload | Application을 어떻게 실행하고 유지할 것인가 | `Pod`: Container 실행 단위<br>`ReplicaSet`: Pod 개수 유지<br>`Deployment`: Application 배포 / 업데이트 관리<br>`StatefulSet`: 상태와 정체성이 필요한 Workload<br>`DaemonSet`: Node 단위 Workload<br>`Job` / `CronJob`: 일회성 / 주기적 작업 |
| Network | Application에 어떻게 접근할 것인가 | `Service`: Pod 집합의 안정적인 접근점<br>`Ingress`: 외부 HTTP / HTTPS Routing |
| Storage | Application의 Data를 어떻게 유지할 것인가 | `Volume`, `PersistentVolume`, `PersistentVolumeClaim`, `StorageClass` |
| Configuration | Application 설정을 어떻게 분리할 것인가 | `ConfigMap`: 일반 Configuration<br>`Secret`: 민감한 Configuration |

Storage Resource는 Docker에서 Container와 Data의 생명주기를 나눴던 것처럼, Pod와 Data의 생명주기를 분리하기 위한 것이다.

### Resource 사이의 관계

Container를 담은 Pod부터 Deployment까지는 포함 관계로 이어진다.

![Container, Container 세 개를 담은 Pod, Pod를 담은 ReplicaSet, ReplicaSet을 담은 Deployment로 커지는 포함 관계](./images/kubernetes-basics-6.svg)

Deployment의 Pod 템플릿을 바꾸면 새 ReplicaSet이 만들어지고, 이전 ReplicaSet의 Pod가 새 ReplicaSet의 Pod로 조금씩 교체된다. 다른 Resource까지 함께 놓으면 다음과 같다.

![Ingress와 Service가 Pod를 노출하고, Pod는 ConfigMap, Secret, PVC를 쓰며, Deployment 등 다섯 가지 Resource가 Pod 실행을 제어하는 관계](./images/kubernetes-basics-7.svg)

Pod 실행을 제어하는 Resource 가운데 Deployment는 ReplicaSet을, CronJob은 Job을 거쳐 Pod를 만든다.

각 Resource의 동작과 사용 방법은 [Kubernetes Resource 관리 1 - Node와 Namespace](/posts/kubernetes-1-node-namespace/)부터 이어지는 여덟 편에서 하나씩 다룬다.

## Deployment가 Pod로 실행되는 과정

앞에서 본 구성요소와 Resource를 하나의 흐름으로 연결하면 다음과 같다.

![사용자가 원하는 상태를 kube-apiserver에 전달하면 etcd에 저장되고, Controller가 Pod를 만들고 Scheduler가 Node를 정하고 Worker Node의 kubelet이 Container Runtime으로 Pod를 실행하며, 세 구성요소가 모두 kube-apiserver를 지켜보고 결과를 알리는 구조](./images/kubernetes-basics-8.svg)

Controller, Scheduler, kubelet은 서로 직접 명령하지 않는다. 각자 kube-apiserver를 지켜보다가 자기가 할 일이 생기면 처리하고, 결과를 다시 kube-apiserver에 알린다. 그림에서 세 화살표가 kube-apiserver를 향하는 이유다.

Backend Pod 3개를 유지하는 Deployment를 만든다면 다음 순서로 진행된다.

1. 사용자가 원하는 상태를 전달하면 kube-apiserver가 요청을 검사하고 etcd에 저장한다.
2. Deployment Controller가 ReplicaSet을 만들고, ReplicaSet Controller가 Pod 3개를 만든다. 이때 Pod에는 아직 Node가 정해져 있지 않다.
3. Scheduler가 Node가 정해지지 않은 Pod를 찾아 실행할 Node를 정한다.
4. 그 Node의 kubelet이 자기 Node에 배정된 Pod를 보고 Container Runtime에 실행을 맡긴 뒤, Pod의 상태를 보고한다.
5. Pod 하나가 사라지면 ReplicaSet Controller가 원하는 상태와의 차이를 확인하고 Pod를 다시 만든다.

## Manifest와 kubectl로 Resource 다루기

### Manifest의 구성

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

선언형으로 관리할 때는 같은 파일에 `kubectl apply -f nginx.yaml`을 사용한다. 두 명령의 차이는 뒤의 리소스 생성과 변경에서 본다.

Manifest의 대표적인 구조는 다음과 같다.

| 항목 | 답하는 질문 | 내용 |
| --- | --- | --- |
| `apiVersion` | 어떤 API를 사용할까? | 사용할 Kubernetes API |
| `kind` | 무엇을 만들까? | Resource 종류(Pod, Deployment, Service, ConfigMap 등) |
| `metadata` | 누구인가? | Resource 식별 정보(name, namespace, labels, annotations) |
| `spec` | 어떤 상태여야 하는가? | Resource의 Desired State |

ConfigMap과 Secret처럼 `spec` 없이 `data`에 값을 적는 Resource도 있다.

Manifest에는 작업 순서가 아니라 Kubernetes Resource가 가져야 할 원하는 상태를 적는다.

### kubectl의 역할

Kubernetes Cluster와 통신할 때 사용하는 대표적인 CLI가 **kubectl**이다. Kubernetes API를 호출해 Resource의 생성, 조회, 수정, 삭제를 요청하고 Cluster 상태를 확인하는 Kubernetes API Client다.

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
Kubernetes Cluster
```

`kubectl`이 직접 Worker Node에 접속하여 Container를 실행하는 것은 아니다. 기본 형태는 다음과 같다.

```bash
kubectl [command] [TYPE] [NAME] [flags]
```

### 리소스 생성과 변경

| 명령 | 의미 | 기본 형태 |
| --- | --- | --- |
| apply (생성, 변경) | 파일이나 표준입력(stdin)으로 리소스에 구성 변경 사항을 적용한다. | `kubectl apply -f FILENAME [flags]` |
| create (생성) | 파일이나 표준입력에서 하나 이상의 리소스를 생성한다. | `kubectl create -f FILENAME [flags]` |

파일 이름만 적을 때는 yaml 파일이 있는 위치에서 실행한다. 아래 출력은 예시다.

```console
$ kubectl apply -f nginx-deployment.yaml
deployment.apps/nginx created
```

`create`로도 만들 수 있다. 앞에서 본 관리 방식으로 나누면 `apply`는 선언형, `create`는 명령형이다. `apply`는 리소스가 없으면 만들고, 있으면 바뀐 부분만 반영한다. 위와 아래의 출력은 각각 리소스가 없는 상태에서 실행한 결과이고, 이미 있는 리소스에 `create`를 실행하면 `AlreadyExists` 오류가 난다.

```console
$ kubectl create -f nginx-deployment.yaml
deployment.apps/nginx created
```

### 리소스 조회

| 명령 | 의미 | 기본 형태 |
| --- | --- | --- |
| get (조회) | 하나 이상의 리소스를 조회한다. | `kubectl get [TYPE] [flags]`<br>`kubectl get [TYPE] [NAME]`<br>`kubectl get [TYPE] [NAME] [flags]` |
| describe (상세 조회) | 하나 이상의 리소스의 상세한 상태를 조회한다. | `kubectl describe -f FILENAME`<br>`kubectl describe [TYPE] [NAME]` |

```console
$ kubectl get pods
NAME                     READY   STATUS    RESTARTS   AGE
nginx-559d75d76b-4zhsz   1/1     Running   0          2m2s
nginx-559d75d76b-7b8s2   1/1     Running   0          2m2s
```

```bash
$ kubectl describe pod nginx-559d75d76b-4zhsz
```

Pod가 배치된 Node와 시작 시각, Label, 상태, IP, 이 Pod를 관리하는 ReplicaSet, Container 정보를 볼 수 있다.

### 로그 조회와 리소스 수정

| 명령 | 의미 | 기본 형태 |
| --- | --- | --- |
| logs (로그 조회) | Pod 안 Container의 로그를 출력한다. | `kubectl logs [flags] [POD]` |
| edit (Editor 수정) | 특정 이름을 가진 리소스의 정보를 수정한다. | `kubectl edit [TYPE] [NAME]` |

```bash
$ kubectl logs -f nginx-559d75d76b-4zhsz
```

`-f`를 붙이면 새로 쌓이는 로그를 계속 출력한다.

`edit`은 Editor를 열어 Cluster에 있는 리소스를 바로 고친다.

```bash
$ kubectl edit deployment nginx
```

## 정리

- Server 한 대에서 Container 몇 개를 실행한다면 Docker로 충분하다. 여러 Server에 나눠 실행하면서 장애가 나도 개수를 유지해야 할 때 Kubernetes를 쓴다.
- Resource를 바꿀 때는 Manifest를 고쳐 `kubectl apply`로 적용한다. `kubectl edit`으로 고친 내용은 Manifest 파일에 남지 않는다.
- Pod가 실행되지 않으면 `kubectl describe`로 Node가 정해졌는지부터 확인한다. 정해지지 않았다면 Scheduler의 배치 조건을, 정해졌다면 그 Node의 kubelet과 Container Runtime을 살핀다. 실행된 뒤의 오류는 `kubectl logs`에서 찾는다.
- 삭제한 Pod가 다시 생기면 Pod가 아니라 Pod를 관리하는 Deployment를 바꾼다.

다음 글 [Kubernetes 기반 Container Platform 구성 이해하기](/posts/container-platform-architecture/)에서는 Kubernetes에 Network, Storage, 인증, 배포 도구를 더해 하나의 플랫폼으로 구성하는 방법을 다룬다.
