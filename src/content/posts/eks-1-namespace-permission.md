---
title: "네임스페이스 권한으로 EKS 배포 환경 준비하기"
date: 2026-12-30T17:01:00+09:00
series: eks
description: "공유 EKS 클러스터에서 네임스페이스 권한을 확인해 배포와 모니터링 방법을 정하고, 배포 전에 쿼터, Secret, ServiceAccount를 준비하는 과정."
---

여러 팀이 함께 쓰는 EKS 클러스터에서 네임스페이스 하나를 받아 서비스를 배포했다. 클러스터 전체를 관리할 수 있을 때와 달리, 네임스페이스 권한으로는 클러스터에 설치하는 도구를 추가할 수 없고 쓸 수 있는 자원의 양도 정해져 있다. 많이 쓰는 구성을 그대로 따라 하면 설치 단계에서 막힌다.

이 글에서는 할 수 있는 작업을 먼저 확인해 배포와 모니터링 방법을 정하고, 서비스를 띄우기 전에 필요한 쿼터와 Secret, S3 접근 권한을 준비한다.

## 전체 구조

배포할 서비스는 제안요청서를 분석해 아키텍처 초안을 만드는 아키피디아(ArchiPedia)다. 다음 다섯 개의 컨테이너로 이루어져 있다.

| 서비스 | 역할 | 포트 | 외부 접속 |
| --- | --- | --- | --- |
| `frontend` | 화면 제공 (nginx) | 8080 | 가능 |
| `backend` | API 서버 (FastAPI) | 8000 | `/api`만 가능 |
| `ai-agent` | 초안 생성 등 AI 작업 | 8000 | 불가 |
| `cv` | 아키텍처 그림 인식 | 8000 | 불가 |
| `redis` | 세션 저장, 알림 전달 | 6379 | 불가 |

![브라우저의 요청이 Ingress를 거쳐 화면은 frontend로, /api는 backend로 전달되고, backend가 ai-agent, cv, redis와 클러스터 밖의 S3, RDS를 사용하며 ai-agent도 RDS에 연결하는 구조](./images/eks-1-namespace-permission-2.svg)

외부 요청은 Ingress를 거쳐 `frontend`와 `backend`로만 들어온다. `ai-agent`와 `cv`는 `backend`가 클러스터 안에서 Service 이름으로 호출한다. 데이터베이스와 파일은 클러스터 밖의 RDS와 S3에 두고, RDS는 `ai-agent`도 함께 사용한다.

## 할 수 있는 작업 확인하기

### 플랫폼과 팀의 역할

공유 클러스터에서는 클러스터를 관리하는 플랫폼과 네임스페이스를 쓰는 팀의 역할이 나뉜다.

![EKS 클러스터에서 컨트롤 플레인, 노드, Ingress 컨트롤러, ArgoCD는 플랫폼이 맡고 네임스페이스 안의 Deployment, Service, Ingress, Secret, 모니터링은 팀이 맡는 구조](./images/eks-1-namespace-permission-1.svg)

노드와 Ingress 컨트롤러, Git의 매니페스트를 클러스터에 반영하는 ArgoCD는 플랫폼이 준비한다. 팀은 네임스페이스 안에 Deployment, Service, Ingress, Secret을 만든다.

### 권한 조회

AWS 계정에 로그인한 상태에서 클러스터의 접속 정보를 `~/.kube/config`에 추가하고, 명령마다 `--namespace`를 붙이지 않도록 기본 네임스페이스를 `team-a`로 지정한다.

```bash
$ aws eks update-kubeconfig --name <클러스터 이름> --region ap-northeast-2
$ kubectl config set-context --current --namespace=team-a
```

