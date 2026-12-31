---
title: "Kubernetes Resource 관리 4 - Volume"
date: 2025-12-11T20:45:36.132+09:00
series: cloud-native
description: "emptyDir과 hostPath로 데이터가 남는 범위를 비교하고, PV와 PVC로 로컬 디스크와 NFS를 연결하는 정적, 동적 프로비저닝을 실습하는 방법."
---

컨테이너가 파일로 남긴 데이터는 파드가 사라지면 함께 사라진다. 노드의 디렉터리에 저장하면 파일은 남지만, 파드가 다른 노드에서 다시 만들어지면 그 파일을 읽을 수 없다. 데이터를 어디까지 남겨야 하는지에 따라 볼륨을 골라야 한다.

이 글에서는 데이터가 남는 범위를 파드, 노드, 네트워크 순서로 넓혀 가며 볼륨을 연결한다. emptyDir과 hostPath를 먼저 실습하고, 저장소를 파드에서 분리하는 PV와 PVC를 살펴본다. 그다음 PV를 미리 만들어 두는 정적 프로비저닝과, PVC를 만들 때 PV가 자동으로 생기는 동적 프로비저닝을 차례로 실습한다. 실습은 `default` 네임스페이스에서 진행하고, 이름이 겹치는 [Kubernetes Resource 관리 3 - Service와 Ingress](/posts/kubernetes-3-service-ingress/)의 리소스를 지운 상태에서 시작한다.

## Volume의 종류

데이터를 어디에 저장하는지에 따라 볼륨은 세 가지로 나뉜다.

| 종류 | Volume Type |
|---|---|
| 임시 디스크 | emptyDir |
| 로컬 디스크 | hostPath |
| 네트워크 디스크 | nfs, glusterfs, iscsi, gcePersistentDisk, awsElasticBlockStore, azureDisk, vsphereVolume 등 |

> 네트워크 디스크 가운데 glusterfs는 쿠버네티스 1.26에서 빠졌다. gcePersistentDisk, awsElasticBlockStore, azureDisk, vsphereVolume도 내장 드라이버는 빠졌고, 지금은 각각의 CSI 드라이버가 대신 처리한다.
> gitRepo라는 타입도 있었는데, 빈 디렉터리에 Git 저장소를 내려받아 주는 방식이라 네트워크 디스크는 아니다. 지금은 쓰지 않고, 1.36부터는 드라이버도 빠졌다.

- 임시 디스크 : Pod 종속적
  - 볼륨을 만든 파드에만 저장되는 방식으로, 파드가 사라지면 저장된 정보도 휘발된다.
- 로컬 디스크 : 노드 종속적
  - 볼륨을 쓰는 파드가 생성된 노드에도 정보가 저장되도록 구성된다.
  - 파드가 사라지더라도 노드에는 정보가 남아있어 지속성이 조금 올라간다.
- 네트워크 디스크
  - 노드 종속 이슈도 해결된 개념이다.

## emptyDir로 파드 안에서 공유하기

파드 하나에 로그를 쓰는 컨테이너와 읽는 컨테이너를 두고, 같은 emptyDir 볼륨을 마운트한다.

```yaml
apiVersion: v1
kind: Pod
metadata:
  name: secloudit-pod
  namespace: default
spec:
  volumes:
    - name: secloudit-log-volume
      emptyDir: {}
  containers:
    - name: secloudit-log-writer
      image: busybox
      command: ["/bin/sh", "-c"]
      args:
        - while true; do
            echo "$(date)" >> /var/log/secloudit.log;
            sleep 5;
          done
      volumeMounts:
        - name: secloudit-log-volume
          mountPath: /var/log
    - name: secloudit-log-reader
      image: busybox
      command: ["/bin/sh", "-c"]
      args:
        - tail -f /var/log/secloudit.log
      volumeMounts:
        - name: secloudit-log-volume
          mountPath: /var/log
```

파드에 접속하면 볼륨에 쌓인 로그를 읽을 수 있다.

```console
ubuntu@mgr-cluster1:~/20251202$ kubectl exec -it secloudit-pod -- sh
Defaulted container "secloudit-log-writer" out of: secloudit-log-writer, secloudit-log-reader
/ # cd /var/log
/var/log # ls
secloudit.log
/var/log # cat secloudit.log
Tue Dec  2 06:28:01 UTC 2025
Tue Dec  2 06:28:06 UTC 2025
Tue Dec  2 06:28:11 UTC 2025
Tue Dec  2 06:28:16 UTC 2025
Tue Dec  2 06:28:21 UTC 2025
Tue Dec  2 06:28:26 UTC 2025
Tue Dec  2 06:28:31 UTC 2025
Tue Dec  2 06:28:36 UTC 2025
Tue Dec  2 06:28:41 UTC 2025
Tue Dec  2 06:28:46 UTC 2025
Tue Dec  2 06:28:51 UTC 2025
Tue Dec  2 06:28:56 UTC 2025
Tue Dec  2 06:29:01 UTC 2025
Tue Dec  2 06:29:06 UTC 2025
Tue Dec  2 06:29:11 UTC 2025
Tue Dec  2 06:29:16 UTC 2025
Tue Dec  2 06:29:21 UTC 2025
Tue Dec  2 06:29:26 UTC 2025
Tue Dec  2 06:29:31 UTC 2025
Tue Dec  2 06:29:36 UTC 2025
Tue Dec  2 06:29:41 UTC 2025
```

같은 동작을 디플로이먼트로 배포하면 파드마다 자기 볼륨에 따로 기록한다.

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: secloudit-deployment
  namespace: default
spec:
  replicas: 3
  selector:
    matchLabels:
      app: secloudit
  template:
    metadata:
      labels:
        app: secloudit
    spec:
      volumes:
        - name: secloudit-log-volume
          emptyDir: {}
      containers:
        - name: secloudit-log-writer
          image: busybox
          command: ["/bin/sh", "-c"]
          args:
            - while true; do
                echo "$(date)" >> /var/log/secloudit.log;
                sleep 5;
              done
          volumeMounts:
            - name: secloudit-log-volume
              mountPath: /var/log
        - name: secloudit-log-reader
          image: busybox
          command: ["/bin/sh", "-c"]
          args:
            - tail -f /var/log/secloudit.log
          volumeMounts:
            - name: secloudit-log-volume
              mountPath: /var/log
