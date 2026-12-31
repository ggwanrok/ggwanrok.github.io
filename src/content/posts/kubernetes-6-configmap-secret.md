---
title: "Kubernetes Resource 관리 6 - ConfigMap, Secret"
date: 2025-12-10T00:48:10.842+09:00
series: cloud-native
description: "ConfigMap과 Secret으로 설정과 비밀번호를 이미지에서 분리하고, 환경변수와 볼륨으로 Pod에 넣는 방법."
---

데이터베이스 주소나 비밀번호를 이미지 안에 넣으면 값이 바뀔 때마다 이미지를 다시 만들어야 한다. 이미지를 내려받을 수 있는 사람은 비밀번호까지 볼 수 있다. 같은 이미지를 환경마다 다른 값으로 실행하려면 설정을 이미지 밖에 두고 파드에 넣어야 한다.

이 글에서는 일반 설정은 ConfigMap에, 비밀번호 같은 민감한 값은 Secret에 저장한다. 각각 환경변수로 하나씩 넣는 방법과 한 번에 넣는 방법을 실습하고, 마지막에는 볼륨으로 마운트해 파일로 넣는다. 실습은 [Kubernetes Resource 관리 1 - Node와 Namespace](/posts/kubernetes-1-node-namespace/)에서 만든 `secloudit-namespace`에서 진행한다.

## ConfigMap 만들기

ConfigMap에 저장한 설정은 파드를 실행할 때 컨테이너에 전달된다.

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

`data` 필드에 사용할 데이터를 key-value 형태로 적는다.

위 YAML을 배포하는 대신 CLI로 ConfigMap을 만들 수도 있다. 이름이 같으므로 둘 중 하나만 실행한다.

```bash
# kubectl create configmap {CONFIG_MAP_NAME} --from-literal={KEY}={VALUE} --namespace={NAMESPACE_NAME}
$ kubectl create configmap secloudit-configmap --from-literal=SECLOUDIT="Platform as a service!" --namespace=secloudit-namespace
```

내 클러스터에서는 이름을 `mgr-configmap`으로 바꿔 만들었다.

```console
ubuntu@mgr-cluster1:~$ kubectl create cm mgr-configmap --from-literal=SECLOUDIT="hello from configmap"
configmap/mgr-configmap created
```

만든 ConfigMap은 다음과 같이 조회한다.

```bash
# 목록 조회
# kubectl get configmap --namespace={NAMESPACE_NAME}
$ kubectl get configmap --namespace=secloudit-namespace

# 이름을 지정해서 조회
# kubectl get configmap {CONFIG_MAP_NAME} --namespace={NAMESPACE_NAME}
$ kubectl get configmap secloudit-configmap --namespace=secloudit-namespace
```

## ConfigMap을 환경변수로 넣기

### configMapKeyRef로 하나씩 가져오기

파드에서 ConfigMap의 key 하나를 지정해 환경변수로 가져온다.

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

내 클러스터에서는 `mgr-pod`라는 이름으로 배포했다.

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

파드의 로그를 조회하면 ConfigMap의 값이 출력된다.

```bash
# kubectl logs {POD_NAME} --namespace {NAMESPACE_NAME}
$ kubectl logs secloudit-pod --namespace secloudit-namespace
```

```console
ubuntu@mgr-cluster1:~$ kubectl logs -f mgr-pod
hello from configmap
hello from configmap
hello from configmap
```

### configMapRef로 한 번에 가져오기

앞의 방식은 특정 key-value만 가져오고, 이 방식은 ConfigMap에 등록된 모든 key-value를 가져온다.

이 글의 YAML 예제는 파드 이름이 모두 `secloudit-pod`다. 파드는 이미지 같은 몇 가지 필드만 고칠 수 있어 같은 이름으로 다시 적용하면 거부되므로, 다음 예제로 넘어갈 때마다 앞의 파드를 지운다. ConfigMap도 같은 이름으로 다시 만들기 위해 지운다.

```bash
$ kubectl delete pod secloudit-pod --namespace secloudit-namespace
$ kubectl delete configmap secloudit-configmap --namespace secloudit-namespace
```

key-value가 두 개인 ConfigMap을 CLI나 YAML로 만든다.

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

둘 중 하나로 ConfigMap을 만든 뒤, 파드에서 envFrom으로 가져온다.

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

envFrom으로 가져오면 ConfigMap의 key가 그대로 환경변수 이름이 된다. 따라서 `$( )` 안에는 ConfigMap에 실제로 존재하는 key(`SECLOUDIT`, `PaaS`)를 적어야 한다.

