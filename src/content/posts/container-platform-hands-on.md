---
title: "Container Platform 사용해보기"
date: 2025-11-03T05:13:57.071+09:00
series: cloud-native
description: "K-PaaS 포털로 리소스를 만들고, 파이프라인으로 spring-music을 빌드해 배포하기."
---

컨테이너 플랫폼 구축에 대한 수행은 완료되었다. 이번에는 해당 플랫폼을 이용해서 cli로 진행하던 관리나, 이용을 대시보드로 진행해보는 실습을 진행할 것이다.

## 사전 작업

쿠버네티스에서, OpenBao(=Vault 포크)는 프로세스/파드가 재시작되면 기본적으로 다시 sealed(잠금)상태로 올라오게 된다.

> OpenBao 파드는 클러스터에서 **시크릿/자격증명/암호화의 "신뢰 중심"** 역할을 한다.
OpenBao와 연동한 앱들이 비밀번호/api key/db 계정/tls 인증서 등 **민감 정보에 접근|발급|회수**할 때 거의 이 파드를 경유하기 때문이다.

- 이때 **메모리에만 있던 복호화된 마스터키(root key)가 사라지기 때문**에 저장소에 암호화되어있는 데이터를 열 수 없고, 때문에 **unseal**작업이 필요하다.

```console
ubuntu@mgr-cluster1:~$ kubectl get pods -n openbao
NAME                                      READY   STATUS    RESTARTS   AGE
openbao-0                                 0/1     Running   3          6d23h
openbao-agent-injector-6567764cc9-45r7w   0/1     Error     1          6d3h
openbao-agent-injector-6567764cc9-pv6rz   0/1     Error     0          6d23h
```

 **해제하기 위한 작업** 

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

----

그리고 현재는 session이 기본적으로 1개만 허용되는 상태로 설정되어 있다.

>keycloak으로 접속하여
>cp-realm을 선택하고
>Authentication 메뉴에서, User session count limiter의 세팅에서

realm은 왼쪽 위 목록(`cp-realm`, `master`)에서 고르고, 세팅은 User session count limiter 줄의 톱니바퀴(Settings)를 누르면 열린다.

![Keycloak 인증 단계 목록에서 User session count limiter 줄의 Settings 버튼을 가리킨 화면](./images/container-platform-hands-on-1.png)

Maximum concurrent sessions for each user per keycloak client 값을 -1로 설정해준다. 0이나 음수를 넣으면 제한이 꺼진다.

![realm별, client별 최대 동시 세션 수가 모두 -1로 입력된 User session count limiter 설정 화면](./images/container-platform-hands-on-2.png)

### 포털 사용

Clusters > Namespaces 화면에서 만든 네임스페이스의 상세 정보는 아래와 같다.

![trainee00 네임스페이스의 이름, UID, 레이블, 상태, 생성 시각이 나온 포털 상세 화면](./images/container-platform-hands-on-3.png)

> trainee00 이라는 namespace를 생성한다.
- 이는 터미널 명령을 통해서 재차 확인할 수 있다.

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

#### 디플로이먼트 생성

> https://kubernetes.io/docs/concepts/workloads/controllers/deployment/#creating-a-deployment
쿠버네티스에 존재하는 deployment 생성 디폴트 코드를 다음과 같이 변경해준다.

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

> namespace 생성때와 마찬가지로 터미널을 통해서 확인할 수 있다.

```console
ubuntu@mgr-cluster1:~$ kubectl get pods -n trainee00
NAME                                   READY   STATUS    RESTARTS   AGE
soongsil-deployment-86c57bc6b8-4hwqt   1/1     Running   0          26s
soongsil-deployment-86c57bc6b8-87h9t   1/1     Running   0          6m57s
soongsil-deployment-86c57bc6b8-9mn4x   1/1     Running   0          6m57s
soongsil-deployment-86c57bc6b8-d2ngl   1/1     Running   0          26s
soongsil-deployment-86c57bc6b8-wrchz   1/1     Running   0          26s
```

#### 서비스 생성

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

> 디플로이먼트와 마찬가지로 진행할 수 있고,
이 또한 터미널을 통해서 확인할 수 있다.

```console
ubuntu@mgr-cluster1:~$ kubectl get service -n trainee00
NAME               TYPE       CLUSTER-IP     EXTERNAL-IP   PORT(S)        AGE
soongsil-service   NodePort   10.233.9.241   <none>        80:30007/TCP   88s
```

