---
title: "Kubernetes Resource 관리 8 - NetworkPolicy, RBAC"
date: 2025-12-17T17:22:55.469+09:00
series: cloud-native
description: "NetworkPolicy로 네임스페이스 사이의 통신을 제한하고, RBAC으로 서비스어카운트와 유저에 필요한 권한만 부여하는 방법."
---

네임스페이스를 나눠도 파드끼리는 기본적으로 통신할 수 있어, 개발용 네임스페이스의 파드가 운영 중인 파드에 그대로 요청을 보낼 수 있다. 여러 사람이 관리자 계정 하나를 함께 쓰면 누구나 클러스터의 모든 리소스를 바꾸거나 지울 수 있다.

이 글에서는 NetworkPolicy로 파드에 들어오는 통신을 제한하고, RBAC으로 쿠버네티스 API를 쓸 수 있는 대상과 범위를 정한다. 서비스어카운트에 클러스터 권한과 네임스페이스 권한을 차례로 부여하고, 인증서로 만든 User에 권한을 준 뒤, 파드가 쓸 토큰을 직접 준비하는 방법까지 다룬다. 실습은 `default`와 [Kubernetes Resource 관리 1 - Node와 Namespace](/posts/kubernetes-1-node-namespace/)에서 만든 `secloudit-namespace`에서 진행한다.

## NetworkPolicy로 통신 제한하기

### 정책 작성하기

**네트워크 폴리시**는 클러스터 안에서 파드 사이의 트래픽을 제어하는 방화벽 역할의 리소스다. 네임스페이스 단위로 만들어 파드에 적용하며, 라벨, IP 주소, 포트 등을 기준으로 허용할 통신을 정한다. 정책이 적용된 파드는 정책에 적힌 방향(Ingress, Egress)에서 허용한 통신만 주고받고 나머지는 차단한다. 정책이 적용되지 않은 파드는 모든 통신이 허용된다. 정책은 네트워크 플러그인(CNI)이 적용하므로, NetworkPolicy를 지원하지 않는 플러그인에서는 만들어도 효과가 없다.

![np-test-1 네임스페이스에서 나온 트래픽이 NetworkPolicy를 거쳐 np-test-2 네임스페이스로 들어가고, 각 네임스페이스 안에서는 Service가 Pod로 연결되는 구조](./images/kubernetes-8-networkpolicy-rbac-1.svg)

다음은 들어오는 통신(Ingress)을 제한하는 정책이다.

```yaml
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: secloudit-networkpolicy
  namespace: default
spec:
  podSelector:
    matchLabels:
      app: web
  policyTypes:
  - Ingress
  ingress:
  - from:
    - namespaceSelector:
        matchLabels:
          purpose: production
    ports:
    - protocol: TCP
      port: 80
```

이 정책에서 `app: web` 라벨의 파드에는 `purpose: production` 라벨이 붙은 네임스페이스에서만, TCP 80 포트로 접근할 수 있다.

### 허용된 네임스페이스에서 접속하기

먼저 접근을 받을 파드를 `app=web` 라벨로 만들고 IP를 확인해 둔다. [Kubernetes Resource 관리 4 - Volume](/posts/kubernetes-4-volume/)에서 만든 `secloudit-pod`가 남아 있다면 이름이 겹치므로 지우고 시작한다.

```bash
$ kubectl delete pod secloudit-pod --ignore-not-found --namespace default
$ kubectl run secloudit-pod --image=nginx --port=80 --labels=app=web --namespace default
$ kubectl get pod secloudit-pod -o wide --namespace default
```

그다음 접근할 쪽의 네임스페이스를 두 개 만든다.

```console
ubuntu@mgr-cluster1:~/20251202$ kubectl create ns dev
namespace/dev created
ubuntu@mgr-cluster1:~/20251202$ kubectl create ns prod
namespace/prod created
ubuntu@mgr-cluster1:~/20251202$ kubectl label ns prod purpose=production
namespace/prod labeled
ubuntu@mgr-cluster1:~/20251202$ kubectl label ns dev purpose=development
namespace/dev labeled
```

라벨까지 붙였으면 위 YAML을 배포한다. 아래에서 요청을 보내는 `10.233.71.30`은 앞에서 만든 `app=web` 파드의 IP다.

dev와 prod에 차례로 파드를 띄워 같은 주소로 요청한다.

