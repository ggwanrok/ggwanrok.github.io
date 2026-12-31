---
title: "벡터 검색만으로 충분하지 않다면"
date: 2026-09-19T15:34:26.711+09:00
series: rag
description: "Vector Search, Keyword Search, Hybrid Search와 Re-ranking, Query 변환을 고르는 기준."
---

RAG에서 가장 먼저 구현하는 검색은 보통 Vector Search다. 질문과 문서를 Embedding Vector로 변환하고, 서로 가까운 문서를 Top-K로 가져온다. 구조가 단순해서 시작하기 좋지만, 실제 질문을 넣어보면 다음과 같은 문제가 발생한다.

- 질문에 정확한 코드가 있는데 검색되지 않는다.
- 의미가 비슷한 문서가 너무 많이 검색된다.
- 상위 결과가 모두 같은 내용을 반복한다.
- 오래된 문서가 최신 문서보다 높은 순위에 올라온다.

따라서 Retrieval은 Vector Search 하나만으로 완성되는 것이 아니다.

[문서를 어떻게 나눌 것인가](/posts/rag-chunking/)에서는 문서를 검색하기 좋은 Chunk로 나눠 저장했다. 이 글에서는 그 Chunk를 찾는 Vector Search와 Keyword Search를 비교하고 둘을 합치는 Hybrid Search를 구성한다. 이어서 Metadata로 검색 범위를 좁히고, MMR과 Re-ranking으로 결과를 추리고, Query를 검색에 맞게 바꾸는 방법을 다룬다. 마지막 표에서는 검색이 실패한 모습에 따라 먼저 적용할 방법을 고른다.

## 의미로 찾는 Vector Search

### 잘 찾는 질문과 놓치는 질문

Vector Search는 질문과 문서를 같은 Embedding 공간으로 변환한 뒤 의미적 유사도를 계산한다. Dense Retrieval이라고도 한다.

- 질문: 휴가를 등록하는 방법
- 문서: 연차 신청 절차

두 문장이 같은 단어를 사용하지 않아도 의미가 비슷하면 검색될 수 있다.

```pseudo
query_vector = embed(question)

results = vector_store.search(
    vector = query_vector,
    top_k = 5
)
```

Vector Search의 장점은 표현이 다른 질문과 문서를 연결할 수 있다는 것이다.

```text
"휴가를 올리는 방법"

        ↓

"연차 신청 절차"
```

하지만 다음과 같은 검색에서는 약할 수 있다.

- SKA-3928
- HTTP 429
- RFC-9457
- `v2.3.1`
- 제17조

이런 값들은 의미가 비슷한지보다 정확하게 포함되어 있는지가 중요하다.

### Score를 해석하는 방법

Vector Search의 Score는 문서가 정답일 확률이 아니다. 일반적으로 질문 Vector와 문서 Vector 사이의 거리를 변환한 값이므로, 같은 Score라도 Embedding Model과 데이터 분포와 거리 함수에 따라 의미가 달라진다.

> 질문 A
> Top 1: 0.91 관련 문서
> Top 2: 0.86 관련 문서
>
> 질문 B
> Top 1: 0.72 무관 문서
> Top 2: 0.70 무관 문서

두 질문의 Score를 서로 비교해 “A가 B보다 0.19만큼 더 정답에 가깝다”고 해석할 수는 없다. Score는 같은 검색 조건 안에서 후보를 정렬하는 신호로 사용하고, 실제 관련성은 평가 질문과 근거 내용을 통해 확인해야 한다. 또한 질문과 문서에 서로 다른 Embedding Model을 사용하거나, 적재 당시의 모델과 검색 당시의 모델이 달라지면 같은 공간에서 비교한다는 전제가 깨진다.

## 단어로 찾는 Keyword Search

Keyword Search는 질문에 포함된 단어가 문서에 어떻게 등장하는지를 기준으로 검색한다. Sparse Retrieval에 속하며, 대표적인 방식으로 BM25가 있다.

