---
title: "RAG의 기본 구조와 Spring AI 구현"
date: 2026-09-19T15:34:25.960+09:00
series: rag
description: "Ingest, Retrieval, Generation으로 나눈 RAG의 기본 구조와 단계 사이의 계약, Spring AI 구현, 기본형이 실패하는 지점."
---

LLM에 우리 회사의 휴가 승인자가 누구인지 물으면 모른다고 하거나, 일반적인 회사의 규정을 그럴듯하게 답한다. LLM은 학습된 지식을 바탕으로 답변을 생성하므로 학습 이후 생성된 정보, 기업 내부 문서, 개인이 보유한 데이터와 같이 모델의 학습 범위 밖에 있는 정보에는 직접 접근할 수 없다. 이러한 한계를 보완하기 위한 대표적인 방법이 RAG(Retrieval-Augmented Generation)다.

이 시리즈에서는 기본형 RAG를 먼저 만들고 문서 나누기, 검색, 답변의 근거, 평가, 조건부 흐름, 문서와 인덱스 운영의 순서로 보완한다. 첫 글에서는 RAG를 문서를 준비하는 Ingest와 질문을 처리하는 Retrieval, Generation으로 나누고, 각 단계가 주고받는 값을 정한 뒤 같은 구조를 Spring AI로 구현한다. Vector를 데이터베이스에 저장하고 검색하는 방법은 [pgvector로 살펴보는 RDBMS 벡터 검색](/posts/pgvector/)에서 다뤘다.

## RAG의 기본 구조

RAG는 모델 자체를 다시 학습시키는 대신, 사용자의 질문과 관련된 외부 정보를 검색한 뒤 이를 질문과 함께 LLM에 전달한다.

```text
사용자 질문
    ↓
관련 문서 검색
    ↓
질문 + 검색된 근거
    ↓
LLM
    ↓
근거 기반 답변
```

RAG는 모델에게 새로운 지식을 기억시키지 않는다. 답변 시점에 질문에 필요한 근거를 찾아 필요한 만큼만 Context로 제공한다.

RAG는 크게 문서를 준비하는 Ingest 과정과 실제 질문을 처리하는 Retrieval, Generation 과정으로 나눌 수 있다.

```text
                 [Ingest]

원본 문서
   ↓
문서 읽기
   ↓
Chunking
   ↓
Metadata
   ↓
Embedding
   ↓
Vector Store


              [Retrieval]

사용자 질문
   ↓
질문 임베딩
   ↓
문서 검색
   ↓
관련 Chunk


             [Generation]

질문 + 관련 Chunk
   ↓
LLM
   ↓
답변
```

문서를 저장하는 과정과 질문을 처리하는 과정은 실행 시점이 다르다. 문서는 새로운 파일이 추가되거나 내용이 변경될 때 처리하면 된다. 반면 질문은 사용자가 요청할 때마다 검색하고 답변해야 한다. 이 둘을 분리하면 매 질문마다 모든 문서를 다시 처리하지 않아도 된다.

## 문서를 준비하는 Ingest 과정

먼저 PDF, Markdown, HTML, 데이터베이스와 같은 원본을 읽는다. 문서의 형식은 달라도 RAG 내부에서는 다음과 같은 구조로 다룰 수 있다.

```text
Document
├─ content
└─ metadata
```

문서의 내용만 저장하면 나중에 출처와 버전과 권한을 관리하기 어렵다. 따라서 다음과 같은 Metadata를 함께 저장한다.

```json
{
  "source": "hr/leave-policy.pdf",
  "title": "휴가 정책",
  "version": "2025-03",
  "documentType": "POLICY",
  "department": "HR",
  "tenantId": "company-a"
}
```

### Chunk로 나누고 Vector로 바꾸기

읽은 문서는 검색에 적합한 크기의 Chunk로 나눈다. 너무 크게 나누면 여러 주제가 하나의 Vector에 섞이고, 너무 작게 나누면 질문에 필요한 문맥이 사라진다. 나누는 기준은 [문서를 어떻게 나눌 것인가](/posts/rag-chunking/)에서 다룬다.