```console
ubuntu@mgr-cluster1:~/20251202$ kubectl run secloudit-pod-test-web --rm -it  --image centos:7  -n dev -- /bin/bash
Warning: would violate PodSecurity "restricted:v1.32": allowPrivilegeEscalation != false (container "secloudit-pod-test-web" must set securityContext.allowPrivilegeEscalation=false), unrestricted capabilities (container "secloudit-pod-test-web" must set securityContext.capabilities.drop=["ALL"]), runAsNonRoot != true (pod or container "secloudit-pod-test-web" must set securityContext.runAsNonRoot=true), seccompProfile (pod or container "secloudit-pod-test-web" must set securityContext.seccompProfile.type to "RuntimeDefault" or "Localhost")
If you don't see a command prompt, try pressing enter.
[root@secloudit-pod-test-web /]# curl 10.233.71.30
^C
[root@secloudit-pod-test-web /]# exit
exit
Session ended, resume using 'kubectl attach secloudit-pod-test-web -c secloudit-pod-test-web -i -t' command when the pod is running
pod "secloudit-pod-test-web" deleted
ubuntu@mgr-cluster1:~/20251202$ kubectl run secloudit-pod-test-web --rm -it  --image centos:7  -n prod -- /bin/bash
Warning: would violate PodSecurity "restricted:v1.32": allowPrivilegeEscalation != false (container "secloudit-pod-test-web" must set securityContext.allowPrivilegeEscalation=false), unrestricted capabilities (container "secloudit-pod-test-web" must set securityContext.capabilities.drop=["ALL"]), runAsNonRoot != true (pod or container "secloudit-pod-test-web" must set securityContext.runAsNonRoot=true), seccompProfile (pod or container "secloudit-pod-test-web" must set securityContext.seccompProfile.type to "RuntimeDefault" or "Localhost")
If you don't see a command prompt, try pressing enter.
[root@secloudit-pod-test-web /]# curl 10.233.71.30
<!DOCTYPE html>
<html>
<head>
<title>Welcome to nginx!</title>
<style>
html { color-scheme: light dark; }
body { width: 35em; margin: 0 auto;
font-family: Tahoma, Verdana, Arial, sans-serif; }
</style>
</head>
<body>
<h1>Welcome to nginx!</h1>
<p>If you see this page, the nginx web server is successfully installed and
working. Further configuration is required.</p>

<p>For online documentation and support please refer to
<a href="http://nginx.org/">nginx.org</a>.<br/>
Commercial support is available at
<a href="http://nginx.com/">nginx.com</a>.</p>

<p><em>Thank you for using nginx.</em></p>
</body>
</html>
[root@secloudit-pod-test-web /]#
```

라벨이 다른 dev에서는 응답이 없어 요청을 취소했고, `purpose: production` 라벨이 붙은 prod에서는 응답을 받았다.

### 네임스페이스의 라벨 조회하기

정책이 네임스페이스의 라벨로 대상을 고르므로, 어떤 라벨이 붙어 있는지 조회할 수 있어야 한다. 라벨을 붙일 네임스페이스 두 개를 만든다.

```bash
$ kubectl create namespace secloudit-namespace-a
$ kubectl create namespace secloudit-namespace-b
```

네임스페이스에 라벨을 붙인다.

```console
ubuntu@mgr-cluster1:~/20251202$ kubectl label namespace secloudit-namespace-a partition=secloudita
namespace/secloudit-namespace-a labeled
ubuntu@mgr-cluster1:~/20251202$ kubectl label namespace secloudit-namespace-b partition=seclouditb
namespace/secloudit-namespace-b labeled
```

**-L {label.key}** 를 추가하면 그 라벨의 값이 함께 나온다. 값으로 걸러 찾을 때는 `kubectl get ns -l partition=secloudita`처럼 소문자 **-l** 을 쓴다.

```console
ubuntu@mgr-cluster1:~/20251202$ kubectl get ns -L partition
NAME                    STATUS   AGE     PARTITION
chaos-mesh              Active   49d
chartmuseum             Active   49d
cp-pipeline             Active   49d
cp-portal               Active   49d
cp-source-control       Active   49d
default                 Active   63d
harbor                  Active   49d
ingress-nginx           Active   63d
keycloak                Active   49d
kpaas                   Active   28d
kube-node-lease         Active   63d
kube-public             Active   63d
kube-system             Active   63d
kyverno                 Active   63d
mariadb                 Active   49d
metallb-system          Active   63d
openbao                 Active   49d
secloudit-namespace-a   Active   2m40s   secloudita
secloudit-namespace-b   Active   2m38s   seclouditb
trainee00               Active   42d
```

## RBAC의 구성

NetworkPolicy가 파드 사이의 통신을 제한한다면, RBAC은 쿠버네티스 API를 호출할 수 있는 권한을 제한한다.

- API 서버에 접근하려면 먼저 인증을 거쳐야 한다.
- RBAC(Role-Based Access Control)은 역할 기반 접근 제어로, 인증을 거친 대상이 맡은 역할에 따라 리소스에 대한 접근 권한을 갖게 하는 인가 방식이다.
- User는 클러스터 외부에서 쿠버네티스를 조작하는 사용자의 계정이다.
- Service Account는 Pod가 쿠버네티스 API를 다룰 때 사용하는 계정이다.

이 글의 YAML 템플릿은 필드를 설명하는 예시다. 아래 실습에서는 같은 이름의 리소스를 명령으로 만들므로 템플릿은 적용하지 않는다.

### User와 Service Account

권한을 받는 대상은 사람이 쓰는 User와 파드가 쓰는 Service Account로 나뉜다.

| 구분 | User | Service Account |
|---|---|---|
| 사용 대상 | 사용자 | Pod |
| 인증 방법 | 인증서, 토큰 등 (이 글의 실습은 인증서 기반) | 토큰 기반 |
| 권한 관리 | RBAC(Role, ClusterRole과 바인딩) 사용 | RBAC(Role, ClusterRole과 바인딩) 사용 |
| 라이프 사이클 | 클러스터 외부에서 관리 | 클러스터 내부에서 쿠버네티스 API로 관리 |

![RoleBinding이 같은 네임스페이스의 ServiceAccount, 그리고 user1과 Group을 Role에 연결하고, ClusterRole은 네임스페이스 리소스에 한해 연결하는 구조](./images/kubernetes-8-networkpolicy-rbac-2.svg)

