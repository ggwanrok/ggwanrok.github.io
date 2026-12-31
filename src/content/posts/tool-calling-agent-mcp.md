---
title: "Tool Calling"
date: 2026-08-22T19:22:23.091+09:00
series: ai
description: "LLM이 Application의 기능을 골라 쓰는 Tool Calling의 구조와 Spring AI 구현, 실행 통제."
---

"배송 규정이 어떻게 돼?"라는 질문은 문서를 검색하면 답할 수 있다. 반면 "내 주문 지금 어디야?"는 현재 주문 데이터를 조회해야 하고, "그럼 취소해줘."는 실제 시스템의 기능을 실행해야 한다. **정보를 안다고 해서 일을 할 수 있는 것은 아니다.**

[RAG의 기본 구조와 Spring AI 구현](/posts/rag-pipeline/)이 LLM에게 **지식**을 붙여주는 과정이었다면, 이번에는 **행동할 수 있는 수단**을 붙여본다. 이 글에서는 모델의 판단과 Application의 실행을 나누는 Tool Calling의 구조를 먼저 보고, Spring AI로 Tool을 정의해 연결한 뒤, 모델에게 맡기지 않을 값과 작업을 정하는 방법을 다룬다. 코드는 Spring AI 2.0.0, Spring Boot 4.1.0 기준이다.

## 판단과 실행의 분리

### Tool Calling의 흐름

Tool Calling은 LLM이 Application에 존재하는 기능을 선택해서 사용할 수 있도록 만드는 방식이다. 다만 한 가지를 먼저 분명히 해야 한다.

> **무엇을 사용할지는 모델이 판단하지만, 실제 실행은 Application이 한다.**

예를 들어 사용자가 다음과 같이 질문했다고 해보자.

> "주문번호 12345 배송 상태 알려줘."

모델에게 `getOrderStatus`라는 Tool이 제공되어 있다면 모델은 배송 상태를 지어내는 대신 다음과 같은 Tool Call을 만들 수 있다.

```text
getOrderStatus({
    "orderId": "12345"
})
```

이것은 실제 Java Method가 실행된 것이 아니다. 모델이 **이 기능을 이 Argument로 실행해줘.**라고 요청한 것이다. Application은 이 Tool Call을 받아 실제 코드를 실행한다.

```java
orderService.getOrderStatus("12345");
```

Tool Calling에서는 첫 번째 모델 호출에서 바로 최종 답변이 나오는 것이 아닐 수 있다. 결과가 **배송 중, 8월 24일 도착 예정**이라면 해당 결과를 다시 모델에게 전달한다. 모델은 그 결과를 바탕으로 최종 답변을 만든다.

> "주문번호 12345는 현재 배송 중이며,
> 8월 24일 도착 예정입니다."

전체 흐름은 다음과 같다.

```text
사용자
    ↓
LLM
    ↓
Tool 필요 여부 판단
    ↓
Tool Call
    ↓
Application
    ↓
실제 코드 실행
    ↓
Tool Result
    ↓
LLM
    ↓
최종 답변
```

Tool Calling은 LLM이 직접 DB나 API를 사용하는 구조가 아니다. 모델의 판단과 Application의 실행을 연결하는 것이 Tool Calling의 출발점이다.

이 흐름의 Tool Result를 답변의 근거로 쓸 때는 문서 검색 결과와 구분해야 한다. 근거에 다음과 같은 종류를 붙일 수 있다.

- `INTERNAL_DOCUMENT`
- `STRUCTURED_DATA`
- `TOOL_RESULT`
- `WEB_SEARCH`

답변에 어떤 종류의 근거가 사용되었는지 표시해야 사용자가 정책 문서와 실시간 업무 데이터와 외부 검색 결과를 구분할 수 있다.

### 기존 Application과의 경계

사용자의 요청은 자연어다.

> "주문 12345 지금 어디야?"

하지만 Application은 자연어 자체를 가지고 업무 Method를 실행하지 않는다.

```text
자연어 요청
"주문 12345 지금 어디야?"
  ▼
LLM의 판단
  ▼
구조화된 Tool Call
getOrderStatus({ "orderId": "12345" })
  ▼
Application
```

