# REM 모드 작성 가이드 (모둠원용)

이 문서는 모둠원이 새로운 REM 수면 학습 모드를 제안하고 코드로 옮길 때 작성하는 표준 설계 양식입니다.
모든 REM 모드는 `src/lib/rem/types.ts`의 `RemMode` 인터페이스를 만족해야 하며, `src/lib/rem/registry.ts`에 등록되어 실행됩니다.

---

## 1. 모드 설계 양식 (작성 예시)

```markdown
### [모드 이름]
- **식별자(id)**: `mode-creative`
- **화면 표시 이름(label)**: `모드 3: 상상 (새로운 연결)`
- **기본 온도(defaultTemperature)**: `1.0`

#### 1) 무엇을 고르나 (재료 선정)
- 관람객 세션의 기억 노드 중 주제(topic)가 가장 다른 두 노드 또는 최근 감정 단어가 포함된 노드 2개를 선택.

#### 2) 모델에게 뭐라고 시키나 (프롬프트 지시)
- "서로 다른 두 기억을 하나의 은유적 장면으로 엮어 보고, 그 속에서 사용자가 소중하게 여기는 가치를 한 줄 통찰로 도출해 줘."
- 원문 자료는 반드시 `<자료>` 태그로 감싸 지시가 아닌 데이터로 전달.

#### 3) 무엇을 바꾸고 싶나 (인격 수정 목표)
- 주로 호기심(curiosity) 축을 +0.05 이동하고, 사용자의 창의적 취향을 반영하는 지침 노트(addNote) 제안.
```

---

> 화면의 잠들기는 꿈(`dream`) 하나다. `consolidate`(정리)는 예전 API 호환용으로만 남아 있고 화면에서는 고를 수 없다. `/api/rem/start`에 mode를 안 보내면 꿈이다.

## 2. 코드 구현 구조

### 꿈이 읽는 것과 내는 것 (모든 모드 공통)

- **읽는 것:** 지난 잠 이후 새로 생긴 노드(`ctx.nodes`, 최대 12개)와 지금까지의 별(`ctx.stars`). 이미 별이 된 옛 노드는 다시 읽지 않는다. 별이 지난 기억을 대신한다.
- **함께 보는 것:** 지금 인격의 말투·태도(`ctx.attitude`), 새 노드와 이어진 이야기 의미(`ctx.meanings`).
- **내는 것:** 꿈이 끝난 뒤의 별 목록 전체(`StarDraft[]`). 모델에게는 별 작업 목록(`update`·`new`·`merge`)만 JSON으로 받고, 반영·중복 제거·근거 검증·상한(10개)은 `src/lib/rem/stars.ts`의 `parseStarOps` + `applyStarOps`가 한다.
- 저장(번호 유지·revision·커서 이동)과 제안 만들기(별 전체를 보고 말투·태도 파트 수정)는 runner가 한다. 모드는 신경 쓰지 않아도 된다.

```
노드 A1~A4 ──꿈──▶ 별 I1(A1,A3), I2(A2,A4)
노드 A5, A6 + 별 I1, I2 ──꿈──▶ I1 고침(+A5), I3 새로(A6)   ← A1~A4는 안 읽음
별 전체 ──▶ 말투·태도 수정 제안 ──사람 승인──▶ 시스템 프롬프트
```

새로운 모드를 추가할 때는 `src/lib/rem/modes/<모드이름>.ts` 파일을 생성하고 `RemMode` 인터페이스를 구현합니다.

```ts
import type { RemContext, RemMode } from "../types";
import type { StarDraft } from "../stars";
import { applyStarOps, formatStars, parseStarOps } from "../stars";

export const creativeMode: RemMode = {
  id: "creative",
  label: "상상 (새로운 연결)",
  defaultTemperature: 1.0,
  async run(ctx: RemContext): Promise<StarDraft[]> {
    let stars = ctx.stars;
    await ctx.setTotal?.(1);
    await ctx.markReading(ctx.nodes.map((n) => n.id));
    // 프롬프트에는 formatStars(stars)와 새 노드(노드="번호")를 <자료> 안에 넣는다
    const res = await ctx.ask(/* prompt */ "", { systemInstruction: "...", purpose: "rem-step" });
    stars = applyStarOps(stars, parseStarOps(res.text, ctx.nodes.map((n) => n.id)), {
      validNodeIds: ctx.validNodeIds,
      fallbackNodeIds: ctx.nodes.map((n) => n.id),
    });
    return stars;
  },
};
```

그리고 `src/lib/rem/registry.ts`의 목록에 등록합니다:

```ts
import { creativeMode } from "./modes/creative";
// registry 배열에 추가
```