- ServiceAccount의 권한은 Role이나 ClusterRole을 바인딩해서 부여한다.
- Pod에 ServiceAccount를 지정하지 않으면 그 네임스페이스의 `default` ServiceAccount가 할당되므로, API 서버를 통해 만든 Pod는 모두 ServiceAccount를 가진다.

**YAML 템플릿**

```yaml
apiVersion: v1                                       # 쿠버네티스 API 버전
kind: ServiceAccount                                 # 리소스의 종류
metadata:                                            # 리소스의 메타데이터
  annotations:                                       # 식별에 쓰지 않는 메타데이터를 첨부하기 위한 키-값 쌍
    kubernetes.io/enforce-mountable-secrets: "true"  # Pod가 쓸 수 있는 Secret을 ServiceAccount에 등록된 것으로 제한하는 어노테이션 (v1.32부터 deprecated)
  name: secloudit-serviceaccount                     # 리소스의 이름
  namespace: secloudit-namespace                     # 리소스가 배포될 Namespace
```

### ClusterRole

ClusterRole은 네임스페이스에 속하지 않는 역할이다.

![ClusterRole이 ClusterRoleBinding을 통해 user1, Group, ServiceAccount와 연결되고, ClusterRoleBinding은 Role과 연결할 수 없는 구조](./images/kubernetes-8-networkpolicy-rbac-3.svg)

- ClusterRole은 클러스터 전체에 대해 어떤 API를 사용할 수 있는지 권한을 정의한다.

**YAML 템플릿**

```yaml
apiVersion: rbac.authorization.k8s.io/v1  # 쿠버네티스 API 버전
kind: ClusterRole                         # 리소스의 종류
metadata:                                 # 리소스의 메타데이터
  name: secloudit-clusterrole             # 리소스의 이름
rules:                                    # 역할에 포함될 권한 규칙들을 목록으로 정의하는 필드
- apiGroups: [""]                         # 권한을 부여할 리소스가 속한 API 그룹을 지정 (빈 문자열은 코어(Core) API 그룹)
  resources: ["secrets"]                  # 권한을 부여할 리소스의 종류를 정의
  verbs: ["get", "watch", "list"]         # 특정 리소스에 대해 허용할 작업을 정의
```

### ClusterRoleBinding

클러스터롤만 만들어서는 권한이 생기지 않는다. 클러스터롤바인딩으로 클러스터롤을 유저, 그룹, 서비스어카운트와 바인딩해야 한다.

![ClusterRoleBinding이 ClusterRole을 user1, Group, 네임스페이스 안의 ServiceAccount와 연결하고 Role과는 연결할 수 없는 구조](./images/kubernetes-8-networkpolicy-rbac-4.svg)

**YAML 템플릿**

```yaml
apiVersion: rbac.authorization.k8s.io/v1  # 쿠버네티스 API 버전
kind: ClusterRoleBinding                  # 리소스의 종류
metadata:                                 # 리소스의 메타데이터
  name: secloudit-clusterrolebinding      # 리소스의 이름
subjects:                                 # ClusterRole을 적용할 대상을 지정하는 필드
- kind: User                              # ClusterRole을 어떤 주체에게 부여할지 지정 (User, Group, ServiceAccount 중 하나로 정의)
  name: secloudit-user                    # 권한이 부여될 주체의 이름을 지정
  apiGroup: rbac.authorization.k8s.io     # 역할 기반 접근 제어(RBAC) 메커니즘을 구현하기 위한 API 그룹
roleRef:                                  # ClusterRoleBinding의 주체에게 부여할 권한이 정의된 ClusterRole을 지정하는 필드
  kind: ClusterRole                       # 해당 ClusterRoleBinding이 참조하는 역할의 종류 지정
  name: secloudit-clusterrole             # 해당 ClusterRoleBinding이 어떤 ClusterRole에 정의된 권한을 참조하는지 그 이름을 지정
  apiGroup: rbac.authorization.k8s.io     # 역할 기반 접근 제어(RBAC) 시스템을 위한 API 그룹
```

### Role

Role은 네임스페이스 하나에 속하는 역할이다.

![Role이 같은 네임스페이스의 RoleBinding을 통해 ServiceAccount, user1, Group과 연결되고, RoleBinding은 ClusterRole도 네임스페이스 리소스에 한해 연결할 수 있는 구조](./images/kubernetes-8-networkpolicy-rbac-5.svg)

- Role은 지정된 네임스페이스에 대해 어떤 API를 사용할 수 있는지 권한을 정의한다.

**YAML 템플릿**

```yaml
apiVersion: rbac.authorization.k8s.io/v1  # 쿠버네티스 API 버전
kind: Role                                # 리소스의 종류
metadata:                                 # 리소스의 메타데이터
  name: secloudit-role                    # 리소스의 이름
  namespace: secloudit-namespace          # 리소스가 배포될 Namespace
rules:                                    # 역할에 포함될 권한 규칙들을 목록으로 정의하는 필드
  - apiGroups: [""]                       # 권한을 부여할 리소스가 속한 API 그룹을 지정 (빈 문자열은 코어(Core) API 그룹)
    resources: ["pods"]                   # 권한을 부여할 리소스의 종류를 정의
    verbs: ["get", "watch", "list"]       # 특정 리소스에 대해 허용할 작업을 정의
```

- Role 또한 허용범위와 허용권한을 설정하는 것은 동일하지만, RoleBinding과 세트로 묶여 네임스페이스 범위를 넘어서지는 못한다.