각 Chunk는 Embedding Model을 통해 Vector로 변환된다.

```text
"휴가 신청 방법"

        ↓

[0.12, -0.31, 0.88, ...]
```

Vector는 텍스트의 의미를 숫자로 표현한 값이다. 질문도 같은 Embedding Model을 사용해 Vector로 변환한다. 같은 공간에 놓인 질문 Vector와 문서 Vector의 거리를 비교하면 의미적으로 가까운 문서를 찾을 수 있다.

### 원문과 Metadata를 함께 저장하기

마지막으로 Vector와 원문과 Metadata를 Vector Store에 저장한다.

```text
Chunk
  ↓
Embedding
  ↓
Vector + Content + Metadata
  ↓
Vector Store
```

Vector Store에 저장되는 값은 Vector 하나가 아니다. 검색 결과가 답변의 근거로 사용되려면 원본 문서의 위치와 버전과 권한까지 다시 추적할 수 있어야 한다.

```json
{
  "id": "company-a:leave-policy:2025-03:9f2c1e7a:section-2:chunk-3",
  "documentId": "leave-policy",
  "content": "연차 휴가는 팀 리더의 승인을 받아야 한다.",
  "embedding": [0.12, -0.31, 0.88],
  "metadata": {
    "version": "2025-03",
    "sectionPath": ["휴가 정책", "승인 기준"],
    "status": "ACTIVE",
    "tenantId": "company-a"
  }
}
```

`id`는 테넌트, 문서, 버전, 내용의 Hash, 절, Chunk 순서를 이어 만든 값이다. 이렇게 만드는 이유는 [RAG 문서 버전 관리와 인덱스 교체](/posts/rag-production-architecture/)의 멱등적인 적재에서 설명한다. `content`는 모델이 읽을 근거이고, `metadata`는 그 근거를 해석하고 통제하기 위한 값이다. Embedding을 다시 계산할 수는 있지만, 어떤 원문에서 만들어졌는지 알 수 없는 Vector는 답변의 출처로 사용하기 어렵다. 검색 레코드에는 원문과 Metadata를 함께 보존해야 한다.

## 질문을 처리하는 Retrieval 과정

사용자의 질문이 들어오면 질문을 먼저 Vector로 변환한다.

```text
질문
"퇴사할 때 회사 노트북을 어떻게 돌려줘?"

        ↓

질문 Vector

        ↓

Vector Search

        ↓

관련 Chunk
"퇴직자는 지급받은 업무용 장비를 반환해야 한다."
```

Vector Search는 문자열이 완전히 일치하지 않더라도 의미가 비슷한 문서를 찾는다.

검색 결과에는 보통 문서 내용과 함께 검색 점수와 Metadata가 포함된다.

```json
{
  "content": "퇴직자는 지급받은 업무용 장비를 반환해야 한다.",
  "score": 0.84,
  "metadata": {
    "source": "asset-policy.pdf",
    "version": "2025-03"
  }
}
```

여기서 score는 답변의 정답 점수가 아니다. 질문 Vector와 문서 Vector가 얼마나 가까운지를 나타내는 값이다. 따라서 score가 높다고 해서 해당 문서가 반드시 질문에 답할 수 있는 것은 아니다.

### Score와 근거의 충분성

다음 두 문서는 질문과 높은 의미적 유사도를 가질 수 있다.

> 질문: 휴가 승인자는 누구인가?
>
> 문서 A: 휴가 신청은 사내 포털에서 진행한다.
> 문서 B: 휴가 신청은 팀 리더의 승인을 받아야 한다.

문서 A는 휴가라는 주제를 공유하지만 질문의 조건에 답하지 않는다. Vector Search는 주제의 유사성을 계산할 수 있지만, 문서가 질문의 주장을 실제로 뒷받침하는지까지 보장하지 않는다. 따라서 검색 결과는 정답이 아니라 후보 근거다.

```text
Score
→ 후보를 정렬하는 신호

관련성 판단
→ 질문에 필요한 내용을 포함하는지 확인

근거성 판단
→ 최종 답변의 주장을 뒷받침하는지 확인
```

