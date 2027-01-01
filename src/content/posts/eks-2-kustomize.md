---
title: "Kustomize로 배포 구성하기"
date: 2026-12-30T17:02:00+09:00
series: eks
description: "Deployment, Service, Ingress 매니페스트를 작성하고 Kustomize로 묶어 네임스페이스에 적용하는 방법."
---

서비스마다 Deployment와 Service가 있고 이미지 태그는 배포할 때마다 바뀐다. 파일을 하나씩 `kubectl apply -f`로 적용하면 빠뜨리기 쉽고, 네임스페이스와 이미지 주소도 파일마다 반복해서 적어야 한다.

이 글에서는 [네임스페이스 권한으로 EKS 배포 환경 준비하기](/posts/eks-1-namespace-permission/)에서 준비한 네임스페이스에 서비스를 배포한다. `backend`를 예로 Deployment와 Service, Ingress를 작성하고, Kustomize로 묶어 한 번에 적용한다.

## Kustomize를 쓴 이유

여러 매니페스트를 묶어 관리하는 도구로는 Helm과 Kustomize를 많이 쓴다. Helm은 값을 넣는 자리를 만들어 둔 템플릿으로 매니페스트를 생성하고, Kustomize는 완성된 YAML을 그대로 두고 바꿀 부분만 따로 적는다. Kustomize도 개발, 스테이징처럼 환경별로 다른 값을 overlay로 나눌 수 있지만, 환경마다 구조까지 달라진다면 Helm의 템플릿이 유용하다. 여기서는 배포할 환경이 하나라서 템플릿으로 나눌 값이 거의 없으므로 Kustomize를 사용한다. Kustomize는 `kubectl`에 포함되어 있어 따로 설치하지 않아도 된다.

## 디렉터리 구성

매니페스트는 애플리케이션 코드와 분리해 배포 저장소에서 관리했다.

```text
infra
├── base
│   ├── kustomization.yaml
│   ├── backend.yaml
│   ├── frontend.yaml
│   ├── ai-agent.yaml
│   ├── cv.yaml
│   ├── redis.yaml
│   └── ingress.yaml
└── monitoring
    ├── kustomization.yaml
    ├── prometheus.yaml
    ├── grafana.yaml
    └── config
```

서비스마다 파일을 하나씩 두고 Deployment와 Service를 함께 적었다. 모니터링은 애플리케이션을 배포할 때 함께 바뀌지 않도록 폴더를 나눴다.

## Deployment와 Service 작성하기

`backend.yaml`은 다음과 같다. 서비스 간 토큰처럼 Secret에 있는 값은 `REDIS_URL`과 같은 형식으로 추가한다.

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: backend
  labels: { app: backend }
spec:
  replicas: 1
  revisionHistoryLimit: 3
  selector:
    matchLabels: { app: backend }
  template:
    metadata:
      labels: { app: backend }
    spec:
      serviceAccountName: app-s3
      terminationGracePeriodSeconds: 30
      securityContext:
        runAsNonRoot: true
      containers:
        - name: backend
          image: backend
          ports:
            - containerPort: 8000
          env:
            - { name: APP_ENV, value: prod }
            - { name: UVICORN_ROOT_PATH, value: /api }
            - { name: ALLOWED_ORIGINS, value: "https://app.example.com" }
            - { name: AI_AGENT_URL, value: "http://ai-agent:8000" }
            - { name: CV_URL, value: "http://cv:8000" }
            - name: REDIS_URL
              valueFrom:
                secretKeyRef: { name: backend-secrets, key: REDIS_URL }
          envFrom:
            - secretRef: { name: db-credentials }
            - configMapRef: { name: app-s3-config }
          readinessProbe:
            httpGet: { path: /readyz, port: 8000 }
            periodSeconds: 10
            failureThreshold: 3
          livenessProbe:
            httpGet: { path: /healthz, port: 8000 }
            initialDelaySeconds: 10
            periodSeconds: 20
          resources:
            requests: { cpu: 250m, memory: 512Mi }
            limits: { cpu: "1", memory: 1Gi }
---
apiVersion: v1
kind: Service
metadata:
  name: backend
spec:
  selector: { app: backend }
  ports:
    - port: 8000
      targetPort: 8000
```

### 이미지와 실행 계정

`image`에는 `backend`라는 짧은 이름만 적었다. 실제 이미지 저장소와 태그는 뒤에서 작성할 `kustomization.yaml`에서 정한다.

`runAsNonRoot: true`는 컨테이너가 root로 실행되는 것을 막는다. [Dockerfile](/posts/eks-docker-image/)의 `USER`를 번호로 적었으므로 쿠버네티스가 root가 아닌지 확인할 수 있다.

`serviceAccountName`에는 [이전 글](/posts/eks-1-namespace-permission/)에서 확인한, S3 권한이 연결된 계정을 적는다.

### 환경변수

환경변수를 넣는 방법은 세 가지를 함께 썼다.

```text
env의 value
→ 공개되어도 되는 값을 직접 적는다.

