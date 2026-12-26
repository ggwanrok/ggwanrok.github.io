---
title: "Kubernetes Resource 관리 2 - Pod, ReplicaSet, Deployment"
date: 2025-12-09T00:14:49.510+09:00
series: cloud-native
description: "kubectl로 Pod, ReplicaSet, Deployment를 만들고 조회하며, Scale과 롤링 업데이트, 롤백까지 실습하기."
---

기본적인 개념은 이미 많이 다뤘기에, 이번 시간에는 kubectl을 통한 여러가지 방식을 사용해보는 시간을 가져볼 것이다.

또한! 클러스터 단위에서의 실습을 진행할 때,
워커 노드에 플로팅 IP를 달아서 작업해줘야할 상황이 올 수 있다.

플로팅 IP는 인스턴스에 1:1로 연결하는 공인 IP다.
워커 노드에 달아두면 외부에서 그 노드에 바로 접속할 수 있어 실습하기가 편해진다. 대신 외부에 열리는 지점도 그만큼 늘어나므로 필요한 노드에만 연결한다.


## Pod

### 기본

![Pod 하나 안에 Container 두 개가 들어 있는 구조](./images/kubernetes-2-pod-deployment-1.svg)

Pod는 쿠버네티스에서 배포하는 가장 기본적인 단위로, 1개 이상의 컨테이너를 묶은 것이다.

**YAML 템플릿**

```yaml
apiVersion: v1                      # 쿠버네티스 API 버전
kind: Pod                           # 리소스의 종류
metadata:                           # 리소스의 메타데이터
  name: secloudit-pod               # 리소스의 이름
  namespace: secloudit-namespace    # 리소스가 배포될 Namespace
spec:                               # Pod 내의 Container 상세 설정
  containers:                       # Pod 안에 포함될 Container의 상세 설정
  - image: nginx:latest             # 컨테이너 이미지
    name: secloudit-container       # 컨테이너 이름
    ports:                          # Pod 내의 컨테이너가 리스닝하는 포트를 지정
    - containerPort: 80             # 컨테이너의 포트 번호
```

**CLI를 이용한 생성**

```bash
# kubectl run {POD_NAME} --image={IMAGE_NAME}:{VERSION} --namespace {NAMESPACE_NAME}
$ kubectl run secloudit-pod --image=nginx:1.25 --namespace secloudit-namespace
```

위 YAML로 이미 만들었다면 이름이 같아 `AlreadyExists`로 거부된다. 둘 중 하나만 실행한다.

**CLI를 이용한 조회**

```bash
# 목록 조회
# kubectl get pod --namespace {NAMESPACE_NAME}
$ kubectl get pod --namespace secloudit-namespace

# 상세 조회
# kubectl describe pod {POD_NAME} --namespace {NAMESPACE_NAME}
$ kubectl describe pod secloudit-pod --namespace secloudit-namespace
```


#### yaml 파일을 통한 동작 구성

- 파드 자체에 명령어를 심어서, 로그로 출력되게끔 한다.

아래 파드는 앞에서 만든 파드와 이름이 같다. 파드는 이미지 같은 몇 가지 필드만 고칠 수 있어 그대로 적용하면 거부되므로, 앞의 파드를 먼저 지운다.

```bash
$ kubectl delete pod secloudit-pod --namespace secloudit-namespace
```

```yaml
apiVersion: v1
kind: Pod
metadata:
  name: secloudit-pod
  namespace: secloudit-namespace
spec:
  containers:
  - image: busybox
    name: secloudit-container
    env:
    - name: SECLOUDIT
      value: "Platform as a service!"
    command: ["/bin/sh"]
    args: ["-c", "while true; do echo $(SECLOUDIT); sleep 10;done"]
```

배포한 뒤 로그를 조회하면, 10초마다 환경변수의 값을 출력하는 동작을 하기 때문에 `Platform as a service!`가 반복해서 나오는 것을 확인할 수 있다.

