---
title: "Self-RAG, Corrective RAG, Agentic RAG"
date: 2026-09-19T15:34:27.761+09:00
series: rag
description: "RAG를 조건부 흐름으로 바꾸는 방법과 Self-RAG, Corrective RAG, Adaptive RAG, Agentic RAG, GraphRAG를 고르는 기준, 종료 조건."
---

기본 RAG는 검색 결과가 질문과 관계없어도 그 문서로 답변을 만든다. 내부 문서에 답이 없을 때도, 질문이 최신 데이터나 외부 시스템을 확인해야 하는 경우에도 마찬가지다. 모든 질문을 한 번의 검색으로 해결할 수 있는 것은 아니므로, 검색 결과를 확인한 뒤 다음 행동을 선택하는 구조가 필요하다.

이 글에서는 RAG를 단계별 모듈로 나누고 조건부 흐름으로 바꾼다. 그 위에서 Self-RAG, Corrective RAG, Adaptive RAG, Agentic RAG가 각각 무엇을 판단하는지 차례로 보고, 어떤 질문에 어떤 방식을 쓸지 비교한다. 마지막으로 네 방식에 모두 필요한 종료 조건과 기록을 정한다. 어떤 질문이 실패하는지 찾는 방법은 [RAG를 어떻게 평가할 것인가](/posts/rag-evaluation/)에서 다뤘다.

## 한 번의 검색으로 충분하지 않다면

기본 RAG의 검색 과정은 보통 개발자가 미리 정한 순서를 따라간다.

```text
질문
  ↓
검색
  ↓
Context 구성
  ↓
답변
```

코드로는 다음처럼 표현할 수 있다.

```pseudo
def answer(question):
    documents = retrieve(question)
    return generate(question, documents)
```

검색 결과가 비어도 답변을 생성한다. 검색 결과가 질문과 관련이 없어도 답변을 생성한다. 오래된 문서와 최신 문서가 섞여도 모델이 알아서 판단하기를 기대한다.

검색 결과가 부족해지면 기능이 하나씩 추가된다.

- 질문을 다시 작성한다.
- 여러 검색어로 검색한다.
- Keyword Search와 Vector Search를 결합한다.
- 검색 결과를 다시 정렬한다.
- 중복 문서를 제거한다.
- 문서가 없으면 다른 데이터 소스를 확인한다.
- 답변 전에 근거를 검증한다.

이 기능들을 하나의 함수 안에 계속 추가하면 다음과 같이 된다.

```pseudo
def answer(question):
    question = rewrite(question)
    documents = vector_search(question)
    documents += keyword_search(question)
    documents = remove_duplicates(documents)
    documents = rerank(question, documents)
    context = compress(documents)
    return generate(question, context)
```

작동은 하지만 각 기능의 입력과 출력이 명확하지 않다. 검색 결과가 나빠졌을 때 Query Rewrite 때문인지, 검색 결과 결합 때문인지, Re-ranking 때문인지 찾기 어렵다.

결과에 따른 분기도 적을 때는 다음처럼 처리할 수 있다.

```pseudo
if documents is empty:
    search_again()

if documents_are_irrelevant(documents):
    rewrite_question()

if answer_is_not_grounded(answer):
    generate_again()
```

하지만 분기가 늘어나면 실행 흐름을 파악하기 어려워진다. 어떤 조건에서 재검색했는지, 몇 번 반복했는지, 왜 답변을 보류했는지를 확인하려면 상태와 전이를 명시적으로 관리해야 한다.

## RAG를 조건부 흐름으로 바꾸기

### 단계별 모듈

RAG를 하나의 고정된 검색 과정으로 보지 않고, 각각 조정할 수 있는 단계별 모듈로 나눈 구조를 Modular RAG라고 한다. 각 단계가 어떤 결정을 내리고 다음 단계에 어떤 값을 넘기는지를 분리한다.

| 단계 | 다루는 질문 | 넘기는 것 |
| --- | --- | --- |
| Ingest | 어떤 형태의 문서를 검색 대상으로 만들 것인가 | 검색할 수 있는 문서 |
| Pre-Retrieval | 사용자의 질문을 어떤 형태로 검색할 것인가 | 질문의 의미와 조건을 보존한 검색 표현 |
| Retrieval | 어떤 방식으로 관련 문서를 찾을 것인가 | 넓게 찾은 후보 근거 |
| Post-Retrieval | 검색된 후보 중 어떤 근거를 사용할 것인가 | 최종 Context에 사용할 근거 |
| Generation | 선택된 근거를 이용해 어떻게 답변할 것인가 | 선택된 근거의 범위 안에서 만든 답변 |

