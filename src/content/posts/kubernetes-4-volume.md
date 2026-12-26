---
title: "Kubernetes Resource 관리 4 - Volume"
date: 2025-12-11T20:45:36.132+09:00
series: cloud-native
description: "emptyDir, hostPath, PV와 PVC를 실습하고, NFS와 Helm으로 정적, 동적 프로비저닝까지 해보기."
---

## Volume

#### Type

| 종류 | Volume Type |
|---|---|
| 임시 디스크 | emptyDir |
| 로컬 디스크 | hostPath |
| 네트워크 디스크 | glusterfs, iscsi, gcePersistentDisk, awsElasticBlockStore, azureDisk, vsphereVolume 등 |

> 네트워크 디스크 가운데 glusterfs는 쿠버네티스 1.26에서 빠졌다. gcePersistentDisk, awsElasticBlockStore, azureDisk, vsphereVolume도 내장 드라이버는 빠졌고, 지금은 각각의 CSI 드라이버가 대신 처리한다.
> gitRepo라는 타입도 있었는데, 빈 디렉터리에 Git 저장소를 내려받아 주는 방식이라 네트워크 디스크는 아니다. 지금은 쓰지 않고, 1.36부터는 드라이버도 빠졌다.

- 임시 디스크 : Pod 종속적
  - Volume으로 생겨난 pod에만 저장되는 방식으로 파드가 사라지면 저장된 정보도 휘발된다.
- 로컬 디스크 : 노드 종속적
  - 해당 volume 파드가 생성된 노드에서도 정보가 저장되도록 구성된다.
  - 파드가 사라지더라도 노드에는 정보가 남아있어 지속성이 조금 올라간다.
- 네트워크 디스크
  - 노드 종속 이슈도 해결된 개념이다.

#### 속성

| 속성 | 내용 |
|---|---|
| `capacity` | 볼륨의 저장 용량을 정한다. |
| `volumeMode` | `Filesystem`과 `Block` 중에서 고른다. `Filesystem`은 볼륨을 파드의 디렉터리에 마운트하고, `Block`은 블록 장치 그대로 파드에 제공한다. |

- `capacity`는 PV에 적는다. PVC에서는 `resources.requests.storage`로 필요한 용량을 요청한다.
- `volumeMode`는 PV와 PVC에 모두 적을 수 있고, 생략하면 `Filesystem`이다.


### StorageClass

![두 Pod가 PVC를 쓰고 PVC와 PV가 서로 묶이며, PV는 클러스터 밖 Storage와 StorageClass로 이어지고, StorageClass와 연결된 PV Controller가 PVC로 향하는 구조](./images/kubernetes-4-volume-1.svg)

- PV로 확보할 스토리지의 종류를 정의하는 리소스다.
- 동적 프로비저닝을 통해 스토리지를 자동으로 생성할 때 쓴다.

아래 StorageClass, PV, PVC의 YAML 템플릿은 필드를 설명하는 예시다. 실제로 만드는 것은 실습 3부터다.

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


### PV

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


### 실습 1 : 임시 디스크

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

위 yaml 파일로 생성된 파드로 접속하여 파드에서 정상적으로 volume이 동작하는 것을 확인할 수 있다.

> 같은 동작을 디플로이먼트로 배포하였을 경우, 생성된 파드는 독립적으로 각자의 역할을 수행한다.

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


### 실습 2 : 로컬 디스크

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

- hostPath 동작 구조상, 해당 파드를 띄운 노드의 디렉터리가 마운트 되어, 의도한 동작은 마운트된 노드에서 동작한다.
  - 컨테이너의 /var/log/secloudit.log 파일은 마운트된 노드의 /var/log/secloudit-logs/secloudit.log에 생성된다.

배포한 결과는 다음과 같다.

```console
ubuntu@mgr-cluster1:/var/log$ kubectl get pods -o wide
secloudit-pod2   1/1   Running   0   2m28s   10.233.75.15   mgr-cluster3   <none>   <none>
```

