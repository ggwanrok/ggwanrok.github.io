---
title: "로컬 Jenkins로 CI와 승인 단계 구성하기"
date: 2026-12-30T17:06:00+09:00
series: eks
description: "배포할 서비스를 고르고 승인한 뒤 배포하도록 CI를 GitHub Actions에서 로컬 Jenkins로 바꾼 이유와 DinD, 파이프라인 구성."
---

[GitHub Actions와 ArgoCD로 배포하는 구조](/posts/eks-5-gitops-argocd/)에서는 `main`에 합칠 때마다 배포가 실행되었다. 여러 변경을 모아 한 번에 배포하거나, 만든 이미지를 확인한 뒤 배포하려면 사람이 시점을 정할 수 있어야 한다.

이 글에서는 배포할 서비스를 직접 고르고 배포하기 전에 승인할 수 있도록, CI를 PC에서 실행하는 Jenkins로 바꾼다. 클러스터에 반영하는 역할은 그대로 ArgoCD가 맡는다. 도구와 실행 위치를 비교한 뒤 Jenkins 실행 환경과 파이프라인을 차례로 구성한다.

## 배포 시점 정하기

변경을 빠르게 올려야 하는 초기에는 합칠 때마다 배포하는 방식이 맞다. 개발이 일정 단계에 이르러 변경을 모아 배포하려면 두 가지가 필요하다.

- 배포할 서비스를 골라 직접 시작할 수 있어야 한다.
- 이미지를 만든 뒤 배포하기 전에 버전을 확인하고 승인할 수 있어야 한다.

## CI 도구 비교하기

두 조건을 기준으로 GitHub Actions에서 할 수 있는 방법과 Jenkins를 비교했다.

| 방법 | 서비스를 골라 시작 | 배포 전 승인 | 관리할 것 |
| --- | --- | --- | --- |
| GitHub Actions 수동 실행 (`workflow_dispatch`) | 가능 | 시작하면 배포까지 멈추지 않음 | 없음 |
| GitHub Actions와 Environments의 승인 기능 | 가능 | 비공개 저장소는 Enterprise 플랜에서만 가능 | 없음 |
| Jenkins | `parameters`로 가능 | `input`으로 가능 | Jenkins와 빌드 환경 |

수동 실행으로 배포 시점은 정할 수 있지만 중간에 승인하는 단계가 없다. GitHub Actions에는 배포 환경마다 승인할 사람을 지정하는 Environments 기능이 있지만, [무료 플랜의 비공개 저장소에서는 승인 기능을 사용할 수 없다](https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments). Jenkins는 직접 관리해야 하는 대신 두 조건을 모두 만족하므로 CI를 Jenkins로 바꿨다.

## 실행할 위치 비교하기

Jenkins는 직접 실행해야 하므로 어디에서 실행할지도 정해야 한다.

| 위치 | 판단 |
| --- | --- |
| 클러스터 안 | 이미지 빌드에 필요한 privileged 컨테이너가 허용되지 않음 |
| 별도 서버 (EC2) | 서버 비용이 들고 클러스터를 관리하는 플랫폼의 허가가 필요함 |
| PC의 Docker | 바로 실행할 수 있지만 외부에서 접속할 수 없음 |

배포를 직접 시작하기로 했으므로 외부에서 접속할 수 없어도 문제가 없다. 그래서 PC의 Docker에서 Jenkins를 실행했다.

Jenkins는 보통 GitHub의 webhook을 받아 빌드를 자동으로 시작하지만, 외부에서 접속할 수 없는 PC에는 webhook이 도달하지 못한다. 터널로 외부 주소를 연결하면 webhook을 받을 수 있지만 Jenkins 로그인 화면도 외부에 공개된다. 여기서는 배포할 때만 Jenkins를 켜고 직접 시작하므로 webhook을 연결하지 않았다.

## 전체 구조

Jenkins는 PC에서 실행하고, 이미지를 빌드하는 Docker는 별도의 컨테이너로 둔다.

![PC의 Jenkins가 서비스 저장소에서 코드를 받아 DinD에서 이미지를 빌드해 Harbor에 올리고 배포 저장소에 태그를 커밋하면 ArgoCD가 반영하는 구조. GitHub의 webhook은 PC에 도달하지 못한다](./images/eks-6-local-jenkins-1.svg)

그림의 DinD(Docker in Docker)가 이미지를 빌드하는 Docker 컨테이너다. Harbor는 이미지를 보관하는 저장소이고, 배포 저장소는 클러스터에 적용할 매니페스트를 둔 Git 저장소다. 배포 저장소의 이미지 태그가 바뀌면 ArgoCD가 클러스터에 반영한다. 배포는 다음 순서로 진행된다.

```text
배포할 서비스를 골라 Jenkins 실행
    ↓
테스트 (backend만)
    ↓
이미지 빌드, Harbor에 push
    ↓
승인
    ↓
배포 저장소에 이미지 태그 커밋
    ↓
ArgoCD가 변경을 감지해 클러스터에 반영
```

