---
title: "문서를 어떻게 나눌 것인가"
date: 2026-09-19T15:34:26.327+09:00
series: rag
description: "Chunk 크기에 따른 문제와 Chunking 전략, 문맥 보존, Metadata 저장."
---

RAG를 만들 때 가장 먼저 바꾸고 싶어지는 것은 Embedding Model이나 LLM이다. 그런데 같은 문서와 같은 모델을 사용하더라도 문서를 어떤 단위로 나누었는지에 따라 검색 결과가 달라진다. 검색 결과가 좋지 않으면 모델을 바꾸기 전에 다음 질문부터 확인해야 한다.

> 문서가 검색하기 좋은 형태로 저장되어 있는가?

문서가 검색하기 좋은 형태가 아니라면 이후 단계에서 검색 전략을 아무리 바꾸어도 한계가 있다.

이번 글에서는 문서를 왜 Chunk로 나누는지, 문서의 구조에 따라 어떤 분할 전략을 사용할 수 있는지, Metadata를 왜 함께 저장해야 하는지를 살펴본다.

## Chunk는 검색 단위다

문서 전체를 하나의 Vector로 만들면 문서 안의 여러 주제가 하나의 의미로 섞인다. 다음과 같은 문서가 있다고 하자.

- 휴가 신청 방법
- 휴가 승인 기준
- 병가 처리 절차
- 휴직 제도
- 경비 정산

이 문서를 하나의 Vector로 저장하면 휴가 신청 방법을 검색해도 문서 전체가 검색된다. 질문에 필요한 내용은 포함되어 있을 수 있지만, 필요한 문장만 가져온 것은 아니다. 문서가 길어질수록 질문과 관계없는 내용이 Context에 많이 포함된다. 그래서 원본 문서를 여러 개의 Chunk로 나눈다.

```text
원본 문서
    ↓
- 휴가 신청 방법
- 휴가 승인 기준
- 병가 처리 절차
- 휴직 제도
- 경비 정산
```

Chunk는 단순한 문자열 조각이 아니다. 검색 결과로 반환되고, LLM의 Context에 들어가고, 답변의 근거로 사용되는 기본 단위다.

### 좋은 Chunk의 조건

좋은 Chunk는 다음 세 가지 조건을 함께 만족한다.

```text
스스로 이해할 수 있어야 한다.
→ 앞 문장을 보지 않아도 핵심 대상을 알 수 있어야 한다.

검색으로 구분될 수 있어야 한다.
→ 다른 Chunk와 의미가 지나치게 섞이지 않아야 한다.

원문으로 추적할 수 있어야 한다.
→ 문서와 절과 버전을 다시 확인할 수 있어야 한다.
```

예를 들어 다음 Chunk는 검색 결과로는 짧지만 근거로 사용하기 어렵다.

> 이 경우에는 14일 이내에 처리한다.

대상이 무엇인지와 어떤 조건에 대한 기간인지 알 수 없기 때문이다. Chunk의 길이보다 중요한 것은 질문에 필요한 대상과 조건과 예외가 함께 남아 있는지다. 검색 결과만 보아도 다음 질문에 답할 수 있어야 한다.

> 이 내용은 어떤 문서의 어느 위치에서 왔고, 어떤 질문에 사용할 수 있는가?

## Chunk가 너무 작다면

Chunk를 작게 만들면 검색의 정밀도는 높아질 수 있다. 하지만 문맥이 분리될 수 있다.

> Chunk A
> "계약을 해지할 수 있다."
>
> Chunk B
> "단, 서면 통보 후 14일이 경과해야 한다."

두 Chunk가 따로 검색되면 B가 무엇을 설명하는지 알기 어렵다. 작은 Chunk는 다음과 같은 상황에서 문제가 된다.

- 조건과 예외 조항이 떨어지는 경우
- 표의 제목과 값이 분리되는 경우
- 질문과 답변이 서로 다른 Chunk에 있는 경우
- 코드의 설명과 코드 블록이 분리되는 경우