위의 yaml 파일로 생성된 파드가 생성된 노드를 확인한 뒤,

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

해당 노드로 접속하여 yaml 파일에 작성한 경로로 접근하면
의도한 대로 동작하고 있음을 확인할 수 있다.

> 여기서 **마운트**라는 개념을 한번 짚고 넘어가면 좋을 것 같다.
> 파드에 접속을 해서도 컨테이너가 동작하여 저장된 파일 정보를 확인할 수 있다.
> 단, 이는 파드 안에 저장된 것이 아닌 **노드의 저장소를 마운트하여 가져온 정보**라는 것을 알아야 한다.
>
> - 노드에 저장소로 사용하던 동일한 경로와 동일한 파일이 남아있을 경우, 파드를 새로 띄운 경우라고 하더라도 이전의 정보까지 파드에서 확인할 수 있게 된다.
>   - 파드에서 확인되는 정보는 파드 안에 저장된 게 아니라, 노드의 디렉터리를 마운트하여 거기 있는 정보를 가져오는 형식이기 때문이다.


### 실습 3 : 정적 프로비저닝

#### 알아둘 점.

정적 프로비저닝은 볼륨을 자동으로 만들지 않는다. 그래도 PV와 PVC는 `storageClassName`이 같아야 서로 묶이므로 **스토리지 클래스**를 만들어 그 이름을 양쪽에 적는다.
단, provisioner 필드에 **no-provisioner**라고 등록한 뒤에 사용한다.

#### 전처리 작업

정적 프로비저닝인 만큼, pv로 관리자가 만들 실제 volume에 대해서 해당 스토리지 경로를 **미리 구성**해야하고 **권한 부여**를 해둬야 한다. 각 워커노드에 디렉터리를 만들고 권한을 준다.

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

```console
ubuntu@mgr-cluster2:~$ sudo mkdir -p /data/volumes/pv1
ubuntu@mgr-cluster2:~$ sudo chmod 777 /data/volumes/pv1

ubuntu@mgr-cluster3:~$ sudo mkdir -p /data/volumes/pv2
ubuntu@mgr-cluster3:~$ sudo chmod 777 /data/volumes/pv2

ubuntu@mgr-cluster4:~$ sudo mkdir -p /data/volumes/pv3
ubuntu@mgr-cluster4:~$ sudo chmod 777 /data/volumes/pv3
```


#### StorageClass 생성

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
$ kubectl create --filename storageclass.yaml
```

**CLI를 이용한 조회**

```bash
$ kubectl get storageclass
```

- 배포 방법과 확인 방법은 위와 같다.
- 실습에서는 `Immediate`로 만들었지만, 공식 문서는 local 볼륨에 `WaitForFirstConsumer`를 권한다. 파드가 배치될 노드를 보고 나서 PV를 바인딩하기 때문이다.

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


#### PV 생성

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

- nodeAffinity : pv를 사용할 수 있는 노드를 제한하는 정보를 담은 필드!
- values 에 사용할 노드의 Hostname을 기입해 넣어야 한다! ( ex) mgr-cluster4 )
- local 필드에 사용할 스토리지 패스를 미리 지정해둬야하는 것을 잊지말자.
- local 볼륨은 정책을 Delete로 적어도 저절로 지워지지 않는다. 볼륨을 관리하는 static provisioner를 따로 두지 않았다면 PV와 데이터를 직접 정리해야 한다.

**CLI를 이용한 생성**

```bash
# kubectl create --filename {FILE_NAME}
$ kubectl create --filename persistentvolume1.yaml
```

**CLI를 이용한 조회**

```bash
$ kubectl get pv
```

배포를 진행해주고, 위와 같은 방법으로 확인할 수 있다.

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

정상적으로 PV가 배포된 것을 확인할 수 있다.
단, 현재 PV만 만들어지고, PVC와 연계된 것이 아니기 때문에, **Available** 상태로 머물러 있다.


#### PVC 생성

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
$ kubectl create --filename persistentvolumeclaim1.yaml
```