이 세 값을 하나로 취급하면 Score가 높은 문서를 답변에 무조건 포함하게 된다.

### Top-K와 Metadata Filter

검색 결과는 보통 Top-K 방식으로 가져온다.

```text
전체 문서
    ↓
질문과 가까운 문서 검색
    ↓
Top-K Chunk
```

필요하다면 Metadata Filter를 함께 사용할 수 있다.

```text
전체 Vector Store
    ↓
- department = HR
- version = 2025-03
    ↓
Vector Search
```

특정 부서나 테넌트의 문서만 검색해야 하는 경우 Metadata Filter는 검색 최적화가 아니라 접근 범위를 제어하는 장치가 된다.

## 근거로 답변하는 Generation 과정

### 검색된 근거를 Context로 전달하기

검색된 Chunk는 질문과 함께 LLM에 전달된다.

```text
[Context]

퇴직자는 지급받은 업무용 장비를
퇴직일까지 반환해야 한다.

[Question]

퇴사할 때 노트북은 언제까지 반납해야 하나요?
```

이때 생성 모델이 검색된 Context 밖의 내용을 추측하지 않도록 지시해야 한다.

- 제공된 Context를 근거로 답변한다.
- Context에 없는 내용은 추측하지 않는다.
- 답변을 확인할 수 없다면 확인할 수 없다고 말한다.

검색 결과가 없다면 일반적인 답변을 생성하지 않는 것이 좋다.

- 관련 문서를 찾지 못했습니다.
- 제공된 문서에서는 답변을 확인할 수 없습니다.

문서가 없는데도 LLM을 호출하면 모델의 일반 지식이나 추측이 답변에 섞일 수 있다.

### 답변과 함께 상태와 출처 반환하기

RAG의 답변 결과에는 답변 내용뿐 아니라 상태와 출처도 함께 포함하는 것이 좋다. 답변 문자열만 반환하면 다음 질문에 답하기 어렵다.

- 답변에 사용한 문서는 무엇인가?
- 근거가 부족해서 답변을 보류한 것인가?
- 검색 장애 때문에 답변하지 못한 것인가?

```json
{
  "answer": "퇴직일까지 회사에서 지급받은 노트북을 반환해야 합니다.",
  "status": "ANSWERED",
  "sources": [
    {
      "source": "asset-policy.pdf",
      "version": "2025-03"
    }
  ]
}
```

출처는 LLM이 생성한 문장을 그대로 사용하는 것이 아니라, Context에 실제로 넣은 문서의 Metadata에서 만드는 것이 안전하다.

## 단계 사이의 계약

RAG를 직접 구성할 때는 각 단계가 어떤 값을 받고 어떤 값을 반환하는지 정하는 것이 먼저다. 특히 Generation은 검색된 문서가 있다는 사실만 전달받아서는 부족하다. 답변에 사용할 수 있는 문서의 범위와 답변할 수 없는 경우와 출처를 반환하는 규칙도 함께 정의해야 한다. 단계마다 받는 값과 돌려주는 값은 다음과 같다.

| 단계 | 받는 값 | 돌려주는 값 |
| --- | --- | --- |
| Ingest | 원본 문서 | Chunk, Embedding, Metadata |
| Retrieval | 질문, 사용자 권한 필터 | Evidence 후보, Score, Metadata |
| Generation | `originalQuestion`, `filteredDocuments`, `documentMetadata`, `answerPolicy` | `answer`, `status`, `sources`, `unsupportedClaims` 또는 `verificationResult` |

이 계약이 있으면 Vector Store를 바꾸거나 검색 전략을 추가해도 Generation의 책임은 달라지지 않는다. 반대로 계약이 없으면 검색 결과와 답변 생성이 하나의 코드에 섞이고, 어느 단계에서 실패했는지 확인하기 어려워진다.

## 의사 코드로 보는 전체 흐름

### Ingest

프레임워크와 관계없는 형태로 Ingest 과정을 표현하면 다음과 같다.

