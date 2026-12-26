---
title: "Kubernetes Resource 관리 6 - ConfigMap, Secret"
date: 2025-12-10T00:48:10.842+09:00
series: cloud-native
description: "ConfigMap과 Secret을 만들어 환경변수와 볼륨으로 Pod에 넣는 방법, base64가 암호화가 아닌 이유까지 정리하기."
---

## ConfigMap

![Secret과 ConfigMap이 Pod에 전달되고 이 정보가 K8s API Server를 거쳐 etcd에 저장되는 구조, ConfigMap 강조](./images/kubernetes-6-configmap-secret-1.svg)

- 컨테이너에 필요한 환경설정을 컨테이너와 분리해서 제공하는 기능이다.
- 데이터베이스 주소, 포트 번호, 환경 변수 값 같은 설정 정보를 저장한다.

```yaml
apiVersion: v1
kind: ConfigMap
metadata:
  name: secloudit-configmap
  namespace: secloudit-namespace
data:
  SECLOUDIT: "Platform as a service!"
```
- data 필드 내부에 key-value pair형태로 사용할 데이터를 지정할 수 있다.

```bash
# kubectl create configmap {CONFIG_MAP_NAME} --from-literal={KEY}={VALUE} --namespace={NAMESPACE_NAME}
$ kubectl create configmap secloudit-configmap --from-literal=SECLOUDIT="Platform as a service!" --namespace=secloudit-namespace
```

- 위 YAML을 배포하는 대신 이런 방식으로 cli를 활용한 ConfigMap을 만들 수도 있다. 이름이 같으므로 둘 중 하나만 실행한다.

### configMapKeyRef를 사용한 방식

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
    - name: SECLOUDIT_ENV
      valueFrom:
        configMapKeyRef:
          name: secloudit-configmap
          key: SECLOUDIT
    command: ["/bin/sh"]
    args: ["-c", "while true; do echo $(SECLOUDIT_ENV); sleep 10;done"]
```
- 만들어진 configmap은 위와 같은 방식으로 사용될 수 있다.

```bash
# 목록 조회
# kubectl get configmap --namespace={NAMESPACE_NAME}
$ kubectl get configmap --namespace=secloudit-namespace

