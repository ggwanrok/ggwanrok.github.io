---
title: "Kubernetes Resource 관리 5 - StatefulSet, DaemonSet"
date: 2025-12-10T20:40:33.160+09:00
series: cloud-native
description: "파드마다 고정된 이름과 저장소를 주는 StatefulSet과 Headless Service, 노드마다 파드를 하나씩 두는 DaemonSet을 배포하는 방법."
---

Deployment로 데이터베이스를 여러 개 띄우면 모든 파드가 같은 PVC를 쓰고, 파드가 다시 만들어질 때마다 이름도 바뀐다. 노드마다 하나씩 있어야 하는 로그 수집기를 Deployment로 배포하면 한 노드에 파드가 몰리고 어떤 노드에는 하나도 없을 수 있다.

이 글에서는 파드마다 이름과 저장소를 고정하는 StatefulSet과, 모든 노드에 파드를 하나씩 두는 DaemonSet을 배포한다. StatefulSet은 Deployment와 다른 점을 먼저 비교하고, 파드를 지목해 호출하는 Headless Service를 확인한 뒤, [Kubernetes Resource 관리 4 - Volume](/posts/kubernetes-4-volume/)에서 다룬 정적 프로비저닝으로 파드마다 저장소를 연결한다. 실습은 `secloudit-namespace`에서 진행하고, DaemonSet만 `kube-system`에 배포한다.

## StatefulSet의 특징

상태가 있는 애플리케이션을 배포하고 관리하기 위한 리소스다. 파드가 고유한 네트워크 ID와 스토리지를 가지며, 번호 순서대로 생성되고 줄일 때는 역순으로 삭제된다.

![StatefulSet이 Pod 세 개를 관리하고 Pod마다 자기 Volume을 따로 가지는 구조](./images/kubernetes-5-statefulset-daemonset-1.svg)

MSA라고 해서 모든 서비스가 상태가 없는(Stateless) 것은 아니다. 각 마이크로서비스는 보통 자신만의 데이터 저장소(DB, Redis, Kafka 등)를 가지는데, 이 저장소를 쿠버네티스에 올릴 때 StatefulSet을 주로 사용한다. Deployment와 비교하면 다음과 같다.

- **고유한 이름**
  - Deployment: 파드 이름 끝에 `78f9c`처럼 무작위 문자열이 붙는다. 죽어서 새로 만들어지면 `a1b2c`처럼 다른 이름이 되어, 어느 파드가 어느 파드였는지 구분할 수 없다.
  - StatefulSet: `mysql-0`, `mysql-1`, `mysql-2`처럼 순서대로 고정된 번호가 붙는다. 죽었다가 다시 만들어져도 여전히 `mysql-0`이다.
  - MSA 활용: DB를 이중화(Primary-Replica)할 때 0번은 Primary, 1번과 2번은 Replica로 역할을 나눌 수 있다. 역할은 StatefulSet이 정해 주는 것이 아니라, 고정된 번호를 보고 애플리케이션 설정에서 나눈다.
- **고정된 스토리지**
  - Deployment: 파드가 죽어서 새로 만들어지면 `emptyDir`는 빈 디스크로 시작한다. PVC를 쓰면 데이터는 남지만, 모든 파드가 같은 PVC를 써서 파드마다 따로 줄 수 없다.
  - StatefulSet: `mysql-0`이 쓰던 디스크(PVC)는 `mysql-0`이 다시 만들어져도 그대로 다시 연결된다.
  - MSA 활용: 데이터가 사라지면 안 되는 DB나 메시지 큐(Kafka)의 데이터를 유지하는 데 사용한다.
- **순차적 배포**
  - StatefulSet: 기본 설정에서는 0번이 준비(Ready)될 때까지 기다렸다가 1번을 띄우고, 1번이 준비되면 2번을 띄운다. 파드 수를 줄일 때는 반대로 번호가 큰 파드부터 종료한다.
  - MSA 활용: 클러스터를 구축할 때 마스터 노드를 먼저 띄우고 워커 노드를 붙이는 것처럼 순서가 중요한 시스템에 적합하다.

## Headless Service로 파드 지목하기

각 스테이트풀 파드는 고유의 식별자를 부여받아 수행되므로, Deployment의 파드처럼 로드밸런싱하지 않고 **Headless Service**를 통해서 파드를 지목하여 호출하는 구조가 적합하다. Headless Service는 대표 IP(ClusterIP)가 없는 서비스다. 대표 IP를 거치는 로드밸런싱이 없고, 클라이언트가 원하는 파드에 직접 연결한다.

