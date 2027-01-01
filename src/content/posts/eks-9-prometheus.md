---
title: "Prometheus로 서비스 지표 수집하기"
date: 2026-12-30T17:09:00+09:00
series: eks
description: "네임스페이스 안에 Prometheus와 blackbox_exporter를 배포하고, 애플리케이션 지표와 서비스의 응답 여부를 수집하는 방법."
---

`kubectl get pods`와 `kubectl logs`는 명령을 실행한 순간의 상태만 보여 준다. 응답이 언제부터 느려졌는지, 서비스가 언제 멈췄는지 알려면 지표를 계속 기록해야 한다. 하지만 쿠버네티스에서 많이 쓰는 모니터링 도구는 클러스터 권한이 있어야 설치할 수 있다.

이 글에서는 네임스페이스 권한만으로 Prometheus를 배포해 서비스 다섯 개의 상태를 수집한다. 방법을 비교하고, 지표가 있는 서비스와 없는 서비스를 나눠 수집한 뒤, 값이 들어오는지 확인한다.

## 모니터링 방법 비교하기

네임스페이스 권한과 쿼터 안에서 사용할 수 있는 방법을 비교했다.

| 방법 | 알 수 있는 것 | 필요한 것 |
| --- | --- | --- |
| kube-prometheus-stack | 노드, 파드, 서비스의 상태를 자동으로 수집 | CRD와 ClusterRole |
| 주기적으로 요청만 보내는 파드 | 서비스가 응답하는지 | 파드 하나 |
| Prometheus를 Deployment로 배포 | 응답 여부와 요청 수, 응답 시간, 에러율의 변화 | CPU limits 0.9코어, 수집 대상 직접 작성 |

쿠버네티스 모니터링에 많이 쓰는 kube-prometheus-stack은 CRD와 ClusterRole이 필요해 네임스페이스 권한으로는 설치할 수 없다. 응답하는지만 확인하는 방법은 간단하지만, 서비스가 느려졌을 때 언제부터 얼마나 느려졌는지 알 수 없다. 그래서 Prometheus를 일반 Deployment로 배포했다. CPU limits 0.9코어는 다음 글에서 배포할 Grafana까지 더한 값이다.

## 전체 구조

수집할 대상은 화면을 제공하는 `frontend`, API 서버인 `backend`, AI 작업을 처리하는 `ai-agent`, 그림을 인식하는 `cv`, 그리고 `redis`다. Prometheus는 보통 쿠버네티스 API로 수집할 대상을 찾지만, [네임스페이스 권한](/posts/eks-1-namespace-permission/)으로는 파드에 이 권한을 줄 수 없다. 그래서 Service 이름을 설정 파일에 적었다. 서비스가 다섯 개이고 이름도 바뀌지 않으므로 목록을 직접 관리한다. Service 이름으로 HTTP 요청을 보내는 데에는 별도의 권한이 필요 없다.

![grafana가 prometheus를 조회하고, prometheus 파드 안의 prometheus는 backend의 지표와 ai-agent, cv의 작업 지표를 직접 수집하며 blackbox는 frontend, redis, ai-agent, cv에 요청을 보내 응답을 확인하는 구조](./images/eks-9-prometheus-1.svg)

수집하는 방법은 서비스에 따라 두 가지로 나뉜다.

```text
지표를 제공하는 서비스
→ Prometheus가 15초마다 /metrics를 호출해 저장한다.

지표를 제공하지 않는 서비스
→ blackbox_exporter가 대신 요청을 보내고, 응답 여부를 지표로 바꾼다.
```

`ai-agent`와 `cv`에는 두 방법을 함께 사용한다. 끝난 작업의 기록은 `/metrics`에서 가져오고, 지금 요청을 받을 수 있는지는 blackbox로 확인한다.

필요한 파일은 다음과 같다.

```text
monitoring
├── kustomization.yaml
├── prometheus.yaml
└── config
    ├── prometheus.yml
    └── blackbox.yml
```

## 애플리케이션에서 지표 제공하기

### 요청 수와 응답 시간

`backend`에 `/metrics` 경로를 추가한다. FastAPI에서는 `prometheus-fastapi-instrumentator`를 사용하면 요청 수와 응답 시간이 자동으로 기록된다.

