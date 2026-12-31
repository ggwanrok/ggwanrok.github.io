---
title: "Kubernetes Resource 관리 3 - Service와 Ingress"
date: 2025-12-10T21:29:07.082+09:00
series: cloud-native
description: "ClusterIP, NodePort, LoadBalancer 타입의 Service로 Pod에 접속하고, Ingress로 주소와 경로에 따라 여러 Service를 나누는 방법."
---

Deployment로 파드를 여러 개 배포해도 어디로 접속해야 하는지는 정해지지 않는다. 파드의 IP는 파드가 다시 만들어질 때마다 바뀌고, 파드마다 IP가 달라 요청을 나눠 보내기도 어렵다.

이 글에서는 [Kubernetes Resource 관리 2 - Pod, ReplicaSet, Deployment](/posts/kubernetes-2-pod-deployment/)에서 다룬 Deployment에 Service를 붙여 접속한다. ClusterIP, NodePort, LoadBalancer 타입으로 접속할 수 있는 범위를 클러스터 안에서 밖으로 넓히고, Ingress로 주소와 경로에 따라 여러 Service를 나눈다. 실습은 `default`와 `secloudit-namespace` 네임스페이스에서 진행한다.

## Service의 역할과 타입

Service는 여러 파드 앞에서 요청을 받아 나눠 보낸다.

![Service 하나가 Pod 세 개로 요청을 나눠 보내고, 각 Pod에는 Container 두 개와 Volume이 있는 구조](./images/kubernetes-3-service-ingress-2.svg)

- 라벨이 맞는 Pod들을 묶어 단일 엔드포인트를 제공하는 기능이다. 타입은 ClusterIP, NodePort, LoadBalancer, ExternalName이 있다. 이 가운데 ExternalName은 Pod를 묶거나 클러스터 IP를 갖지 않고, 외부 DNS 이름으로 연결한다.
- 클러스터 내부에서 고정된 IP를 갖는다. Pod가 바뀌어도 서비스의 IP는 변하지 않기 때문에 클러스터 내/외부와의 통신이 계속 유지된다.
- Pod 간의 로드밸런싱을 지원하고, 포트를 여러 개 여는 멀티 포트도 지원한다.

## ClusterIP로 클러스터 안에서 접속하기

**ClusterIP**는 클러스터 안의 파드끼리 통신할 때 쓰는 타입이다.

먼저 접속을 받을 Deployment를 작성한다.

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: secloudit-deployment
  namespace: default
  labels:
    app: hello
spec:
  replicas: 3
  selector:
    matchLabels:
      app: hello
  template:
    metadata:
      labels:
        app: hello
    spec:
      containers:
      - name: nginx
        image: nginxdemos/hello:plain-text
        ports:
        - name: http
          containerPort: 80
          protocol: TCP
```

Service는 `app: hello` 라벨이 붙은 파드를 골라 8080 포트로 받은 요청을 파드의 80 포트로 보낸다.

```yaml
apiVersion: v1
kind: Service
metadata:
  name: secloudit-service
  namespace: default
  labels:
    app: hello
spec:
  type: ClusterIP
  ports:
  - name: http
    protocol: TCP
    port: 8080
    targetPort: 80
  selector:
    app: hello
```

위 YAML을 배포한 뒤 조회한다.

**Service 목록 조회**

```console
$ kubectl get service -o wide
NAME                TYPE        CLUSTER-IP     EXTERNAL-IP   PORT(S)    AGE   SELECTOR
secloudit-service   ClusterIP   10.233.42.71   <none>        8080/TCP   6s    app=hello
```

내 클러스터에서 조회한 결과는 아래와 같다.

```console
NAME                TYPE        CLUSTER-IP      EXTERNAL-IP   PORT(S)    AGE   SELECTOR
secloudit-service   ClusterIP   10.233.12.139   <none>        8080/TCP   54s   app=hello
```

**Pod 목록 조회**

```console
$ kubectl get pod -o wide
NAME                                    READY   STATUS    RESTARTS   AGE     IP               NODE                     NOMINATED NODE   READINESS GATES
secloudit-deployment-56854d999c-7hlzd   1/1     Running   0          2m51s   10.233.88.5      secloudit-k8s-worker-1   <none>           <none>
secloudit-deployment-56854d999c-7tqvm   1/1     Running   0          2m51s   10.233.78.176    secloudit-k8s-worker-2   <none>           <none>
secloudit-deployment-56854d999c-pbwfw   1/1     Running   0          2m51s   10.233.100.187   secloudit-k8s-worker-3   <none>           <none>
```

**Service 접속 확인**

```console
$ curl 10.233.42.71:8080
Server address: 10.233.88.5:80
Server name: secloudit-deployment-56854d999c-7hlzd
Date: 27/Oct/2025:05:10:24 +0000
URI: /
Request ID: c2e10cccb451ce7f1b2a08ae48fc577c

