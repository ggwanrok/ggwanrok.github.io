---
title: "AI Agent와 MCP"
date: 2026-08-22T19:22:23.091+09:00
series: ai
description: "Tool 결과를 보고 다음 행동을 정하는 Agent의 반복 구조와 실행 제한, 외부 Tool을 연결하는 MCP의 구조와 Spring AI 구현."
---

"배송이 아직 시작되지 않았다면 취소 가능한지 확인해줘."라는 요청은 주문 상태를 조회하고, 그 결과를 본 뒤 취소 규정을 찾아야 답할 수 있다. Tool을 한 번 호출하는 것으로는 끝나지 않는다. 같은 Tool을 사내 Chatbot과 IDE Agent에서 함께 쓰려고 하면 Application마다 연동을 다시 구현해야 하는 문제도 생긴다.

[Tool Calling](/posts/tool-calling-agent-mcp/)에서는 모델이 고른 Tool을 Application이 실행하는 구조를 다뤘다. 이 글에서는 Tool의 결과를 보고 다음 행동을 다시 정하는 Agent의 구조와 실행 제한을 먼저 보고, Tool을 Application 밖과 연결하는 MCP의 구조와 구현을 이어서 다룬다. 이 글의 코드는 Spring AI 2.0.0, Spring Boot 4.1.0 기준이다.

## Agent의 반복 구조

한 번의 Tool Calling은 비교적 단순하다.

```text
질문
    ↓
LLM
    ↓
Tool
    ↓
결과
    ↓
LLM
    ↓
답변
```

그런데 하나의 Tool 호출만으로 끝나지 않는 요청도 있다.

> "배송이 아직 시작되지 않았다면
> 취소 가능한지 확인해줘."

먼저 주문 상태를 조회해 현재 상태를 알아야 한다. 배송 전이라면 취소 규정을 검색해 확인해야 한다. 그 결과를 다시 보고 최종 판단을 해야 한다.

```text
사용자 요청
     ↓
LLM
     ↓
주문 조회 Tool
     ↓
"결제 완료, 배송 전"
     ↓
LLM 재판단
     ↓
취소 규정 검색 Tool
     ↓
"배송 전에는 취소 가능"
     ↓
LLM
     ↓
최종 답변
```

Tool의 실행 결과를 바탕으로 다음 행동을 다시 선택한다. 이 반복이 Agent의 기본 구조다.

### ReAct: 판단과 행동의 반복

Agent의 대표적인 패턴 중 하나가 `ReAct`다. 이름 그대로 Reasoning과 Acting의 반복이다.

```text
현재 상황 판단
      ↓
필요한 행동 선택
      ↓
Tool 실행
      ↓
실행 결과 확인
      ↓
다시 판단
      ↓
다음 행동
```

Agent를 **스스로 생각하는 AI**라고 표현하면 구조가 잘 보이지 않는다. Application 관점에서는 **행동 결과를 새로운 Context로 받아 다음 행동을 계속 결정하는 실행 구조**다.

### Context: 다음 판단에 쓰는 결과

Agent가 다음 행동을 결정할 수 있는 이유는 이전 Tool의 결과가 다음 판단의 Context가 되기 때문이다. 첫 번째 Step에서는 다음 정보로 판단한다.

```text
Step 1

사용자 요청
+
현재 Context

      ↓

LLM

      ↓

Tool A
```

Tool이 실행되면 새로운 정보인 Tool A Result가 생긴다. 다음 Step에서는 이 결과까지 포함해서 다시 모델이 판단한다.

```text
Step 2

사용자 요청
+
기존 Context
+
Tool A Result

      ↓

LLM

      ↓

Tool B 또는 종료
```

다시 Tool B가 실행된다면 그 결과 역시 다음 판단의 Context가 된다.

```text
Context
   ↓
판단
   ↓
Tool
   ↓
Observation
   ↓
Context 갱신
   ↓
재판단
```

### Agentic RAG: 검색도 Tool로 쓰는 Agent

검색도 Tool로 만들면 검색 여부와 다음 검색을 Application의 고정된 흐름 대신 모델이 결정하는 Agentic RAG가 된다. 검색 Tool의 코드와 고정된 RAG Pipeline과의 장단점 비교는 [Self-RAG, Corrective RAG, Agentic RAG](/posts/self-corrective-agentic-rag/)에서 다룬다.

## Agent의 실행 제한

### 반복 횟수와 비용

반복적으로 판단하고 행동할 수 있게 되면 새로운 문제도 생긴다.