**CLI를 이용한 조회**

```bash
$ kubectl get pvc
```

배포를 진행해주고 위와 같은 방법으로 확인할 수 있다.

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

PVC를 배포해준 뒤에는 PV의 상태가 각 PVC와 매칭되어 **Bound** 상태로 변화했음을 확인할 수 있다.

```console
$ kubectl get pvc
NAME             STATUS   VOLUME          CAPACITY   ACCESS MODES   STORAGECLASS             VOLUMEATTRIBUTESCLASS   AGE
secloudit-pvc1   Bound    secloudit-pv1   1G         RWO            secloudit-storageclass   <unset>                 2s
```

PVC 용량을 1G로 설정했고 StorageClass 이름이 같아서, 세 개의 PV 가운데 1G로 배포된 `secloudit-pv1`과 Bound된 것을 확인할 수 있다. 물론 PVC 또한 위와 같은 상태 확인이 가능하다.


#### Pod 배포

실습 2의 `secloudit-pod2`와 이름이 겹치므로 먼저 지운다.

```bash
$ kubectl delete pod secloudit-pod2
```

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

위와 같이 Pod를 띄워줄 수 있다.
- 사용할 Volume에 대해서 volumes.name 과 컨테이너의 volumeMounts.name 정보가 잘 맞춰져 있어야 한다.
- 컨테이너 속에서의 마운트 패스는 해당 파드에서 작업될 경로를 의미한다.
  - 실제 PV에서 선언되어 있는 경로와는 달라도 된다.

```console
ubuntu@mgr-cluster1:~/20251202$ kubectl apply -f pod.yaml
Warning: would violate PodSecurity "restricted:v1.32": allowPrivilegeEscalation != false (container "app" must set securityContext.allowPrivilegeEscalation=false), unrestricted capabilities (container "app" must set securityContext.capabilities.drop=["ALL"]), runAsNonRoot != true (pod or container "app" must set securityContext.runAsNonRoot=true), seccompProfile (pod or container "app" must set securityContext.seccompProfile.type to "RuntimeDefault" or "Localhost")
pod/secloudit-pod1 created
pod/secloudit-pod2 created
pod/secloudit-pod3 created
```

```console
ubuntu@mgr-cluster2:~$ sudo mkdir -p /data/volumes/pv1
ubuntu@mgr-cluster2:~$ sudo chmod 777 /data/volumes/pv1
ubuntu@mgr-cluster2:~$ cd /data/volumes/pv1/
ubuntu@mgr-cluster2:/data/volumes/pv1$ ls
secloudit-1.log
ubuntu@mgr-cluster2:/data/volumes/pv1$ cat secloudit-1.log
Platform as a service!
```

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

이렇게 배포된 Pod는 필드로 선언한 PVC에 바인딩된 PV를 볼륨으로 잘 사용하고 있는 것을 확인할 수 있다.

각 워커노드에 잘 기록된 것을 확인할 수 있고, 작업한 파드 자체에서도 확인할 수 있다!
- 파드에서 작업할 일이 수행되는 경로와 노드에서 작업되는 일이 수행되는 경로는 달라도 된다.

**CLI를 이용한 생성**

```bash
# kubectl create --filename {FILE_NAME}
$ kubectl create --filename pod3.yaml
```

**CLI를 이용한 조회**

```bash
$ kubectl get pod
```

**Pod에 접속해 로그 파일 확인**

```console
# kubectl exec -it {POD_NAME} -- /bin/sh
$ kubectl exec -it secloudit-pod1 -- /bin/sh
/ # cat /mnt/secloudit-1.log
Platform as a service!
```

파드 안의 `/mnt` 디렉터리를 볼륨으로 설정했기 때문에, 파드에 접속하면 `/mnt`에서 로그 파일을 확인할 수 있다.

**노드에서 로그 파일 확인**

```console
$ cat /data/volumes/pv1/secloudit-1.log
Platform as a service!
```

