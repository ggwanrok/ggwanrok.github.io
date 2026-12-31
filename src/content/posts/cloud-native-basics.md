---
title: "클라우드 네이티브 이해하기"
date: 2026-08-23T01:38:36.082+09:00
series: cloud-native
description: "Application을 Cloud에 그대로 옮기는 것과 Cloud Native의 차이, MSA, Container, DevOps, CI/CD가 맡는 문제와 관계 정리하기."
---

기존에 사용하던 Application을 AWS EC2 같은 Cloud VM에 그대로 올리면 서버는 빨리 만들 수 있다. 하지만 배포는 여전히 사람이 해야 하고, 일부 기능에만 트래픽이 몰려도 Application 전체를 늘려야 할 수 있다. 그대로 올리기만 해서는 **Cloud Native Application**이 되지 않는다.

[클라우드 서비스 이해하기](/posts/cloud-services/)에서는 IaaS, PaaS, SaaS처럼 Cloud Service를 제공받는 형태를 다뤘다. 이 글에서는 그 Cloud를 잘 활용하려면 Application을 어떻게 만들고 운영해야 하는지를 다룬다. Cloud Native의 개념과 필요한 이유를 먼저 보고, 이를 이루는 MSA, Container, DevOps, CI/CD를 차례로 설명한다.

## Cloud와 Cloud Native

### 실행하는 곳과 만드는 방법의 차이

Cloud는 컴퓨팅, 스토리지, 네트워크와 같은 IT 자원을 필요할 때 서비스 형태로 사용할 수 있도록 만들어준다. 예를 들어 기존 On-Premise 서버에서 실행하던 Application을 Database, File과 함께 구조의 변화 없이 그대로 EC2에 옮겼다고 하자.

Cloud 환경을 사용하고 있지만 Application의 구조나 배포, 운영 방식은 기존과 크게 달라지지 않았다. Cloud와 Cloud Native의 차이는 다음과 같다.

```text
Cloud
→ Application을 "어디에서 실행할 것인가"

Cloud Native
→ Cloud 환경을 잘 활용할 수 있도록
   Application을 "어떻게 만들고 운영할 것인가"
```

Cloud에서는 필요에 따라 컴퓨팅 자원을 추가하거나 제거할 수 있고, 새로운 서버를 비교적 빠르게 생성할 수 있다. 하지만 Application이 하나의 거대한 구조로 강하게 결합되어 있고 배포나 운영 과정도 모두 수동이라면 이런 이점을 제대로 활용하기 어렵다. 그래서 **Cloud Native**에서는 Application의 구조와 운영 방식도 유연하게 바꾼다.

### Cloud Native Application의 개념

**Cloud Native Application**이란 Cloud가 제공하는 **확장성, 탄력성, 자동화 등의 특성을 적극적으로 활용할 수 있도록 설계되고 개발·배포·운영되는 Application**이다. Application의 설계와 실행 환경, 배포 방법, 운영 방법 전체를 Cloud 환경에 적합하게 구성한다.