LLM이 다루는 비정형적인 자연어가 Application 영역으로 넘어오는 순간 어떤 기능인지, 어떤 Parameter가 필요한지, 어떤 값을 전달할 것인지가 명확해진다. Tool은 **LLM의 비정형적인 판단을 기존 Application의 정형화된 기능과 연결하는 경계**다. 기존 Application의 Service나 Repository를 버리고 AI가 새로운 업무 로직을 대신하는 것이 아니다.

```text
LLM
      ↓
    Tool
      ↓
Service
      ↓
Repository / API
```

## Tool 정의와 연결

### @Tool: Java Method를 Tool로 정의

Spring AI에서는 일반 Java Method에 `@Tool`을 붙여 모델이 사용할 수 있는 기능으로 노출할 수 있다.

```java
@Component
public class OrderTools {

    private final OrderService orderService;

    public OrderTools(OrderService orderService) {
        this.orderService = orderService;
    }

    @Tool(
        description = "주문번호를 이용해 현재 주문의 배송 상태를 조회한다."
    )
    public String getOrderStatus(
        @ToolParam(description = "조회할 주문번호")
        String orderId
    ) {
        return orderService.getOrderStatus(orderId);
    }
}
```

그리고 해당 Tool 객체를 `ChatClient`에 제공한다.

```java
String answer = chatClient.prompt()
    .user("주문번호 12345 배송 상태 알려줘.")
    .tools(orderTools)
    .call()
    .content();
```

Spring AI는 모델 호출과 Tool 실행을 오가는 과정에서 Tool Call을 실제 실행 코드와 연결하고 그 결과를 다시 모델 호출에 이어주는 역할을 한다. 개발자가 매번 Tool Call 파싱 → Argument 추출 → Method 실행 → 결과를 Prompt에 추가 → 모델 재호출하는 코드를 직접 작성할 필요가 없다.

개발자가 직접 다음과 같은 분기문을 작성하는 구조가 아니다.

```java
if (question.contains("배송")) {
    orderService.getOrderStatus(...);
}
```

사용 가능한 Tool을 모델에게 알려주고, Tool이 필요한지, 필요하다면 어떤 Tool인지, 어떤 Argument가 필요한지를 모델이 판단하도록 한다. 여러 Tool이 있다면 함께 제공할 수도 있다.

```java
chatClient.prompt()
    .user(question)
    .tools(
        orderTools,
        ticketTools,
        weatherTools
    )
    .call()
    .content();
```

이 경우 모델은 질문에 따라 적절한 Tool을 선택한다.

```text
"서울 날씨 알려줘."
→ Weather Tool

"주문 12345 어디야?"
→ Order Tool

"문의 티켓 만들어줘."
→ Ticket Tool
```

### Tool Schema: 모델이 보는 정보

모델은 `getOrderStatus()`의 Java 구현을 직접 읽지 않는다. 모델에게 필요한 것은 이 Tool을 **어떻게 사용해야 하는지에 대한 정보**다. 대략 다음과 같은 형태다.

```text
name
→ getOrderStatus

description
→ 주문번호를 이용해 현재 주문의 배송 상태를 조회한다.

parameters
→ orderId : String
```

모델 입장에서는 어떤 기능인지, 언제 사용하는지, 어떤 값을 넣어야 하는지만 알면 된다. 그래서 `description`은 단순한 코드 설명용 주석이 아니다. `@Tool(description = "조회한다.")`처럼 애매하게 작성하면 모델 입장에서도 이 Tool을 언제 사용해야 하는지 판단하기 어렵다. 반대로 다음과 같이 사용 목적을 명확하게 적으면 Tool 선택의 근거가 분명해진다.

```java
@Tool(
    description =
        "사용자가 주문의 현재 배송 상태나 도착 예정일을 묻는 경우 사용한다."
)
```

**Tool Schema가 모델과 Application 사이의 Interface**가 된다.

### ToolCallback: Tool을 다루는 공통 형태

모델이 반환하는 것은 Java Method 호출이 아니라 Tool Call이다. Spring AI 입장에서는 이것을 실제 실행 코드와 연결할 수 있어야 한다. Tool 하나에는 크게 두 종류의 정보가 필요하다.

- 모델에게 필요한 정보: 이름, 설명, Input Schema
- Application에게 필요한 정보: 실제 실행 로직