```console
# kubectl logs {POD_NAME} --namespace {NAMESPACE_NAME}
$ kubectl logs secloudit-pod --namespace secloudit-namespace
Platform as a service!
Platform as a service!
Platform as a service!
Platform as a service!
```

- 또한 여러 컨테이너를 띄워서 사용할 수 있다. 이번에도 같은 명령으로 앞의 `secloudit-pod`를 지우고 배포한다.

```yaml
apiVersion: v1
kind: Pod
metadata:
  name: secloudit-pod
  namespace: secloudit-namespace
spec:
  containers:
  - image: nginx
    name: secloudit-container1
  - image: redis
    name: secloudit-container2
  - image: memcached
    name: secloudit-container3
  - image: consul:1.15
    name: secloudit-container4
```


## Replicaset

### 기본

![replicas가 2인 ReplicaSet이 Pod 두 개만 유지하고 남는 Pod 하나를 종료하는 구조](./images/kubernetes-2-pod-deployment-2.svg)

- 클러스터 안에서 움직이는 파드의 수를 안정적으로 유지한다.
- 가동 중인 파드의 수가 `replicas`의 수와 일치하는지 확인하여, 부족하면 새로 파드를 추가하고 많으면 여분의 파드를 종료한다.
- 애플리케이션의 가용성을 보장하거나, 부하를 분산하기 위해 사용한다.

**YAML 템플릿**

```yaml
apiVersion: apps/v1                 # 쿠버네티스 API 버전
kind: ReplicaSet                    # 리소스의 종류
metadata:                           # 리소스의 메타데이터
  name: secloudit-replicaset        # 리소스의 이름
  namespace: secloudit-namespace    # 리소스가 배포될 Namespace
  labels:                           # ReplicaSet 자체의 레이블 정보
    app: nginx                      # 리소스를 식별하는 데 사용되는 키-값 쌍
spec:                               # ReplicaSet의 상세 설정
  replicas: 3                       # 실행할 Pod의 개수
  selector:                         # ReplicaSet이 어떤 파드들을 관리해야 하는지 식별하는 레이블 셀렉터
    matchLabels:                    # ReplicaSet이 어떤 파드를 관리해야 하는지 레이블 지정
      app: nginx                    # 연결할 Pod의 레이블 키-값
  template:                         # ReplicaSet이 생성할 파드에 대한 템플릿
    metadata:                       # Pod에 적용할 메타데이터
      labels:                       # Pod 레이블 지정
        app: nginx                  # Pod의 레이블 키-값 쌍
    spec:                           # Pod의 실제 동작 방식과 구성 설정
      containers:                   # Pod 안에 포함될 컨테이너의 상세 설정
      - name: secloudit-container   # 컨테이너 이름
        image: nginx:latest         # 컨테이너 이미지
```

**CLI를 이용한 생성**

```bash
# kubectl create --filename {FILE_NAME}
$ kubectl create --filename replicaset.yaml
```

**CLI를 이용한 조회**

```bash
# kubectl get replicaset --namespace {NAMESPACE_NAME}
$ kubectl get replicaset --namespace secloudit-namespace
```

지금까지의 실습에서는 배포 단위를 deployment 단위로 작업했었다.

이번 실습에서는 레플리카셋 단위로 작업을 해볼 것인데,
이런 관리에서는 파드만 관리할 수 있고, 레플리카셋이 죽으면 관리해줄 디플로이먼트가 없다는 것을 알아두자.

| 기능 | ReplicaSet | Deployment |
|---|---|---|
| 주요 역할 | 파드의 수를 관리 | ReplicaSet을 생성 및 관리, 고급 배포 기능 제공 |
| 롤링 업데이트 | 지원하지 않음 | 지원 (중단 없는 애플리케이션 업데이트) |
| 관리 편의성 | 수동으로 관리 필요 | 자동 관리, 더 높은 수준의 편의성 제공 |
| 사용 사례 | 단순한 파드 수 관리 | 애플리케이션 배포 및 복잡한 업데이트 관리 |
| 자동화 수준 | 낮음 | 높음 |