# 이름을 지정해서 조회
# kubectl get configmap {CONFIG_MAP_NAME} --namespace={NAMESPACE_NAME}
$ kubectl get configmap secloudit-configmap --namespace=secloudit-namespace
```

- 만들어진 configmap은 이런 방식으로 조회할 수 있다.

```bash
# kubectl logs {POD_NAME} --namespace {NAMESPACE_NAME}
$ kubectl logs secloudit-pod --namespace secloudit-namespace
```

- 해당 작업이 수행된 pod에 대해서는 이처럼 로그를 확인할 수 있다.

1. configmap 만들기.

```console
ubuntu@mgr-cluster1:~$ kubectl create cm mgr-configmap --from-literal=SECLOUDIT="hello from configmap"
configmap/mgr-configmap created
```

2. 파드 배포에 해당 정보 사용하기.

```console
ubuntu@mgr-cluster1:~$ vim 243p.yaml
ubuntu@mgr-cluster1:~$ kubectl apply -f 243.yaml
error: the path "243.yaml" does not exist
ubuntu@mgr-cluster1:~$ kubectl apply -f 243p.yaml
Warning: would violate PodSecurity "restricted:v1.32": allowPrivilegeEscalation != false (container "mgr-container" must set securityContext.allowPrivilegeEscalation=false), unrestricted capabilities (container "mgr-container" must set securityContext.capabilities.drop=["ALL"]), runAsNonRoot != true (pod or container "mgr-container" must set securityContext.runAsNonRoot=true), seccompProfile (pod or container "mgr-container" must set securityContext.seccompProfile.type to "RuntimeDefault" or "Localhost")
pod/mgr-pod created
ubuntu@mgr-cluster1:~$ kubectl get pods
NAME                                              READY   STATUS    RESTARTS   AGE
mgr-deployment-775db8677f-h2h9v                   1/1     Running   0          14m
mgr-deployment-775db8677f-v998s                   1/1     Running   0          14m
mgr-pod                                           1/1     Running   0          8s
mgr-replicaset-2lwb6                              1/1     Running   0          48m
mgr-replicaset-hrdv9                              1/1     Running   0          56m
mgr-replicaset-k5dlb                              1/1     Running   0          48m
mgr-replicaset-wdn2g                              1/1     Running   0          56m
mgr-replicaset-xjrc8                              1/1     Running   0          48m
mgr-replicaset-zxr75                              1/1     Running   0          56m
nfs-subdir-external-provisioner-76c99446d-fkhv8   0/1     Error     7          35d
nfs-subdir-external-provisioner-76c99446d-n8h8w   1/1     Running   9          34d
spring-music-deployment-655d5b4bd4-27hw5          1/1     Running   4          28d
spring-music-deployment-655d5b4bd4-ddmb6          1/1     Running   2          14d
spring-music-deployment-655d5b4bd4-x72wr          0/1     Error     0          28d
...
```

3. 파드 로그조회로 확인하기.

```console
ubuntu@mgr-cluster1:~$ kubectl logs -f mgr-pod
hello from configmap
hello from configmap
hello from configmap
```

### configMapRef를 사용한 방식

앞선 방식에서는 특정 key-value값만 가져오는 방식이다. 지금 방식은 ConfigMap에 등록된 모든 key-value를 가져오게 된다.

이 글의 YAML 예제는 파드 이름이 모두 `secloudit-pod`다. 파드는 이미지 같은 몇 가지 필드만 고칠 수 있어 같은 이름으로 다시 적용하면 거부되므로, 다음 예제로 넘어갈 때마다 앞의 파드를 지운다. ConfigMap도 같은 이름으로 다시 만들기 위해 지운다.

```bash
$ kubectl delete pod secloudit-pod --namespace secloudit-namespace
$ kubectl delete configmap secloudit-configmap --namespace secloudit-namespace
```

```bash
# kubectl create configmap {CONFIG_MAP_NAME} --from-literal={KEY}={VALUE} --namespace={NAMESPACE_NAME}
$ kubectl create configmap secloudit-configmap --from-literal=SECLOUDIT="Platform as a service!" --from-literal=PaaS="Secloudit" --namespace=secloudit-namespace
```

```yaml
apiVersion: v1
kind: ConfigMap
metadata:
  name: secloudit-configmap
  namespace: secloudit-namespace
data:
  SECLOUDIT: "Platform as a service!"
  PaaS: "Secloudit"
```
- 위의 두가지 방식 중 하나로 configmap을 구성해준 뒤,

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
    envFrom:
    - configMapRef:
        name: secloudit-configmap
    command: ["/bin/sh"]
    args: ["-c", "while true; do echo $(SECLOUDIT) $(PaaS); sleep 10;done"]
```
- 자유롭게 사용할 수 있다.
  - envFrom으로 가져오면 ConfigMap의 key가 그대로 환경변수 이름이 된다.
  - 따라서 `$( )` 안에는 ConfigMap에 실제로 존재하는 key(`SECLOUDIT`, `PaaS`)를 적어야 한다.

Pod에 접속해 환경변수를 확인하면 ConfigMap의 값이 잘 들어온 것을 볼 수 있다.

```console
$ kubectl exec -it secloudit-pod --namespace secloudit-namespace -- sh
/ # env
...
SECLOUDIT=Platform as a service!
...
PaaS=Secloudit
...
```

> **`$(VAR)` 와 `${VAR}` 의 차이**
>
> command / args 안의 `$(VAR)`는 쿠버네티스가 컨테이너를 시작하기 전에 환경변수 값으로 바꿔 넣는 문법이다.
> `${VAR}`는 컨테이너 안의 셸이 실행 시점에 바꿔 넣는 문법이다.
> 이 글의 예제에서는 둘 다 같은 결과를 낸다.
>
> 다만 `$(VAR)`에 정의되지 않은 이름을 적으면 쿠버네티스가 치환하지 않고 그대로 넘기고,
> 셸은 이를 "VAR라는 명령을 실행하라"는 뜻으로 해석해서 `not found` 에러가 난다.

