---
title: "Container Platform 설치와 애플리케이션 배포"
date: 2025-11-03T05:13:57.071+09:00
series: cloud-native
description: "K-PaaS 포털, 파이프라인, 소스 컨트롤을 설치하고 spring-music과 MSA 샘플을 파이프라인으로 배포한 과정"
---

[IaaS 환경 구성과 Kubernetes Cluster 설치](/posts/iaas-kubernetes-install/)에서 만든 클러스터에 K-PaaS 포털, 파이프라인, 소스 컨트롤을 설치한다. 그다음 포털에서 Deployment와 Service를 만들고, 파이프라인으로 spring-music을 빌드해 NodePort로 접속하는 데까지 간다. 마지막으로 마이크로서비스 네 개를 따로 빌드해 배포하고 게이트웨이 하나로 묶는다.

## 포털과 서비스 설치

### 시스템 구성도

![master와 여러 node로 된 Kubernetes Cluster에 Portal, Pipeline, Source Control, Harbor, Keycloak, Kubeflow, Vault가 올라가고 NFS나 Ceph를 쓰는 Storage Class가 연결된 구성](./images/iaas-kubernetes-install-9.svg)

각 서비스는 다음 요소로 이루어진다.

| 서비스 | 구성 요소 |
| --- | --- |
| Portal | Portal-API, Common-API, Web-UI, Terraman, Metrics-API, Portal-Broker |
| Pipeline | Pipeline-API, Common-API, Web-Pipeline, Inspection-API, Pipeline-Broker, Inspection-Svr, CI-Server, Config-Server, PostgreSQL |
| Source Control | SC-API, Web-SC, SC-Broker, SCM-Server |
| Harbor | Chartmuseum, Core, Portal, JobService, Nginx, Database, Redis 등 |
| Keycloak | Keycloak |
| Kubeflow | Ml-pipeline 등 |
| Vault | vault |

이 가운데 portal, pipeline, source control 을 설치할 것이다. 마스터 노드와 워커 노드에 열어 둘 포트는 앞 글의 설치 조건에 적은 방화벽 표와 같다.

### 설치 진행방식

가이드의 Single Cloud 배포 항목에는 다음 문서와 파일이 있다.

| 구분 | 문서와 파일 |
| --- | --- |
| 클러스터 설치 | 클러스터 설치 가이드 |
| 포털 설치 | 포털 설치 가이드, 설치 및 배포 파일, 릴리즈 파일 |
| 서비스 설치 | 파이프라인 설치 가이드, 소스 컨트롤 설치 가이드 |
| Kubeflow 튜토리얼 | Kubeflow 파이프라인 튜토리얼 가이드 |

클러스터 설치와 같은 방식으로, **k-paas cloud platform - git** 에 접속하여 설치를 진행할 것이다.

### 포털 설치

포털파트에 제공된 방식을 순차적으로 따라가면 된다. 패키지 압축파일 다운로드, 압축해제 및 확인을 진행한다. 세부 과정 가운데 봐둘 것은 다음과 같다.

- 올바른 경로에 Deployment 파일이 다운로드 되도록 만든다.

  ```bash
  # Deployment 파일 다운로드 경로 생성
  mkdir -p ~/workspace/container-platform
  cd ~/workspace/container-platform
  ```

- deployment 파일 압축 해제를 해준다.

  ```bash
  # Deployment 파일 압축 해제
  tar -xvf cp-portal-deployment-v1.5.1.tar.gz
  ```

  파일 이름의 버전은 받은 릴리즈에 맞춘다. v1.6.1 가이드에서는 `cp-portal-deployment-v1.6.1.tar.gz`이다.

- deployment 파일 디렉토리는 이렇게 구성된다.

  ```text
  cp-portal-deployment
  ├── script          # 싱글 클러스터 컨테이너 플랫폼 포털 배포 관련 변수 및 스크립트 파일 위치
  ├── script_mc       # 멀티 클러스터 컨테이너 플랫폼 포털 배포 관련 변수 및 스크립트 파일 위치
  ├── images          # 컨테이너 플랫폼 포털 이미지 파일 위치
  ├── charts          # 컨테이너 플랫폼 포털 Helm Charts 파일 위치
  ├── values_orig     # 컨테이너 플랫폼 포털 Helm Charts values 파일 위치
  ├── vault_orig      # 컨테이너 플랫폼 포털 인증 데이터 관리를 위한 Vault 배포 파일 위치
  ├── keycloak_orig   # 컨테이너 플랫폼 포털 사용자 인증 관리를 위한 Keycloak 배포 파일 위치
  └── istio_mc        # 서비스 메시 관련 파일 위치
  ```

#### 변수 파일 수정

포털을 설치할 때 넣는 변수는 다음과 같다.