Server address: 10.233.100.187:80
Server name: secloudit-deployment-56854d999c-pbwfw
Date: 27/Oct/2025:05:12:07 +0000
URI: /
Request ID: 2e4a57dc1705e72f4d4d67e04f1b6047

Server address: 10.233.78.176:80
Server name: secloudit-deployment-56854d999c-7tqvm
Date: 27/Oct/2025:05:12:19 +0000
URI: /
Request ID: f80f0e2ce4da268eb47e3d26ea998502
```

Service IP와 Port 번호로 여러 번 요청하면 세 개의 Pod가 번갈아 응답한다. ClusterIP 타입이라 배포한 클러스터 안에서만 접근할 수 있다. 다음은 파드 안에서 서비스 이름으로 접근해 본 것이다.

**Pod를 만들어 컨테이너에서 접속**

```bash
# kubectl run -it {POD_NAME} --image={IMAGE}:{VERSION} bash
$ kubectl run -it secloudit-pod-test --image=posquit0/doraemon bash
```

```console
$ curl secloudit-service:8080
Server address: 10.233.88.5:80
Server name: secloudit-deployment-56854d999c-7hlzd
Date: 27/Oct/2025:05:13:48 +0000
URI: /
Request ID: abaec589d74371351f174551bd29585d
```

Service 이름 대신 Service IP로 요청해도 된다. 내 클러스터에서 Service IP로 접속한 결과는 다음과 같다. 출력의 `Warning`은 파드가 Pod Security 기준에 맞지 않는다는 경고이고, 파드는 그대로 만들어진다. 자세한 뜻은 [Kubernetes Resource 관리 1 - Node와 Namespace](/posts/kubernetes-1-node-namespace/)에 있다.

```console
ubuntu@mgr-cluster1:~/202511$ kubectl run -it secloudit-pod-test --image=posquit0/doraemon bash
Warning: would violate PodSecurity "restricted:v1.32": allowPrivilegeEscalation != false (container "secloudit-pod-test" must set securityContext.allowPrivilegeEscalation=false), unrestricted capabilities (container "secloudit-pod-test" must set securityContext.capabilities.drop=["ALL"]), runAsNonRoot != true (pod or container "secloudit-pod-test" must set securityContext.runAsNonRoot=true), seccompProfile (pod or container "secloudit-pod-test" must set securityContext.seccompProfile.type to "RuntimeDefault" or "Localhost")
If you don't see a command prompt, try pressing enter.
root@secloudit-pod-test:/# curl 10.233.12.139:8080
Server address: 10.233.92.94:80
Server name: secloudit-deployment-56854d999c-hd7zg
Date: 25/Nov/2025:07:16:59 +0000
URI: /
Request ID: 2bc2d3fdaabd78374612151e68eaec35
root@secloudit-pod-test:/# curl 10.233.12.139:8080
Server address: 10.233.75.60:80
Server name: secloudit-deployment-56854d999c-kwwqd
Date: 25/Nov/2025:07:17:00 +0000
URI: /
Request ID: be14af437f3cf706dfad905be48f714d
root@secloudit-pod-test:/# curl 10.233.12.139:8080
Server address: 10.233.71.53:80
Server name: secloudit-deployment-56854d999c-2ksk2
Date: 25/Nov/2025:07:17:01 +0000
URI: /
Request ID: 4166e864841360186623e8ddaf86af63
```

## NodePort로 클러스터 밖에서 접속하기

NodePort는 모든 노드에 같은 포트를 열어 클러스터 밖의 요청을 받는 타입이다.

![서버 외부의 요청이 nodePort, 서비스의 port, 파드의 targetPort를 차례로 거쳐 Nginx의 컨테이너 포트에 닿는 구조](./images/kubernetes-3-service-ingress-1.svg)

외부 요청은 nodePort, Service의 port, 컨테이너의 targetPort를 차례로 거쳐 파드에 닿는다.

**Deployment 생성**

```bash
# kubectl create deployment {DEPLOYMENT_NAME} --image={IMAGE_NAME}:{VERSION} --port={PORT} --replicas={REPLICAS_NUMBER} --namespace {NAMESPACE_NAME}
$ kubectl create deployment secloudit-deployment --image=nginx:1.26 --port=80 --replicas=2 --namespace secloudit-namespace
```

**Deployment 조회**

```bash
# kubectl get deployment --namespace {NAMESPACE_NAME}
$ kubectl get deployment --namespace secloudit-namespace
```

상세 조회 명령은 [Kubernetes Resource 관리 2 - Pod, ReplicaSet, Deployment](/posts/kubernetes-2-pod-deployment/)와 같다.

**Service 생성**

```bash
# kubectl expose deployment {DEPLOYMENT_NAME} --type={SERVICE_TYPE} --port={PORT_NUMBER} --target-port={TARGET_PORT_NUMBER} --name={SERVICE_NAME} --namespace {NAMESPACE_NAME}
$ kubectl expose deployment secloudit-deployment --type=NodePort --port 80 --target-port=80 --name=secloudit-service --namespace secloudit-namespace
```

**Service 조회**

```bash
# 목록 조회
# kubectl get service --namespace {NAMESPACE_NAME}
$ kubectl get service --namespace secloudit-namespace