```python
from prometheus_fastapi_instrumentator import Instrumentator

Instrumentator(
    excluded_handlers=[r"^/(healthz|readyz|metrics)$"],
    should_exclude_streaming_duration=True,
).instrument(app).expose(app, include_in_schema=False)
```

`excluded_handlers`에는 기록하지 않을 경로를 적는다. 프로브가 10초마다 보내는 요청까지 세면 사용자가 보낸 요청의 수를 알기 어렵다. `should_exclude_streaming_duration`은 SSE처럼 오래 열려 있는 응답이 응답 시간을 왜곡하지 않게 한다.

`/metrics`를 호출하면 다음과 같은 형식으로 지표가 나온다.

```console
http_requests_total{handler="/v1/knowledge/{document_id}",method="GET",status="2xx"} 108.0
```

`handler`에는 요청한 주소가 아니라 `/v1/knowledge/{document_id}`라는 경로 틀이 기록된다. Prometheus는 라벨 값의 조합마다 시계열을 따로 저장하기 때문에, 주소의 ID나 사용자 ID를 라벨로 쓰면 [저장할 양이 계속 늘어난다](https://prometheus.io/docs/practices/naming/).

`/metrics`는 [Ingress의 규칙](/posts/eks-2-kustomize/)에 없으므로 클러스터 밖에서는 볼 수 없다.

### 직접 추가한 지표

자동으로 기록되지 않는 값은 `prometheus_client`로 추가한다. `backend`에는 열려 있는 SSE 연결 수와 대기 중인 AI 작업 수를 추가했다.

```python
from prometheus_client import Gauge

Gauge("notify_sse_connections", "열려 있는 SSE 연결 수").set_function(
    lambda: app.state.hub.total()
)
```

`Gauge`는 늘거나 줄어드는 값을 기록한다. `set_function`에 함수를 넘기면 Prometheus가 `/metrics`를 호출할 때마다 실행하므로, 연결이 생기거나 끊길 때 값을 따로 고치지 않아도 된다. `app.state.hub`는 [SSE 연결을 보관하는 객체](/posts/realtime-1-sse/)이고, 연결 수를 세는 `total()`을 추가했다.

```python
def total(self) -> int:
    return sum(len(conns) for conns in list(self._connections.values()))
```

지표는 요청을 처리하는 이벤트 루프와 다른 스레드에서 계산한다. 세는 도중에 연결이 바뀌면 오류가 날 수 있어 연결 목록을 `list`로 복사한 뒤에 센다.

대기 중인 작업 수는 데이터베이스에 저장한 작업의 상태로 센다. `/metrics`를 호출할 때마다 데이터베이스를 조회하면 데이터베이스가 느려졌을 때 다른 지표까지 수집하지 못한다. 그래서 [1분마다 실행되는 정리 작업](/posts/backend-3-job-recovery/)에서 대기 중인 작업을 세어 저장해 둔다.

```python
JOBS_WAITING = Gauge("jobs_waiting", "시작을 기다리는 작업 수", ["kind"])


async def count_waiting_jobs(state) -> None:
    async with state.sessionmaker() as session:
        rows = await session.execute(
            select(Job.kind, func.count()).where(Job.status == "queued").group_by(Job.kind)
        )
        waiting = {kind: count for kind, count in rows}
    for kind in JOB_KINDS:
        JOBS_WAITING.labels(kind).set(waiting.get(kind, 0))
```

`JOB_KINDS`는 작업 종류의 목록이다. 대기 중인 작업이 없는 종류는 조회 결과에 나오지 않으므로 0을 직접 넣는다. 넣지 않으면 작업이 모두 끝난 뒤에도 마지막 값이 남는다.

`ai-agent`와 `cv`에는 작업의 처리 시간을 추가했다. 다음은 `ai-agent`의 코드다.

```python
from prometheus_client import Summary

JOB_SECONDS = Summary("job_duration_seconds", "끝난 작업의 처리 시간", ["task", "status"])
for task in ("ingest", "purge", "propose"):
    for status in ("completed", "failed"):
        JOB_SECONDS.labels(task, status)

# 작업이 끝났을 때
JOB_SECONDS.labels(job.task, status).observe(time.monotonic() - started)
```

`ingest`와 `purge`는 문서를 처리하고 삭제하는 작업이고, `propose`는 초안을 만드는 작업이다. `Summary`는 기록한 횟수와 합계를 함께 저장한다. 그래서 지표 하나로 끝난 작업의 수와 평균 처리 시간을 모두 계산할 수 있다. 라벨이 있는 지표는 처음 기록할 때 만들어진다. 시작할 때 `labels`를 미리 호출해 0부터 내보내야 Prometheus가 첫 작업의 증가를 놓치지 않는다. 두 서비스의 `/metrics`는 `prometheus_client`의 `generate_latest()`가 만든 결과를 돌려준다.

## 지표가 있는 서비스 수집하기

`config/prometheus.yml`에 수집할 대상을 적는다.

```yaml
global:
  scrape_interval: 15s

scrape_configs:
  - job_name: backend
    metrics_path: /metrics
    static_configs:
      - targets: ["backend:8000"]

  - job_name: ai-workers
    metrics_path: /metrics
    static_configs:
      - targets: ["ai-agent:8000", "cv:8000"]
```

`backend:8000`은 Service 이름과 포트다. 수집에 성공하면 `up` 지표가 1, 실패하면 0으로 기록되므로 서비스가 응답하는지도 함께 알 수 있다. 수집 대상은 `/metrics`가 있는 버전을 배포한 뒤에 추가한다. 먼저 추가하면 404가 돌아와 정상인 서비스도 0으로 기록된다.

Service 이름으로 수집하는 방식은 파드가 하나일 때 맞는 구성이다. 파드가 여러 개면 수집할 때마다 다른 파드가 응답해 값이 섞인다. 이때는 `clusterIP: None`으로 만든 headless Service와 `dns_sd_configs`를 사용해 파드마다 따로 수집한다.

## 지표가 없는 서비스 확인하기

### 확인 방법 정의

`frontend`의 nginx와 `redis`는 Prometheus 형식의 지표를 제공하지 않는다. 이런 서비스는 [blackbox_exporter](https://github.com/prometheus/blackbox_exporter)가 요청을 보내 응답하는지 확인한다. `config/blackbox.yml`에 확인하는 방법을 모듈로 정의한다.

```yaml
modules:
  http_2xx:
    prober: http
    timeout: 5s
  tcp_connect:
    prober: tcp
    timeout: 5s
```

`http_2xx`는 HTTP 응답 코드가 2xx인지, `tcp_connect`는 TCP 연결이 되는지 확인한다. Redis는 연결만 확인하므로 비밀번호를 넘기지 않아도 된다.

### 요청을 blackbox로 보내기

blackbox에는 확인할 대상을 `target` 파라미터로 넘긴다. `frontend`를 확인하는 요청은 다음과 같다.

```text
localhost:9115/probe?module=http_2xx&target=http://frontend:8080/healthz
    ↓
blackbox가 frontend에 요청
    ↓
probe_success에 1 또는 0 기록
```

`/healthz`는 `frontend`의 nginx 설정에 추가한 주소로, 항상 `200`을 돌려준다. `frontend`의 프로브도 이 주소를 사용한다.

Prometheus가 이 주소로 요청하도록 `prometheus.yml`의 `scrape_configs`에 다음 내용을 추가한다.

```yaml
  - job_name: frontend
    metrics_path: /probe
    params:
      module: [http_2xx]
    static_configs:
      - targets: ["http://frontend:8080/healthz"]
    relabel_configs: &blackbox_relabel
      - source_labels: [__address__]
        target_label: __param_target
      - source_labels: [__param_target]
        target_label: instance
      - target_label: __address__
        replacement: localhost:9115

  - job_name: redis
    metrics_path: /probe
    params:
      module: [tcp_connect]
    static_configs:
      - targets: ["redis:6379"]
    relabel_configs: *blackbox_relabel
```

Prometheus는 원래 `targets`에 적은 주소로 요청을 보낸다. `relabel_configs`의 세 규칙은 요청이 blackbox로 가도록 주소를 바꾼다.

![targets에 적은 frontend 주소를 __param_target과 instance로 복사하고 __address__를 blackbox 주소로 바꿔, blackbox에 frontend를 확인하라는 요청을 보내는 과정](./images/eks-9-prometheus-2.svg)

1. `targets`에 적은 주소를 `__param_target`으로 복사한다. 이 값이 요청의 `target` 파라미터가 된다.
2. 같은 값을 `instance`로 복사한다. 지표에 확인한 대상의 이름이 남는다.
3. 요청을 보낼 주소인 `__address__`를 blackbox의 주소로 바꾼다.

`&blackbox_relabel`은 이 규칙에 붙인 이름이고, `*blackbox_relabel`로 같은 규칙을 다시 사용한다. `ai-agent`와 `cv`도 `frontend`와 같은 방식으로 `/readyz`를 확인하도록 추가한다.

## Prometheus 배포하기

`prometheus.yaml`은 다음과 같다. 쿼터가 있는 네임스페이스에서는 `resources`를 적어야 파드가 만들어진다.

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: prometheus
  labels: { app: prometheus }
spec:
  replicas: 1
  strategy:
    type: Recreate
  selector:
    matchLabels: { app: prometheus }
  template:
    metadata:
      labels: { app: prometheus }
    spec:
      automountServiceAccountToken: false
      securityContext:
        runAsNonRoot: true
        runAsUser: 65534
        runAsGroup: 65534
        fsGroup: 65534
      containers:
        - name: prometheus
          image: prom/prometheus:v3.16.0
          args:
            - --config.file=/etc/prometheus/prometheus.yml
            - --storage.tsdb.path=/prometheus
            - --storage.tsdb.retention.time=2d
          ports:
            - containerPort: 9090
          readinessProbe:
            httpGet: { path: /-/ready, port: 9090 }
            periodSeconds: 10
          livenessProbe:
            httpGet: { path: /-/healthy, port: 9090 }
            periodSeconds: 30
          resources:
            requests: { cpu: 100m, memory: 256Mi }
            limits: { cpu: 500m, memory: 512Mi }
          securityContext: &hardened
            allowPrivilegeEscalation: false
            readOnlyRootFilesystem: true
            capabilities: { drop: [ALL] }
          volumeMounts:
            - { name: config, mountPath: /etc/prometheus }
            - { name: data, mountPath: /prometheus }
        - name: blackbox
          image: prom/blackbox-exporter:v0.29.1
          args:
            - --config.file=/etc/blackbox/blackbox.yml
            - --web.listen-address=127.0.0.1:9115
          resources:
            requests: { cpu: 10m, memory: 32Mi }
            limits: { cpu: 100m, memory: 64Mi }
          securityContext: *hardened
          volumeMounts:
            - { name: blackbox-config, mountPath: /etc/blackbox }
      volumes:
        - name: config
          configMap: { name: prometheus-config }
        - name: blackbox-config
          configMap: { name: blackbox-config }
        - name: data
          emptyDir: { sizeLimit: 2Gi }
---
apiVersion: v1
kind: Service
metadata:
  name: prometheus
spec:
  selector: { app: prometheus }
  ports:
    - port: 9090
      targetPort: 9090
```

`/-/ready`와 `/-/healthy`는 Prometheus가 제공하는 상태 확인 주소다. `readinessProbe`를 적어 두면 `kubectl rollout status`가 Prometheus가 요청을 받을 수 있을 때까지 기다린다.

교체할 때 파드가 겹쳐 쿼터를 두 번 차지하지 않도록 `Recreate`를 사용했다. [서비스별로 정한 자원의 표](/posts/eks-3-requests-limits/)에서 `prometheus`의 값은 두 컨테이너를 더한 것이다.

### blackbox를 같은 파드에 둔 이유

blackbox는 `target`에 적힌 주소로 요청을 대신 보낸다. Service로 열어 두면 클러스터의 다른 파드도 이 기능을 쓸 수 있으므로, Prometheus와 같은 파드에 넣고 `127.0.0.1`에서만 요청을 받게 했다. 같은 파드의 컨테이너는 네트워크를 공유하므로 Prometheus는 `localhost:9115`로 접근할 수 있다.

### 저장 위치

EBS로 만든 PVC는 가용 영역 하나에 묶인다. 그 영역의 노드에 자리가 없으면 Prometheus가 뜨지 못한다. 최근 상태를 확인하는 용도이므로 어느 노드에서나 뜰 수 있는 `emptyDir`을 사용하고, `retention.time`으로 2일 동안만 보관한다. `emptyDir`의 기록은 파드가 새로 만들어지면 사라지므로, 오래 보관해야 한다면 PVC나 외부 저장소를 사용한다.

### 실행 권한

쿠버네티스 API를 사용하지 않으므로 `automountServiceAccountToken: false`로 토큰을 넣지 않는다. `runAsUser`의 65534는 이미지가 사용하는 `nobody` 계정의 번호다.

컨테이너의 `securityContext`에는 실행 중에 더 많은 권한을 얻지 못하게 하는 설정을 적었다.

| 설정 | 역할 |
| --- | --- |
| `allowPrivilegeEscalation: false` | 실행 중에 권한을 올리지 못함 |
| `readOnlyRootFilesystem: true` | 컨테이너의 파일을 읽기 전용으로 만듦. Prometheus는 `emptyDir`을 연결한 `/prometheus`에만 쓸 수 있음 |
| `capabilities: { drop: [ALL] }` | root의 권한을 나눈 리눅스 capability를 모두 뺌 |

`&hardened`는 앞의 `&blackbox_relabel`처럼 설정에 붙인 이름이다. `*hardened`로 blackbox에도 같은 설정을 사용한다.

## 설정 파일을 ConfigMap으로 만들기

설정 파일은 `kustomization.yaml`의 `configMapGenerator`로 ConfigMap을 만들어 파드에 넣는다.

```yaml
apiVersion: kustomize.config.k8s.io/v1beta1
kind: Kustomization
namespace: team-a

resources:
  - prometheus.yaml

configMapGenerator:
  - name: prometheus-config
    files:
      - prometheus.yml=config/prometheus.yml
  - name: blackbox-config
    files:
      - blackbox.yml=config/blackbox.yml
```

ConfigMap만 수정하면 이미 떠 있는 파드는 새로 만들어지지 않는다. `configMapGenerator`는 파일 내용으로 만든 해시를 ConfigMap 이름 뒤에 붙이고, Deployment가 참조하는 이름도 함께 바꾼다. 그래서 설정을 고치고 적용하면 새 파드가 만들어지면서 바뀐 설정을 읽는다.

```bash
$ kubectl apply -k monitoring
$ kubectl rollout status deployment/prometheus
```

## 수집 확인하기

Prometheus는 기본 설정에 로그인 기능이 없어 Ingress로 공개하면 접속한 사람이 모두 지표를 볼 수 있다. Ingress를 만들지 않고 `port-forward`로 접속한다.

```bash
$ kubectl port-forward service/prometheus 9090:9090
```

`http://localhost:9090`에서 `up`과 `probe_success`를 조회하면 수집 대상마다 값이 나온다. 다음은 그중 일부다.

```console
up{instance="backend:8000", job="backend"}                               1
probe_success{instance="http://frontend:8080/healthz", job="frontend"}   1
probe_success{instance="redis:6379", job="redis"}                        1
```

blackbox를 거친 서비스는 `up`이 아니라 `probe_success`를 본다. 이때 `up`은 blackbox가 응답했는지를 뜻하므로 `frontend`가 멈춰도 1로 남는다.

## 정리

이 구성은 서비스가 적고 이름이 바뀌지 않는 네임스페이스에 맞는다. 상황이 달라지면 다음과 같이 바꾼다.

- 클러스터 권한이 있으면 대상을 직접 적지 않아도 되는 kube-prometheus-stack을 먼저 검토한다.
- 서비스의 파드를 늘리면 Service 이름으로 수집하던 대상을 headless Service로 바꾼다.
- 지표를 새로 만들 때는 라벨에 들어갈 값의 종류가 몇 개인지부터 센다.
- 값이 0이면 수집 방법을 먼저 본다. 직접 수집하는 서비스는 `up`, 요청을 대신 보내는 서비스는 `probe_success`가 기준이다.

다음 글 [Grafana로 서비스 현황 대시보드 만들기](/posts/eks-10-grafana/)에서는 수집한 지표를 한 화면에 모은다.