따라서 Chunk를 작게 나누는 것만으로 검색 품질이 좋아지는 것은 아니다. 질문에 필요한 문맥이 하나의 검색 단위에 함께 있어야 한다.

## Chunk가 너무 크다면

반대로 Chunk를 크게 만들면 문맥은 풍부해진다. 하지만 질문과 관계없는 내용도 함께 검색된다.

- 계약 기간
- 계약 해지
- 손해배상
- 비밀유지
- 개인정보

사용자는 계약 해지에 대해 질문했는데, Context에는 계약서 전체의 내용이 들어갈 수 있다. 이 경우 다음 문제가 생긴다.

- 검색 결과의 관련성이 낮아진다.
- 입력 토큰과 비용이 늘어난다.
- 중요한 문장이 긴 Context 속에 묻힌다.
- 서로 다른 조건이 하나의 답변에 섞일 수 있다.

결국 Chunking에는 작은 Chunk와 큰 Chunk 사이의 Trade-off가 존재한다.

```text
작은 Chunk
→ 검색 정밀도는 높음
→ 문맥은 부족함

큰 Chunk
→ 문맥은 풍부함
→ 검색 결과에 불필요한 내용이 포함됨
```

## Chunking 전략

### 고정 길이로 나누기

가장 단순한 방법은 일정한 길이로 문서를 나누는 것이다.

```pseudo
chunks = split_by_length(
    text,
    chunk_size = 800,
    overlap = 120
)
```

고정 길이 분할은 구현하기 쉽고 많은 문서를 빠르게 처리할 수 있다. 하지만 문장이나 표의 중간에서 끊길 수 있다. 그래서 Chunk 사이에 일부 문장을 겹치는 Overlap을 둘 수 있다.

![Chunk 1은 A부터 F까지, Chunk 2는 E부터 J까지 담아 E와 F가 겹치는 구조](./images/rag-chunking-1.svg)

Overlap은 경계에서 문맥이 끊기는 문제를 줄여준다. 하지만 Overlap을 크게 만들수록 같은 내용이 여러 번 저장되고 검색 결과에도 중복이 늘어난다. 따라서 Chunk Size와 Overlap은 함께 실험해야 한다.

### 문서 구조에 따라 나누기

모든 문서를 같은 길이로 나누는 것이 항상 좋은 방법은 아니다. 문서의 형식에 따라 의미가 유지되는 경계가 다르기 때문이다.

```text
FAQ
→ 질문 + 답변

일반 문서
→ 문장 / 문단

계약서
→ 조항

규정
→ 장 / 절 / 조

기술 문서
→ Section
```

Markdown이나 HTML처럼 제목 구조가 있는 문서는 Heading 경로를 보존하는 것이 좋다.

```text
문서: 인사 규정
경로: 휴가 정책 > 휴가 승인 기준

연차 휴가는 팀 리더의 승인을 받은 후 사용할 수 있다.
```

본문만 저장하는 것보다 어떤 문서의 어떤 절에 속하는지 함께 보존하는 편이 검색과 답변에 유리하다.

### PDF와 표를 처리할 때

PDF는 화면에서 보이는 구조와 추출된 Text의 구조가 다를 수 있다. 다음과 같은 문제가 자주 발생한다.

- 두 개의 열이 섞인다.
- 머리글과 바닥글이 반복된다.
- 표의 열 순서가 깨진다.
- 페이지 경계에서 문장이 끊긴다.
- 이미지로 된 글자가 추출되지 않는다.

따라서 PDF는 바로 Chunking하기보다 추출 결과를 먼저 확인해야 한다.

```text
PDF
    ↓
페이지별 Text 확인
    ↓
머리글과 바닥글 제거
    ↓
표와 목록 복원
    ↓
문서 구조 복원
    ↓
Chunking
```

표는 행 단위로 변환하거나 질문에 필요한 열 이름을 반복해서 넣을 수 있다.

- 항목: 휴가 종류
- 대상: 연차
- 승인자: 팀 리더
- 신청 경로: 사내 포털

표의 시각적 배치가 사라지더라도 질문에 필요한 관계가 남아 있어야 한다.