```pseudo
def ingest(source):
    documents = loader.load(source)

    for document in documents:
        chunks = splitter.split(document.content)

        for index, chunk in enumerate(chunks):
            record = {
                "id": make_id(document, index),
                "content": chunk,
                "embedding": embed(chunk),
                "metadata": document.metadata
            }

            vector_store.upsert(record)
```

### 질문 처리

질문 처리 과정은 다음과 같다.

```pseudo
def answer(question, user_context):
    filters = build_permission_filter(user_context)
    query_vector = embed(question)

    documents = vector_store.search(
        query_vector,
        top_k = 5,
        filters = filters
    )

    if documents is empty:
        return no_answer(status = "NO_RELEVANT_DOCUMENT")

    context = build_context(documents)
    answer = generator.generate(
        question = question,
        context = context,
        instruction = grounded_instruction
    )

    return {
        "answer": answer,
        "status": "ANSWERED",
        "sources": extract_sources(documents)
    }
```

`grounded_instruction`은 Context 밖의 내용을 추측하지 말라는 앞의 지시다. 이 코드는 답변을 검증하지 않으므로 결과에 `verificationResult`가 없다. 검증 결과는 답변을 검증하는 단계에서 붙인다.

## Spring AI로 구현하는 기본 RAG

Spring AI는 RAG를 구성하는 요소들을 Spring 애플리케이션에서 사용할 수 있도록 추상화한다. 이 절의 코드는 Spring AI 2.0.0, Spring Boot 4.1.0 기준이다.

```text
문서 읽기 → DocumentReader
문서 분할 → TextSplitter
임베딩 → EmbeddingModel
벡터 저장과 검색 → VectorStore
RAG 처리 → Advisor
LLM 호출 → ChatClient
```

덕분에 개발자는 각 모델이나 Vector DB의 세부 API를 직접 연결하기보다 RAG Pipeline의 구성 자체에 집중할 수 있다.

### 문서를 VectorStore에 저장하기

가장 기본적인 Ingest 코드는 다음과 같이 구성할 수 있다.

```java
@Service
@RequiredArgsConstructor
public class IngestService {

    private final VectorStore vectorStore;

    public void ingest(Resource file) {

        // Read
        List<Document> documents =
                new TikaDocumentReader(file).get();

        // Split
        var splitter = TokenTextSplitter.builder()
                .withChunkSize(800)
                .build();

        List<Document> chunks =
                splitter.apply(documents);

        // Embed + Store
        vectorStore.add(chunks);
    }
}
```

코드는 간단하지만 실제 흐름은 다음과 같다.

```text
DocumentReader
      ↓
Document
      ↓
TextSplitter
      ↓
Chunk
      ↓
EmbeddingModel
      ↓
VectorStore
```

`vectorStore.add()`를 호출하면 연결되어 있는 Embedding Model을 통해 Document를 Vector로 변환하고 저장하는 과정이 수행된다. 문서 ID나 부서 같은 Metadata를 함께 저장하려면 `ingest()`가 그 값을 인자로 받아, `add()`를 호출하기 전에 각 Chunk에 넣는다.

```java
for (Document chunk : chunks) {
    chunk.getMetadata().put("documentId", documentId);
    chunk.getMetadata().put("department", department);
    chunk.getMetadata().put("version", version);
}

vectorStore.add(chunks);
```

문서 이름인 `source`는 `TikaDocumentReader`가, Chunk 순서인 `chunk_index`는 `TokenTextSplitter`가 넣어 준다. Metadata는 나중에 특정 문서나 부서, 버전 등으로 검색 범위를 제한하거나 출처를 표시하는 데 활용할 수 있다.

### 질문을 RAG로 처리하기

Spring AI에서는 `QuestionAnswerAdvisor`를 이용해 기본적인 Retrieval과 Context 주입 과정을 추상화할 수 있다.

```java
@Configuration
public class AiConfig {

    @Bean
    public ChatClient chatClient(
            ChatClient.Builder builder,
            VectorStore vectorStore) {

        return builder
                .defaultSystem("""
                    제공된 문서를 근거로 답변하세요.
                    근거가 없다면 모른다고 답하세요.
                    """)
                .defaultAdvisors(
                        QuestionAnswerAdvisor.builder(vectorStore)
                                .build()
                )
                .build();
    }
}
```