### 파이프라인 사용

파이프라인도 포털과 마찬가지로 작업해둔 ingress를 통해서 접속할 수 있다. 이번 실습에는 'spring-music 레포지토리'로 진행할 것이다.

#### **파이프라인 생성**

Pipeline new creation 화면에서 필수 항목인 pipeline name에 `spring-music`을 넣고 Create를 누른다. Pipeline description은 선택 항목이라 비워 뒀다.

- 작업할 내용과 어울리는 이름을 지어준다.

##### Build job

![pipeline이 0개이고 Click here to add a new task 버튼만 있는 새 파이프라인 화면](./images/container-platform-hands-on-5.png)

생성된 파이프라인은 비어있는 상태이다. 'Click here to add a new task'를 클릭한다. Configuration Detail 화면에 입력한 값은 다음과 같다.

| 항목 | 입력값 |
|---|---|
| My Jobs | Build job |
| Job Type (Job) | Build |
| Builder Type | Gradle |
| If this operation fails, associated jobs stop running | 체크하지 않음 |
| Build Container Type | Kubernetes |
| Container image (Harbor에 저장할 이미지 이름, 영문 소문자만 입력) | springmusic |

처음 선택할 동작은 **Build job**이다.
실제로 빌드를 수행할 환경을 **고정/선언**하는 부분이라고 생각하자.
아래 작업을 수행하고 create docker file을 클릭하면 그에 맞는 도커파일이 자동생성된다.
- 사용할 레포지토리가 Gradle 기반이고, Kubernetes환경.
이 화면의 이미지 이름 칸은 영문 소문자만 받기에 위와 같이 입력했다. 이미지 이름 자체에는 `-`, `_`, `.`도 쓸 수 있다.

Create a Docker File을 클릭해 생성된 도커파일은 아래와 같다.

```dockerfile
ADD build/libs/$buildFile $buildFile
ENV JAVA_OPTS="org.springframework.boot.loader.WarLauncher -Xms512m -Xmx1024m -XX:ReservedCodeCacheSize=240m -XX:+UseCompressedOops -Dfile.encoding=UTF-8 -XX:+UseConcMarkSweepGC -XX:SoftRefLRUPolicyMSPerMB=50 -Dsun.io.useCanonCaches=false -Djava.net.preferIPv4Stack=true -XX:+HeapDumpOnOutOfMemoryError -XX:-OmitStackTraceInFastThrow -Xverify:none"
ENTRYPOINT ["java","-jar","$buildFile"]
```

이 화면에는 베이스 이미지를 정하는 `FROM` 줄이 없다. 도커파일은 `FROM`으로 시작해야 빌드되므로 맨 위에 넣는다. 파이프라인이 기본으로 쓰던 `openjdk:8-jdk-alpine`은 도커 허브에서 더 받을 수 없어 `FROM eclipse-temurin:8-jdk-alpine`으로 적는다.

그 아래에는 소스 저장소 정보를 입력한다.

| 항목 | 입력값 |
|---|---|
| View staging information | Gradle |
| Enter Source Management Repository information | Github |
| ID, Password | 비워 둠 |
| 저장소 주소 | `https://github.com/cloudfoundry-samples/spring-music.git` |

사용할 레포지토리가 public 하기에 별도의 id, pw를 입력하지 않는다.

> 이후 BranchLookup을 클릭하면
브랜치, 트리거를 선택할 수 있다.
- 실습은 오류 없는 브랜치와 최상단 트리거를 사용했다.

![실행 전 상태인 1. Build job 카드 하나가 생긴 파이프라인 화면](./images/container-platform-hands-on-6.png)

save 버튼을 클릭하여 Build job이 성공적으로 생성된 것을 확인할 수 있다. 빌드잡 하단에 존재하는 add 버튼을 클릭하여 **파이프라인 구조에서 해당 작업이 종료되고 수행될 다음 동작**을 추가할 수 있다.

##### static-analysis

동작을 추가하기 전에, 해당 동작을 수행하기 위해 필요한 전처리 작업을 진행한다. Quality control 메뉴에는 Quality issues, Coding rules, Quality profile, Quality Gate가 있다.

소스코드의 품질 기준을 검사하는 Quality control의 quality gate 기능을 정적 분석 파트에 넣을 것이기에, 하나 만들어준다.
- 실제로는 정적인 코드를 분석할 무언가가 들어갈 것