# 상세 조회
# kubectl describe service {SERVICE_NAME} --namespace {NAMESPACE_NAME}
$ kubectl describe service secloudit-service --namespace secloudit-namespace
```

`kubectl get svc`로 서비스의 노드포트 번호를 확인하고, 브라우저에서 `{KUBERNETES_IP}:{NODE_PORT}`로 접속하면 nginx 기본 화면(`Welcome to nginx!`)이 나온다. 여기서 `KUBERNETES_IP`는 서비스의 ClusterIP가 아니라 노드의 IP다.

클러스터 밖에서 접속하려면 워커 노드에 플로팅 IP가 필요할 수 있다. 플로팅 IP는 인스턴스에 1:1로 연결하는 공인 IP다. 워커 노드에 달면 외부에서 그 노드에 바로 접속할 수 있지만, 외부에 열리는 지점도 그만큼 늘어나므로 필요한 노드에만 연결한다.

노드포트 번호는 `kubectl edit svc {service name}`으로 바꿀 수 있다.

## LoadBalancer로 External-IP 받기

ClusterIP 실습과 리소스 이름은 같고 라벨은 다르다. Deployment의 selector는 만든 뒤 바꿀 수 없어 그대로 적용하면 거부되므로, 그때 만든 것을 먼저 지운다.

```bash
$ kubectl delete deployment/secloudit-deployment service/secloudit-service --namespace default
```

Deployment를 다시 작성한다.

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: secloudit-deployment
  namespace: default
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
      - name: nginx
        image: nginx
        ports:
        - containerPort: 80
```

Service의 `type`에는 `LoadBalancer`를 적는다.

```yaml
apiVersion: v1
kind: Service
metadata:
  name: secloudit-service
  namespace: default
spec:
  type: LoadBalancer
  selector:
    app: nginx
  ports:
    - port: 80
      targetPort: 80
```

LoadBalancer 타입 Service를 만들면 MetalLB가 클러스터를 설치할 때 정한 IP 대역에서 하나를 골라 External-IP로 준다. 클러스터를 설치할 때 마스터 노드에 추가한 두 번째 네트워크 인터페이스는 로드밸런서가 아니라, ingress-nginx 서비스의 External-IP로 온 요청을 노드가 받게 하는 통로다. 플로팅 IP는 그 네트워크 인터페이스를 외부에 연결한다.

**Service 목록 조회**

