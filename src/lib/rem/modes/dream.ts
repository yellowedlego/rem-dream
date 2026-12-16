import type { RemContext, RemMode } from "../types.ts";
import type { StarDraft } from "../stars.ts";
import { applyStarOps, formatStars, parseStarOps } from "../stars.ts";
import { DREAM_SYSTEM_PROMPT, buildDreamBatchPrompt } from "../../prompts/rem.ts";

/** 한 번의 꿈 장면에 펼쳐 놓는 새 노드 수 (많으면 장면을 나눈다) */
export const DREAM_SCENE_NODES = 6;

/**
 * 꿈 (REM): 새 노드들을 한꺼번에 펼쳐 놓고, 지금 나(AI)의 태도와 지금까지의 별을 함께 보며
 * 서로 연관된 노드끼리 묶어 별을 만든다. 예: A1~A4 → (A1, A3) → I1, (A2, A4) → I2.
 * 다음 잠에 A5, A6이 오면 A1~A4는 보지 않고 I1, I2와 A5, A6만 보고 별을 고치거나 새로 만든다.
 */
export const dreamMode: RemMode = {
  id: "dream",
  label: "꿈꾸기",
  defaultTemperature: 1.2,
  async run(ctx: RemContext): Promise<StarDraft[]> {
    let stars = ctx.stars;
    if (ctx.nodes.length === 0 && stars.length < 2) {
      throw new Error("지난 잠 이후 새 기억이 없어요. 이야기를 조금 더 나눈 뒤 잠들어 주세요.");
    }

    // 장면 나누기: 새 노드가 많으면 DREAM_SCENE_NODES개씩. 앞 장면에서 생긴 별을 다음 장면이 이어 본다
    const scenes: (typeof ctx.nodes)[] = [];
    for (let i = 0; i < ctx.nodes.length; i += DREAM_SCENE_NODES) scenes.push(ctx.nodes.slice(i, i + DREAM_SCENE_NODES));
    if (scenes.length === 0) scenes.push([]); // 새 노드 없이 별끼리만 다시 비춰 보는 꿈

    await ctx.setTotal?.(scenes.length);
    for (const scene of scenes) {
      if (ctx.shouldStop()) break;
      const ids = scene.map((n) => n.id);
      const meanings = ctx.meanings.filter((m) => m.nodeIds.some((id) => ids.includes(id)));
      if (meanings.length > 0) await ctx.markMeaning(meanings.map((m) => m.id));
      else await ctx.markReading(ids);

      const res = await ctx.ask(
        buildDreamBatchPrompt({ nodes: scene, stars: formatStars(stars), meanings, attitude: ctx.attitude }),
        { temperature: ctx.temperature, systemInstruction: DREAM_SYSTEM_PROMPT, purpose: "rem-step" }
      );
      if (!res?.text) continue;
      stars = applyStarOps(stars, parseStarOps(res.text, ids), {
        validNodeIds: ctx.validNodeIds,
        fallbackNodeIds: ids,
      });
    }
    return stars;
  },
};
