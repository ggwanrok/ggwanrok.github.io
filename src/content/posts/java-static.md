---
title: "Java static은 언제 만들어질까?"
date: 2026-08-12T00:07:28.211+09:00
series: java
description: "객체의 생성과 클래스의 초기화를 구분하고, static 필드가 언제 값을 갖는지 클래스 로딩 과정으로 확인하기."
---

Java에서 `static`을 설명할 때 가장 많이 듣는 말은 아마 이것일 것이다.

> `static`은 객체를 생성하지 않아도 사용할 수 있고, 모든 객체가 공유한다.

사용법을 설명하기에는 충분하다. 하지만 한 가지 의문이 남는다. 객체가 만들어지지도 않았는데 `static`은 **언제 만들어진 걸까?**

```java
class Counter {
    static int total = 0;
    int count = 0;
}

public class Main {
    public static void main(String[] args) {
        System.out.println(Counter.total);

        Counter c1 = new Counter();
        Counter c2 = new Counter();
    }
}
```

`c1`, `c2`가 만들어지기 전에도 `Counter.total`에는 접근할 수 있다. 반면 `count`는 반드시 객체가 있어야 한다.

```java
System.out.println(c1.count);
System.out.println(c2.count);
```

이 차이는 단순히 `static은 공유된다`는 특징에서 생기는 것이 아니다.

**static과 instance는 애초에 생성되는 기준과 시점이 다르다.**

이 글에서는 객체에 속한 값과 클래스에 속한 값을 먼저 구분한다. 이어서 JVM이 클래스를 준비하는 단계와 클래스 초기화를 일으키는 코드를 보고, 출력 결과로 순서를 확인한다.

## 객체의 생성과 클래스의 초기화

일반 필드는 객체의 일부다.

```java
class Counter {
    int count = 10;
}
```

따라서 `count`는 `Counter`라는 클래스가 존재한다는 이유만으로 개별 값이 만들어지지 않는다.

```java
Counter c1 = new Counter();
Counter c2 = new Counter();
```

`new Counter()`가 실행될 때마다 새로운 객체가 생성되고, 각 객체에 `count`가 존재한다.

![Heap에 있는 Counter 객체 A와 B가 각자 count = 10을 가진 모습](./images/java-static-1.svg)

인스턴스 변수의 초기화는 인스턴스가 생성될 때마다 수행된다. `static`은 다르다.

```java
class Counter {
    static int total = 10;
}
```

`total`은 `Counter` 인스턴스에 속하지 않는다. **Counter라는 클래스 자체에 속하는 class variable**이다. 그래서 객체를 열 개 만들더라도 `total`이 열 개 만들어지는 것이 아니다.

![Object A와 Object B가 Counter Class의 static total 하나를 함께 쓰는 구조](./images/java-static-2.svg)

`total`이 만들어지는 시점은 객체의 생성이 아니라 클래스가 준비되는 과정에 있다.

## JVM이 static을 준비하는 단계

JVM이 클래스를 실행 가능한 상태로 만드는 과정은 크게 다음과 같이 진행된다.

```text
Loading
   ↓
Linking
   ├─ Verification
   ├─ Preparation
   └─ Resolution
   ↓
Initialization
```

Verification은 클래스 파일이 올바른지 검사하고, Resolution은 이름으로 적힌 참조를 실제 대상과 연결한다. Resolution은 그 참조를 처음 쓸 때까지 미룰 수 있어 초기화보다 늦게 일어나기도 한다.

`static`에서는 **Preparation과 Initialization을 구분해야 한다.** 다음 코드가 있다고 하자.

```java
class Counter {
    static int total = 100;
}
```

Preparation 단계에서는 static field를 위한 공간이 준비되고 우선 기본값이 설정된다. 명시적으로 작성한 초기화 코드는 아직 실행되지 않는다.

```text
Preparation

total = 0
```

이후 클래스 Initialization이 진행되면서 작성해둔 static 초기화 코드가 실행된다.

