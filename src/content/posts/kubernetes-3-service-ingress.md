---
title: "Kubernetes Resource 관리 3 - Service와 Ingress"
date: 2025-12-10T21:29:07.082+09:00
series: cloud-native
description: "NodePort, ClusterIP, LoadBalancer Service와 Ingress로 클러스터 안팎에서 Pod에 접속하기."
---

## Network


![서버 외부의 요청이 nodePort, 서비스의 port, 파드의 targetPort를 차례로 거쳐 Nginx의 컨테이너 포트에 닿는 구조](./images/kubernetes-3-service-ingress-1.svg)

- 외부로부터의 파드까지 접근방법은 위와 같다.

이를 위해서 service를 nodePort로 붙여줄 것이다.
또한 여기서 그치는 것이 아니라, 로드밸런서를 통해서 외부에서의 접근을 작업할 수 있도록 해볼 것이다.

이를 위해서 service, ingress 리소스에 대해서 더 알아보자.

### Service

![Service 하나가 Pod 세 개로 요청을 나눠 보내고, 각 Pod에는 Container 두 개와 Volume이 있는 구조](./images/kubernetes-3-service-ingress-2.svg)

- 라벨이 맞는 Pod들을 묶어 단일 엔드포인트를 제공하는 기능이다. 타입은 ClusterIP, NodePort, LoadBalancer, ExternalName이 있다. 이 가운데 ExternalName은 Pod를 묶거나 클러스터 IP를 갖지 않고, 외부 DNS 이름으로 연결한다.
- 클러스터 내부에서 고정된 IP를 갖는다. Pod가 바뀌어도 서비스의 IP는 변하지 않기 때문에 클러스터 내/외부와의 통신이 계속 유지된다.
- Pod 간의 로드밸런싱을 지원하고, 포트를 여러 개 여는 멀티 포트도 지원한다.

#### 실습 1 : NodePort를 이용한 Nginx 접속

**Deployment 생성**

```bash
# kubectl create deployment {DEPLOYMENT_NAME} --image={IMAGE_NAME}:{VERSION} --port={PORT} --replicas={REPLICAS_NUMBER} --namespace {NAMESPACE_NAME}
$ kubectl create deployment secloudit-deployment --image=nginx:1.26 --port=80 --replicas=2 --namespace secloudit-namespace
```

**Deployment 조회**

```bash
# 목록 조회
# kubectl get deployment --namespace {NAMESPACE_NAME}
$ kubectl get deployment --namespace secloudit-namespace

# 상세 조회
# kubectl describe deployment {DEPLOYMENT_NAME} --namespace {NAMESPACE_NAME}
$ kubectl describe deployment secloudit-deployment --namespace secloudit-namespace
```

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

- kubectl get svc 를 통해서 해당 서비스에 부여되어 있는 nodeport 번호와 쿠버네티스 아이피를 통해서 접근할 수 있다.

브라우저에서 `{KUBERNETES_IP}:{NODE_PORT}`로 접속하면 nginx 기본 화면(`Welcome to nginx!`)이 나온다. 여기서 `KUBERNETES_IP`는 서비스의 ClusterIP가 아니라 노드의 IP다.

- 또한 **kubectl edit svc {service name}** 명령을 통해 노드포트 번호를 내 의도대로 변경할 수 있다.

#### 실습 2 : ClusterIP 타입 사용

**ClusterIP** : 내부 파드들 네트워킹에서 사용되는 타입이다.

- Deployment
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

- Service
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


위의 yaml 파일을 배포해주면 성공적으로 서비스가 생성된다.

**Pod 목록 조회**

```console
$ kubectl get pod -o wide
NAME                                    READY   STATUS    RESTARTS   AGE     IP               NODE                     NOMINATED NODE   READINESS GATES
secloudit-deployment-56854d999c-7hlzd   1/1     Running   0          2m51s   10.233.88.5      secloudit-k8s-worker-1   <none>           <none>
secloudit-deployment-56854d999c-7tqvm   1/1     Running   0          2m51s   10.233.78.176    secloudit-k8s-worker-2   <none>           <none>
secloudit-deployment-56854d999c-pbwfw   1/1     Running   0          2m51s   10.233.100.187   secloudit-k8s-worker-3   <none>           <none>
```

파드가 잘 뜨는 것을 확인할 수 있다.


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

Service IP와 Port 번호로 여러 번 요청하면 배포된 세 개의 Pod를 번갈아 가면서 접근하는 것을 확인할 수 있다. ClusterIP 타입이라 배포한 클러스터 안에서만 접근할 수 있다. 다음은 파드 안에서 서비스 이름으로 접근해 본 것이다.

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

Pod를 만들고 그 컨테이너 안에서 Service 이름(또는 Service IP)과 Port 번호로 요청하면 Pod로 접근하는 것을 확인할 수 있다.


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

클러스터 내부에서 파드를 만들어 접속을 진행해보면 연결된 deployment에서의 각 pod들에 대해서 잘 접근됨을 확인할 수 있다.