| 구분 | 일반 Service (ClusterIP) | Headless Service |
|---|---|---|
| 설정 | 대표 IP(ClusterIP) 하나를 받는다 | YAML에 `clusterIP: None`을 적어 대표 IP를 받지 않는다 |
| 서비스 이름을 DNS로 조회한 결과 | 대표 IP | 연결된 파드들의 개별 IP 주소 목록 |
| 연결 | `10.10.10.1`로 요청하면 `pod-A`나 `pod-B` 중 하나로 연결된다(로드밸런싱) | 파드를 골라 직접 연결한다 |
| 특정 파드 지목 | `mysql-0`에만 연결하고 싶어도 지목할 수 없다 | `mysql-0`을 지목해서 통신할 수 있다 |

StatefulSet과 함께 사용하면 DNS에 `파드이름.서비스이름` 형식의 주소가 파드마다 등록된다. 예를 들면 `mysql-0.secloudit-service`, `mysql-1.secloudit-service`다. 이 짧은 주소는 같은 네임스페이스 안에서 쓰고, 전체 주소는 `파드이름.서비스이름.네임스페이스.svc.cluster.local` 형식이다.

## StatefulSet 배포하기

먼저 저장소 없이 StatefulSet만 배포해 파드의 이름과 생성 순서를 확인한다.

```yaml
apiVersion: apps/v1
kind: StatefulSet
metadata:
  name: secloudit-statefulset
  namespace: secloudit-namespace
spec:
  serviceName: "secloudit-service"
  replicas: 3
  updateStrategy:
    type: OnDelete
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
        image: nginx:1.21
```

`serviceName` 필드에는 Headless Service의 이름을 적는다. 이 예제에서는 Service를 아직 만들지 않아 파드별 DNS 주소는 생기지 않는다. `updateStrategy`의 `OnDelete`는 템플릿을 바꿔도 파드를 직접 지울 때까지 교체하지 않는 방식이다.

**CLI를 이용한 생성**

```bash
# kubectl create --filename {FILE_NAME}
$ kubectl create --filename statefulset.yaml
```

**배포 후 확인**

```console
$ kubectl get pods --namespace secloudit-namespace
NAME                      READY   STATUS    RESTARTS   AGE
secloudit-statefulset-0   1/1     Running   0          10s
secloudit-statefulset-1   1/1     Running   0          6s
secloudit-statefulset-2   1/1     Running   0          2s
```

파드마다 고유한 번호가 붙고, 0번부터 차례로 생성됐다.

## 파드마다 저장소 연결하기

StatefulSet의 파드마다 자기 노드의 저장소를 정적 프로비저닝으로 연결한다.

![워커 노드 세 대에 걸친 StatefulSet의 Pod가 각각 PVC와 PV를 거쳐 자기 노드의 /mnt/common에 연결되는 정적 프로비저닝 구조](./images/kubernetes-5-statefulset-daemonset-2.svg)

앞의 `secloudit-statefulset`은 아래 예제와 같은 `app: nginx` 라벨을 쓴다. 남겨 두면 아래 Headless Service가 그 파드까지 함께 고르므로 지우고 시작한다.

```bash
$ kubectl delete statefulset secloudit-statefulset --namespace secloudit-namespace
```

### StorageClass 만들기

[Kubernetes Resource 관리 4 - Volume](/posts/kubernetes-4-volume/)에서 만든 `secloudit-storageclass`가 남아 있다면 먼저 지운다. StorageClass의 `provisioner`, `reclaimPolicy`, `volumeBindingMode`는 만든 뒤 바꿀 수 없어, 같은 이름으로 적용하면 거부된다.

```bash
$ kubectl delete storageclass secloudit-storageclass --ignore-not-found
```

이번에는 파드가 배치될 때 PV를 바인딩하도록 `volumeBindingMode`를 `WaitForFirstConsumer`로 적는다.

```yaml
kind: StorageClass
apiVersion: storage.k8s.io/v1
metadata:
  name: secloudit-storageclass
provisioner: kubernetes.io/no-provisioner
volumeBindingMode: WaitForFirstConsumer
```

### PV 만들기

PV마다 `claimRef`에 묶일 PVC의 이름을 적고, `nodeAffinity`로 노드를 하나씩 정한다.