`kubectl auth can-i --list`는 현재 계정이 네임스페이스에서 할 수 있는 작업을 보여 준다. 다만 EKS가 IAM 계정에 쿠버네티스 권한을 줄 때 쓰는 [access policy](https://docs.aws.amazon.com/eks/latest/userguide/access-policies.html)의 권한은 이 목록에 나오지 않으므로, 필요한 작업은 동작과 리소스를 적어 하나씩 확인한다.

```console
$ kubectl auth can-i create deployments
yes
$ kubectl auth can-i create ingresses
yes
$ kubectl auth can-i create roles
no
$ kubectl auth can-i create customresourcedefinitions
Warning: resource 'customresourcedefinitions' is not namespace scoped in group 'apiextensions.k8s.io'

no
```

Deployment와 Ingress를 만들 수 있으므로 서비스를 배포하고 외부에 공개할 수 있다. Role과 CRD(CustomResourceDefinition)는 만들 수 없다. CRD는 네임스페이스가 아니라 클러스터 전체에 속하는 리소스라서, CRD가 필요한 Sealed Secrets와 Prometheus Operator는 팀에서 설치할 수 없다. Role을 만들 수 없으면 파드에 쿠버네티스 API를 조회할 권한도 줄 수 없다.

`can-i`의 결과는 명령을 실행한 계정을 기준으로 한다. CI는 연결된 IAM Role의 권한으로, 파드 안의 애플리케이션은 ServiceAccount의 권한으로 요청하므로 내 터미널과 결과가 다를 수 있다. 권한을 만들고 연결하는 방법은 [NetworkPolicy, RBAC](/posts/kubernetes-8-networkpolicy-rbac/)에서 다뤘다.

### 권한에 맞춘 구성

클러스터 권한이 필요한 도구는 네임스페이스 안에서 할 수 있는 방법으로 바꿨다.

| 하려는 것 | 많이 쓰는 방법 | 사용한 방법 |
| --- | --- | --- |
| Secret 관리 | Sealed Secrets, External Secrets | 저장소 밖의 파일로 관리 |
| 모니터링 | Prometheus Operator | [Prometheus를 Deployment로 배포](/posts/eks-9-prometheus/) |
| 지표를 수집할 대상 찾기 | 쿠버네티스 API 조회 | Service 이름을 설정 파일에 작성 |

배포는 플랫폼이 제공하는 [ArgoCD로 시작](/posts/eks-5-gitops-argocd/)했다. 이후 CI를 [로컬 Jenkins](/posts/eks-6-local-jenkins/)로 바꿨고, 클러스터 환경이 바뀐 뒤에는 [self-hosted runner에서 배포](/posts/eks-7-self-hosted-runner/)했다.

## 쿼터 확인하기

공유 클러스터에서는 한 팀이 자원을 모두 쓰지 못하도록 네임스페이스마다 ResourceQuota를 둔다. 현재 쿼터는 `kubectl describe quota`로 확인한다.

```bash
$ kubectl describe quota
```

처음에는 CPU limits 쿼터가 8이었는데, 서비스를 추가한 뒤 배포가 쿼터에 막혀 16으로 늘렸다. 다음은 늘린 뒤의 출력 예시다.

```console
Name:            team-quota
Namespace:       team-a
Resource         Used      Hard
--------         ----      ----
limits.cpu       8300m     16
limits.memory    20800Mi   64Gi
requests.cpu     3510m     8
requests.memory  11296Mi   32Gi
```

`Hard`는 네임스페이스가 쓸 수 있는 최댓값이고, `Used`는 지금 떠 있는 파드에 적힌 값의 합계다. 파드가 사용하고 있는 양이 아니라 매니페스트에 적은 requests와 limits를 더한 값이다. 사용량은 `kubectl top pods`로 확인한다.

이렇게 CPU와 메모리에 쿼터가 걸려 있으면 모든 컨테이너에 requests와 limits를 적어야 한다. limits만 적으면 requests는 같은 값으로 채워지지만, limits가 빠지면 파드가 만들어지지 않는다([Kubernetes 문서](https://kubernetes.io/docs/concepts/policy/resource-quotas/)). 기본값을 넣어 주는 LimitRange가 있는지도 함께 확인한다.

```bash
$ kubectl get limitrange
```

쿼터를 늘린 이유와 값을 정하는 방법은 [ResourceQuota에 맞춰 requests와 limits 정하기](/posts/eks-3-requests-limits/)에서 다룬다.

## Secret 준비하기

### 이미 있는 Secret 확인

플랫폼이 데이터베이스 접속 정보나 TLS 인증서를 미리 넣어 두었을 수 있다. 같은 값을 다시 만들면 비밀번호가 두 곳에 생기므로 먼저 확인한다.

```bash
$ kubectl get secret,configmap,serviceaccount
```

이 네임스페이스에는 다음 리소스가 준비되어 있었다.

```text
Secret db-credentials
→ RDS 주소, 계정, 비밀번호와 이를 합친 접속 문자열

Secret app-tls
→ Ingress에 연결할 TLS 인증서와 개인 키

ConfigMap app-s3-config
→ S3 버킷 이름과 리전

ServiceAccount app-s3
→ S3에 접근할 수 있는 IAM Role이 연결된 계정
```

### 필요한 Secret 생성

Redis 비밀번호, 서비스 간 토큰, LLM API 키, Grafana 관리자 계정을 담을 Secret은 팀에서 만든다. 쿠버네티스에서는 [NetworkPolicy](/posts/kubernetes-8-networkpolicy-rbac/)로 막지 않으면 다른 네임스페이스의 파드도 Service에 접속할 수 있다. 그래서 외부에 공개하지 않는 Redis에도 비밀번호를 걸고, 서비스끼리 호출할 때는 [토큰을 확인](/posts/backend-7-service-token/)한다.

Redis에 필요한 Secret은 다음과 같다.

```yaml
apiVersion: v1
kind: Secret
metadata:
  name: backend-secrets
type: Opaque
stringData:
  REDIS_PASSWORD: <비밀번호>
  REDIS_URL: redis://:<비밀번호>@redis:6379/0
```

`REDIS_PASSWORD`는 Redis 서버에 설정할 비밀번호이고, `REDIS_URL`은 `backend`가 접속할 때 사용하는 주소다. 두 값의 비밀번호는 같아야 한다. `@`나 `/`, `#`이 들어가면 주소가 깨지므로 영문과 숫자로만 만든다.

`stringData`에는 값을 그대로 적으므로 이 파일은 Git에 올리지 않는다. 저장될 때 쿠버네티스가 base64로 바꾸지만 이것도 암호화는 아니다. 저장소 밖의 폴더에 두고 나만 읽을 수 있도록 권한을 제한한 뒤 적용한다.

```bash
$ chmod 700 ~/secrets
$ chmod 600 ~/secrets/backend-secrets.yaml
$ kubectl apply -f ~/secrets/backend-secrets.yaml
```

매니페스트에는 Secret의 이름과 키만 적으므로 Git에는 값이 남지 않는다. 등록된 키는 다음 명령으로 확인한다. 값은 표시되지 않고 크기만 나온다.

```bash
$ kubectl describe secret backend-secrets
```

## S3 접근 권한 연결하기

### ServiceAccount에 IAM Role 연결

`backend`는 업로드한 파일을 S3에 저장한다. AWS Access Key를 만들어 Secret에 넣을 수도 있지만, 이 키는 폐기할 때까지 계속 쓸 수 있어 유출되면 위험하다. EKS에서는 [IRSA(IAM Roles for Service Accounts)](https://docs.aws.amazon.com/eks/latest/userguide/iam-roles-for-service-accounts.html)로 키 없이 접근할 수 있다. 파드에 넣어 준 토큰을 AWS의 STS(Security Token Service)에 보내면 짧은 시간만 유효한 자격 증명을 받는다.

```text
ServiceAccount에 IAM Role 연결
    ↓
파드에 토큰 파일 주입
    ↓
AWS SDK가 토큰을 STS에 제출
    ↓
임시 자격 증명 발급
    ↓
S3 접근
```

IAM Role이 연결된 ServiceAccount에는 `eks.amazonaws.com/role-arn` 어노테이션이 있다.

```bash
$ kubectl get serviceaccount app-s3 -o yaml
```

```yaml
apiVersion: v1
kind: ServiceAccount
metadata:
  name: app-s3
  namespace: team-a
  annotations:
    eks.amazonaws.com/role-arn: arn:aws:iam::<계정 번호>:role/<Role 이름>
```

Deployment에서는 `serviceAccountName`에 이 이름만 적으면 된다. AWS SDK가 토큰을 찾아 임시 자격 증명을 받으므로 애플리케이션 코드에 키를 넣지 않아도 된다. 다만 AWS SDK는 환경변수의 Access Key를 먼저 사용한다. `AWS_ACCESS_KEY_ID`가 환경변수에 남아 있으면 IRSA가 쓰이지 않으므로 매니페스트에서 제거한다.

### S3 권한이 없는 서비스에 파일 전달

이 ServiceAccount는 버킷 전체를 읽고 쓸 수 있으므로 `backend`에만 연결했다. `ai-agent`와 `cv`도 업로드한 파일을 읽어야 하지만, 같은 권한을 주면 원본을 지우거나 덮어쓸 수도 있게 된다. 두 서비스에는 `backend`가 일정 시간 동안 파일 하나만 내려받을 수 있는 [presigned URL](https://docs.aws.amazon.com/AmazonS3/latest/userguide/ShareObjectPreSignedURL.html)을 만들어 작업 요청에 담아 보낸다.

presigned URL의 유효 시간은 서명에 사용한 자격 증명보다 길 수 없다. IRSA로 받는 자격 증명은 임시로 발급되므로 URL의 유효 시간을 길게 적어도 자격 증명이 만료되면 함께 만료된다.

URL을 아는 사람은 로그인하지 않아도 파일을 받을 수 있으므로 로그에 남지 않게 한다. HTTP 클라이언트인 `httpx`는 요청한 주소 전체를 INFO 로그로 남기므로, `ai-agent`와 `cv`에서는 `httpx`의 로그를 WARNING부터 남기도록 설정했다.

## 정리

공유 클러스터에서는 매니페스트를 쓰기 전에 다음을 정해 두면 배포 도중에 구성을 바꾸지 않아도 된다.

- CRD와 Role을 만들 수 있는지부터 본다. 결과에 따라 배포와 모니터링에 쓸 도구가 달라진다.
- 쿼터는 합계만 보지 않고, 앞으로 띄울 서비스의 requests와 limits까지 더해 본다.
- 접속 정보를 새로 만들기 전에 플랫폼이 넣어 둔 것을 찾고, 직접 만든 값은 Git 밖에 둔다.
- AWS 권한은 원본을 써야 하는 서비스에만 연결하고, 읽기만 하는 서비스에는 파일 하나짜리 주소를 준다.

다음 글 [Docker 이미지 빌드 구성하기](/posts/eks-docker-image/)에서는 이 네임스페이스에 배포할 이미지를 만든다.
