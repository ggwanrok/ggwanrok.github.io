---
title: "Kubernetes Resource 관리 1 - Node와 Namespace"
date: 2025-11-29T17:38:59.859+09:00
series: cloud-native
description: "cordon, drain, toleration으로 파드가 배치될 Node를 조절하고, Namespace와 context, ResourceQuota, LimitRange로 클러스터를 나눠 쓰는 방법."
---

노드를 점검하려고 바로 재부팅하면 그 노드에서 실행 중이던 파드가 함께 멈춘다. 클러스터 하나를 여러 용도로 나눠 쓰면 한쪽의 파드가 CPU와 메모리를 차지해 다른 쪽의 파드가 실행되지 못할 수도 있다. 파드가 어느 노드에 배치되고 자원을 얼마나 쓸 수 있는지 정해 두어야 한다.

이 글에서는 kubectl로 Node와 Namespace를 다룬다. 먼저 Cordon, Drain, Toleration으로 파드가 배치될 노드를 조절한다. 이어서 Namespace와 Context로 작업할 범위를 나누고, ResourceQuota와 LimitRange로 네임스페이스가 쓸 수 있는 자원을 제한한다. Node와 Namespace가 클러스터에서 맡는 역할은 [Container Orchestration과 Kubernetes 이해하기](/posts/kubernetes-basics/)에서 다뤘다.

## Node와 Taint

### Master와 Worker

클러스터는 전체를 관리하는 마스터 노드와 파드를 실행하는 워커 노드로 이루어진다.

![Cluster 안에서 Master 노드 하나와 Worker 노드 세 대가 서로 통신하는 구조](./images/kubernetes-1-node-namespace-1.svg)

- **Cluster**: 컨테이너화된 애플리케이션을 실행하기 위한 노드 머신들의 집합이다.
- **Master**: 클러스터 전체를 제어하며, 안에 있는 모든 노드를 관리하는 머신이다. 지금은 컨트롤 플레인(control plane)이라고 부른다.
- **Worker**: 자기 노드에 배정된 파드를 확인해 실제 컨테이너들이 만들어지고 일하는 머신이다.

노드 머신은 클러스터에 따라 가상 머신일 수도 있고 물리 머신일 수도 있다.

### Taint와 Toleration

마스터 노드의 상세 정보를 조회한다.

```console
ubuntu@mgr-cluster1:~$ kubectl describe node mgr-cluster1
Name:               mgr-cluster1
Roles:              control-plane
Labels:             beta.kubernetes.io/arch=amd64
                    beta.kubernetes.io/os=linux
                    kubernetes.io/arch=amd64
                    kubernetes.io/hostname=mgr-cluster1
                    kubernetes.io/os=linux
                    node-role.kubernetes.io/control-plane=
                    node.kubernetes.io/exclude-from-external-load-balancers=
Annotations:        kubeadm.alpha.kubernetes.io/cri-socket: unix:///var/run/crio/crio.sock
                    node.alpha.kubernetes.io/ttl: 0
                    projectcalico.org/IPv4Address: <노드 IP>/24
                    projectcalico.org/IPv4VXLANTunnelAddr: <터널 IP>
                    volumes.kubernetes.io/controller-managed-attach-detach: true
CreationTimestamp:  Tue, 30 Sep 2025 16:00:18 +0900
Taints:             node-role.kubernetes.io/control-plane:NoSchedule
Unschedulable:      false
Lease:
  HolderIdentity:  mgr-cluster1
```

여기서 Taint만 뽑으면 다음과 같다.

```console
ubuntu@mgr-cluster1:~$ kubectl describe node mgr-cluster1 | grep Taint
Taints:             node-role.kubernetes.io/control-plane:NoSchedule
```

`NoSchedule` Taint가 걸려 있어 일반 파드는 마스터 노드에 배치되지 않는다.

- Toleration은 동일한 값의 Taint가 설정된 Node에도 배치될 수 있도록 Pod에 설정한다.
- Toleration이 적용된 Pod는 Taint가 없는 Node에도 배치가 가능하다.

Taint는 key, value, effect로 이뤄지고, 이 중 effect가 맞는 Toleration이 없는 Pod를 어떻게 다룰지 정한다.

