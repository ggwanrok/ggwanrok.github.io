---
title: "Kubernetes Resource 관리 7 - Job, CronJob"
date: 2025-12-10T17:21:51.198+09:00
series: cloud-native
description: "일회성 작업을 실행하는 Job과 정해진 주기로 Job을 만드는 CronJob을 CLI와 YAML로 다루기."
---

## Job

![쿠버네티스가 Job 세 개를 만들고 각 Job이 Pod를 하나씩 실행하는 구조](./images/kubernetes-7-job-cronjob-1.svg)

- Pod로 일회성 작업을 실행하고, 작업이 성공적으로 완료되면 Pod가 종료된다.
- 단일잡, 다중잡, 병렬잡 종류가 있다.

deployment 리소스에서는 replicaset이 관리할 파드의 갯수를 지정했던 것처럼,
job에서는 **수행하는 일이나, 횟수, 방식 등**을 설정할 수 있다.

### 생성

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


### 조회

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
secloudit-job-98xb2   0/1     Completed   0          25s
```

Job이 Pod를 배포하고, 배포된 Pod가 명령을 실행한 뒤 종료된 것을 확인할 수 있다.

**Pod 로그 조회**

```console
# kubectl logs {POD_NAME} --namespace {NAMESPACE_NAME}
$ kubectl logs secloudit-job-kjvdp --namespace secloudit-namespace
Mon Oct 27 01:58:21 UTC 2025
```

첫 번째 예제로 만든 Pod의 로그를 조회하면 `date`의 실행 결과가 출력된 것을 확인할 수 있다.

> 1회성 로깅이기 때문에 **-f** 옵션을 통해서 지속적으로 볼 필요는 없다.


### YAML 파일 배포를 통한 여러 기능 수행

여기서도 Job 이름이 모두 같다. Job의 파드 템플릿은 만든 뒤 바꿀 수 없어 그대로 적용하면 거부되므로, 예제마다 앞의 Job을 지우고 배포한다.

```bash
$ kubectl delete job secloudit-job --namespace secloudit-namespace
```

```yaml
# 실습4) Job(단일잡)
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

```yaml
# 실습5) Job(단일잡)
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

```yaml
# 실습6) Job(다중잡)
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

```yaml
#실습7) Job(병렬잡)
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

- restartPolicy
  - 해당 필드값을 통해서 파드가 실패했을 때의 정책을 설정할 수 있다.
    - Never : 한번 실패한 파드를 다시 살리지 마라. 새로운 파드를 파서 실행하도록 함.
    - OnFailure : 실패했다는 상황에는 해당 파드에서 재시작을 시도해라.

- completions
  - 해당 job이 완료되기 위해 성공해야 하는 파드의 총 갯수 설정
    - value 값에 따라서, 작업이 수행되는 총 횟수가 결정됨. (실패한 횟수는 세지 않는다)

- parallelism
  - 해당 job을 실행할 때, 동시에 실행될 파드의 총 갯수 설정

- backoffLimit
  - 해당 job이 실패하더라도 해당 value 만큼의 재시도를 해라.
    - default : 6
    - 해당 숫자가 채워질 때까지 수행실패를 하게된다면, job수행 실패로 끝난다.
      - 성공을 보장하는게 아닌, 정해진 횟수까지 재시도한다는게 이런 뜻이다.

## CronJob

![매시간 실행되는 CronJob이 01:00, 02:00, 03:00에 Job을 하나씩 만들고 각 Job이 Pod를 실행하는 구조](./images/kubernetes-7-job-cronjob-2.svg)

- 정해진 스케줄에 따라 주기적으로 작업을 실행한다.
- 데이터 백업, 데이터 점검, 보고서 생성과 같은 주기적인 작업을 자동화하는 데 적합하다.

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

- 특징적인 부분 : **schedule** , jobTemplate, successfulJobsHistoryLimit, failedJobsHistoryLimit
  - schedule
    - 앞에서부터 분, 시, 일, 월, 요일 순서로 적는다.
      - 분 (Minutes): 0부터 59까지
      - 시 (Hours): 0부터 23까지
      - 일 (Day of Month): 1부터 31까지
      - 월 (Month): 1부터 12까지
      - 요일 (Day of Week): 0부터 6까지 (0은 일요일, 6은 토요일)
  - jobTemplate
    - 해당 cronjob이 수행할 job에 대한 정보를 담는 필드
  - successfulJobsHistoryLimit, failedJobsHistoryLimit
    - 성공/실패한 각각 완료한 job리소스에 대해서 얼마나 기록해둘지 설정하는 필드

### 조회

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

### 생성

#### 상황 1. date 는 무엇인가?

아래 예제들은 CronJob 이름이 모두 `secloudit-cronjob`이므로, 앞에서 만든 CronJob을 지우고 실행한다. CronJob을 지우면 그 CronJob이 만든 Job과 Pod도 함께 지워진다.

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

CronJob에 의해 Pod가 배포되고, 배포된 Pod가 작업을 실행한 뒤 종료되며, 정해진 시간 간격으로 작업이 반복되는 것을 확인할 수 있다.

```console
$ kubectl logs secloudit-cronjob-29358863-lh88k --namespace secloudit-namespace
Mon Oct 27 02:23:05 UTC 2025

$ kubectl logs secloudit-cronjob-29358864-6fksh --namespace secloudit-namespace
Mon Oct 27 02:24:05 UTC 2025

$ kubectl logs secloudit-cronjob-29358865-4ns7b --namespace secloudit-namespace
Mon Oct 27 02:25:05 UTC 2025
```

각 Pod의 로그를 조회하면 `date`의 실행 결과가 1분 간격으로 출력된 것을 확인할 수 있다.

#### 상황 2. 수행이 시작되면 10초 동안 대기하는 작업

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

이번에도 1분마다 새로운 Pod가 배포되고, 작업을 마친 뒤 종료된 것을 확인할 수 있다.

#### 상황 3. 지정된 문구 출력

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

종료된 각 Pod의 로그를 조회하면 입력한 문구가 출력된 것을 확인할 수 있다.

#### 상황 4. yaml 을 통한 배포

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

- echo 사용방법 인지하기

앞의 CronJob을 지운 뒤 `kubectl apply -f {cronjob.yaml파일 명}` 을 입력하여 배포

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

종료된 각 Pod의 로그를 조회하면 `echo`로 입력한 `start`와 `end`가 출력된 것을 확인할 수 있다.
