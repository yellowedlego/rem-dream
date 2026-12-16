import type { RemContext, RemMode } from "../types.ts";
import type { StarDraft } from "../stars.ts";
import { applyStarOps, formatStars, parseStarOps } from "../stars.ts";
import { CONSOLIDATE_SYSTEM_PROMPT, buildConsolidateNodePrompt } from "../../prompts/rem.ts";

/**
 * 정리 (깊은 잠): 새 노드를 하나씩 순서대로 읽으며, 노드 하나마다 지금까지의 별에 덧붙이거나 고치거나 새 별을 만든다.
 * 옛 노드는 읽지 않는다. 별이 지난 잠까지의 기억을 대신한다.
 */
export const consolidateMode: RemMode = {
  id: "consolidate",
  label: "기억 정리",
  defaultTemperature: 0.7,
  async run(ctx: RemContext): Promise<StarDraft[]> {
    let stars = ctx.stars;

    // 새 노드가 없으면 별끼리만 한 번 다듬는다 (겹치는 별 합치기)
    if (ctx.nodes.length === 0) {
      await ctx.setTotal?.(1);
      await ctx.markReading([]);
      if (stars.length < 2) return stars;
      const res = await ctx.ask(
        `<자료>\n<지금까지의 별>\n${formatStars(stars)}\n</지금까지의 별>\n<이번 기억>(새 기억 없음. 같은 뜻의 별이 있으면 merge만 해)</이번 기억>\n</자료>`,
        { temperature: ctx.temperature, systemInstruction: CONSOLIDATE_SYSTEM_PROMPT, purpose: "rem-step" }
      );
      return applyStarOps(stars, parseStarOps(res?.text ?? "", []).filter((o) => o.op === "merge"), {
        validNodeIds: ctx.validNodeIds,
      });
    }

    await ctx.setTotal?.(ctx.nodes.length);
    for (const node of ctx.nodes) {
      if (ctx.shouldStop()) break;
      await ctx.markReading([node.id]);

      const related = ctx.meanings.filter((m) => m.nodeIds.includes(node.id));
      const res = await ctx.ask(
        buildConsolidateNodePrompt({ node, stars: formatStars(stars), meanings: related }),
        { temperature: ctx.temperature, systemInstruction: CONSOLIDATE_SYSTEM_PROMPT, purpose: "rem-step" }
      );
      if (!res?.text) continue;
      stars = applyStarOps(stars, parseStarOps(res.text, [node.id]), {
        validNodeIds: ctx.validNodeIds,
        fallbackNodeIds: [node.id],
      });
    }
    return stars;
  },
};