| Effect | 동작 |
|---|---|
| `NoSchedule` | 맞는 Toleration이 없는 Pod는 배치되지 않는다. |
| `PreferNoSchedule` | 맞는 Toleration이 없는 Pod는 되도록 배치되지 않는다. 보장되는 것은 아니라서, 클러스터 리소스가 부족하면 배치될 수 있다. |
| `NoExecute` | 맞는 Toleration이 없는 Pod는 배치되지 않고, 이미 동작 중이던 Pod도 종료된다. |

## Node에 파드가 배치되지 않게 하기

### Cordon

Cordon은 특정 노드에 새로운 파드가 스케줄되지 않도록 막는다. 이미 실행 중인 파드에는 영향을 주지 않는다.

```console
ubuntu@mgr-cluster1:~$ kubectl describe node mgr-cluster2 | grep Taint
Taints:             <none>
ubuntu@mgr-cluster1:~$ kubectl cordon mgr-cluster2
node/mgr-cluster2 cordoned
ubuntu@mgr-cluster1:~$ kubectl describe node mgr-cluster2 | grep Taint
Taints:             node.kubernetes.io/unschedulable:NoSchedule
```

Taint를 걸어 두지 않은 워커 노드도 **cordon** 명령으로 새 파드가 배치되지 않게 할 수 있다.

```console
ubuntu@mgr-cluster1:~/node$ kubectl get nodes
NAME           STATUS                     ROLES           AGE   VERSION
mgr-cluster1   Ready                      control-plane   42d   v1.32.5
mgr-cluster2   Ready,SchedulingDisabled   <none>          42d   v1.32.5
mgr-cluster3   Ready                      <none>          42d   v1.32.5
mgr-cluster4   Ready                      <none>          42d   v1.32.5
```

cordon한 노드를 피해 배치되는지 보려고 파드를 다섯 개 배포한다.

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: secloudit-deployment
  namespace: default
spec:
  selector:
    matchLabels:
      apps: apps
  replicas: 5
  template:
    metadata:
      labels:
        apps: apps
    spec:
      containers:
      - name: container
        image: nginx:latest
        ports:
        - containerPort: 80
          protocol: TCP