이 책임이 섞이면 검색 모듈이 답변 형식까지 결정하거나, Generation이 권한 필터를 임의로 판단하는 문제가 생긴다.

이처럼 RAG를 여러 모듈로 분리하면 검색 품질이 낮을 때 전체 구조를 한꺼번에 변경할 필요가 없다. 문서 자체의 구조가 문제라면 Ingest를, 질문이 검색에 적합하지 않다면 Pre-Retrieval을 조정할 수 있다. 검색 방식의 한계라면 Retrieval을, 후보의 품질이 낮다면 Post-Retrieval을 개선할 수 있다. 각 단계에서 쓰는 기법과 고르는 기준은 [벡터 검색만으로 충분하지 않다면](/posts/rag-hybrid-search/)에 정리했다.

특정 모델이나 저장소, 검색기를 바꾸더라도 Prompt와 답변 형식을 다시 작성하지 않아도 된다. Generation은 검색 결과가 문서 목록이라는 계약만 알면 되고, 어떤 검색기를 사용했는지는 알 필요가 없기 때문이다.

### State

조건부 RAG는 State와 Node와 Edge로 표현할 수 있다. State는 실행 중 전달되는 값이다.

```text
RagState
├─ originalQuestion
├─ currentQuestion
├─ queryVariants
├─ conversationHistory
├─ selectedStrategy
├─ candidates
├─ finalDocuments
├─ answer
├─ sources
├─ documentsRelevant
├─ answerGrounded
├─ rewriteCount
├─ searchCount
├─ verificationCount
├─ terminationReason
└─ trace
```

State에는 현재 값뿐 아니라 변경 이력도 필요하다. 그래서 질문과 문서를 각각 두 값으로 나누어 둔다.

```text
originalQuestion
→ 사용자가 입력한 원문

currentQuestion
→ 검색에 사용한 표현

candidates
→ 각 검색기가 반환한 후보

finalDocuments
→ 최종 Context에 선택된 근거
```

원래 질문과 재작성된 질문을 분리해야 모델이 어떤 검색어를 만들었는지 확인하고 검색 품질을 비교할 수 있다. 문서도 `documents` 하나만 계속 덮어쓰면 어떤 문서가 검색에서 탈락했는지와 어떤 모듈이 최종 근거를 선택했는지를 알 수 없다. 어떤 모듈이 문서를 추가하고 제거했는지도 `trace`에 남겨야 최종 답변을 설명할 수 있다.

### Node

Node는 하나의 작업 단위다.

- retrieve
- gradeDocuments
- rewriteQuery
- webSearch
- generate
- verifyAnswer
- fallback

### Edge

Edge는 Node 사이의 이동이다.

```text
retrieve
    ↓
gradeDocuments
    ├─ 관련 있음 → generate
    └─ 관련 없음
         ├─ 재작성 2회 미만 → rewriteQuery → retrieve
         └─ 재작성 2회 도달 → 답변 보류
```

이동 조건이 명확하면 RAG의 실행 흐름을 로그와 그림으로 설명할 수 있다. 이어서 볼 네 방식은 이 흐름의 어느 지점에서 무엇을 판단하는지가 다르다.

## 답변까지 스스로 확인하는 Self-RAG

Self-RAG는 RAG 과정의 필요성과 결과를 스스로 확인하는 방식이다. 논문(Asai 외, 2023)의 Self-RAG는 언어 모델이 검색 필요성, 문서 관련성, 답변 근거성, 답변 유용성을 특수 토큰(reflection token)으로 판단하도록 학습시키는 방법이다. 이 글에서는 모델을 학습시키지 않고 앞의 세 판단을 실행 흐름의 조건으로 구현한다.

대표적으로 다음 질문을 확인한다.

- 이 질문에 검색이 필요한가?
- 검색 결과가 질문과 관련 있는가?
- 생성한 답변이 검색된 근거에 연결되어 있는가?

