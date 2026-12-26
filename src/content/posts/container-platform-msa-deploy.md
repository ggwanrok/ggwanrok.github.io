---
title: "Container Platform에 MSA Application 배포하기"
date: 2025-11-27T22:08:29.799+09:00
series: cloud-native
description: "ConfigMap, 레파지토리, 파이프라인을 준비해 네 개의 마이크로서비스를 K-PaaS에 배포하기."
---

앞선 시간까지 어플리케이션 하나에 대한 ci/cd 배포 실습을 진행해보았다.

## MSA 구성 배포

![사용자가 msa-sample-ui에 접속하면 msa-sample-gateway를 거쳐 msa-sample-api와 msa-sample-sd-api로 요청이 나뉘는 구조](./images/container-platform-msa-deploy-1.svg)

MSA 어플리케이션에서는 어떤 식으로 작업해야할지 알아보자.

> 각 서비스의 역할은 다음과 같다.
- msa-sample-ui : 화면을 보여 주는 서비스
- msa-sample-gateway : api 서버 앞단에서 여러 api 서버들의 end-point를 단일화하여 라우팅, 로드밸런싱 등의 역할을 하는 게이트웨이
- msa-sample-api : 메인 화면에 들어갈 정보를 주는 api
- msa-sample-sd-api : side 화면에 들어갈 정보를 주는 api

이번에도 물론 openbao unseal 작업은 선행되어야 작업할 수 있다.

> 실습 작업 : https://github.com/K-PaaS/msa-sample

### 환경변수 배포

실습 저장소의 `resource/configmap.yml`에는 각 서비스의 주소가 환경변수로 정리되어 있다.

```yaml
apiVersion: v1
kind: ConfigMap
metadata:
  name: kpaas-msa-configmap
  namespace: default
data:
  MSA_API_URL: http://{K8S_MASTER_NODE_IP}:30010
  MSA_SD_API_URL: http://{K8S_MASTER_NODE_IP}:30014
  MSA_UI_URL: http://{K8S_MASTER_NODE_IP}:30011
  MSA_GATEWAY_URL: http://{K8S_MASTER_NODE_IP}:30012
```

`{K8S_MASTER_NODE_IP}`는 마스터 노드의 IP로 바꿔서 사용한다. 컨피그맵 정보를 포털을 통해서 등록해준다.

![포털의 Configs, ConfigMaps 화면에서 Create를 눌러 네임스페이스를 default로 두고 ConfigMap YAML을 입력한 창](./images/container-platform-msa-deploy-2.png)

![default 네임스페이스의 ConfigMap 목록에 kpaas-msa-configmap이 등록된 화면](./images/container-platform-msa-deploy-3.png)

### 레파지토리 생성

사용할 마이크로 서비스 어플리케이션의 각 프로젝트들을 담을 수 있도록 레포지토리를 만들어주자.

| 프로젝트 | git 주소 |
|---|---|
| msa-sample-api | https://github.com/K-PaaS/msa-sample-api.git |
| msa-sample-sd-api | https://github.com/K-PaaS/msa-sample-sd-api.git |
| msa-sample-ui | https://github.com/K-PaaS/msa-sample-ui.git |
| msa-sample-gateway | https://github.com/K-PaaS/msa-sample-gateway.git |

- $ git clone --mirror {위의 git 주소} 명령을 통해서, 내 클러스터에서 배포할 어플리케이션들을 내려받는다.

- 만들어진 레포지토리의 주소를 알아둔다.

  1. 형상관리 화면의 레파지토리 목록에서 만들어 둔 레파지토리(예: `msa-sample-sd-api`)를 누른다.
  2. 레파지토리 상세보기의 파일(file) 탭에서 `레파지토리 클론`을 연다.
  3. `http://<공인 IP>:30092/`로 시작하는 주소가 나오면 `복사`를 누른다.

- $ git push --mirror {만들어진 레포지토리의 주소} 명령을 통해서, 해당 레포지토리에 사용할 어플리케이션을 푸시한다.
> 이를 통해서 사용할 어플리케이션을 scm에 푸시까지 진행해준 상태이다.

### 파이프라인 설정

이후 작업은 이전 시간에 진행했던 단일 프로젝트 작업을 병렬적으로 작업해주면 된다.

> 알아둘 점.
- 앞서 portal에 등록해둔 configMap 정보는 여기서 활용한다.
- 사용하는 yaml 파일의 **envFrom** 필드를 통해서 세팅된 환경변수를 이용한다.
- 형상관리 정보를 입력할 때, 포털에 등록해둔 레파지토리의 id/pw 정보를 입력한다.

![msa-sample-pipeline에 UI, GATEWAY, SD-API, API마다 Build job과 Deployment job이 하나씩, 모두 8개 등록된 화면](./images/container-platform-msa-deploy-4.png)

모두 실행해준다면, `{K8S_MASTER_NODE_IP}:30011/hello`로 접속했을 때 K-PaaS 소개 화면이 나온다. 화면의 각 부분은 서로 다른 서비스가 준 정보로 채워진다.

| 화면 위치 | 보이는 내용 | 정보를 주는 서비스 |
|---|---|---|
| 메인 | What is K-PaaS?, Background and Purpose 카드의 설명글 | msa-sample-api |
| side | Project, Tags 카드의 Container Platform, Application Platform | msa-sample-sd-api |
| 그 밖 | 맨 위 제목(K-PaaS, Welcome to K-PaaS), Project under progress 카드 | msa-sample-ui |

완성이다.

### 알아두기

k-paas 설치할 때, 보안상의 이유로 플랫폼에서 제공되는 네임스페이스만 예외처리하고 나머지에 대해서는 네트워크 격리 정책을 적용해두었기에 실습할 때, 오류가 발생할 수 있다.
> cp-cluster-vars 파일에서
INSTALL_KYVERNO 값을 Y로 두었기 때문.

> 그리고 현재 주어진 순서대로 실습을 진행했을 때, 정상적으로 배포가 안되는 것을 확인할 수 있을텐데,
파이프라인이 만드는 도커파일은 `openjdk:8-jdk-alpine`을 베이스 이미지로 쓰는데, 도커 허브에서 이 태그를 더 받을 수 없기 때문에 안된다는 것을 인지하자. `openjdk` 공식 이미지는 지원이 끝났고, 2026년 12월 26일에 조회하면 8, 11, 17, 21 태그가 없다.
- 대체 이미지를 사용한 빌드를 진행해야 한다. Java 8과 Alpine을 그대로 유지하려면 도커파일의 첫 줄을 `FROM eclipse-temurin:8-jdk-alpine`으로 바꾼다.
