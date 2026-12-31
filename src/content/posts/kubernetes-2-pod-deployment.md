---
title: "Kubernetes Resource 관리 2 - Pod, ReplicaSet, Deployment"
date: 2025-12-09T00:14:49.510+09:00
series: cloud-native
description: "Pod, ReplicaSet, Deployment를 차례로 만들며 맡는 일을 비교하고, 파드 수 조절과 롤링 업데이트, 되돌리기를 실습하는 방법."
---

파드를 직접 만들면 애플리케이션은 실행되지만, 그 파드가 삭제되었을 때 다시 만들어 주는 것이 없다. 파드를 여러 개로 늘리거나 이미지를 새 버전으로 바꾸는 일도 하나씩 직접 해야 한다.

이 글에서는 Pod, ReplicaSet, Deployment를 차례로 만들며 각 리소스가 어디까지 대신해 주는지 확인한다. ReplicaSet의 파드 수를 바꾸고, Deployment로 이미지를 업데이트한 뒤 이전 버전으로 되돌린다. 실습은 [Kubernetes Resource 관리 1 - Node와 Namespace](/posts/kubernetes-1-node-namespace/)에서 만든 `secloudit-namespace`에서 진행한다.

## Pod 만들기

### 파드 하나 배포하기

Pod는 쿠버네티스에서 배포하는 가장 기본적인 단위로, 1개 이상의 컨테이너를 묶은 것이다.

![Pod 하나 안에 Container 두 개가 들어 있는 구조](./images/kubernetes-2-pod-deployment-1.svg)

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


### 파드에 명령과 환경변수 넣기

파드에 명령을 넣어 로그로 출력되게 한다. 아래 파드는 앞에서 만든 파드와 이름이 같다. 파드는 이미지 같은 몇 가지 필드만 고칠 수 있어 그대로 적용하면 거부되므로, 앞의 파드를 먼저 지운다.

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

배포한 뒤 로그를 조회하면 환경변수의 값 `Platform as a service!`가 10초마다 반복해서 나온다.

```console
# kubectl logs {POD_NAME} --namespace {NAMESPACE_NAME}
$ kubectl logs secloudit-pod --namespace secloudit-namespace
Platform as a service!
Platform as a service!
Platform as a service!
Platform as a service!
```

### 컨테이너 여러 개 띄우기

파드 하나에 여러 컨테이너를 띄울 수도 있다. 이번에도 같은 명령으로 앞의 `secloudit-pod`를 지우고 배포한다.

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


## ReplicaSet으로 파드 수 유지하기

### ReplicaSet 만들기

파드를 직접 만들면 삭제되었을 때 다시 만들어지지 않는다. ReplicaSet으로 만들면 정해 둔 수가 유지된다.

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

### 파드 수 바꾸기

scale 명령은 다른 리소스에도 쓸 수 있다. 여기서는 레플리카셋의 파드 수를 바꾼다.

```bash
# kubectl scale replicaset {REPLICA_SET_NAME} --replicas {NUMBER} --namespace {NAMESPACE_NAME}
$ kubectl scale replicaset secloudit-replicaset --replicas 5 --namespace secloudit-namespace
```

다음 레플리카셋을 배포한 뒤 파드를 3개에서 6개로 늘린다.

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

**scale** 명령을 실행하자 새 파드 세 개가 만들어졌다.

확인이 끝나면 레플리카셋을 지운다. 뒤의 Deployment 예제가 같은 `app: nginx` 라벨을 쓰는데, 라벨이 맞고 소유자가 없는 레플리카셋이 남아 있으면 Deployment가 자기 것으로 가져가기 때문이다.

```bash
$ kubectl delete replicaset secloudit-replicaset --namespace secloudit-namespace
$ kubectl delete replicaset mgr-replicaset
```

## Deployment로 배포하기

### ReplicaSet과의 차이

레플리카셋만 배포하면 파드의 수는 유지되지만, 템플릿의 이미지를 바꿔도 이미 떠 있는 파드는 교체되지 않는다. 그래서 보통은 디플로이먼트를 배포하고, 레플리카셋은 디플로이먼트가 만들어 관리하게 한다.

| 기능 | ReplicaSet | Deployment |
|---|---|---|
| 주요 역할 | 파드의 수를 관리 | ReplicaSet을 생성 및 관리, 고급 배포 기능 제공 |
| 롤링 업데이트 | 지원하지 않음 | 지원 (중단 없는 애플리케이션 업데이트) |
| 이전 버전으로 되돌리기 | 지원하지 않음 | 지원 |

### Deployment 만들기

Deployment를 만들면 그 아래에 ReplicaSet과 파드가 함께 만들어진다.

![Deployment가 ReplicaSet 두 개를 관리하고 각 ReplicaSet이 Pod 세 개를 관리하며 Pod마다 Container 두 개와 Volume이 있는 구조](./images/kubernetes-2-pod-deployment-3.svg)