```

배포한 뒤 파드가 배치된 노드를 조회한다.

```console
ubuntu@mgr-cluster1:~/node$ vim node-deployment.yaml
ubuntu@mgr-cluster1:~/node$ kubectl apply -f node-deployment.yaml
Warning: would violate PodSecurity "restricted:v1.32": allowPrivilegeEscalation != false (container "container" must set securityContext.allowPrivilegeEscalation=false), unrestricted capabilities (container "container" must set securityContext.capabilities.drop=["ALL"]), runAsNonRoot != true (pod or container "container" must set securityContext.runAsNonRoot=true), seccompProfile (pod or container "container" must set securityContext.seccompProfile.type to "RuntimeDefault" or "Localhost")
deployment.apps/secloudit-deployment created
ubuntu@mgr-cluster1:~/node$ kubectl get pods -o wide
NAME                                              READY   STATUS    RESTARTS   AGE    IP              NODE           NOMINATED NODE   READINESS GATES
nfs-subdir-external-provisioner-76c99446d-fkhv8   0/1     Error     7          28d    <none>          mgr-cluster4   <none>           <none>
nfs-subdir-external-provisioner-76c99446d-n8h8w   1/1     Running   8          27d    10.233.71.36    mgr-cluster2   <none>           <none>
secloudit-deployment-7f975757f5-8lqsc             1/1     Running   0          35s    10.233.75.34    mgr-cluster3   <none>           <none>
secloudit-deployment-7f975757f5-fvw5x             1/1     Running   0          36s    10.233.75.38    mgr-cluster3   <none>           <none>
secloudit-deployment-7f975757f5-k5mpq             1/1     Running   0          35s    10.233.75.36    mgr-cluster3   <none>           <none>
secloudit-deployment-7f975757f5-mkxwl             1/1     Running   0          36s    10.233.92.109   mgr-cluster4   <none>           <none>
secloudit-deployment-7f975757f5-pxn97             1/1     Running   0          35s    10.233.92.119   mgr-cluster4   <none>           <none>
spring-music-deployment-655d5b4bd4-27hw5          1/1     Running   3          20d    10.233.71.51    mgr-cluster2   <none>           <none>
spring-music-deployment-655d5b4bd4-dcg82          0/1     Error     2          20d    <none>          mgr-cluster3   <none>           <none>
spring-music-deployment-655d5b4bd4-ddmb6          1/1     Running   1          7d1h   10.233.92.113   mgr-cluster4   <none>           <none>
spring-music-deployment-655d5b4bd4-x72wr          0/1     Error     0          20d    <none>          mgr-cluster4   <none>           <none>
```

cordon한 mgr-cluster2에는 새 파드가 하나도 배치되지 않았다.

출력에 나온 `would violate PodSecurity` 경고는 파드가 `restricted` 보안 기준에 맞지 않는다는 뜻이다. 경고만 하고 막지는 않으므로 파드는 그대로 만들어진다. 이어지는 실습에서 나오는 같은 경고도 마찬가지다.

### Uncordon

Uncordon은 Cordon이 적용된 노드에 다시 파드가 스케줄되도록 한다.

```console
ubuntu@mgr-cluster1:~/node$ kubectl uncordon mgr-cluster2
node/mgr-cluster2 uncordoned
ubuntu@mgr-cluster1:~/node$ kubectl get nodes
NAME           STATUS   ROLES           AGE   VERSION
mgr-cluster1   Ready    control-plane   42d   v1.32.5
mgr-cluster2   Ready    <none>          42d   v1.32.5
mgr-cluster3   Ready    <none>          42d   v1.32.5
mgr-cluster4   Ready    <none>          42d   v1.32.5
```

이제 mgr-cluster2에도 다시 파드가 배치될 수 있다.

## Node에서 파드 내보내기

Cordon은 이미 실행 중인 파드를 그대로 두므로, 노드를 비우려면 Drain을 사용한다.

- 특정 노드를 유지보수하거나 점검하기 위해 실행 중인 파드를 내보낸다. Deployment처럼 컨트롤러가 관리하는 파드는 다른 노드에 새로 만들어진다.
- Drain을 실행하면 해당 노드는 자동으로 Cordon되어 새로운 파드가 스케줄되지 않는다.
- DaemonSet 파드는 모든 노드에서 실행을 보장해야 하므로 Drain으로 삭제되지 않는다. 그래서 `--ignore-daemonsets`로 무시해야 한다.
- emptyDir을 쓰는 파드가 있으면 `--delete-emptydir-data`를 붙여야 한다. 이때 emptyDir의 데이터는 지워진다.
- 컨트롤러 없이 직접 만든 파드가 있으면 `--force`를 붙여야 Drain이 진행된다. 이 파드는 삭제된 뒤 다시 만들어지지 않는다.

앞의 배포에서 파드가 가장 많이 배치된 mgr-cluster3를 drain한다.

```console
ubuntu@mgr-cluster1:~/node$ kubectl drain mgr-cluster3 --ignore-daemonsets --delete-emptydir-data
node/mgr-cluster3 already cordoned
...
pod/harbor-database-0 evicted
node/mgr-cluster3 drained
ubuntu@mgr-cluster1:~/node$ kubectl get pods -o wide | grep secloudit
secloudit-deployment-7f975757f5-6fmx9   0/1   ImagePullBackOff   0   2m7s   10.233.71.59    mgr-cluster2   <none>   <none>
secloudit-deployment-7f975757f5-7f9zc   1/1   Running            0   2m6s   10.233.92.69    mgr-cluster4   <none>   <none>
secloudit-deployment-7f975757f5-kt72b   0/1   ImagePullBackOff   0   2m7s   10.233.71.45    mgr-cluster2   <none>   <none>
secloudit-deployment-7f975757f5-mkxwl   1/1   Running            0   24m    10.233.92.109   mgr-cluster4   <none>   <none>
secloudit-deployment-7f975757f5-pxn97   1/1   Running            0   24m    10.233.92.119   mgr-cluster4   <none>   <none>
```

mgr-cluster3에 있던 파드 세 개가 mgr-cluster2와 mgr-cluster4에 새로 만들어졌다. mgr-cluster2에 생긴 두 개는 이미지를 받지 못해 아직 `ImagePullBackOff` 상태다.

drain한 노드는 cordon 상태로 남는다. 확인이 끝나면 다시 스케줄되도록 되돌린다.

```bash
$ kubectl uncordon mgr-cluster3
```

## Taint가 있는 Node에 파드 배치하기

cordon과 uncordon은 **노드** 단위로, toleration은 **파드** 단위로 설정한다. 파드의 toleration에는 노드에 걸린 Taint의 필드값을 적는다. 다음 파드는 마스터 노드에도 배치될 수 있다.

```yaml
apiVersion: apps/v1                                    # 쿠버네티스 API 버전
kind: Deployment                                       # 리소스의 종류
metadata:                                              # 리소스의 메타데이터
  name: nginx-toleration                               # 리소스의 이름
  namespace: default                                   # 리소스가 배포될 Namespace