```console
$ kubectl get service -o wide
NAME                TYPE           CLUSTER-IP     EXTERNAL-IP     PORT(S)        AGE     SELECTOR
secloudit-service   LoadBalancer   10.233.59.10   10.107.43.116   80:30252/TCP   5m39s   app=nginx
```

ClusterIP 타입과 달리 **EXTERNAL-IP**에 값이 있다. 로드밸런서 서비스가 노출하는 이 IP는 서브넷 대역의 내부 IP다.

> 쿠버네티스에는 로드밸런서 구현이 들어 있지 않다. 클라우드가 제공하는 로드밸런서나 MetalLB 같은 구현체가 있어야 External-IP가 생성된다.

외부에서 접속하려면 이 IP로 네트워크 인터페이스를 만들어 마스터 노드에 연결하고, 그 인터페이스에 플로팅 IP를 할당한다.

다음 `lb-service`의 External-IP를 외부에 연결한다.

```console
NAME         TYPE           CLUSTER-IP      EXTERNAL-IP     PORT(S)        AGE
lb-service   LoadBalancer   10.233.45.205   192.168.1.150   80:32460/TCP   103m
```

NHN Cloud 콘솔의 네트워크 인터페이스 생성 화면에서 사설 IP를 위의 External-IP와 같은 값으로 지정한다.

| 항목 | 입력값 |
|---|---|
| 이름 | lb-mgr-test |
| VPC | Default Network (192.168.0.0/16) |
| 서브넷 | `<서브넷 이름>` (192.168.1.0/24) |
| 사설 IP | 지정, 192.168.1.150 |
| 가상 IP | 사용 안 함 |
| 보안 | 사용 |
| 보안 그룹 | default |

default 보안 그룹의 규칙은 [IaaS 환경 구성과 Kubernetes Cluster 설치](/posts/iaas-kubernetes-install/)에 적은 표와 같다. 여기에는 TCP 포트 전체(1 - 65535)를 모든 주소에 연 수신 규칙이 있다. 실제 서비스에서는 필요한 포트만 열어야 한다. External-IP에 연결한 공인 IP로 `{PUBLIC_IP}:{PORT_NUMBER}`에 접속하면 nginx 기본 화면이 나온다.

Ingress 실습에서 같은 이름을 다시 쓰므로 지우고 넘어간다.

```bash
$ kubectl delete deployment/secloudit-deployment service/secloudit-service --namespace default
```

## Ingress의 역할

Service를 하나씩 외부에 여는 대신, Ingress 하나로 요청을 받아 여러 Service로 나눌 수 있다.

![외부 트래픽이 Ingress로 들어와 경로에 따라 SERVICE-1과 SERVICE-2로 나뉘고, 각 Service가 Pod 세 개로 이어지는 구조](./images/kubernetes-3-service-ingress-3.svg)

- HTTP(S) 기반의 L7 로드밸런싱 기능을 제공하며, 외부에서 쿠버네티스 클러스터 내부로 들어오는 요청을 규칙에 따라 Service로 보낸다.
- 외부에서 클러스터의 애플리케이션에 접근할 때 관문(Gateway) 역할을 한다. Deployment에 바로 연결하지 않고 Service를 거쳐 Pod로 접근한다.

HTTPS로 접속하면 Ingress가 암호화를 풀고 Service에는 HTTP로 넘기는 구성을 많이 쓴다. 암호화를 푸는 위치를 정하는 기준은 [TLS와 HTTPS](/posts/network-tls-https/)에서 다룬다.