### RoleBinding

Role도 만들기만 해서는 권한이 생기지 않으므로 RoleBinding으로 대상과 연결한다.

![RoleBinding이 네임스페이스 안의 Role을 ServiceAccount, user1, Group과 연결하고, ClusterRole은 네임스페이스 리소스에 한해 연결하는 구조](./images/kubernetes-8-networkpolicy-rbac-6.svg)

- RoleBinding은 사용자, 그룹, ServiceAccount를 Role과 연결하는 역할을 한다.
- ClusterRole도 연결할 수 있다. 이때 권한은 RoleBinding이 있는 네임스페이스 안으로 좁혀진다.

**YAML 템플릿**

```yaml
apiVersion: rbac.authorization.k8s.io/v1  # 쿠버네티스 API 버전
kind: RoleBinding                         # 리소스의 종류
metadata:                                 # 리소스의 메타데이터
  name: secloudit-rolebinding             # 리소스의 이름
  namespace: secloudit-namespace          # 리소스가 배포될 Namespace
subjects:                                 # Role을 적용할 대상을 지정하는 필드
  - kind: User                            # Role을 어떤 주체에게 부여할지 지정 (User, Group, ServiceAccount 중 하나로 정의)
    name: secloudit                       # 권한이 부여될 주체의 이름을 지정
    apiGroup: rbac.authorization.k8s.io   # 역할 기반 접근 제어(RBAC) 메커니즘을 구현하기 위한 API 그룹
roleRef:                                  # RoleBinding의 주체에게 부여할 권한이 정의된 Role을 지정하는 필드
  kind: Role                              # 해당 RoleBinding이 참조하는 역할의 종류 지정
  name: secloudit-role                    # 해당 RoleBinding이 어떤 Role에 정의된 권한을 참조하는지 그 이름을 지정
  apiGroup: rbac.authorization.k8s.io     # 역할 기반 접근 제어(RBAC) 시스템을 위한 API 그룹
```

### ClusterRole이 필요한 경우

클러스터롤은 네임스페이스가 아니라 클러스터 단위로 권한을 줘야 할 때 쓴다. 대표적인 경우는 다음과 같다.

1. **시스템 전체를 감시할 때 (모니터링, 로깅)**
   - Prometheus: 모든 네임스페이스에 있는 파드의 CPU, 메모리 사용량을 수집해야 한다. 네임스페이스마다 Role을 따로 만드는 것은 비효율적이므로 ClusterRole로 클러스터 전체의 파드와 노드 메트릭을 조회하는 권한을 준다.
   - Fluentd, Filebeat: 모든 노드와 파드에서 발생하는 로그를 모은다. 로그 파일은 각 노드에서 직접 읽고, 어느 파드의 로그인지 붙이기 위해 모든 네임스페이스의 파드 정보를 조회하므로 클러스터 전체 읽기 권한이 필요하다.
2. **트래픽을 나누거나 자원을 배분할 때 (인그레스, 스토리지)**
   - 클러스터 전체의 공용 자원을 관리하는 컨트롤러들이다.
   - Ingress Controller(Nginx 등): 외부에서 들어오는 트래픽을 여러 네임스페이스로 보내야 하므로, 다른 네임스페이스에 있는 서비스와 엔드포인트 정보도 볼 수 있어야 한다.
   - Storage Provisioner: 디스크 요청(PVC)이 오면 실제 디스크(PV)를 만들어 연결한다. PV는 네임스페이스에 속하지 않는 클러스터 자원이므로 ClusterRole이 필요하다.
3. **CD(배포) 도구를 설정할 때 (ArgoCD, Jenkins)**
   - ArgoCD: Git 저장소의 변경을 감지해 클러스터 배포를 자동화하는 도구다. 이 도구 하나로 여러 팀의 네임스페이스에 배포하려면, 클러스터 전체에 대해 생성, 수정, 삭제할 수 있는 권한을 ClusterRole로 준다.
4. **네임스페이스에 속하지 않는 자원을 다룰 때 (Node, PV)**
   - Node나 PersistentVolume 같은 자원은 네임스페이스 안에 속하지 않는다.
   - 예를 들어 문제가 생긴 노드에 새 파드가 배치되지 않게 막고(cordon) 그 안의 파드를 비우는(drain) 봇을 만든다면, Role로는 Node를 제어할 수 없으므로 ClusterRole이 필요하다.

## 서비스어카운트에 클러스터 권한 부여하기

클러스터롤과 서비스어카운트를 만들고, 클러스터롤바인딩으로 둘을 연결한다.

### 클러스터롤 만들기

파드와 Deployment, StatefulSet, DaemonSet을 만들 수 있는 클러스터롤이다.

```bash
# kubectl create clusterrole {CLUSTER_ROLE_NAME} --verb={RULE} --resource={RESOURCE_NAME}
$ kubectl create clusterrole secloudit-clusterrole --verb=create --resource=pod,deployment,statefulset,daemonset
```

```bash
# 목록 조회
$ kubectl get clusterrole

# 상세 조회
# kubectl describe clusterrole {CLUSTER_ROLE_NAME}
$ kubectl describe clusterrole secloudit-clusterrole
```

```console
ubuntu@mgr-cluster1:~$ kubectl create clusterrole secloudit-clusterrole --verb=create --resource=pod,deployment,statefulset,daemonset
clusterrole.rbac.authorization.k8s.io/secloudit-clusterrole created
```

