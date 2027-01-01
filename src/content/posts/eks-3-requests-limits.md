---
title: "ResourceQuota에 맞춰 requests와 limits 정하기"
date: 2026-12-30T17:03:00+09:00
series: eks
description: "합계에 여유가 있는데도 배포가 쿼터에 막힌 원인과, 롤링 업데이트로 파드가 겹칠 때까지 계산해 requests와 limits를 정하는 방법."
---

AI 작업을 처리하는 `ai-agent`를 배포했는데 새 파드가 만들어지지 않았다. 네임스페이스의 CPU limits 쿼터는 8이고, 사용 중인 합계는 6.3이라 여유가 있어 보였다. 하지만 배포하는 동안에는 기존 파드와 새 파드가 함께 떠 있어 합계가 쿼터를 넘었다.

이 글에서는 배포가 막힌 과정을 살펴보고, 서비스마다 requests와 limits를 정해 배포 중 합계까지 쿼터에 맞추는 방법을 다룬다. 전체 매니페스트는 [Kustomize로 배포 구성하기](/posts/eks-2-kustomize/)에서, ResourceQuota를 만드는 방법은 [Node와 Namespace](/posts/kubernetes-1-node-namespace/)에서 다뤘다.

## requests와 limits

컨테이너가 사용할 CPU와 메모리는 `resources`에 적는다.

```yaml
resources:
  requests: { cpu: 250m, memory: 512Mi }
  limits: { cpu: "1", memory: 1Gi }
```

`requests`는 파드를 배치할 때 확보하는 양이다. 스케줄러는 requests만큼 비어 있는 노드를 찾아 파드를 배치한다. `limits`는 컨테이너가 쓸 수 있는 최댓값이다. CPU의 `250m`은 0.25코어를 뜻한다.

limits를 넘었을 때의 동작은 CPU와 메모리가 다르다.

```text
CPU
→ 정해진 시간만큼만 쓰도록 제한되어 처리가 느려진다.

메모리
→ 컨테이너가 강제로 종료된다(OOMKilled).
```

ResourceQuota는 네임스페이스에 있는 모든 파드의 requests와 limits를 각각 더해 정해진 값을 넘지 못하게 한다. 사용량이 아니라 매니페스트에 적은 값을 더한다.

## 배포가 쿼터에 막힌 이유

### ReplicaSet의 이벤트 확인

[배포를 실행한 CI](/posts/eks-7-self-hosted-runner/)는 `kubectl set image`로 이미지를 바꾸고 새 파드가 준비되기를 기다린다. CI에는 새 파드가 제한 시간 안에 준비되지 않았다는 오류만 남았고, 파드 목록에는 새 파드가 아예 없었다. 쿼터는 Deployment를 저장할 때가 아니라 ReplicaSet이 파드를 만들 때 검사한다. 그래서 `kubectl set image`는 성공하고 오류는 ReplicaSet의 이벤트에 남는다.

```bash
$ kubectl describe replicaset -l app=ai-agent
```

```console
Error creating: pods "ai-agent-..." is forbidden: exceeded quota: team-quota,
requested: limits.cpu=2, used: limits.cpu=6300m, limited: limits.cpu=8
```

`requested`는 새 파드에 필요한 양, `used`는 지금까지의 합계, `limited`는 쿼터다. 6.3에 2를 더하면 8.3이 되어 쿼터를 넘는다.

### 배포하는 동안의 합계

롤링 업데이트는 새 파드가 준비된 뒤에 기존 파드를 종료한다. 배포하는 동안에는 같은 서비스의 파드가 두 개 떠 있으므로 그만큼 쿼터를 더 차지한다.

![평소 CPU limits 합계는 6.3으로 쿼터 8 안에 있지만, 배포 중에는 ai-agent의 새 파드 2가 더해져 8.3으로 쿼터를 넘는 비교](./images/eks-3-requests-limits-1.svg)

```text
배포 중 합계 = 평소 합계 + 새로 뜨는 파드
```

`cv`를 추가하기 전의 합계는 4.3이라 `ai-agent`를 교체해도 6.3으로 쿼터 안에 들어왔다. limits가 2인 `cv`를 추가한 뒤에는 평소 합계가 이미 6.3이 되어 `ai-agent`를 교체할 자리가 남지 않았다. 새 서비스는 평소 합계에 들어가기만 하면 뜨지만, 다른 서비스를 배포할 자리까지 남는지는 따로 계산해야 한다.

### 해결 방법

`cv`의 limits를 1로 줄이면 자리가 생기지만 그림을 인식하는 시간이 길어진다. 그래서 플랫폼의 관리 화면에서 쿼터를 두 배로 늘리고, 여러 서비스를 함께 배포해도 넘지 않도록 값을 다시 정했다.

## 서비스별 값 정하기

값을 정하려면 평소와 작업 중의 사용량을 알아야 한다. 사용량은 `kubectl top`으로 확인한다.

```bash
$ kubectl top pods --containers
```

평소 사용량은 requests의 기준이 되고, 작업 중 최대 사용량은 limits의 기준이 된다. CPU는 부족해도 느려지는 데서 그치지만 메모리는 바로 종료로 이어지므로, 메모리 limits는 가장 많이 쓰는 순간을 기준으로 여유 있게 잡는다. 다시 정한 값은 다음과 같다.

| 서비스 | requests (CPU / 메모리) | limits (CPU / 메모리) |
| --- | --- | --- |
| `frontend` | 50m / 64Mi | 200m / 128Mi |
| `backend` | 250m / 512Mi | 1 / 1Gi |
| `redis` | 50m / 64Mi | 200m / 256Mi |
| `ai-agent` | 2 / 8Gi | 4 / 12Gi |
| `cv` | 1 / 2Gi | 2 / 6Gi |
| `prometheus` | 110m / 288Mi | 600m / 576Mi |
| `grafana` | 50m / 128Mi | 300m / 384Mi |