env의 secretKeyRef
→ Secret에서 키 하나를 골라 넣는다.

envFrom
→ Secret이나 ConfigMap의 모든 키를 환경변수로 넣는다.
```

각 방식의 차이는 [ConfigMap, Secret](/posts/kubernetes-6-configmap-secret/)에서 다뤘다.

`ALLOWED_ORIGINS`는 [저장과 삭제 요청을 받아 줄 화면의 주소](/posts/backend-6-session-login/)다. `APP_ENV`가 `prod`이면 이런 값이 빠졌을 때 [서버가 시작하지 않는다](/posts/backend-1-modular-monolith/).

`AI_AGENT_URL`의 `ai-agent`는 Service 이름이다. 같은 네임스페이스에서는 Service 이름만으로 다른 서비스를 호출할 수 있다.

`env`에 적은 환경변수는 `$(이름)`으로 참조할 수 있다. `redis.yaml`에서는 Secret의 비밀번호를 서버의 실행 인자로 넘길 때 사용했다.

```yaml
containers:
  - name: redis
    image: redis:8
    args: ["redis-server", "--requirepass", "$(REDIS_PASSWORD)", "--save", "", "--appendonly", "no"]
    env:
      - name: REDIS_PASSWORD
        valueFrom:
          secretKeyRef: { name: backend-secrets, key: REDIS_PASSWORD }
```

`--save ""`와 `--appendonly no`는 데이터를 디스크에 저장하지 않는 설정이다. Redis에는 다시 로그인하면 만들어지는 세션과 저장할 필요가 없는 알림만 둔다. `command`는 적지 않고 `args`만 적었다. Redis 이미지는 entrypoint에서 root를 `redis` 계정으로 바꾼 뒤 서버를 실행하는데, `command`를 적으면 이 과정이 생략되어 서버가 root로 실행된다.

`$(이름)`은 여러 Secret 값을 이어 붙일 때도 쓴다. `ai-agent`가 받는 접속 문자열은 비동기 드라이버를 사용하도록 `postgresql+asyncpg://`로 시작해야 한다. 그래서 계정과 주소를 따로 읽어 다음과 같이 조합했다.

```yaml
env:
  - name: PGUSER
    valueFrom:
      secretKeyRef: { name: db-credentials, key: PGUSER }
  - name: PGPASSWORD
    valueFrom:
      secretKeyRef: { name: db-credentials, key: PGPASSWORD }
  - name: PGHOST
    valueFrom:
      secretKeyRef: { name: db-credentials, key: PGHOST }
  # PGPORT, PGDATABASE도 같은 형식으로 추가한다
  - name: DATABASE_URL
    value: "postgresql+asyncpg://$(PGUSER):$(PGPASSWORD)@$(PGHOST):$(PGPORT)/$(PGDATABASE)?ssl=require"
```

이렇게 하면 비밀번호를 담은 Secret을 하나 더 만들지 않아도 된다. 다만 비밀번호에 `@`나 `/`가 있으면 접속 문자열이 깨지므로, 그런 경우에는 URL 인코딩한 값을 Secret에 따로 넣는다. 참조하는 변수는 목록에서 먼저 정의되어 있어야 한다.

### 프로브, 자원, 종료 시간

`readinessProbe`와 `livenessProbe`는 파드가 요청을 받을 수 있는지, 멈추지 않았는지 확인하는 설정이다. `resources`는 파드가 쓸 CPU와 메모리를, `terminationGracePeriodSeconds`는 종료 신호를 보낸 뒤 기다리는 시간을 정한다. 각각 [프로브와 롤링 업데이트 설정하기](/posts/eks-4-probe-rolling-update/), [ResourceQuota에 맞춰 requests와 limits 정하기](/posts/eks-3-requests-limits/), [하던 작업을 마치고 파드 종료하기](/posts/eks-graceful-shutdown/)에서 다룬다.

`revisionHistoryLimit: 3`은 되돌릴 때 쓸 이전 버전을 세 개까지만 남긴다.

## Ingress 작성하기

외부 요청은 주소에 따라 `backend`와 `frontend`로 나눈다.

![app.example.com으로 들어온 요청 가운데 /api/auth, /api/v1과 API 문서 주소는 api Ingress를 거쳐 /api가 제거된 채 backend로, 그 밖의 주소는 web Ingress를 거쳐 frontend로 전달되는 구조](./images/eks-2-kustomize-1.svg)