## Secret

![Secret과 ConfigMap이 Pod에 전달되고 이 정보가 K8s API Server를 거쳐 etcd에 저장되는 구조, Secret 강조](./images/kubernetes-6-configmap-secret-2.svg)

- 비밀번호(Password), 인증 토큰(Auth Token), SSH Key처럼 민감한 정보를 저장하는 용도로 사용한다.

```yaml
apiVersion: v1
kind: Secret
metadata:
  name: secloudit-secret
  namespace: secloudit-namespace
type: Opaque
data:
  SECLOUDIT: UGxhdGZvcm0gYXMgYSBzZXJ2aWNlIQ==
```
- 위와 같은 yaml 파일을 배포하면 해당 시크릿 정보가 클러스터(etcd)에 저장된다.
- secret 리소스의 yaml 파일을 작성할 때, data 필드의 value값은 base64로 인코딩된 정보를 기입해야함을 잊지말자.

```bash
# kubectl create secret generic {SECRET_NAME} --from-literal={KEY}={VALUE} --namespace={NAMESPACE_NAME}
$ kubectl create secret generic secloudit-secret --from-literal=SECLOUDIT="Platform as a service!" --namespace=secloudit-namespace
```

- cli 방식으로도 secret 정보를 저장해둘 수 있는데, 이 때에는 value값을 인코딩하지 않고 넣어야 한다. 위 YAML과 이름이 같으므로 둘 중 하나만 실행한다.

```console
ubuntu@mgr-cluster1:~$ kubectl create secret generic mgr-secret --from-literal=SECLOUDIT="sample-secret-value-for-pod"
secret/mgr-secret created
ubuntu@mgr-cluster1:~$ kubectl describe secret mgr-secret
Name:         mgr-secret
Namespace:    default
Labels:       <none>
Annotations:  <none>

Type:  Opaque

Data
====
SECLOUDIT:  27 bytes
```

- configmap과는 다르게, describe로 조회했을 때 data 필드의 값이 직접 표시되지 않는 것을 볼 수 있다.

```console
ubuntu@mgr-cluster1:~$ kubectl describe cm mgr-configmap
Name:         mgr-configmap
Namespace:    default
Labels:       <none>
Annotations:  <none>

Data
====
SECLOUDIT:
----
hello from configmap


BinaryData
====

Events:  <none>
```

- 컨피그맵 정보는 그대로 노출된다는 것에서의 차이를 확인할 수 있다.

> **base64는 암호화가 아니다**
>
> base64는 값을 다른 형태로 바꿔 적는 인코딩일 뿐이라서, 누구나 원래 값으로 되돌릴 수 있다.
> ```console
> $ echo 'UGxhdGZvcm0gYXMgYSBzZXJ2aWNlIQ==' | base64 -d
> Platform as a service!
> ```
> `kubectl get secret -o yaml`로 조회하면 base64 값이 그대로 보이고, 위처럼 바로 디코딩할 수 있다.
>
> 즉 Secret이 값을 숨겨주는 것이 아니다.
> Secret을 조회할 수 있는 권한을 RBAC으로 제한하고, etcd에 저장할 때 암호화하도록 설정하는 것이 실제 보호 수단이다.
> 같은 이유로 Secret yaml 파일을 Git 저장소나 블로그에 그대로 올리면 값이 공개된 것과 같다.

만든 secret은 아래와 같이 파드에서 사용한다. 앞의 `secloudit-pod`를 지우고 배포한다.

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
    - name: SECLOUDIT_ENV
      valueFrom:
        secretKeyRef:
          name: secloudit-secret
          key: SECLOUDIT
    command: ["/bin/sh"]
    args: ["-c", "while true; do echo $(SECLOUDIT_ENV); sleep 10;done"]
```

```bash
# 목록 조회
# kubectl get pod --namespace={NAMESPACE_NAME}
$ kubectl get pod --namespace=secloudit-namespace