```console
ubuntu@mgr-cluster1:~$ kubectl describe clusterrole secloudit-clusterrole
Name:         secloudit-clusterrole
Labels:       <none>
Annotations:  <none>
PolicyRule:
  Resources          Non-Resource URLs  Resource Names  Verbs
  ---------          -----------------  --------------  -----
  pods               []                 []              [create]
  daemonsets.apps    []                 []              [create]
  deployments.apps   []                 []              [create]
  statefulsets.apps  []                 []              [create]
```

### 서비스어카운트 만들기

권한을 받을 서비스어카운트를 만든다.

```bash
# kubectl create serviceaccount {SERVICE_ACCOUNT_NAME} --namespace {NAMESPACE_NAME}
$ kubectl create serviceaccount secloudit-serviceaccount --namespace secloudit-namespace
```

```console
ubuntu@mgr-cluster1:~$ kubectl create serviceaccount secloudit-serviceaccount --namespace secloudit-namespace
serviceaccount/secloudit-serviceaccount created
```

### 클러스터롤바인딩 만들기

클러스터롤을 서비스어카운트에 연결한다.

```bash
# kubectl create clusterrolebinding {CLUSTER_ROLE_BINDING_NAME} --clusterrole={CLUSTER_ROLE_NAME} --serviceaccount={NAMESPACE_NAME}:{SERVICE_ACCOUNT_NAME}
$ kubectl create clusterrolebinding secloudit-clusterrolebinding --clusterrole=secloudit-clusterrole --serviceaccount=secloudit-namespace:secloudit-serviceaccount
```

```bash
# 목록 조회
$ kubectl get clusterrolebinding

# 상세 조회
# kubectl describe clusterrolebinding {CLUSTER_ROLE_BINDING_NAME}
$ kubectl describe clusterrolebinding secloudit-clusterrolebinding
```

```console
ubuntu@mgr-cluster1:~$ kubectl create clusterrolebinding secloudit-clusterrolebinding --clusterrole=secludit-clusterrole --serviceaccount=secloudit-namespace:secloudit-serviceaccount
clusterrolebinding.rbac.authorization.k8s.io/secloudit-clusterrolebinding created
```

```console
ubuntu@mgr-cluster1:~$ kubectl describe clusterrolebinding secloudit-clusterrolebinding
Name:         secloudit-clusterrolebinding
Labels:       <none>
Annotations:  <none>
Role:
  Kind:  ClusterRole
  Name:  secludit-clusterrole
Subjects:
  Kind            Name                      Namespace
  ----            ----                      ---------
  ServiceAccount  secloudit-serviceaccount  secloudit-namespace
```

> 위 출력에서는 `--clusterrole` 값에 `secludit-clusterrole`이 들어가, 앞에서 만든 `secloudit-clusterrole`과 철자가 다르다. 이렇게 해도 바인딩은 만들어지지만 앞에서 만든 클러스터롤의 권한은 부여되지 않는다. 바인딩이 가리키는 역할은 나중에 바꿀 수 없으므로, 바인딩을 지우고 올바른 이름으로 다시 만들어야 한다.

### 파드에 서비스어카운트 지정하기

클러스터롤을 바인딩한 서비스어카운트를 파드에 지정한다.

```yaml
apiVersion: v1
kind: Pod
metadata:
  name: powerful-pod
  namespace: secloudit-namespace
spec:
  serviceAccountName: secloudit-serviceaccount  # 이 파드가 쓸 서비스어카운트
  containers:
  - name: nginx
    image: nginx
```

`serviceAccountName`에 적은 서비스어카운트의 권한에 따라, 이 파드는 클러스터 전역에서 클러스터롤을 행사할 수 있다.

## 서비스어카운트에 네임스페이스 권한 부여하기

이번에는 `secloudit-namespace` 안에서만 쓸 수 있는 권한을 부여한다.

### 롤 만들기

파드를 조회할 수 있는 롤이다.

```bash
# kubectl create role {ROLE_NAME} --verb={RULE} --resource={RESOURCE_NAME} --namespace={NAMESPACE_NAME}
$ kubectl create role secloudit-role --verb=get --verb=list --verb=watch --resource=pods --namespace=secloudit-namespace
```

```bash
# 목록 조회
# kubectl get role --namespace={NAMESPACE_NAME}
$ kubectl get role --namespace=secloudit-namespace

# 상세 조회
# kubectl describe role {ROLE_NAME} --namespace={NAMESPACE_NAME}
$ kubectl describe role secloudit-role --namespace=secloudit-namespace
```

```console
ubuntu@mgr-cluster1:~$ kubectl create role secloudit-role --verb=get --verb=list --verb=watch --resource=pods --namespace=secloudit-namespace
role.rbac.authorization.k8s.io/secloudit-role created
ubuntu@mgr-cluster1:~$ kubectl get role --namespace=secloudit-namespace
NAME             CREATED AT
secloudit-role   2025-12-09T06:25:26Z
ubuntu@mgr-cluster1:~$ kubectl describe role secloudit-role --namespace=secloudit-namespace
Name:         secloudit-role
Labels:       <none>
Annotations:  <none>
PolicyRule:
  Resources  Non-Resource URLs  Resource Names  Verbs
  ---------  -----------------  --------------  -----
  pods       []                 []              [get list watch]
```

### 롤바인딩 만들기

서비스어카운트는 앞에서 만든 `secloudit-serviceaccount`를 그대로 쓴다.