```yaml
# 첫 번째 PV
apiVersion: v1
kind: PersistentVolume
metadata:
  name: secloudit-pv-0
  labels:
    type: local
spec:
  storageClassName: secloudit-storageclass
  claimRef:
    name: seclouditvolume-seclouditsts-0
    namespace: secloudit-namespace
  capacity:
    storage: 10Gi
  accessModes:
    - ReadWriteOnce
  local:
    path: /mnt/common
  nodeAffinity:
    required:
      nodeSelectorTerms:
      - matchExpressions:
        - key: kubernetes.io/hostname
          operator: In
          values:
          - mgr-cluster2
---
# 두 번째 PV
apiVersion: v1
kind: PersistentVolume
metadata:
  name: secloudit-pv-1
  labels:
    type: local
spec:
  storageClassName: secloudit-storageclass
  claimRef:
    name: seclouditvolume-seclouditsts-1
    namespace: secloudit-namespace
  capacity:
    storage: 10Gi
  accessModes:
    - ReadWriteOnce
  local:
    path: /mnt/common
  nodeAffinity:
    required:
      nodeSelectorTerms:
      - matchExpressions:
        - key: kubernetes.io/hostname
          operator: In
          values:
          - mgr-cluster3
---
# 세 번째 PV
apiVersion: v1
kind: PersistentVolume
metadata:
  name: secloudit-pv-2
  labels:
    type: local
spec:
  storageClassName: secloudit-storageclass
  claimRef:
    name: seclouditvolume-seclouditsts-2
    namespace: secloudit-namespace
  capacity:
    storage: 10Gi
  accessModes:
    - ReadWriteOnce
  local:
    path: /mnt/common
  nodeAffinity:
    required:
      nodeSelectorTerms:
      - matchExpressions:
        - key: kubernetes.io/hostname
          operator: In
          values:
          - mgr-cluster4
```

PV를 쓰려면 각 노드에 **/mnt/common** 경로가 있고 권한도 부여되어 있어야 한다.

### PVC 만들기

StatefulSet은 `템플릿 이름-파드 이름`으로 된 PVC가 이미 있으면 새로 만들지 않고 그것을 쓴다. 여기서는 그 이름(`seclouditvolume-seclouditsts-0` 등)으로 PVC를 미리 만들어 둔다. 아래 StatefulSet의 `volumeClaimTemplates`에 적는 용량도 이 PVC와 같게 맞춘다.

```yaml
# 첫 번째 PVC
apiVersion: v1
kind: PersistentVolumeClaim
metadata:
  name: seclouditvolume-seclouditsts-0
  namespace: secloudit-namespace
spec:
  storageClassName: secloudit-storageclass
  accessModes:
    - ReadWriteOnce
  resources:
    requests:
      storage: 5Gi

---
# 두 번째 PVC
apiVersion: v1
kind: PersistentVolumeClaim
metadata:
  name: seclouditvolume-seclouditsts-1
  namespace: secloudit-namespace
spec:
  storageClassName: secloudit-storageclass
  accessModes:
    - ReadWriteOnce
  resources:
    requests:
      storage: 5Gi

---
# 세 번째 PVC
apiVersion: v1
kind: PersistentVolumeClaim
metadata:
  name: seclouditvolume-seclouditsts-2
  namespace: secloudit-namespace
spec:
  storageClassName: secloudit-storageclass
  accessModes:
    - ReadWriteOnce
  resources:
    requests:
      storage: 5Gi
```

### Headless Service 만들기

StatefulSet의 `serviceName`에 적을 Headless Service다.

```yaml
apiVersion: v1
kind: Service
metadata:
  name: secloudit-service
  namespace: secloudit-namespace
  labels:
    app: nginx
spec:
  ports:
  - port: 80
    name: secloudit-port
  clusterIP: None
  selector:
    app: nginx
```

**clusterIP: None**을 적으면 Headless Service로 동작한다.

### StatefulSet에 저장소 연결하기

앞에서 만든 PVC와 Headless Service를 사용하는 StatefulSet을 배포한다.

```yaml
apiVersion: apps/v1
kind: StatefulSet
metadata:
  name: seclouditsts
  namespace: secloudit-namespace
spec:
  serviceName: "secloudit-service"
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
      - name: secloudit-container
        image: busybox
        command: ['sh', '-c', 'echo "Platform as a service!" > /mnt/secloudit.log && sleep 3600']
        volumeMounts:
        - name: seclouditvolume
          mountPath: /mnt
  volumeClaimTemplates:
  - metadata:
      name: seclouditvolume
    spec:
      accessModes: [ "ReadWriteOnce" ]
      storageClassName: "secloudit-storageclass"
      resources:
        requests:
          storage: 5Gi
```

StatefulSet까지 배포하면 각 파드와 연결된 노드의 저장소에 로그 파일이 생긴다.

```console
ubuntu@mgr-cluster2:/mnt/common$ ls
secloudit.log
ubuntu@mgr-cluster2:/mnt/common$ cat secloudit.log
Platform as a service!
```

```console
ubuntu@mgr-cluster3:/mnt/common$ ls
secloudit.log
ubuntu@mgr-cluster3:/mnt/common$ cat secloudit.log
Platform as a service!
```

```console
ubuntu@mgr-cluster4:~$ cd /mnt/common/
ubuntu@mgr-cluster4:/mnt/common$ cat secloudit.log
Platform as a service!
```


## DaemonSet으로 노드마다 파드 두기