이 판단은 서로 다른 실패를 다룬다. 검색이 필요하지 않은 질문에 검색을 수행하는 것은 비용 문제이고, 검색 결과가 질문과 관계없는 것은 Retrieval 문제이며, 근거가 있는데 답변이 벗어나는 것은 Generation 문제다.

전체 흐름은 다음과 같다.

```text
질문
  ↓
검색 필요성 판단
  ├─ 불필요 → 일반 응답
  └─ 필요 → 검색
              ↓
          문서 관련성 판단
              ├─ 없음 → 재검색 또는 보류
              └─ 있음 → 생성
                         ↓
                    답변 근거성 확인
                         ├─ 통과 → 응답
                         └─ 실패 → 수정 또는 보류
```

흐름의 첫 분기는 검색 필요성이다. 모든 질문에 검색을 적용하면 비용과 지연 시간이 늘어난다. 반대로 내부 정책이나 최신 상태에 관한 질문인데 검색을 생략하면 위험하다. 검색 필요성은 질문의 길이보다 최신성, 권한, 사실 확인의 필요성으로 판단하는 편이 좋다.

처음에는 규칙 기반으로 시작할 수 있다.

```pseudo
def needs_retrieval(question):
    if contains_internal_policy_term(question):
        return true

    if contains_current_time_expression(question):
        return true

    if asks_for_user_specific_state(question):
        return true

    return false
```

## 부족한 검색 결과를 고치는 Corrective RAG

Corrective RAG는 검색 결과가 부족하거나 틀렸을 때 검색 과정을 수정하는 방식이다.

```text
검색
  ↓
검색 결과 평가
  ├─ Correct → 생성
  └─ 부족 또는 Incorrect
       ├─ 질문 재작성
       ├─ 다른 검색기 사용
       ├─ 검색 범위 변경
       ├─ 다른 데이터 소스 확인
       └─ 답변 보류
```

CRAG 논문(Yan 외, 2024)은 평가 결과를 Correct, Incorrect, Ambiguous 셋으로 나눈다. Correct면 문서를 잘게 나눠 관련 있는 부분만 추리고, Incorrect면 검색 결과를 버리고 웹 검색을 하며, Ambiguous면 둘을 함께 사용한다. 이 글에서는 Correct와 그렇지 않은 경우 둘로 줄여 설명한다.

여기서 Correct는 문서가 하나라도 존재한다는 뜻이 아니다. 질문에 답하는 데 필요한 근거가 있다는 뜻이다. 문서가 다섯 개 검색되어도 모두 질문과 관계없다면 Correct가 아니다.

### 관련성 확인

관련성은 검색 Score와 Metadata, 규칙, 별도 평가 모델을 함께 사용해 판단한다.

```pseudo
def grade_documents(question, documents):
    if documents is empty:
        return "NO_RELEVANT_DOCUMENT"

    candidates = filter_by_score_and_metadata(question, documents)

    if candidates is empty:
        return "IRRELEVANT"

    if contains_required_evidence(question, candidates):
        return "RELEVANT"

    return "IRRELEVANT"
```

Score와 Metadata는 후보를 거르는 데만 쓰고, 질문에 답할 근거가 있는지는 따로 확인한다. 평가 모델을 사용한다면 자유로운 문장보다 구조화된 결과를 받는 것이 좋다.

```json
{
  "label": "IRRELEVANT",
  "documentIds": [],
  "reason": "문서가 휴가 신청 경로만 설명하고 승인 기준은 설명하지 않는다."
}
```

### Query Rewrite

관련 문서가 없다면 검색용 질문을 다시 만들 수 있다.

```pseudo
def rewrite_query(state):
    if state.rewrite_count >= 2:
        return state.update(
            termination_reason = "MAX_REWRITE_EXCEEDED"
        )

    rewritten = query_model.generate(
        original_question = state.original_question,
        current_question = state.current_question,
        history = state.conversation_history
    )

    return state.update(
        current_question = rewritten,
        rewrite_count = state.rewrite_count + 1
    )
```

종료 이유가 기록되면 다시 검색하지 않고 답변을 보류한다.

재작성할 때 원래 질문에 없는 정보를 추가하면 안 된다. 날짜나 버전처럼 보존해야 할 조건은 [벡터 검색만으로 충분하지 않다면](/posts/rag-hybrid-search/)의 Query Rewrite에서 다뤘다.