```pseudo
results = keyword_index.search(
    query = question,
    top_k = 5
)
```

BM25는 단어의 등장 빈도와 문서 전체에서의 희소성과 문서 길이를 함께 고려한다. 개념적으로는 다음과 같은 요소를 사용한다.

- 단어가 이 문서에 자주 등장하는가?
- 단어가 전체 문서에는 드문가?
- 문서가 너무 길어서 단어가 많이 포함된 것은 아닌가?

그래서 오류 코드와 제품 번호와 조항 번호처럼 정확한 문자열이 중요한 검색에 강하다. 반대로 `신청`, `등록`, `접수`처럼 표현이 다른 단어를 같은 의미로 연결하지는 못한다.

한국어 문서에서는 단어를 나누는 방법도 중요하다. 공백으로만 자르면 조사가 붙은 `휴가를`과 `휴가`가 서로 다른 단어가 되어 BM25가 둘을 잇지 못한다. 문서를 색인할 때와 질문을 처리할 때 모두 형태소 분석기를 써야 같은 단어로 잡힌다.

## 두 검색을 합치는 Hybrid Search

### 두 검색 방식 비교하기

다음 질문을 생각해 보자.

> HTTP 429 오류가 발생하는 조건은?

이 질문에서는 429라는 오류 코드가 핵심이다. 정확한 문자열을 찾는 Keyword Search가 적합할 수 있다.

반대로 다음 질문은 표현이 다양할 수 있다.

> 휴가를 등록하는 방법이 궁금해.

문서가 연차, 신청, 결재라는 표현을 사용한다면 단어가 정확하게 일치하지 않을 수 있다. 이때는 Vector Search가 더 유리할 수 있다.

두 검색 방식은 서로 다른 강점을 가진다.

```text
Vector Search
→ 의미가 비슷한 표현을 찾는다.

Keyword Search
→ 정확한 단어와 숫자와 고유명사를 찾는다.
```

### 두 검색을 함께 실행하기

Vector Search와 Keyword Search를 함께 사용하는 방식이 Hybrid Search다.

![Query 하나로 Keyword Search와 Vector Search를 함께 실행하고 결과를 통합하는 흐름](./images/rag-hybrid-search-1.svg)

예를 들어 다음 질문은 두 가지 특성을 모두 포함한다.

> SKA-3928 배터리 교체 방법

SKA-3928은 정확한 문자열 검색이 필요하고, 배터리 교체 방법은 의미 검색이 필요하다.

Hybrid Search는 두 검색 결과를 합친 뒤 중복을 제거하고 최종 순위를 다시 계산한다.

```pseudo
dense_results = dense_search(question, top_k = 10)
sparse_results = keyword_search(question, top_k = 10)

candidates = merge_by_chunk_id(
    dense_results,
    sparse_results
)

results = rerank(question, candidates)
return results.take(5)
```

검색 단위가 Chunk이므로 결과를 합치는 키도 Chunk ID다. 문서 ID로 합치면 같은 문서에서 나온 서로 다른 Chunk 가운데 하나만 남는다.

Retrieval의 출력은 최종 답변이 아니라 후보 목록이다. 후보마다 어떤 검색 전략으로 찾았는지도 함께 남긴다.

```text
Candidate
├─ chunkId
├─ documentId
├─ content
├─ score
├─ searchStrategy
└─ metadata
```

### 순위로 결과 합치기

Dense Search와 Sparse Search의 Score는 계산 방식이 다르다.

```text
Dense Score
→ Vector 거리 또는 유사도

Sparse Score
→ 단어 빈도와 역문서 빈도 기반 점수
```

따라서 다음처럼 원래 Score를 그대로 더하면 특정 검색기가 결과를 독점할 수 있다.

```pseudo
combined_score = dense_score + sparse_score
```