| 변수 | 넣을 값 | 참고 |
| --- | --- | --- |
| `K8S_MASTER_NODE_IP` | 마스터 노드의 Public IP | 마스터 노드에 접근하기 어려우면 워커 노드의 Public IP |
| `K8S_CLUSTER_API_SERVER` | Kubernetes API Server URL | 기본은 `https://${K8S_MASTER_NODE_IP}:6443`. 6443 포트로 받는 형식이 아니면 고친다 |
| `K8S_STORAGECLASS` | StorageClass 이름 | 기본은 `cp-storageclass`. 다른 StorageClass를 쓰면 그 이름 |
| `HOST_CLUSTER_IAAS_TYPE` | IaaS 번호 | `1` AWS, `2` OPENSTACK, `3` NAVER, `4` NHN, `5` KT |
| `HOST_DOMAIN` | 호스트 도메인 | `{ingress-nginx-controller 서비스의 EXTERNAL-IP}.nip.io`. EXTERNAL-IP에 외부에서 접속할 수 없으면 그 IP에 연결한 플로팅 IP를 넣는다 |
| `PROVIDER_TYPE` | 포털 제공 타입 | 단독 배포형이라 `standalone`. v1.6.0 가이드부터는 이 변수가 없다 |

실습에서는 sh 파일을 아래와 같이 수정했다.

```bash
# COMMON VARIABLE (Please change the value of the variables below.)
K8S_MASTER_NODE_IP="<공인 IP>"                               # Kubernetes Master Node Public IP
K8S_CLUSTER_API_SERVER="https://${K8S_MASTER_NODE_IP}:6443"  # kubernetes API Server (e.g. https://${K8S_MASTER_NODE_IP}:6443)
K8S_STORAGECLASS="cp-storageclass"                           # Kubernetes StorageClass Name (e.g. cp-storageclass)
HOST_CLUSTER_IAAS_TYPE="4"                                   # Kubernetes Cluster IaaS Type ([1] AWS, [2] OPENSTACK, [3] NAVER, [4] NHN, [5] KT)
HOST_DOMAIN="<공인 IP>.nip.io"                               # Host Domain (e.g. xx.xxx.xxx.xx.nip.io)
```

`K8S_MASTER_NODE_IP`에는 기존 플로팅 IP를, `HOST_DOMAIN`에는 새로 붙인 네트워크 인터페이스의 플로팅 IP를 넣는다. `HOST_CLUSTER_IAAS_TYPE`의 `4`는 NHN Cloud에 할당된 번호다.

이때, host_domain 에서 ip 주소 뒤에 **.nip.io**를 붙이게 되면 "DNS 설정 없이도" 바로 도메인처럼 쓸 수 있게된다.

#### 설치 확인

**$ kubectl get pods -n {네임스페이스명}**을 통해서 설치된 리소스가 정상적으로 동작하는지를 확인하자. 컨테이너 플랫폼 포털 **사용자 인증**을 관리하는 **Keycloak** 리소스를 조회하면 다음과 같다.

```console
$ kubectl get pods -n keycloak
NAME                          READY   STATUS    RESTARTS   AGE
cp-keycloak-c6486d687-2xsdk   1/1     Running   0          4m40s
cp-keycloak-c6486d687-tl927   1/1     Running   0          4m40s
```

이외에도 인증 데이터를 관리하는 **Vault**, 메타 데이터(다른 데이터를 기술하기 위해 사용하는 데이터)를 관리하는 **MariaDB**를 확인할 수 있다.

ingress를 조회하면 .nip.io가 붙은 주소를 볼 수 있다. 설치된 포털 플랫폼은 **cp-portal-ingress의 hosts 정보**를 주소창에 입력하여 접속할 수 있게된다.

```console
ubuntu@mgr-cluster1:~$ kubectl get ingress -A
NAMESPACE     NAME                CLASS   HOSTS                          ADDRESS        PORTS     AGE
chartmuseum   chartmuseum         nginx   chartmuseum.<공인 IP>.nip.io   192.168.1.90   80, 443   28m
cp-portal     cp-portal-ingress   nginx   portal.<공인 IP>.nip.io        192.168.1.90   80, 443   28m
harbor        harbor-ingress      nginx   harbor.<공인 IP>.nip.io        192.168.1.90   80, 443   30m
keycloak      keycloak            nginx   keycloak.<공인 IP>.nip.io      192.168.1.90   80, 443   28m
openbao       openbao             nginx   openbao.<공인 IP>.nip.io       192.168.1.90   80, 443   31m
```

K-PaaS v1.6.1.1 가이드부터는 Vault 자리에 Vault에서 갈라져 나온 OpenBao를 쓴다. 그래서 조회 결과에도 `openbao`로 나온다.

포털에 접속하면 **CRUD를 대시보드 상에서 처리**할 수 있다.

