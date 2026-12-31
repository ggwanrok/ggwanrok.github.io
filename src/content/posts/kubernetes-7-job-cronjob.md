---
title: "Kubernetes Resource 관리 7 - Job, CronJob"
date: 2025-12-10T17:21:51.198+09:00
series: cloud-native
description: "한 번 실행하고 끝나는 작업은 Job으로, 주기적으로 반복하는 작업은 CronJob으로 실행하고, 실행 횟수와 재시도, 스케줄을 정하는 방법."
---

Deployment는 정해진 수의 파드를 계속 실행하므로, 데이터 백업처럼 한 번 실행하고 끝나야 하는 작업에는 맞지 않는다. 작업이 끝나 파드가 종료되어도 다시 실행하기 때문이다. 같은 작업을 매일 정해진 시각에 실행하려면 그때마다 직접 시작해야 한다.

이 글에서는 한 번 실행할 작업을 Job으로, 반복할 작업을 CronJob으로 실행한다. 두 리소스 모두 명령으로 먼저 만들어 파드의 상태와 로그를 확인하고, YAML로 실행 횟수, 동시에 실행할 수, 재시도, 스케줄을 정한다. 실습은 [Kubernetes Resource 관리 1 - Node와 Namespace](/posts/kubernetes-1-node-namespace/)에서 만든 `secloudit-namespace`에서 진행한다.

## Job의 종류

Job을 만들면 작업을 실행할 파드가 만들어진다.

![쿠버네티스가 Job 세 개를 만들고 각 Job이 Pod를 하나씩 실행하는 구조](./images/kubernetes-7-job-cronjob-1.svg)

- Pod로 일회성 작업을 실행하고, 작업이 성공적으로 완료되면 Pod가 종료된다.
- 파드 하나로 끝나는 단일잡, 여러 파드를 차례로 실행하는 다중잡, 여러 파드를 동시에 실행하는 병렬잡이 있다.

Deployment에서 ReplicaSet이 관리할 파드의 수를 지정하듯, Job에서는 수행할 일과 횟수, 방식을 설정한다.

## Job 실행하고 결과 확인하기

### 명령으로 만들기

아래 세 예제는 Job 이름이 모두 `secloudit-job`이다. 하나를 실행해 아래의 조회 명령으로 확인한 뒤, 지우고 다음 예제를 실행한다.

**job 실행 당시 시점을 로그로 출력**

```bash
# kubectl create job {JOB_NAME} --namespace {NAMESPACE_NAME} --image={IMAGE_NAME}:{VERSION} -- {COMMAND, ARGS, OPTIONS}
$ kubectl create job secloudit-job --namespace secloudit-namespace --image=busybox -- date
```


**10초 동안 대기하는 job 수행**

```bash
$ kubectl delete job secloudit-job --namespace secloudit-namespace
$ kubectl create job secloudit-job --namespace secloudit-namespace --image=busybox -- sleep 10
```


**지정한 문구 출력**

```bash
$ kubectl delete job secloudit-job --namespace secloudit-namespace
$ kubectl create job secloudit-job --namespace secloudit-namespace --image=busybox -- echo "Platform as a service!"
```


### 상태와 로그 조회하기

**Job 조회**

```bash
# 목록 조회
# kubectl get job --namespace {NAMESPACE_NAME}
$ kubectl get job --namespace secloudit-namespace

# 상세 조회
# kubectl describe job {JOB_NAME} --namespace {NAMESPACE_NAME}
$ kubectl describe job secloudit-job --namespace secloudit-namespace
```

**Pod 목록 조회**

```console
# kubectl get pod --namespace {NAMESPACE_NAME}
$ kubectl get pod --namespace secloudit-namespace
NAME                  READY   STATUS      RESTARTS   AGE
secloudit-job-kjvdp   0/1     Completed   0          25s
```

Job이 배포한 Pod는 명령을 실행한 뒤 종료되어 `Completed` 상태가 됐다.

**Pod 로그 조회**

```console
# kubectl logs {POD_NAME} --namespace {NAMESPACE_NAME}
$ kubectl logs secloudit-job-kjvdp --namespace secloudit-namespace
Mon Oct 27 01:58:21 UTC 2025
```