Score를 정규화하거나 결과의 순위를 이용해 결합하는 방법을 사용할 수 있다. 두 결과의 순위만 사용해 결합하는 방식은 Score의 스케일 차이를 줄일 수 있다. 대표적인 방식이 RRF(Reciprocal Rank Fusion)다. 검색기마다 `1 / (k + 순위)`를 구해 같은 Chunk끼리 더하며, `k`는 보통 60을 사용한다([Azure AI Search 문서](https://learn.microsoft.com/en-us/azure/search/hybrid-search-ranking)).

```text
각 검색 결과의 순위
        ↓
1 / (k + 순위) 계산
        ↓
같은 Chunk ID끼리 합산
        ↓
최종 후보
```

예를 들어 Dense에서 1위, Sparse에서 3위인 Chunk는 1/61 + 1/63 = 0.0323이고, Dense에서만 2위인 Chunk는 1/62 = 0.0161이다. 이 경우 두 검색에 모두 나온 Chunk가 앞에 온다.

어떤 결합 방식이 좋은지는 데이터와 질문 유형에 따라 달라진다. 정확한 코드 질문과 자연어 질문을 같은 비율로 섞어 평가해야 결합 전략의 효과를 확인할 수 있다.

## 검색 범위를 좁히는 Metadata Filter

질문과 관련된 모든 Vector를 탐색할 필요가 없는 경우 Metadata를 통해 검색 범위를 제한할 수 있다.

```text
전체 Vector Store
    ↓
- department = HR
- version = 2025
- status = ACTIVE
    ↓
Vector Search
```

특히 사용자 권한이나 특정 문서 집합을 구분해야 한다면 Metadata Filter는 단순한 검색 최적화를 넘어 검색 가능 범위를 제어하는 장치가 된다. 사용자가 질문에 다른 부서나 테넌트를 입력했다고 해서 필터가 바뀌어서는 안 된다. 검색 범위는 인증 정보와 서버 정책으로 계산해야 한다.

필터를 적용하는 시점은 Vector Store마다 다르다. [pgvector](/posts/pgvector/)에서 HNSW나 IVFFlat 같은 근사 인덱스를 쓰면 인덱스를 읽은 뒤에 조건을 적용하므로, 설정에 따라 결과가 Top-K보다 적을 수 있다.

## 검색 결과를 추리는 후처리

### Top-K와 Similarity Threshold

Top-K는 검색 결과를 몇 개 가져올지 결정한다. Top-K가 너무 작으면 필요한 문서를 놓칠 수 있다. 반대로 너무 크면 질문과 관계없는 문서가 Context에 포함되고 입력 토큰과 비용이 증가한다.

Similarity Threshold는 일정 기준보다 낮은 결과를 제외하는 값이다.

```pseudo
candidates = search(question, top_k = 10)

results = [
    item for item in candidates
    if item.score >= threshold
]
```

Threshold는 임베딩 모델과 데이터와 거리 함수에 따라 분포가 달라진다. 따라서 0.8이라는 값을 모든 데이터에 동일하게 적용할 수는 없다. 앞의 질문 A와 B처럼 Score와 실제 관련성을 함께 확인하면서 기준을 정해야 한다.

### 후보 수와 최종 문서 수

검색 단계의 Top-K와 LLM에 전달하는 최종 문서 수는 같은 값일 필요가 없다.

```text
넓게 검색
→ Top 20 후보 확보

후보 정리
→ 중복 제거와 Re-ranking

좁게 전달
→ 최종 Context 4개
```

Retrieval은 후보를 넓게 확보하고, Post-Retrieval은 Context 예산 안에서 근거를 좁히는 두 단계로 나누어 생각하는 편이 좋다. 그래야 각 단계의 품질을 따로 평가할 수 있다. 두 단계에서는 다음 세 가지를 함께 맞춘다.

```text
후보를 많이 가져오기
→ Recall 확보

최종 문서 수와 토큰 수 제한
→ 비용과 지연 시간 제한

조건과 예외 보존
→ 근거성 유지
```

### 비슷한 결과를 줄이는 MMR

유사도만 기준으로 Top-K를 가져오면 비슷한 문서들이 결과를 독점할 수 있다.

- 휴가 규정 원문
- 휴가 규정 요약
- 휴가 규정 FAQ
- 휴가 규정 복사본

검색 결과는 네 개지만 사실상 같은 내용일 수 있다.

MMR(Maximal Marginal Relevance)은 질문과의 관련성뿐만 아니라 결과 간 다양성도 함께 고려한다.

```text
MMR 점수
= λ × 질문과의 유사도 - (1 - λ) × 이미 고른 결과와의 최대 유사도
```

λ가 1에 가까우면 관련성을, 0에 가까우면 다양성을 더 반영한다. 이미 고른 결과와 비슷한 문서는 점수가 낮아지므로 다음과 같이 서로 다른 근거를 구성할 수 있다.

- 휴가 대상
- 휴가 기간
- 신청 절차
- 급여
- 복직 절차

MMR은 여러 조건을 포함한 질문이나 서로 다른 출처를 비교해야 하는 질문에서 유용할 수 있다. 하지만 정답이 하나의 문서에만 있는 질문이라면 관련성이 높은 인접 Chunk가 여러 개 선택되는 편이 더 나을 수 있다. 다양성과 관련성 사이의 균형도 질문 세트로 확인해야 한다.

### 순위를 다시 매기는 Re-ranking

Vector Search의 순위가 실제 질문에 가장 유용한 순위와 항상 같은 것은 아니다. 따라서 먼저 후보를 넓게 가져온 뒤, 별도의 Re-ranker로 다시 평가할 수 있다.

```text
Vector Search
    ↓
Top 20
    ↓
Re-ranking
    ↓
Top 4
    ↓
LLM
```

Vector Search는 빠르게 후보를 찾는 역할을 하고, Re-ranker는 후보 중 실제로 중요한 근거를 선별하는 역할을 담당한다. 넓게 찾고 좁게 넣는 방식이다. Re-ranking은 검색 품질을 높일 수 있지만 추가 지연 시간과 비용이 발생한다. 모든 문서를 다시 평가하기보다 1차 검색에서 후보를 충분히 확보한 뒤 최종 Context에 들어갈 문서만 선별하는 방식이 일반적이다.

### 필요한 문장만 남기는 Context Compression

Context Compression을 사용하면 문서 전체가 아니라 질문과 관련된 문장만 남길 수 있다. 다만 압축 과정에서 조건과 예외가 사라질 수 있으므로, 답변 품질과 함께 평가해야 한다. 가장 관련성이 높은 문장만 남기는 압축이 항상 좋은 것은 아니다. 정책 문서에서는 짧은 결론보다 그 결론의 적용 조건과 예외가 더 중요할 수 있다.

### 후처리 순서

검색한 뒤의 작업은 다음 순서로 이을 수 있다.

```text
후보 문서
    ↓
중복 제거
    ↓
MMR
    ↓
Re-ranking
    ↓
Parent 또는 인접 Chunk 확장
    ↓
Context Compression
    ↓
최종 근거
```

## 질문을 검색에 맞게 바꾸는 Query 변환

### 질문을 다시 쓰는 Query Rewrite

사용자가 항상 검색 시스템이 이해하기 좋은 질문을 작성하는 것은 아니다.

- 사용자: 휴가 신청은 어떻게 해?
- 사용자: 그러면 승인은?

두 번째 질문만 검색하면 무엇의 승인인지 알기 어렵다. 이전 대화의 문맥을 이용해 Query를 복원할 수 있다.

> "휴가 신청의 승인은
> 어떤 절차로 진행되는가?"

흐름은 단순하다.

```text
사용자 질문
    ↓
Query Rewrite
    ↓
검색 가능한 Query
    ↓
검색
```

Rewrite 과정에서 원래 질문에 없는 내용을 추가하면 안 된다. 고유명사와 날짜와 버전과 숫자와 사용자가 지정한 조건은 보존해야 한다. Rewrite는 검색 성능을 높일 수 있지만 원래 질문의 의미를 바꾸는 새로운 모델 호출이기도 하다.

- 원래 질문: `v2.3.1`에서 HTTP 429가 발생하는 조건은?
- 잘못된 Rewrite: API 사용 제한은 언제 발생하는가?

잘못된 Rewrite는 제품 버전과 오류 코드를 지워 검색 범위를 넓히는 대신 정답에 필요한 조건을 없앤다. 따라서 Rewrite 결과만 사용하기보다 원래 질문과 재작성된 질문을 함께 검색하고 결과를 비교하는 방식도 고려할 수 있다. 두 질문을 함께 저장해야 Rewrite가 무엇을 바꾸었는지 확인할 수 있다.

Spring AI에서는 `QueryTransformer` 구성 요소로 이러한 Query 변환 과정을 Retrieval Pipeline에 넣을 수 있다. 위 예시처럼 이전 대화와 이어지는 질문을 합쳐 독립된 질문으로 만들 때는 `CompressionQueryTransformer`를, 장황하거나 모호한 질문 하나를 검색에 맞게 다듬을 때는 `RewriteQueryTransformer`를 사용한다.

### 여러 표현으로 찾는 Multi-Query

하나의 질문을 여러 관점으로 표현해 검색할 수도 있다.

```text
회사 노트북 반납 규정

        ↓

- 퇴사 시 노트북 반환 절차
- 회사 자산 반납 기한
- 업무 장비 반환 정책
```

각 Query가 서로 다른 문서를 찾을 수 있으므로 하나의 표현에 의존하는 것보다 관련 근거를 놓칠 가능성이 줄어든다.

![질문을 MultiQuery가 Query 세 개로 만들어 각각 검색한 뒤 결과를 하나로 통합하는 흐름](./images/rag-hybrid-search-2.svg)

Multi-Query는 Recall을 높일 수 있지만 검색 횟수가 늘어난다. 검색 결과가 부족한 질문에만 조건부로 적용하거나, 검색 결과를 합친 뒤 중복 제거와 Re-ranking을 함께 적용하는 것이 좋다. Spring AI에서는 `MultiQueryExpander`를 통해 이러한 구조를 조립할 수 있다.

### 가상의 답변으로 찾는 HyDE

HyDE는 사용자 질문을 바로 검색하지 않고, LLM에게 가상의 답변을 먼저 만들게 한 뒤 그 답변으로 검색한다.

```text
질문
 ↓
LLM
 ↓
가상의 답변
 ↓
Embedding
 ↓
Vector Search
```

예를 들어 사용자는 다음과 같이 물어볼 수 있다.

> "물건 돌려보내려면 며칠 안에 해야 해요?"

실제 문서는 다음처럼 표현되어 있을 수 있다.

> "상품의 반품 신청은 수령일로부터 7일 이내 가능하다."

사용자의 구어체 질문보다 LLM이 생성한 가상의 답변이 문서 표현과 더 가까울 수 있다. HyDE의 가상 답변은 최종 답으로 사용되지 않는다. 검색을 위한 중간 표현으로만 사용된다.

### 질문을 나누는 Query Decomposition

질문이 복잡하다면 하위 질문으로 나누는 Query Decomposition을 사용할 수도 있다.

```text
2024년과 2025년 정책의 차이와 현재 적용 기준은?

        ↓

- 2024년 정책 검색
- 2025년 정책 검색
- 정책 차이 비교
- 현재 적용 버전 확인
```

질문을 나눌 때도 의미 보존이 먼저다. 사용자가 지정한 비교 조건이 사라지면 검색 결과가 좋아 보이더라도 다른 질문에 답하게 된다.

## 검색 전략을 선택하는 기준

검색 전략의 목표는 가장 많은 문서를 가져오는 것이 아니다. 질문에 답하는 데 필요한 근거를 적절한 수와 순서로 가져오는 것이다. 어떤 질문에서 검색이 실패했는지 먼저 확인하고, 해당 실패를 줄이는 전략만 선택한다.

| 단계 | 보이는 문제 | 먼저 볼 것 |
| --- | --- | --- |
| 문서 | 문서를 나눈 구조가 검색에 맞지 않는다 | Chunking |
| 문서 | Chunk 자체의 문맥이 부족하다 | Contextual Retrieval |
| 문서 | 검색 정밀도와 문맥을 모두 확보하고 싶다 | Parent-Child Retrieval |
| 질문 | 질문이 짧고 모호하다 | Query Rewrite |
| 질문 | 하나의 표현으로 문서를 놓친다 | Multi-Query |
| 질문 | 질문과 문서 표현의 차이가 크다 | HyDE |
| 질문 | 여러 조건을 비교한다 | Query Decomposition |
| 검색 방식 | 표현이 다른 질문에서 문서가 누락된다 | Embedding과 Vector Search |
| 검색 방식 | 정확한 단어, 제품 코드, 숫자, 고유명사가 누락된다 | Keyword Search 또는 Hybrid Search |
| 검색 방식 | 정확한 코드와 다양한 표현이 한 질문에 함께 있다 | Hybrid Search |
| 검색 방식 | 특정 부서와 버전의 문서만 필요하다 | Metadata Filter |
| 검색 방식 | 권한 밖의 문서가 섞인다 | Metadata Filter와 인증 흐름 |
| 검색 결과 | 같은 문서가 반복된다 | 중복 제거와 MMR |
| 검색 결과 | 정답 후보는 있지만 순위가 낮다 | Re-ranking |
| 실행 흐름 | 검색 결과가 부족해 다시 찾아야 한다 | Query Rewrite, Agentic RAG |
| 실행 흐름 | 여러 관계를 연결해야 한다 | GraphRAG |

표의 순서는 실행 순서가 아니다. 문서 단계의 기법은 질문이 들어온 뒤가 아니라 문서를 색인할 때 적용하며 [문서를 어떻게 나눌 것인가](/posts/rag-chunking/)에서 다뤘다. 실행 흐름은 [Self-RAG, Corrective RAG, Agentic RAG](/posts/self-corrective-agentic-rag/)에서 다룬다.

이것은 모든 시스템에 그대로 적용하는 규칙이 아니다. 질문의 형태와 문서의 특성과 평가 결과에 따라 필요한 전략을 선택해야 한다. 단순한 질문은 한 번의 Vector Search로 처리할 수 있고, 기능을 많이 추가한다고 검색 품질이 자동으로 좋아지는 것도 아니다.

## 정리

- 찾는 Chunk가 후보에 들어왔는지부터 본다. 후보에 없으면 검색 방식이나 Query를 바꾸고, 후보에는 있지만 최종 Context에서 빠졌으면 Re-ranking과 최종 문서 수를 조정한다.
- 제품 코드나 조항 번호로 묻는 사용자가 많으면 Hybrid Search부터 적용한다. 질문이 대부분 자연어 문장이면 Vector Search로 시작하고 놓친 질문을 모은다.
- Query 변환과 Re-ranking은 요청마다 모델 호출을 늘린다. 모든 질문에 넣기 전에 실패한 질문에서 효과가 있는지 확인한다.
- 권한을 거르는 Metadata Filter는 검색 품질을 비교해 고르는 기능이 아니다. 어떤 전략을 쓰더라도 처음부터 넣는다.

다음 글 [검색된 문서가 있어도 답변이 틀리는 이유](/posts/rag-grounded-generation/)에서는 찾은 Chunk를 답변의 근거로 연결하는 방법을 다룬다.