### 파이프라인 서비스

파이프라인을 통해서는 **ci/cd 구성에 관여**할 수 있다. 배포에서 말하는 파이프라인은 소스를 빌드해서 운영환경에 올리기까지의 단계다.

![소스 컴파일 및 바이너리 제작, 자동화가 불가능한 테스트 실행, 운영환경에 배포로 이어지는 배포 파이프라인](./images/iaas-kubernetes-install-11.svg)

- 배포 파이프라인은 지속적 제공(Continuous Delivery)의 중심이 되는 요소다.
- 자동화된 빌드와 테스트 환경을 만들 때 피드백을 빨리 받으려고 빌드를 여러 단계로 나눈다.
- 단계를 나누면 시간은 늘어나지만 단계마다 검증하므로 신뢰도가 높아진다.
- 각 단계는 설정에 따라 자동이나 수동으로 실행할 수 있다.
- 빌드 시간을 줄이려고 여러 서버에서 동시에 수행할 수 있다.

### 소스 컨트롤 서비스

소스 컨트롤을 통해서는 **형상관리**를 할 수 있다. (GitHub과 비슷한 역할)

형상관리(SCM, Software Configuration Management)는 시스템 형상 요소의 기능적 특성이나 물리적 특성을 문서화하고, 그 특성의 변경을 관리하며, 변경의 과정이나 실현 상황을 기록하고 보고하여 지정된 요건이 충족되었다는 사실을 검증하는 일이다. 프로젝트를 개발하는 동안 생산성과 안정성을 높여 **좋은 품질의 소프트웨어를 생산**하고 **유지보수도 용이**하게 하는데 목적이 있다.

하는 일은 다음과 같다.

- 언제든 특정 시점의 가장 안정적인 버전을 유지할 수 있도록 변경 상태를 보이게 한다.
- 누가, 무엇을, 언제, 왜 바꿨는지 알려 준다.
- 변경을 관리해 무절제한 변경을 막고 변경에 따른 부작용을 줄인다.
- 프로젝트를 체계적이고 효율적으로 통제한다. 가시성과 추적성을 보장해 생산성과 품질을 높인다.

### 파이프라인, 소스 컨트롤 설치

포털 설치와 같은 방식으로 각자에 맞게 진행해준다. host_domain 정보도 잊지말고 변경해야 한다.

- pipeline deployment 파일 디렉토리는 이렇게 구성된다.

  ```text
  cp-pipeline-deployment
  ├── script        # 컨테이너 플랫폼 파이프라인 배포 관련 변수 및 스크립트 파일 위치
  ├── images        # 컨테이너 플랫폼 파이프라인 이미지 파일 위치
  ├── charts        # 컨테이너 플랫폼 파이프라인 Helm Charts 파일 위치
  └── values_orig   # 컨테이너 플랫폼 파이프라인 Helm Charts values 파일 위치
  ```

- source control deployment 파일 디렉토리는 이렇게 구성된다.

  ```text
  cp-source-control-deployment
  ├── script        # 컨테이너 플랫폼 소스 컨트롤 배포 관련 변수 및 스크립트 파일 위치
  ├── images        # 컨테이너 플랫폼 소스 컨트롤 이미지 파일 위치
  ├── charts        # 컨테이너 플랫폼 소스 컨트롤 Helm Charts 파일 위치
  └── values_orig   # 컨테이너 플랫폼 소스 컨트롤 Helm Charts values.yaml 파일 위치
  ```

## 사용 전 준비

### OpenBao 잠금 해제

OpenBao 파드가 다시 시작됐을 때만 필요한 작업이다. 쿠버네티스에서, OpenBao(=Vault 포크)는 프로세스/파드가 재시작되면 기본적으로 다시 sealed(잠금)상태로 올라오게 된다.

이때 **메모리에만 있던 복호화된 마스터키(root key)가 사라지기 때문**에 저장소에 암호화되어있는 데이터를 열 수 없고, 때문에 **unseal**작업이 필요하다.

> OpenBao 파드는 클러스터에서 **시크릿/자격증명/암호화의 "신뢰 중심"** 역할을 한다.
OpenBao와 연동한 앱들이 비밀번호/api key/db 계정/tls 인증서 등 **민감 정보에 접근|발급|회수**할 때 거의 이 파드를 경유하기 때문이다.

```console
ubuntu@mgr-cluster1:~$ kubectl get pods -n openbao
NAME                                      READY   STATUS    RESTARTS   AGE
openbao-0                                 0/1     Running   3          6d23h
openbao-agent-injector-6567764cc9-45r7w   0/1     Error     1          6d3h
openbao-agent-injector-6567764cc9-pv6rz   0/1     Error     0          6d23h
```

해제하기 위한 작업은 다음과 같다.