## 질문마다 경로를 고르는 Adaptive RAG

Adaptive RAG는 질문과 상황에 따라 검색 전략을 선택하는 방식이다.

```text
질문 분류
  ├─ 단순 사실 질문 → 한 번 검색
  ├─ 모호한 질문 → Query Rewrite
  ├─ 비교 질문 → Query Decomposition
  ├─ 키워드 중심 질문 → Keyword 또는 Hybrid
  ├─ 최신 상태 질문 → 최신 문서 또는 도구
  └─ 검색 불필요 → 일반 응답
```

논문(Jeong 외, 2024)의 Adaptive-RAG는 작은 언어 모델로 질문의 복잡도를 예측해 검색 없음, 한 번 검색, 반복 검색 가운데 하나를 고른다. 위 분류는 이 생각을 검색기와 데이터 소스를 고르는 데까지 넓힌 것이다.

Adaptive RAG는 모든 질문에 같은 비용을 쓰지 않는다는 점에서 의미가 있다. 다만 Router가 틀리면 처음부터 잘못된 경로로 들어간다. 어떤 질문이 어떤 경로로 분류되었는지와 그 결과를 함께 평가해야 한다.

### 검색기를 고르는 Router

질문의 특성에 따라 검색기를 고르는 부분만 코드로 쓰면 다음과 같다.

```pseudo
def select_retriever(query):
    if is_identifier_only(query):
        return keyword_retriever

    if contains_exact_identifier(query) or asks_for_policy(query):
        return hybrid_retriever

    return vector_retriever
```

제품 코드만 입력한 질문은 Keyword Search로 보내고, `SKA-3928 배터리 교체 방법`처럼 코드와 설명이 섞인 질문은 Hybrid Search로 보낸다. 처음에는 규칙 기반 Router로 시작할 수 있다. 나중에 질문 분류 모델을 추가하더라도 어떤 경로가 선택되었는지를 기록해야 한다.

### Router와 실행 정책

Adaptive RAG에서 Router는 단순한 편의 기능이 아니다. 어떤 질문을 한 번 검색할지, 여러 번 검색할지, 외부 데이터 소스를 사용할지 결정하기 때문이다.

```text
Router 판단
    ↓
실행 경로
    ↓
검색 비용과 지연 시간
    ↓
답변 가능 범위
```

Router가 최신성 질문을 일반 문서 검색으로 보내면 오래된 문서가 답변에 사용될 수 있다. 반대로 모든 질문을 Agentic 경로로 보내면 불필요한 검색과 모델 호출이 늘어난다. 따라서 Router의 분류 결과도 Golden Set에서 평가하고, 중요한 질문에는 허용 가능한 경로를 제한하는 편이 좋다.

## 다음 행동을 모델이 고르는 Agentic RAG

Agentic RAG는 모델이 현재 State를 보고 다시 검색할지, 도구를 호출할지, 끝낼지 같은 다음 행동을 고르는 RAG다. 분기 조건을 코드로 미리 정해 두고 State로 이은 흐름은 단계가 많아도 고정된 workflow에 가깝다.

### 검색을 Tool로 제공하기

일반적인 RAG에서는 질문이 들어오면 검색한다는 흐름을 Application이 미리 정해 둔다. 단계를 더 세분화한 Modular RAG도 전체 흐름을 결정하는 주체는 Application이다. 반면 Retrieval 자체를 Tool로 만들 수도 있다. 다음 코드는 Spring AI 2.0.0, Spring Boot 4.1.0 기준이며, Tool을 정의하는 방법은 [Tool Calling](/posts/tool-calling-agent-mcp/)에서 다룬다.

```java
@Tool(
    description =
        "사내 문서에서 질문과 관련된 근거를 검색한다."
)
public List<Document> searchDocuments(
        String query,
        ToolContext context
) {

    Filter.Expression tenantFilter =
        new FilterExpressionBuilder()
            .eq("tenantId", context.getContext().get("tenantId"))
            .build();

    return vectorStore.similaritySearch(
        SearchRequest.builder()
            .query(query)
            .topK(5)
            .filterExpression(tenantFilter)
            .build()
    );
}
```

검색 범위는 모델이 정하지 않고, 서버가 `ToolContext`로 넘긴 `tenantId`로 제한한다. 이제 검색 여부도 모델의 행동 선택에 포함된다.