CNCF의 [Cloud Native 정의 v1.1](https://github.com/cncf/toc/blob/main/DEFINITION.md)(2024년 2월)을 정리하면 다음과 같다. CNCF(Cloud Native Computing Foundation)는 Kubernetes를 비롯한 Cloud Native 생태계의 여러 오픈소스 프로젝트를 지원하고 관리하는 재단이다.

* 퍼블릭, 프라이빗, 하이브리드 클라우드와 같은 환경에서 확장성 있는 Application을 만들고 운영할 수 있다.
* Container, Service Mesh, Multi-Tenancy, Microservice, Immutable Infrastructure, Serverless, Declarative API 등이 대표적인 접근 방식에 해당한다.
* 안전하고, 회복성과 지속 가능성이 있고, 관리 및 관찰이 용이하며, 서로 잘 연동되는 느슨하게 결합된 시스템을 지향한다.
* 강력한 자동화를 통해 적은 운영 부담으로도 빈번하고 예측 가능한 변경을 수행할 수 있도록 한다.

K-PaaS 역시 이러한 Cloud Native 생태계의 여러 기술과 오픈소스를 활용하여 구성된다.

## Cloud Native가 필요한 이유

기존의 Application 개발과 운영 환경은 비교적 **고정된 서버 환경**을 기준으로 구성되는 경우가 많았다. 새로운 버전을 배포하거나 트래픽이 증가하면 사람이 서버를 준비하고, OS와 Runtime을 구성하고, 프로그램을 설치하고, 설정을 변경하는 과정이 추가적으로 필요했다.

Cloud에서는 자원을 필요한 만큼 늘리거나 줄이고, 장애가 발생하면 다른 실행 환경으로 교체할 수 있다. 이를 활용하려면 Application도 다음과 같은 구조와 운영 방식을 가질 필요가 있다.

* 필요한 부분을 독립적으로 변경한다.
* 동일한 실행 환경을 빠르게 만들어낸다.
* 변경된 코드를 지속적으로 검증하고 배포한다.
* 트래픽 증가나 장애 상황에 유연하게 대응한다.

전통적인 Application과 항목별로 비교하면 다음과 같다.

| 구분 | 전통적인 Application | Cloud Native Application |
|---|---|---|
| 핵심 | 장기적, 안정성 | 민첩성(speed to market) |
| 개발 방법 | 폭포수형 개발 방법 | 애자일 개발 방법 |
| 팀 구성 | 역할에 따른 별도 팀 구성 (개발팀, 운영팀, QA팀, 보안팀 등) | DevOps 방식 운영 (개발-운영 간의 협업 프로세스 자동화) |
| 배포 주기 | 길고 간헐적인 배포 | 짧고 지속적인 배포(CI/CD) |
| Application 아키텍처 | 강한 결합 | 느슨한 결합 |
| | 단일(Monolithic) | 분산(Microservice) / API 기반 통신 |
| 인프라스트럭처 | 서버 중심 | Container 중심 |
| | 온프레미스 환경 기준 설계 | 온프레미스 & 클라우드 환경 기준 설계 |
| | OS 종속 | OS 배포판과 설치 환경에 대한 종속 완화 |
| | 수직 확장(스케일 업) | 수평 확장(스케일 아웃) |
| | 최대 용량으로 사전 프로비저닝 | 수요에 따른 용량 자동 조정 |

## Cloud Native Application의 특징

Cloud Native Application의 특징을 기존 방식의 어려움과 나란히 놓으면 다음과 같다.

| 특징 | Cloud Native Application | 기존 방식의 어려움 |
|---|---|---|
| 민첩성 | 기능을 작은 단위로 변경하고 빠르게 배포할 수 있다. | 배포/테스트 지연 |
| 이식성 | 표준화된 실행 환경(Container)을 활용해 다양한 인프라에서 실행하기 쉬워진다. | 프로그램 재설치 |
| 확장성 | 정책을 정해 두고, 트래픽이나 상황에 따라 필요한 서비스의 실행 단위를 유연하게 확장할 수 있다. | 시스템 폭주 |
| 표준성 | 소스, OS, DB 등을 플랫폼으로 표준화한다. | 복잡한 환경 |
| 협력성 | 서로 소통하는 조직(Agile)을 지향하고, 서비스가 작은 책임 단위로 분리되면서 여러 팀이 병렬적으로 개발하기 쉬워진다. | 소통 어려움 |
| 경제성 | 부하가 큰 서비스만 골라 확장할 수 있어 자원 비용을 줄이기 쉽다. | 높은 비용 |
| 회복성 | 일부 구성 요소의 장애가 전체 서비스 장애로 확대되지 않도록 설계할 수 있다. | - |
| 자동화 | 빌드, 테스트, 배포, 확장 등의 운영 과정을 자동화하기 좋다. | - |

### 서비스 단위 확장

특정 업무의 트래픽이 갑자기 증가하면 두 구조는 다음과 같이 확장한다.

![서비스 B의 트래픽이 늘 때 전통적인 구조는 서버 전체를 늘리고 클라우드 네이티브 구조는 서비스 B의 Container만 늘리는 모습](./images/cloud-native-basics-1.svg)

기존의 거대한 Application에서는 일부 기능의 부하가 증가하더라도 Application 전체를 확장해야 할 수 있다. 클라우드 네이티브 구조에서는 기능과 실행 단위가 분리되어 있어, 트래픽이 증가한 서비스의 Container만 유연하게 확장하고 축소한다.

### 운영에서 얻는 효과

Container 단위로 실행하고 관리하면 다음과 같은 효과를 얻는다.

| 효과 | 내용 |
|---|---|
| On Demand Delivery | 필요한 컴퓨팅 자원을 즉시 제공받는다. |
| Consistency & Continuous | 이미지 기반으로 구성해 배포가 효율적이고, Dev, Test, Production 환경을 일관되게 유지한다. |
| Rolling Update | 업그레이드나 패치를 할 때 다운타임을 없애거나 최소화한다. |
| Self Recovery | 비정상 Application을 재기동하고, 노드에 장애가 발생하면 정상 노드로 자동 재배치한다. |
| Application Scaling | VM 단위가 아니라 Application 단위로 오토스케일링한다. |
| Portable | Bare Metal, Private, Public을 오가며 멀티/하이브리드 클라우드 기반으로 Application과 서비스를 운영한다. |

## Cloud Native의 핵심 요소

Cloud Native를 구현하는 방법은 하나로 정해져 있지 않다. 대표적으로 다음과 같은 아키텍처와 기술, 개발 문화가 함께 활용된다.

| 요소 | 맡는 일 | 기대하는 효과 |
|---|---|---|
| MSA | Application을 독립적인 변경·배포 단위로 분리 | 서비스 안정성과 스케일링 용이성 개선 |
| Container | Application의 실행 환경을 표준화된 단위로 패키징 | IT 이식성과 유연성 확보 |
| DevOps | 개발과 운영이 빠르게 협업하고 피드백하며 Application의 전체 생명주기를 관리 | App 서비스의 개선 속도 증가 |
| CI/CD | 변경된 코드를 지속적으로 빌드·검증·배포 | 개발-운영 간 업무 속도 증가 |

네 가지 요소는 다음과 같이 이어진다.

![Cloud에서 Cloud Native로, 다시 MSA, Container, DevOps와 CI/CD를 거쳐 빠른 개발, 배포, 확장, 복구로 이어지는 관계](./images/cloud-native-basics-13.svg)

## MSA (Micro Service Architecture)

MSA는 하나의 거대한 Application을 **독립적으로 개발하고 배포할 수 있는 작은 서비스 단위**로 분리하는 아키텍처이다.

> MSA는 Cloud Native를 구현하기 좋은 대표적인 아키텍처 중 하나이며, 모든 Cloud Native Application이 반드시 MSA 구조를 가져야 하는 것은 아니다.

각 Microservice는 자신이 담당하는 기능을 독립적으로 수행하고, 다른 서비스와는 API 등을 통해 통신한다.

### 모놀리식과 마이크로서비스의 구조

기존의 Monolithic Application이 여러 기능을 하나의 거대한 Application 안에 구성한다면, MSA에서는 기능을 각각의 서비스 단위로 분리한다.

![모놀리식은 UI, Business Logic, Data Access Layer, Database가 한 줄로 이어지고 마이크로서비스는 API Gateway 뒤에서 여러 서비스로 나뉘는 구조 비교](./images/cloud-native-basics-2.svg)

하나의 기능을 구현하는 데에도 여러 서비스를 조합한다. 예를 들어 주문하기는 사용자 정보 조회, 상품 정보 조회, 신규 주문 생성을 REST API 등으로 호출해서 처리한다.

![쇼핑몰 웹이 REST API로 사용자 관리, 상품 관리, 주문 관리 서비스를 호출하고 각 서비스가 자기 데이터베이스를 쓰는 구조](./images/cloud-native-basics-3.svg)

각 서비스는 독립적인 역할을 수행하는 하나의 컴포넌트로 구성된다. 데이터 역시 서비스 간 결합도를 낮추기 위해 가능한 한 각 서비스의 책임에 맞게 분리하여 관리한다.

### MSA의 장점

MSA에서는 각 서비스가 비교적 독립적인 개발·배포 단위가 된다. 따라서 여러 팀이나 개발자가 서로 다른 서비스를 병렬적으로 개발할 수 있고, 특정 기능에 변경이 발생했을 때 전체 Application을 함께 변경하지 않아도 되는 장점이 있다. 또한 특정 서비스에만 트래픽이 증가한다면 해당 서비스만 별도로 확장하는 구조 역시 가능해진다. 그 밖에 다음과 같은 장점도 기대할 수 있다.

* 빠르고 유연한 조직문화에 기여한다.
* 출시 시간이 단축된다.
* 복구 능력이 뛰어나다.
* 개발자 생산성이 높아진다.
* 서비스마다 언어(C, Java 등)와 DB를 다르게 고를 수 있어 신기술을 받아들이기 쉽다.

### MSA의 단점

반대로 하나의 프로세스 내부에서 처리되던 기능들이 여러 서비스로 분리되면서 새로운 복잡성도 발생한다. 서비스 간 네트워크 통신, 장애 전파, 분산 데이터 관리, 트랜잭션 처리, 로그 및 모니터링, 서비스 배포 및 버전 관리 등을 추가적으로 고려해야 한다. 그 결과 다음과 같은 어려움이 따라온다.

* 개발과 운영의 복잡성이 증가한다.
* 통합 테스트와 디버깅이 어려워진다.
* 배포와 운영을 위한 자동화가 필요하다.
* 서비스 사이에 중복(Duplication)이 생긴다.

그래서 서비스는 독립적인 변경·배포 필요성이나 조직 구조, 도메인 경계 등을 고려하여 적절한 단위로 분리한다.

### MSA 도입 시 검토사항

장점과 단점을 함께 놓고 다음 항목을 확인한다.

* 마이크로서비스를 요구할 만큼 시스템 복잡도가 높은가?
* 여러 가지 기술을 적용할 생각이 있는가?
* 비즈니스의 변화가 많은가?
* 특정 기능 혹은 특정 시간에 트래픽이 몰리는가?
* DevOps 문화와 기술을 받아들일 조직 문화가 구성되어 있는가?
* 데이터 관리 방법에 대한 대안을 생각해 두었는가?
* 도입할 경우 비용을 얼마나 절감할 수 있는가?
* 개발과 운영을 동시에 요구할 만큼 인프라가 준비되어 있는가?

## Container

MSA로 Application을 여러 서비스로 분리하면 서비스마다 필요한 실행 환경이 다를 수 있다.

```text
User Service
→ Java 21

Order Service
→ Java 17

AI Service
→ Python

Frontend
→ Nginx
```

각 서버마다 Runtime과 Library를 직접 설치하고 설정한다면 서비스가 많아질수록 환경 관리가 복잡해진다. Container는 **Application과 실행에 필요한 환경을 하나의 표준화된 단위로 패키징**하여 이러한 문제를 줄여준다.

### Container와 Container Image

Container는 운영체제 수준의 가상화 위에서 Application을 독립적으로 실행하는 단위이고, 실행에 필요한 파일(소스코드, 라이브러리 등)을 모은 패키지가 Container Image다.

![H/W, Host OS, Container Runtime 위에서 App과 Bins/Lib를 묶은 Container 세 개가 실행되는 구조](./images/cloud-native-basics-4.svg)

* Cloud Native 소프트웨어의 가장 작은 단위로 본다.
* 서버에 바로 배포할 수 있을 뿐 아니라 가상머신 위에도 배포할 수 있다.
* 실행 중인 Container는 운영체제가 관리하는 Process이고, 사용할 리소스와 기능에 제약을 둘 수 있다.

> 그림의 Host OS에 Windows와 Mac도 있지만 Linux Container에는 Linux Kernel이 필요하다. 그래서 Windows와 macOS에서는 Docker Desktop이 Linux VM을 띄우고 그 안에서 Container를 실행한다.

[클라우드 서비스 이해하기](/posts/cloud-services/)의 IaaS 부분에서 살펴봤듯 Container는 VM처럼 실행 단위마다 별도의 Guest Kernel을 가지지 않는다. Host의 Kernel을 공유하면서 Container Image에 담긴 Runtime, Library, Binary, Application Code로 Application을 실행한다. VM과의 자세한 비교는 [Container와 Docker 이해하기](/posts/container-docker/)에서 다룬다.

### 베어메탈, 서버 가상화와 비교

Container는 Application을 빠르게 배포하고 실행하기 위해 등장했다. 베어메탈, 서버 가상화와 비교하면 다음과 같다.

![베어메탈은 Host OS 하나를 함께 쓰고, 서버 가상화는 가상서버마다 Guest OS를 두고, Container 가상화는 Host OS 위에서 Container별로 격리하는 구조 비교](./images/cloud-native-basics-5.svg)

| 구분 | 자원 사용 방식 | OS 환경 | 관련 서비스 |
|---|---|---|---|
| 베어메탈 | 물리서버 전체를 사용 | 하나의 OS 환경 | |
| 서버 가상화 | 물리서버 자원(CPU, 메모리 등)을 나누어 논리적인 가상서버를 생성 | 복수의 OS 환경 | IaaS (Infrastructure as a Service) |
| Container 가상화 | 물리서버 자원(CPU, 메모리 등)을 나누어 논리적인 Container를 생성 | 하나의 OS 환경에 복수의 실행 환경 | CaaS, PaaS, FaaS |

VM보다 상대적으로 가볍고 빠르게 생성·종료할 수 있기 때문에, 필요할 때 생성해서 실행하고 필요 없으면 제거하는 Cloud의 동적인 운영 환경과 잘 어울린다. 또한 동일한 Container Image를 사용하면 개발, 테스트, 운영 환경에서 Application 실행 환경을 보다 일관되게 유지할 수 있다.

### Container Orchestration

Container가 몇 개 정도라면 직접 관리할 수도 있다. 하지만 서비스 규모가 커져 Container가 수십, 수백 개가 되면 Container 생성과 배포, 장애 복구, 개수 확장, Network 연결, Version Update 등을 사람이 직접 관리하기 어렵다.

이러한 Container의 **프로비저닝, 배포, 네트워킹, 확장, 가용성 및 생명주기 관리 등을 자동화하는 것**을 **Container Orchestration**이라고 한다. 대표적인 Platform이 **Kubernetes**이고, Docker Swarm이나 Apache Mesos(2025년 8월 은퇴)와 같은 기술 역시 이 영역에서 사용되어 왔다.

![DevOps 팀이 설정 파일을 만들어 오케스트레이션 플랫폼에 전달하면 스케줄, 호스트 구별, 배포, 라이프사이클 관리가 반복되는 흐름](./images/cloud-native-basics-6.svg)

사용자가 원하는 상태를 정의해 배포하면, Orchestrator가 실제 상태를 그에 맞게 관리한다.

## DevOps

DevOps는 Development와 Operations의 합성어로, **개발(Development)과 운영(Operations)이 분리되어 일하던 경계를 줄이고, 하나의 서비스 생명주기를 함께 책임지기 위한 문화와 업무 방식**이다. 개발과 운영 프로세스를 통합하고 자동화해서 서비스를 신속하게 제공하도록 돕는 프로세스, 도구, 조직문화를 모두 포함한다.

![Dev의 Plan, Code, Build, Test와 Ops의 Release, Deploy, Operate, Monitor가 이어지고 Monitor 다음에 다시 Plan으로 돌아가는 DevOps 순환](./images/cloud-native-basics-7.svg)

### DevOps의 등장 배경

전통적인 개발 환경에서는 개발과 운영의 역할이 명확하게 분리되어, 개발팀이 개발과 테스트를 마친 결과물을 운영팀에 전달하면 운영팀이 배포하는 경우가 많았다.

개발 방법도 폭포수 대신 애자일을 쓰는 곳이 늘었다. 두 방법론은 결과물을 내놓는 시점과 횟수가 다르다.

![폭포수는 기획부터 테스트까지 순서대로 끝낸 뒤 한 번 출시하고, 애자일은 프로토타입으로 먼저 출시한 뒤 개선과 업그레이드를 반복하는 흐름 비교](./images/cloud-native-basics-8.svg)

| 구분 | 폭포수 방법론 | 애자일 방법론 |
|---|---|---|
| 단계 | Analysis, Design, Implementation, Testing, Maintenance | Plan, Design, Develop, Test, Deploy, Review, Launch |
| 기획 | 전체 개발 범위와 요건을 정의한다. | 개략적인 범위와 요건을 정의한다. |
| 진행 | 전체 개발 요건을 반영해 설계, 개발, 테스트를 순차적으로 진행한다. | 핵심 기능 중심으로 설계하고 프로토타입을 검증한 뒤 빠르게 출시한다. |
| 결과물 | 마지막에 최종 결과물이 나온다. | 피드백을 반영하며 점진적으로 개발하고 지속적으로 개선한다. |
| 특징 | 기획 단계에 시간이 많이 든다. 초기 요구사항이 불명확하거나 자주 바뀌면 대응하기 어렵다. 정형화된 절차와 방법론을 적용해 산출물이 많다. | 과도한 기획을 지양한다. 핵심 기능에 집중해 빠른 출시를 목표로 한다. 고객 가치가 높은 기능부터 반복적으로 개선한다. |

Agile 방식이 확산되면서 개발 측면에서는 작게 개발하고 빠르게 확인해서 피드백을 받아 다시 개선하는 짧은 개발 주기가 중요해졌다. 하지만 개발 속도만 빨라지고 빌드, 테스트, 배포, 운영 과정이 그대로라면 **운영 단계가 새로운 병목**이 되고 전체 서비스의 개선 속도도 느려진다. 그래서 개발과 운영이 더 긴밀하게 협업하고, 개발, 테스트, 배포, 운영, 모니터링, 피드백을 하나의 반복되는 흐름으로 연결하는 **DevOps 문화**가 중요해졌다.

Container나 CI/CD와 같은 기술은 DevOps 자체가 아니라, 이러한 빠른 반복과 자동화를 구현하는 수단이다.

### 단계별 도구와 조직

단계마다 쓰는 도구와 참여하는 조직은 예를 들어 다음과 같다. 도구와 심의위원회 같은 조직은 회사마다 다르다. 릴리즈는 개발 단계와 운영 단계에 걸쳐 있고, 빌드부터 배포까지가 CI/CD 영역이다.

| 프로세스 | 구분 | 도구(툴체인) | 조직 |
|---|---|---|---|
| 계획 | Dev | Jira Software | 기획 담당, 사용자(요청자) |
| 개발(코딩) | Dev | Confluence, Git | 개발자, 변경관리 담당 |
| 빌드 | Dev | Maven, Gradle | 개발자, 변경관리 담당 |
| 테스트 | Dev | JUnit | 테스트 담당, 사용자(요청자) |
| 릴리즈 | Dev / Ops | Jenkins | 개발자, 변경심의위원회 |
| 배포 | Ops | Docker, Jenkins | 개발자, 변경심의위원회 |
| 운영 | Ops | Kubernetes, Mantis | 운영자, 작업심의위원회 |
| 모니터링 | Ops | Splunk, Nagios | 운영자, 작업심의위원회 |

### DevOps의 효과

DevOps를 도입하면 다음과 같은 효과를 기대할 수 있다.

| 효과 | 내용 |
|---|---|
| 속도와 신속한 제공 | 작은 변경을 자주 릴리즈할 수 있어, 시장의 요구가 바뀌어도 제품을 빨리 고쳐 내놓는다. |
| 안정성 | 변경할 때마다 CI/CD로 빌드와 테스트를 거치므로, Application이나 인프라를 바꿔도 품질을 유지하기 쉽다. |
| 확장과 보안 | 인프라와 개발 프로세스를 자동화해 규모가 커져도 같은 방식으로 관리한다. 보안 정책과 구성도 자동으로 점검해, 빠르게 배포하면서 규정을 지킨다. |
| 협업 강화 | 개발자와 운영 부서가 책임과 업무 절차를 나눠 가져, 결과물을 넘겨주고 기다리는 일이 줄어든다. |

자료: [AWS, DevOps란 무엇인가요?](https://aws.amazon.com/ko/devops/what-is-devops/)의 이점 항목을 정리

DevOps가 제대로 자리 잡으면 개발한 기능을 운영 환경까지 전달하는 시간이 줄어들고, 실제 서비스의 상태를 빠르게 확인하여 다시 개발에 반영할 수 있다.

## CI/CD

코드 수정, Build, Test, Deploy를 매번 사람이 직접 실행한다면 DevOps가 지향하는 빠른 반복은 어렵다. 이 과정을 자동화하기 위한 대표적인 방법이 **CI/CD**이다.

### CI, Continuous Delivery, Continuous Deployment

CI와 두 가지 CD는 다음과 같이 이어진다.

![Build, Test, Merge로 이루어진 CI 다음에 리포지토리로 자동 릴리스하는 Continuous Delivery와 운영 환경으로 자동 배포하는 Continuous Deployment가 이어지는 흐름](./images/cloud-native-basics-11.svg)

**CI(Continuous Integration)** 는 여러 개발자의 변경 사항을 지속적으로 하나의 코드베이스에 통합하고, 합칠 때마다 Build와 Test를 자동으로 수행하여 문제가 발생했는지 빠르게 확인하는 것을 의미한다. 검증한 변경 사항은 공유 리포지토리에 병합한다.

CD는 일반적으로 **Continuous Delivery** 또는 **Continuous Deployment**를 의미한다. 둘은 어디까지 자동으로 하는지가 다르다.

| 구분 | 자동화하는 범위 | 운영 환경 배포 |
|---|---|---|
| Continuous Delivery | 검증된 결과물이 GitHub 또는 Container 레지스트리 같은 리포지토리에 자동으로 업로드되어, 언제든 운영 환경에 배포될 수 있는 상태까지 준비한다. | 사람이 결정한다 |
| Continuous Deployment | 검증을 통과한 변경 사항을 고객이 사용할 수 있는 운영 환경까지 배포한다. | 자동으로 진행한다 |

### CI/CD Pipeline

CI/CD Pipeline은 코드 변경을 빌드하고 테스트해서 배포하기까지의 단계를 하나로 이어 자동으로 실행하는 것이다. DevOps나 SRE 방식으로 일하는 팀이 변경 사항을 더 짧은 주기로 고객에게 제공할 때 쓰고, 단계마다 결과를 모니터링해 문제를 일찍 찾는다.

CI Pipeline은 빌드, 테스트, 통합 과정을 자동화하고, CD Pipeline은 테스트/검증계로 전달하고 운영계로 배포하는 과정을 자동화한다. 단계마다 하는 일은 다음과 같다.

| 단계 | 파이프라인 | 하는 일 |
|---|---|---|
| 코딩 | | 개발자가 형상관리 시스템에 소스코드를 통합하고 저장(Commit)한다. |
| 빌드 | CI | 형상관리 시스템에서 소스코드를 가져와 빌드를 수행한다. |
| 테스트 | CI | 정적 분석 도구, 테스트 도구 등을 이용해 테스트를 수행한다. |
| 릴리즈 | CD | 빌드된 소스코드를 릴리즈 버전(Container 이미지 등)으로 패키징한다. |
| 배포 | CD | 패키징된 릴리즈 버전을 개발 환경과 운영 환경에 배포한다. |
| Container | | 배포한 Application이 Container로 실행된다. |

각 단계에서 문제가 발생하면 이후 배포를 중단하도록 구성할 수 있어 빠른 피드백과 배포 안정성을 함께 확보할 수 있다. 서로 독립적인 작업은 병렬로 수행하여 Pipeline의 전체 실행 시간을 줄일 수도 있다.

### Pipeline의 검증 단계

빌드와 테스트, 배포를 검증하는 단계로 더 나누면 다음과 같다.

![Code와 Commit 다음에 CI Pipeline의 Build, Unit Test, Integration Test와 CD Pipeline의 Review, Staging, Production이 이어지는 파이프라인](./images/cloud-native-basics-10.svg)

| 구분 | 단계 | 하는 일 |
|---|---|---|
| CI | Build | 소스 코드를 실행 가능한 형태로 변환한다. Application이 문제없이 빌드되는지 확인한다. |
| CI | Unit Test | 소프트웨어의 개별 모듈(메서드 등)이 원하는 동작을 수행하는지 확인한다. 낮은 수준의 버그를 빠르게 발견하고, 코드 변경으로 기존 기능이 깨지지 않았는지 검증한다. |
| CI | Integration Test | 여러 모듈이 통합되어 올바르게 동작하는지 테스트해 모듈 간 인터페이스와 데이터 흐름의 결함을 발견한다. 서비스 간 API 호출, 데이터베이스나 외부 서비스와의 상호작용을 확인한다. |
| CD | Review | 변경 사항을 브랜치나 Merge Request마다 만든 임시 환경에 배포해 실제로 동작하는 모습을 확인한다. 동료나 QA 팀의 피드백을 받아 개선점을 파악한다. |
| CD | Staging | 실제 프로덕션 환경과 동일하거나 유사한 환경에서 Application을 테스트한다. 실제 사용자 또는 QA 팀이 기대한 대로 동작하는지 전체 시스템을 확인한다. |
| CD | Production | 최종 결과물을 운영 환경에 배포해 사용자에게 제공한다. 블루그린 배포, 롤링 업데이트 등을 통해 새 버전으로 바꾼다. |

단계의 순서는 구성에 따라 다르다. 다음은 단위 테스트를 빌드보다 먼저 두는 예다.

![코드, 단위 테스트, 빌드가 반복되는 CI를 거쳐 배포용 코드가 나오고 QA 테스트, 배포 준비, 배포로 이어지는 CD 흐름](./images/cloud-native-basics-9.svg)

### PaaS 기반 CI/CD 흐름

PaaS 기반에서 CI/CD를 자동화하면 다음과 같은 흐름이 된다.

![개발자가 GitLab에 올린 소스를 Jenkins가 빌드해 이미지는 Harbor에, 배포.yaml은 GitLab에 저장하고, Argo CD가 배포.yaml을 읽어 Dev/Stage와 Prod 클러스터에 배포하면 클러스터가 Harbor에서 이미지를 받는 흐름](./images/cloud-native-basics-12.svg)

1. 형상관리: 개발자가 개발 코드를 GitLab(SCM)에 올린다.
2. 빌드: GitLab이 Jenkins Job 수행을 요청하면 Jenkins가 소스를 Pull 받아 빌드와 단위 테스트를 한다. 이때 Nexus를 함께 사용한다.
3. 이미지 저장: Jenkins가 이미지를 만들어 Harbor에 저장하고, 새 이미지 태그를 적은 배포.yaml 파일을 생성해 Git 저장소에 올린다.
4. 배포: Jenkins가 변경을 Hook으로 알리면 Argo CD가 Git 저장소의 배포.yaml을 읽어 배포를 자동으로 수행한다.
5. 배포_dev.yaml로 Dev/Stage의 Cluster에 Pod를 배포한다.
6. 배포_prod.yaml로 Prod의 Cluster에 Pod를 배포한다.

> Argo CD는 Git에 정의된 상태를 Cluster에 반영한다. 이미지는 Pod가 뜰 때 각 Node의 kubelet이 Harbor에서 내려받는다.

### CI/CD와 DevOps의 관계

DevOps는 개발과 운영이 함께 서비스의 전체 생명주기를 관리하는 문화와 방식이고, CI/CD는 DevOps가 지향하는 빠른 협업과 Feedback Loop를 위해 Build, Test, Deploy 등의 반복 작업을 자동화하는 방법이다.

CI/CD 외에도 Infrastructure as Code, Monitoring, Logging, Observability, Container, Orchestration 등 여러 기술과 운영 방식이 DevOps 환경에서 함께 활용될 수 있다. CI/CD를 직접 구성하는 과정은 [GitHub Actions와 GHCR 자동 배포](/posts/cicd-3-github-actions/)에서 다룬다.

## 정리

네 가지를 한꺼번에 갖출 필요는 없다. 그대로 옮긴 Application이 어디에서 막히는지 보고 먼저 도입할 것을 정한다.

| 막히는 곳 | 먼저 볼 것 |
|---|---|
| 서버마다 실행 환경이 달라 설치와 설정을 되풀이한다 | Container |
| 코드를 고칠 때마다 사람이 빌드하고 배포한다 | CI/CD |
| 개발은 끝났는데 운영에 반영되기까지 오래 기다린다 | DevOps |
| 한 기능만 자주 바뀌거나 그 기능에만 트래픽이 몰린다 | MSA |

MSA는 배포할 대상을 늘리므로 Container와 CI/CD를 갖춘 뒤에 검토한다.

다음 글 [Container와 Docker 이해하기](/posts/container-docker/)에서는 Container가 VM보다 가벼운 이유와 Image를 만들고 실행하는 방법을 다룬다.