첫 번째 예제로 만든 Pod의 로그이며, `date`의 실행 결과다. 한 번만 출력하므로 **-f** 옵션으로 계속 볼 필요는 없다.


## Job의 실행 횟수와 재시도 정하기

YAML로 작성하면 실행 횟수와 동시에 실행할 수, 실패했을 때의 처리를 정할 수 있다. 예제에서 쓰는 필드는 다음과 같다.

- `restartPolicy`: 파드가 실패했을 때의 정책이다.
  - `Never`: 실패한 파드를 다시 살리지 않고, 새로운 파드를 만들어 실행한다.
  - `OnFailure`: 실패하면 해당 파드에서 재시작을 시도한다.
- `completions`: Job이 완료되기 위해 성공해야 하는 파드의 수다. 실패한 횟수는 세지 않는다.
- `parallelism`: 동시에 실행할 파드의 수이며 기본값은 1이다. 남은 `completions`보다 많이 띄우지는 않는다.
- `backoffLimit`: 실패했을 때 재시도하는 횟수이며 기본값은 6이다. 이 횟수를 채울 때까지 실패하면 Job은 실패로 끝난다.

여기서도 Job 이름이 모두 같다. Job의 파드 템플릿은 만든 뒤 바꿀 수 없어 그대로 적용하면 거부되므로, 예제마다 앞의 Job을 지우고 배포한다.

```bash
$ kubectl delete job secloudit-job --namespace secloudit-namespace
```

### 단일잡

파드 하나로 문구를 출력하고 끝난다. `restartPolicy`는 `Never`다.

```yaml
# 실습1) Job(단일잡)
apiVersion: batch/v1
kind: Job
metadata:
  name: secloudit-job
  namespace: secloudit-namespace
spec:
  template:
    spec:
      containers:
      - name: secloudit-container
        image: busybox
        command: ["echo", "Platform as a service!"]
      restartPolicy: Never
```

다음 단일잡은 `restartPolicy`를 `OnFailure`로 바꾸고, `backoffLimit`으로 재시도를 2번까지만 허용한다.

```yaml
# 실습2) Job(단일잡)
apiVersion: batch/v1
kind: Job
metadata:
  name: secloudit-job
  namespace: secloudit-namespace
spec:
  template:
    spec:
      containers:
      - name: secloudit-container
        image: busybox
        args: ["date"]
      restartPolicy: OnFailure
  backoffLimit: 2
```

### 다중잡

`completions`에 3을 적는다. `parallelism`은 적지 않아 파드가 하나씩 차례로 실행된다.

```yaml
# 실습3) Job(다중잡)
apiVersion: batch/v1
kind: Job
metadata:
  name: secloudit-job
  namespace: secloudit-namespace
spec:
  completions: 3
  template:
    metadata:
      labels:
        app: secloudit
    spec:
      restartPolicy: OnFailure
      containers:
      - name: secloudit-container
        image: busybox
        command: ["sleep", "30"]
```

### 병렬잡

`parallelism`에도 3을 적어 파드 세 개를 동시에 실행한다.

```yaml
# 실습4) Job(병렬잡)
apiVersion: batch/v1
kind: Job
metadata:
  name: secloudit-job
  namespace: secloudit-namespace
spec:
  completions: 3
  parallelism: 3
  template:
    metadata:
      labels:
        app: secloudit
    spec:
      restartPolicy: OnFailure
      containers:
      - name: secloudit-container
        image: quay.io/prometheus/busybox
        command: ["sleep", "20"]
```

## CronJob의 스케줄 정하기

CronJob은 정해진 시각마다 Job을 새로 만든다.

![매시간 실행되는 CronJob이 01:00, 02:00, 03:00에 Job을 하나씩 만들고 각 Job이 Pod를 실행하는 구조](./images/kubernetes-7-job-cronjob-2.svg)

- 정해진 스케줄에 따라 주기적으로 작업을 실행한다.
- 데이터 백업, 데이터 점검, 보고서 생성과 같은 주기적인 작업을 자동화하는 데 적합하다.

다음은 1분마다 실행되는 CronJob이다.