- ReplicaSet의 상위 개념으로, Pod와 ReplicaSet에 대한 배포를 관리한다.
- Pod와 ReplicaSet에 대한 선언적 업데이트를 제공한다.
- 위 그림처럼 ReplicaSet이 둘 이상이 되는 것은 이미지를 바꿨을 때다. 새 ReplicaSet의 파드를 늘리면서 이전 ReplicaSet의 파드를 줄이고, 교체가 끝나면 이전 ReplicaSet은 파드 0개로 남아 되돌릴 때 쓰인다.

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

- CLI로 배포할 때는 이미지 정보를 반드시 적어야 한다. 파드의 수(`--replicas`)를 적지 않으면 기본값인 1개로 만들어진다.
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

## 새 버전으로 업데이트하기

레플리카셋에는 없는 **롤링 업데이트**를 실행한다. 먼저 업데이트할 Deployment를 배포한다. 앞에서 만든 `secloudit-deployment`는 이름이 같으므로 먼저 지운다.

```bash
$ kubectl delete deployment secloudit-deployment --namespace secloudit-namespace

# kubectl create deployment {DEPLOYMENT_NAME} --image={IMAGE_NAME}:{VERSION} --port={PORT} --replicas={REPLICAS_NUMBER} --namespace {NAMESPACE_NAME}
$ kubectl create deployment secloudit-deployment --image=nginx:1.14 --replicas=2 --port 80 --namespace secloudit-namespace
```

다음은 이름을 `mgr-deployment`로 한 예다.

```console
ubuntu@mgr-cluster1:~$ kubectl create deploy mgr-deployment --image=nginx:1.14 --replicas 2 --port 80
Warning: would violate PodSecurity "restricted:v1.32": allowPrivilegeEscalation != false (container "nginx" must set securityContext.allowPrivilegeEscalation=false), unrestricted capabilities (container "nginx" must set securityContext.capabilities.drop=["ALL"]), runAsNonRoot != true (pod or container "nginx" must set securityContext.runAsNonRoot=true), seccompProfile (pod or container "nginx" must set securityContext.seccompProfile.type to "RuntimeDefault" or "Localhost")
deployment.apps/mgr-deployment created
```

set 명령으로 이미지 버전을 바꾸고 이력을 남긴다.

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

이력을 조회해 변경이 반영됐는지 확인한다.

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

**--record** 옵션을 붙였으므로 `CHANGE-CAUSE`에 업데이트 명령이 기록됐다.

> 출력에 나오듯 `--record`는 없어질 예정인 옵션이다. 지금은 `kubernetes.io/change-cause` 애노테이션으로 변경 이유를 남기는 방법을 쓴다. `kubectl annotate deployment secloudit-deployment kubernetes.io/change-cause="nginx 1.15로 업데이트" --overwrite --namespace secloudit-namespace`처럼 업데이트한 뒤에 적는다.

## 이전 버전으로 되돌리기

업데이트한 버전에 문제가 있으면 이력에 기록된 이전 버전으로 되돌린다.

### 직전 버전으로 되돌리기

버전을 적지 않으면 바로 앞의 버전으로 돌아간다.

```bash
# kubectl rollout undo deployment {DEPLOYMENT_NAME} --namespace {NAMESPACE_NAME}
$ kubectl rollout undo deployment secloudit-deployment --namespace secloudit-namespace
```

아래는 1.16으로 올린 뒤 이미지를 1.14로 한 번 더 바꾼 상태에서 실행한 결과다.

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

### 버전을 지정해 되돌리기

`--to-revision`에 이력의 번호를 적으면 그 버전으로 돌아간다.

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

### 되돌린 뒤의 이력

두 방법 모두 되돌린 상태가 새로운 revision으로 기록된다. 이때 돌아갈 revision의 ReplicaSet을 다시 쓰면서 번호만 새로 매기므로 원래 번호는 이력에서 사라진다. 처음 배포한 1.14로 이미지를 다시 바꿨을 때 1번이 없어지고 4번이 생긴 것도 같은 이유다.

## 실습 리소스 지우기

[Kubernetes Resource 관리 3 - Service와 Ingress](/posts/kubernetes-3-service-ingress/)에서 같은 이름을 다시 쓰므로, 남은 파드와 Deployment를 지운다.

```bash
$ kubectl delete pod/secloudit-pod deployment/secloudit-deployment --namespace secloudit-namespace
```

## 정리

- 명령이나 이미지를 한 번 시험해 볼 때는 파드를 직접 만들어도 된다. 계속 실행할 애플리케이션은 Deployment로 배포하고, ReplicaSet은 직접 만들지 않는다.
- 부하에 맞춰 파드 수만 조절할 때는 scale로 충분하고, 실행할 내용이 바뀔 때는 새 이미지로 업데이트한다.
- 되돌리기 전에 `kubectl rollout history`로 이력을 먼저 조회한다. 되돌릴 때마다 번호가 바뀌므로 전에 본 번호를 그대로 쓰지 않는다.
- 이력만 보고 돌아갈 버전을 고를 수 있도록 업데이트할 때마다 변경 이유를 남겨 둔다.

다음 글 [Kubernetes Resource 관리 3 - Service와 Ingress](/posts/kubernetes-3-service-ingress/)에서는 이렇게 배포한 파드에 클러스터 안팎에서 접속하는 방법을 다룬다.