```

파드 두 개에 각각 접속해 로그를 비교하면, 뒤로 갈수록 기록된 시각이 서로 다르다.

```console
secloudit-deployment-67d6887565-q5kv8   2/2   Running   0   20s
secloudit-deployment-67d6887565-whkzt   2/2   Running   0   20s
secloudit-deployment-67d6887565-z76xt   2/2   Running   0   20s
secloudit-pod                           2/2   Running   0   4m8s
ubuntu@mgr-cluster1:~$ kubectl exec -it secloudit-deployment-67d6887565-q5kv8 -- sh
Defaulted container "secloudit-log-writer" out of: secloudit-log-writer, secloudit-log-reader
/ # cd /var/log
/var/log # cat secloudit.log
Sun Dec 14 06:13:11 UTC 2025
Sun Dec 14 06:13:16 UTC 2025
Sun Dec 14 06:13:21 UTC 2025
Sun Dec 14 06:13:26 UTC 2025
Sun Dec 14 06:13:31 UTC 2025
Sun Dec 14 06:13:36 UTC 2025
Sun Dec 14 06:13:41 UTC 2025
Sun Dec 14 06:13:46 UTC 2025
Sun Dec 14 06:13:51 UTC 2025
Sun Dec 14 06:13:56 UTC 2025
Sun Dec 14 06:14:01 UTC 2025
Sun Dec 14 06:14:06 UTC 2025
Sun Dec 14 06:14:11 UTC 2025
Sun Dec 14 06:14:16 UTC 2025
/var/log # exit
ubuntu@mgr-cluster1:~$ kubectl exec -it secloudit-deployment-67d6887565-whkzt -- sh
Defaulted container "secloudit-log-writer" out of: secloudit-log-writer, secloudit-log-reader
/ # cd /var/log
/var/log # cat secloudit.log
Sun Dec 14 06:13:11 UTC 2025
Sun Dec 14 06:13:16 UTC 2025
Sun Dec 14 06:13:21 UTC 2025
Sun Dec 14 06:13:26 UTC 2025
Sun Dec 14 06:13:31 UTC 2025
Sun Dec 14 06:13:36 UTC 2025
Sun Dec 14 06:13:41 UTC 2025
Sun Dec 14 06:13:47 UTC 2025
Sun Dec 14 06:13:52 UTC 2025
Sun Dec 14 06:13:57 UTC 2025
Sun Dec 14 06:14:02 UTC 2025
Sun Dec 14 06:14:07 UTC 2025
Sun Dec 14 06:14:12 UTC 2025
Sun Dec 14 06:14:17 UTC 2025
Sun Dec 14 06:14:22 UTC 2025
Sun Dec 14 06:14:27 UTC 2025
Sun Dec 14 06:14:32 UTC 2025
Sun Dec 14 06:14:37 UTC 2025
Sun Dec 14 06:14:42 UTC 2025
Sun Dec 14 06:14:47 UTC 2025
Sun Dec 14 06:14:52 UTC 2025
/var/log # exit
```


## hostPath로 노드에 저장하기

emptyDir은 파드와 함께 사라지므로, 파드가 없어져도 데이터를 남기려면 노드의 디렉터리를 마운트한다.

```yaml
apiVersion: v1
kind: Pod
metadata:
  name: secloudit-pod2
  namespace: default
spec:
  containers:
  - name: secloudit-log-writer
    image: busybox
    command: ["sh", "-c"]
    args:
    - while true; do
      echo "$(date)" >> /var/log/secloudit.log;
      sleep 10;
      done
    volumeMounts:
    - name: secloudit-log-volume
      mountPath: /var/log
  volumes:
  - name: secloudit-log-volume
    hostPath:
      path: /var/log/secloudit-logs
      type: DirectoryOrCreate
```

hostPath는 해당 파드를 띄운 노드의 디렉터리를 마운트하므로, 로그는 그 노드에 저장된다. 컨테이너의 /var/log/secloudit.log 파일은 마운트된 노드의 /var/log/secloudit-logs/secloudit.log에 생성된다.

배포한 결과는 다음과 같다.

```console
ubuntu@mgr-cluster1:/var/log$ kubectl get pods -o wide
secloudit-pod2   1/1   Running   0   2m28s   10.233.75.15   mgr-cluster3   <none>   <none>
```

파드가 뜬 노드에 접속해 YAML에 적은 경로를 열면 로그가 쌓여 있다.

```console
ubuntu@mgr-cluster3:~$ cd /var/log/secloudit-logs/
ubuntu@mgr-cluster3:/var/log/secloudit-logs$ ls
secloudit.log
ubuntu@mgr-cluster3:/var/log/secloudit-logs$ cat secloudit.log
Tue Dec  2 06:33:00 UTC 2025
Tue Dec  2 06:33:10 UTC 2025
Tue Dec  2 06:33:20 UTC 2025
Tue Dec  2 06:33:30 UTC 2025
Tue Dec  2 06:33:40 UTC 2025
Tue Dec  2 06:33:50 UTC 2025
Tue Dec  2 06:34:00 UTC 2025
Tue Dec  2 06:34:10 UTC 2025
Tue Dec  2 06:34:20 UTC 2025
Tue Dec  2 06:34:30 UTC 2025
Tue Dec  2 06:34:40 UTC 2025
Tue Dec  2 06:34:50 UTC 2025
Tue Dec  2 06:35:00 UTC 2025
Tue Dec  2 06:35:10 UTC 2025
Tue Dec  2 06:35:20 UTC 2025
Tue Dec  2 06:35:30 UTC 2025
Tue Dec  2 06:35:40 UTC 2025
Tue Dec  2 06:35:50 UTC 2025
Tue Dec  2 06:36:00 UTC 2025
Tue Dec  2 06:36:10 UTC 2025
Tue Dec  2 06:36:20 UTC 2025
Tue Dec  2 06:36:30 UTC 2025
Tue Dec  2 06:36:40 UTC 2025
Tue Dec  2 06:36:50 UTC 2025
Tue Dec  2 06:37:00 UTC 2025
Tue Dec  2 06:37:10 UTC 2025
Tue Dec  2 06:37:20 UTC 2025
Tue Dec  2 06:37:30 UTC 2025
Tue Dec  2 06:37:40 UTC 2025
Tue Dec  2 06:37:50 UTC 2025
Tue Dec  2 06:38:00 UTC 2025
Tue Dec  2 06:38:10 UTC 2025
Tue Dec  2 06:38:20 UTC 2025
Tue Dec  2 06:38:30 UTC 2025
```

> 파드 안에서도 같은 로그 파일이 보인다. 파드 안에 저장된 것이 아니라 **노드의 디렉터리를 마운트해 가져온 것**이다. 그래서 노드에 같은 경로와 파일이 남아 있으면, 파드를 새로 띄워도 이전에 기록한 내용까지 보인다.


## PV와 PVC로 저장소 분리하기

hostPath는 파드의 YAML에 노드의 경로를 직접 적는다. PV와 PVC를 쓰면 저장소를 준비하는 일과 파드에서 사용하는 일을 나눌 수 있다.

아래 PV, PVC, StorageClass의 YAML 템플릿은 필드를 설명하는 예시다. 리소스는 다음 절부터 만든다.

### PV

저장소를 준비하는 관리자는 PV를 만든다.

![관리자가 스토리지를 연결하고 PV를 만들면 사용자가 PVC를 만들어 PV에 묶고 파드에서 쓰는 흐름 가운데 관리자 쪽을 강조한 그림](./images/kubernetes-4-volume-2.svg)

- Persistent Volume의 약자다.
- 클러스터에 마련해 둔 스토리지를 나타내는 리소스로, 컨테이너 안의 경로에 마운트하여 데이터를 유지하기 위해 사용한다.
- Pod가 종료되어도 PV에 기록된 데이터는 삭제되지 않고 남아있다.

**YAML 템플릿**

```yaml
apiVersion: v1                                # 쿠버네티스 API 버전
kind: PersistentVolume                        # 리소스의 종류
metadata:                                     # 리소스의 메타데이터
  name: secloudit-pv1                         # 리소스의 이름
