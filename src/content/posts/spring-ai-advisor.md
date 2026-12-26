---
title: "Spring AI Advisor"
date: 2026-08-22T19:22:23.091+09:00
series: ai
description: "모델 호출 앞뒤의 공통 처리를 맡는 Advisor의 구조와 실행 순서, RAG와 Memory 조립."
---

[Tool Calling](/posts/tool-calling-agent-mcp/)과 [AI Agent와 MCP](/posts/ai-agent-mcp/)에서는 주로 **모델이 어떤 기능을 사용할 수 있는가?**를 살펴봤다. 이 글에서는 모델 호출 앞뒤의 공통 처리를 맡는 Spring AI의 Advisor를 다루고, 마지막에 RAG, Tool, Agent, MCP, Advisor를 합친 전체 구조를 본다. 이 글의 코드는 Spring AI 2.0.0, Spring Boot 4.1.0 기준이다.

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

Spring AI에서는 이런 공통 처리를 `Advisor`로 분리할 수 있다. Tool이 **모델이 무엇을 할 수 있는가**를 확장한다면, Advisor는 **모델 호출이 어떤 과정을 거치는가**를 구성하는 쪽에 가깝다.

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

## before와 after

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

`after()`는 모델 응답 이후의 처리를 담당할 수 있다. 즉 Framework가 이 Advisor는 전처리인지 후처리인지를 추측하는 것이 아니다. Advisor가 요청과 응답의 처리 지점을 각각 정의한다.

## 실행 순서

Advisor가 하나라면 순서가 크게 문제되지 않는다. 하지만 실제 Application에서는 여러 Advisor가 함께 붙을 수 있다.

- Safety
- Chat Memory
- RAG
- Logging

이때는 **어떤 Advisor가 먼저 실행되는가**가 실제 동작을 바꾼다. 예를 들어 위험한 입력을 Memory에 저장하기 전에 차단하려면 Safety를 Memory보다 먼저 실행해야 한다. 반대로 Memory → Safety라면 이후 요청을 차단하더라도 이미 Memory에 기록된 뒤일 수 있다.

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

따라서 Advisor의 `order`는 단순한 실행 순번이 아니다. **AI 요청 Pipeline이 어떤 의미를 가지는지를 결정하는 정책**이다.

## RAG와 Memory

Advisor가 흥미로운 이유는 이전에 따로 배웠던 기능들도 이 Pipeline 안에서 다시 볼 수 있기 때문이다. 예를 들어 RAG의 기본 흐름은 다음과 같다.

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

결국 모델 호출 전에 검색하고 검색 결과를 Prompt에 넣는 요청 처리가 추가되는 구조다. Spring AI에서는 이런 RAG 처리를 `QuestionAnswerAdvisor`나 `RetrievalAugmentationAdvisor` 같은 Advisor를 통해 `ChatClient`에 조립할 수 있다.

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

구조적으로 보면 다음과 같다.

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

이전 대화와 검색한 문서가 서로 어긋날 때 무엇을 앞세울지도 정해야 한다. Memory는 대화의 대상을 복원하는 데 쓰고, 현재 확인할 수 있는 근거는 RAG가 가져온 문서에서 찾는다. 앞세우는 순서는 다음과 같다.

1. 현재 요청의 권한과 정책
2. 현재 검색 결과의 최신 문서
3. 대화 Memory
4. 모델의 일반 지식

오래된 대화 내용이 현재 정책보다 우선해서는 안 되고, Memory에 다른 사용자의 문서 내용이 들어 있다고 해서 현재 사용자의 검색 권한이 확장되어서도 안 된다.

결국 Advisor는 단순히 Logging을 붙이는 부가기능 정도가 아니다. **ChatClient 요청이 모델에 도달하기 전 어떤 Context와 정책을 거칠 것인지를 조립하는 Pipeline**으로 볼 수 있다.

## 전체 구조

여기까지 오면 처음의 단순한 LLM 호출과는 구조가 상당히 달라진다. 처음에는 User의 질문이 LLM을 거쳐 Response로 나오는 정도였다. RAG를 붙이면 외부 지식이 들어온다. Tool을 붙이면 실제 Application 기능을 사용할 수 있다. Agent가 되면 행동 결과를 바탕으로 다음 행동을 다시 결정한다. MCP를 붙이면 Tool의 구현 위치도 Application 밖으로 확장된다. 그리고 Advisor는 이 전체 모델 호출 Pipeline 앞뒤에 공통 정책을 적용한다.

Spring Application의 구조로 한 번에 보면 다음과 같다.

![사용자 요청이 Controller, Service, ChatClient와 Advisor Chain을 거쳐 LLM에 가고, Tool이 필요하면 Local, Search, MCP Tool을 실행한 뒤 LLM이 다시 판단해 최종 응답을 만드는 전체 흐름](./images/tool-calling-agent-mcp-3.svg)

각 요소의 역할도 명확하게 나눌 수 있다.

```text
RAG
→ 외부 지식을 가져온다.

Tool
→ Application의 기능을 모델에게 제공한다.

ToolContext
→ 모델이 판단하지 않아야 할 값을 Tool에 전달한다.

Agent
→ 행동 결과를 보고 다음 행동을 다시 결정한다.

MCP
→ Tool과 Resource를 Application 밖과 표준 방식으로 연결한다.

Advisor
→ AI 요청과 응답에 공통 Context와 정책을 적용한다.
```

Spring AI의 역할은 이 모든 판단을 대신해주는 것이 아니다. 대신 각각 따로 구현하면 복잡해질 AI Application의 요소들을 ChatClient, Advisor, RAG, Tool, MCP 같은 추상화를 통해 Spring Application 안에서 조립할 수 있도록 해준다.

## 마무리

LLM Application을 처음 접하면 가장 중요한 것은 모델 자체처럼 보인다.

- 어떤 모델을 사용할까?
- Prompt를 어떻게 작성할까?

물론 중요하다. 하지만 실제 서비스로 갈수록 다른 질문들이 함께 등장한다.

- 모델에게 어떤 지식을 제공할 것인가?
- 어떤 기능까지 사용할 수 있게 할 것인가?
- 어떤 값은 모델에게 맡기지 않을 것인가?
- 실제 행동의 허용 여부는 어디서 검증할 것인가?
- 여러 행동이 필요하면 어떻게 반복할 것인가?
- 그 반복은 언제 멈출 것인가?
- 외부 Tool은 어떤 방식으로 연결할 것인가?
- 모든 AI 요청에 적용되는 정책은 어디에 둘 것인가?

이 질문들을 하나씩 해결하면서 RAG, Tool, Agent, MCP, Advisor 같은 구조가 등장한다.

결국 AI Service를 만든다는 것은 모델에게 모든 것을 맡기는 것이 아니다. **모델이 잘하는 판단과 Application이 책임져야 할 실행·통제·정책을 나누고, 그 사이를 적절한 추상화로 연결하는 것**이다.