Jenkins는 GitHub Actions가 하던 테스트, 이미지 빌드, 태그 커밋을 맡고 클러스터에 반영하는 역할은 그대로 ArgoCD에 두었다. 두 CI가 함께 동작하면 배포 저장소의 태그를 서로 덮어쓰므로 GitHub Actions의 workflow는 비활성화했다. PR마다 실행하던 테스트도 함께 멈추므로, 배포하기 전에 Jenkins에서 테스트를 실행한다.

## Jenkins 실행하기

### Jenkins 이미지

기본 Jenkins 이미지에는 Docker와 Kustomize가 없다. 이미지를 빌드할 `docker` 명령과 배포 저장소의 태그를 바꿀 `kustomize`, 파이프라인에 필요한 플러그인을 추가한다.

```dockerfile
FROM jenkins/jenkins:lts-jdk21
USER root
COPY --from=docker:29-cli /usr/local/bin/docker /usr/local/bin/docker
COPY --from=docker:29-cli /usr/local/libexec/docker/cli-plugins /usr/local/libexec/docker/cli-plugins
COPY --from=registry.k8s.io/kustomize/kustomize:v5.8.0 /app/kustomize /usr/local/bin/kustomize
USER jenkins
RUN jenkins-plugin-cli --plugins workflow-aggregator git credentials-binding pipeline-stage-view
```

### Jenkins와 DinD

이미지를 빌드하려면 Docker가 필요하다. PC의 `docker.sock`을 Jenkins에 연결하면 간단하지만, 파이프라인이 PC의 다른 컨테이너와 파일까지 접근할 수 있게 된다. 그래서 파이프라인에서만 사용하는 Docker를 DinD 컨테이너로 따로 실행했다. `compose.yaml`은 다음과 같다.

```yaml
services:
  jenkins:
    build: .
    ports:
      - "127.0.0.1:8888:8080"
    environment:
      DOCKER_HOST: tcp://docker:2376
      DOCKER_TLS_VERIFY: "1"
      DOCKER_CERT_PATH: /certs/client
    volumes:
      - jenkins-home:/var/jenkins_home
      - docker-certs:/certs/client:ro
    depends_on:
      - docker

  docker:
    image: docker:29-dind
    privileged: true
    environment:
      DOCKER_TLS_CERTDIR: /certs
    volumes:
      - docker-data:/var/lib/docker
      - docker-certs:/certs/client

volumes:
  jenkins-home:
  docker-certs:
  docker-data:
```

- `privileged`는 `docker` 컨테이너에만 준다. 파이프라인을 실행하는 `jenkins` 컨테이너에는 필요하지 않다.
- `docker` 컨테이너는 시작할 때 TLS 인증서를 만들어 `docker-certs` 볼륨에 저장한다. Jenkins는 이 인증서로 `tcp://docker:2376`에 접속한다. 이 포트는 PC에 열지 않는다.
- Jenkins 화면은 `127.0.0.1`에만 열어 같은 네트워크의 다른 PC에서 접속할 수 없게 했다.

```bash
$ docker compose up -d --build
$ docker compose exec jenkins cat /var/jenkins_home/secrets/initialAdminPassword
```

`http://localhost:8888`에 접속해 출력된 비밀번호를 입력하고 관리자 계정을 만든다.

### Credentials 등록

파이프라인에서 사용할 계정은 `Manage Jenkins > Credentials`에 등록한다. 용도별로 나눠 필요한 권한만 주었다.

| ID | 사용하는 곳 | 권한 |
| --- | --- | --- |
| `github-readonly` | 코드 받기 | 서비스 저장소 읽기 |
| `registry` | 이미지 push | Harbor 쓰기 |
| `infra-write` | 이미지 태그 커밋 | 배포 저장소 쓰기 |

## 파이프라인 구성하기

Jenkins에서 `Pipeline` 유형의 항목을 만들고 다음 스크립트를 등록한다.

```groovy
pipeline {
  agent any
  parameters {
    choice(name: 'SERVICE', choices: ['backend', 'frontend'], description: '배포할 서비스')
  }
  options {
    timeout(time: 40, unit: 'MINUTES')
    disableConcurrentBuilds()
    buildDiscarder(logRotator(numToKeepStr: '20'))
  }
  environment {
    SERVICE = "${params.SERVICE}"
    IMAGE = "<Harbor 주소>/team-a/${params.SERVICE}"
  }
  stages {
    stage('Checkout') {
      steps {
        git branch: 'main', credentialsId: 'github-readonly', url: 'https://github.com/<조직>/<서비스 저장소>.git'
        script { env.TAG = sh(script: 'git rev-parse HEAD', returnStdout: true).trim() }
      }
    }
    stage('Test') {
      when { expression { params.SERVICE == 'backend' } }
      steps { sh 'bash ci/test-backend.sh' }
    }
    stage('Build & Push') {
      steps {
        withCredentials([usernamePassword(credentialsId: 'registry', usernameVariable: 'REG_USER', passwordVariable: 'REG_PASS')]) {
          sh '''
            export DOCKER_CONFIG=$(mktemp -d)
            trap 'rm -rf "$DOCKER_CONFIG"' EXIT
            echo "$REG_PASS" | docker login <Harbor 주소> -u "$REG_USER" --password-stdin
            docker buildx build --platform linux/amd64 --push -t "$IMAGE:$TAG" "$SERVICE"
          '''
        }
      }
    }
    stage('Approve') {
      steps { input message: "${params.SERVICE} ${env.TAG.take(7)} 버전을 배포할까요?" }
    }
    stage('Deploy') {
      steps {
        dir('manifests') {
          git branch: 'main', credentialsId: 'infra-write', url: 'https://github.com/<조직>/<배포 저장소>.git'
          withCredentials([gitUsernamePassword(credentialsId: 'infra-write')]) {
            sh 'bash ../ci/update-tag.sh'
          }
        }
      }
    }
  }
}
```

