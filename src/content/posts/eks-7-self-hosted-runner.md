---
title: "self-hosted runner로 EKS에 배포하기"
date: 2026-12-30T17:07:00+09:00
series: eks
description: "정해진 네트워크의 PC에서 GitHub Actions runner를 실행해 이미지 빌드부터 Deployment의 이미지 교체까지 EKS에 배포하는 구성."
---

클러스터 환경이 바뀌면서 [ArgoCD로 배포하던 구조](/posts/eks-5-gitops-argocd/)를 더 사용할 수 없게 되었다. 클러스터에 반영하는 일을 CI가 직접 맡아야 하는데, AWS 권한은 정해진 네트워크 안에서만 받을 수 있어 GitHub이 제공하는 runner로는 배포할 수 없었다.

이 글에서는 정해진 네트워크에 연결된 PC에 GitHub Actions runner를 두고, 이미지 빌드부터 클러스터 반영까지 실행하는 구성을 다룬다. 전체 흐름과 runner 실행 방법을 먼저 보고 workflow의 각 단계를 순서대로 설명한다. Deployment는 [Kustomize로 배포 구성하기](/posts/eks-2-kustomize/)에서 만든 것을 사용한다.

## 바뀐 배포 환경

배포 방식을 바꾸게 한 변화는 네 가지다.

| 구분 | 이전 | 이후 |
| --- | --- | --- |
| 클러스터 반영 | ArgoCD | ArgoCD를 사용할 수 없음 |
| 이미지 저장소 | 계정으로 로그인하는 저장소 | ECR |
| CI의 인증 | 저장소 계정과 토큰 | GitHub OIDC로 받는 IAM Role |
| 배포할 수 있는 위치 | 제한 없음 | 정해진 네트워크 안 |

새 환경에서는 플랫폼이 ArgoCD를 제공하지 않고, 설치하려면 CRD가 필요해 팀이 직접 설치할 수도 없다. 플랫폼이 제공한 IAM Role은 GitHub Actions가 workflow를 실행할 때 발급하는 OIDC 토큰이 있어야 사용할 수 있고, 정해진 네트워크에서 보낸 요청만 허용한다. [로컬 Jenkins](/posts/eks-6-local-jenkins/)는 이 토큰을 받을 수 없으므로 CI를 다시 GitHub Actions로 옮겼다. GitHub이 제공하는 runner는 이 네트워크 밖에 있어 AWS 권한을 받을 수 없다. 그래서 네트워크에 연결된 PC를 self-hosted runner로 등록하고, ArgoCD가 하던 클러스터 반영까지 runner에서 실행했다.

클러스터가 이미지를 받는 방법도 바뀌었다. ECR의 이미지는 노드의 IAM 권한으로 받으므로 이미지 저장소의 계정을 담은 Secret과 `imagePullSecrets`는 필요 없다.

## 전체 흐름

테스트와 배포를 서로 다른 runner에서 실행한다.

![main에 push하면 GitHub이 제공하는 runner에서 테스트를 실행하고, 정해진 네트워크의 PC에서 실행한 runner가 GitHub에서 배포 job을 받아 IAM Role의 권한으로 ECR에 이미지를 올리고 EKS의 Deployment를 교체하는 구조](./images/eks-7-self-hosted-runner-1.svg)

테스트는 네트워크의 제한이 없으므로 GitHub이 제공하는 runner에 맡긴다. Jenkins를 쓰는 동안 꺼 두었던 PR의 테스트도 다시 켰다. `main`에서 테스트가 통과하면 PC의 runner가 AWS 자격 증명을 받아 이미지를 빌드하고, 마이그레이션을 실행한 뒤 Deployment의 이미지를 교체한다. 새 파드가 준비된 것까지 확인하면 배포가 끝난다.

앞 단계가 실패하면 뒤 단계는 실행되지 않고, 기존 파드가 계속 요청을 처리한다. 마이그레이션까지 끝난 뒤에 실패하면 데이터베이스는 새 스키마이고 실행 중인 코드는 이전 버전이다. 그래서 마이그레이션은 이전 코드도 함께 동작하도록 작성한다.

## runner 실행하기

### PC를 runner로 등록하기