Pod에 접속해 환경변수를 확인하면 ConfigMap의 값이 들어 있다.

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

## Secret 만들기

비밀번호(Password), 인증 토큰(Auth Token), SSH Key처럼 민감한 정보를 저장하는 용도로 사용한다.

![Secret과 ConfigMap이 Pod에 전달되고 이 정보가 K8s API Server를 거쳐 etcd에 저장되는 구조, Secret 강조](./images/kubernetes-6-configmap-secret-2.svg)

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

- YAML을 배포하면 Secret이 클러스터(etcd)에 저장된다.
- YAML로 작성할 때 `data` 필드의 value는 base64로 인코딩해서 적어야 한다.

CLI로 만들 때는 value를 인코딩하지 않고 넣는다. 위 YAML과 이름이 같으므로 둘 중 하나만 실행한다.

```bash
# kubectl create secret generic {SECRET_NAME} --from-literal={KEY}={VALUE} --namespace={NAMESPACE_NAME}
$ kubectl create secret generic secloudit-secret --from-literal=SECLOUDIT="Platform as a service!" --namespace=secloudit-namespace
```

만든 Secret은 다음과 같이 조회한다.

```bash
# 목록 조회
# kubectl get secret --namespace={NAMESPACE_NAME}
$ kubectl get secret --namespace=secloudit-namespace

# 이름을 지정해서 조회
# kubectl get secret {SECRET_NAME} --namespace={NAMESPACE_NAME}
$ kubectl get secret secloudit-secret --namespace=secloudit-namespace
```

내 클러스터에서는 `mgr-secret`이라는 이름으로 만들었다.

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

describe로 조회해도 `data` 필드의 값은 나오지 않고 크기만 나온다. ConfigMap을 같은 방법으로 조회하면 값이 그대로 나온다.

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

## Secret을 환경변수로 넣기

Secret도 ConfigMap처럼 여러 방식으로 환경변수를 불러올 수 있다.

### secretKeyRef로 하나 가져오기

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

배포한 뒤 파드가 실행 중인지 조회한다.

```bash
# 목록 조회
# kubectl get pod --namespace={NAMESPACE_NAME}
$ kubectl get pod --namespace=secloudit-namespace

# 이름을 지정해서 조회
# kubectl get pod {POD_NAME} --namespace={NAMESPACE_NAME}
$ kubectl get pod secloudit-pod --namespace=secloudit-namespace
```

파드의 로그에 Secret의 값이 출력된다. 값이 들어왔는지 보는 예제이며, 실제 애플리케이션에서는 Secret 값을 로그에 남기지 않는다.

```console
ubuntu@mgr-cluster1:~$ kubectl logs -f mgr-scr-pod
sample-secret-value-for-pod
sample-secret-value-for-pod
sample-secret-value-for-pod
sample-secret-value-for-pod
```

파드에 접속해 환경변수를 조회해도 디코딩된 값이 나온다.

```console
ubuntu@mgr-cluster1:~$ kubectl exec -it mgr-scr-pod -- sh
/ # env
SECLOUDIT_ENV=sample-secret-value-for-pod
```

### secretKeyRef로 여러 개 가져오기

먼저 key-value가 여러 개인 Secret을 준비한다.

```yaml
apiVersion: v1
kind: Secret
metadata:
  name: secloudit-secret
  namespace: secloudit-namespace
type: Opaque
data:
  # sample-user
  SECLOUDIT: c2FtcGxlLXVzZXI=
  # sample-password-1234
  MOON: c2FtcGxlLXBhc3N3b3JkLTEyMzQ=
```

`env`에서 key마다 `secretKeyRef`를 적어 가져온다. 앞의 `secloudit-pod`를 지우고 배포한다.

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
    - name: MOON_ENV
      valueFrom:
        secretKeyRef:
          name: secloudit-secret
          key: MOON
    command: ["/bin/sh"]
    args: ["-c", "while true; do echo $(SECLOUDIT_ENV); echo $(MOON_ENV); echo ; sleep 10; done"]
```

### secretRef로 한 번에 가져오기

`envFrom`으로 Secret의 모든 key-value를 한 번에 가져온다. 여기서도 앞의 `secloudit-pod`를 지우고 배포한다.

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
    # env 대신 envFrom을 사용하여 시크릿 통째로 가져오기
    envFrom:
    - secretRef:
        name: secloudit-secret
    command: ["/bin/sh"]
    args: ["-c", "while true; do echo \"User: $(SECLOUDIT)\"; echo \"Password: $(MOON)\"; sleep 10; done"]
```

### ConfigMap과 Secret 함께 사용하기