spec:                                         # PV의 구체적인 속성을 정의하는 필드
  storageClassName: secloudit-storageclass    # StorageClass 이름 지정
  persistentVolumeReclaimPolicy: Delete       # PVC가 삭제된 뒤 PV와 실제 스토리지의 데이터를 어떻게 처리할지 결정
  capacity:                                   # 볼륨이 제공하는 스토리지의 용량을 정의
    storage: 1G                               # 스토리지의 총 용량
  accessModes:                                # 볼륨이 호스트에 마운트될 때 어떻게 접근할 수 있는지를 정의
    - ReadWriteOnce                           # 단일 Node에서만 읽기/쓰기 모드로 마운트될 수 있음
  local:                                      # 단일 Node에 직접 연결된 로컬 스토리지
    path: /data/volumes/pv1                   # 그 Node의 로컬 파일 시스템 경로
  nodeAffinity:                               # 볼륨을 사용할 수 있는 Node를 제한하는 제약 조건
    required:                                 # 볼륨을 사용할 Pod가 반드시 특정 Node(또는 Node 그룹)에 스케줄링되도록 강제
      nodeSelectorTerms:                      # 볼륨에 접근할 수 있는 Node를 고르는 필수 조건
      - matchExpressions:                     # Node 레이블로 거르는 조건 목록
        - key: kubernetes.io/hostname         # Node의 호스트 이름 레이블을 기준으로 제한
          operator: In                        # 지정한 key의 레이블 값이 values 목록 가운데 하나와 일치해야 함
          values:                             # Pod가 배포될 수 있는 Node의 레이블 값 목록
          - secloudit-k8s-worker-1            # Node 이름
```

### PVC

저장소를 사용하는 쪽은 PVC를 만들어 필요한 용량을 요청한다.

![관리자가 스토리지를 연결하고 PV를 만들면 사용자가 PVC를 만들어 PV에 묶고 파드에서 쓰는 흐름 가운데 사용자 쪽을 강조한 그림](./images/kubernetes-4-volume-3.svg)

- Persistent Volume Claim의 약자로, PV를 요청하는 객체다.
- 사용자가 필요한 스토리지의 크기와 접근 모드(ReadWriteOnce, ReadOnlyMany, ReadWriteMany, ReadWriteOncePod)를 정의하면, 이를 기반으로 클러스터 안의 적절한 PV에 바인딩된다.

**YAML 템플릿**

```yaml
apiVersion: v1                                # 쿠버네티스 API 버전
kind: PersistentVolumeClaim                   # 리소스의 종류
metadata:                                     # 리소스의 메타데이터
  name: secloudit-pvc                         # 리소스의 이름
spec:                                         # PVC의 상세한 설정 필드
  storageClassName: secloudit-storageclass    # StorageClass 이름 지정 (PV와 같아야 묶임)
  accessModes:                                # 볼륨이 호스트에 마운트될 때 어떻게 접근할 수 있는지를 정의
    - ReadWriteOnce                           # 단일 Node에서만 읽기/쓰기 모드로 마운트될 수 있음
  resources:                                  # PVC의 리소스 요구사항
    requests:                                 # PVC가 요청하는 양
      storage: 1G                             # 요청할 스토리지 용량 (PV의 용량보다 크면 묶이지 않음)
```

### StorageClass

PV와 PVC는 같은 StorageClass를 적은 것끼리 묶인다.

![두 Pod가 PVC를 쓰고 PVC와 PV가 서로 묶이며, PV는 클러스터 밖 Storage와 StorageClass로 이어지고, StorageClass와 연결된 PV Controller가 PVC로 향하는 구조](./images/kubernetes-4-volume-1.svg)

- PV로 확보할 스토리지의 종류를 정의하는 리소스다.
- 동적 프로비저닝을 통해 스토리지를 자동으로 생성할 때 쓴다.

**YAML 템플릿**

```yaml
apiVersion: storage.k8s.io/v1                              # 쿠버네티스 API 버전
kind: StorageClass                                         # 리소스의 종류
metadata:                                                  # 리소스의 메타데이터
  name: secloudit-storageclass                             # 리소스의 이름
  annotations:                                             # StorageClass의 특정 동작이나 속성을 제어하는 데 쓰는 메타데이터
    storageclass.kubernetes.io/is-default-class: 'true'    # 기본 StorageClass로 지정
provisioner: kubernetes.io/no-provisioner                  # 스토리지를 동적으로 만들 프로비저너 (no-provisioner는 동적 생성을 하지 않는다는 뜻)
reclaimPolicy: Delete                                      # 동적으로 만든 PV의 회수 정책 (Delete는 PVC가 삭제되면 PV도 자동으로 삭제)
volumeBindingMode: Immediate                               # PVC와 PV의 바인딩, 동적 프로비저닝 시기 (Immediate는 PVC가 생성되는 즉시)
```

### 용량과 볼륨 모드

PV와 PVC에는 용량과 볼륨을 제공하는 방식을 적는다.

| 속성 | 내용 |
|---|---|
| `capacity` | 볼륨의 저장 용량을 정한다. |
| `volumeMode` | `Filesystem`과 `Block` 중에서 고른다. `Filesystem`은 볼륨을 파드의 디렉터리에 마운트하고, `Block`은 블록 장치 그대로 파드에 제공한다. |

- `capacity`는 PV에 적는다. PVC에서는 `resources.requests.storage`로 필요한 용량을 요청한다.
- `volumeMode`는 PV와 PVC에 모두 적을 수 있고, 생략하면 `Filesystem`이다.

## 정적 프로비저닝으로 노드의 디스크 연결하기

정적 프로비저닝은 볼륨을 자동으로 만들지 않는다. 그래도 PV와 PVC는 `storageClassName`이 같아야 서로 묶인다. 이름만 같으면 스토리지 클래스 리소스가 없어도 묶이지만, 리소스를 만들어 두면 바인딩 시점(`volumeBindingMode`)까지 정할 수 있다. 실습에서는 **스토리지 클래스**를 만들어 그 이름을 양쪽에 적고, provisioner 필드에는 **no-provisioner**를 적는다.

### 저장 경로 준비하기

정적 프로비저닝에서는 PV가 가리킬 스토리지 경로를 관리자가 미리 만들고 권한을 줘야 한다. 각 워커 노드에서 다음을 실행한다.

```bash
# secloudit-k8s-worker-1
$ sudo mkdir -p /data/volumes/pv1
$ sudo chmod 777 /data/volumes/pv1