### 응용

#### Scale 관리

scale 명령어 자체는 여러 방면에서 사용되지만, 레플리카셋을 대표로 학습해볼 것이다.

```bash
# kubectl scale replicaset {REPLICA_SET_NAME} --replicas {NUMBER} --namespace {NAMESPACE_NAME}
$ kubectl scale replicaset secloudit-replicaset --replicas 5 --namespace secloudit-namespace
```

##### 실습

```yaml
apiVersion: apps/v1
kind: ReplicaSet
metadata:
  name: mgr-replicaset
  labels:
    app: nginx
spec:
  replicas: 3
  selector:
    matchLabels:
      app: nginx
  template:
    metadata:
      labels:
        app: nginx
    spec:
      containers:
      - name: mgr-container
        image: nginx:1.26
```

```console
ubuntu@mgr-cluster1:~$ kubectl get pods
NAME                                              READY   STATUS    RESTARTS   AGE
mgr-replicaset-hrdv9                              1/1     Running   0          7m46s
mgr-replicaset-wdn2g                              1/1     Running   0          7m46s
mgr-replicaset-zxr75                              1/1     Running   0          7m46s
nfs-subdir-external-provisioner-76c99446d-fkhv8   0/1     Error     7          35d
nfs-subdir-external-provisioner-76c99446d-n8h8w   1/1     Running   9          34d
spring-music-deployment-655d5b4bd4-27hw5          1/1     Running   4          27d
spring-music-deployment-655d5b4bd4-ddmb6          1/1     Running   2          14d
spring-music-deployment-655d5b4bd4-x72wr          0/1     Error     0          27d
ubuntu@mgr-cluster1:~$ kubectl scale rs mgr-replicaset --replicas 6
replicaset.apps/mgr-replicaset scaled
ubuntu@mgr-cluster1:~$ kubectl get pods
NAME                                              READY   STATUS              RESTARTS   AGE
mgr-replicaset-2lwb6                              0/1     ContainerCreating   0          3s
mgr-replicaset-hrdv9                              1/1     Running             0          7m57s
mgr-replicaset-k5dlb                              0/1     ContainerCreating   0          3s
mgr-replicaset-wdn2g                              1/1     Running             0          7m57s
mgr-replicaset-xjrc8                              0/1     ContainerCreating   0          3s
mgr-replicaset-zxr75                              1/1     Running             0          7m57s
nfs-subdir-external-provisioner-76c99446d-fkhv8   0/1     Error               7          35d
nfs-subdir-external-provisioner-76c99446d-n8h8w   1/1     Running             9          34d
spring-music-deployment-655d5b4bd4-27hw5          1/1     Running             4          27d
spring-music-deployment-655d5b4bd4-ddmb6          1/1     Running             2          14d
spring-music-deployment-655d5b4bd4-x72wr          0/1     Error               0          27d
```

파드 3개를 통해 작업하던 레플리카셋이 **scale** 명령어를 통해서 6개의 파드를 띄워 관리하는 것을 확인할 수 있다.

확인이 끝나면 레플리카셋을 지운다. 뒤의 Deployment 예제가 같은 `app: nginx` 라벨을 쓰는데, 라벨이 맞고 소유자가 없는 레플리카셋이 남아 있으면 Deployment가 자기 것으로 가져가기 때문이다.

```bash
$ kubectl delete replicaset secloudit-replicaset --namespace secloudit-namespace
$ kubectl delete replicaset mgr-replicaset
```



## Deployment

### 기본

![Deployment가 ReplicaSet 두 개를 관리하고 각 ReplicaSet이 Pod 세 개를 관리하며 Pod마다 Container 두 개와 Volume이 있는 구조](./images/kubernetes-2-pod-deployment-3.svg)