마찬가지로 Bound된 PV의 디렉터리가 있는 노드로 이동해도 같은 로그 파일을 확인할 수 있다.


### 실습 4 : 정적 프로비저닝 (NFS)

#### StorageClass 생성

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

- 앞서 배포해뒀다면, 다시 안해도 된다.

#### PV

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

- 사용할 NFS의 IP주소를 입력하여 PV를 NFS로 사용할 수 있다.

#### PVC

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

PVC 용량을 1Gi로 설정했고 StorageClass 이름이 같아서, 1Gi로 배포된 PV인 `secloudit-pv`와 Bound된다. 아래는 PV와 PVC 이름 뒤에 `-nfs`를 붙여 배포한 결과다. 파드도 같은 방식으로 이름을 붙였다.

```console
secloudit-pv-nfs   1Gi   RWX   Retain   Bound   default/secloudit-pvc-nfs   secloudit-storageclass   <unset>   66s
```

위 파일들을 배포하여 바운드된 것을 확인할 수 있다.

#### Pod 배포

실습 1의 `secloudit-pod`와 이름이 겹치므로 먼저 지운다.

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

만들어준 파드가 running이라면,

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

연결된 nfs에서도 외부스토리지로서의 동작이 정상적으로 수행되는 것을 확인할 수 있다.

**Pod에 접속해 로그 파일 확인**

```console
# kubectl exec -it {POD_NAME} -- /bin/sh
$ kubectl exec -it secloudit-pod -- /bin/sh
/ # cat /mnt/secloudit-nfs.log
Platform as a service!
```

파드 안의 `/mnt` 디렉터리를 볼륨으로 설정했기 때문에, 파드에 접속하면 `/mnt`에서 로그 파일을 확인할 수 있다.

**NFS 서버에서 로그 파일 확인**

```console
$ cat /home/share/nfs/secloudit-nfs.log
Platform as a service!
```

마찬가지로 Bound된 PV의 디렉터리가 있는 NFS 서버로 이동해도 같은 로그 파일을 확인할 수 있다.


### 실습 5 : 동적 프로비저닝

동적 프로비저닝을 위해선 no-provisioner 가 적힌 스토리지클래스가 아닌, 진짜 스토리지클래스를 사용해야 한다. 본실습 때에는 **Helm Chart**에서 제공하는 스토리지클래스를 사용할 것이다.

#### StorageClass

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

```bash
$ vim values.yaml
```

Helm Chart로 Provisioner를 배포하기 위해 위 내용을 `values.yaml` 파일로 작성한다. 차트의 기본값을 바꿔 넣는 설정값 파일이다.

- 위 yaml 파일을 자세히 보면 **apiVersion**이나, **kind**와 같은 기존 kubectl 배포파일과 형태가 다른 것을 확인할 수 있다.
- Helm Chart의 스토리지클래스 사용을 위해 **Helm CLI**를 통한 배포를 진행해야 한다.

##### Helm CLI 설치 및 SC 배포

실습 3, 4에서 `kubectl`로 만든 `secloudit-storageclass`를 먼저 지운다. Helm은 자기가 만들지 않은 같은 이름의 리소스가 있으면 설치를 멈춘다. StorageClass를 지워도 이미 묶인 PV와 PVC는 그대로 남는다.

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

`-f values.yaml`은 명령을 실행한 위치에서 파일을 찾는다. 다른 위치에서 배포한다면 파일 경로를 함께 적는다.

```console
$ kubectl get storageclass
NAME                               PROVISIONER                 RECLAIMPOLICY   VOLUMEBINDINGMODE   ALLOWVOLUMEEXPANSION   AGE
secloudit-storageclass (default)   secloudit-nfs-provisioner   Retain          Immediate           false                  15d
```

- helm cli 를 통한 배포를 진행할 때는 `-f` 옵션에 실제로 작성한 파일이름을 적어야 한다. values.yaml 은 관례로 쓰는 이름이라 다른 이름이어도 된다.