# 이름을 지정해서 조회
# kubectl get pod {POD_NAME} --namespace={NAMESPACE_NAME}
$ kubectl get pod secloudit-pod --namespace=secloudit-namespace
```

- 이후 이런 형태로 해당 시크릿정보를 불러와서 사용할 수 있다.

```console
ubuntu@mgr-cluster1:~$ kubectl logs -f mgr-scr-pod
sample-secret-value-for-pod
sample-secret-value-for-pod
sample-secret-value-for-pod
sample-secret-value-for-pod
```

- 해당 시크릿 정보를 통해 배포된 파드의 로그를 통해서 secret 정보가 정상적으로 사용됨을 알 수 있다.

```console
ubuntu@mgr-cluster1:~$ kubectl exec -it mgr-scr-pod -- sh
/ # env
SECLOUDIT_ENV=sample-secret-value-for-pod
```

- 또한 해당 파드에 직접 접근하여 환경변수로 secret 정보가 디코딩 된 상태로 잘 불러와졌음을 알 수 있다.

> secret 또한 configmap과 같이 여러방식으로 환경변수를 불러올 수 있다.
>
> **실제 사용 방식**
>
> - **여러 key-value 형태의 시크릿을 준비한다.**
>
> ```yaml
> apiVersion: v1
> kind: Secret
> metadata:
>   name: secloudit-secret
>   namespace: secloudit-namespace
> type: Opaque
> data:
>   # sample-user
>   SECLOUDIT: c2FtcGxlLXVzZXI=
>   # sample-password-1234
>   MOON: c2FtcGxlLXBhc3N3b3JkLTEyMzQ=
> ```
>
> - **방법 1. env 환경에서 여러 secret 정보를 사용하고자 할 때.** 앞의 `secloudit-pod`를 지우고 배포한다.
>
> ```yaml
> apiVersion: v1
> kind: Pod
> metadata:
>   name: secloudit-pod
>   namespace: secloudit-namespace
> spec:
>   containers:
>   - image: busybox
>     name: secloudit-container
>     env:
>     - name: SECLOUDIT_ENV
>       valueFrom:
>         secretKeyRef:
>           name: secloudit-secret
>           key: SECLOUDIT
>     - name: MOON_ENV
>       valueFrom:
>         secretKeyRef:
>           name: secloudit-secret
>           key: MOON
>     command: ["/bin/sh"]
>     args: ["-c", "while true; do echo $(SECLOUDIT_ENV); echo $(MOON_ENV); echo ; sleep 10; done"]
> ```
>
> - **방법 2. envFrom 환경에서 환경변수 정보를 한번에 가져와서 사용할 때.** 여기서도 앞의 `secloudit-pod`를 지우고 배포한다.
>
> ```yaml
> apiVersion: v1
> kind: Pod
> metadata:
>   name: secloudit-pod
>   namespace: secloudit-namespace
> spec:
>   containers:
>   - image: busybox
>     name: secloudit-container
>     # env 대신 envFrom을 사용하여 시크릿 통째로 가져오기
>     envFrom:
>     - secretRef:
>         name: secloudit-secret
>     command: ["/bin/sh"]
>     args: ["-c", "while true; do echo \"User: $(SECLOUDIT)\"; echo \"Password: $(MOON)\"; echo \"이런 형태로 의도한 그대로 텍스트를 출력하도록 한다.\"; sleep 10; done"]
> ```
>
> - **ConfigMap 과 Secret 모두 사용하는 방법**
>
> ```yaml
> apiVersion: apps/v1
> kind: Deployment
> metadata:
>   name: secloudit-deployment
>   namespace: secloudit-namespace
> spec:
>   replicas: 1
>   selector:
>     matchLabels:
>       app: secloudit-app
>   # [여기서부터 Pod의 스펙이 들어갑니다]
>   template:
>     metadata:
>       labels:
>         app: secloudit-app
>     spec:
>       containers:
>       - image: busybox
>         name: secloudit-container
>         env:
>         # 1. 시크릿에서 가져오기
>         - name: SECRET_ENV
>           valueFrom:
>             secretKeyRef:
>               name: secloudit-secret
>               key: SECLOUDIT
>         # 2. 컨피그맵에서 가져오기
>         - name: CONFIG_ENV
>           valueFrom:
>             configMapKeyRef:
>               name: secloudit-configmap
>               key: SECLOUDIT
>         command: ["/bin/sh"]
>         # ${VAR}는 컨테이너 안의 셸이 치환한다. (앞의 $(VAR)와 결과는 같다)
>         args: ["-c", "while true; do echo Secret: ${SECRET_ENV}, Config: ${CONFIG_ENV}; sleep 10;done"]
> ```

### 응용

직접 개발한 어플리케이션이라면 환경변수를 읽도록 만들면 되니 여기서 멈춰도 된다. 하지만 Redis, Nginx, MySQL처럼 **이미 만들어진 소프트웨어**를 그대로 가져다 쓰는 경우가 많다. 이런 소프트웨어는 대부분 환경변수가 아니라 **설정 파일**을 읽도록 만들어져 있다. 이때 Secret이나 ConfigMap을 볼륨으로 마운트하면, 그 내용이 컨테이너 안에 **파일**로 나타난다.

소프트웨어는 평소처럼 지정된 경로의 파일을 읽기만 하면 되므로, **사용하는 이미지를 수정하지 않고** 설정을 끼워넣을 수 있게 된다.

#### 방법

앞에서 만든 `secloudit-pod`와 `secloudit-secret`을 지우고, 처음과 같은 값으로 secret을 다시 만든다. 아래 명령과 YAML은 이름이 같으므로 둘 중 하나만 실행한다.

```bash
$ kubectl delete pod secloudit-pod --namespace secloudit-namespace
$ kubectl delete secret secloudit-secret --namespace secloudit-namespace