requests를 실제보다 너무 작게 적으면 메모리가 부족한 노드에 배치될 수 있다. 노드의 메모리가 모자라면 kubelet이 파드를 종료해 메모리를 확보한다. 이를 [축출(eviction)](https://kubernetes.io/docs/concepts/scheduling-eviction/node-pressure-eviction/)이라고 하고, requests보다 많이 쓰고 있는 파드가 먼저 대상이 된다.

`frontend`는 정적 파일만 제공하므로 가장 작게 잡았다. 반대로 `ai-agent`는 임베딩 모델을 메모리에 올려 두고 쓴다. 모델을 올려 둔 상태에서 약 5.3GB를 쓰고, 임베딩을 계산할 때는 약 7.5GB까지 늘어난다. 작업 중에 축출되지 않도록 requests도 최대 사용량에 맞춰 8Gi로 잡고, limits는 12Gi로 정했다. 임베딩 계산이 CPU를 오래 쓰므로 CPU limits도 2에서 4로 늘렸다.

`cv`는 GPU 없이 CPU로 그림을 인식한다. 인식에 사용하는 PyTorch는 limits가 아니라 노드의 코어 수를 기준으로 스레드를 만든다. limits가 2이면 스레드가 많아도 2코어만큼만 실행되고 나머지는 기다리므로, 스레드 수를 limits에 맞췄다.

```yaml
env:
  - { name: OMP_NUM_THREADS, value: "2" }
```

`ai-agent`의 임베딩 모델도 PyTorch로 실행한다. 여기서는 코드가 컨테이너에 적용된 CPU limits를 읽어 스레드 수를 정하므로, limits를 2에서 4로 늘리면 스레드도 함께 늘어난다.

## 배포 중 합계 계산하기

### 여러 서비스를 함께 배포할 때

매니페스트의 공통 설정을 바꿔 한 번에 적용하면 여러 서비스가 동시에 교체된다. `frontend`, `backend`, `ai-agent`, `cv`가 한꺼번에 교체되는 경우를 기준으로 계산했다.

| 항목 | 평소 | 새 파드 네 개 | 합계 | 쿼터 |
| --- | --- | --- | --- | --- |
| requests.cpu | 3.5 | 3.3 | 6.8 | 8 |
| requests.memory | 11.0Gi | 10.6Gi | 21.6Gi | 32Gi |
| limits.cpu | 8.3 | 7.2 | 15.5 | 16 |
| limits.memory | 20.3Gi | 19.1Gi | 39.4Gi | 64Gi |

네 항목 모두 쿼터 안에 들어온다. 여유가 가장 적은 것은 `limits.cpu`이므로, 서비스를 추가하거나 값을 올릴 때는 이 항목부터 다시 계산한다.

### 종료 중인 파드

종료 신호를 받은 파드도 완전히 끝날 때까지 쿼터를 차지한다. `ai-agent`는 [하던 작업을 마치고 종료](/posts/eks-graceful-shutdown/)할 수 있도록 최대 15분을, `cv`는 최대 5분을 기다린다. 그 사이에 다시 배포하면 종료 중인 파드, 실행 중인 파드, 새 파드가 함께 계산된다.

![평소 합계 8.3에 종료 중인 ai-agent 4와 새 ai-agent 4가 더해져 CPU limits 합계가 16.3으로 쿼터 16을 넘는 구조](./images/eks-3-requests-limits-2.svg)

평소 합계 8.3에 종료 중인 파드 4와 새 파드 4를 더하면 16.3이 되어 쿼터 16을 넘는다. `ai-agent` 하나만 연달아 두 번 배포해도 막힌다. 이때는 종료 중인 파드가 사라졌는지 확인한 뒤 배포한다.

```bash
$ kubectl get pods -l app=ai-agent
```

## 겹치지 않게 배포하기

잠시 멈춰도 되는 서비스는 기존 파드를 먼저 종료하는 `Recreate` 전략을 쓸 수 있다. Prometheus와 Grafana에는 다음과 같이 적용했다.

```yaml
spec:
  strategy:
    type: Recreate
```

교체하는 동안 서비스가 멈추는 대신 쿼터를 두 번 차지하지 않는다. 사용자가 접속하는 `frontend`와 `backend`, 시작할 때 모델을 불러와야 하는 `ai-agent`와 `cv`는 멈추는 시간이 없도록 롤링 업데이트를 사용했다.

## 정리

새 파드가 생기지 않으면 ReplicaSet의 이벤트부터 보고, `exceeded quota`가 있으면 `used`와 `requested`를 더해 쿼터를 얼마나 넘는지 계산한다. 값은 다음 순서로 정한다.

1. 작업 중에 가장 많이 쓴 메모리를 재서 메모리 limits를 먼저 정한다.
2. 축출되면 안 되는 서비스는 메모리 requests도 그 사용량에 맞춘다.
3. CPU limits는 느려져도 되는 정도를 보고 정하고, 스레드를 여러 개 만드는 서비스는 스레드 수도 맞춘다.
4. 함께 배포할 서비스의 새 파드까지 더해 네 항목이 모두 쿼터 안에 드는지 본다.
5. 넘는다면 값을 줄여 느려지는 것, 쿼터를 늘리는 것, 잠시 멈추고 교체하는 것 가운데 하나를 고른다.

다음 글 [프로브와 롤링 업데이트 설정하기](/posts/eks-4-probe-rolling-update/)에서는 파드가 겹치는 동안 요청이 끊기지 않게 교체하는 설정을 다룬다.