![Job Type으로 Static-Analysis를 고르고 Input type에 Sonar way, gate, Build job을 넣은 정적 분석 작업 설정 화면](./images/container-platform-hands-on-7.png)

이제 static-analysis 를 만들자.
- input type의 두번째 항목이 앞서 설정한 quality gate이다.

| Input type | 고른 값 | 정하는 것 |
|---|---|---|
| 첫 번째 | Sonar way | Quality Profile. 무엇을 검사할지 정한 규칙 묶음 |
| 두 번째 | gate | Quality Gate. 어디까지 통과로 볼지 정한 합격 기준 |
| 세 번째 | Build job | 무엇을 분석할지 정하는 입력. 앞 단계 빌드 작업의 결과 |

- Sonar way는 SonarQube가 기본으로 제공하는 규칙 묶음이다. 이 규칙을 복제하거나 수정해 만든 프로필이 있다면 여기서 골라 그 규칙으로 분석할 수 있다.
- Quality Gate에는 신규 버그 0개, 신규 취약점 0개, 신규 코드 커버리지 80% 이상 같은 조건을 걸어 둘 수 있다.
- **If this operation fails, associated jobs stop running**을 체크하면 이 작업이 실패했을 때 배포처럼 뒤에 연결된 작업의 실행이 중단된다.
- 세 번째에서 고른 빌드 작업의 소스와 컴파일 결과를 대상으로 정적 분석을 한다. 커버리지 리포트는 분석 전에 만들어져 있어야 하므로, 보통은 Build/Test → Static analysis → Quality Gate 순서가 된다. 이번 실습의 파이프라인은 정적 분석을 먼저, JUnit-Test를 그다음에 두었다.

JACOCO plugin script의 GRADLE, MAVEN을 클릭하면, 그에 대응되는 JACOCO 플러그인 적용 예시가 나온다.
> JACOCO plugin script (GRADLE/MAVEN) 는
빌드에서 커버리지 리포트를 만들도록 `build.gradle`이나 `pom.xml`에 추가하는 템플릿이다.
- 분석도구가 해당 리포트를 읽어서 내용을 검사할 수 있게 한다.

트리거도 디폴트 값으로 두고 생성한다.

##### 테스트

| 항목 | 입력값 |
|---|---|
| My Jobs | JUnit-Test job |
| Job Type (Job) | JUnit-Test |
| If this operation fails, associated jobs stop running | 체크하지 않음 |
| Input type | 1. Build job |
| Job Trigger | Trigger when previous job is complete (이전 작업이 끝나면 실행) |

테스트는 그냥 기본값으로 만들자.

#### 배포

위 파이프라인에 내가 배포할 클러스터를 지정해줘야 한다. 이는 해당 파이프라인이 내 클러스터를 **인식**할 수 있는 수단이 필요하다고 할 수 있다. 알아챌 수 있는 수단 : **kubeconfig file**

파이프라인에 해당 내용이 입력되어야,
해당 파이프라인이 나의 클러스터에 배포를 할 수 있다.

**kubeconfig 파일 확인하는 법**
- $ cat .kube/config 명령 입력

해당 파일을 위 환경에서 사용하기 위해서는
Management -> KubeInfo Management에다가 config를 등록하여 사용한다.

처음에는 등록된 config가 없어 `No data found.`가 나온다. 오른쪽 위의 Kube Config Register를 눌러 등록 화면으로 이동한다.

| 항목 | 입력값 |
|---|---|
| Config registration | kubeconfig |
| kube config | 출력된 kubeconfig 내용 (`apiVersion: v1`로 시작) |

앞서 출력된 내용(apiVersion부터 끝까지)을 넣어준다.

----

test 파이프라인 뒤에 **deploy** 작업유형을 만들어주자.

유형 선택은 development, production 중 하나를 고를 수 있는데,
이건 개발서버냐 운영서버냐의 차이정도가 존재한다고 한다.

입력유형은 빌드잡

앱 이름은 특수문자 가운데 `-`가 허용된다.

앱 유형은 프론트/백엔드로 설정 가능하다.
- 유형설정을 통해서 yml파일의 tier 내용이 바뀌는 정도의 차이를 가진다.

이렇게 해주면 배포에 사용할 deploy, service 파일이 자동생성되고,
여기서 각 파일을 수정한다.
- deploy : namespace, replica, container port(8080) 변경
- service : namespace, port, target port (8080) 변경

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