한 컨테이너에 Secret의 값과 ConfigMap의 값을 각각 환경변수로 넣을 수도 있다.

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: secloudit-deployment
  namespace: secloudit-namespace
spec:
  replicas: 1
  selector:
    matchLabels:
      app: secloudit-app
  # 여기부터 Pod의 템플릿
  template:
    metadata:
      labels:
        app: secloudit-app
    spec:
      containers:
      - image: busybox
        name: secloudit-container
        env:
        # 1. 시크릿에서 가져오기
        - name: SECRET_ENV
          valueFrom:
            secretKeyRef:
              name: secloudit-secret
              key: SECLOUDIT
        # 2. 컨피그맵에서 가져오기
        - name: CONFIG_ENV
          valueFrom:
            configMapKeyRef:
              name: secloudit-configmap
              key: SECLOUDIT
        command: ["/bin/sh"]
        # ${VAR}는 컨테이너 안의 셸이 치환한다. (앞의 $(VAR)와 결과는 같다)
        args: ["-c", "while true; do echo Secret: ${SECRET_ENV}, Config: ${CONFIG_ENV}; sleep 10;done"]
```

## 볼륨으로 마운트해 파일로 넣기

직접 개발한 애플리케이션은 환경변수를 읽도록 만들면 된다. 하지만 Redis, Nginx, MySQL처럼 이미 만들어진 소프트웨어는 대부분 환경변수가 아니라 **설정 파일**을 읽는다. Secret이나 ConfigMap을 볼륨으로 마운트하면 그 내용이 컨테이너 안에 **파일**로 나타나므로, 이미지를 수정하지 않고 설정을 넣을 수 있다.

앞에서 만든 `secloudit-pod`와 `secloudit-secret`을 지우고, 처음과 같은 값으로 secret을 다시 만든다. 마지막 명령 대신 Secret 만들기 절의 첫 YAML을 배포해도 된다.

```bash
$ kubectl delete pod secloudit-pod --namespace secloudit-namespace
$ kubectl delete secret secloudit-secret --namespace secloudit-namespace

# kubectl create secret generic {SECRET_NAME} --from-literal={KEY}={VALUE} --namespace={NAMESPACE_NAME}
$ kubectl create secret generic secloudit-secret --from-literal=SECLOUDIT="Platform as a service!" --namespace=secloudit-namespace
```

그 secret을 볼륨으로 마운트하는 파드를 배포한다. redis가 `/secrets`를 설정으로 읽지는 않으므로, 파일로 들어오는지만 확인한다.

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

`kubectl exec -it secloudit-pod --namespace secloudit-namespace -- sh`로 접속해 마운트한 경로를 연다.

```console
# cd /secrets
# ls
SECLOUDIT
# cat SECLOUDIT
Platform as a service!#
```

Secret의 key가 파일 이름, value가 파일 내용이 된다. 파일에는 base64가 디코딩된 원래 값이 들어간다.

Secret이나 ConfigMap을 고치면 볼륨으로 마운트한 파일은 잠시 뒤 새 값으로 바뀐다. 환경변수로 넣은 값과 `subPath`로 마운트한 파일은 파드를 다시 만들어야 바뀐다.

## 실습 리소스 지우기

[Kubernetes Resource 관리 8 - NetworkPolicy, RBAC](/posts/kubernetes-8-networkpolicy-rbac/)에서 같은 이름을 다시 쓰므로, 만든 리소스를 모두 지운다.

```bash
$ kubectl delete pod/secloudit-pod secret/secloudit-secret configmap/secloudit-configmap deployment/secloudit-deployment --namespace secloudit-namespace
```

## 정리

- 공개되어도 되는 설정은 ConfigMap에, 비밀번호와 토큰은 Secret에 둔다. Secret에 넣었다고 안전해지는 것은 아니므로 조회할 수 있는 사람부터 제한한다.
- 일부 값만 쓰거나 환경변수의 이름을 바꾸려면 key를 지정해 가져오고, 저장한 key를 모두 그대로 쓰려면 한 번에 가져온다.
- 설정 파일을 읽는 소프트웨어이거나 파드를 다시 만들지 않고 값을 바꿔야 하면 볼륨으로 마운트한다. 그 밖에는 환경변수로 충분하다.
- 값을 고쳤는데 파드에 반영되지 않으면 환경변수나 `subPath`로 넣은 값인지 먼저 확인한다.

다음 글 [Kubernetes Resource 관리 7 - Job, CronJob](/posts/kubernetes-7-job-cronjob/)에서는 한 번 실행하고 끝나는 작업과 정해진 시각마다 반복하는 작업을 실행하는 방법을 다룬다.
