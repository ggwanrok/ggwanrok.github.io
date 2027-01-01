---
title: "GitHub Actions와 ArgoCD로 GitOps 배포하기"
date: 2026-12-30T17:05:00+09:00
series: eks
description: "GitHub Actions가 이미지를 올리고 배포 저장소의 태그를 바꾸면 ArgoCD가 클러스터에 반영하는 GitOps 구성과 마이그레이션, 롤백 방법."
---

CI가 클러스터에 직접 배포하려면 클러스터를 바꿀 수 있는 권한을 CI에 줘야 한다. 어떤 버전을 언제 배포했는지도 CI의 실행 기록을 뒤져야 알 수 있다.

아키피디아의 첫 배포 구성에서는 `main` 브랜치에 코드가 합쳐지면 GitHub Actions가 이미지를 만들어 올리고, ArgoCD가 그 이미지를 클러스터에 반영하도록 역할을 나눴다. 이 글에서는 전체 흐름을 먼저 보고 GitHub Actions와 ArgoCD 설정, 배포를 확인하고 되돌리는 방법을 차례로 다룬다.

## 전체 구조

### 배포 방식의 변화

아키피디아의 배포 방식은 세 단계를 거쳤다.

| 단계 | 이미지 빌드 | 이미지 저장소 | 클러스터 반영 | 배포 시점 |
| --- | --- | --- | --- | --- |
| 1 | GitHub Actions | Harbor | ArgoCD | `main`에 합칠 때마다 |
| 2 | 로컬 Jenkins | Harbor | ArgoCD | Jenkins에서 서비스를 골라 실행할 때 |
| 3 | GitHub Actions의 self-hosted runner | ECR | 같은 runner에서 `kubectl` | `main`에 합치고 runner를 실행할 때 |

1단계와 2단계는 ArgoCD가 클러스터에 반영하는 구조가 같고, 이미지를 만드는 CI만 다르다. 이때 직접 빌드해 배포한 서비스는 `frontend`와 `backend`이고, `ai-agent`와 `cv`는 3단계에서 추가했다. 이 글에서는 1단계를 다룬다. 2단계는 [로컬 Jenkins로 CI와 승인 단계 구성하기](/posts/eks-6-local-jenkins/), 3단계는 [self-hosted runner로 EKS에 배포하기](/posts/eks-7-self-hosted-runner/)에서 다룬다.

### GitOps 배포 흐름

