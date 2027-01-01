---
title: "Grafana로 서비스 현황 대시보드 만들기"
date: 2026-12-30T17:10:00+09:00
series: eks
description: "Prometheus에 저장된 지표로 서비스 현황 대시보드를 만들고, 데이터 소스와 대시보드를 파일로 관리하며 배포하는 방법."
---

지표를 수집해도 필요할 때마다 쿼리를 직접 입력해야 한다면, 서비스가 정상인지 한눈에 알기 어렵다. 화면에서 만든 대시보드는 파드가 새로 만들어지면 사라질 수도 있다.

이 글에서는 [Prometheus로 서비스 지표 수집하기](/posts/eks-9-prometheus/)에서 수집한 지표를 Grafana 대시보드 하나로 모으고, 그 대시보드를 파일로 관리한다. 화면을 먼저 보고 쿼리, 대시보드 파일, 배포 순서로 다룬 뒤, 서비스를 잠시 내려 표시가 바뀌는지 확인한다.

## 대시보드 화면

완성된 대시보드의 위쪽은 다음과 같다.

![맨 윗줄에 backend, frontend, redis가 UP으로 표시되고 그 아래에 경로별 분당 요청 수, 응답 시간 p95, 5xx 에러율, backend 메모리 그래프가 있는 Grafana 대시보드](./images/eks-10-grafana-1.png)

맨 윗줄에서 서비스가 응답하는지와 `backend`가 켜진 시간을 확인하고, 그 아래에서 요청 수와 응답 시간, 에러율, 메모리의 변화를 본다. 에러율과 메모리 그래프의 빨간 선은 확인이 필요한 기준이다. 에러율은 5%, 메모리는 limits의 85%로 정했다.

![ai-agent와 cv가 UP으로 표시되고 SSE 연결 수, 최근 1시간 동안 끝난 AI 작업 수, AI 작업 평균 처리 시간 그래프가 있는 Grafana 대시보드 아래쪽](./images/eks-10-grafana-2.png)

오래 걸리는 작업을 처리하는 `ai-agent`와 `cv`는 아래에 모았다. 작업이 실패하면 끝난 작업 수에 `failed`로 나타난다. `propose`는 초안 생성, `recognize`는 그림 인식, `ingest`와 `purge`는 문서 처리와 삭제 작업이다.

끝난 작업만 보면 작업이 밀려 있는지 알 수 없다. 그 아래에는 아직 시작하지 않은 작업의 수를 표시한다.

![초안 생성 작업인 propose의 대기 수가 늘어났다가 하나씩 처리되면서 0으로 줄어드는 대기 중인 AI 작업 수 그래프](./images/eks-10-grafana-4.png)

## 사용한 쿼리

Prometheus의 지표는 PromQL로 조회한다. 주요 항목에 사용한 쿼리는 다음과 같다.

| 항목 | PromQL |
| --- | --- |
| `backend` 응답 여부 | `up{job="backend"}` |
| 다른 서비스의 응답 여부 | `probe_success{job="frontend"}` |
| 경로별 분당 요청 수 | `sum by (handler) (rate(http_requests_total{job="backend"}[5m])) * 60` |
| `backend` 메모리 | `process_resident_memory_bytes{job="backend"}` |
| `backend`가 켜진 시간 | `time() - process_start_time_seconds{job="backend"}` |
| 열려 있는 SSE 연결 수 | `sum(notify_sse_connections{job="backend"})` |
| 대기 중인 AI 작업 수 | `max by (kind) (jobs_waiting{job="backend"})` |
| 최근 1시간 동안 끝난 작업 수 | `sum by (task, status) (increase(job_duration_seconds_count{job="ai-workers"}[1h]))` |
| AI 작업 평균 처리 시간 | `sum by (task) (increase(job_duration_seconds_sum{job="ai-workers",status="completed"}[1h])) / sum by (task) (increase(job_duration_seconds_count{job="ai-workers",status="completed"}[1h]))` |

평균 처리 시간은 성공한 작업만 계산하고, 차례를 기다린 시간은 포함하지 않는다.

켜진 시간은 재시작을 확인하는 데 쓴다. 배포하지 않았는데 이 값이 갑자기 0에 가까워졌다면 컨테이너가 재시작된 것이다.

### 응답 시간