설정은 다음과 같다. 플랫폼이 설치한 Ingress 컨트롤러가 ingress-nginx이므로 어노테이션도 여기에 맞췄다. SSE에 필요한 어노테이션은 [SSE로 작업 완료 알림 보내기](/posts/realtime-1-sse/)에서 추가한다.

```yaml
apiVersion: networking.k8s.io/v1
kind: Ingress
metadata:
  name: api
  annotations:
    nginx.ingress.kubernetes.io/use-regex: "true"
    nginx.ingress.kubernetes.io/rewrite-target: /$1
    nginx.ingress.kubernetes.io/proxy-body-size: "25m"
    nginx.ingress.kubernetes.io/whitelist-source-range: "203.0.113.0/24"
spec:
  ingressClassName: nginx
  tls:
    - hosts: [app.example.com]
      secretName: app-tls
  rules:
    - host: app.example.com
      http:
        paths:
          - path: /api/((?:auth|v1)/.*|docs|openapi\.json)$
            pathType: ImplementationSpecific
            backend:
              service:
                name: backend
                port: { number: 8000 }
---
apiVersion: networking.k8s.io/v1
kind: Ingress
metadata:
  name: web
  annotations:
    nginx.ingress.kubernetes.io/whitelist-source-range: "203.0.113.0/24"
spec:
  ingressClassName: nginx
  tls:
    - hosts: [app.example.com]
      secretName: app-tls
  rules:
    - host: app.example.com
      http:
        paths:
          - path: /
            pathType: Prefix
            backend:
              service:
                name: frontend
                port: { number: 8080 }
```

Ingress를 두 개로 나눈 이유는 어노테이션이 Ingress 전체에 적용되기 때문이다. `rewrite-target`은 `/api`에만 필요한데, 하나로 합치면 화면 요청의 주소까지 바뀐다.

- `rewrite-target: /$1`은 정규식의 첫 번째 괄호에 해당하는 부분만 `backend`로 넘긴다. `/api/v1/generations`로 들어온 요청은 `/v1/generations`가 된다. 제거된 `/api`는 `backend`의 `UVICORN_ROOT_PATH`로 알려 준다.
- `path`에는 외부에 공개할 `auth`와 `v1`, API 문서를 보여 주는 `docs`와 `openapi.json`만 적었다. 서비스끼리만 쓰는 `/internal` 경로는 규칙에 없으므로 외부에서 `backend`까지 전달되지 않는다. 끝의 `$`는 `/api/docsx`처럼 뒤에 다른 글자가 붙은 주소를 제외한다.
- 규칙에 맞지 않는 `/api/internal` 요청은 `web` Ingress로 넘어가 화면의 HTML이 `200`으로 돌아온다. 막혔는지는 상태 코드가 아니라 본문으로 확인한다.
- `proxy-body-size`는 요청 본문의 최대 크기다. ingress-nginx의 기본값은 1MB라서 파일을 업로드하는 서비스라면 늘려야 한다.
- `whitelist-source-range`에는 접속을 허용할 IP를 적는다. 목록에 없는 곳에서 보낸 요청은 Ingress가 `403`으로 거절한다.