```text
Initialization

total = 100
```

따라서 개념적으로는 다음 순서다.

```text
Counter 클래스 사용
        ↓
Loading
        ↓
Linking
Preparation에서 static total = 0
        ↓
Initialization
static total = 100
        ↓
사용 가능
```

이 흐름을 알고 나면 `static`이 객체 없이 존재할 수 있는 이유가 명확해진다.

**객체의 생성보다 클래스 자체의 준비와 초기화가 먼저 존재하기 때문이다.**

## 클래스 초기화가 일어나는 시점

여기서 흔히 하는 오해가 하나 있다. 프로그램을 실행하면 모든 static이 즉시 초기화된다는 생각이다. 하지만 그렇지 않다. 클래스 초기화는 해당 클래스가 처음 **적극적으로 사용(active use)** 될 때 발생한다. 대표적으로 객체를 생성하거나, static 메서드를 호출하거나, 상수가 아닌 static field를 읽거나 쓰는 경우가 이에 해당한다. `static final int X = 10`처럼 컴파일할 때 값이 정해지는 상수는 읽어도 클래스가 초기화되지 않는다. JVM 수준에서는 `new`, `getstatic`, `putstatic`, `invokestatic` 등의 실행이 클래스 초기화를 유발할 수 있다.

```java
class A {
    static {
        System.out.println("A 초기화");
    }
}
```

`A`가 프로그램에 존재한다고 해서 반드시 프로그램 시작 즉시 위 코드가 실행되는 것은 아니다. `new A();`처럼 실제 사용이 발생하면 클래스 초기화가 필요해진다. 그래서 `static`을 **프로그램 시작부터 끝까지 존재하는 변수**라고 외우는 것보다는 **클래스의 생명주기에 귀속된 변수**라고 이해하는 편이 정확하다.

## 출력으로 확인하는 초기화 순서

초기화 시점을 출력해보자.

```java
class Counter {

    static int total = initStatic();

    int count = initInstance();

    static int initStatic() {
        System.out.println("static 초기화");
        return 100;
    }

    int initInstance() {
        System.out.println("instance 초기화");
        return 10;
    }
}
```

그리고 객체를 두 개 만든다.

```java
public class Main {

    public static void main(String[] args) {

        System.out.println("start");

        Counter c1 = new Counter();
        Counter c2 = new Counter();
    }
}
```

실행 흐름은 다음과 같다.

```console
start
static 초기화
instance 초기화
instance 초기화
```

`static` 초기화는 클래스 초기화 과정에서 한 번 실행된다. 반면 instance 초기화는 객체를 생성할 때마다 실행된다.

![Class가 로딩, 링킹(Preparation에서 static 기본값 준비), 초기화를 거치며 static 값이 정해지고 그 뒤 new로 만든 인스턴스가 각각 생기는 순서](./images/java-static-3.svg)

## 정리

`static` 필드는 프로그램이 시작될 때 모두 만들어지는 것이 아니라, 그 클래스를 처음 사용할 때 초기화되어 값을 갖는다. 첫 객체를 만드는 것도 그런 사용 가운데 하나다.

- 객체마다 달라야 하는 값이면 인스턴스 변수로, 클래스에 하나만 있으면 되는 값이면 `static`으로 둔다.
- `static` 블록이 실행되지 않으면 그 클래스를 사용하는 코드가 실행되었는지 먼저 본다. 컴파일할 때 정해지는 상수만 읽었다면 초기화는 일어나지 않는다.
- 초기화되는 때가 헷갈리면 초기화 코드에 출력을 넣고, `main`의 첫 출력보다 먼저 나오는지 비교한다.

객체 하나를 여러 곳에서 함께 쓰는 방법은 `static` 말고도 있다. [Spring Boot 백엔드 이해하기 3 - IoC와 DI](/posts/spring-boot-3-ioc-di/)에서는 Spring Container가 객체를 만들어 여러 곳에 연결하는 방법을 다룬다.