# secloudit-k8s-worker-2
$ sudo mkdir -p /data/volumes/pv2
$ sudo chmod 777 /data/volumes/pv2

# secloudit-k8s-worker-3
$ sudo mkdir -p /data/volumes/pv3
$ sudo chmod 777 /data/volumes/pv3
```

내 클러스터에서는 mgr-cluster2, mgr-cluster3, mgr-cluster4가 워커 노드다.

```console
ubuntu@mgr-cluster2:~$ sudo mkdir -p /data/volumes/pv1
ubuntu@mgr-cluster2:~$ sudo chmod 777 /data/volumes/pv1

ubuntu@mgr-cluster3:~$ sudo mkdir -p /data/volumes/pv2
ubuntu@mgr-cluster3:~$ sudo chmod 777 /data/volumes/pv2

ubuntu@mgr-cluster4:~$ sudo mkdir -p /data/volumes/pv3
ubuntu@mgr-cluster4:~$ sudo chmod 777 /data/volumes/pv3
```


### StorageClass 만들기

PV와 PVC에 함께 적을 StorageClass를 먼저 만든다.

```yaml
apiVersion: storage.k8s.io/v1
kind: StorageClass
metadata:
  name: secloudit-storageclass
  annotations:
    storageclass.kubernetes.io/is-default-class: 'true'
provisioner: kubernetes.io/no-provisioner
reclaimPolicy: Delete
volumeBindingMode: Immediate
```

**CLI를 이용한 생성**

```bash
# kubectl create --filename {FILE_NAME}
$ kubectl create --filename sc.yaml
```

**CLI를 이용한 조회**

```bash
$ kubectl get storageclass
```

실습에서는 `Immediate`로 만들었지만, 공식 문서는 local 볼륨에 `WaitForFirstConsumer`를 권한다. 파드가 배치될 노드를 보고 나서 PV를 바인딩하기 때문이다.

```console
ubuntu@mgr-cluster1:~$ cd 20251202/
ubuntu@mgr-cluster1:~/20251202$ vim sc.yaml
ubuntu@mgr-cluster1:~/20251202$ kubectl apply -f sc.yaml
storageclass.storage.k8s.io/secloudit-storageclass created
ubuntu@mgr-cluster1:~/20251202$ kubectl get sc
NAME                               PROVISIONER                    RECLAIMPOLICY   VOLUMEBINDINGMODE   ALLOWVOLUMEEXPANSION   AGE
cp-storageclass (default)          cp-nfs-provisioner             Retain          Immediate           false                  63d
secloudit-storageclass (default)   kubernetes.io/no-provisioner   Delete          Immediate           false                  6s
```

출력에 `(default)`가 둘이다. 기본 StorageClass는 하나만 두는 것이 좋다. 둘 이상이면 `storageClassName`을 적지 않은 PVC는 가장 최근에 만든 클래스를 받는데, 여기서는 그것이 볼륨을 만들어 주지 않는 `secloudit-storageclass`라서 맞는 PV가 없으면 PVC가 `Pending`으로 남는다. 이 글의 PVC는 모두 `storageClassName`을 적으므로, 다른 앱도 쓰는 클러스터라면 `is-default-class` 애노테이션을 빼고 만든다.


### PV 만들기

워커 노드마다 하나씩, 용량이 다른 PV 세 개를 만든다.

```yaml
# 워커노드 1에 만들어질 저장소에 대한 pv 
apiVersion: v1
kind: PersistentVolume
metadata:
  name: secloudit-pv1
spec:
  storageClassName: secloudit-storageclass
  persistentVolumeReclaimPolicy: Delete
  capacity:
    storage: 1G
  accessModes:
    - ReadWriteOnce
  local:
    path: /data/volumes/pv1
  nodeAffinity:
    required:
      nodeSelectorTerms:
      - matchExpressions:
        - key: kubernetes.io/hostname
          operator: In
          values:
          - mgr-cluster2
---
# 워커노드 2에 만들어질 저장소에 대한 pv
apiVersion: v1
kind: PersistentVolume
metadata:
  name: secloudit-pv2
spec:
  storageClassName: secloudit-storageclass
  persistentVolumeReclaimPolicy: Delete
  capacity:
    storage: 2G
  accessModes:
    - ReadWriteOnce
  local:
    path: /data/volumes/pv2
  nodeAffinity:
    required:
      nodeSelectorTerms:
      - matchExpressions:
        - key: kubernetes.io/hostname
          operator: In
          values:
          - mgr-cluster3
---
# 워커노드 3에 만들어질 저장소에 대한 pv
apiVersion: v1
kind: PersistentVolume
metadata:
  name: secloudit-pv3
spec:
  storageClassName: secloudit-storageclass
  persistentVolumeReclaimPolicy: Delete
  capacity:
    storage: 3G
  accessModes:
    - ReadWriteOnce
  local:
    path: /data/volumes/pv3
  nodeAffinity:
    required:
      nodeSelectorTerms:
      - matchExpressions:
        - key: kubernetes.io/hostname
          operator: In
          values:
          - mgr-cluster4
```

- `nodeAffinity`는 PV를 사용할 수 있는 노드를 제한한다. `values`에는 사용할 노드의 Hostname을 적는다(예: mgr-cluster4).
- `local` 필드에는 앞에서 만들어 둔 스토리지 경로를 적는다.
- local 볼륨은 정책을 Delete로 적어도 저절로 지워지지 않는다. 볼륨을 관리하는 static provisioner를 따로 두지 않았다면 PV와 데이터를 직접 정리해야 한다.

**CLI를 이용한 생성**

```bash
# kubectl create --filename {FILE_NAME}
$ kubectl create --filename pv.yaml
```

**CLI를 이용한 조회**

```bash
$ kubectl get pv
```

PV를 만든 직후의 상태를 조회한다.

```console
ubuntu@mgr-cluster1:~/20251202$ vim pv.yaml
ubuntu@mgr-cluster1:~/20251202$ kubectl apply -f pv.yaml
persistentvolume/secloudit-pv1 created
persistentvolume/secloudit-pv2 created
persistentvolume/secloudit-pv3 created
```

```console
secloudit-pv1   1G   RWO   Delete   Available   secloudit-storageclass   <unset>   6s
secloudit-pv2   2G   RWO   Delete   Available   secloudit-storageclass   <unset>   6s
secloudit-pv3   3G   RWO   Delete   Available   secloudit-storageclass   <unset>   6s
```

PV만 만들고 아직 PVC와 묶지 않았으므로 **Available** 상태다.


### PVC 만들기

PV의 용량에 맞춰 1G, 2G, 3G를 요청하는 PVC를 만든다.

```yaml
# pvc1 생성 요청
apiVersion: v1
kind: PersistentVolumeClaim
metadata:
  name: secloudit-pvc1