```bash
# kubectl create rolebinding {ROLE_BINDING_NAME} --role={ROLE_NAME} --serviceaccount={NAMESPACE_NAME}:{SERVICE_ACCOUNT_NAME} --namespace={NAMESPACE_NAME}
$ kubectl create rolebinding secloudit-rolebinding --role=secloudit-role --serviceaccount=secloudit-namespace:secloudit-serviceaccount --namespace=secloudit-namespace
```

```bash
# 목록 조회
# kubectl get rolebinding --namespace={NAMESPACE_NAME}
$ kubectl get rolebinding --namespace=secloudit-namespace

# 상세 조회
# kubectl describe rolebinding {ROLE_BINDING_NAME} --namespace={NAMESPACE_NAME}
$ kubectl describe rolebinding secloudit-rolebinding --namespace=secloudit-namespace
```

```console
ubuntu@mgr-cluster1:~$ kubectl create rolebinding secloudit-rolebinding --role=secloudit-role --serviceaccount=secloudit-namespace:secloudit-serviceaccount --namespace=secloudit-namespace
rolebinding.rbac.authorization.k8s.io/secloudit-rolebinding created
```

```console
ubuntu@mgr-cluster1:~$ kubectl get rolebinding --namespace=secloudit-namespace
NAME                    ROLE                  AGE
secloudit-rolebinding   Role/secloudit-role   56s
ubuntu@mgr-cluster1:~$ kubectl describe rolebinding secloudit-rolebinding --namespace=secloudit-namespace
Name:         secloudit-rolebinding
Labels:       <none>
Annotations:  <none>
Role:
  Kind:  Role
  Name:  secloudit-role
Subjects:
  Kind            Name                      Namespace
  ----            ----                      ---------
  ServiceAccount  secloudit-serviceaccount  secloudit-namespace
```

클러스터롤과 달리, 롤과 롤바인딩은 만들 때 네임스페이스를 지정해야 한다.

롤바인딩을 만들 때는 두 가지를 확인한다.

- Role과 RoleBinding은 같은 네임스페이스에 속해야 한다.
- 서비스어카운트를 부여받은 대상이 Role의 권한을 행사할 수 있는 범위는 **RoleBinding의 네임스페이스**다.

## User에 네임스페이스 권한 부여하기

쿠버네티스에는 User 리소스가 없고, 클러스터 CA가 서명한 인증서의 CN이 사용자 이름, O가 그룹 이름이 된다. 여기서는 CN이 `secloudit`인 인증서를 만들고, 그 사용자에게 역할을 부여한다.

### 유저 만들기

개인키와 인증서 서명 요청(CSR)을 만든 뒤, 클러스터의 CA로 서명해 인증서를 발급한다.

```bash
# User 개인키 생성
$ openssl genrsa -out secloudit.key 2048

# crt 발급을 위한 csr 생성
$ openssl req -new -key secloudit.key -subj "/CN=secloudit/O=Kubernetes Korea Group" -out secloudit.csr

# crt 생성 (CA 경로는 Kubespray 기준, kubeadm 기본 경로는 /etc/kubernetes/pki)
$ sudo openssl x509 -req -in secloudit.csr -CA /etc/kubernetes/ssl/ca.crt -CAkey /etc/kubernetes/ssl/ca.key -CAcreateserial -out secloudit.crt -days 10000
```

```console
ubuntu@mgr-cluster1:~/20251209$ openssl genrsa -out secloudit.key 2048
ubuntu@mgr-cluster1:~/20251209$ ls
secloudit.key
ubuntu@mgr-cluster1:~/20251209$ openssl req -new -key secloudit.key -subj "/CN=secloudit/O=Kubernetes Korea Group" -out secloudit.csr
ubuntu@mgr-cluster1:~/20251209$ ls
secloudit.csr  secloudit.key
ubuntu@mgr-cluster1:~/20251209$ sudo openssl x509 -req -in secloudit.csr -CA /etc/kubernetes/ssl/ca.crt -CAkey /etc/kubernetes/ssl/ca.key -CAcreateserial -out secloudit.crt -days 10000
Certificate request self-signature ok
subject=CN = secloudit, O = Kubernetes Korea Group
ubuntu@mgr-cluster1:~/20251209$ ls
secloudit.crt  secloudit.csr  secloudit.key
```

쿠버네티스는 클라이언트 인증서를 하나씩 폐기할 수 없어, 공식 문서는 유효 기간(`-days`)을 짧게 두도록 권한다.

만든 사용자를 kubeconfig에 유저로 등록하려면 `kubectl config set-credentials`를 실행한다.

```console
ubuntu@mgr-cluster1:~/20251209$ kubectl config set-credentials secloudit --client-certificate=secloudit.crt --client-key=secloudit.key --embed-certs=true
User "secloudit" set.
```

### 롤과 롤바인딩 만들기

유저에게 부여할 롤에는 파드 외에 Deployment, ReplicaSet, Service를 다루는 권한도 넣는다.

```yaml
apiVersion: rbac.authorization.k8s.io/v1
kind: Role
metadata:
  name: secloudit-role
  namespace: secloudit-namespace
rules:
  - apiGroups:
      - ""            # core api
      - "apps"
    resources:
      - "deployments"
      - "replicasets"
      - "pods"
      - "services"
    verbs:
      - "get"
      - "list"
      - "watch"
      - "create"
      - "update"
      - "patch"
      - "delete"
```