# kubectl create secret generic {SECRET_NAME} --from-literal={KEY}={VALUE} --namespace={NAMESPACE_NAME}
$ kubectl create secret generic secloudit-secret --from-literal=SECLOUDIT="Platform as a service!" --namespace=secloudit-namespace
```

```yaml
apiVersion: v1
kind: Secret
metadata:
  name: secloudit-secret
  namespace: secloudit-namespace
type: Opaque
data:
  SECLOUDIT: UGxhdGZvcm0gYXMgYSBzZXJ2aWNlIQ==
```
- 앞선 방식과 다를 바 없는 secret을 준비한다.

> ```bash
> # 목록 조회
> # kubectl get secret --namespace={NAMESPACE_NAME}
> $ kubectl get secret --namespace=secloudit-namespace
>
> # 이름을 지정해서 조회
> # kubectl get secret {SECRET_NAME} --namespace={NAMESPACE_NAME}
> $ kubectl get secret secloudit-secret --namespace=secloudit-namespace
> ```

```yaml
apiVersion: v1
kind: Pod
metadata:
  name: secloudit-pod
  namespace: secloudit-namespace
spec:
  containers:
  - image: redis
    name: secloudit-container
    volumeMounts:
    - name: secloudit-volume
      mountPath: "/secrets"
      readOnly: true
  volumes:
  - name: secloudit-volume
    secret:
      secretName: secloudit-secret
```

- volumes 필드에서 볼륨의 이름과, 그 볼륨의 내용으로 사용할 secret을 지정한다.
- volumeMounts 필드에서 그 볼륨을 컨테이너 안의 어느 경로에 붙일지, 읽기 전용으로 할지 등을 지정한다.

```console
# cd /secrets
# ls
SECLOUDIT
# cat SECLOUDIT
Platform as a service!#
```

- 설정한 secret의 key값을 파일명으로 하고, value값을 파일내용으로 하도록 위와 같이 설정되는 결과를 확인할 수 있다.
  - 파일 내용은 base64가 디코딩된 원래 값으로 들어간다.

뒤의 편에서 같은 이름을 다시 쓰므로, 실습이 끝나면 지운다.

```bash
$ kubectl delete pod/secloudit-pod secret/secloudit-secret configmap/secloudit-configmap deployment/secloudit-deployment --namespace secloudit-namespace
```