spec:
  storageClassName: secloudit-storageclass
  accessModes:
    - ReadWriteOnce
  resources:
    requests:
      storage: 1G
---
# pvc2 생성 요청
apiVersion: v1
kind: PersistentVolumeClaim
metadata:
  name: secloudit-pvc2
spec:
  storageClassName: secloudit-storageclass
  accessModes:
    - ReadWriteOnce
  resources:
    requests:
      storage: 2G
---
# pvc3 생성 요청
apiVersion: v1
kind: PersistentVolumeClaim
metadata:
  name: secloudit-pvc3
spec:
  storageClassName: secloudit-storageclass
  accessModes:
    - ReadWriteOnce
  resources:
    requests:
      storage: 3G
```

**CLI를 이용한 생성**

```bash
# kubectl create --filename {FILE_NAME}
$ kubectl create --filename pvc.yaml
```

**CLI를 이용한 조회**

```bash
$ kubectl get pvc
```

PVC를 배포한 뒤 PV를 다시 조회한다.

```console
ubuntu@mgr-cluster1:~/20251202$ vim pvc.yaml
ubuntu@mgr-cluster1:~/20251202$ kubectl apply -f pvc.yaml
persistentvolumeclaim/secloudit-pvc1 created
persistentvolumeclaim/secloudit-pvc2 created
persistentvolumeclaim/secloudit-pvc3 created
```

```console
secloudit-pv1   1G   RWO   Delete   Bound   default/secloudit-pvc1   secloudit-storageclass   <unset>   2m43s
secloudit-pv2   2G   RWO   Delete   Bound   default/secloudit-pvc2   secloudit-storageclass   <unset>   2m43s
secloudit-pv3   3G   RWO   Delete   Bound   default/secloudit-pvc3   secloudit-storageclass   <unset>   2m43s
```

PVC를 배포하면 PV가 각 PVC와 묶여 **Bound** 상태로 바뀐다.

PVC에서도 어떤 PV와 묶였는지 볼 수 있다.

```console
$ kubectl get pvc
NAME             STATUS   VOLUME          CAPACITY   ACCESS MODES   STORAGECLASS             VOLUMEATTRIBUTESCLASS   AGE
secloudit-pvc1   Bound    secloudit-pv1   1G         RWO            secloudit-storageclass   <unset>                 2s
```

`secloudit-pvc1`만 있을 때의 출력이다. PVC 용량을 1G로 설정했고 StorageClass 이름과 접근 모드가 같아서, 세 개의 PV 가운데 1G로 배포된 `secloudit-pv1`과 Bound됐다.


### 파드에 연결하기

hostPath 실습의 `secloudit-pod2`와 이름이 겹치므로 먼저 지운다.

```bash
$ kubectl delete pod secloudit-pod2
```

PVC를 하나씩 사용하는 파드 세 개를 배포한다.

```yaml
# pvc1 을 볼륨으로 사용할 파드
apiVersion: v1
kind: Pod
metadata:
  name: secloudit-pod1
  labels:
    name: app
spec:
  containers:
  - name: app
    image: busybox
    command: ['sh', '-c', 'echo "Platform as a service!" > /mnt/secloudit-1.log && sleep 3600']
    volumeMounts:
      - name: secloudit-local-volume
        mountPath: /mnt
  volumes:
    - name: secloudit-local-volume
      persistentVolumeClaim:
        claimName: secloudit-pvc1
---
# pvc2 을 볼륨으로 사용할 파드
apiVersion: v1
kind: Pod
metadata:
  name: secloudit-pod2
  labels:
    name: app
spec:
  containers:
  - name: app
    image: busybox
    command: ["/bin/sh", "-c"]
    args:
      - while true; do
          date >> /mnt/secloudit-2.log;
          sleep 5;
        done
    volumeMounts:
      - name: secloudit-local-volume
        mountPath: /mnt
  volumes:
    - name: secloudit-local-volume
      persistentVolumeClaim:
        claimName: secloudit-pvc2
---
# pvc3 을 볼륨으로 사용할 파드
apiVersion: v1
kind: Pod
metadata:
  name: secloudit-pod3
  labels:
    name: app
spec:
  containers:
  - name: app
    image: nginx
    volumeMounts:
      - name: secloudit-local-volume
        mountPath: /var/log/nginx
  volumes:
    - name: secloudit-local-volume
      persistentVolumeClaim:
        claimName: secloudit-pvc3