롤바인딩의 `subjects`에는 인증서의 CN과 같은 이름을 적는다.

```yaml
apiVersion: rbac.authorization.k8s.io/v1
kind: RoleBinding
metadata:
  name: secloudit-rolebinding
  namespace: secloudit-namespace
subjects:
  - kind: User         # User or ServiceAccount
    name: secloudit
roleRef:
  kind: Role
  name: secloudit-role
  apiGroup: rbac.authorization.k8s.io
```

이 롤바인딩은 앞에서 만든 `secloudit-rolebinding`과 이름이 같다. 적용하면 대상이 서비스어카운트에서 User `secloudit`로 바뀌어, 서비스어카운트는 이 롤의 권한을 잃는다. 둘 다 권한이 필요하면 `subjects`에 함께 적거나 이름이 다른 롤바인딩을 만든다.

```console
ubuntu@mgr-cluster1:~/20251209$ vim role.yaml
ubuntu@mgr-cluster1:~/20251209$ kubectl apply -f role.yaml
Warning: resource roles/secloudit-role is missing the kubectl.kubernetes.io/last-applied-configuration annotation which is required by kubectl apply. kubectl apply should only be used on resources created declaratively by either kubectl create --save-config or kubectl apply. The missing annotation will be patched automatically.
role.rbac.authorization.k8s.io/secloudit-role configured
ubuntu@mgr-cluster1:~/20251209$ vim rolebinding.yaml
ubuntu@mgr-cluster1:~/20251209$ kubectl apply -f rolebinding.yaml
Warning: resource rolebindings/secloudit-rolebinding is missing the kubectl.kubernetes.io/last-applied-configuration annotation which is required by kubectl apply. kubectl apply should only be used on resources created declaratively by either kubectl create --save-config or kubectl apply. The missing annotation will be patched automatically.
rolebinding.rbac.authorization.k8s.io/secloudit-rolebinding configured
```

### 유저로 접속하기

유저가 쓸 컨텍스트를 만들고 그 컨텍스트로 전환한다.

```console
ubuntu@mgr-cluster1:~/20251209$ kubectl config set-context secloudit@cluster.local --cluster=cluster.local --user=secloudit --namespace=secloudit-namespace
Context "secloudit@cluster.local" created.
ubuntu@mgr-cluster1:~/20251209$ kubectl config get-contexts
CURRENT   NAME                             CLUSTER         AUTHINFO           NAMESPACE
*         kubernetes-admin@cluster.local   cluster.local   kubernetes-admin
          secloudit-context                cluster.local   kubernetes-admin   mgr-namespace
          secloudit@cluster.local          cluster.local   secloudit          secloudit-namespace
ubuntu@mgr-cluster1:~/20251209$ kubectl config use-context secloudit@cluster.local
Switched to context "secloudit@cluster.local".
ubuntu@mgr-cluster1:~/20251209$ kubectl config get-contexts
CURRENT   NAME                             CLUSTER         AUTHINFO           NAMESPACE
          kubernetes-admin@cluster.local   cluster.local   kubernetes-admin
          secloudit-context                cluster.local   kubernetes-admin   mgr-namespace
*         secloudit@cluster.local          cluster.local   secloudit          secloudit-namespace
```

전환한 컨텍스트로 파드를 조회한다.

```bash
# 컨텍스트에 지정한 네임스페이스의 Pod 조회
$ kubectl get pod

# 네임스페이스를 지정한 Pod 조회
# kubectl get pods --namespace {NAMESPACE_NAME}
$ kubectl get pods --namespace default
```

```console
$ kubectl get pod -n default
Error from server (Forbidden): pods is forbidden: User "secloudit" cannot list resource "pods" in API group "" in the namespace "default"
```

이 유저는 default 네임스페이스에 권한이 없어 에러가 난다. 부여받은 권한과 범위 안에서만 리소스를 다룰 수 있다.

확인이 끝나면 관리자 컨텍스트로 되돌린다.

```bash
$ kubectl config use-context kubernetes-admin@cluster.local
```

## 서비스어카운트의 토큰 직접 준비하기

쿠버네티스 v1.24부터는 서비스 어카운트를 만들어도 토큰이 담긴 시크릿이 자동으로 생성되지 않는다. 파드에는 만료 시간이 있는 토큰이 기본으로 마운트되므로 보통은 따로 준비할 것이 없다. 만료되지 않는 토큰이 필요하거나 토큰의 경로, 만료 시간, 사용 대상(audience)을 직접 정하고 싶을 때는 아래 방법으로 토큰을 별도로 준비한다.

### 시크릿으로 만료되지 않는 토큰 만들기

먼저 서비스어카운트를 준비한다. 앞에서 명령으로 만든 것이 있다면 아래 YAML을 `kubectl apply`로 적용해 고친다. RBAC의 구성에서 본 ServiceAccount 템플릿처럼 `enforce-mountable-secrets` 어노테이션을 켜 둔 서비스어카운트라면, 마운트할 시크릿을 서비스어카운트의 `secrets`에 등록해야 한다. 등록하지 않으면 파드 생성이 거부된다.

```yaml
apiVersion: v1
kind: ServiceAccount
metadata:
  annotations:
    kubernetes.io/enforce-mountable-secrets: "true"
  name: secloudit-serviceaccount
  namespace: secloudit-namespace
secrets:
- name: secloudit-secret # 파드가 마운트할 시크릿
```