이후 Service에서는 일반적인 `ChatClient` 호출만 수행한다.

```java
@Service
@RequiredArgsConstructor
public class RagService {

    private final ChatClient chatClient;

    public String ask(String question) {

        return chatClient.prompt()
                .user(question)
                .call()
                .content();
    }
}
```

애플리케이션 코드에서는 단순한 모델 호출처럼 보이지만 내부에서는 다음 흐름이 수행된다.

```text
사용자 질문
      ↓
ChatClient
      ↓
QuestionAnswerAdvisor
      ↓
VectorStore 검색
      ↓
관련 Chunk
      ↓
질문 + Context
      ↓
ChatModel
      ↓
답변
```

이 코드는 답변 문자열만 돌려준다. 앞에서 정한 상태와 출처, 권한 필터는 들어 있지 않다.

## 기본형 RAG가 실패하는 지점

기본 RAG의 구조는 단순하지만 실제 서비스에서는 이 과정 곳곳에서 검색 실패가 발생할 수 있다.

- 문서가 검색하기 좋은 형태가 아닐 수 있다.
- 질문이 검색하기 좋은 형태가 아닐 수 있다.
- Vector Search가 정확한 코드나 숫자를 놓칠 수 있다.
- 검색 결과가 같은 문서를 반복해서 반환할 수 있다.
- 정답 문서를 찾았지만 오래된 버전일 수 있다.
- 검색된 문서가 있어도 LLM이 문서에 없는 내용을 추가할 수 있다.
- 단순한 유사도 검색만으로 해결하기 어려운 질문이 있다.

이 문제들은 문서를 준비할 때 생기는 것과 질문을 처리할 때 생기는 것으로 나눌 수 있다. Ingest의 목표는 원본 문서를 검색 가능한 형태로 안정적으로 저장하는 것이다. Query의 목표는 현재 질문에 필요한 근거를 제한된 시간 안에 찾아 답변으로 연결하는 것이다. 두 과정은 같은 문서를 사용하지만 실패하는 이유가 다르다.

```text
Ingest 실패
→ 문서가 읽히지 않음
→ Chunk 경계가 잘못됨
→ Metadata가 사라짐
→ Embedding과 원문이 서로 다른 버전임

Query 실패
→ 질문과 검색 표현이 맞지 않음
→ 필요한 문서가 상위 결과에 없음
→ 권한 필터가 잘못 적용됨
→ 검색된 근거가 답변 Context에서 사라짐
```

문서가 잘못 저장된 문제를 Query Rewrite로 해결할 수는 없다. 반대로 질문이 모호한 문제를 Chunk Size만 바꾸어서 해결할 수도 없다. RAG를 개선할 때 먼저 어느 실행 시점에서 문제가 발생했는지를 나누어야 하는 이유다.

RAG를 고도화할 때는 어떤 단계에서 실패했는지 확인하고 그 단계만 개선한다. 실패마다 먼저 볼 기법은 [벡터 검색만으로 충분하지 않다면](/posts/rag-hybrid-search/)의 선택 기준에 모았다.

## 정리

- 답변이 틀리면 Vector Store에 저장된 Chunk를 먼저 읽어 본다. 원문이 깨졌거나 출처와 버전이 없으면 Ingest를 고친다.
- 저장된 Chunk에 답이 있는데 검색 결과에 없으면 Retrieval을, 검색 결과에 있는데 답변이 다르면 Generation을 고친다.
- `QuestionAnswerAdvisor`는 답변 문자열만 필요할 때 바로 쓸 수 있다. 출처를 화면에 표시하거나 부서마다 볼 수 있는 문서가 다르면, 상태와 출처를 돌려주고 권한 필터를 거는 코드를 먼저 더한다.

다음 글 [문서를 어떻게 나눌 것인가](/posts/rag-chunking/)에서는 이후 모든 단계에 영향을 주는 Chunk의 크기와 경계를 다룬다.