- ReplicaSet의 상위 개념으로, Pod와 ReplicaSet에 대한 배포를 관리한다.
- Pod와 ReplicaSet에 대한 선언적 업데이트를 제공한다.

**YAML 템플릿**

```yaml
apiVersion: apps/v1                 # 쿠버네티스 API 버전
kind: Deployment                    # 리소스의 종류
metadata:                           # 리소스의 메타데이터
  name: secloudit-deployment        # 리소스의 이름
  namespace: secloudit-namespace    # 리소스가 배포될 Namespace
  labels:                           # Deployment 자체의 레이블 정보
    app: nginx                      # 리소스를 식별하는 데 사용되는 키-값 쌍
spec:                               # Deployment의 상세 설정
  replicas: 3                       # 실행할 Pod의 개수
  selector:                         # Deployment가 어떤 파드를 관리해야 하는지 레이블 지정
    matchLabels:                    # 배포할 Pod의 레이블
      app: nginx                    # 연결할 Pod의 레이블 키-값 쌍
  template:                         # Deployment가 생성할 파드에 대한 템플릿
    metadata:                       # Pod에 적용할 메타데이터
      labels:                       # Pod 레이블 지정
        app: nginx                  # Pod의 레이블 키-값 쌍
    spec:                           # Pod의 실제 동작 방식과 구성 설정
      containers:                   # Pod 안에 포함될 컨테이너의 상세 설정
      - name: secloudit-container   # 컨테이너 이름
        image: nginx:latest         # 컨테이너 이미지
        ports:                      # 컨테이너 포트 상세 설정
        - containerPort: 80         # 컨테이너의 포트 번호
```

**CLI를 이용한 생성**

```bash
# kubectl create deployment {DEPLOYMENT_NAME} --image={IMAGE_NAME}:{VERSION} --port={PORT} --replicas={REPLICAS_NUMBER} --namespace {NAMESPACE_NAME}
$ kubectl create deployment secloudit-deployment --image=nginx:1.26 --port=80 --replicas=2 --namespace secloudit-namespace
```

- CLI를 통한 배포를 진행하고자 한다면, 이미지 정보를 반드시 기입해야 한다. 파드의 수(`--replicas`)를 적지 않으면 기본값인 1개로 만들어진다.
- 위 YAML로 이미 만들었다면 이름이 같아 거부되므로, 둘 중 하나만 실행한다.

**CLI를 이용한 조회**

```bash
# 목록 조회
# kubectl get deployment --namespace {NAMESPACE_NAME}
$ kubectl get deployment --namespace secloudit-namespace

# 상세 조회
# kubectl describe deployment {DEPLOYMENT_NAME} --namespace {NAMESPACE_NAME}
$ kubectl describe deployment secloudit-deployment --namespace secloudit-namespace
```


### 응용

앞선 replicaset 과의 차이점을 직접적으로 체감할 수 있는 기능인 **롤링 업데이트**가 어떻게 동작하는지 알아보자.

#### RollingUpdate

##### 방식

1. Deployment를 배포해준다. 앞에서 만든 `secloudit-deployment`는 이름이 같으므로 먼저 지운다.

```bash
$ kubectl delete deployment secloudit-deployment --namespace secloudit-namespace

# kubectl create deployment {DEPLOYMENT_NAME} --image={IMAGE_NAME}:{VERSION} --port={PORT} --replicas={REPLICAS_NUMBER} --namespace {NAMESPACE_NAME}
$ kubectl create deployment secloudit-deployment --image=nginx:1.14 --replicas=2 --port 80 --namespace secloudit-namespace
```