문서의 시각적 경계와 의미의 경계가 항상 일치하는 것은 아니다. 페이지가 바뀌었다고 문장이 끝나는 것은 아니고, 제목이 바뀌었다고 이전 조건이 사라지는 것도 아니다. 반대로 하나의 표 안에서도 행마다 서로 다른 질문에 답하는 경우가 있다. 따라서 문서 구조를 복원할 때는 다음을 함께 확인해야 한다.

- 표의 제목과 열 이름이 각 행에 연결되어 있는가?
- 조항의 예외와 단서가 본문과 함께 남아 있는가?
- 페이지 경계에서 문장이 잘리지 않았는가?
- Heading 경로가 Chunk Metadata에 보존되어 있는가?

## Chunk 문맥을 보존하기

### Contextual Retrieval

Chunk만 보았을 때 문맥이 부족한 경우가 있다.

> 이 경우에는 14일 이내에 반환해야 한다.

이 문장만 보면 무엇을 반환하는지 알기 어렵다. 이때 Chunk가 원본 문서의 어떤 문맥에 속하는지 설명하는 내용을 앞에 붙일 수 있다.

```text
[퇴직자 자산 반납 규정]

본 문서는 퇴직자가 회사에서 지급받은
업무용 장비를 반환하는 절차를 설명한다.

이 경우에는 14일 이내에 반환해야 한다.
```

이 방법은 Anthropic이 2024년에 Contextual Retrieval이라는 이름으로 소개했다. 원래 방법은 LLM에 문서 전체와 Chunk를 함께 주고 짧은 설명(보통 50~100토큰)을 만들게 한 뒤, 그 설명을 Chunk 앞에 붙여 Embedding과 BM25 색인에 모두 쓴다.

이처럼 Contextual Retrieval은 질문을 수정하는 것이 아니라, 검색 대상인 Chunk 자체를 검색하기 좋은 형태로 개선하는 방법이다. 다만 원문에 없는 사실을 추가하면 안 된다. 문서의 제목과 경로와 확인 가능한 요약 정도만 보강하는 것이 안전하다.

### Parent-Child Retrieval

앞에서 본 작은 Chunk와 큰 Chunk의 Trade-off는 검색 단위와 LLM에 전달할 단위를 분리하면 줄일 수 있다. 이 방법이 Parent-Child Retrieval이다.

```text
Parent
├─ Child
├─ Child
├─ Child
└─ Child
```

검색은 작은 Child를 사용한다.

```text
질문
    ↓
Child 검색
    ↓
parentId
    ↓
Parent 또는 인접 Chunk
    ↓
LLM
```

즉 검색은 작은 단위로 정밀하게 수행하고, 생성에는 충분한 문맥을 제공하는 방식이다. Parent 전체를 항상 전달하면 Context가 다시 커질 수 있다. 검색된 Child가 속한 절이나 앞뒤 Chunk만 확장하는 방식도 함께 고려할 수 있다.

## Metadata를 함께 저장하기

각 Chunk에는 원본 문서와 위치, 버전, 권한을 나타내는 Metadata를 함께 저장한다.

```json
{
  "documentId": "leave-policy",
  "source": "hr/leave-policy.pdf",
  "title": "휴가 정책",
  "version": "2025-03",
  "effectiveFrom": "2025-03-01",
  "department": "HR",
  "documentType": "POLICY",
  "tenantId": "company-a",
  "chunkIndex": 3,
  "parentId": "leave-policy-section-2"
}
```

Metadata는 다음과 같은 역할을 한다.

- 검색 범위 제한
- 문서 버전 선택
- 권한 필터 적용
- 답변 출처 생성

### Metadata를 역할별로 나누기

Metadata를 하나의 평평한 값 목록으로만 보면 어떤 값이 검색 필터이고 어떤 값이 출처 정보인지 구분하기 어렵다.

```text
Identity
→ documentId, chunkId, source

Structure
→ sectionPath, page, chunkIndex, parentId

Lifecycle
→ version, effectiveFrom, effectiveTo, status

Access
→ tenantId, department, accessScope

Provenance
→ parserVersion, embeddingModel, ingestedAt
```