```yaml
apiVersion: batch/v1
kind: CronJob
metadata:
  name: secloudit-cronjob
  namespace: secloudit-namespace
spec:
  schedule: "*/1 * * * *"
  jobTemplate:
    spec:
      template:
        spec:
          restartPolicy: Never
          containers:
          - name: secloudit-container
            image: kubetm/init
            command: ["sh", "-c", "echo 'start';sleep 20; echo 'end'"]
          terminationGracePeriodSeconds: 0
  successfulJobsHistoryLimit: 2
  failedJobsHistoryLimit: 1
```

- `schedule`: 앞에서부터 분, 시, 일, 월, 요일 순서로 적는다.
  - 분 (Minutes): 0부터 59까지
  - 시 (Hours): 0부터 23까지
  - 일 (Day of Month): 1부터 31까지
  - 월 (Month): 1부터 12까지
  - 요일 (Day of Week): 0부터 6까지 (0은 일요일, 6은 토요일)
- `jobTemplate`: CronJob이 수행할 Job의 내용을 적는다.
- `successfulJobsHistoryLimit`, `failedJobsHistoryLimit`: 성공한 Job과 실패한 Job을 각각 몇 개까지 남길지 정한다.
- `timeZone`: `schedule`의 시간대를 `Asia/Seoul`처럼 적는다. 적지 않으면 kube-controller-manager의 시간대를 따른다.
- `concurrencyPolicy`: 앞의 Job이 끝나지 않았을 때 다음 Job을 실행할지 정한다. 기본값 `Allow`는 함께 실행하고, `Forbid`는 다음 Job을 건너뛴다.

## CronJob 실행하고 결과 확인하기

### 1분마다 시각 출력하기

아래 예제들은 CronJob 이름이 모두 `secloudit-cronjob`이므로, 앞에서 만든 CronJob이 있다면 지우고 실행한다. CronJob을 지우면 그 CronJob이 만든 Job과 Pod도 함께 지워진다.

```bash
$ kubectl delete cronjob secloudit-cronjob --namespace secloudit-namespace

# kubectl create cronjob {CRON_JOB_NAME} --namespace {NAMESPACE_NAME} --image={IMAGE_NAME}:{VERSION} --schedule={SCHEDULE} -- {COMMAND, ARGS, OPTIONS}
$ kubectl create cronjob secloudit-cronjob --namespace secloudit-namespace --image=busybox --schedule="*/1 * * * *" -- date
```

```console
$ kubectl get pod --namespace secloudit-namespace
NAME                               READY   STATUS              RESTARTS   AGE
secloudit-cronjob-29358863-lh88k   0/1     Completed           0          2m15s
secloudit-cronjob-29358864-6fksh   0/1     Completed           0          75s
secloudit-cronjob-29358865-4ns7b   0/1     ContainerCreating   0          15s
```

1분마다 Pod가 새로 배포되고, 작업을 마친 Pod는 종료된다.

```console
$ kubectl logs secloudit-cronjob-29358863-lh88k --namespace secloudit-namespace
Mon Oct 27 02:23:05 UTC 2025

$ kubectl logs secloudit-cronjob-29358864-6fksh --namespace secloudit-namespace
Mon Oct 27 02:24:05 UTC 2025

$ kubectl logs secloudit-cronjob-29358865-4ns7b --namespace secloudit-namespace
Mon Oct 27 02:25:05 UTC 2025
```

`date`의 실행 결과도 1분 간격이다.

### 10초 동안 대기하기

실행할 명령만 `sleep 10`으로 바꾼다.

```bash
$ kubectl delete cronjob secloudit-cronjob --namespace secloudit-namespace
$ kubectl create cronjob secloudit-cronjob --namespace secloudit-namespace --image=busybox --schedule="*/1 * * * *" -- sleep 10
```

```console
$ kubectl get pod --namespace secloudit-namespace
NAME                               READY   STATUS      RESTARTS   AGE
secloudit-cronjob-29358867-2djxm   0/1     Completed   0          2m39s
secloudit-cronjob-29358868-ld6sd   0/1     Completed   0          99s
secloudit-cronjob-29358869-vzb8b   0/1     Completed   0          39s
```

### 지정한 문구 출력하기

이번에는 실행할 때마다 같은 문구를 출력한다.

```bash
$ kubectl delete cronjob secloudit-cronjob --namespace secloudit-namespace
$ kubectl create cronjob secloudit-cronjob --namespace secloudit-namespace --image=quay.io/prometheus/busybox --schedule="*/1 * * * *" -- echo "Platform as a service!"
```