```

- `volumes.name`과 컨테이너의 `volumeMounts.name`이 같아야 한다.
- `mountPath`는 컨테이너 안에서 쓸 경로다. PV에 적은 경로와 달라도 된다.

**CLI를 이용한 생성**

```bash
# kubectl create --filename {FILE_NAME}
$ kubectl create --filename pod.yaml
```

**CLI를 이용한 조회**

```bash
$ kubectl get pod
```

```console
ubuntu@mgr-cluster1:~/20251202$ kubectl apply -f pod.yaml
Warning: would violate PodSecurity "restricted:v1.32": allowPrivilegeEscalation != false (container "app" must set securityContext.allowPrivilegeEscalation=false), unrestricted capabilities (container "app" must set securityContext.capabilities.drop=["ALL"]), runAsNonRoot != true (pod or container "app" must set securityContext.runAsNonRoot=true), seccompProfile (pod or container "app" must set securityContext.seccompProfile.type to "RuntimeDefault" or "Localhost")
pod/secloudit-pod1 created
pod/secloudit-pod2 created
pod/secloudit-pod3 created
```

`secloudit-pod1`이 쓴 파일은 mgr-cluster2의 `/data/volumes/pv1`에 있다.

```console
ubuntu@mgr-cluster2:~$ sudo mkdir -p /data/volumes/pv1
ubuntu@mgr-cluster2:~$ sudo chmod 777 /data/volumes/pv1
ubuntu@mgr-cluster2:~$ cd /data/volumes/pv1/
ubuntu@mgr-cluster2:/data/volumes/pv1$ ls
secloudit-1.log
ubuntu@mgr-cluster2:/data/volumes/pv1$ cat secloudit-1.log
Platform as a service!
```

`secloudit-pod2`의 파일은 mgr-cluster3에 있다.

```console
ubuntu@mgr-cluster3:~$ sudo mkdir -p /data/volumes/pv2
ubuntu@mgr-cluster3:~$ sudo chmod 777 /data/volumes/pv2
ubuntu@mgr-cluster3:~$ cd /data/volumes/pv2/
ubuntu@mgr-cluster3:/data/volumes/pv2$ ls
secloudit-2.log
ubuntu@mgr-cluster3:/data/volumes/pv2$ cat secloudit-2.log
Tue Dec  2 07:17:41 UTC 2025
Tue Dec  2 07:17:46 UTC 2025
Tue Dec  2 07:17:51 UTC 2025
Tue Dec  2 07:17:56 UTC 2025
Tue Dec  2 07:18:01 UTC 2025
Tue Dec  2 07:18:06 UTC 2025
Tue Dec  2 07:18:11 UTC 2025
Tue Dec  2 07:18:16 UTC 2025
Tue Dec  2 07:18:21 UTC 2025
Tue Dec  2 07:18:26 UTC 2025
Tue Dec  2 07:18:31 UTC 2025
Tue Dec  2 07:18:36 UTC 2025
Tue Dec  2 07:18:41 UTC 2025
Tue Dec  2 07:18:46 UTC 2025
Tue Dec  2 07:18:51 UTC 2025
```

`secloudit-pod3`에서는 nginx가 로그를 쓰는 디렉터리에 볼륨을 마운트했다. 파드 안에서 본 파일과 mgr-cluster4에 저장된 파일이 같다.

```console
ubuntu@mgr-cluster1:~/20251202$ kubectl exec -it secloudit-pod3 -- sh
# cd /var/log/nginx
# ls
access.log  error.log
# cat access.log
# cat error.log
2025/12/02 07:17:41 [notice] 1#1: using the "epoll" event method
2025/12/02 07:17:41 [notice] 1#1: nginx/1.29.3
2025/12/02 07:17:41 [notice] 1#1: built by gcc 14.2.0 (Debian 14.2.0-19)
2025/12/02 07:17:41 [notice] 1#1: OS: Linux 5.15.0-139-generic
2025/12/02 07:17:41 [notice] 1#1: getrlimit(RLIMIT_NOFILE): 1048576:1048576
2025/12/02 07:17:41 [notice] 1#1: start worker processes
2025/12/02 07:17:41 [notice] 1#1: start worker process 24
2025/12/02 07:17:41 [notice] 1#1: start worker process 25
```

```console
ubuntu@mgr-cluster4:~$ sudo mkdir -p /data/volumes/pv3
ubuntu@mgr-cluster4:~$ sudo chmod 777 /data/volumes/pv3
ubuntu@mgr-cluster4:~$ cd /data/volumes/pv3/
ubuntu@mgr-cluster4:/data/volumes/pv3$ ls
access.log  error.log
ubuntu@mgr-cluster4:/data/volumes/pv3$ cat access.log
ubuntu@mgr-cluster4:/data/volumes/pv3$ cat error.log
2025/12/02 07:17:41 [notice] 1#1: using the "epoll" event method
2025/12/02 07:17:41 [notice] 1#1: nginx/1.29.3
2025/12/02 07:17:41 [notice] 1#1: built by gcc 14.2.0 (Debian 14.2.0-19)
2025/12/02 07:17:41 [notice] 1#1: OS: Linux 5.15.0-139-generic
2025/12/02 07:17:41 [notice] 1#1: getrlimit(RLIMIT_NOFILE): 1048576:1048576
2025/12/02 07:17:41 [notice] 1#1: start worker processes
2025/12/02 07:17:41 [notice] 1#1: start worker process 24
2025/12/02 07:17:41 [notice] 1#1: start worker process 25
```

각 파드가 쓴 파일이 PVC에 묶인 PV의 디렉터리, 곧 워커 노드에 남았다.

**Pod에 접속해 로그 파일 확인**

```console
# kubectl exec -it {POD_NAME} -- /bin/sh
$ kubectl exec -it secloudit-pod1 -- /bin/sh
/ # cat /mnt/secloudit-1.log
Platform as a service!
```

볼륨을 파드 안의 `/mnt`에 마운트했으므로 로그 파일도 `/mnt`에 있다.


## 정적 프로비저닝으로 NFS 연결하기

local 볼륨은 그 노드에 배치된 파드만 사용할 수 있다. NFS 서버를 PV로 연결하면 파드가 어느 노드에 있어도 같은 데이터를 읽는다. StorageClass는 앞에서 만든 `secloudit-storageclass`를 그대로 사용한다.

### PV와 PVC 만들기

NFS 서버의 경로를 가리키는 PV를 만든다.

```yaml
apiVersion: v1
kind: PersistentVolume
metadata:
  name: secloudit-pv
spec:
  storageClassName: secloudit-storageclass
  capacity:
    storage: 1Gi
  volumeMode: Filesystem
  accessModes:
    - ReadWriteMany
  nfs:
    path: "/home/share/nfs"
    server: 192.168.1.23
```

`server`에는 사용할 NFS 서버의 IP를 적는다.

PVC에도 같은 용량과 접근 모드를 적는다.

```yaml
apiVersion: v1
kind: PersistentVolumeClaim
metadata:
  name: secloudit-pvc
spec:
  storageClassName: secloudit-storageclass
  accessModes:
    - ReadWriteMany
  resources:
    requests:
      storage: 1Gi
```

```console
$ kubectl get pvc
NAME            STATUS   VOLUME         CAPACITY   ACCESS MODES   STORAGECLASS             VOLUMEATTRIBUTESCLASS   AGE
secloudit-pvc   Bound    secloudit-pv   1Gi        RWX            secloudit-storageclass   <unset>                 2s
```

PVC 용량을 1Gi로 설정했고 StorageClass 이름과 접근 모드가 같아서, 1Gi로 배포된 PV인 `secloudit-pv`와 Bound된다. 아래는 PV와 PVC 이름 뒤에 `-nfs`를 붙여 배포한 결과다. 파드도 같은 방식으로 이름을 붙였다.

```console
secloudit-pv-nfs   1Gi   RWX   Retain   Bound   default/secloudit-pvc-nfs   secloudit-storageclass   <unset>   66s
```

### 파드에서 NFS에 쓰기

emptyDir 실습의 `secloudit-pod`와 이름이 겹치므로 먼저 지운다.

```bash
$ kubectl delete pod secloudit-pod
```

```yaml
apiVersion: v1
kind: Pod
metadata:
  name: secloudit-pod
  labels:
    name: app
spec:
  containers:
  - name: app
    image: busybox
    command: ['sh', '-c', 'echo "Platform as a service!" > /mnt/secloudit-nfs.log && sleep 3600']
    volumeMounts:
      - name: secloudit-local-volume
        mountPath: /mnt
  volumes:
    - name: secloudit-local-volume
      persistentVolumeClaim:
        claimName: secloudit-pvc