```console
ubuntu@mgr-cluster1:~$ kubectl create deploy mgr-deployment --image=nginx:1.14 --replicas 2 --port 80
Warning: would violate PodSecurity "restricted:v1.32": allowPrivilegeEscalation != false (container "nginx" must set securityContext.allowPrivilegeEscalation=false), unrestricted capabilities (container "nginx" must set securityContext.capabilities.drop=["ALL"]), runAsNonRoot != true (pod or container "nginx" must set securityContext.runAsNonRoot=true), seccompProfile (pod or container "nginx" must set securityContext.seccompProfile.type to "RuntimeDefault" or "Localhost")
deployment.apps/mgr-deployment created
```

2. 배포된 버전을 set 명령어를 통해서 수정해주면서, 기록한다.

```bash
# kubectl set image deployment {DEPLOYMENT_NAME} {CONTAINER_NAME}={IMAGE}:{NEW_VERSION} --record --namespace {NAMESPACE}
$ kubectl set image deployment secloudit-deployment nginx=nginx:1.15 --record --namespace secloudit-namespace
```

```console
ubuntu@mgr-cluster1:~$ kubectl set image deploy mgr-deployment nginx=nginx:1.15 --record
Flag --record has been deprecated, --record will be removed in the future
Warning: would violate PodSecurity "restricted:v1.32": allowPrivilegeEscalation != false (container "nginx" must set securityContext.allowPrivilegeEscalation=false), unrestricted capabilities (container "nginx" must set securityContext.capabilities.drop=["ALL"]), runAsNonRoot != true (pod or container "nginx" must set securityContext.runAsNonRoot=true), seccompProfile (pod or container "nginx" must set securityContext.seccompProfile.type to "RuntimeDefault" or "Localhost")
deployment.apps/mgr-deployment image updated
```

3. 변경된 작업이 정상적으로 완료되었는지 확인한다. (히스토리 조회)

```console
ubuntu@mgr-cluster1:~$ kubectl rollout history deploy mgr-deployment
deployment.apps/mgr-deployment
REVISION  CHANGE-CAUSE
1         <none>
2         kubectl set image deploy mgr-deployment nginx=nginx:1.15 --record=true
```

한 번 더 1.16으로 올리고 조회하면 이력이 하나 늘어난다.

```console
ubuntu@mgr-cluster1:~$ kubectl set image deploy mgr-deployment nginx=nginx:1.16 --record
Flag --record has been deprecated, --record will be removed in the future
Warning: would violate PodSecurity "restricted:v1.32": allowPrivilegeEscalation != false (container "nginx" must set securityContext.allowPrivilegeEscalation=false), unrestricted capabilities (container "nginx" must set securityContext.capabilities.drop=["ALL"]), runAsNonRoot != true (pod or container "nginx" must set securityContext.runAsNonRoot=true), seccompProfile (pod or container "nginx" must set securityContext.seccompProfile.type to "RuntimeDefault" or "Localhost")
deployment.apps/mgr-deployment image updated
ubuntu@mgr-cluster1:~$ kubectl rollout history deploy mgr-deployment
deployment.apps/mgr-deployment
REVISION  CHANGE-CAUSE
1         <none>
2         kubectl set image deploy mgr-deployment nginx=nginx:1.15 --record=true
3         kubectl set image deploy mgr-deployment nginx=nginx:1.16 --record=true
```

- 이미지 업데이트시 **--record** 옵션을 통해서 이력을 남겼기 때문에 롤링 업데이트 명령어가 기록된 것을 확인할 수 있다.

> 출력에 나오듯 `--record`는 없어질 예정인 옵션이다. 지금은 `kubernetes.io/change-cause` 애노테이션으로 변경 이유를 남기는 방법을 쓴다.

#### RollBack

- 기록되어 있는 이전 버전으로 돌아가도록 해줄 수 있다.

방법 1. 직전 버전으로 돌아가기.

```bash
# kubectl rollout undo deployment {DEPLOYMENT_NAME} --namespace {NAMESPACE_NAME}
$ kubectl rollout undo deployment secloudit-deployment --namespace secloudit-namespace
```