Spring AI에서는 Tool을 `ToolCallback`이라는 낮은 수준의 추상화로 다룰 수 있다.

```text
Tool Definition
- 이름
- 설명
- Schema

        +

실행 로직

        ↓

ToolCallback
```

일반적인 경우 개발자가 `ToolCallback`을 직접 만들 필요는 없다. 예를 들어 다음 Method가 있다고 하자.

```java
@Tool
public String getOrderStatus(String orderId) {
    ...
}
```

이처럼 Method를 Tool로 만들고 `.tools()`에 제공하면 Spring AI가 필요한 연결을 처리한다.

`ToolCallback`이 필요한 이유는 Tool의 형태가 항상 로컬의 `@Tool` Method만 있는 것은 아니기 때문이다. Local Method, Function, 외부 MCP Tool처럼 출처가 달라질 수 있다. Spring AI는 이런 Tool들을 공통된 형태로 다룰 수 있다.

```text
개발자가 보는 Tool

@Tool Method
Function
MCP Tool

        ↓

Spring AI

ToolCallback

        ↓

ChatClient
```

`@Tool`과 `ToolCallback`은 서로 경쟁하는 기능이 아니다. 둘의 관계는 다음과 같다.

```text
@Tool
→ Method를 Tool로 정의하기 편한 방식

ToolCallback
→ Tool을 더 낮은 수준에서 표현하고 실행하기 위한 단위
```

## 실행 통제

Tool을 연결하면 모델의 판단이 Application의 코드 실행으로 이어진다. 그래서 모델에게 맡길 값과 맡기지 않을 값, 바로 실행할 작업과 확인을 거칠 작업을 나눠야 한다.

### ToolContext: 신뢰 정보 전달

Tool Calling을 사용하면 모델이 Tool의 Argument도 결정한다. 그렇다고 모든 값을 모델에게 맡겨도 되는 것은 아니다. 다음 Tool을 생각해보자.

```java
@Tool
public Order getOrder(
        String userId,
        String orderId
) {
    ...
}
```

사용자가 "내 주문 12345 보여줘."라고 말했다. `orderId`는 질문에서 찾을 수 있다.

```text
orderId = 12345
```

하지만 `userId`는 다르다.

```text
userId = ?
```

현재 로그인한 사용자가 누구인지는 모델이 추론할 값이 아니다. 이미 Application의 인증 시스템이 알고 있는 값이다. 이런 값까지 Tool Parameter로 노출하면 모델이 Tool Call을 만들면서 해당 값까지 생성해야 한다.

```text
getOrder({
    "userId": ???,
    "orderId": "12345"
})
```

모델은 인증 시스템이 아니다. Spring AI에서는 이런 값을 `ToolContext`를 통해 별도로 전달할 수 있다.

```java
@Tool(
    description = "현재 사용자의 주문 상태를 조회한다."
)
public String getOrderStatus(
        @ToolParam(description = "조회할 주문번호")
        String orderId,
        ToolContext context
) {

    String userId =
        (String) context
            .getContext()
            .get("userId");

    return orderService.getOrderStatus(
        userId,
        orderId
    );
}
```

모델에게 보이는 Tool Schema에는 `orderId`만 존재한다.

```text
getOrderStatus({
    "orderId": "12345"
})
```

`userId`는 Application이 직접 전달한다.

```java
chatClient.prompt()
    .user(question)
    .tools(orderTools)
    .toolContext(
        Map.of(
            "userId",
            authenticatedUserId
        )
    )
    .call()
    .content();
```

Tool 실행 시점에는 두 종류의 입력이 합쳐진다.

![Tool을 실행할 때 모델이 정한 Tool Argument의 orderId와 서버가 전달한 ToolContext의 userId가 함께 OrderService로 들어가는 구조](./images/tool-calling-agent-mcp-1.svg)

기준은 단순하다.

```text
모델이 판단해야 하는 값
→ Tool Argument

Application이 알고 있는 신뢰 정보
→ ToolContext
```

예를 들면 다음과 같다.

- Tool Argument: orderId, 검색어, 도시, 조회 기간
- ToolContext: userId, tenantId, role, requestId, 인증 정보