spec:                                                  # Deployment의 상세 설정
  selector:                                            # Deployment가 어떤 파드를 관리해야 하는지 레이블 지정
    matchLabels:                                       # 배포할 Pod의 레이블
      app: nginx-toleration                            # 연결할 Pod의 레이블 키-값 쌍
  replicas: 4                                          # 실행할 Pod의 개수
  template:                                            # Deployment가 생성할 파드에 대한 템플릿
    metadata:                                          # Pod에 적용할 메타데이터
      labels:                                          # Pod 레이블 지정
        app: nginx-toleration                          # Pod의 레이블 키-값 쌍
    spec:                                              # Pod의 실제 동작 방식과 구성 설정
      containers:                                      # Pod 안에 포함될 컨테이너의 상세 설정
      - name: container                                # 컨테이너 이름
        image: nginx:latest                            # 컨테이너 이미지
        ports:                                         # 컨테이너 포트 상세 설정
        - containerPort: 80                            # 컨테이너의 포트 번호
          protocol: TCP                                # 컨테이너 프로토콜 방식 설정
      tolerations:                                     # Pod가 노드의 Taint를 무시하고 스케줄링될 수 있도록 허용하는 설정
      - key: "node-role.kubernetes.io/control-plane"   # Taint의 키 값
        operator: "Equal"                              # Key와 Value를 비교하는 방식을 지정 (Operator의 기본값은 Equal)
        effect: "NoSchedule"                           # Taint의 효과를 지정
```

## Namespace로 클러스터 나누기

### Namespace 만들기

클러스터 하나를 용도별로 나누면 다음과 같은 모습이 된다.

![Cluster 하나를 monitoring과 test 네임스페이스로 나누고, 네임스페이스 안의 Service마다 Pod 세 개가 연결되는 구조](./images/kubernetes-1-node-namespace-2.svg)

- 클러스터의 리소스를 논리적으로 나눈다. 논리적으로만 구분하므로, 기본적으로는 다른 네임스페이스에 있는 Pod끼리도 통신할 수 있다. [K-PaaS로 클러스터를 설치](/posts/iaas-kubernetes-install/)하면서 Kyverno를 함께 설치했다면, 새 네임스페이스마다 격리 정책이 생겨 다른 네임스페이스의 Pod에서 오는 요청이 막힌다.
- 네임스페이스를 지정하지 않으면 현재 context에 정해 둔 네임스페이스에 할당되고, context에도 정해 두지 않았다면 default 네임스페이스에 할당된다.
- 네임스페이스 단위로 권한을 관리하고 CPU, 메모리 같은 리소스를 제한할 수 있다.
- kube-system 네임스페이스에는 쿠버네티스 시스템이 동작하는 데 필요한 리소스가 모여 있다.


다음 명령으로 네임스페이스를 만든다.

```bash
# kubectl create namespace {NAMESPACE_NAME}
$ kubectl create namespace secloudit-namespace
```


만든 네임스페이스를 조회한다.

```bash
# 목록 조회
$ kubectl get namespace

# 상세 조회
# kubectl describe namespace {NAMESPACE_NAME}
$ kubectl describe namespace secloudit-namespace
```


### Context로 네임스페이스 바꾸기

- Config 파일에 여러 클러스터를 등록해 두고 접근할 수 있다.
- 사용할 클러스터, 사용자, 네임스페이스를 하나로 묶어 어떤 클러스터에 어떤 사용자로 접근할지 정한다.

`secloudit-namespace`를 기본 네임스페이스로 쓰는 context를 만든다.

```bash
# kubectl config set-context {CONTEXT_NAME} --cluster={CLUSTER_NAME} --user={USER_NAME} --namespace={NAMESPACE_NAME}
$ kubectl config set-context secloudit-context --cluster=cluster.local --user=kubernetes-admin --namespace=secloudit-namespace
```

내 클러스터에서는 네임스페이스를 `mgr-namespace`로 지정했다.

```console
ubuntu@mgr-cluster1:~$ kubectl config set-context secloudit-context --cluster=cluster.local --user=kubernetes-admin --namespace=mgr-namespace
Context "secloudit-context" created.
ubuntu@mgr-cluster1:~$ kubectl config view
apiVersion: v1
clusters:
- cluster:
    certificate-authority-data: DATA+OMITTED
    server: https://<API 서버 IP>:6443
  name: cluster.local
