---
title: "Transformer"
date: 2026-07-22T21:49:53.205+09:00
series: ai
description: "문장 전체를 한 번에 보면서 순서와 문맥을 다루는 방법을 원 논문의 Encoder와 Decoder 구조로 살펴보는 Transformer."
---

RNN은 앞 단어의 계산이 끝나야 다음 단어를 계산하므로 병렬로 처리하기 어렵고, Seq2Seq는 긴 문장도 벡터 하나에 담아야 해서 정보를 잃는다. 문장의 모든 단어를 한꺼번에 계산하면 두 문제를 피할 수 있지만, 이번에는 모델이 단어의 순서를 알 수 없게 된다.

이 글은 [Transformer 이전의 AI](/posts/before-transformer/)에 이어, Transformer가 문장 전체를 한 번에 보면서 순서와 문맥을 함께 다루는 방법을 본다. 입력에 위치 정보를 더하는 과정부터 Encoder가 문맥을 만들고 Decoder가 다음 토큰을 예측하는 과정까지, 데이터가 지나가는 순서를 따라간다.

2017년 처음 발표된 Transformer 아키텍처는 크게 Encoder와 Decoder로 구성된다. 이후에는 BERT와 같은 Encoder-only 구조와 GPT와 같은 Decoder-only 구조도 등장했지만, 이 글에서는 원 논문의 구조를 기준으로 살펴본다.

## 전체 구조

그림의 왼쪽이 Encoder, 오른쪽이 Decoder다.