```text
사용자 질문
      ↓
     LLM
      ↓
검색이 필요한가?
 ├─ No → 바로 답변
 │
 └─ Yes
      ↓
 Search Tool
      ↓
 검색 결과
      ↓
     LLM
      ↓
근거가 충분한가?
 ├─ Yes → 답변
 │
 └─ No
      ↓
 Query 수정
      ↓
 다시 검색
```

- Pipeline RAG: Application이 검색 시점과 흐름을 결정한다.
- Agentic RAG: 모델이 검색 여부와 다음 Retrieval을 결정한다.

Retrieval Pipeline의 일부 제어권이 Application의 고정된 흐름에서 모델의 판단으로 이동한다. 그만큼 장단점도 생긴다.

|  | 고정된 RAG Pipeline | Agentic RAG |
| --- | --- | --- |
| 장점 | 실행 경로가 예측 가능<br>테스트와 비용 관리가 쉬움 | 필요한 경우에만 검색 가능<br>검색 결과를 보고 재검색 가능<br>다른 Tool과 조합 가능 |
| 단점 | 필요 없는 검색도 수행할 수 있음<br>상황에 따른 경로 변경이 어려움 | 실행 경로가 유동적<br>모델 호출 수와 비용 증가<br>종료와 실패 정책이 중요 |

Agentic RAG는 Retrieval 과정의 일부 판단을 Agent에게 맡기는 설계다. 더 고급인 RAG라는 뜻은 아니다.

### Agentic RAG에 두는 제한

Agent에게 무제한 자율성을 주지는 않는다. 운영 가능한 Agentic RAG에는 다음과 같은 제한이 필요하다.

- 사용할 수 있는 도구의 목록
- 도구별 입력 검증
- 최대 검색 횟수
- 최대 Query Rewrite 횟수
- 최대 실행 시간
- 최대 토큰 수
- 답변 보류 조건

전체 흐름은 다음과 같이 표현할 수 있다.

```text
질문
  ↓
라우팅 또는 계획
  ↓
검색
  ↓
검색 결과 평가
  ├─ 충분 → 답변
  ├─ 부족 → Query Rewrite
  ├─ 최신 데이터 필요 → 도구 호출
  └─ 권한 또는 정책 위반 → 중단
```

자주 발생하는 분기는 명시적인 조건으로 만들고, 예외적인 경우에만 모델 판단을 사용하는 편이 예측 가능하다.

### Agent에게 허용할 판단의 범위

Agentic RAG에서 모델이 결정할 수 있는 것과 서버가 결정해야 하는 것을 구분해야 한다.

```text
모델이 판단할 수 있는 것
→ 질문을 다시 쓸 필요가 있는가
→ 어떤 검색 전략이 적합한가
→ 현재 후보가 질문과 관련 있는가

서버가 결정해야 하는 것
→ 사용자가 볼 수 있는 문서 범위
→ 호출할 수 있는 도구와 인자
→ 최대 실행 시간과 횟수
→ 답변을 외부에 반환할 수 있는가
```

모델에게 권한과 종료 조건까지 맡기면 Agentic RAG가 검색 시스템을 넘어 권한 우회 경로가 될 수 있다.

## 방식을 고르는 기준

### 네 방식의 차이

네 가지 개념은 서로 같은 수준의 기능 이름이 아니다. 무엇을 판단하고 그 판단을 누가 하는지가 다르다.

| 이름 | 무엇을 판단하나 | 누가 정하나 | 논문 |
| --- | --- | --- | --- |
| Self-RAG | 검색 필요성, 문서 관련성, 답변 근거성 | 논문에서는 학습된 모델, 이 글에서는 실행 흐름의 조건 | Asai 외, 2023 |
| Corrective RAG | 검색 결과가 질문에 답하기에 충분한지 | 검색 결과를 평가하는 단계 | Yan 외, 2024 |
| Adaptive RAG | 질문의 성격에 맞는 경로와 비용 | 질문을 분류하는 Router | Jeong 외, 2024 |
| Agentic RAG | 다음 행동(다시 검색, 도구 호출, 종료) | 현재 State를 보는 모델 | - |