응답 시간은 평균 대신 p95로 확인한다. p95는 전체 요청의 95%가 이 시간 안에 끝났다는 뜻이다. 평균은 빠른 요청이 많으면 느린 요청이 드러나지 않는다.

```txt
histogram_quantile(0.95,
  sum by (le) (rate(http_request_duration_highr_seconds_bucket{job="backend"}[5m]))
)
```

`highr`은 구간을 촘촘하게 나눈(high resolution) 지표라는 뜻으로, 라이브러리가 붙인 이름이다.

### 에러율

에러율은 전체 요청 가운데 5xx 응답의 비율로 계산한다.

```txt
100 * (sum(rate(http_requests_total{job="backend",status="5xx"}[5m])) or vector(0))
    / clamp_min(sum(rate(http_requests_total{job="backend"}[5m])), 1e-9)
```

`or vector(0)`은 5xx가 한 번도 없을 때 그래프가 끊기지 않도록 0을 채운다. `clamp_min`은 요청이 없을 때 0으로 나누는 것을 막는다.

### 대기 중인 작업

`jobs_waiting`은 데이터베이스에서 센 값이라 `backend`가 여러 대여도 모두 같은 수를 내보낸다. `sum`으로 더하면 실제보다 많아지므로 `max`를 사용한다. SSE 연결 수는 반대로 서버마다 다른 연결을 세므로 `sum`으로 더한다.

대기 수가 늘었다가 줄어들면 작업이 몰렸다가 처리된 것이다. 줄어들지 않고 끝난 작업 수도 그대로라면 AI 서버가 작업을 시작하지 못하고 있는지 확인한다.

## 대시보드를 파일로 정의하기