Tool Schema에 포함시키지 않아도 되는 값까지 굳이 모델에게 넘길 필요가 없는 것이다.

### 권한과 업무 규칙 검증

`ToolContext`로 신뢰할 수 있는 `userId`를 전달했다고 해서 보안 처리가 끝난 것은 아니다. ToolContext의 역할은 Application이 알고 있는 값을 Tool 실행까지 안전하게 전달하는 것이다. 실제로 사용자가 해당 주문을 조회하거나 수정할 수 있는지는 기존 업무 계층에서 다시 검증해야 한다. 예를 들어 `repository.findById(orderId);`로 주문을 찾은 뒤 소유자를 비교하기보다 다음과 같이 애초에 소유권 조건을 함께 적용할 수 있다.

```java
repository.findByIdAndOwnerId(
    orderId,
    userId
);
```

역할을 나누면 다음과 같다.

```text
LLM
→ 어떤 Tool이 필요한지 판단

Tool Argument
→ 업무에 필요한 입력 결정

ToolContext
→ Application이 알고 있는 신뢰 정보 전달

Service / Repository
→ 실제 권한과 업무 규칙 검증
```

모델이 Tool을 선택했다고 해서 그 행동을 무조건 실행해야 하는 것은 아니다. Application은 여전히 이 사용자가 실행 가능한지, 현재 상태에서 가능한 작업인지, 업무 규칙에 위배되지 않는지를 판단해야 한다.

### HITL: 사람의 확인을 거친 실행

조회 기능은 상대적으로 위험이 적다. 하지만 다음과 같은 Tool은 이야기가 달라진다.

- 환불
- 결제
- 삭제
- 메일 발송
- 계정 정지

모델의 판단이 실제 시스템 변경으로 이어지기 때문이다. 이런 작업은 모델이 판단했다고 바로 실행하지 않고, 사람의 확인을 거친 뒤 실행하게 만들 수 있다. 이를 HITL(Human In The Loop)이라고 한다. 예를 들어 환불 Tool이 실제 환불을 수행하는 대신 승인 요청까지만 생성하도록 만들 수 있다.

```java
@Tool(
    description =
        "환불 요청을 생성한다. 실제 환불은 관리자 승인 후 처리된다."
)
public String requestRefund(
        String orderId,
        String reason,
        ToolContext context
) {

    String userId =
        (String) context
            .getContext()
            .get("userId");

    Approval approval =
        approvalService.create(
            orderId,
            reason,
            userId
        );

    return "환불 요청이 접수되었습니다. 요청번호: "
        + approval.getId();
}
```

실행 구조는 다음처럼 바뀐다.

```text
LLM
    ↓
환불 필요 판단
    ↓
환불 요청 Tool
    ↓
승인 요청 생성
    ↓
사람의 확인
    ↓
실제 환불
```

관리자가 아니라 사용자가 직접 확인하는 경우에는 실행할 작업을 먼저 보여 주고, 실행한 뒤 결과를 기록하는 단계까지 둘 수 있다.

```text
요청 내용 추출
    ↓
실행할 작업 미리보기
    ↓
사용자 확인
    ↓
Tool 호출
    ↓
결과와 변경 상태 기록
```

## 정리

Tool을 하나 추가할 때는 다음을 차례로 확인한다.

| 확인할 것 | 정할 곳 |
| --- | --- |
| 모델이 이 Tool을 고를 상황이 분명한가 | `description` |
| 모델이 지어내면 안 되는 입력이 있는가 | `ToolContext` |
| 다른 사용자의 데이터에 닿을 수 있는가 | Service와 Repository의 권한 조건 |
| 실행한 뒤 되돌리기 어려운가 | 승인 요청까지만 만드는 Tool |

조회 Tool은 앞의 세 가지로 충분한 경우가 많고, 상태를 바꾸는 Tool은 네 번째까지 정한 뒤 연결한다.

다음 글 [AI Agent와 MCP](/posts/ai-agent-mcp/)에서는 Tool을 반복해서 쓰는 Agent와 외부 Tool을 연결하는 MCP를 다룬다. 모델 호출 앞뒤의 공통 처리는 [Spring AI Advisor](/posts/spring-ai-advisor/)에서 이어서 다룬다.