```text
LLM
 ↓
Tool
 ↓
LLM
 ↓
Tool
 ↓
LLM
 ↓
Tool
 ↓
...
```

호출이 반복될수록 모델 사용 비용과 실행 시간도 증가한다. 모델이 항상 적절한 시점에 멈춘다고 보장할 수도 없다. 예를 들어 같은 검색을 반복할 수 있다.

```text
search("환불 규정")
    ↓
결과 부족
    ↓
search("환불 규정")
    ↓
결과 부족
    ↓
search("환불 규정")
    ↓
...
```

따라서 Agent에는 실행 범위를 제한하는 장치가 필요하다.

- 최대 Step
- 최대 Token
- 최대 실행 시간
- 동일 Tool + 동일 Argument 반복 제한

Spring AI 2.0.0은 Tool Call이 없어질 때까지 반복하고 횟수 상한을 두지 않는다. 2.0.1부터는 Tool마다 40번, 전체 150번이라는 기본 상한이 있고 `spring.ai.tools.limits`로 바꿀 수 있다. 실행 시간과 Token, 같은 Argument의 반복은 Application에서 직접 제한해야 한다.

Agent Loop의 상한은 단순한 성능 최적화가 아니다. **비용과 안정성을 통제하기 위한 실행 정책**이다.

### 실패와 중복 실행

Tool 실패도 고려해야 한다.

```text
Tool 실행
   ↓
성공?
 ├─ Yes → 결과를 바탕으로 재판단
 │
 └─ No
      ↓
 실패 정보
      ↓
 LLM 재판단
      ↓
 다른 Tool / 다른 Argument / 종료
```

특히 실제 상태를 변경하는 Tool은 반복 실행에 더욱 주의해야 한다. 환불, 결제, 티켓 생성, 메일 발송 같은 Tool이 실수로 두 번 실행된다면 단순한 비용 문제가 아니라 실제 데이터의 중복 변경으로 이어질 수 있다.

Agent에서는 **어떤 행동을 할 수 있는가?**뿐 아니라 다음 내용까지 함께 설계해야 한다.

- 몇 번까지 할 수 있는가?
- 실패하면 어떻게 할 것인가?
- 같은 행동을 다시 실행해도 되는가?
- 언제 목표가 달성되었다고 볼 것인가?

## MCP의 구조

Tool을 한 Application 내부에서만 사용한다면 `@Tool`로도 많은 기능을 만들 수 있다. 그런데 같은 기능을 여러 AI Application에서 사용하기 시작하면 문제가 생긴다.

```text
사내 Chatbot
 ├─ File 연동
 ├─ Database 연동
 └─ Ticket 연동

IDE Agent
 ├─ File 연동
 ├─ Database 연동
 └─ Ticket 연동

운영 Assistant
 ├─ Database 연동
 └─ Ticket 연동
```

각 Application마다 외부 시스템 연동을 다시 구현한다면 Tool을 재사용하기 어렵다. 여기서 MCP가 등장한다. **MCP(Model Context Protocol)**는 AI Application이 외부의 Tool, Resource, Prompt를 사용하는 방식을 표준화한다. Tool은 실행할 기능, Resource는 읽을 데이터, Prompt는 미리 만들어 둔 메시지 틀이다.

```text
AI Application
      ↓
MCP Client
      ↓
표준 Protocol
      ↓
MCP Server
      ↓
Tool / Resource / Prompt
```

MCP가 새로운 주문 조회나 파일 읽기 기능을 만드는 것은 아니다. 이미 존재하는 기능을 AI Application이 어떻게 발견하고, 어떤 형식으로 호출하고, 어떤 형식으로 결과를 받을 것인가에 대한 연결 규칙을 맞추는 것이다.

MCP가 가져오는 중요한 변화는 Tool 구현과 AI Application을 분리할 수 있다는 점이다. 기존 구조에서는 AI Application 안에서 각각의 외부 시스템을 직접 연결하므로, 다른 Agent가 같은 기능을 사용하려면 다시 연결해야 한다. MCP를 사용하면 외부 기능을 별도의 Server가 제공할 수 있다.

![Chatbot이 MCP로 Jira MCP Server와 DB MCP Server에 연결되고, IDE Agent도 MCP로 연결되는 구조](./images/tool-calling-agent-mcp-4.svg)

AI Application은 Tool의 내부 구현을 직접 가지고 있을 필요가 없다. 다음과 같이 역할이 분리된다.

```text
AI Application
→ Tool Consumer

MCP Server
→ Tool Provider
```