GitOps는 클러스터에 배포할 상태를 Git에 적어 두고, 클러스터를 그 상태에 맞추는 방식이다. 저장소는 두 개로 나눴다. 서비스 저장소에는 애플리케이션 코드와 workflow를, 배포 저장소에는 [Kustomize로 만든 매니페스트](/posts/eks-2-kustomize/)를 둔다. 빌드한 이미지는 컨테이너 이미지를 보관하는 [Harbor](https://goharbor.io/)에 올린다. 그 글의 매니페스트에는 3단계에서 쓰는 ECR의 주소가 있는데, 1단계에서는 같은 자리에 Harbor의 주소를 적었다.

![GitHub Actions가 이미지를 Harbor에 올리고 배포 저장소의 태그를 바꾸면, 클러스터 안의 ArgoCD가 배포 저장소의 변경을 감지해 Deployment에 반영하는 구조](./images/eks-5-gitops-argocd-1.svg)

GitHub Actions는 배포 저장소의 이미지 태그를 바꾸는 커밋까지만 한다. ArgoCD는 배포 저장소가 바뀐 것을 감지해 매니페스트를 클러스터에 적용한다. CI가 클러스터에 접근하지 않으므로 CI에 클러스터 권한을 줄 필요가 없다. 어떤 버전을 언제 배포했는지는 배포 저장소의 커밋으로 남는다.

## GitHub Actions 구성하기

### workflow 파일

`backend`를 배포하는 `.github/workflows/backend.yml`이다.

```yaml
name: backend

on:
  pull_request:
    paths:
      - "backend/**"
      - ".github/workflows/backend.yml"
  push:
    branches: [main]
    paths:
      - "backend/**"
      - ".github/workflows/backend.yml"

concurrency:
  group: backend-${{ github.ref }}
  cancel-in-progress: true

permissions:
  contents: read

jobs:
  test:
    runs-on: ubuntu-latest
    defaults:
      run:
        working-directory: backend
    steps:
      - uses: actions/checkout@v5
      - uses: astral-sh/setup-uv@v6
      - run: docker compose up -d --wait postgres redis minio
      - run: uv sync --frozen
      - run: uv run pytest

  image:
    needs: test
    if: github.event_name != 'pull_request'
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v5
      - uses: docker/login-action@v3
        with:
          registry: <Harbor 주소>
          username: ${{ secrets.REGISTRY_USERNAME }}
          password: ${{ secrets.REGISTRY_PASSWORD }}
      - uses: docker/setup-buildx-action@v3
      - uses: docker/build-push-action@v6
        with:
          context: backend
          platforms: linux/amd64
          push: true
          tags: <Harbor 주소>/team-a/backend:${{ github.sha }}

  deploy:
    needs: image
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v5
      - uses: actions/checkout@v5
        with:
          repository: <조직>/<배포 저장소>
          token: ${{ secrets.MANIFEST_TOKEN }}
          path: manifests
      - name: 이미지 태그 커밋
        working-directory: manifests
        env:
          SERVICE: backend
          IMAGE: <Harbor 주소>/team-a/backend
          TAG: ${{ github.sha }}
        run: bash ../ci/update-tag.sh
```

`test`가 통과해야 `image`가 실행되고, 이미지를 올린 뒤에 `deploy`가 실행된다. PR에서는 `test`만 실행한다. `image`의 `if` 조건이 맞지 않아 건너뛰면 `image`를 기다리는 `deploy`도 실행되지 않는다.

이미지 빌드와 배포는 PR에서 확인할 수 없다. `deploy`에 필요한 파일이 커밋에서 빠져도 PR의 검사는 모두 통과하고, `main`에 합친 뒤에야 실패한다. 배포 단계를 고쳤다면 합친 뒤의 실행 결과까지 확인한다.

`concurrency`는 같은 서비스의 workflow를 하나씩만 실행하고, `cancel-in-progress: true`는 새 커밋이 들어오면 진행 중이던 실행을 취소한다. 두 실행이 겹치면 먼저 합친 커밋의 빌드가 늦게 끝나 예전 태그로 덮어쓸 수 있기 때문이다. 이 workflow는 태그를 커밋하는 데까지만 하므로 도중에 취소해도 클러스터에는 영향이 없다.

### 이미지 태그 커밋

`deploy`는 저장소를 두 번 받는다. 첫 번째는 스크립트가 있는 서비스 저장소이고, 두 번째는 태그를 바꿀 배포 저장소다. `ci/update-tag.sh`는 배포 저장소의 `kustomization.yaml`에서 이미지 태그를 바꿔 커밋한다.

```bash
set -euo pipefail
git config user.name "<GitHub 계정>"
git config user.email "<계정 ID>+<GitHub 계정>@users.noreply.github.com"

for i in 1 2 3 4 5; do
  git fetch origin main
  git reset --hard origin/main
  (cd base && kustomize edit set image "$SERVICE=$IMAGE:$TAG")

  if git diff --quiet; then exit 0; fi
  git commit -am "deploy($SERVICE): ${TAG:0:7}"
  if git push origin HEAD:main; then exit 0; fi
  sleep $((i * 3))
done
exit 1
```

실행하면 배포 저장소에 다음과 같은 커밋이 만들어진다.

```diff
 images:
 - name: backend
   newName: <Harbor 주소>/team-a/backend
-  newTag: <이전 커밋 SHA>
+  newTag: <새 커밋 SHA>
```

Harbor에는 서비스마다 저장소를 따로 두므로 `newName`의 끝에 서비스 이름이 들어간다.

`frontend`와 `backend`의 배포가 비슷한 시각에 끝나면 나중에 push한 쪽이 거절된다. 이때는 최신 `main`을 다시 받아 태그를 바꾸고 다시 push한다. 바꾸는 내용이 태그 한 줄이라 병합할 필요 없이 처음부터 다시 적용하면 된다.

GitHub은 커밋에 적힌 이메일로 작성자의 계정을 찾는다. `ci@localhost`처럼 임의로 적은 이메일을 다른 사람이 자기 계정에 등록해 두었다면, 배포 커밋이 그 사람의 커밋으로 표시된다. 그래서 GitHub이 계정마다 발급하는 [noreply 주소](https://docs.github.com/en/account-and-profile/reference/email-addresses-reference)를 적는다.

### 토큰 권한 나누기

배포에 사용하는 토큰은 용도별로 나눠 필요한 권한만 주었다.

| 토큰 | 사용하는 곳 | 권한 |
| --- | --- | --- |
| Harbor 계정 | GitHub Actions | 이미지 push, pull |
| `MANIFEST_TOKEN` | GitHub Actions | 배포 저장소 쓰기 |
| 배포 저장소 읽기 토큰 | ArgoCD | 배포 저장소 읽기 |

토큰 하나가 유출되어도 그 토큰의 권한 안에서만 영향이 있고, 해당 토큰만 다시 발급하면 된다.

클러스터가 이미지를 받을 때도 Harbor에 로그인해야 한다. 계정을 담은 Secret을 만들어 Deployment와 마이그레이션 Job의 `imagePullSecrets`에 지정한다.

## ArgoCD 구성하기

### Application 등록

ArgoCD는 플랫폼이 제공하는 것을 사용했다. 어느 저장소의 어떤 폴더를 어느 네임스페이스에 적용할지 Application에 적는다. Application은 ArgoCD가 설치된 네임스페이스에 저장되어 팀의 `kubectl` 권한으로는 만들 수 없으므로 ArgoCD 화면에서 등록한다. 등록한 내용을 YAML로 나타내면 다음과 같다.

```yaml
apiVersion: argoproj.io/v1alpha1
kind: Application
metadata:
  name: team-a-app
  namespace: argocd
spec:
  project: team-a
  source:
    repoURL: https://github.com/<조직>/<배포 저장소>.git
    targetRevision: main
    path: base
  destination:
    server: https://kubernetes.default.svc
    namespace: team-a
  syncPolicy:
    automated:
      prune: false
      selfHeal: false
```

`metadata.namespace`에는 ArgoCD가 설치된 네임스페이스를 적고, 서비스를 배포할 네임스페이스는 `destination`에 적는다. `path`에 `kustomization.yaml`이 있으면 ArgoCD가 Kustomize로 매니페스트를 만들어 적용한다. `automated`를 적으면 배포 저장소에 새 커밋이 생겼을 때 자동으로 반영한다. ArgoCD가 저장소를 확인하는 주기가 있어 커밋한 뒤 반영되기까지 [최대 3분](https://argo-cd.readthedocs.io/en/stable/user-guide/auto_sync/) 정도 걸린다.

CI가 태그를 커밋한 뒤 ArgoCD의 동기화를 직접 호출하면 기다리는 시간을 줄일 수 있다. 하지만 자동 동기화와 겹치면 `another operation is already in progress` 오류가 나고, CI에 ArgoCD 토큰도 주어야 한다. 그래서 CI는 커밋까지만 하고 반영은 자동 동기화에 맡겼다.

`prune`을 켜면 배포 저장소에서 빠진 리소스를 클러스터에서도 삭제한다. `selfHeal`을 켜면 클러스터에서 직접 고친 값을 Git에 적힌 값으로 되돌린다. 여기서는 둘 다 끄고 새 커밋만 자동으로 반영했다.

### 마이그레이션 먼저 실행하기

새 코드가 새 컬럼을 사용한다면 파드를 교체하기 전에 스키마를 먼저 바꿔야 한다. 마이그레이션 Job에 [`PreSync` 훅](https://argo-cd.readthedocs.io/en/stable/user-guide/sync-waves/)을 지정하면 ArgoCD가 다른 리소스보다 먼저 실행한다.

```yaml
apiVersion: batch/v1
kind: Job
metadata:
  name: backend-migrate
  annotations:
    argocd.argoproj.io/hook: PreSync
    argocd.argoproj.io/hook-delete-policy: BeforeHookCreation
spec:
  backoffLimit: 1
  template:
    spec:
      restartPolicy: Never
      imagePullSecrets: [{ name: registry-credentials }]
      containers:
        - name: migrate
          image: backend
          command: ["alembic", "upgrade", "head"]
          envFrom:
            - secretRef: { name: db-credentials }
          resources:
            requests: { cpu: 100m, memory: 128Mi }
            limits: { cpu: 500m, memory: 256Mi }
```

이 내용을 배포 저장소의 `base/backend-migrate.yaml`에 저장하고 `kustomization.yaml`의 `resources`에 추가한다. `image: backend`는 Deployment와 마찬가지로 `images`에 적은 주소와 태그로 바뀌므로, 마이그레이션도 새 이미지로 실행된다. `alembic upgrade head`는 아직 적용하지 않은 스키마 변경을 차례로 적용하는 명령이다. 마이그레이션을 Job으로 분리한 이유는 [배포할 때 데이터베이스 마이그레이션 실행하기](/posts/eks-8-db-migration/)에서 다룬다.

Job이 실패하면 동기화가 멈추고 기존 파드가 계속 요청을 처리한다. Job은 만든 뒤에 이미지를 바꿀 수 없으므로 `BeforeHookCreation`으로 다음 배포 직전에 이전 Job을 지우고 새로 만든다. 그때까지는 Job이 남아 있어 로그를 확인할 수 있다.

## 배포 확인하고 되돌리기

GitHub Actions의 성공은 배포 저장소에 태그를 커밋했다는 뜻이다. 클러스터에 반영되었는지는 ArgoCD에서 Application의 상태가 `Synced`, `Healthy`인지로 확인한다. `main`에 합친 뒤 태그가 커밋될 때까지 `frontend`는 1분, `backend`는 7분 정도 걸린다.

이전 버전으로 되돌릴 때는 배포 저장소의 커밋을 되돌린다.

```bash
$ git revert <배포 커밋>
$ git push origin main
```

`kubectl rollout undo`로 되돌리면 Git에는 새 태그가 그대로 남아 있어, 다음 커밋이 반영될 때 새 버전으로 다시 바뀐다.

새 마이그레이션이 들어간 배포는 이 방법으로 되돌릴 수 없다. 이전 이미지에는 데이터베이스에 기록된 새 마이그레이션 버전의 파일이 없어 `PreSync` Job이 `Can't locate revision` 오류로 실패한다. 이때는 수정한 코드를 새로 배포한다.

## 정리

CI에 클러스터 권한을 주지 않고 배포 기록을 Git에 남기려면, CI는 배포 저장소에 커밋하는 데까지만 하고 반영은 ArgoCD에 맡긴다. 대신 CI의 성공만으로는 배포가 끝났는지 알 수 없어, 문제가 생겼을 때 볼 곳이 둘로 나뉜다.

- 배포 저장소에 새 커밋이 없으면 GitHub Actions의 테스트, 빌드, 토큰 권한을 본다.
- 커밋은 있는데 파드가 그대로면 ArgoCD Application의 상태와 `PreSync` Job의 로그를 본다.
- 되돌리기 전에는 그 배포에 새 마이그레이션이 있었는지 본다. 있었다면 커밋을 되돌리지 않고 다음 배포에서 고친다.

합칠 때마다 배포되므로, 배포할 시점을 사람이 정해야 하는 서비스에는 단계가 하나 더 필요하다. 다음 글 [로컬 Jenkins로 CI와 승인 단계 구성하기](/posts/eks-6-local-jenkins/)에서는 ArgoCD는 그대로 두고 CI에 승인 단계를 넣는다.
