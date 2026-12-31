---
title: "Spring AI Advisor"
date: 2026-08-22T19:22:23.091+09:00
series: ai
description: "모델 호출 앞뒤의 공통 처리를 맡는 Advisor의 구조와 실행 순서, RAG와 Memory 조립."
---

모델을 호출하는 Service Method마다 안전 검사, 대화 이력 조회, 문서 검색, 사용량 기록을 적으면 같은 코드가 여러 곳에 흩어진다. 한곳에 모으더라도 순서를 잘못 두면 차단할 입력이 대화 이력에 먼저 저장될 수 있다.

[Tool Calling](/posts/tool-calling-agent-mcp/)과 [AI Agent와 MCP](/posts/ai-agent-mcp/)에서는 주로 **모델이 어떤 기능을 사용할 수 있는가?**를 다뤘다. 이 글에서는 모델 호출 앞뒤의 공통 처리를 맡는 Spring AI의 Advisor를 다룬다. Advisor의 구조와 구현을 먼저 보고, 실행 순서를 정한 뒤 RAG와 Memory를 조립한다. 마지막에는 RAG, Tool, Agent, MCP, Advisor를 합친 전체 구조를 본다. 이 글의 코드는 Spring AI 2.0.0, Spring Boot 4.1.0 기준이다.

## Advisor의 역할

실제 AI Application에서는 모델 호출 전후에도 반복되는 작업들이 많다. 예를 들면 다음과 같다.

- 대화 Memory 조회
- RAG 검색
- 입력 안전 검사
- Prompt 보강
- Logging
- Token 측정
- 응답 후처리

이런 코드를 모든 Service Method에서 직접 처리한다면 AI 관련 공통 로직이 여기저기 흩어지게 된다.

```java
checkSafety();

loadMemory();

retrieveDocuments();

chatClient.prompt(...);

saveMemory();

recordUsage();
```

Spring AI에서는 이런 공통 처리를 `Advisor`로 분리할 수 있다. Tool은 모델이 할 수 있는 일을 늘리고, Advisor는 모델 호출이 거치는 과정을 구성한다.

```text
ChatClient
  ▼
Advisor Chain
  ▼
LLM
  ▼
Tool이 필요한가?
  ▼
Tool Call
```

## Advisor Chain

Advisor는 `ChatClient` 요청과 응답 흐름을 감싼다.

```text
Request
   ↓
Advisor A
   ↓
Advisor B
   ↓
Advisor C
   ↓
ChatModel
   ↓
Advisor C
   ↓
Advisor B
   ↓
Advisor A
   ↓
Response
```

Spring AOP를 이해하고 있다면 발상 자체는 익숙하다.

```text
Spring AOP
→ Business Method 실행 전후에 공통 관심사 적용

Spring AI Advisor
→ AI 요청·응답 흐름 전후에 공통 관심사 적용
```

두 기능의 구현 구조가 같다는 의미는 아니다. 핵심 기능에서 Logging, Memory, Safety 같은 공통 관심사를 분리한다는 설계 관점이 비슷하다는 뜻이다.

## Advisor 구현: before와 after

직접 Advisor를 만들 수도 있다.

```java
@Component
public class TermGlossaryAdvisor
        implements BaseAdvisor {

    private final GlossaryService glossaryService;

    public TermGlossaryAdvisor(
            GlossaryService glossaryService
    ) {
        this.glossaryService = glossaryService;
    }

    @Override
    public ChatClientRequest before(
            ChatClientRequest request,
            AdvisorChain chain
    ) {

        String glossary =
            glossaryService.forQuestion(
                request.prompt()
                    .getUserMessage()
                    .getText()
            );

        if (glossary.isBlank()) {
            return request;
        }

        Prompt augmented =
            request.prompt()
                .augmentSystemMessage(
                    system -> system.mutate()
                        .text(
                            system.getText()
                            + "\n\n[사내 용어]\n"
                            + glossary
                        )
                        .build()
                );

        return request.mutate()
            .prompt(augmented)
            .build();
    }

    @Override
    public ChatClientResponse after(
            ChatClientResponse response,
            AdvisorChain chain
    ) {
        return response;
    }

    @Override
    public String getName() {
        return "termGlossary";
    }

    @Override
    public int getOrder() {
        return 250;
    }
}
```