Ingress를 사용하려면 Ingress 컨트롤러가 미리 설치되어 있어야 한다. 이 실습에서는 `ingress-nginx-controller`를 사용하고, 설치 여부는 `ingress-nginx` 네임스페이스의 Service 목록으로 확인할 수 있다. `ingress-nginx`는 [2026년 3월에 유지보수가 끝나](https://kubernetes.io/blog/2025/11/11/ingress-nginx-retirement/) 보안 수정도 더 나오지 않는다. 새로 구성한다면 Gateway API나 다른 Ingress 컨트롤러를 사용한다.

```console
# kubectl get service --namespace={NAMESPACE_NAME}
$ kubectl get service --namespace=ingress-nginx
NAME                                 TYPE           CLUSTER-IP      EXTERNAL-IP     PORT(S)                      AGE
ingress-nginx-controller             LoadBalancer   10.233.26.180   192.168.9.222   80:31080/TCP,443:31443/TCP   14d
ingress-nginx-controller-admission   ClusterIP      10.233.18.235   <none>          443/TCP                      14d
```

## Ingress로 Service 하나 연결하기

hosts 파일에 사용할 도메인 주소를 먼저 등록해야 한다. 등록하기 어렵다면 이 절은 건너뛰어도 된다.

### Deployment와 Service 만들기

Ingress가 요청을 보낼 Deployment와 ClusterIP 타입의 Service를 만든다.

```bash
# kubectl create deployment {DEPLOYMENT_NAME} --image={IMAGE_NAME}:{VERSION} --port={PORT} --replicas={REPLICAS_NUMBER}
$ kubectl create deployment secloudit-deployment --image=nginx --port 80 --replicas 3
```

```bash
# kubectl expose deployment {DEPLOYMENT_NAME} --port={PORT_NUMBER} --target-port={TARGET_PORT_NUMBER} --name={SERVICE_NAME} --type={SERVICE_TYPE}
$ kubectl expose deployment secloudit-deployment --port 80 --target-port 80 --name secloudit-service --type=ClusterIP
```

### Ingress 만들기

도메인으로 들어온 요청을 앞에서 만든 Service에 연결한다.

```bash
# kubectl create ingress secloudit-ingress --class=nginx --rule="{HOST}/{PATH}={SERVICE}:{PORT}"
$ kubectl create ingress secloudit-ingress --class=nginx --rule="secloudit.ingress.com/*=secloudit-service:80"
```

- 사용할 도메인 주소는 `--rule`에 적는다.
  - `/*` : 루트 주소와 그 아래 경로 전체를 뜻한다. `*`를 빼면 pathType이 Exact가 되어 `/` 하나만 맞는다.
  - `=` 뒤 : 연계될 서비스와 접근 포트번호

### 도메인으로 접속하기

Ingress에서 설정한 도메인 주소를 사용하여 브라우저에서 `http://{DOMAIN}`으로 접속하면 nginx 기본 화면이 나온다.

## Ingress로 여러 Service 나누기

### Deployment와 Service 준비하기

이 절에서 계속 사용할 Grafana, hello, httpd의 Deployment와 Service를 배포한다.

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: grafana
  labels:
    app: "grafana"
spec:
  replicas: 1
  selector:
    matchLabels:
      app: "grafana"
  template:
    metadata:
      labels:
        app: "grafana"
    spec:
      containers:
      - name: grafana
        image: grafana/grafana:latest
        ports:
        - name: http
          containerPort: 3000
---
apiVersion: v1
kind: Service
metadata:
  name: grafana
  labels:
    app: "grafana"
spec:
  type: ClusterIP
  ports:
  - name: http
    protocol: TCP
    port: 80
    targetPort: 3000
  selector:
    app: "grafana"
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: hello
spec:
  replicas: 3
  selector:
    matchLabels:
      app: hello
  template:
    metadata:
      name: hello
      labels:
        app: hello
    spec:
      containers:
      - name: nginx
        image: nginxdemos/hello:plain-text
        ports:
        - name: http
          containerPort: 80
          protocol: TCP
---
apiVersion: v1
kind: Service
metadata:
  name: hello
  labels:
    app: hello
spec:
  type: ClusterIP
  ports:
  - name: http
    protocol: TCP
    port: 8080
    targetPort: 80
  selector:
    app: hello
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: httpd
  labels:
    app: "httpd"
spec:
  replicas: 1
  selector:
    matchLabels:
      app: "httpd"
  template:
    metadata:
      labels:
        app: "httpd"
    spec:
      containers:
      - name: httpd
        image: httpd:latest
        ports:
        - name: http
          containerPort: 80
---
apiVersion: v1
kind: Service
metadata:
  name: httpd
  labels:
    app: "httpd"
spec:
  type: ClusterIP
  ports:
  - name: http
    protocol: TCP
    port: 80
    targetPort: 80
  selector:
    app: "httpd"
```

### 경로로 나누기

주소의 경로에 따라 `/hello`, `/`, `/httpd`를 서로 다른 Service에 연결한다.

```yaml
apiVersion: networking.k8s.io/v1
kind: Ingress
metadata:
  name: path
  annotations:
    nginx.ingress.kubernetes.io/rewrite-target: /
spec:
  ingressClassName: nginx
  rules:
  - http:
      paths:
      - path: /hello
        pathType: Prefix
        backend:
          service:
            name: hello
            port:
              name: http
  - http:
      paths:
      - path: /
        pathType: Prefix
        backend:
          service:
            name: grafana
            port:
              name: http
  - http:
      paths:
      - path: /httpd
        pathType: Prefix
        backend:
          service:
            name: httpd
            port:
              name: http
```

- ingressClassName을 nginx로 한다면 어노테이션(`nginx.ingress.kubernetes.io/rewrite-target`)은 ingress-nginx 컨트롤러가, 스펙은 쿠버네티스가 정한 형식이므로 이름을 그대로 쓴다.
  - `rewrite-target`의 값 `/`는 서비스로 넘길 때의 경로다. `/hello`로 들어온 요청은 `/hello/abc` 같은 하위 경로까지 모두 서비스에 `/`로 전달된다. 경로가 이미 `/`인 grafana 규칙은 바뀌지 않고 들어온 경로 그대로 전달된다.
- `rules`의 하위 필드로 접근 URL마다 연결할 서비스를 정한다.
  - grafana는 기본적으로 루트로 요청을 받아 `/login`으로 리다이렉트하는 구조라서 루트에 배치했다.

경로를 바꿔 요청하면 서로 다른 서비스가 응답한다.

```console
ubuntu@mgr-cluster1:~/prac$ curl <공인 IP>:31080/hello
Server address: <Pod IP>:80
Server name: hello-58ffcf5569-qsd2s
Date: 11/Dec/2025:10:57:33 +0000
URI: /
Request ID: 0cb0bc46d97902870ab090e6f2b524c1
ubuntu@mgr-cluster1:~/prac$ curl <공인 IP>:31080/httpd
<!DOCTYPE HTML PUBLIC "-//W3C//DTD HTML 4.01//EN" "http://www.w3.org/TR/html4/strict.dtd">
<html>
<head>
<title>It works! Apache httpd</title>
</head>
<body>
<p>It works!</p>
</body>
</html>
ubuntu@mgr-cluster1:~/prac$ curl <공인 IP>:31080/grafana
<a href="/login?redirectTo=%2Fgrafana">Found</a>.
```

### host로 나누기

서비스마다 다른 도메인 주소를 쓰려면 규칙마다 `host`를 적는다.

```yaml
apiVersion: networking.k8s.io/v1
kind: Ingress
metadata:
  name: host
  annotations:
    nginx.ingress.kubernetes.io/rewrite-target: /
spec:
  ingressClassName: nginx
  rules:
  - host: hello.{공인IP주소}.nip.io
    http:
      paths:
      - path: /
        pathType: Prefix
        backend:
          service:
            name: hello
            port:
              name: http
  - host: grafana.{공인IP주소}.nip.io
    http:
      paths:
      - path: /
        pathType: Prefix
        backend:
          service:
            name: grafana
            port:
              name: http
  - host: httpd.{공인IP주소}.nip.io
    http:
      paths:
      - path: /
        pathType: Prefix
        backend:
          service:
            name: httpd
            port:
              name: http
```

`host`에 적은 grafana 주소로 접속하면 `/login`으로 넘어가면서 Grafana 로그인 화면이 나온다. 주소에 노드의 공인 IP를 적었다면 앞의 요청처럼 노드포트 `:31080`을 붙이고, ingress-nginx의 External-IP에 연결한 공인 IP를 적었다면 포트 없이 접속한다.

![Welcome to Grafana 문구 아래 사용자 이름과 비밀번호 입력칸이 있는 Grafana 로그인 화면](./images/kubernetes-3-service-ingress-4.png)

### 하나의 host에서 경로로 나누기

`host` 하나를 함께 쓰고, 그 아래 경로로 서비스를 나눌 수도 있다.

```yaml
apiVersion: networking.k8s.io/v1
kind: Ingress
metadata:
  name: path
  annotations:
    nginx.ingress.kubernetes.io/rewrite-target: /
spec:
  ingressClassName: nginx
  rules:
  - host: ingress-practice.{공인 IP}.nip.io
    http:
      paths:
      - path: /hello
        pathType: Prefix
        backend:
          service:
            name: hello
            port:
              name: http
      - path: /
        pathType: Prefix
        backend:
          service:
            name: grafana
            port:
              name: http
      - path: /httpd
        pathType: Prefix
        backend:
          service:
            name: httpd
            port:
              name: http

```

`host`에 적은 주소로 접속하면 루트(`/`)에 연결한 Grafana로 이어져, 앞과 같은 로그인 화면이 `/login`에서 나온다.

### 서비스 추가하기

추가할 서비스를 배포한 뒤 Ingress 경로에 그 service.name을 적어 적용한다. 여기서는 Nginx를 추가한다. `secloudit.ingress.com`에 연결했던 Service와 이름이 같으므로, 그 실습을 했다면 그때 만든 것을 먼저 지운다.

```bash
$ kubectl delete deployment/secloudit-deployment service/secloudit-service ingress/secloudit-ingress --namespace default
```

Deployment와 Service를 배포한다.

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: nginx-deployment
  labels:
    app: nginx
spec:
  replicas: 1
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
        image: nginx:latest
        ports:
        - containerPort: 80
---
apiVersion: v1
kind: Service
metadata:
  name: secloudit-service   # Ingress가 가리키는 이름과 일치해야 함
  labels:
    app: nginx
spec:
  type: ClusterIP
  selector:
    app: nginx              # Deployment의 라벨과 일치해야 함
  ports:
  - name: http              # Ingress가 찾는 port name과 일치해야 함
    protocol: TCP
    port: 80
    targetPort: 80
```

Ingress는 하나의 host에서 경로로 나눈 앞의 YAML을 사용한다. `paths` 끝에 다음 경로를 더해 다시 적용한다.

```yaml
      - path: /nginx
        pathType: Prefix
        backend:
          service:
            name: secloudit-service
            port:
              name: http
```

`host`에 적은 주소 뒤에 `/nginx`를 붙여 접속하면 추가한 nginx의 기본 화면이 나온다.

![Welcome to nginx! 제목과 설치 안내 문구가 나온 nginx 기본 화면](./images/kubernetes-3-service-ingress-5.png)

## 실습 리소스 지우기

[Kubernetes Resource 관리 4 - Volume](/posts/kubernetes-4-volume/)에서 같은 이름을 다시 쓰고, Grafana는 초기 관리자 계정 그대로 외부에 열려 있으므로 만든 리소스를 모두 지운다.

```bash
$ kubectl delete deployment/secloudit-deployment service/secloudit-service --namespace secloudit-namespace
$ kubectl delete deployment/secloudit-deployment service/secloudit-service ingress/secloudit-ingress --ignore-not-found --namespace default
$ kubectl delete ingress/path ingress/host deployment/grafana deployment/hello deployment/httpd deployment/nginx-deployment --ignore-not-found --namespace default
$ kubectl delete service/grafana service/hello service/httpd pod/secloudit-pod-test --ignore-not-found --namespace default
```

## 정리

- 클러스터 안의 파드끼리만 호출하는 서비스는 ClusterIP로 둔다. Ingress 뒤에 두는 Service도 이 타입이면 된다.
- 외부에서 잠깐 확인할 때는 NodePort를 쓰고, 노드의 IP 대신 따로 받은 IP로 서비스를 열어야 하면 LoadBalancer를 쓴다.
- 외부에 열 HTTP 서비스가 둘 이상이면 Ingress를 앞에 둔다. 서비스가 루트 경로를 써야 하면 `host`로, 주소를 하나만 쓸 수 있으면 경로로 나눈다.
- 접속되지 않으면 Service의 `selector`와 파드의 라벨, `targetPort`와 컨테이너의 포트, Ingress에 적은 Service와 포트의 이름을 차례로 맞춰 본다.

다음 글 [Kubernetes Resource 관리 4 - Volume](/posts/kubernetes-4-volume/)에서는 파드가 사라져도 데이터가 남도록 저장소를 연결하는 방법을 다룬다.