서비스어카운트의 토큰을 담을 시크릿을 만들어 두면 컨트롤 플레인이 토큰을 발급해 그 시크릿에 채워 넣는다. 가리키는 서비스어카운트가 없으면 이 시크릿은 지워지므로 서비스어카운트를 만든 뒤에 적용한다.

```yaml
apiVersion: v1
kind: Secret
type: kubernetes.io/service-account-token
metadata:
  name: secloudit-secret
  namespace: secloudit-namespace # 서비스어카운트, 파드와 같은 네임스페이스
  annotations:
    kubernetes.io/service-account.name: "secloudit-serviceaccount"
```

파드에서는 이 시크릿을 볼륨으로 마운트한다.

```yaml
apiVersion: v1
kind: Pod
metadata:
  name: secloudit-pod
  namespace: secloudit-namespace
spec:
  serviceAccountName: secloudit-serviceaccount
  containers:
  - name: secloudit-container
    image: busybox
    command: ["sleep", "3600"] # 명령이 없으면 바로 종료되어 재시작을 반복한다
    volumeMounts:
      - name: secloudit-token
        mountPath: "/var/run/secrets/kubernetes.io/serviceaccount"
        readOnly: true
  volumes:
    - name: secloudit-token
      secret:  
        secretName: secloudit-secret # 사용할 시크릿 객체의 이름 지정
```

이 토큰은 만료되지 않으며, 파드는 해당 시크릿을 마운트해 같은 토큰을 계속 사용한다. 유출되면 시크릿을 지울 때까지 쓸 수 있어, 공식 문서는 만료되는 토큰을 쓸 수 없을 때만 만들도록 권한다.

### projected 볼륨으로 토큰 발급받기

앞에서 만든 파드와 이름이 같으므로 먼저 지운다.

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
  serviceAccountName: secloudit-serviceaccount
  containers:
  - name: secloudit-container
    image: busybox
    command: ["sleep", "3600"] # 명령이 없으면 바로 종료되어 재시작을 반복한다
    volumeMounts:
      - name: secloudit-token
        mountPath: "/var/run/secrets/kubernetes.io/serviceaccount"
        readOnly: true
  volumes:
    - name: secloudit-token
      projected:
        sources:
          - serviceAccountToken:
              path: token
              expirationSeconds: 3600
              audience: "https://kubernetes.default.svc.cluster.local" # 토큰을 받을 대상, 생략하면 API 서버가 기본값
```

projected 방식은 **TokenRequest API**로 토큰을 발급받으므로 시크릿을 따로 만들지 않아도 된다. 위 예시는 기본 경로에 토큰만 마운트하므로, 기본으로 함께 들어오던 `ca.crt`와 `namespace` 파일은 들어가지 않는다.

`audience`가 API 서버의 `--api-audiences`에 없는 값이면 API 서버는 그 토큰을 거부한다. 이 옵션을 따로 정하지 않은 kubeadm 클러스터에서는 `https://kubernetes.default.svc.{클러스터 도메인}`이 기본값이라, 도메인이 `cluster.local`인 경우에 맞춰 적었다.

## 실습 리소스 지우기

만료되지 않는 토큰과 클러스터 전체 권한이 남지 않도록 만든 리소스를 모두 지운다.

```bash
$ kubectl delete networkpolicy/secloudit-networkpolicy pod/secloudit-pod --namespace default
$ kubectl delete namespace dev prod secloudit-namespace-a secloudit-namespace-b
$ kubectl delete clusterrolebinding/secloudit-clusterrolebinding clusterrole/secloudit-clusterrole
$ kubectl delete pod/powerful-pod pod/secloudit-pod secret/secloudit-secret --ignore-not-found --namespace secloudit-namespace
$ kubectl delete rolebinding/secloudit-rolebinding role/secloudit-role serviceaccount/secloudit-serviceaccount --namespace secloudit-namespace
$ kubectl config delete-context secloudit@cluster.local
$ kubectl config delete-user secloudit
```

첫 글에서 만든 네임스페이스와 context도 더 쓰지 않으면 지운다.

```bash
$ kubectl delete namespace secloudit-namespace
$ kubectl config delete-context secloudit-context
```

## 정리

- 막아야 할 파드를 먼저 고르고 정책을 붙인 뒤, 요청을 보낼 네임스페이스에만 라벨을 붙여 연다. 정책을 만들었는데도 통신이 된다면 CNI가 NetworkPolicy를 지원하는지 확인한다.
- 네임스페이스 하나에서 끝나는 일이면 Role과 RoleBinding으로 충분하다. 모든 네임스페이스나 노드, PV를 다뤄야 할 때만 ClusterRole을 ClusterRoleBinding으로 연결한다.
- `Forbidden` 오류가 나면 메시지에 나온 사용자와 네임스페이스를 보고, 바인딩의 대상과 바인딩이 가리키는 역할의 이름을 차례로 확인한다.
- 파드의 토큰은 기본으로 마운트되는 것을 쓴다. 경로나 만료 시간을 정해야 하면 projected 볼륨을, 만료되는 토큰을 쓸 수 없을 때만 시크릿을 고른다.

여러 팀이 함께 쓰는 클러스터에서 네임스페이스 권한만으로 서비스를 배포하는 과정은 [네임스페이스 권한으로 EKS 배포 환경 준비하기](/posts/eks-1-namespace-permission/)에서 다룬다.
