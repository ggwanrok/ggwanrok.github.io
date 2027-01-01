---
title: "배포할 때 데이터베이스 마이그레이션 실행하기"
date: 2026-12-30T17:08:00+09:00
series: eks
description: "Job과 initContainer로 Alembic 마이그레이션을 실행하는 방법과 배포를 되돌릴 때의 제한, 컬럼과 데이터를 안전하게 지우는 방법."
---

새 코드가 새 컬럼을 사용한다면 그 코드가 실행되기 전에 데이터베이스의 스키마를 먼저 바꿔야 한다. 순서가 바뀌면 새 코드가 없는 컬럼을 조회해 실패하고, 스키마만 바뀐 채 배포가 멈추면 이전 코드가 새 스키마에서 동작한다.

이 글에서는 마이그레이션을 실행할 위치를 비교하고, [self-hosted runner로 EKS에 배포하기](/posts/eks-7-self-hosted-runner/)에서 만든 workflow에 맞춰 `backend`는 Job으로, `ai-agent`는 initContainer로 실행하는 구성을 다룬다. 마지막에는 배포를 되돌릴 때의 제한을 살펴보고, 데이터를 지우는 마이그레이션이 덤프 없이 배포되지 않게 막는다.

두 서비스는 마이그레이션 도구로 Alembic을 사용한다. Alembic은 스키마의 변경을 버전마다 파일로 만들고, 적용한 버전을 데이터베이스에 기록한다. `alembic upgrade head`를 실행하면 아직 적용하지 않은 버전을 차례로 적용한다.

## 실행할 위치 비교하기

마이그레이션을 실행할 수 있는 곳은 세 군데이고, 실행되는 때와 실패했을 때의 동작이 다르다.

| 방법 | 실행되는 때 | 실패했을 때 |
| --- | --- | --- |
| 애플리케이션이 시작할 때 | 파드가 시작될 때마다 | 애플리케이션이 재시작을 반복함 |
| initContainer | 파드가 시작될 때마다 | 새 파드의 애플리케이션이 시작되지 않음 |
| Job | 배포할 때 한 번 | 이미지를 교체하지 않고 배포를 멈춤 |

애플리케이션이 시작할 때 실행하면 따로 만들 것은 없지만, 파드가 여러 개일 때 같은 마이그레이션이 동시에 실행될 수 있다. `backend`에는 배포마다 한 번만 실행되고 실패하면 배포를 멈출 수 있는 Job을 사용했다.

`ai-agent`에는 initContainer를 사용했다. 파드가 하나이고 같은 명령을 다시 실행해도 결과가 같아, 파드가 시작될 때마다 실행되어도 문제가 없다. Deployment를 처음 만들 때 테이블과 기준 데이터가 함께 준비되고, workflow에 마이그레이션 단계를 추가하지 않아도 된다.

## 전체 흐름

`backend`는 이미지를 교체하기 전에, `ai-agent`는 교체한 뒤 새 파드가 시작될 때 마이그레이션을 실행한다.

![backend는 이미지를 올린 뒤 Job으로 마이그레이션을 실행하고 성공해야 이미지를 교체하며, ai-agent는 이미지를 교체하면 새 파드의 initContainer가 마이그레이션을 실행한 뒤 앱 컨테이너가 시작되는 순서. 실패하면 두 서비스 모두 기존 파드가 유지된다](./images/eks-8-db-migration-1.svg)

마이그레이션은 배포할 서비스와 같은 이미지로 실행한다. 이미지 하나에 코드와 마이그레이션 파일이 함께 들어 있으므로 두 버전이 어긋나지 않는다. 실패하면 새 코드는 실행되지 않고, [롤링 업데이트](/posts/eks-4-probe-rolling-update/)로 교체하므로 기존 파드가 계속 요청을 처리한다.