contexts:
- context:
    cluster: cluster.local
    user: kubernetes-admin
  name: kubernetes-admin@cluster.local
- context:
    cluster: cluster.local
    namespace: mgr-namespace
    user: kubernetes-admin
  name: secloudit-context
current-context: kubernetes-admin@cluster.local
kind: Config
preferences: {}
users:
- name: kubernetes-admin
  user:
    client-certificate-data: DATA+OMITTED
    client-key-data: DATA+OMITTED
```

기존 context 외에 `secloudit-context`가 추가됐다.

사용할 context는 `use-context`로 바꾼다.

```bash
# kubectl config use-context {CONTEXT_NAME}
$ kubectl config use-context secloudit-context
```

```console
ubuntu@mgr-cluster1:~$ kubectl config current-context
kubernetes-admin@cluster.local
ubuntu@mgr-cluster1:~$ kubectl config use-context secloudit-context
Switched to context "secloudit-context".
ubuntu@mgr-cluster1:~$ kubectl config current-context
secloudit-context
```


두 context에서 같은 명령으로 파드를 조회하면 결과가 다르다.

```console
ubuntu@mgr-cluster1:~$ kubectl get pods
No resources found in mgr-namespace namespace.
ubuntu@mgr-cluster1:~$ kubectl config use-context kubernetes-admin@cluster.local
Switched to context "kubernetes-admin@cluster.local".
ubuntu@mgr-cluster1:~$ kubectl get pods
NAME                                              READY   STATUS    RESTARTS   AGE
nfs-subdir-external-provisioner-76c99446d-fkhv8   0/1     Error     7          28d
nfs-subdir-external-provisioner-76c99446d-n8h8w   1/1     Running   8          27d
spring-music-deployment-655d5b4bd4-27hw5          1/1     Running   3          21d
spring-music-deployment-655d5b4bd4-ddmb6          1/1     Running   1          7d2h
spring-music-deployment-655d5b4bd4-x72wr          0/1     Error     0          21d
```

새로 만든 context에서는 기본 네임스페이스가 mgr-namespace로 바뀌어, 기존 context의 리소스가 조회되지 않는다. 접근 권한이 막힌 것은 아니라서, `--namespace`로 네임스페이스를 지정하면 그대로 조회된다.


## Namespace가 쓸 수 있는 자원 제한하기

ResourceQuota는 네임스페이스 전체에, LimitRange는 파드나 컨테이너 하나에 적용된다.

![네임스페이스 안에서 ResourceQuota는 전체 requests와 limits를 제한하고, LimitRange는 값을 적지 않은 Container #2에 기본 requests와 limits를 넣어 주는 구조](./images/kubernetes-1-node-namespace-3.svg)

### ResourceQuota

- 특정 Namespace에서 사용할 수 있는 총 리소스 양을 제한한다.
- 해당 Namespace에 만들 수 있는 리소스의 개수도 제한한다.

다음은 할당량을 정한 ResourceQuota와, 할당량 안에 드는 파드와 넘는 파드의 예시다.

```yaml
apiVersion: v1
kind: ResourceQuota
metadata:
  name: secloudit-resourcequota
  namespace: secloudit-namespace
spec:
  hard:
    pods: "10"
    requests.cpu: "4"
    requests.memory: "8Gi"
    limits.cpu: "6"
    limits.memory: "10Gi"

---
# 할당량 안에 들어서 생성되는 Pod
apiVersion: v1
kind: Pod
metadata:
  name: secloudit-resourcequota-pod
  namespace: secloudit-namespace
spec:
  containers:
  - name: secloudit-container
    image: nginx
    resources:
      requests:
        memory: "8Gi"
        cpu: "4"
      limits:
        memory: "10Gi"
        cpu: "6"

---
# 생성되지 않는 Pod: requests.cpu(5)가 할당량(4)을 넘는다
apiVersion: v1
kind: Pod
metadata:
  name: secloudit-resourcequota-pod-denied
  namespace: secloudit-namespace