Tool 구현을 특정 AI Application에 종속시키지 않고 여러 Client가 사용할 수 있는 외부 Capability로 만들 수 있는 것이다.

## Spring AI의 MCP 구현

### MCP Client: 외부 Tool 사용

Spring AI Application이 외부 MCP Server의 Tool을 사용한다고 해보자.

```text
Spring AI Application
        ↓
     MCP Client
        ↓
     MCP Server
        ↓
File / DB / Internal API
```

이 경우 우리 Application 코드에 다음 Method가 존재하지 않을 수도 있다.

```java
@Tool
String searchDocument(...) {
    ...
}
```

Tool 구현은 MCP Server에 존재하기 때문이다. Application은 MCP Server와 연결한 뒤 해당 Server가 제공하는 Tool들을 받아온다.

```text
MCP Server 연결
      ↓
Tool 발견
      ↓
ToolCallback들
      ↓
ToolCallbackProvider
      ↓
ChatClient
```

Spring AI에서는 MCP Tool들을 `ToolCallbackProvider` 형태로 `ChatClient`에 공급할 수 있다.

```java
@Bean
ChatClient mcpChatClient(
        ChatClient.Builder builder,
        SyncMcpToolCallbackProvider mcpTools
) {

    return builder
        .defaultTools(mcpTools)
        .build();
}
```

1.x에서는 `defaultToolCallbacks()`로 넘겼다. 이 메서드는 2.0.0에서 더 이상 권장되지 않으며 `defaultTools()`가 그 역할을 맡는다.

앞 글에서 살펴본 `ToolCallback`이 여기서 다시 의미를 가진다.

![Local @Tool과 MCP Tool이 모두 ToolCallback을 거쳐 ChatClient에 연결되는 구조](./images/tool-calling-agent-mcp-2.svg)

Tool이 어디서 왔든 `ChatClient`가 사용할 수 있는 공통 형태로 연결할 수 있다.

### MCP Server: Tool 제공

반대 방향도 가능하다. 우리 Application이 가지고 있는 Tool을 다른 AI Application에게 제공할 수 있다. 예를 들어 다음 Tool들이 있다고 해보자.

```text
TicketTools
 ├─ @Tool createTicket()
 └─ @Tool findTicket()

KbTools
 └─ @Tool searchKnowledge()
```

`MethodToolCallbackProvider`를 통해 이 Tool들을 하나의 공급원으로 구성할 수 있다.

```java
@Bean
ToolCallbackProvider helpdeskTools(
        TicketTools ticketTools,
        KbTools kbTools
) {

    return MethodToolCallbackProvider.builder()
        .toolObjects(
            ticketTools,
            kbTools
        )
        .build();
}
```

구조적으로 보면 다음과 같다.

```text
@Tool Method들
      ↓
ToolCallback들
      ↓
ToolCallbackProvider
      ↓
MCP Server
      ↓
외부 AI Application
```

`ToolCallbackProvider`를 사용하는 이유는 단순히 Tool이 여러 개라서가 아니다. 여러 Tool은 `.tools()`에도 직접 넘길 수 있다.

```java
chatClient.prompt()
    .tools(
        orderTools,
        ticketTools
    );
```

Provider는 **Tool 집합 자체를 하나의 공급 단위로 만든다.**

```text
.tools(...)
→ 현재 ChatClient 호출에 Tool들을 직접 제공

ToolCallbackProvider
→ ToolCallback 집합 자체를 하나의 공급원으로 관리
```

MCP Server에서는 **이 Server가 어떤 Tool들을 외부에 제공하는가?**라는 Tool 집합이 필요하므로 Provider 구조가 자연스럽게 연결된다.

## 정리

- Tool을 부르는 순서를 미리 알면 코드로 정하고, 앞의 결과를 봐야 다음 행동을 알 수 있을 때 Agent를 사용한다.
- Agent를 연결하기 전에 멈추는 조건부터 정한다. 조회 Tool만 있다면 횟수와 비용을 제한하고, 상태를 바꾸는 Tool이 있다면 두 번 실행되어도 괜찮은지까지 확인한다.
- Tool을 쓰는 AI Application이 하나라면 `@Tool`로 시작하고, 둘 이상이 같은 기능을 쓰게 되면 MCP Server로 분리한다.

다음 글 [Spring AI Advisor](/posts/spring-ai-advisor/)에서는 대화 Memory, 검색, Logging처럼 모델 호출 앞뒤에서 반복되는 처리를 다룬다.