`before()`는 모델 호출 전에 실행된다. 위 예제에서는 기존 System Message에 사내 용어 정보를 추가한다.

```text
기존 Prompt
     ↓
TermGlossaryAdvisor
     ↓
사내 용어 추가
     ↓
변경된 Prompt
     ↓
Model
```

`after()`는 모델 응답 이후의 처리를 담당할 수 있다. Framework가 이 Advisor는 전처리인지 후처리인지를 추측하는 것이 아니라, Advisor가 요청과 응답의 처리 지점을 각각 정의한다.

## Advisor의 실행 순서

Advisor가 하나라면 순서가 크게 문제되지 않는다. 하지만 실제 Application에서는 여러 Advisor가 함께 붙을 수 있다.

- Audit(요청과 응답 전체를 남기는 감사 기록)
- Safety
- Chat Memory
- RAG
- Logging

이때는 **어떤 Advisor가 먼저 실행되는가**가 실제 동작을 바꾼다. 예를 들어 위험한 입력을 Memory에 저장하기 전에 차단하려면 Safety를 Memory보다 먼저 실행해야 한다. 반대로 Memory → Safety라면 이후 요청을 차단하더라도 이미 Memory에 기록된 뒤일 수 있다.

### order로 순서 정하기

Spring AI에서는 `order` 값으로 Advisor의 순서를 정할 수 있다. 코드에 적은 차례가 아니라 `order`가 순서를 정한다.

`order`를 정하지 않으면 Advisor마다 정해진 기본값을 쓴다. Spring AI 2.0.0 소스 기준으로 `MessageChatMemoryAdvisor`의 기본값은 가장 앞 순서에 가까운 `Ordered.HIGHEST_PRECEDENCE + 200`이고, `QuestionAnswerAdvisor`와 `SafeGuardAdvisor`의 기본값은 0이다. 따라서 Memory를 기본값으로 두고 Safety에 0이나 100을 주면 Memory가 먼저 실행된다. Safety를 앞에 두려면 Memory의 기본값보다 작은 값을 준다.

| Advisor | order |
| --- | --- |
| Audit | `Ordered.HIGHEST_PRECEDENCE + 50` |
| Safety | `Ordered.HIGHEST_PRECEDENCE + 100` |
| Memory | 기본값 |
| RAG | `300` |
| Logger | `400` |

요청은 낮은 `order`부터 들어간다.

```text
Request
   ↓
Audit
   ↓
Safety
   ↓
Memory
   ↓
RAG
   ↓
Logger
   ↓
Model
```

응답은 반대 방향으로 빠져나온다.

```text
Model
   ↓
Logger
   ↓
RAG
   ↓
Memory
   ↓
Safety
   ↓
Audit
   ↓
Response
```

### ToolCallingAdvisor의 위치

`ChatClient`에는 Tool 실행을 맡는 `ToolCallingAdvisor`도 자동으로 들어간다. 기본값이 `Ordered.HIGHEST_PRECEDENCE + 300`이라 위 표에서는 Memory와 RAG 사이에 놓이고, Tool Call이 있을 때마다 뒤에 있는 RAG와 Logger를 다시 실행한다. 검색을 요청마다 한 번만 하려면 RAG의 `order`를 `Ordered.HIGHEST_PRECEDENCE + 250`처럼 Memory와 `ToolCallingAdvisor` 사이의 값으로 준다.

따라서 Advisor의 `order`는 단순한 실행 순번이 아니다. **AI 요청 Pipeline이 어떤 의미를 가지는지를 결정하는 정책**이다.

## RAG와 Memory 조립

### ChatClient에 Advisor 추가

RAG와 Chat Memory도 Advisor로 이 Pipeline에 넣을 수 있다. RAG의 기본 흐름은 다음과 같다.