문서가 같은 내용인지 비교할 때는 Identity와 Version이 필요하고, 권한을 적용할 때는 Access가 필요하다. 검색 결과를 재현할 때는 Embedding Model과 적재 시점이 필요하다.

모든 Metadata를 Vector에 포함시키는 것도 적절하지 않다. 권한과 상태처럼 반드시 먼저 적용해야 하는 값은 Metadata Filter로 처리하고, 제목과 경로처럼 의미 검색에 도움이 되는 값은 Chunk의 검색 텍스트에 포함할지 별도로 판단해야 한다.

예를 들어 현재 활성화된 문서만 검색하려면 다음과 같은 조건이 필요하다.

```pseudo
filters = {
    "tenantId": authenticated_user.tenant_id,
    "department": allowed_departments,
    "status": "ACTIVE"
}

results = vector_store.search(
    query_vector,
    filters = filters
)
```

권한과 관련된 Metadata는 사용자가 입력한 질문에서 가져오면 안 된다. 인증 정보와 서버 정책으로 허용 범위를 계산하는 방법은 [검색된 문서가 있어도 답변이 틀리는 이유](/posts/rag-grounded-generation/)의 권한 필터에서 다룬다.

문서의 버전과 적용 기간, 같은 문서를 다시 적재할 때의 Chunk ID와 적재 상태는 [RAG 문서 버전 관리와 인덱스 교체](/posts/rag-production-architecture/)에서 다룬다.

## Chunking 설정을 비교하는 방법

### 평가 목표를 먼저 정하기

설정을 비교하는 목적은 Chunk Size 하나를 정하는 것이 아니라, 어떤 품질을 보존할지 정하는 것이다.

```text
정답 문서를 놓치지 않는 것이 중요한가?
→ Retrieval Recall

관계없는 문서를 줄이는 것이 중요한가?
→ Context Precision

조건과 예외를 답변에 유지하는 것이 중요한가?
→ Faithfulness와 Answer Correctness

짧은 Context와 낮은 비용이 중요한가?
→ Context Length와 Latency
```

하나의 지표만 높이는 Chunking은 다른 품질을 떨어뜨릴 수 있다.

Chunk Size는 정답을 외워서 적용하는 값이 아니다. 질문 세트를 준비하고 여러 설정을 비교해야 한다.

- 설정 A: 400 / overlap 40
- 설정 B: 800 / overlap 120
- 설정 C: 문단 기준
- 설정 D: Section 기준 + 인접 Chunk 확장

각 설정에서 다음을 확인한다.

- 정답 문서가 검색되었는가
- 질문에 필요한 문장이 같은 Chunk에 있는가
- 중복 Chunk가 많이 검색되는가
- Context 길이가 지나치게 커지지 않는가
- 답변이 문서의 조건과 예외를 유지하는가

평균 검색 점수만 보고 결정하면 안 된다. 어떤 질문이 좋아졌고 어떤 질문이 나빠졌는지 확인해야 실제 Chunking 전략을 선택할 수 있다.

### 같은 질문으로 비교하기

설정을 비교할 때는 질문과 문서와 검색 모델을 고정하고 Chunking 설정만 바꾸는 편이 좋다.

```text
고정
→ 평가 질문
→ 원본 문서
→ Embedding Model
→ 검색 방식

변경
→ Chunk Size
→ Overlap
→ 구조 기반 분할 여부
→ Parent 확장 범위
```

여러 조건을 한 번에 바꾸면 결과가 좋아져도 어떤 변경이 영향을 주었는지 알 수 없다. 또한 검색 결과만 보지 말고 최종 Context와 답변까지 확인해야 한다. 정답 문서가 검색되었지만 필요한 문장이 다른 Chunk에 떨어져 있거나, Parent 확장 과정에서 관계없는 내용이 추가될 수 있기 때문이다.

다음 글 [벡터 검색만으로 충분하지 않다면](/posts/rag-hybrid-search/)에서는 이렇게 준비한 문서를 Vector Search와 Keyword Search와 Hybrid Search로 어떻게 찾을지 살펴보자.