```

```console
secloudit-pod-nfs   1/1   Running   0   19s
```

파드가 Running이면 NFS 서버의 공유 디렉터리에도 로그 파일이 생긴다.

```console
ubuntu@mgr-cluster5:/home/share/nfs$ ls
chartmuseum-chartmuseum-pvc-7e42693c-a837-4a7d-ac85-76090286f8f2                               harbor-data-harbor-trivy-0-pvc-808c066c-5295-4691-8b2c-c29729a14527
cp-pipeline-cp-pipeline-jenkins-pvc-pvc-0117cb49-d7a0-4663-aa74-93ef6011da68                   harbor-database-data-harbor-database-0-pvc-fe2dc83d-1745-47b0-9504-8d4411866eb8
cp-pipeline-data-cp-pipeline-postgresql-postgresql-0-pvc-0ade0c85-8567-49cc-aae6-901dd952c530  harbor-harbor-jobservice-pvc-4bcc04e2-ce70-49d9-8720-e790445b20bb
cp-portal-cp-portal-catalog-api-pvc-pvc-6fc59837-0fe5-49ad-b9e1-df0c094c2fe4                   harbor-harbor-registry-pvc-fa5864c3-55de-4a4b-98e9-b6ee9214c75d
cp-portal-cp-portal-terraman-pvc-pvc-a5b24f3a-a088-4a82-b72a-a54595c5d597                      mariadb-data-mariadb-0-pvc-4a9a8f70-b8fc-4c9b-ba40-b2289b842c12
cp-source-control-cp-source-control-manager-pvc-pvc-4169a37e-3af6-4c04-a292-eecdb3551e74       openbao-data-openbao-0-pvc-62a068f0-47b3-4627-bb9d-5c2f86e9e1c2
harbor-data-harbor-redis-0-pvc-0cb1accb-781f-4a4e-a146-4b27c63a8401                            secloudit-nfs.log
ubuntu@mgr-cluster5:/home/share/nfs$ cat secloudit-nfs.log
Platform as a service!
```

**Pod에 접속해 로그 파일 확인**

```console
# kubectl exec -it {POD_NAME} -- /bin/sh
$ kubectl exec -it secloudit-pod -- /bin/sh
/ # cat /mnt/secloudit-nfs.log
Platform as a service!
```

## 동적 프로비저닝으로 PV 자동으로 만들기

정적 프로비저닝에서는 PVC가 늘어날 때마다 관리자가 PV를 먼저 만들어야 한다. 동적 프로비저닝에는 no-provisioner가 아니라 볼륨을 실제로 만들어 주는 프로비저너가 적힌 스토리지클래스가 필요하다. 실습에서는 **Helm Chart**가 제공하는 스토리지클래스를 쓴다.

### 프로비저너 설정하기

Helm Chart로 Provisioner를 배포하기 위해 아래 내용을 `values.yaml` 파일로 작성한다. 차트의 기본값을 바꿔 넣는 설정값 파일이다.

```bash
$ vim values.yaml
```

```yaml
nfs:
  server: {NFS Server IP}                     # NFS Server IP 입력
  path: /home/share/nfs                       # NFS Export Path (Provisioner가 사용할 디렉터리)

storageClass:
  provisionerName: secloudit-nfs-provisioner  # StorageClass에 사용할 Provisioner 이름 설정
  defaultClass: true                          # 기본 StorageClass로 지정할지 여부
  name: secloudit-storageclass                # 생성할 StorageClass 이름 설정
  reclaimPolicy: Retain                       # PV Reclaim 정책 (Retain: PV 유지, Delete: 자동 삭제)
  allowVolumeExpansion: false                 # PVC 확장 기능 여부
  archiveOnDelete: false                      # PVC 삭제 시 NFS 디렉터리 아카이브 여부
```

이 파일에는 kubectl로 배포하던 파일과 달리 `apiVersion`이나 `kind`가 없다. 배포는 **Helm CLI**로 한다.

### Helm으로 프로비저너 설치하기

Helm CLI가 없다면 [Helm 설치 문서](https://helm.sh/docs/intro/install/)를 따라 먼저 설치한다.

정적 프로비저닝에서 `kubectl`로 만든 `secloudit-storageclass`를 먼저 지운다. Helm은 자기가 만들지 않은 같은 이름의 리소스가 있으면 설치를 멈춘다. StorageClass를 지워도 이미 묶인 PV와 PVC는 그대로 남는다.

```bash
$ kubectl delete storageclass secloudit-storageclass
```

```bash
# 1. Helm Repo 추가
$ helm repo add nfs-subdir-external-provisioner https://kubernetes-sigs.github.io/nfs-subdir-external-provisioner
$ helm repo update nfs-subdir-external-provisioner
# 2. Provisioner 설치
$ helm install secloudit-nfs-provisioner nfs-subdir-external-provisioner/nfs-subdir-external-provisioner \
  -f values.yaml --version 4.0.18
# 3. 설치 확인
$ helm list -n default
$ kubectl get all -l app=nfs-subdir-external-provisioner
$ kubectl get storageclass
```

`-f values.yaml`은 명령을 실행한 위치에서 파일을 찾는다. 다른 위치에서 배포한다면 파일 경로를 함께 적는다. values.yaml 은 관례로 쓰는 이름이라 다른 이름이어도 되고, 그때는 `-f` 옵션에 실제로 작성한 파일이름을 적어야 한다.

```console
$ kubectl get storageclass
NAME                               PROVISIONER                 RECLAIMPOLICY   VOLUMEBINDINGMODE   ALLOWVOLUMEEXPANSION   AGE
secloudit-storageclass (default)   secloudit-nfs-provisioner   Retain          Immediate           false                  15d
```

> 실습을 반복하다 보면 정적 프로비저닝에서 만든 StorageClass가 남아 PVC가 Pending에 머물 수 있다. 그럴 때는 다음 명령으로 정리하고 다시 설치한다.

```bash
# 1. 기존에 설치된 릴리스 삭제
$ helm uninstall secloudit-nfs-provisioner
# 2. 남아 있는 StorageClass 확인
$ kubectl get sc
# 3. secloudit-storageclass가 남아 있으면 삭제
$ kubectl delete sc secloudit-storageclass
```


### PVC만 만들기

PV는 만들지 않고 PVC만 배포한다.

```yaml
apiVersion: v1
kind: PersistentVolumeClaim
metadata:
  name: secloudit-pvc-dynamic
spec:
  accessModes:
    - ReadWriteOnce
  storageClassName: secloudit-storageclass
  resources:
    requests:
      storage: 1Gi