![Transformer의 Encoder와 Decoder 구조](./images/transformer-1.png)
그림 출처: [Attention Is All You Need](https://arxiv.org/abs/1706.03762), Vaswani et al., 2017

입력 문장의 토큰들은 Encoder를 거치며 해당 문장에서의 맥락 정보를 가지게 된다. Decoder는 그 정보를 기반으로 다음 토큰을 하나씩 예측하며 결과를 만든다.

## 입력 벡터: Token Embedding과 Positional Encoding

원문을 **토큰화**하여 **Token ID**를 발급하고 **Token Embedding**을 진행한다. 여기에 위치 정보를 더하는 과정이 Positional Encoding이다. 각 토큰의 임베딩 벡터에 같은 차원의 위치 벡터를 원소별로 더해, 해당 토큰이 문장 내 몇 번째 위치에 있는지를 모델 입력에 반영한다.

Transformer는 모든 토큰을 함께 보기 때문에 토큰 간 순서를 직접 알 수 없다. 형태소로 나누면 "너는 나를 때렸다"와 "나는 너를 때렸다"는 토큰 구성이 같다. Attention 연산은 토큰 사이의 모든 연관관계를 따질 뿐 위치는 알지 못하므로, **Positional Encoding**으로 위치 정보를 담아 준다.

**Positional Encoding** 처리까지 진행한 상태를 주로 **Input Vector**로 취급한다.

## Encoder: 문맥을 담은 표현

Encoder는 입력 문장의 각 토큰이 해당 문장의 흐름을 반영한 **맥락 정보**를 가지게 한다.

### Self-Attention

입력 벡터에 가중치 연산을 적용해 다음 세 행렬을 만들고, 내적을 통해 결과를 도출한다.

- Query : 찾고 있는 정보 ( **무엇을 찾을까?** )
- Key : 가지고 있는 정보 ( **나는 어떤 정보로 검색될까?** )
- Value : 선택되었을 때 전달할 정보 ( **선택된다면 어떤 내용을 전달할까?** )

관련도를 내적으로 계산하는 이유는 다음과 같다.

- 내적은 구조적으로 두 벡터가 비슷한 방향으로 정렬될수록 더 큰 값이 나오게 된다.
- Attention에서는 학습을 통해 **문맥적으로 관련 있는 Query와 Key가 큰 내적값을 갖도록** 가중치 행렬을 조정한다.

계산은 Q와 전치변환된 K의 행렬 곱 **S**를 구하는 것부터 시작한다.

- Attention Score (각 원소는 Query 하나와 Key 하나의 내적)
- [i][j] : i번째 토큰은 j번째 토큰을 얼마나 주목하는가?
  - 예 : Q(study) * K(ai) -> study가 자신의 표현을 만들 때, ai를 얼마나 관련 있는 토큰으로 판단하는가?
  - 행정보는 '누구를 참고하는가'를 나타내고, 열정보는 '이 토큰이 얼마나 참고되는가'를 나타낸다.

다음으로 결과값의 크기를 보정한다. 일종의 Scaling이다.

- 내적은 각 차원의 곱을 모두 더하는 계산이다.
  - 차원이 5개면 5개를 더하고, 64개면 64개를 더한다. 그렇기에 차원이 커질수록 내적값의 분산값도 커지게 된다.
  - 내적값을 표준편차값으로 나눠주게 되면 점수의 크기를 안정적으로 유지할 수 있게 된다.
  - 그리고 표준편차는 **Key 벡터 차원 수(d_k)의 제곱근** 정도의 크기를 가진다. 원 논문에서는 d_k가 64이므로 8로 나눈다.

이후 각 행별로 Softmax를 적용하여 **행 토큰이 열 토큰을 어느 비율로 참고하는가**를 나타내는 가중치 행렬 A를 완성한다.

마지막으로 A와 V의 행렬 곱 **AV**를 구한다. A는 토큰 수 × 토큰 수, V는 토큰 수 × Value 차원인 행렬이므로 전치변환을 하지 않고 곱할 수 있다.

- Attention Output
- 참고하는 비율에 맞게 각 토큰이 실제 전달할 정보를 담도록 하는 작업

이 과정을 통해 완성된 행렬은 **해당 토큰이 문장 속 다른 토큰들의 정보를 필요한 만큼 가져와 만든 새로운 문맥 벡터**를 의미한다. 여기까지의 과정을 **Self-Attention** 이라고 한다.

### Multi-Head Attention

Transformer는 Self-Attention을 하나의 시선에서 바라보는 것이 아니라, **다양한 관점**으로 바라보고 문맥정보를 가질 수 있도록 여러 개의 Self-Attention을 병렬로 수행시킨다. 이를 **Multi-Head Attention**이라고 한다. 원 논문은 Head를 8개 두고, 512차원을 나눠 Head마다 64차원을 사용한다.

각각의 Self-Attention에서 Q,K,V를 뽑아내는 가중치를 다르게 하여, 여러 관점에서 맥락을 파악할 수 있도록 동작시킨다. 각 Self-Attention의 결과 벡터들을 concat 해준 뒤, 선형변환 작업을 거쳐 하나의 표현으로 가공한다.

### Add & Norm

Multi-Head Attention을 통해 얻어낸 맥락 정보에서는 여러 가공을 거쳤기에, 원문의 정보가 흐려질 우려가 있다.

Add는 기존 토큰 정보와 산출물을 더해주는 과정으로, 기존 토큰 의미는 유지하면서, Attention이 찾은 문맥 정보만 추가한다.

더해주는 과정이 반복되면 값의 크기나 퍼진 정도가 지나치게 커질 수 있다. Norm은 이를 행 단위로 정규화하여 **각 토큰 벡터의 평균과 퍼짐을 정돈해 값과 기울기의 규모를 안정시키고, Transformer가 깊어져도 학습이 원활하게 이루어지도록 돕는다.**

### Feed Forward

더 큰 차원으로 **비선형 변환**을 진행시켰다가 원래 차원으로 복구시켜 **정보 가공 효과**를 기대한다.

이 단계 이후에도 Add & Norm 작업을 수행해준다. **이곳에서 Add 단계에서 더해지는 행렬은 초기 행렬이 아니라, 문맥정보가 반영된 행렬이다.**

이 과정까지 수행되면, 산출물로 문맥정보를 담은 행렬을 얻게 된다. 여기까지가 Encoder의 **한 층**이다. 원 논문은 같은 구조의 층을 6개 쌓았고(그림의 N×), 앞 층의 출력이 다음 층의 입력이 된다. 마지막 층까지 거치면 Encoding 작업이 완료되고, 그 출력이 Decoder로 전달된다.

## Decoder: 다음 토큰 예측

Decoder는 Encoder 작업을 거친 맥락 정보를 이용해 순차적으로 단어를 예측한다. Self-Attention 과정은 입력 정보의 모든 상관관계를 따진다. 하지만 예측할 때는 뒤에 등장할 토큰 정보를 미리 보면 안 된다.

### Masked Multi-Head Attention

학습할 때는 정답 문장을 한 칸 오른쪽으로 이동시켜 Decoder의 입력으로 사용한다. 그리고 Masked Self-Attention에 Causal Mask를 적용하여 각 위치가 자신보다 뒤에 있는 미래 토큰을 참고하지 못하게 한다.

![미래 토큰의 점수를 음의 무한대로 가린 Causal Mask 표](./images/transformer-2.svg)

예를 들어 원문과 이를 한 칸 옮긴 Decoder 입력은 다음과 같다.

- 원문: I, Study, AI, (end)
- 변형: (start), I, Study, AI

이 구조를 통해 실제 'I'를 예측해야 할 때는 (start)만 바라볼 수 있는 상태로 학습을 진행한다. 이때 Causal Mask를 더해준 상태라 뒷부분은 알 수 없다.

### Cross-Attention

그림에서 Masked Multi-Head Attention 위에 있는 Multi-Head Attention이 **Cross-Attention**이다. 계산 방법은 Self-Attention과 같지만 Q, K, V를 만드는 정보가 다르다.

- Query : Decoder의 표현에서 만든다.
- Key, Value : Encoder의 최종 출력에서 만든다.

이를 통해 Decoder가 입력 문장의 관련 정보를 참고하며 다음 토큰을 예측할 수 있다.

Add & Norm과 Feed Forward는 Encoder와 같으므로 생략한다. 원 논문은 Decoder도 층을 6개 쌓았고, 모든 층이 Encoder의 최종 출력을 참고한다.

### Linear와 Softmax

Decoder의 최종 출력은 다음에 무엇이 나와야 하는지에 대한 문맥을 담은 벡터일 뿐, 특정 단어 자체를 의미하지는 않는다. Linear 계층은 이 벡터를 모델의 전체 Vocabulary 크기로 변환한다. 그 결과 Vocabulary에 포함된 각 토큰마다 하나의 점수인 logit이 만들어진다. 점수가 높은 토큰일수록 모델이 다음에 나올 가능성을 높게 본 것이다.

Linear가 만든 logits(점수)는 크기와 합이 정해져 있지 않다. 이 정보에 Softmax를 적용하여 각 단어가 적합할 확률로 변환해준다.

문장을 생성할 때는 이 확률로 고른 토큰을 Decoder의 입력 뒤에 붙이고, (end)가 나올 때까지 같은 과정을 반복한다.

## 정리

Transformer는 순서를 계산 과정이 아니라 입력에 담고, 단어 사이의 관계는 Attention으로 한꺼번에 계산한다. Attention은 세 곳에서 쓰이므로, 구조를 읽다가 헷갈리면 Q, K, V를 어디에서 만드는지부터 확인한다.

| 위치 | Q | K, V | 볼 수 있는 토큰 |
| --- | --- | --- | --- |
| Encoder의 Self-Attention | 입력 문장 | 입력 문장 | 문장 전체 |
| Decoder의 Masked Self-Attention | Decoder 입력 | Decoder 입력 | 자신과 앞의 토큰 |
| Decoder의 Cross-Attention | Decoder 표현 | Encoder 출력 | 입력 문장 전체 |

BERT 같은 Encoder-only 구조는 첫째 줄, GPT 같은 Decoder-only 구조는 둘째 줄의 Attention을 사용한다.

다음 글 [LLM 학습 유의사항](/posts/llm-training/)에서는 이 구조를 키워 LLM으로 학습시킬 때 생기는 문제와 대응 방법을 다룬다.