ingress-nginx는 [2026년 3월에 유지보수가 종료](https://kubernetes.io/blog/2025/11/11/ingress-nginx-retirement/)되었으므로, 클러스터를 새로 구성한다면 Gateway API를 지원하는 컨트롤러를 선택한다.

## kustomization.yaml로 묶기

작성한 파일들은 `kustomization.yaml`에서 묶는다.

![backend.yaml의 짧은 이미지 이름과 kustomization.yaml의 네임스페이스, 이미지 태그를 Kustomize가 합쳐 완성된 매니페스트를 만들고 네임스페이스에 적용하는 구조](./images/eks-2-kustomize-2.svg)

```yaml
apiVersion: kustomize.config.k8s.io/v1beta1
kind: Kustomization
namespace: team-a

resources:
  - redis.yaml
  - backend.yaml
  - frontend.yaml
  - ai-agent.yaml
  - cv.yaml
  - ingress.yaml

images:
  - name: backend
    newName: <ECR 주소>/team-a/app
    newTag: backend-<커밋 SHA>
  - name: frontend
    newName: <ECR 주소>/team-a/app
    newTag: frontend-<커밋 SHA>
  - name: ai-agent
    newName: <ECR 주소>/team-a/app
    newTag: ai-agent-<커밋 SHA>
  - name: cv
    newName: <ECR 주소>/team-a/app
    newTag: cv-<커밋 SHA>
```

`namespace`는 묶인 모든 리소스에 네임스페이스를 넣는다. 파일마다 `metadata.namespace`를 적지 않아도 된다.

`resources`에는 적용할 파일을 적는다. 폴더에 파일이 있어도 여기에 적지 않으면 적용되지 않고, 오류도 나지 않는다. 새 서비스를 추가할 때는 이 목록에도 반드시 추가한다.

`images`는 매니페스트의 이미지 이름을 실제 주소와 태그로 바꾼다. `backend.yaml`의 `image: backend`는 `name`이 `backend`인 항목을 찾아 `<ECR 주소>/team-a/app:backend-<커밋 SHA>`가 된다.

이미지 저장소를 옮기거나 태그를 바꿀 때 Deployment는 그대로 두고 이 파일만 수정하면 된다. 네 서비스가 ECR 저장소 하나를 함께 쓰므로 태그 앞에 서비스 이름을 붙였다. 뒤에는 커밋 SHA를 넣어 실행 중인 이미지가 어느 코드로 만들어졌는지 알 수 있게 했다. `redis`는 Docker Hub의 이미지를 그대로 쓰므로 여기에 적지 않았다.

## 적용하기

`newTag`에 적은 이미지는 ECR에 미리 올라가 있어야 한다. 처음 배포할 때는 [배포 workflow](/posts/eks-7-self-hosted-runner/)를 먼저 실행한다. workflow가 이미지를 올리고 `backend`가 사용할 테이블까지 만들어 두면, 그 이미지의 태그를 적고 매니페스트를 적용한다.

여기서는 `kubectl`로 매니페스트를 직접 적용한다. 코드가 바뀔 때마다 이미지를 빌드해 올리고 클러스터에 반영하는 과정은 [GitHub Actions와 ArgoCD로 GitOps 배포하기](/posts/eks-5-gitops-argocd/)와 [self-hosted runner로 EKS에 배포하기](/posts/eks-7-self-hosted-runner/)에서 다룬다.

### 결과 미리 보기

먼저 Kustomize가 만드는 최종 매니페스트를 출력해 본다. 이 명령은 클러스터에 아무것도 적용하지 않는다.

```bash
$ kubectl kustomize base
```

빠진 리소스가 있는지만 보려면 종류와 이름을 골라 출력한다.

```bash
$ kubectl kustomize base | grep -E "^kind:|^  name:"
```

이미 배포한 상태라면 `kubectl diff`로 무엇이 바뀌는지 확인한다.

```bash
$ kubectl diff -k base
```

### 적용과 확인

`-k` 옵션을 사용하면 `kustomization.yaml`을 기준으로 적용된다.

```bash
$ kubectl apply -k base
```

`backend.yaml`만 고쳤더라도 `kubectl apply -f base/backend.yaml`로 적용하지 않는다. 이 파일의 이미지는 `backend`라는 짧은 이름이라, Kustomize를 거치지 않으면 실제 주소와 태그로 바뀌지 않아 이미지를 받지 못한다.

파드가 준비될 때까지 기다린 뒤 상태를 확인한다.

```bash
$ kubectl rollout status deployment/backend
$ kubectl get pods,service,ingress
```

모든 파드의 `STATUS`가 `Running`이고 `READY`가 `1/1`이면 정상적으로 배포된 것이다. Ingress까지 연결되었는지는 외부 주소로 요청을 보내 확인한다. 로그인이 필요한 API라면 `401`이 돌아와도 요청이 `backend`까지 도착한 것이다.

```bash
$ curl -i https://app.example.com/api/v1/generations
```

## 정리

배포한 뒤에는 무엇을 바꾸는지에 따라 고칠 파일이 정해진다.

| 바꾸려는 것 | 고칠 파일 |
| --- | --- |
| 배포할 버전 | `kustomization.yaml`의 `newTag` |
| 환경변수, 프로브, 자원 | 서비스의 YAML |
| 외부에 공개할 경로 | `ingress.yaml` |
| 새 서비스 | 서비스의 YAML과 `kustomization.yaml`의 `resources` |

어느 파일을 고쳐도 `kubectl diff -k base`로 차이를 본 뒤 `kubectl apply -k base`로 적용한다. 의도하지 않은 항목이 차이에 나오면 적용하지 않고 파일부터 다시 확인한다. 특히 CI가 `kubectl set image`로 이미지를 바꾸면 `newTag`에는 예전 태그가 남는다. 그대로 적용하면 이전 버전으로 돌아가므로 [실행 중인 태그를 먼저 맞춘다](/posts/eks-7-self-hosted-runner/).

다음 글 [ResourceQuota에 맞춰 requests와 limits 정하기](/posts/eks-3-requests-limits/)에서는 여기서 넘어간 `resources`의 값을 쿼터에 맞춰 정한다.