```console
$ kubectl get pod --namespace secloudit-namespace
NAME                               READY   STATUS      RESTARTS   AGE
secloudit-cronjob-29358970-48lb6   0/1     Completed   0          2m10s
secloudit-cronjob-29358971-m5pzg   0/1     Completed   0          70s
secloudit-cronjob-29358972-grhvx   0/1     Completed   0          10s
```

```console
$ kubectl logs secloudit-cronjob-29358970-48lb6 --namespace secloudit-namespace
Platform as a service!

$ kubectl logs secloudit-cronjob-29358971-m5pzg --namespace secloudit-namespace
Platform as a service!

$ kubectl logs secloudit-cronjob-29358972-grhvx --namespace secloudit-namespace
Platform as a service!
```

### YAML로 배포하기

스케줄을 설명한 절의 YAML을 `cronjob.yaml`로 저장해 사용한다. `sh -c`로 `echo`와 `sleep`을 이어서 실행하는 CronJob이다. 앞의 CronJob을 지운 뒤 배포한다.

```bash
$ kubectl delete cronjob secloudit-cronjob --namespace secloudit-namespace
$ kubectl apply -f cronjob.yaml
```

```console
$ kubectl get pod --namespace secloudit-namespace
NAME                               READY   STATUS      RESTARTS   AGE
secloudit-cronjob-29358857-6mr8z   0/1     Completed   0          102s
secloudit-cronjob-29358858-4f8v7   0/1     Completed   0          44s
```

```console
$ kubectl logs secloudit-cronjob-29358857-6mr8z --namespace secloudit-namespace
start
end

$ kubectl logs secloudit-cronjob-29358858-4f8v7 --namespace secloudit-namespace
start
end
```

### 남길 Job의 수 확인하기

만든 CronJob을 조회한다.

```bash
# 목록 조회
# kubectl get cronjob --namespace {NAMESPACE_NAME}
$ kubectl get cronjob --namespace secloudit-namespace

# 상세 조회
# kubectl describe cronjob {CRON_JOB_NAME} --namespace {NAMESPACE_NAME}
$ kubectl describe cronjob secloudit-cronjob --namespace secloudit-namespace
```

배포한 뒤 상세 조회를 하면 Job History Limit 값을 볼 수 있다. 아래는 값을 따로 정하지 않고 배포한 CronJob의 결과다.

```console
$ kubectl describe cronjob secloudit-cronjob --namespace secloudit-namespace
...
Successful Job History Limit: 3
Failed Job History Limit: 1
...
```

Job History Limit의 기본값은 성공한 Job이 3개, 실패한 Job이 1개다. 성공한 Job이 3개를 넘으면 제일 먼저 생성되었던 Job부터 자동으로 삭제되고, 그 Job이 만든 Pod도 함께 정리된다.

## 실습 리소스 지우기

이 글의 CronJob은 1분마다 계속 실행되므로 Job과 함께 지운다.

```bash
$ kubectl delete cronjob/secloudit-cronjob job/secloudit-job --ignore-not-found --namespace secloudit-namespace
```

## 정리

- 한 번으로 끝나는 작업은 Job으로, 같은 작업을 정해진 시각마다 반복하면 CronJob으로 실행한다. 계속 떠 있어야 하는 서버는 Deployment에 맡긴다.
- 차례로 처리해야 하는 작업은 `completions`만 늘리고, 서로 기다릴 필요가 없는 작업은 `parallelism`도 함께 늘린다.
- 작업이 다음 실행 시각까지 끝나지 않을 수 있으면 `concurrencyPolicy`를 `Forbid`로 바꿀지 정한다. 한국 시간에 맞춰 실행해야 하면 `timeZone`도 적는다.
- 작업이 제대로 실행됐는지는 파드의 상태와 로그로 확인한다. 오래된 실행의 로그까지 봐야 하면 남길 Job의 수를 늘려 둔다.

다음 글 [Kubernetes Resource 관리 8 - NetworkPolicy, RBAC](/posts/kubernetes-8-networkpolicy-rbac/)에서는 파드 사이의 통신을 제한하고, 사용자와 파드가 쓸 수 있는 권한을 정하는 방법을 다룬다.