#### 실습 3 : LoadBalancer 타입 사용

실습 2와 리소스 이름은 같고 라벨은 다르다. Deployment의 selector는 만든 뒤 바꿀 수 없어 그대로 적용하면 거부되므로, 실습 2에서 만든 것을 먼저 지운다.

```bash
$ kubectl delete deployment/secloudit-deployment service/secloudit-service --namespace default
```

- Deployment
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
- Service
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

LoadBalancer 타입 Service를 만들면 MetalLB가 클러스터를 설치할 때 정한 IP 대역에서 하나를 골라 External-IP로 준다. 쿠버네티스 실습 초반부에 클러스터 환경을 구축하면서 마스터 노드에 달아준 두번째 네트워크 인터페이스는 **로드밸런서**가 아니라, ingress-nginx 서비스의 External-IP로 온 요청을 노드가 받게 하는 통로다. 플로팅 IP는 그 네트워크 인터페이스를 외부에 연결한다.

**Service 목록 조회**

```console
$ kubectl get service -o wide
NAME                TYPE           CLUSTER-IP     EXTERNAL-IP     PORT(S)        AGE     SELECTOR
secloudit-service   LoadBalancer   10.233.59.10   10.107.43.116   80:30252/TCP   5m39s   app=nginx
```

위의 yaml 파일을 배포해주면 위와 같은 형태의 LoadBalancer Service가 생성된다.


여기선 **external-ip**라는 특이점이 존재한다.
이를 통해서 로드밸런서 서비스는 외부에 하나의 ip를 노출하게 되고,
결과적으로 서브넷 대역 ip를 노출하게 되는 것이다.

물론! 이 또한 내부 ip이다.

> 쿠버네티스에는 로드밸런서 구현이 들어 있지 않다. 클라우드가 제공하는 로드밸런서나 MetalLB 같은 구현체가 있어야 External-IP가 생성된다.

성공적으로 접속하기 위해선, 해당 ip에 대해서 네트워크 인터페이스를 지정하고, 해당 네트워크 인터페이스에 플로팅 IP를 할당하여 접근하도록 한다.

**실습 자료**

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

고른 default 보안 그룹의 규칙은 다음과 같다.

| 방향 | IP 프로토콜 | 포트 범위 | Ether | 원격 |
|---|---|---|---|---|
| 수신 | 임의 | - | IPv6 | default |
| 송신 | 임의 | - | IPv6 | ::/0 (CIDR) |
| 송신 | 임의 | - | IPv4 | 0.0.0.0/0 (CIDR) |
| 수신 | 임의 | - | IPv4 | default |
| 수신 | TCP | 1 - 65535 | IPv4 | 0.0.0.0/0 (CIDR) |

마지막 규칙은 TCP 포트 전체를 모든 주소에 연 것이다. 실제 서비스에서는 필요한 포트만 열어야 한다. External-IP에 연결한 공인 IP로 `{PUBLIC_IP}:{PORT_NUMBER}`에 접속하면 nginx 기본 화면이 나온다.

- 이를 통해 성공적으로 로드밸런서 서비스를 이용하여 nginx 접속을 진행했다.

아래 Ingress 실습에서 같은 이름을 다시 쓰므로 지우고 넘어간다.

```bash
$ kubectl delete deployment/secloudit-deployment service/secloudit-service --namespace default
```

### Ingress

![외부 트래픽이 Ingress로 들어와 경로에 따라 SERVICE-1과 SERVICE-2로 나뉘고, 각 Service가 Pod 세 개로 이어지는 구조](./images/kubernetes-3-service-ingress-3.svg)

- HTTP(S) 기반의 L7 로드밸런싱 기능을 제공하며, 외부에서 쿠버네티스 클러스터 내부로 들어오는 요청을 규칙에 따라 Service로 보낸다.
- 외부에서 쿠버네티스에서 실행 중인 애플리케이션에 접근하기 위한 일종의 관문(Gateway) 같은 역할을 한다. Deployment에 바로 연결하는 것이 아니라 Service를 거쳐 Pod로 접근한다.

#### 실습 1 : Nginx 접속하기

> 실습 1을 진행하기 위해서는 hosts 파일에 사용할 도메인주소를 등록해둬야 한다.
뒤의 실습으로만 진행해봐도 충분하다.

##### Deployment 배포

```bash
# kubectl create deployment {DEPLOYMENT_NAME} --image={IMAGE_NAME}:{VERSION} --port={PORT} --replicas={REPLICAS_NUMBER}
$ kubectl create deployment secloudit-deployment --image=nginx --port 80 --replicas 3
```

##### Service 배포

```bash
# kubectl expose deployment {DEPLOYMENT_NAME} --port={PORT_NUMBER} --target-port={TARGET_PORT_NUMBER} --name={SERVICE_NAME} --type={SERVICE_TYPE}
$ kubectl expose deployment secloudit-deployment --port 80 --target-port 80 --name secloudit-service --type=ClusterIP
```