Self-RAG와 Corrective RAG는 Agentic RAG 안에서도 구현할 수 있다. 반대로 검색 필요성 판단이 있다고 해서 곧바로 Agentic RAG가 되는 것은 아니다. 이 관계를 구분하지 않으면 이름만 달라지고 실제 책임은 같은 Pipeline이 반복된다.

### 관계를 따라가는 GraphRAG

지금까지의 방식은 검색을 언제, 어떤 경로로 실행할지를 고른다. GraphRAG는 검색하는 구조 자체가 다르다. Vector RAG는 의미적으로 가까운 정보를 찾는 데 적합하다. 하지만 다음과 같은 질문은 성격이 다르다.

> "A팀 담당자의 상급자는 누구인가?"

문서가 다음과 같이 흩어져 있다고 가정해보자.

```text
A팀 담당자 → 김철수

김철수 소속 → 플랫폼개발부

플랫폼개발부장 → 이영희
```

정답을 만들기 위해서는 하나의 문서를 찾는 것이 아니라 여러 관계를 따라가야 한다.

GraphRAG는 문서에서 Entity와 Relationship을 추출하여 다음과 같은 구조로 표현한다.

```text
[A팀]
  ↓ 담당자
[김철수]
  ↓ 소속
[플랫폼개발부]
  ↓ 부장
[이영희]
```

따라서 여러 관계를 연결해야 하는 Multi-hop 질의에 적합하다.

```text
일반적인 사실 검색
→ Vector RAG

여러 Entity의 관계 추적
→ GraphRAG
```

다만 Graph 구축과 관리 비용이 추가되므로 GraphRAG가 Vector RAG의 단순한 상위 버전인 것은 아니다. 질문의 성격이 관계 중심일 때 선택하는 별도의 Retrieval 전략이다.

### 조건부 흐름을 추가하는 순서

검색 품질이 좋지 않은 상태에서 Agentic 분기부터 추가하면 나쁜 검색 결과를 더 많은 단계로 처리하게 될 뿐이다. 먼저 앞 단계의 기준을 확인한 뒤, 실제 실패 지점에만 조건부 흐름을 추가하는 것이 좋다.

```text
기본 RAG
    ↓
문서 출처와 Metadata
    ↓
문서 버전과 멱등적인 적재
    ↓
권한 필터와 답변 상태
    ↓
Golden Set과 회귀 평가
    ↓
Hybrid Search와 Re-ranking
    ↓
Memory와 Tool
    ↓
필요한 곳에만 Agentic 분기
```

## 조건부 RAG를 안전하게 실행하는 조건

다음 조건은 네 방식에 모두 해당한다.

### 외부 데이터 소스

내부 문서에 답이 없을 때 외부 검색으로 넘어갈 수 있다. 하지만 외부 검색을 항상 허용하면 안 된다.

```text
내부 문서 검색 실패
  ↓
외부 검색 정책 확인
  ├─ 금지 → 답변 보류
  └─ 허용 → 외부 검색
                    ↓
                출처와 조회 시각 기록
                    ↓
                  답변 생성
```

질문의 성격에 따라 적합한 검색 경로도 달라진다.

```text
사내 인사 규정
→ 내부 문서

공개 라이브러리 최신 버전
→ 공식 문서와 외부 검색

내 티켓 상태
→ 업무 도구

다른 사용자의 개인정보
→ 권한 확인 또는 거부
```

내부 정책과 외부 자료가 충돌할 때 어떤 출처를 우선할지도 미리 정해야 한다.

### 답변 검증

검색 결과의 관련성이 높아도 생성된 답변이 근거를 벗어날 수 있다. 검증할 항목과 실패했을 때의 처리는 [검색된 문서가 있어도 답변이 틀리는 이유](/posts/rag-grounded-generation/)의 답변 검증에서 다뤘다. 조건부 흐름에서는 여기에 더해 재생성 횟수에 제한을 둬야 한다.

```pseudo
if state.verification_count >= 1:
    return fallback("답변 근거를 확인할 수 없습니다.")
```

검증 실패를 숨기고 계속 재생성하면 비용만 늘고 결과는 좋아지지 않을 수 있다.

### 종료 조건

조건부 RAG에서는 시작 조건보다 종료 조건이 더 중요하다.