PostgreSQL은 테이블을 만들거나 바꾸는 명령도 트랜잭션으로 되돌릴 수 있다. Alembic은 [기본 설정에서 마이그레이션 전체를 트랜잭션 하나로 실행](https://alembic.sqlalchemy.org/en/latest/api/runtime.html)하므로, 도중에 실패해도 스키마가 일부만 바뀐 상태로 남지 않는다.

## Job으로 실행하기

### 마이그레이션 스크립트

`backend`의 workflow는 이미지를 올린 뒤 `ci/migrate.sh`를 실행한다. `IMAGE`는 workflow에서 정한 새 이미지의 주소이고, `GITHUB_SHA`는 배포하는 커밋이다.

```bash
set -euo pipefail
JOB="backend-migrate-${GITHUB_SHA:0:7}"

kubectl apply -f - <<YAML
apiVersion: batch/v1
kind: Job
metadata:
  name: $JOB
spec:
  backoffLimit: 1
  activeDeadlineSeconds: 600
  ttlSecondsAfterFinished: 86400
  template:
    spec:
      restartPolicy: Never
      securityContext:
        runAsNonRoot: true
      containers:
        - name: migrate
          image: $IMAGE
          command: ["alembic", "upgrade", "head"]
          envFrom:
            - secretRef: { name: db-credentials }
          resources:
            requests: { cpu: 100m, memory: 128Mi }
            limits: { cpu: 500m, memory: 256Mi }
YAML

for _ in $(seq 1 120); do
  status=$(kubectl get job "$JOB" -o jsonpath='{.status.conditions[?(@.status=="True")].type}')
  case "$status" in
    *Complete*) exit 0 ;;
    *Failed*) kubectl logs "job/$JOB" --tail=100; exit 1 ;;
  esac
  sleep 5
done
exit 1
```

앞부분은 Job을 만들고, 뒷부분은 Job이 끝날 때까지 5초마다 상태를 확인한다. 스크립트가 `exit 1`로 끝나면 workflow도 멈추므로 다음 단계인 이미지 교체는 실행되지 않는다.

```text
backoffLimit: 1
→ 실패하면 한 번만 다시 시도한다.

activeDeadlineSeconds: 600
→ 10분 안에 끝나지 않으면 실패로 처리한다.

ttlSecondsAfterFinished: 86400
→ 끝난 Job을 하루 동안 남겨 로그를 볼 수 있게 하고, 그 뒤에 자동으로 삭제한다.
```

Job의 다른 필드는 [Job, CronJob](/posts/kubernetes-7-job-cronjob/)에서 다뤘다.

### 커밋마다 다른 이름 사용하기

Job은 만든 뒤에 파드 템플릿을 바꿀 수 없다. [ArgoCD](/posts/eks-5-gitops-argocd/)는 배포할 때마다 이전 Job을 지우고 새로 만들었지만, workflow가 사용하는 Role에는 삭제 권한이 없다. 그래서 이름에 커밋 SHA를 넣어 커밋마다 다른 Job을 만들고, ArgoCD가 사용하던 `backend-migrate.yaml`은 배포 저장소에서 뺐다.

같은 커밋으로 workflow를 다시 실행하면 Job을 새로 만들지 않고 남아 있는 Job의 결과를 확인한다. 성공한 Job이면 다음 단계로 넘어가고, 실패한 Job이면 바로 실패로 끝나므로 수정한 커밋을 새로 배포한다. 연결이 잠시 끊긴 것처럼 고칠 코드가 없다면, 삭제 권한이 있는 계정으로 Job을 지우고 다시 실행한다.

### 끝날 때까지 기다리기

`kubectl wait --for=condition=complete`로도 기다릴 수 있지만, Job이 실패해도 제한 시간이 끝날 때까지 계속 기다린다. 그래서 성공과 실패를 함께 확인하고, 실패하면 로그를 출력한 뒤 바로 끝내도록 했다.

성공한 Job의 로그는 다음 명령으로 확인한다.

```bash
$ kubectl get jobs
$ kubectl logs job/backend-migrate-<커밋 SHA 앞 7자리>
```

## initContainer로 실행하기

### initContainer 설정

initContainer는 앱 컨테이너보다 먼저 실행되고, 실패하면 앱 컨테이너가 시작되지 않는다. `ai-agent`의 Deployment에 다음 내용을 추가한다. 데이터베이스와 Redis 접속 정보는 앱 컨테이너와 같은 값을 `env`에 넣고, `resources`도 함께 적는다.

```yaml
initContainers:
  - name: migrate
    image: ai-agent
    command: ["sh", "-c", "alembic upgrade head && python -m app.catalog.load"]
```

`alembic upgrade head`로 테이블을 만든 뒤 `app.catalog.load`로 기준 데이터를 넣는다. 업무 도메인이나 구성요소의 종류처럼 초안을 만들 때 쓰는 목록이다. 없는 항목은 추가하고 이미 있는 항목은 이름과 설명을 이미지에 담긴 값으로 맞추므로, 여러 번 실행해도 중복되지 않는다. 업무 도메인은 화면에서 고칠 수 있으므로 처음 넣은 뒤에는 덮어쓰지 않는다.

### 모든 컨테이너의 이미지 바꾸기

이미지를 교체할 때 앱 컨테이너만 지정하면 initContainer에는 이전 이미지가 남아 새 마이그레이션이 실행되지 않는다. `ai-agent`의 workflow에서는 `*`를 사용해 모든 컨테이너의 이미지를 함께 바꾼다.

```bash
$ kubectl set image deployment/ai-agent "*=$IMAGE"
```

### 버전 테이블 나누기

`backend`와 `ai-agent`는 데이터베이스를 함께 사용한다. Alembic은 적용한 버전을 `alembic_version` 테이블에 기록한다. 두 서비스는 첫 번째 버전의 이름도 `0001`로 같아, 이 테이블을 같이 쓰면 상대방의 버전을 자기 버전으로 읽게 된다. `ai-agent`는 버전을 기록하는 테이블의 이름을 바꿔 따로 관리한다.

```python
context.configure(
    connection=connection,
    target_metadata=target_metadata,
    version_table="ai_alembic_version",
)
```

`ai-agent`는 아키텍처 초안을 여러 단계로 나눠 만들고, 단계 사이의 상태는 AI 작업의 흐름을 실행하는 라이브러리인 LangGraph가 저장한다. 여기에 필요한 테이블과 버전도 LangGraph가 직접 관리한다. 마이그레이션에서는 이 테이블이 들어갈 `agent_state` 스키마만 만들어 Alembic의 버전과 섞이지 않게 했다.

## 배포를 되돌릴 때

`kubectl rollout undo`는 이미지만 되돌리고 데이터베이스는 새 스키마로 남는다. 그 뒤의 결과는 마이그레이션을 실행하는 위치에 따라 다르다.

| 서비스 | 이전 이미지로 되돌렸을 때 |
| --- | --- |
| `backend` | Job은 workflow에서만 실행되므로 이전 코드가 새 스키마에서 그대로 실행됨 |
| `ai-agent` | initContainer가 다시 실행되지만 이전 이미지에 새 버전의 파일이 없어 `Can't locate revision` 오류로 실패함 |

`backend`는 이전 코드가 새 스키마에서도 동작할 때만 되돌릴 수 있고, `ai-agent`는 되돌릴 수 없다. 되돌릴 수 있는지가 서비스와 마이그레이션의 내용에 따라 달라지므로, 새 마이그레이션이 들어간 배포에 문제가 있으면 이미지를 되돌리지 않고 수정한 코드를 새로 배포한다.

## 이전 코드와 호환되는 스키마

마이그레이션이 끝나고 새 파드가 준비될 때까지는 이전 코드가 새 스키마에서 동작한다. 배포가 도중에 실패하면 이 상태가 다음 배포까지 이어진다. 그래서 컬럼을 지울 때는 두 번에 나눠 배포한다.

```text
컬럼을 쓰지 않는 코드 배포
    ↓
다음 배포에서 컬럼 삭제
```

## 데이터를 지우는 마이그레이션

### 덤프가 필요한 이유

이미지는 이전 태그로 되돌릴 수 있지만, 지운 컬럼의 데이터는 되돌릴 수 없다. RDS의 스냅샷은 [인스턴스 전체를 새로 만드는 방식으로 복원](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/USER_RestoreFromSnapshot.html)되므로, 여러 팀이 함께 쓰는 데이터베이스에서 한 팀의 데이터만 되돌리는 데는 맞지 않는다. 그래서 데이터를 지우기 전에 이 서비스의 데이터베이스만 `pg_dump`로 받아 둔다.

runner를 켜면 기다리던 배포가 바로 시작된다. 켜기 전에 데이터를 지우는 마이그레이션이 있는지 사람이 매번 확인하면 빠뜨리기 쉽다. 그래서 배포 단계에서 이런 마이그레이션을 찾아, 덤프를 만들 때까지 멈추게 한다.

```text
데이터를 지우는 마이그레이션을 main에 합침
    ↓
배포가 멈추고 마이그레이션 번호를 출력
    ↓
데이터베이스 덤프 만들기
    ↓
번호를 넣어 workflow를 직접 실행
    ↓
마이그레이션 실행, 이미지 교체
```

### 배포 단계에서 찾기

`ci/check-dump.sh`는 지금 배포된 커밋 뒤에 추가된 마이그레이션에서 테이블, 컬럼, 행을 지우는 명령을 찾는다. `SERVICE`는 서비스의 이름이고, `DUMPED`는 덤프를 만든 마이그레이션의 번호다.

```bash
set -euo pipefail

if ! image=$(kubectl get "deployment/$SERVICE" \
  -o jsonpath='{.spec.template.spec.containers[0].image}' 2>&1); then
  grep -q NotFound <<< "$image" && exit 0
  echo "$image" >&2
  exit 1
fi

files=$(git diff --name-only --diff-filter=ACMR "${image##*-}" HEAD -- \
  "$SERVICE/migrations/*.py" "$SERVICE/migrations/*.sql" | sort -t/ -k4)
last=""
for file in $files; do
  found=$(sed '/^def downgrade/,$d' "$file" |
    grep -Eic 'drop[_ ]+(table|column|schema)|delete *(from|\()|truncate' || true)
  if [ "$found" != 0 ]; then
    echo "데이터를 지우는 마이그레이션: $file"
    last=$(basename "$file" | cut -d_ -f1)
  fi
done

if [ -n "$last" ] && [ "$DUMPED" != "$last" ]; then
  echo "::error::덤프를 만든 뒤 workflow를 직접 실행하고 dumped에 $last 입력"
  exit 1
fi
```

이미지 태그가 `backend-<커밋 SHA>` 형식이라 `${image##*-}`로 배포된 커밋을 알 수 있다. 바로 앞 커밋이 아니라 배포된 커밋과 비교하므로, 배포가 멈춘 뒤 다른 커밋을 더 합쳐도 같은 마이그레이션이 다시 걸린다. Deployment가 없으면 처음 배포하는 것이라 지울 데이터도 없으므로 넘어간다.

`sed`로 `downgrade` 앞까지만 읽는 이유는 이 함수에 `upgrade`에서 만든 것을 지우는 코드가 있기 때문이다. 배포할 때는 `upgrade`만 실행된다.

명령을 `.sql` 파일에 따로 적은 마이그레이션도 있어 두 종류의 파일을 모두 읽고, 번호 순서로 정렬해 마지막 번호를 묻는다. `UPDATE`는 새 컬럼의 값을 채울 때도 쓰므로 찾지 않는다. 기존 값을 덮어써 되돌릴 수 없다면 배포하기 전에 직접 덤프를 만든다.

### workflow에 추가하기

[이전 글의 workflow](/posts/eks-7-self-hosted-runner/)에 번호를 입력받는 `workflow_dispatch`를 추가한다. 이 이벤트가 있으면 GitHub의 Actions 화면에서 workflow를 직접 실행할 수 있다.

```yaml
on:
  workflow_dispatch:
    inputs:
      dumped:
        description: 덤프를 만든 마이그레이션 번호 (예 0022)
        default: ""
```

직접 실행할 때는 브랜치를 고를 수 있으므로, `release`는 `main`에서만 실행되게 조건을 바꾼다. 커밋을 비교할 수 있게 전체 이력을 받고, 클러스터에 연결한 다음 스크립트를 실행한다.

```yaml
release:
  if: github.ref == 'refs/heads/main' && github.event_name != 'pull_request'
  steps:
    - uses: actions/checkout@v5
      with:
        fetch-depth: 0

    # 이미지 빌드와 클러스터 연결은 이전 글과 같다

    - name: 데이터를 지우는 마이그레이션 확인
      env:
        SERVICE: backend
        DUMPED: ${{ inputs.dumped }}
      run: bash ci/check-dump.sh
```

`actions/checkout`은 기본으로 마지막 커밋만 받으므로 `fetch-depth: 0`이 없으면 배포된 커밋을 찾지 못한다. `main`에 합쳐 실행된 workflow에는 입력이 없어 `DUMPED`가 비어 있고, 데이터를 지우는 마이그레이션이 있으면 항상 멈춘다.

이 단계는 `backend`에서는 마이그레이션 Job보다, `ai-agent`에서는 이미지 교체보다 앞에 둔다. `ai-agent`는 이미지를 교체하면 initContainer가 바로 마이그레이션을 실행하기 때문이다. 멈추면 기존 파드가 이전 스키마로 계속 동작한다.

## 정리

마이그레이션을 어디에서 실행할지는 파드의 수와 실패했을 때 원하는 동작으로 정한다.

- 파드가 여러 개로 늘어날 수 있거나 실패했을 때 배포 자체를 멈추고 싶으면 Job을 쓴다.
- 파드가 하나이고 준비 명령을 되풀이해도 안전하면 initContainer가 간단하다. 대신 이미지를 바꿀 때 initContainer까지 함께 바꾼다.
- 합치기 전에 이전 코드가 새 스키마에서도 동작하는지 확인한다. 동작하지 않으면 변경을 두 번의 배포로 나눈다.
- 데이터를 지우는 변경은 배포 단계가 찾아 멈추게 하고, 덤프를 만든 사람이 직접 이어서 배포한다.

다음 글 [Prometheus로 서비스 지표 수집하기](/posts/eks-9-prometheus/)부터는 배포한 서비스의 상태를 지켜보는 방법을 다룬다.