##### Ingress 배포

```bash
# kubectl create ingress secloudit-ingress --class=nginx --rule="{HOST}/{PATH}={SERVICE}:{PORT}"
$ kubectl create ingress secloudit-ingress --class=nginx --rule="secloudit.ingress.com/*=secloudit-service:80"
```

- 사용할 Domain 주소를 rule field를 통해서 채운다.
  - `/*={@@}` : 루트 주소와 그 아래 경로 전체에 대한 의미. `*`를 빼면 pathType이 Exact가 되어 `/` 하나만 맞는다.
  - @@ : 연계될 서비스와 접근 포트번호
  
##### 접속

Ingress에서 설정한 도메인 주소를 사용하여 브라우저에서 `http://{DOMAIN}`으로 접속하면 nginx 기본 화면이 나온다.


#### 실습 2 : Ingress를 통한 여러 Service 연계

##### 실습 2와 실습 3, 실습 4에서 사용할 Deployment, Service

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

##### Ingress 배포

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
- ingressClassName을 nginx로 한다면
어노테이션(`nginx.ingress.kubernetes.io/rewrite-target`)은 ingress-nginx 컨트롤러가, 스펙은 쿠버네티스가 정한 형식이기에 이름을 그대로 사용하자.
  - `rewrite-target`의 값 `/`는 서비스로 넘길 때의 경로다. `/hello`로 들어온 요청이 서비스에는 `/`로 전달된다. 경로가 이미 `/`인 grafana 규칙은 바뀌지 않고 들어온 경로 그대로 전달된다.

- rules 의 하위 필드들을 통해서 접근 url에 따른 연계 서비스로의 연결을 지원한다.

  - grafana를 루트로 배치하는 이유 : 기본적으로 루트로 받아서 /login 으로 리다이렉트 되는 구조이기 때문이다.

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

> Ingress를 사용하려면 Ingress 컨트롤러가 미리 설치되어 있어야 한다. 이 실습에서는 `ingress-nginx-controller`를 사용하고, 설치 여부는 `ingress-nginx` 네임스페이스의 Service 목록으로 확인할 수 있다.
> `ingress-nginx`는 [2026년 3월에 유지보수가 끝나](https://kubernetes.io/blog/2025/11/11/ingress-nginx-retirement/) 보안 수정도 더 나오지 않는다. 새로 구성한다면 Gateway API나 다른 Ingress 컨트롤러를 사용한다.

```console
# kubectl get service --namespace={NAMESPACE_NAME}
$ kubectl get service --namespace=ingress-nginx
NAME                                 TYPE           CLUSTER-IP      EXTERNAL-IP     PORT(S)                      AGE
ingress-nginx-controller             LoadBalancer   10.233.26.180   192.168.9.222   80:31080/TCP,443:31443/TCP   14d
ingress-nginx-controller-admission   ClusterIP      10.233.18.235   <none>          443/TCP                      14d
```

#### 실습 3 : host를 지정한 Ingress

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

`host`에 적은 grafana 주소로 접속하면 `/login`으로 넘어가면서 Grafana 로그인 화면이 나온다.

![Welcome to Grafana 문구 아래 사용자 이름과 비밀번호 입력칸이 있는 Grafana 로그인 화면](./images/kubernetes-3-service-ingress-4.png)

#### 실습 4 : 공통된 Host 를 사용하여 세부 주소로 서비스를 분할하는 경우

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

`host`에 적은 주소로 접속하면 루트(`/`)에 연결한 Grafana로 이어져, 실습 3과 같은 로그인 화면이 `/login`에서 나온다. 이렇게 여러가지 방법으로 게이트웨이 역할을 하는 인그레스의 사용법을 알아보았다.

>아래와 같은 방식으로, 추가로 사용하고 싶은 서비스를 배포해준 뒤 (아래의 경우 Nginx)
Ingress 경로에 의도한 service.name을 기입하여 적용하여 사용할 수 있다.
- Deployment & Service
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
---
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
  - name: http              # 중요: Ingress에서 port name: http를 찾으므로 꼭 넣어줘야 함!
    protocol: TCP
    port: 80
    targetPort: 80
```
- Ingress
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
      - path: /nginx
        pathType: Prefix
        backend:
          service:
            name: secloudit-service
            port:
              name: http
```
- Result

`host`에 적은 주소 뒤에 `/nginx`를 붙여 접속하면 추가한 nginx의 기본 화면이 나온다.

![Welcome to nginx! 제목과 설치 안내 문구가 나온 nginx 기본 화면](./images/kubernetes-3-service-ingress-5.png)

뒤의 편에서 같은 이름을 다시 쓰므로, 실습이 끝나면 지운다.

```bash
$ kubectl delete deployment/secloudit-deployment service/secloudit-service --namespace secloudit-namespace
$ kubectl delete deployment/secloudit-deployment service/secloudit-service ingress/secloudit-ingress --ignore-not-found --namespace default
```