```console
ubuntu@mgr-cluster1:~$ kubectl rollout history deploy mgr-deployment
deployment.apps/mgr-deployment
REVISION  CHANGE-CAUSE
2         kubectl set image deploy mgr-deployment nginx=nginx:1.15 --record=true
3         kubectl set image deploy mgr-deployment nginx=nginx:1.16 --record=true
4         kubectl set image deploy mgr-deployment nginx=nginx:1.14 --record=true

ubuntu@mgr-cluster1:~$ kubectl rollout undo deploy mgr-deployment
Warning: would violate PodSecurity "restricted:v1.32": allowPrivilegeEscalation != false (container "nginx" must set securityContext.allowPrivilegeEscalation=false), unrestricted capabilities (container "nginx" must set securityContext.capabilities.drop=["ALL"]), runAsNonRoot != true (pod or container "nginx" must set securityContext.runAsNonRoot=true), seccompProfile (pod or container "nginx" must set securityContext.seccompProfile.type to "RuntimeDefault" or "Localhost")
deployment.apps/mgr-deployment rolled back
ubuntu@mgr-cluster1:~$ kubectl rollout history deploy mgr-deployment
deployment.apps/mgr-deployment
REVISION  CHANGE-CAUSE
2         kubectl set image deploy mgr-deployment nginx=nginx:1.15 --record=true
4         kubectl set image deploy mgr-deployment nginx=nginx:1.14 --record=true
5         kubectl set image deploy mgr-deployment nginx=nginx:1.16 --record=true
```

방법 2. 명시한 버전으로 돌아가기.

```bash
# kubectl rollout undo deployment {DEPLOYMENT_NAME} --to-revision {NUMBER} --namespace {NAMESPACE_NAME}
$ kubectl rollout undo deployment secloudit-deployment --to-revision 2 --namespace secloudit-namespace
```

```console
ubuntu@mgr-cluster1:~$ kubectl rollout history deploy mgr-deployment
deployment.apps/mgr-deployment
REVISION  CHANGE-CAUSE
2         kubectl set image deploy mgr-deployment nginx=nginx:1.15 --record=true
4         kubectl set image deploy mgr-deployment nginx=nginx:1.14 --record=true
5         kubectl set image deploy mgr-deployment nginx=nginx:1.16 --record=true

ubuntu@mgr-cluster1:~$ kubectl rollout undo deploy mgr-deployment --to-revision=2
Warning: would violate PodSecurity "restricted:v1.32": allowPrivilegeEscalation != false (container "nginx" must set securityContext.allowPrivilegeEscalation=false), unrestricted capabilities (container "nginx" must set securityContext.capabilities.drop=["ALL"]), runAsNonRoot != true (pod or container "nginx" must set securityContext.runAsNonRoot=true), seccompProfile (pod or container "nginx" must set securityContext.seccompProfile.type to "RuntimeDefault" or "Localhost")
deployment.apps/mgr-deployment rolled back
ubuntu@mgr-cluster1:~$ kubectl rollout history deploy mgr-deployment
deployment.apps/mgr-deployment
REVISION  CHANGE-CAUSE
4         kubectl set image deploy mgr-deployment nginx=nginx:1.14 --record=true
5         kubectl set image deploy mgr-deployment nginx=nginx:1.16 --record=true
6         kubectl set image deploy mgr-deployment nginx=nginx:1.15 --record=true
```

- 이처럼 현재상태의 revision 직전의 revision으로 돌아가며 새로운 현재상태의 revision을 기록할 수도 있고,
- 명시된 revision으로 돌아가며 새로운 현재상태의 revision을 기록할 수도 있다.

뒤의 편에서 같은 이름을 다시 쓰므로, 실습이 끝나면 지운다.

```bash
$ kubectl delete pod/secloudit-pod deployment/secloudit-deployment --namespace secloudit-namespace
```