```

**CLI를 이용한 생성**

```bash
# kubectl create --filename {FILE_NAME}
$ kubectl create --filename persistentvolumeclaim.yaml
```

**CLI를 이용한 조회**

```bash
$ kubectl get pvc
```

```console
ubuntu@mgr-cluster1:~/20251202/dynamic2$ kubectl get pvc
NAME                    STATUS   VOLUME
secloudit-pvc           Bound    secloudit-pv
secloudit-pvc-dynamic   Bound    pvc-0bbce389-3b23-46cc-a284-fa376fe8ba38
```

`secloudit-pvc-dynamic`에는 프로비저너가 만든 PV가 묶였다. `secloudit-pvc`는 NFS 실습에서 만들어 이미 `secloudit-pv`에 묶여 있는 PVC라서, 이번에는 이름에 dynamic을 추가했다.

아래는 PVC 이름이 `secloudit-pvc`일 때의 출력이다.

```console
$ kubectl get pvc
NAME            STATUS   VOLUME                                     CAPACITY   ACCESS MODES   STORAGECLASS             VOLUMEATTRIBUTESCLASS   AGE
secloudit-pvc   Bound    pvc-83b5f01d-5f60-497c-a35e-2de30e5baaa1   1Gi        RWO            secloudit-storageclass   <unset>                 18s
```

두 경우 모두 StorageClass에 지정된 프로비저너가 볼륨을 만들고, 그 볼륨이 PVC와 Bound됐다.

### 파드에서 확인하기

NFS 실습의 `secloudit-pod`와 이름이 겹치므로 먼저 지우고 파드를 배포한다.

```bash
$ kubectl delete pod secloudit-pod
```

```yaml
apiVersion: v1
kind: Pod
metadata:
  name: secloudit-pod
  labels:
    name: app
spec:
  containers:
  - name: app
    image: busybox
    command: ['sh', '-c', 'echo "Platform as a service!" > /mnt/secloudit.log && sleep 3600']
    volumeMounts:
      - name: secloudit-local-volume
        mountPath: /mnt
  volumes:
    - name: secloudit-local-volume
      persistentVolumeClaim:
        claimName: secloudit-pvc-dynamic
```

파드를 배포한 뒤 NFS 서버에서 PV 이름이 붙은 디렉터리를 열면 파드가 쓴 로그 파일이 있다.

```console
ubuntu@mgr-cluster5:~$ cd /home/share/nfs/
ubuntu@mgr-cluster5:/home/share/nfs$ ls
chartmuseum-chartmuseum-pvc-7e42693c-a837-4a7d-ac85-76090286f8f2                               harbor-data-harbor-trivy-0-pvc-808c066c-5295-4691-8b2c-c29729a14527
cp-pipeline-cp-pipeline-jenkins-pvc-pvc-0117cb49-d7a0-4663-aa74-93ef6011da68                   harbor-database-data-harbor-database-0-pvc-fe2dc83d-1745-47b0-9504-8d4411866eb8
cp-pipeline-data-cp-pipeline-postgresql-postgresql-0-pvc-0ade0c85-8567-49cc-aae6-901dd952c530  harbor-harbor-jobservice-pvc-4bcc04e2-ce70-49d9-8720-e790445b20bb
cp-portal-cp-portal-catalog-api-pvc-pvc-6fc59837-0fe5-49ad-b9e1-df0c094c2fe4                   harbor-harbor-registry-pvc-fa5864c3-55de-4a4b-98e9-b6ee9214c75d
cp-portal-cp-portal-terraman-pvc-pvc-a5b24f3a-a088-4a82-b72a-a54595c5d597                      mariadb-data-mariadb-0-pvc-4a9a8f70-b8fc-4c9b-ba40-b2289b842c12
cp-source-control-cp-source-control-manager-pvc-pvc-4169a37e-3af6-4c04-a292-eecdb3551e74       openbao-data-openbao-0-pvc-62a068f0-47b3-4627-bb9d-5c2f86e9e1c2
default-secloudit-pvc-dynamic-pvc-0bbce389-3b23-46cc-a284-fa376fe8ba38                         secloudit-nfs.log
harbor-data-harbor-redis-0-pvc-0cb1accb-781f-4a4e-a146-4b27c63a8401                            secloudit.log
ubuntu@mgr-cluster5:/home/share/nfs$ cd default-secloudit-pvc-dynamic-pvc-0bbce389-3b23-46cc-a284-fa376fe8ba38
ubuntu@mgr-cluster5:/home/share/nfs/default-secloudit-pvc-dynamic-pvc-0bbce389-3b23-46cc-a284-fa376fe8ba38$ ls
secloudit.log
ubuntu@mgr-cluster5:/home/share/nfs/default-secloudit-pvc-dynamic-pvc-0bbce389-3b23-46cc-a284-fa376fe8ba38$ cat secloudit.log
Platform as a service!
```

**Pod에 접속해 로그 파일 확인**

```console
# kubectl exec -it {POD_NAME} -- /bin/sh
$ kubectl exec -it secloudit-pod -- /bin/sh
/ # cat /mnt/secloudit.log
Platform as a service!
```

## 실습 리소스 지우기

만든 리소스와 Helm 릴리스를 지운다. `secloudit-storageclass`도 함께 지워져 기본 StorageClass가 `cp-storageclass` 하나로 돌아간다.

```bash
$ kubectl delete pod/secloudit-pod pod/secloudit-pod1 pod/secloudit-pod2 pod/secloudit-pod3 deployment/secloudit-deployment
$ kubectl delete pvc secloudit-pvc secloudit-pvc1 secloudit-pvc2 secloudit-pvc3 secloudit-pvc-dynamic
$ kubectl delete pv secloudit-pv secloudit-pv1 secloudit-pv2 secloudit-pv3
$ helm uninstall secloudit-nfs-provisioner
```

프로비저너가 만든 PV는 회수 정책이 `Retain`이라 PVC를 지워도 `Released` 상태로 남는다. `kubectl get pv`로 이름을 확인해 지우고, NFS 서버에 남은 디렉터리도 직접 지운다. 워커 노드에 만든 `/data/volumes`와 `/var/log/secloudit-logs`도 리소스와 함께 지워지지 않으므로, 더 쓰지 않는다면 노드에서 지운다.

## 정리

- 같은 파드의 컨테이너끼리 잠시 나눠 쓰는 파일은 emptyDir에 둔다. 파드보다 오래 남아야 하는 데이터에는 쓰지 않는다.
- hostPath와 local PV의 데이터는 노드 하나에 묶인다. 파드가 다른 노드로 옮겨 가도 읽어야 하는 데이터는 NFS 같은 네트워크 디스크에 둔다.
- 쓸 디스크가 정해져 있으면 정적 프로비저닝으로 직접 묶고, 볼륨을 자주 새로 만든다면 프로비저너를 설치해 동적 프로비저닝을 쓴다.
- PVC가 `Pending`이면 `storageClassName`이 가리키는 클래스와 프로비저너를 먼저 보고, 정적 프로비저닝이라면 PV와 접근 모드, 용량을 비교한다.

다음 글 [Kubernetes Resource 관리 5 - StatefulSet, DaemonSet](/posts/kubernetes-5-statefulset-daemonset/)에서는 파드마다 자기 저장소를 연결하는 StatefulSet과, 노드마다 파드를 하나씩 두는 DaemonSet을 다룬다.