```console
 [Openbao Unseal]
#Openbao 파드가 확인되지만, 0/1로 파드가 seal되어 이용할 수 없는 것을 확인
$ kubectl get pod -n openbao
NAME                                      READY   STATUS    RESTARTS   AGE
openbao-0                                 0/1     Running   5          6d18h
openbao-agent-injector-6567764cc9-7zx8l   1/1     Running   3          4d20h

#1. 배포된 Vault의 Unseal Key 확인
$ cat ~/workspace/container-platform/cp-portal-deployment/secmg/unseal-key

#2. 'openbao-0' pod에 접속 - exec 명령어는 파드의 컨테이너 안에서 명령을 실행하는 명령어이다. 여기서는 sh를 실행해 내부로 접속한다.
$ kubectl exec -it openbao-0 -n openbao -- sh

#3. vault unseal 상태로 변경하기
##3-1. unseal 첫번째 키 입력
/ $ vault operator unseal
Unseal Key (will be hidden):  💠# 첫번째 키 입력

##3-2. unseal 두번째 키 입력
/ $ vault operator unseal
Unseal Key (will be hidden):  💠# 두번째 키 입력

/ $ exit

#4. 정상 작동 확인
$ kubectl get pod -n openbao
NAME                                      READY   STATUS    RESTARTS   AGE
openbao-0                                 1/1     Running   5          6d18h
openbao-agent-injector-6567764cc9-7zx8l   1/1     Running   3          4d20h
------------------------------------------------------------------------------------------------
```

### 동시 세션 제한 해제

현재는 session이 기본적으로 1개만 허용되는 상태로 설정되어 있다. keycloak으로 접속하여 왼쪽 위 목록(`cp-realm`, `master`)에서 cp-realm을 선택하고, Authentication 메뉴에서 User session count limiter 줄의 톱니바퀴(Settings)를 눌러 세팅을 연다.

![Keycloak 인증 단계 목록에서 User session count limiter 줄의 Settings 버튼을 가리킨 화면](./images/container-platform-hands-on-1.png)

Maximum concurrent sessions for each user의 realm 값과 client 값을 모두 -1로 설정해준다. 0이나 음수를 넣으면 제한이 꺼진다.

![realm별, client별 최대 동시 세션 수가 모두 -1로 입력된 User session count limiter 설정 화면](./images/container-platform-hands-on-2.png)

## 포털로 리소스 만들기

cli로 진행하던 관리를 포털의 대시보드로 진행해본다.

### 네임스페이스 생성

Clusters > Namespaces 화면에서 trainee00 이라는 namespace를 생성한다. 만든 네임스페이스의 상세 정보는 아래와 같다.

![trainee00 네임스페이스의 이름, UID, 레이블, 상태, 생성 시각이 나온 포털 상세 화면](./images/container-platform-hands-on-3.png)

이는 터미널 명령을 통해서 재차 확인할 수 있다.

```console
ubuntu@mgr-cluster1:~$ kubectl get ns
NAME                STATUS   AGE
chaos-mesh          Active   6d23h
chartmuseum         Active   6d23h
cp-pipeline         Active   6d23h
cp-portal           Active   6d23h
cp-source-control   Active   6d22h
default             Active   20d
harbor              Active   6d23h
ingress-nginx       Active   20d
keycloak            Active   6d23h
kube-node-lease     Active   20d
kube-public         Active   20d
kube-system         Active   20d
kyverno             Active   20d
mariadb             Active   6d23h
metallb-system      Active   20d
openbao             Active   6d23h
trainee00           Active   35s
```

### 디플로이먼트 생성