`parameters`에 적은 `SERVICE`는 Jenkins 화면에서 선택 목록으로 나온다. `disableConcurrentBuilds`는 같은 파이프라인이 동시에 실행되지 않게 한다.

GitHub Actions가 하던 테스트는 `Test`에서 실행한다. `ci/test-backend.sh`는 테스트에 필요한 PostgreSQL, Redis, MinIO를 Docker Compose로 띄우고 단위 테스트와 통합 테스트를 실행한다. 이 서비스들은 DinD 안에서 실행되어 Jenkins 컨테이너에서 `localhost`로 접속할 수 없다. 그래서 테스트도 DinD 안의 컨테이너에서 실행한다. 하나라도 실패하면 이미지를 만들지 않고 파이프라인이 끝난다. `frontend`를 고르면 `when` 조건에 따라 이 단계를 건너뛴다.

`Build & Push`의 `docker login`은 계정을 `DOCKER_CONFIG` 폴더의 파일에 저장한다. 빌드마다 임시 폴더를 만들고 끝나면 지워 Jenkins에 비밀번호가 남지 않게 했다.

`Approve`에서는 배포할 서비스와 커밋을 보여 주고 확인을 누를 때까지 기다린다. `options`의 `timeout`은 파이프라인 전체에 적용되므로, 테스트와 빌드를 포함해 40분 안에 승인하지 않으면 중단된다.

`Deploy`에서는 [이전 글](/posts/eks-5-gitops-argocd/)에서 만든 `ci/update-tag.sh`를 그대로 실행한다. 배포 저장소의 토큰은 `gitUsernamePassword`로 명령을 실행하는 동안에만 전달해 `.git/config`에 남지 않게 했다.

## 배포 실행하기

### 서비스 선택과 승인

선택 목록은 파이프라인을 한 번 실행해야 등록된다. 항목을 만든 직후에는 `Build Now`로 실행하고 `Approve`에서 중단한다. 그다음부터는 `Build with Parameters`를 누르고 배포할 서비스를 고른다.

![SERVICE 선택 목록에서 backend를 고르고 Build 버튼을 누르는 Jenkins 화면](./images/eks-6-local-jenkins-2.png)

이미지를 올린 뒤에는 `Approve`에서 멈추고 배포할 서비스와 커밋을 보여 준다.

![backend c00ad61 버전을 배포할까요?라는 문구와 Proceed, Abort 버튼이 있는 Jenkins 승인 화면](./images/eks-6-local-jenkins-3.png)

`Proceed`를 누르면 배포 저장소에 이미지 태그를 커밋하고, `Abort`를 누르면 커밋하지 않고 끝난다.

### 스크립트를 고치고 다시 실행할 때

실패한 빌드의 화면에서 `Replay`를 누르면 그 빌드가 사용한 스크립트로 실행된다. 항목 설정에서 스크립트를 고쳤더라도 반영되지 않으므로, 고친 뒤에는 `Build with Parameters`로 새 빌드를 시작한다.

### 배포 확인

파이프라인이 성공했다는 것은 배포 저장소에 태그를 커밋했다는 뜻이다. 클러스터에 반영되었는지는 [ArgoCD의 상태](/posts/eks-5-gitops-argocd/)와 실행 중인 이미지로 확인한다.

```bash
$ kubectl get deployment \
    -o custom-columns='NAME:.metadata.name,IMAGE:.spec.template.spec.containers[0].image'
```

## 정리

CI 도구는 필요한 단계가 무엇인지에 따라 고른다.

- 서비스를 골라 시작하는 것만 필요하면 GitHub Actions의 `workflow_dispatch`로 충분하다.
- 배포 전에 승인도 필요하면 저장소의 공개 여부와 플랜에서 Environments 승인을 쓸 수 있는지 먼저 확인한다.
- 쓸 수 없을 때 Jenkins를 고른다. 이때는 실행할 PC와 빌드용 Docker, Credentials까지 직접 관리해야 한다.
- CI만 바꾸고 반영 방식을 그대로 두면, 되돌리는 방법과 배포 기록도 바뀌지 않는다.

다음 글 [self-hosted runner로 EKS에 배포하기](/posts/eks-7-self-hosted-runner/)에서는 ArgoCD를 쓸 수 없는 환경에서 클러스터 반영까지 CI가 맡는 구성을 다룬다.