Grafana는 시작할 때 설정 폴더의 파일을 읽어 데이터 소스와 대시보드를 등록한다([Grafana 문서](https://grafana.com/docs/grafana/latest/administration/provisioning/)). 화면에서 직접 등록하지 않아도 파드가 새로 만들어질 때마다 같은 상태로 시작한다. `monitoring` 폴더에 다음 파일을 추가한다.

```text
monitoring
├── grafana.yaml
└── config
    └── grafana
        ├── datasources.yml
        ├── dashboards.yml
        └── overview.json
```

### 데이터 소스

`datasources.yml`에는 Prometheus의 주소를 적는다.

```yaml
apiVersion: 1
datasources:
  - name: Prometheus
    uid: prometheus
    type: prometheus
    access: proxy
    url: http://prometheus:9090
    isDefault: true
```

### 대시보드

`dashboards.yml`에는 대시보드 파일이 있는 폴더를 적는다.

```yaml
apiVersion: 1
providers:
  - name: default
    type: file
    allowUiUpdates: false
    options:
      path: /etc/grafana/dashboards
```

대시보드는 `overview.json`에 정의한다. 응답 시간 패널 하나만 있는 대시보드는 다음과 같다.

```json
{
  "uid": "overview",
  "title": "서비스 현황",
  "timezone": "browser",
  "refresh": "30s",
  "time": { "from": "now-3h", "to": "now" },
  "schemaVersion": 39,
  "panels": [
    {
      "id": 1,
      "type": "timeseries",
      "title": "응답시간 p95",
      "gridPos": { "x": 0, "y": 0, "w": 12, "h": 8 },
      "targets": [
        {
          "refId": "A",
          "expr": "histogram_quantile(0.95, sum by (le) (rate(http_request_duration_highr_seconds_bucket{job=\"backend\"}[5m])))",
          "legendFormat": "p95"
        }
      ],
      "fieldConfig": { "defaults": { "unit": "s", "min": 0 } }
    }
  ]
}
```

`gridPos`는 가로를 24칸으로 나눈 위치와 크기이고, `expr`에는 Prometheus에 보낼 쿼리를 적는다. 패널을 추가할 때는 `panels`에 이어서 넣는다.

서비스가 응답하는지는 값 하나를 크게 보여 주는 `stat` 패널로 표시한다. 다음은 `frontend`의 패널이다.

```json
{
  "id": 2,
  "type": "stat",
  "title": "frontend",
  "gridPos": { "x": 12, "y": 0, "w": 6, "h": 4 },
  "targets": [{ "refId": "A", "expr": "probe_success{job=\"frontend\"}" }],
  "options": {
    "colorMode": "background",
    "graphMode": "none",
    "reduceOptions": { "calcs": ["lastNotNull"] }
  },
  "fieldConfig": {
    "defaults": {
      "mappings": [
        {
          "type": "value",
          "options": {
            "0": { "text": "DOWN", "color": "red" },
            "1": { "text": "UP", "color": "green" }
          }
        }
      ],
      "noValue": "수집 안 됨",
      "color": { "mode": "fixed", "fixedColor": "gray" }
    }
  }
}
```

`mappings`는 0과 1을 글자와 색으로 바꾼다. `backend`의 패널은 `expr`에 `up{job="backend"}`를 적는다.

`allowUiUpdates: false`로 두면 화면에서 고친 내용이 저장되지 않으므로, 수정할 때는 JSON 파일을 바꾼다. 그래야 Git에 있는 파일과 화면의 대시보드가 항상 같다.

## Grafana 배포하기

### Deployment

관리자 계정은 `grafana-admin`이라는 Secret에 `admin-user`와 `admin-password` 키로 미리 넣어 둔다. `grafana.yaml`에서는 이 계정을 환경변수로 전달하고, 앞에서 만든 파일을 Grafana가 읽는 위치에 넣는다. Deployment의 `template.spec`에서 관련된 부분은 다음과 같다.

```yaml
securityContext:
  runAsNonRoot: true
  runAsUser: 472
  fsGroup: 472
containers:
  - name: grafana
    image: grafana/grafana:13.3.1
    ports:
      - containerPort: 3000
    env:
      - name: GF_SECURITY_ADMIN_USER
        valueFrom:
          secretKeyRef: { name: grafana-admin, key: admin-user }
      - name: GF_SECURITY_ADMIN_PASSWORD
        valueFrom:
          secretKeyRef: { name: grafana-admin, key: admin-password }
      - { name: GF_USERS_ALLOW_SIGN_UP, value: "false" }
      - { name: GF_AUTH_ANONYMOUS_ENABLED, value: "false" }
    readinessProbe:
      httpGet: { path: /api/health, port: 3000 }
      periodSeconds: 10
    resources:
      requests: { cpu: 50m, memory: 128Mi }
      limits: { cpu: 300m, memory: 384Mi }
    securityContext:
      allowPrivilegeEscalation: false
      readOnlyRootFilesystem: true
      capabilities: { drop: [ALL] }
    volumeMounts:
      - { name: provisioning, mountPath: /etc/grafana/provisioning }
      - { name: dashboards, mountPath: /etc/grafana/dashboards }
      - { name: data, mountPath: /var/lib/grafana }
      - { name: tmp, mountPath: /tmp }
volumes:
  - name: provisioning
    projected:
      sources:
        - configMap:
            name: grafana-provisioning
            items:
              - { key: datasources.yml, path: datasources/datasources.yml }
              - { key: dashboards.yml, path: dashboards/dashboards.yml }
  - name: dashboards
    configMap: { name: grafana-dashboards }
  - name: data
    emptyDir: { sizeLimit: 256Mi }
  - name: tmp
    emptyDir: { sizeLimit: 64Mi }
```

파일마다 들어가는 위치는 다음과 같다.

| 파일 | ConfigMap | 파드 안의 위치 |
| --- | --- | --- |
| `datasources.yml` | `grafana-provisioning` | `/etc/grafana/provisioning/datasources` |
| `dashboards.yml` | `grafana-provisioning` | `/etc/grafana/provisioning/dashboards` |
| `overview.json` | `grafana-dashboards` | `/etc/grafana/dashboards` |

Grafana는 `provisioning` 아래의 `datasources`와 `dashboards` 폴더에서 설정 파일을 찾는다. ConfigMap의 파일은 한 폴더에 모두 들어가므로, `items`의 `path`로 파일마다 폴더를 지정했다. 데이터 소스와 대시보드는 시작할 때마다 파일에서 다시 등록되므로 `/var/lib/grafana`에는 `emptyDir`을 사용했다.

컨테이너의 `securityContext`는 [Prometheus](/posts/eks-9-prometheus/)와 같다. 컨테이너의 파일이 읽기 전용이므로, Grafana가 파일을 쓰는 `/var/lib/grafana`와 `/tmp`에는 쓸 수 있는 볼륨을 연결했다. `GF_USERS_ALLOW_SIGN_UP`과 `GF_AUTH_ANONYMOUS_ENABLED`를 `false`로 두면 회원가입과 로그인하지 않은 접근이 꺼져, 미리 만든 관리자 계정으로만 들어갈 수 있다.

Service는 Prometheus와 같은 형식으로 만들고 포트만 3000으로 바꾼다.

### ConfigMap

`kustomization.yaml`의 `resources`와 `configMapGenerator`에 Grafana의 파일을 추가한다.

```yaml
resources:
  - prometheus.yaml
  - grafana.yaml

configMapGenerator:
  # prometheus-config, blackbox-config는 그대로 둔다
  - name: grafana-provisioning
    files:
      - datasources.yml=config/grafana/datasources.yml
      - dashboards.yml=config/grafana/dashboards.yml
  - name: grafana-dashboards
    files:
      - overview.json=config/grafana/overview.json
```

Grafana도 Ingress로 공개하지 않고, 적용한 뒤 `port-forward`로 접속한다.

```bash
$ kubectl apply -k monitoring
$ kubectl rollout status deployment/grafana
$ kubectl port-forward service/grafana 3000:3000
```

`http://localhost:3000`에 로그인하면 서비스 현황 대시보드를 볼 수 있다.

## 서비스가 멈췄을 때 확인하기

`frontend`를 잠시 내려 대시보드에 표시되는지 확인한다. 그동안 화면에 접속할 수 없으므로 사용자가 없는 시간에 실행한다.

```bash
$ kubectl scale deployment/frontend --replicas=0
```

다음 수집에서 `probe_success`가 0으로 바뀌고, 대시보드에는 `DOWN`으로 표시된다.

![frontend만 빨간색 DOWN으로 바뀌고 backend와 redis는 초록색 UP인 대시보드 맨 윗줄](./images/eks-10-grafana-3.png)

확인이 끝나면 다시 띄운다.

```bash
$ kubectl scale deployment/frontend --replicas=1
```

## 대시보드로 알 수 없는 것

모든 항목이 정상으로 표시되어도 서비스에 문제가 있을 수 있다. 다음 값은 이 대시보드에 나오지 않으므로 다른 방법으로 확인한다.

| 알 수 없는 것 | 이유 | 확인하는 방법 |
| --- | --- | --- |
| 파드의 재시작 횟수와 이유 | 쿠버네티스 API 권한이 필요함 | `kubectl get pods`, `kubectl describe pod` |
| 컨테이너 전체의 CPU, 메모리 | `/metrics`에는 파이썬 프로세스의 사용량만 있고, 컨테이너의 사용량을 수집하려면 클러스터 권한이 필요함 | `kubectl top pods` |
| 쿼터 사용량 | 쿠버네티스 API 권한이 필요함 | `kubectl describe quota` |
| Ingress가 거절한 요청 | `backend`에 도착하지 않음 | 응답 코드와 본문 |

예를 들어 업로드한 파일이 Ingress의 크기 제한에 걸리면 사용자는 413 응답을 받는다. 하지만 요청이 `backend`에 도착하지 않았으므로 요청 수와 에러율에는 아무 변화가 없다.

## 정리

대시보드는 위에서 아래로 읽으면서 다음에 볼 곳을 정하는 데 쓴다.

- `DOWN`이 있으면 그 서비스의 파드 상태부터 본다.
- 모두 `UP`인데 느리다면 p95가 오르기 시작한 시각을 찾고, 그때 어느 경로의 요청 수가 늘었는지 비교한다.
- 배포하지 않았는데 켜진 시간이 짧아졌으면 재시작한 이유를 확인한다.
- 작업이 늦다는 문의가 오면 대기 수를 먼저 본다. 대기 수가 많으면 앞의 작업이 밀린 것이고, 0에 가까우면 평균 처리 시간이 길어졌는지 본다.
- 그래프가 모두 평소와 같은데 문의가 들어오면 요청이 `backend`까지 왔는지 의심한다.

다음 글 [배포한 서비스의 장애 원인 찾기](/posts/eks-11-troubleshooting/)에서는 대시보드에서 이상을 본 다음 원인을 좁혀 가는 순서를 다룬다.