쿠버네티스에 존재하는 [deployment 생성 디폴트 코드](https://kubernetes.io/docs/concepts/workloads/controllers/deployment/#creating-a-deployment)를 다음과 같이 변경해준다.

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: soongsil-deployment #변경
  namespace: trainee00 #변경
  labels:
    app: nginx
spec:
  replicas: 5 #3->5로 변경
  selector:
    matchLabels:
      app: nginx
  template:
    metadata:
      labels:
        app: nginx
    spec:
      containers:
      - name: nginx
        image: nginx #뒷번호 지워서 최신 번호
        ports:
        - containerPort: 80
```

Workloads > Deployments 화면의 Create에서 Namespace를 고르고 위 내용을 붙여 넣은 뒤 Save를 누른다.

![Namespace에 trainee00을 고르고 YAML 칸에 디플로이먼트 내용을 넣은 포털의 Create 창](./images/container-platform-hands-on-4.png)

namespace 생성때와 마찬가지로 터미널을 통해서 확인할 수 있다.

```console
ubuntu@mgr-cluster1:~$ kubectl get pods -n trainee00
NAME                                   READY   STATUS    RESTARTS   AGE
soongsil-deployment-86c57bc6b8-4hwqt   1/1     Running   0          26s
soongsil-deployment-86c57bc6b8-87h9t   1/1     Running   0          6m57s
soongsil-deployment-86c57bc6b8-9mn4x   1/1     Running   0          6m57s
soongsil-deployment-86c57bc6b8-d2ngl   1/1     Running   0          26s
soongsil-deployment-86c57bc6b8-wrchz   1/1     Running   0          26s
```

### 서비스 생성

Services > Services 화면의 Create에서 Namespace를 trainee00으로 고르고 아래 내용을 넣는다.

```yaml
apiVersion: v1
kind: Service
metadata:
  name: soongsil-service #변경
  namespace: trainee00 #변경
spec:
  type: NodePort
  selector:
    app: nginx #변경 *중요!! selector 맞추기
  ports:
    - port: 80
      targetPort: 80
      nodePort: 30007 #3만번대(30000~32767)로 설정
```

디플로이먼트와 마찬가지로 터미널을 통해서 확인할 수 있다.

```console
ubuntu@mgr-cluster1:~$ kubectl get service -n trainee00
NAME               TYPE       CLUSTER-IP     EXTERNAL-IP   PORT(S)        AGE
soongsil-service   NodePort   10.233.9.241   <none>        80:30007/TCP   88s
```

## 파이프라인으로 애플리케이션 배포

파이프라인도 포털과 마찬가지로 작업해둔 ingress를 통해서 접속할 수 있다. 이번 실습에는 'spring-music 저장소'로 진행할 것이다.

### 파이프라인 생성

Pipeline new creation 화면에서 필수 항목인 pipeline name에 `spring-music`을 넣고 Create를 누른다. Pipeline description은 선택 항목이라 비워 뒀다. 이름은 작업할 내용과 어울리게 지어준다.

### 1. Build job

![pipeline이 0개이고 Click here to add a new task 버튼만 있는 새 파이프라인 화면](./images/container-platform-hands-on-5.png)

생성된 파이프라인은 비어있는 상태이다. 'Click here to add a new task'를 클릭한다. 처음 선택할 동작은 **Build job**이고, 실제로 빌드를 수행할 환경을 **고정/선언**하는 부분이라고 생각하자. 사용할 저장소가 Gradle 기반이고 Kubernetes 환경이므로 Configuration Detail 화면에 다음과 같이 입력했다.

| 항목 | 입력값 |
|---|---|
| My Jobs | Build job |
| Job Type (Job) | Build |
| Builder Type | Gradle |
| If this operation fails, associated jobs stop running | 체크하지 않음 |
| Build Container Type | Kubernetes |
| Container image (Harbor에 저장할 이미지 이름, 영문 소문자만 입력) | springmusic |

이 화면의 이미지 이름 칸은 영문 소문자만 받기에 `springmusic`으로 입력했다. 이미지 이름 자체에는 `-`, `_`, `.`도 쓸 수 있다.

Create a Docker File을 클릭하면 그에 맞는 도커파일이 자동생성된다. 생성된 도커파일은 아래와 같다.

```dockerfile
ADD build/libs/$buildFile $buildFile
ENV JAVA_OPTS="org.springframework.boot.loader.WarLauncher -Xms512m -Xmx1024m -XX:ReservedCodeCacheSize=240m -XX:+UseCompressedOops -Dfile.encoding=UTF-8 -XX:+UseConcMarkSweepGC -XX:SoftRefLRUPolicyMSPerMB=50 -Dsun.io.useCanonCaches=false -Djava.net.preferIPv4Stack=true -XX:+HeapDumpOnOutOfMemoryError -XX:-OmitStackTraceInFastThrow -Xverify:none"
ENTRYPOINT ["java","-jar","$buildFile"]
```

이 화면에는 베이스 이미지를 정하는 `FROM` 줄이 없다. 도커파일은 `FROM`으로 시작해야 빌드되므로 맨 위에 넣는다. 파이프라인이 기본으로 쓰던 `openjdk:8-jdk-alpine`은 도커 허브에서 더 받을 수 없어, Java 8과 Alpine을 그대로 유지하는 `FROM eclipse-temurin:8-jdk-alpine`으로 적는다. `openjdk` 공식 이미지는 지원이 끝났고, 2026년 12월 26일에 조회하면 8, 11, 17, 21 태그가 없다.

그 아래에는 소스 저장소 정보를 입력한다.

| 항목 | 입력값 |
|---|---|
| View staging information | Gradle |
| Enter Source Management Repository information | Github |
| ID, Password | 비워 둠 |
| 저장소 주소 | `https://github.com/cloudfoundry-samples/spring-music.git` |

사용할 저장소가 public 하기에 별도의 id, pw를 입력하지 않는다. 이후 BranchLookup을 클릭하면 브랜치, 트리거를 선택할 수 있다. 실습은 오류 없는 브랜치와 최상단 트리거를 사용했다.

![실행 전 상태인 1. Build job 카드 하나가 생긴 파이프라인 화면](./images/container-platform-hands-on-6.png)

save 버튼을 클릭하여 Build job이 성공적으로 생성된 것을 확인할 수 있다. 빌드잡 하단에 존재하는 add 버튼을 클릭하여 **파이프라인 구조에서 해당 작업이 종료되고 수행될 다음 동작**을 추가할 수 있다.

### 2. Static analysis

동작을 추가하기 전에, 해당 동작을 수행하기 위해 필요한 전처리 작업을 진행한다. Quality control 메뉴에는 Quality issues, Coding rules, Quality profile, Quality Gate가 있다.

소스코드의 품질 기준을 검사하는 Quality control의 quality gate 기능을 정적 분석 파트에 넣을 것이기에, 하나 만들어준다.

이제 static-analysis 를 만들자. input type의 두번째 항목이 앞서 설정한 quality gate이다.

![Job Type으로 Static-Analysis를 고르고 Input type에 Sonar way, gate, Build job을 넣은 정적 분석 작업 설정 화면](./images/container-platform-hands-on-7.png)

| Input type | 고른 값 | 정하는 것 |
|---|---|---|
| 첫 번째 | Sonar way | Quality Profile. 무엇을 검사할지 정한 규칙 묶음 |
| 두 번째 | gate | Quality Gate. 어디까지 통과로 볼지 정한 합격 기준 |
| 세 번째 | Build job | 무엇을 분석할지 정하는 입력. 앞 단계 빌드 작업의 결과 |

- Sonar way는 SonarQube가 기본으로 제공하는 규칙 묶음이다. 이 규칙을 복제하거나 수정해 만든 프로필이 있다면 여기서 골라 그 규칙으로 분석할 수 있다.
- Quality Gate에는 신규 버그 0개, 신규 취약점 0개, 신규 코드 커버리지 80% 이상 같은 조건을 걸어 둘 수 있다.
- **If this operation fails, associated jobs stop running**을 체크하면 이 작업이 실패했을 때 배포처럼 뒤에 연결된 작업의 실행이 중단된다.
- 세 번째에서 고른 빌드 작업의 소스와 컴파일 결과를 대상으로 정적 분석을 한다. 커버리지 리포트는 분석 전에 만들어져 있어야 하므로, 보통은 Build/Test → Static analysis → Quality Gate 순서가 된다. 이번 실습의 파이프라인은 정적 분석을 먼저, JUnit-Test를 그다음에 두었다.

JACOCO plugin script의 GRADLE, MAVEN을 클릭하면, 그에 대응되는 JACOCO 플러그인 적용 예시가 나온다. 빌드에서 커버리지 리포트를 만들도록 `build.gradle`이나 `pom.xml`에 추가하는 템플릿이고, 분석도구가 해당 리포트를 읽어서 내용을 검사할 수 있게 한다.

트리거도 디폴트 값으로 두고 생성한다.

### 3. JUnit-Test

테스트는 그냥 기본값으로 만들자.

| 항목 | 입력값 |
|---|---|
| My Jobs | JUnit-Test job |
| Job Type (Job) | JUnit-Test |
| If this operation fails, associated jobs stop running | 체크하지 않음 |
| Input type | 1. Build job |
| Job Trigger | Trigger when previous job is complete (이전 작업이 끝나면 실행) |

### 4. Deployment

파이프라인이 내 클러스터에 배포하려면 클러스터를 **인식**할 수 있는 수단인 **kubeconfig file**을 등록해야 한다. 내용은 `$ cat .kube/config` 명령으로 확인하고, Management -> KubeInfo Management에다가 등록하여 사용한다.

처음에는 등록된 config가 없어 `No data found.`가 나온다. 오른쪽 위의 Kube Config Register를 눌러 등록 화면으로 이동한다.

| 항목 | 입력값 |
|---|---|
| Config registration | kubeconfig |
| kube config | 출력된 kubeconfig 내용 (`apiVersion: v1`부터 끝까지) |

등록한 뒤 test 파이프라인 뒤에 **deploy** 작업유형을 만들어주자.

| 항목 | 내용 |
|---|---|
| 유형 | development, production 중 하나. 개발서버냐 운영서버냐의 차이정도가 존재한다고 한다 |
| 입력 유형 | Build job |
| 앱 이름 | 특수문자 가운데 `-`가 허용된다 |
| 앱 유형 | 프론트/백엔드 중 하나. yml파일의 tier 내용이 바뀌는 정도의 차이를 가진다 |

이렇게 해주면 배포에 사용할 deploy, service 파일이 자동생성되고, 여기서 각 파일을 수정한다.

- deploy : namespace, replica, container port(8080) 변경
- service : namespace, port, target port (8080) 변경

### 실행과 결과 확인

이렇게 디플로이까지 갖춘 파이프라인을 구성했고, 빌드잡 단계를 실행해주면 다음과 같이 순차적으로 진행된다.

![Build job은 완료, Static analysis는 Running, JUnit-Test와 Deployment는 실행 전인 파이프라인 작업 카드 네 개](./images/container-platform-hands-on-8.png)

작업이 모두 끝나면 다음과 같이 완성되는 것을 확인할 수 있다.

![Build job, Static analysis, JUnit-Test, Deployment 네 작업이 모두 완료로 바뀐 파이프라인 작업 카드](./images/container-platform-hands-on-9.png)

포털의 Services > Services 화면에서 default 네임스페이스를 보면 서비스가 생겨 있다.

| Name | Namespaces | Type | Clusters IP | Port | Created Time |
|---|---|---|---|---|---|
| spring-music-deployment-service | default | NodePort | 10.233.37.106 | 8080:31597/TCP | 2025-10-21 16:40:18 |
| kubernetes | default | ClusterIP | 10.233.0.1 | 443/TCP | 2025-09-30 16:00:20 |

배포한 어플리케이션의 서비스 노드포트는 따로 지정하지 않아서 임의로 생성되는데, 그 정보를 찾아 `http://<공인 IP>:31597`로 접속해보면 성공적으로 배포되었음을 확인할 수 있다.

![Spring Music 앱에 접속해 앨범 카드 목록이 나온 화면](./images/container-platform-hands-on-10.png)

## MSA 애플리케이션 배포

MSA 어플리케이션에서는 어떤 식으로 작업해야할지 알아보자. 실습에 사용할 저장소는 https://github.com/K-PaaS/msa-sample 이다.

### 서비스 구성

![사용자가 msa-sample-ui에 접속하면 msa-sample-gateway를 거쳐 msa-sample-api와 msa-sample-sd-api로 요청이 나뉘는 구조](./images/container-platform-msa-deploy-1.svg)

각 서비스의 역할은 다음과 같다.

- msa-sample-ui : 화면을 보여 주는 서비스
- msa-sample-gateway : api 서버 앞단에서 여러 api 서버들의 end-point를 단일화하여 라우팅, 로드밸런싱 등의 역할을 하는 게이트웨이
- msa-sample-api : 메인 화면에 들어갈 정보를 주는 api
- msa-sample-sd-api : side 화면에 들어갈 정보를 주는 api

이번에도 물론 앞의 openbao unseal 작업은 선행되어야 작업할 수 있다.

### 환경변수 배포

실습 저장소의 `resource/configmap.yml`에는 각 서비스의 주소가 환경변수로 정리되어 있다.

```yaml
apiVersion: v1
kind: ConfigMap
metadata:
  name: kpaas-msa-configmap
  namespace: default
data:
  MSA_API_URL: http://{K8S_MASTER_NODE_IP}:30010
  MSA_SD_API_URL: http://{K8S_MASTER_NODE_IP}:30014
  MSA_UI_URL: http://{K8S_MASTER_NODE_IP}:30011
  MSA_GATEWAY_URL: http://{K8S_MASTER_NODE_IP}:30012
```

`{K8S_MASTER_NODE_IP}`는 마스터 노드의 IP로 바꿔서 사용한다. 컨피그맵 정보를 포털을 통해서 등록해준다.

![포털의 Configs, ConfigMaps 화면에서 Create를 눌러 네임스페이스를 default로 두고 ConfigMap YAML을 입력한 창](./images/container-platform-msa-deploy-2.png)

![default 네임스페이스의 ConfigMap 목록에 kpaas-msa-configmap이 등록된 화면](./images/container-platform-msa-deploy-3.png)

### 저장소 생성

사용할 마이크로 서비스 어플리케이션의 각 프로젝트들을 담을 수 있도록 소스 컨트롤에 저장소를 만들어주자.

| 프로젝트 | git 주소 |
|---|---|
| msa-sample-api | https://github.com/K-PaaS/msa-sample-api.git |
| msa-sample-sd-api | https://github.com/K-PaaS/msa-sample-sd-api.git |
| msa-sample-ui | https://github.com/K-PaaS/msa-sample-ui.git |
| msa-sample-gateway | https://github.com/K-PaaS/msa-sample-gateway.git |

1. `git clone --mirror {위의 git 주소}` 명령을 통해서, 내 클러스터에서 배포할 어플리케이션들을 내려받는다.

2. 만들어진 저장소의 주소를 알아둔다.

   1. 형상관리 화면의 `레파지토리` 목록에서 만들어 둔 저장소(예: `msa-sample-sd-api`)를 누른다.
   2. `레파지토리 상세보기`의 파일(file) 탭에서 `레파지토리 클론`을 연다.
   3. `http://<공인 IP>:30092/`로 시작하는 주소가 나오면 `복사`를 누른다.

3. `git push --mirror {만들어진 저장소의 주소}` 명령을 통해서, 해당 저장소에 사용할 어플리케이션을 푸시한다.

### 실행 전 확인 사항

- 네 서비스 모두 도커파일의 베이스 이미지를 앞의 Build job에서처럼 `eclipse-temurin:8-jdk-alpine`으로 바꿔 빌드한다. 파이프라인이 만드는 도커파일을 그대로 쓰면 베이스 이미지를 받지 못해 정상적으로 배포가 안된다.
- 클러스터를 설치할 때 cp-cluster-vars 파일에서 INSTALL_KYVERNO 값을 Y로 두었기 때문에, 보안상의 이유로 플랫폼에서 제공되는 네임스페이스만 예외처리하고 나머지에 대해서는 네트워크 격리 정책이 적용되어 있다. 그래서 실습할 때, 오류가 발생할 수 있다.

### 파이프라인 설정

이후 작업은 앞에서 진행한 단일 프로젝트 작업을 병렬적으로 작업해주면 된다. 알아둘 점은 다음과 같다.

- 앞서 portal에 등록해둔 configMap 정보는 여기서 활용한다. 사용하는 yaml 파일의 **envFrom** 필드를 통해서 세팅된 환경변수를 이용한다.
- 형상관리 정보를 입력할 때, 포털에 등록해둔 저장소의 id/pw 정보를 입력한다.

![msa-sample-pipeline에 UI, GATEWAY, SD-API, API마다 Build job과 Deployment job이 하나씩, 모두 8개 등록된 화면](./images/container-platform-msa-deploy-4.png)

모두 실행해준다면, `{K8S_MASTER_NODE_IP}:30011/hello`로 접속했을 때 K-PaaS 소개 화면이 나온다. 화면의 각 부분은 서로 다른 서비스가 준 정보로 채워진다.

| 화면 위치 | 보이는 내용 | 정보를 주는 서비스 |
|---|---|---|
| 메인 | What is K-PaaS?, Background and Purpose 카드의 설명글 | msa-sample-api |
| side | Project, Tags 카드의 Container Platform, Application Platform | msa-sample-sd-api |
| 그 밖 | 맨 위 제목(K-PaaS, Welcome to K-PaaS), Project under progress 카드 | msa-sample-ui |

## 설치한 서비스 삭제

- 파이프라인

  ```console
  $ cd ~/workspace/container-platform/cp-pipeline-deployment/script
  $ chmod +x uninstall-cp-pipeline.sh
  $ ./uninstall-cp-pipeline.sh
  Are you sure you want to delete the container platform pipeline? <y/n> # y 입력
  ```

- 소스 컨트롤

  ```console
  $ cd ~/workspace/container-platform/cp-source-control-deployment/script
  $ chmod +x uninstall-cp-source-control.sh
  $ ./uninstall-cp-source-control.sh
  Are you sure you want to delete the container platform source control? <y/n> # y 입력
  ```

- 포털

  ```console
  $ cd ~/workspace/container-platform/cp-portal-deployment/script
  $ chmod +x uninstall-cp-portal.sh
  $ ./uninstall-cp-portal.sh
  Are you sure you want to delete the container platform portal? <y/n> y
  ```

  포털이 운영되는 상태에서 해당 스크립트 실행 시, 운영에 필요한 리소스가 모두 삭제되므로 유의.

## 이름이 같은 다른 파이프라인

파이프라인은 여러 공정을 이어 놓고 동시에 진행한다는 뜻으로 다른 곳에서도 쓰인다.

- 셸에서는 명령들 사이를 수직선(`|`)으로 이어, 왼쪽 명령의 출력을 오른쪽 명령의 입력으로 연결하는 것을 말한다.
- 하드웨어에서는 명령어를 겹쳐서 처리하는 방식을 말한다.

![파이프라인화가 안 된 프로세스는 명령어를 하나씩 차례로 처리하고 파이프라인화된 프로세스는 페치, 디코드, 실행, 주소변환 단계를 한 칸씩 어긋나게 겹쳐 처리하는 비교](./images/iaas-kubernetes-install-10.svg)

- 파이프라인화가 안 되면 한 번에 명령어 하나만 처리한다. 한 단계를 처리하는 동안 다른 부분은 쉰다.
- 파이프라인화하면 앞 명령어를 실행하는 중에 다음 명령어를 시작한다. 한 명령어의 한 단계를 처리하는 동안 다른 부분에서 다른 명령어의 다른 단계를 처리하므로 속도가 빨라진다.