spec:
  containers:
  - name: secloudit-container
    image: nginx
    resources:
      requests:
        memory: "8Gi"
        cpu: "5"
      limits:
        memory: "10Gi"
        cpu: "5"
```


먼저 만든 파드는 할당량을 통과하지만, 노드 하나에 4 vCPU와 8Gi의 여유가 없으면 `Pending`으로 남는다. `Pending`이어도 할당량의 requests와 limits는 모두 차지한다. 그대로 두면 다음 LimitRange 예시의 파드도 할당량 초과로 거부되므로 지우고 넘어간다.

```bash
$ kubectl delete pod secloudit-resourcequota-pod --namespace secloudit-namespace
```

### LimitRange

특정 Namespace에서 사용할 수 있는 리소스의 최소값과 최대값을 파드나 컨테이너 하나 단위로 정한다. 기본값은 컨테이너에만 정할 수 있다. 위 도식의 Container #2처럼 requests와 limits를 적지 않은 컨테이너에는 LimitRange에 정해 둔 기본 requests와 기본 limits가 들어간다.


LimitRange에도 범위 안에 드는 파드와 벗어나는 파드를 함께 적었다.

```yaml
apiVersion: v1
kind: LimitRange
metadata:
  name: secloudit-limitrange
  namespace: secloudit-namespace
spec:
  limits:
  - type: Container
    max:
      cpu: 2
      memory: 1Gi
    min:
      cpu: 200m
      memory: 256Mi
    default:
      cpu: 500m
      memory: 512Mi
    defaultRequest:
      cpu: 300m
      memory: 256Mi

---
# 최소값과 최대값 안에 들어서 생성되는 Pod
apiVersion: v1
kind: Pod
metadata:
  name: secloudit-limitrange-pod
  namespace: secloudit-namespace
spec:
  containers:
  - name: secloudit-container
    image: nginx
    resources:
      requests:
        memory: "256Mi"
        cpu: "200m"
      limits:
        memory: "1Gi"
        cpu: "2"

---
# 생성되지 않는 Pod: requests.memory가 min(256Mi)보다 작고, limits.memory가 max(1Gi)보다 크다
apiVersion: v1
kind: Pod
metadata:
  name: secloudit-limitrange-pod-denied
  namespace: secloudit-namespace
spec:
  containers:
  - name: secloudit-container
    image: nginx
    resources:
      requests:
        memory: "2"
        cpu: "200m"
      limits:
        memory: "2Gi"
        cpu: "2"
```

## 실습 리소스 지우기

[Kubernetes Resource 관리 3 - Service와 Ingress](/posts/kubernetes-3-service-ingress/)에서 `default` 네임스페이스에 `secloudit-deployment`라는 이름을 다시 쓰므로, 여기서 만든 Deployment를 지운다.

```bash
$ kubectl delete deployment secloudit-deployment nginx-toleration --namespace default
```

`secloudit-namespace`는 이어지는 글에서도 쓰므로 남겨 두고, 그 안의 파드와 제한만 지운다.

```bash
$ kubectl delete pod/secloudit-limitrange-pod resourcequota/secloudit-resourcequota limitrange/secloudit-limitrange --namespace secloudit-namespace
```

## 정리

- 새 파드만 막으려면 cordon을, 재부팅처럼 노드를 비워야 하는 작업에는 drain을 쓴다. 작업이 끝나면 어느 쪽이든 uncordon까지 실행한다.
- 정해진 파드만 받을 노드에는 Taint를 걸고, 받을 파드에 Toleration을 적는다. Toleration은 들어갈 자격만 주므로 그 파드가 다른 노드에 배치될 수도 있다.
- 있어야 할 리소스가 조회되지 않으면 현재 context의 네임스페이스부터 확인한다.
- 여러 용도가 네임스페이스를 나눠 쓰면 ResourceQuota로 전체 몫을 정하고, 파드 하나가 그 몫을 다 쓰지 않도록 LimitRange를 함께 둔다.

다음 글 [Kubernetes Resource 관리 2 - Pod, ReplicaSet, Deployment](/posts/kubernetes-2-pod-deployment/)에서는 `secloudit-namespace`에 파드를 배포하고, 파드 수와 버전을 관리하는 방법을 다룬다.