저장소의 `Settings > Actions > Runners`에서 runner를 추가하면 설치 명령과 등록 토큰이 나온다. PC에서 runner를 내려받은 뒤 다음 명령으로 등록한다. `deploy`는 workflow에서 이 runner를 고를 때 사용할 라벨이다. 배포에 필요한 Docker, AWS CLI, `kubectl`도 PC에 설치해 둔다.

```bash
$ ./config.sh --url https://github.com/<조직>/<저장소> --token <등록 토큰> --labels deploy
```

runner는 GitHub에 먼저 연결해 실행할 job을 받아 온다. webhook과 달리 GitHub이 PC로 접속하지 않으므로 외부에 공개된 주소가 없어도 된다.

### 배포할 때 실행하기

배포할 때 PC에서 `run.sh`를 실행한다. 이미지를 PC에서 빌드하므로, 실행하기 전에 정해진 네트워크에 연결되어 있는지와 Docker가 켜져 있는지 확인한다.

```bash
$ ./run.sh
```

runner가 켜져 있으면 `main`에 합친 뒤 테스트가 끝나는 대로 배포가 시작된다. 꺼져 있으면 배포 job이 대기하다가 runner를 켰을 때 시작된다. [24시간 안에 시작되지 않으면](https://docs.github.com/en/actions/reference/runners/self-hosted-runners) job은 실패로 끝나므로 workflow를 다시 실행해야 한다.

runner 하나는 job을 한 번에 하나만 실행하므로 여러 서비스의 배포가 겹치면 차례로 실행된다. `ai-agent`의 이미지를 처음 빌드할 때는 모델을 내려받는 시간이 길어 `backend`의 배포가 그만큼 기다렸다.

runner를 서비스로 등록하면 PC가 켜져 있는 동안 항상 실행된다. 하지만 self-hosted runner는 저장소의 코드를 PC에서 사용자 계정의 권한으로 실행하므로, 항상 켜 두지 않고 배포할 때만 실행했다. 공개 저장소에서는 외부 사람이 PR로 보낸 코드가 실행될 수 있어 비공개 저장소에서만 사용한다.

Jenkins에 두었던 승인 단계는 없앴다. PC에서 `run.sh`를 실행해야 배포가 시작되므로, 배포할 시점은 runner를 켜는 것으로 정한다.

## workflow 파일

`.github/workflows/backend.yml`의 전체 내용은 다음과 같다.

```yaml
name: backend

on:
  pull_request:
    paths:
      - "backend/**"
      - "ai-agent/openapi.json"
      - ".github/workflows/backend.yml"
  push:
    branches: [main]
    paths:
      - "backend/**"
      - ".github/workflows/backend.yml"

concurrency:
  group: backend-${{ github.ref }}
  cancel-in-progress: ${{ github.event_name == 'pull_request' }}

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

  release:
    needs: test
    if: github.event_name != 'pull_request'
    runs-on: [self-hosted, deploy]
    timeout-minutes: 30
    permissions:
      contents: read
      id-token: write
    steps:
      - uses: actions/checkout@v5

      - uses: aws-actions/configure-aws-credentials@v4
        with:
          role-to-assume: ${{ vars.AWS_ROLE_ARN }}
          aws-region: ap-northeast-2

      - id: ecr
        uses: aws-actions/amazon-ecr-login@v2

      - name: 이미지 이름과 접속 파일 위치 지정
        run: |
          echo "IMAGE=${{ steps.ecr.outputs.registry }}/team-a/app:backend-$GITHUB_SHA" >> "$GITHUB_ENV"
          echo "KUBECONFIG=$RUNNER_TEMP/kubeconfig" >> "$GITHUB_ENV"

      - name: 이미지 빌드와 push
        run: |
          if ! docker buildx imagetools inspect "$IMAGE" > /dev/null 2>&1; then
            docker buildx build --platform linux/amd64 --push -t "$IMAGE" backend
          fi

      - name: 클러스터 연결
        run: |
          aws eks update-kubeconfig --name <클러스터 이름> --region ap-northeast-2
          kubectl config set-context --current --namespace=team-a

      - name: 데이터베이스 마이그레이션
        run: bash ci/migrate.sh

      - name: 이미지 교체
        run: |
          if ! out=$(kubectl get deployment/backend -o name 2>&1); then
            if grep -q NotFound <<< "$out"; then
              echo "Deployment가 없어 이미지 교체를 건너뜀"
              exit 0
            fi
            echo "$out" >&2
            exit 1
          fi
          kubectl set image deployment/backend backend="$IMAGE"
          kubectl rollout status deployment/backend --timeout=300s
```

`test`는 GitHub이 제공하는 runner에서, `release`는 `deploy` 라벨을 붙인 PC의 runner에서 실행된다. PR에서는 `test`만 실행되므로 PC에서는 `main`에 합친 코드만 실행된다. `KUBECONFIG`를 임시 폴더로 지정한 것은 runner로 쓰는 PC의 `~/.kube/config`를 바꾸지 않기 위해서다.

`paths`에 `backend` 폴더를 적어 다른 서비스의 코드만 바뀌었을 때는 실행되지 않게 했다. PR에만 있는 `ai-agent/openapi.json`은 [`backend`의 테스트가 요청의 형식을 검사할 때 읽는 파일](/posts/backend-5-contract-test/)이다.

ArgoCD를 사용할 때 `true`였던 `cancel-in-progress`는 PR에서만 `true`가 되도록 바꿨다. 이제 `main`의 workflow는 마이그레이션까지 실행하므로 도중에 취소되면 마이그레이션이 끝났는지 따로 확인해야 한다. `main`에서는 배포 중에 새 커밋이 들어와도 진행 중인 배포를 끊지 않고, 끝난 뒤에 이어서 실행한다.

runner가 꺼져 있는 동안 여러 번 합치면 첫 번째 배포가 runner를 기다리고, 그 뒤에 합친 것은 마지막 커밋만 남는다. runner를 켜면 두 배포가 차례로 실행된다.

## AWS 인증

GitHub Secrets에 AWS Access Key를 넣으면 키가 유출되었을 때 폐기할 때까지 누구나 쓸 수 있다. OIDC를 사용하면 workflow가 실행될 때마다 GitHub이 토큰을 발급하고, AWS는 이 토큰을 확인해 짧은 시간만 유효한 자격 증명을 내준다. 저장해 둘 키가 없다.

![runner가 GitHub에서 OIDC 토큰을 받아 AWS에 제출하면 AWS가 신뢰 정책을 확인해 임시 자격 증명을 내주고, runner가 이 자격 증명으로 ECR과 EKS를 사용하는 순서](./images/eks-7-self-hosted-runner-2.svg)

토큰을 받으려면 `permissions`에 `id-token: write`가 필요하다. 배포하는 `release`에만 이 권한을 주고, 테스트만 하는 `test`에는 주지 않았다. `vars.AWS_ROLE_ARN`은 Role의 주소일 뿐 비밀값이 아니므로 Secret이 아닌 Variable에 저장한다.

Role은 플랫폼이 제공한 것을 사용했다. 이 Role은 `main` 브랜치에서 실행한 workflow가 정해진 네트워크에서 요청할 때만 사용할 수 있다. 이런 조건은 IAM Role의 신뢰 정책에 적는다. 저장소와 브랜치를 제한하는 정책은 다음과 같은 형식이다.

```json
{
  "Effect": "Allow",
  "Principal": {
    "Federated": "arn:aws:iam::<계정 번호>:oidc-provider/token.actions.githubusercontent.com"
  },
  "Action": "sts:AssumeRoleWithWebIdentity",
  "Condition": {
    "StringEquals": {
      "token.actions.githubusercontent.com:aud": "sts.amazonaws.com",
      "token.actions.githubusercontent.com:sub": "repo:<조직>/<저장소>:ref:refs/heads/main"
    }
  }
}
```

`sub`에 브랜치까지 적었으므로 다른 브랜치나 다른 저장소의 workflow는 자격 증명을 받을 수 없다. [2026년 7월 15일 이후에 만든 저장소](https://docs.github.com/en/actions/reference/security/oidc)는 `repo:<조직>@<조직 ID>/<저장소>@<저장소 ID>:ref:refs/heads/main`처럼 이름 뒤에 ID가 붙으므로 그 형식에 맞춰 적는다.

제공받은 Role로는 ECR에 이미지를 올리고 네임스페이스의 Deployment와 Job을 만들거나 수정할 수 있다. Secret을 만들거나 리소스를 삭제할 수는 없다. Role을 직접 만든다면 ECR에 이미지를 올리는 IAM 정책과 함께 쿠버네티스 권한도 연결해야 한다. IAM 정책만으로는 `kubectl`을 사용할 수 없으므로 [EKS의 access entry](https://docs.aws.amazon.com/eks/latest/userguide/access-entries.html)에 이 Role을 등록한다.

## 이미지 빌드

서비스마다 [Dockerfile](/posts/eks-docker-image/)이 있고, workflow에서는 이 파일로 이미지를 만들어 ECR에 올린다. runner가 Mac이면 arm64 이미지가 만들어진다. 클러스터의 노드는 amd64이므로 그대로 배포하면 컨테이너가 실행되지 않는다. `--platform linux/amd64`를 적어 어디에서 빌드하든 amd64 이미지가 나오게 했다.

ECR은 태그를 덮어쓸 수 없도록 설정되어 있어 태그 하나가 항상 같은 이미지를 가리킨다. 같은 커밋으로 workflow를 다시 실행하면 이미 있는 태그라 push가 거절되므로, `imagetools inspect`로 먼저 확인하고 없을 때만 빌드한다.

`ai-agent`의 이미지에는 [약 2.3GB인 임베딩 모델](/posts/eks-4-probe-rolling-update/)이 들어간다. Docker는 어떤 단계가 바뀌면 그 뒤의 단계를 모두 다시 실행한다. 그래서 모델을 내려받는 단계를 나머지 코드를 복사하는 단계보다 앞에 두었다.

```dockerfile
COPY pyproject.toml uv.lock README.md ./
RUN uv sync --frozen --no-dev --no-install-project

# 모델의 이름과 버전이 적힌 폴더만 먼저 복사한다
ENV EMBED_CACHE_DIR=/srv/models
COPY src/app/__init__.py ./src/app/
COPY src/app/embedding ./src/app/embedding
RUN PYTHONPATH=src .venv/bin/python -m app.embedding.download && chmod -R a+rX /srv/models

COPY src ./src
RUN uv sync --frozen --no-dev
```

의존성과 `embedding` 폴더가 그대로라면 다른 코드를 고쳐도 모델을 다시 받지 않는다. 모델은 root로 내려받으므로 `chmod`로 실행 계정도 읽을 수 있게 한다. 같은 PC에서 계속 빌드하므로 이전 빌드의 캐시도 그대로 사용할 수 있다.

## 데이터베이스 마이그레이션

파드를 교체하기 전에 `ci/migrate.sh`가 새 이미지로 Job을 만들어 데이터베이스의 스키마를 바꾼다. ArgoCD를 사용할 때 [`PreSync` Job](/posts/eks-5-gitops-argocd/)이 하던 일이다. Job이 실패하면 스크립트도 실패로 끝나 이미지는 교체되지 않는다. 스크립트의 내용과 `ai-agent`의 마이그레이션은 [배포할 때 데이터베이스 마이그레이션 실행하기](/posts/eks-8-db-migration/)에서 다룬다.

## 이미지 교체와 확인

### 배포 완료 확인

`kubectl set image`는 이미지를 바꾸라는 요청만 보내고 바로 끝난다. 새 파드가 준비되었는지는 `kubectl rollout status`로 확인한다. 제한 시간 안에 준비되지 않으면 명령이 실패하고 CI도 실패로 끝난다. 교체가 오래 걸리는 `cv`는 제한 시간을 600초로, `ai-agent`는 1200초로 늘렸다.

CI가 실패로 끝나도 이전 이미지로 자동으로 돌아가지는 않는다. 기존 파드는 계속 요청을 처리하지만 Deployment에는 새 이미지가 적혀 있다. 되돌리려면 다음 명령을 실행한다.

```bash
$ kubectl rollout undo deployment/backend
```

새 마이그레이션이 들어간 배포는 이미지를 되돌려도 데이터베이스가 새 스키마로 남는다. [서비스에 따라 이전 이미지가 시작하지 못할 수도 있으므로](/posts/eks-8-db-migration/) 이때는 되돌리지 않고 수정한 코드를 새로 배포한다.

### 새 서비스를 처음 배포할 때

매니페스트를 적용하려면 이미지가 먼저 있어야 하는데, 이미지를 올리는 workflow는 이미 있는 Deployment의 이미지를 교체한다. 그래서 Deployment가 없으면 이미지를 올리고 마이그레이션을 실행하는 데까지만 하고 교체는 건너뛰도록 했다. 조회가 실패한 이유가 `NotFound`일 때만 건너뛰고, 인증이나 네트워크 오류는 배포 실패로 처리한다.

workflow가 끝나면 올라간 이미지의 태그를 `newTag`에 적고 `kubectl apply -k base`로 Deployment를 만든다. 그다음 배포부터는 workflow가 이미지를 교체한다.

### 다시 실행해도 계속 실패하는 경우

`ai-agent`의 새 파드가 [쿼터에 막혀](/posts/eks-3-requests-limits/) 배포가 실패한 적이 있다. 쿼터를 늘리고 CI를 다시 실행했지만 이번에는 몇 초 만에 실패했다.

같은 커밋을 다시 실행하면 이미지 태그도 같다. `kubectl set image`는 이미 적혀 있는 값을 다시 넣은 것이라 새 롤아웃을 만들지 않는다. `kubectl rollout status`는 실패로 끝난 이전 롤아웃의 상태를 읽고 바로 실패를 돌려준다. 원인을 해결한 뒤에는 롤아웃을 새로 시작한다.

```bash
$ kubectl rollout restart deployment/ai-agent
$ kubectl rollout status deployment/ai-agent
```

`rollout restart`는 이미지를 그대로 두고 파드만 새로 만든다. Secret의 값을 바꾼 뒤 새 값을 읽게 할 때도 사용한다.

## Git의 이미지 태그 맞추기

runner는 클러스터의 이미지만 바꾸므로 배포 저장소의 `newTag`는 그대로다. 배포가 반복되면 Git에는 예전 태그가, 클러스터에는 최신 태그가 남는다.

새 서비스를 추가하거나 환경변수를 바꿀 때는 매니페스트를 고쳐 직접 `kubectl apply -k base`를 실행한다. 이때 이미지도 Git에 적힌 예전 태그로 돌아간다. CI가 태그를 커밋하게 하면 맞출 필요가 없지만, 배포 저장소의 쓰기 토큰을 다시 저장해 두어야 한다. 매니페스트를 고치는 일은 이미지 교체보다 드물어 직접 맞추기로 했다.

따라서 매니페스트를 적용하기 전에 실행 중인 태그를 먼저 확인한다.

```bash
$ kubectl get deployment \
    -o custom-columns='NAME:.metadata.name,IMAGE:.spec.template.spec.containers[0].image'
```

확인한 태그를 `newTag`에 반영한 뒤 `kubectl diff -k base`를 실행한다. 결과에 `image`가 없고 수정한 항목만 나오면 적용한다.

`kubectl set env`를 사용하면 태그를 맞추지 않고도 환경변수를 바꿀 수 있다. 하지만 바꾼 값이 Git에 남지 않아 다음에 `kubectl apply -k base`를 실행하면 매니페스트에 적힌 값으로 돌아간다. 그래서 환경변수도 매니페스트에서 고친다.

## 정리

클러스터 안에서 가져가는 방식과 밖에서 밀어 넣는 방식은 다음과 같이 다르다.

| 구분 | ArgoCD가 반영 | runner가 반영 |
| --- | --- | --- |
| 동작 | 클러스터 안에서 배포 저장소를 읽어 적용 | 클러스터 밖에서 `kubectl`로 이미지를 교체 |
| CI의 클러스터 권한 | 필요 없음 | 필요함 |
| CI가 성공했을 때 | 배포 저장소에 태그를 커밋한 상태 | 새 파드가 준비된 상태 |
| Git의 이미지 태그 | 배포할 때마다 바뀜 | 따로 맞춰야 함 |
| 되돌리는 방법 | 배포 저장소에서 `git revert` | `kubectl rollout undo` |

ArgoCD를 쓸 수 있다면 CI에 클러스터 권한을 주지 않고 배포 기록도 Git에 남는 왼쪽이 낫다. 쓸 수 없어 runner로 배포할 때는 두 가지를 챙긴다. 매니페스트를 적용하기 전에는 실행 중인 태그부터 맞추고, 실패한 배포를 다시 시도할 때는 롤아웃이 새로 시작됐는지 본다.

다음 글 [배포할 때 데이터베이스 마이그레이션 실행하기](/posts/eks-8-db-migration/)에서는 이미지를 교체하기 전에 실행한 `ci/migrate.sh`를 자세히 다룬다.