```text
사용자 질문
    ↓
VectorStore 검색
    ↓
관련 Document
    ↓
Prompt에 Context 추가
    ↓
Model
```

모델 호출 전에 검색하고 검색 결과를 Prompt에 넣는 요청 처리가 추가되는 구조다. Spring AI에서는 이런 RAG 처리를 `QuestionAnswerAdvisor`나 `RetrievalAugmentationAdvisor` 같은 Advisor를 통해 `ChatClient`에 조립할 수 있다.

Chat Memory 역시 비슷하다.

```text
현재 질문
    ↓
이전 대화 조회
    ↓
Context에 대화 이력 추가
    ↓
Model
```

그래서 하나의 `ChatClient`에 여러 공통 처리를 조립할 수 있다.

```java
@Bean
ChatClient supportClient(
        ChatClient.Builder builder,
        ChatMemory memory,
        VectorStore vectorStore
) {

    return builder
        .defaultAdvisors(
            MessageChatMemoryAdvisor
                .builder(memory)
                .build(),

            QuestionAnswerAdvisor
                .builder(vectorStore)
                .order(300)
                .build()
        )
        .build();
}
```

Memory Advisor는 어느 대화의 이력을 읽을지 알아야 하므로 호출할 때마다 대화 ID를 넘긴다. Spring AI 2.0.0에는 기본 대화 ID가 없어서 넘기지 않으면 예외가 발생한다.

```java
String answer = supportClient.prompt()
    .user(question)
    .advisors(advisor -> advisor.param(
        ChatMemory.CONVERSATION_ID, conversationId
    ))
    .call()
    .content();
```

요청이 Advisor를 지나는 과정을 구조적으로 보면 다음과 같다.

```text
사용자 질문
      ↓
Memory Advisor
      ↓
대화 Context 추가
      ↓
RAG Advisor
      ↓
문서 Context 추가
      ↓
LLM
```

여기서 순서를 바꾸면 모델에게 전달되는 Context를 구성하는 방식 역시 달라질 수 있다.

### 대화와 문서가 어긋날 때의 우선순위

이전 대화와 검색한 문서가 서로 어긋날 때 무엇을 앞세울지도 정해야 한다. Memory는 대화의 대상을 복원하는 데 쓰고, 현재 확인할 수 있는 근거는 RAG가 가져온 문서에서 찾는다. 앞세우는 순서는 다음과 같다.

1. 현재 요청의 권한과 정책
2. 현재 검색 결과의 최신 문서
3. 대화 Memory
4. 모델의 일반 지식

오래된 대화 내용이 현재 정책보다 우선해서는 안 되고, Memory에 다른 사용자의 문서 내용이 들어 있다고 해서 현재 사용자의 검색 권한이 확장되어서도 안 된다.

## 전체 요청 흐름

Advisor를 거친 요청에 앞의 두 글에서 본 Tool과 MCP까지 더하면 다음 순서로 처리된다.

![사용자 요청이 Controller, Service, ChatClient와 Advisor Chain을 거쳐 LLM에 가고, Tool이 필요하면 Local, Search, MCP Tool을 실행한 뒤 LLM이 다시 판단하고, 필요 없으면 바로 최종 응답을 만드는 전체 흐름](./images/tool-calling-agent-mcp-3.svg)

## 정리

새로운 처리를 추가할 때는 먼저 어디에 둘지 정한다.

| 처리의 성격 | 둘 곳 |
| --- | --- |
| 모델을 호출할 때마다 반복됨 | Advisor |
| 모델이 필요할 때 골라서 실행함 | Tool |
| 권한과 업무 규칙을 지켜야 함 | Service와 Repository |

Advisor로 정했다면 다음으로 `order`를 확인한다. 입력을 차단하는 처리가 저장하는 처리보다 앞에 있는지, `ToolCallingAdvisor` 뒤에 둔 처리가 한 요청에서 여러 번 실행되어도 괜찮은지를 본다.

RAG Advisor가 찾은 문서를 답변의 근거로 쓰는 방법은 [검색된 문서가 있어도 답변이 틀리는 이유](/posts/rag-grounded-generation/)에서 다룬다.