```text
최대 반복 횟수
→ 무한 루프 방지

최대 검색 횟수
→ 검색 비용 제한

최대 Rewrite 횟수
→ 무의미한 재검색 방지

최대 도구 호출 횟수
→ 도구 폭주 방지

최대 실행 시간
→ 사용자 지연 제한

최소 관련성 기준
→ 관계없는 답변 방지
```

실행이 끝난 이유도 기록해야 한다.

- ANSWERED
- `NO_RELEVANT_DOCUMENT`
- `NO_EVIDENCE`
- `PERMISSION_FILTERED`
- `MAX_REWRITE_EXCEEDED`
- `MAX_TOOL_CALL_EXCEEDED`
- TIMEOUT
- `VERIFICATION_FAILED`

데이터가 없는 것과 권한이 없는 것과 시스템이 시간 초과된 것은 서로 다른 실패다. 종료 이유를 구분해야 다음 개선 작업도 달라진다.

반복 횟수를 늘리는 것만으로 실패를 해결할 수는 없다. 같은 질문과 같은 문서로 재검색을 반복하면 비용만 증가한다. 재검색을 수행하려면 질문 표현이나 검색기나 데이터 소스 중 적어도 하나가 실제로 달라져야 한다.

### 실행 기록

조건부 RAG는 중간 상태를 기록하지 않으면 디버깅하기 어렵다. 최종 답변만 평가하지 않고 각 단계의 결과를 함께 기록해야 한다.

- 질문 처리 결과
- 검색 전략
- 검색된 후보 수
- 최종 Context 문서 수
- Re-ranking 사용 여부
- 압축 사용 여부
- 답변 상태
- 실패 단계

하나의 실행은 다음처럼 남길 수 있다.

```json
{
  "traceId": "trace-123",
  "originalQuestion": "작년에 말한 휴가 기준이 지금도 같아?",
  "currentQuestion": "현재 휴가 승인 기준과 변경 이력",
  "selectedStrategy": "hybrid",
  "filters": ["tenant", "department", "status"],
  "selectedNodes": [
    "retrieve",
    "gradeDocuments",
    "rewriteQuery",
    "retrieve",
    "gradeDocuments",
    "generate",
    "verifyAnswer"
  ],
  "candidateCount": 18,
  "rerankerUsed": true,
  "finalDocumentCount": 2,
  "finalChunkIds": [
    "company-a:leave-policy:2025-03:9f2c1e7a:section-2:chunk-3",
    "company-a:leave-policy:2024-01:5b80d3f4:section-2:chunk-3"
  ],
  "rewriteCount": 1,
  "searchCount": 2,
  "verificationStatus": "GROUNDED",
  "terminationReason": "ANSWERED",
  "latencyMs": 1240,
  "tokenUsage": 1650
}
```

문서 원문과 개인정보를 그대로 로그에 남기면 안 된다. 문서 ID와 제목과 Score와 짧은 미리보기만 저장하고, 민감한 값은 마스킹하는 정책이 필요하다.

기록이 있으면 Golden Set에서 어떤 모듈을 추가했을 때 어떤 질문이 좋아졌는지 확인할 수 있다. 검색 결과가 나빠졌다면 Pre-Retrieval인지 Retrieval인지 Post-Retrieval인지도 구분할 수 있어야 한다.

## 정리

실패한 질문이 어떤 모습인지에 따라 먼저 볼 방식이 다르다.

| 실패한 모습 | 먼저 볼 방식 |
| --- | --- |
| 검색할 필요가 없는 질문도 검색하거나, 답변이 근거를 벗어남 | Self-RAG |
| 찾은 문서로는 질문에 답하기에 부족함 | Corrective RAG |
| 질문마다 맞는 검색기나 데이터 소스가 다름 | Adaptive RAG |
| 검색과 도구 호출의 순서를 미리 정할 수 없음 | Agentic RAG |
| 여러 문서에 흩어진 관계를 이어야 함 | GraphRAG |

분기를 코드의 조건으로 적을 수 있으면 코드로 정하고, 적을 수 없는 판단만 모델에 맡긴다. 새 분기를 넣을 때는 최대 횟수와 종료 이유를 함께 정한다.

다음 글 [RAG 문서 버전 관리와 인덱스 교체](/posts/rag-production-architecture/)에서는 이 흐름이 검색하는 문서와 인덱스를 운영하는 방법을 다룬다.