> 만약, 반복 연습중이라면 storageclass, pvc 등을 삭제하고 진행한다고 하더라도
> 기존 작업이 완전히 삭제되지 않아 추후 pvc 생성 과정에서 pending 될 수 있다.
> 만약 막힌다면, 아래와 같은 작업을 진행해주도록 하자.

```bash
# 1. 기존에 설치된 릴리스 삭제
helm uninstall secloudit-nfs-provisioner
# 2. 혹시 남아있을지 모르는 StorageClass 확인 및 삭제
# (헬름 삭제 시 같이 지워졌을 수도 있지만, 확실하게 하기 위함)
kubectl get sc
# 만약 secloudit-storageclass가 보인다면 아래 명령어로 삭제:
kubectl delete sc secloudit-storageclass
```


#### PVC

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

```console
ubuntu@mgr-cluster1:~/20251202/dynamic2$ kubectl get pvc
NAME                    STATUS   VOLUME
secloudit-pvc           Bound    secloudit-pv
secloudit-pvc-dynamic   Bound    pvc-0bbce389-3b23-46cc-a284-fa376fe8ba38
```

- 배포된 pvc를 통해서 동적프로비저너에 의해서 바운드 된 pv를 확인할 수 있다.
  - `secloudit-pvc`는 실습 4에서 만들어 이미 `secloudit-pv`에 묶여 있는 PVC다. 그래서 이번에는 이름에 dynamic을 추가했다.

실습 4의 `secloudit-pod`와 이름이 겹치므로 먼저 지우고 파드를 배포한다.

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

- pvc를 지정하여 pod를 배포해준다면,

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

- 조회된 pv로 접근하여 volume으로의 동작을 정상적으로 수행되었음을 확인할 수 있다.

**CLI를 이용한 생성**

```bash
# kubectl create --filename {FILE_NAME}
$ kubectl create --filename persistentvolumeclaim.yaml
```

**CLI를 이용한 조회**

```bash
$ kubectl get pvc
```

아래는 PVC 이름이 `secloudit-pvc`일 때의 출력이다.

```console
$ kubectl get pvc
NAME            STATUS   VOLUME                                     CAPACITY   ACCESS MODES   STORAGECLASS             VOLUMEATTRIBUTESCLASS   AGE
secloudit-pvc   Bound    pvc-83b5f01d-5f60-497c-a35e-2de30e5baaa1   1Gi        RWO            secloudit-storageclass   <unset>                 18s
```

PVC를 배포하면 StorageClass에 지정된 프로비저너가 동적으로 볼륨을 생성하고, 그 볼륨이 PVC와 Bound된 것을 확인할 수 있다.

**Pod에 접속해 로그 파일 확인**

```console
# kubectl exec -it {POD_NAME} -- /bin/sh
$ kubectl exec -it secloudit-pod -- /bin/sh
/ # cat /mnt/secloudit.log
Platform as a service!
```

파드 안의 `/mnt` 디렉터리를 볼륨으로 설정했기 때문에, 파드에 접속하면 `/mnt`에서 로그 파일을 확인할 수 있다.

**NFS 서버에서 로그 파일 확인**

이 출력도 PVC 이름이 `secloudit-pvc`일 때의 것이다. 위 YAML대로 만들었다면 디렉터리 이름은 `default-secloudit-pvc-dynamic-pvc-`로 시작한다.

```console
$ cd /home/share/nfs/
$ ls
default-secloudit-pvc-pvc-83b5f01d-5f60-497c-a35e-2de30e5baaa1
$ cd default-secloudit-pvc-pvc-83b5f01d-5f60-497c-a35e-2de30e5baaa1
$ cat secloudit.log
Platform as a service!
```

마찬가지로 NFS 서버에 접속해 볼륨 저장소 디렉터리로 이동하면 로그 파일을 확인할 수 있다.

실습이 끝나면 릴리스를 지운다. `secloudit-storageclass`도 함께 지워져 기본 StorageClass가 `cp-storageclass` 하나로 돌아간다.

```bash
$ helm uninstall secloudit-nfs-provisioner
```