ReplicaSet은 파드의 수만 맞추지만, DaemonSet은 노드마다 파드를 하나씩 둔다.

![DaemonSet은 노드 1, 2, 3에 Pod를 하나씩 두고, ReplicaSet은 노드 1에 두 개, 노드 3에 한 개를 두고 노드 2에는 두지 않은 구조](./images/kubernetes-5-statefulset-daemonset-3.svg)

- 클러스터 전체 노드에 특정 파드를 실행할 때 사용하는 컨트롤러다.
- 성능 수집, 로그 수집, 스토리지 서비스처럼 노드마다 배치해야 하는 파드가 필요할 때 사용한다.

다음은 로그 수집기인 fluentd를 모든 노드에 배포하는 DaemonSet이다.

```yaml
apiVersion: apps/v1
kind: DaemonSet
metadata:
  name: secloudit-daemonset
  namespace: kube-system  #로그 수집기는 관리용 파드나 설정에 해당되므로 kube-system 네임스페이스로 지정
  labels:
    k8s-app: fluentd-logging
spec:
  selector:
    matchLabels:
      name: fluentd-elasticsearch
  template:
    metadata:
      labels:
        name: fluentd-elasticsearch
    spec:
      tolerations: # 이 톨러레이션(toleration)은 데몬셋이 컨트롤 플레인 노드에서 실행될 수 있도록 만든다.
      - key: node-role.kubernetes.io/control-plane
        operator: Exists
        effect: NoSchedule
      - key: node-role.kubernetes.io/master
        operator: Exists
        effect: NoSchedule
      containers:
      - name: secloudit-container
        image: quay.io/fluentd_elasticsearch/fluentd:v2.5.2
        volumeMounts:
        - name: secloudit-log
          mountPath: /var/log
      terminationGracePeriodSeconds: 30
      volumes:
      - name: secloudit-log
        hostPath:
          path: /var/log
```

위의 yaml 파일을 배포하고 조회한 결과는 다음과 같다.

```console
$ kubectl get pods --namespace kube-system -o wide
NAME                        READY   STATUS    RESTARTS   AGE   IP               NODE                 NOMINATED NODE   READINESS GATES
secloudit-daemonset-gg8r6   1/1     Running   0          8s    10.233.100.162   secloudit-master-1   <none>           <none>
secloudit-daemonset-h89z8   1/1     Running   0          8s    10.233.78.170    secloudit-master-2   <none>           <none>
secloudit-daemonset-jghlj   1/1     Running   0          8s    10.233.122.16    secloudit-master-3   <none>           <none>
secloudit-daemonset-tmrr4   1/1     Running   0          8s    10.233.88.12     secloudit-master-4   <none>           <none>
```

DaemonSet이라서 전체 노드에 파드가 하나씩 배포됐다. Taint가 걸린 컨트롤 플레인 노드는 위 예제처럼 톨러레이션을 적어야 포함된다.

## 실습 리소스 지우기

만든 리소스를 모두 지운다. StatefulSet을 지워도 PVC는 남으므로 함께 지운다.

```bash
$ kubectl delete daemonset secloudit-daemonset --namespace kube-system
$ kubectl delete statefulset/seclouditsts service/secloudit-service --namespace secloudit-namespace
$ kubectl delete pvc seclouditvolume-seclouditsts-0 seclouditvolume-seclouditsts-1 seclouditvolume-seclouditsts-2 --namespace secloudit-namespace
$ kubectl delete pv secloudit-pv-0 secloudit-pv-1 secloudit-pv-2
$ kubectl delete storageclass secloudit-storageclass
```

PV를 지워도 워커 노드의 `/mnt/common`에 저장된 파일은 남으므로, 더 쓰지 않는다면 노드에서 지운다.

## 정리

- 어느 파드가 요청을 받아도 결과가 같으면 Deployment로, 파드마다 맡은 데이터나 역할이 다르면 StatefulSet으로, 노드마다 하나씩 필요하면 DaemonSet으로 배포한다.
- 특정 파드를 골라 호출해야 하는 StatefulSet에는 Headless Service를 함께 만든다. 파드별 주소가 조회되지 않으면 `serviceName`과 Service의 이름이 같은지 확인한다.
- StatefulSet을 지우기 전에 데이터를 이어서 쓸지 정한다. 이어서 쓴다면 PVC를 남겨 두고 같은 이름으로 다시 배포한다.
- DaemonSet의 파드가 없는 노드가 있으면 그 노드의 Taint와 파드의 톨러레이션을 비교한다.

다음 글 [Kubernetes Resource 관리 6 - ConfigMap, Secret](/posts/kubernetes-6-configmap-secret/)에서는 애플리케이션의 설정과 비밀번호를 이미지와 분리해 파드에 넣는 방법을 다룬다.
