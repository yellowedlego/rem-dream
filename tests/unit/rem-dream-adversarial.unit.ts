import { test } from "node:test";
import assert from "node:assert/strict";
import { DREAM_SCENE_NODES, dreamMode } from "../../src/lib/rem/modes/dream.ts";
import { consolidateMode } from "../../src/lib/rem/modes/consolidate.ts";
import { toDrafts } from "../../src/lib/rem/stars.ts";
import type { StarDraft } from "../../src/lib/rem/stars.ts";
import type { Insight, Meaning, MemoryNode } from "../../src/lib/types.ts";
import type { RemContext } from "../../src/lib/rem/types.ts";

function node(id: number, user: string, ai = "응, 그랬구나."): MemoryNode {
  return { id, sessionId: "s", order: id, createdAt: new Date().toISOString(), user, ai };
}

function star(id: number, content: string, sourceNodeIds: number[]): Insight {
  return { id, mode: "dream", sourceNodeIds, content, createdAt: new Date().toISOString(), sessionId: "s" };
}

function makeCtx(over: Partial<RemContext> & { answer: (prompt: string) => string }): {
  ctx: RemContext;
  prompts: string[];
  marked: { nodes: number[][]; meanings: number[][] };
} {
  const prompts: string[] = [];
  const marked = { nodes: [] as number[][], meanings: [] as number[][] };
  const nodes = over.nodes ?? [];
  const ctx: RemContext = {
    runId: "r",
    sessionId: "s",
    nodes,
    meanings: over.meanings ?? [],
    stars: over.stars ?? [],
    validNodeIds: over.validNodeIds ?? new Set(nodes.map((n) => n.id)),
    attitude: over.attitude,
    temperature: 1.2,
    shouldStop: over.shouldStop ?? (() => false),
    async markReading(ids) {
      marked.nodes.push(ids);
    },
    async markMeaning(ids) {
      marked.meanings.push(ids);
    },
    async ask(prompt) {
      prompts.push(prompt);
      return { text: over.answer(prompt) };
    },
  };
  return { ctx, prompts, marked };
}

const ops = (stars: unknown[]) => JSON.stringify({ stars });

test("꿈: A1~A4를 한 장면에 펼쳐 연관된 것끼리 묶어 별 I1(A1,A3)·I2(A2,A4)를 만든다", async () => {
  const nodes = [node(1, "수학 시험이 걱정돼"), node(2, "친구랑 다퉜어"), node(3, "시험 범위가 너무 넓어"), node(4, "친구가 먼저 연락 안 해")];
  const { ctx, prompts } = makeCtx({
    nodes,
    attitude: "다정하게 답한다",
    answer: () =>
      ops([
        { op: "new", content: "시험 앞에서는 범위가 넓은 것부터 걱정한다", nodeIds: [1, 3] },
        { op: "new", content: "친구와 다투면 먼저 연락해 주기를 기다린다", nodeIds: [2, 4] },
      ]),
  });
  const out = await dreamMode.run(ctx);
  assert.equal(prompts.length, 1, "노드 4개는 한 장면(한 번의 모델 호출)");
  for (const id of [1, 2, 3, 4]) assert.ok(prompts[0].includes(`노드="${id}"`));
  assert.ok(prompts[0].includes("<지금 나의 태도>"), "꿈은 지금 태도(시스템 프롬프트 일부)를 함께 본다");
  assert.equal(out.length, 2);
  assert.deepEqual(out.map((s) => s.sourceNodeIds), [[1, 3], [2, 4]]);
  assert.ok(out.every((s) => s.id === undefined && s.touched));
});

test("꿈: A5·A6이 오면 A1~A4는 보지 않고 별 I1·I2와 새 노드만 보고 고치거나 새 별을 만든다", async () => {
  const stars = toDrafts([
    star(11, "시험 앞에서는 범위가 넓은 것부터 걱정한다", [1, 3]),
    star(12, "친구와 다투면 먼저 연락해 주기를 기다린다", [2, 4]),
  ]);
  const { ctx, prompts } = makeCtx({
    nodes: [node(5, "이번엔 시험 범위를 나눠서 미리 했어"), node(6, "고양이를 키우고 싶어")],
    validNodeIds: new Set([1, 2, 3, 4, 5, 6]),
    stars,
    answer: () =>
      ops([
        { op: "update", key: "#11", content: "시험 범위가 넓으면 걱정하지만 요즘은 나눠서 미리 준비한다", nodeIds: [5] },
        { op: "new", content: "동물과 함께하는 생활을 바란다", nodeIds: [6] },
      ]),
  });
  const out = await dreamMode.run(ctx);
  const p = prompts[0];
  assert.ok(p.includes("[#11]") && p.includes("[#12]"), "지금까지의 별을 보여 준다");
  assert.ok(p.includes('노드="5"') && p.includes('노드="6"'));
  for (const old of [1, 2, 3, 4]) assert.ok(!p.includes(`노드="${old}"`), `옛 노드 ${old}는 다시 읽지 않는다`);

  const i1 = out.find((s) => s.id === 11)!;
  assert.equal(i1.content, "시험 범위가 넓으면 걱정하지만 요즘은 나눠서 미리 준비한다", "사실이 바뀌면 별을 고친다");
  assert.deepEqual(i1.sourceNodeIds, [1, 3, 5]);
  assert.ok(i1.touched);
  assert.equal(out.find((s) => s.id === 12)!.touched, false, "관련 없는 별은 그대로");
  const i3 = out.find((s) => s.id === undefined)!;
  assert.deepEqual(i3.sourceNodeIds, [6]);
});

test("꿈: 새 노드가 많으면 장면을 나누고, 앞 장면에서 생긴 별을 다음 장면이 이어 본다", async () => {
  const nodes = Array.from({ length: DREAM_SCENE_NODES + 2 }, (_, i) => node(i + 1, `기억 ${i + 1}`));
  let call = 0;
  const { ctx, prompts } = makeCtx({
    nodes,
    answer: () => (++call === 1 ? ops([{ op: "new", content: "첫 장면에서 찾은 별", nodeIds: [1, 2] }]) : ops([])),
  });
  await dreamMode.run(ctx);
  assert.equal(prompts.length, 2);
  assert.ok(prompts[1].includes("첫 장면에서 찾은 별"));
  assert.ok(!prompts[1].includes('노드="1"'));
});

test("꿈: 새 노드와 이어진 이야기 의미가 있으면 함께 보여 주고 별자리(의미)로 표시한다", async () => {
  const meaning: Meaning = {
    id: 7, storyId: 1, sessionId: "s", nodeIds: [1, 2], title: "여름 방학", essence: "바다에 간 기억", keywords: ["바다"], createdAt: "",
  };
  const { ctx, prompts, marked } = makeCtx({
    nodes: [node(1, "바다 갔어"), node(2, "모래성 쌓았어")],
    meanings: [meaning],
    answer: () => ops([]),
  });
  await dreamMode.run(ctx);
  assert.ok(prompts[0].includes("[의미 #7] 여름 방학"));
  assert.deepEqual(marked.meanings, [[7]]);
});

test("꿈: 새 노드가 하나뿐이어도 꾼다 (잠들기 버튼이 하나라서)", async () => {
  const { ctx, prompts } = makeCtx({
    nodes: [node(1, "오늘 피곤해")],
    answer: () => ops([{ op: "new", content: "피곤한 날에는 말수가 줄어든다", nodeIds: [1] }]),
  });
  assert.equal((await dreamMode.run(ctx)).length, 1);
  assert.equal(prompts.length, 1);
});

test("꿈: 새 기억이 없고 다시 비춰 볼 별도 하나뿐이면 멈춘다", async () => {
  const { ctx } = makeCtx({ stars: toDrafts([star(1, "운동을 좋아한다", [1])]), validNodeIds: new Set([1]), answer: () => ops([]) });
  await assert.rejects(() => dreamMode.run(ctx), /새 기억이 없어요/);
});

test("꿈: 새 노드가 없으면 별끼리만 다시 비춰 본다 (옛 노드는 여전히 안 읽음)", async () => {
  const stars = toDrafts([star(1, "운동을 좋아한다", [1]), star(2, "아침마다 달린다", [2])]);
  const { ctx, prompts } = makeCtx({
    stars,
    validNodeIds: new Set([1, 2]),
    answer: () => ops([{ op: "merge", keys: ["#1", "#2"], content: "아침마다 달릴 만큼 운동을 좋아한다", nodeIds: [] }]),
  });
  const out = await dreamMode.run(ctx);
  assert.ok(prompts[0].includes("새 기억 없음"));
  assert.equal(out.length, 1);
  assert.equal(out[0].id, 1);
  assert.deepEqual(out[0].mergedFrom, [2]);
});

test("꿈: 억지 연결(strength < 0.3)은 별이 되지 않는다", async () => {
  const { ctx } = makeCtx({
    nodes: [node(1, "a"), node(2, "b")],
    answer: () => ops([{ op: "new", content: "연결이 약해요", nodeIds: [1, 2], strength: 0.1 }]),
  });
  assert.equal((await dreamMode.run(ctx)).length, 0);
});

test("꿈: 멈추면 남은 장면을 꾸지 않는다", async () => {
  let stop = false;
  const nodes = Array.from({ length: DREAM_SCENE_NODES * 2 }, (_, i) => node(i + 1, `기억 ${i + 1}`));
  const { ctx, prompts } = makeCtx({
    nodes,
    shouldStop: () => stop,
    answer: () => {
      stop = true;
      return ops([]);
    },
  });
  await dreamMode.run(ctx);
  assert.equal(prompts.length, 1);
});

test("정리: 새 노드를 하나씩 읽으며 별에 덧붙인다 (같은 뜻은 새 별이 아니라 기존 별 갱신)", async () => {
  const stars: StarDraft[] = toDrafts([star(3, "급한 일이 생기면 먼저 범위를 묻고 작게 나누려 한다", [1])]);
  const { ctx, prompts, marked } = makeCtx({
    nodes: [node(8, "과제가 갑자기 생겼어"), node(9, "강아지 산책했어")],
    validNodeIds: new Set([1, 8, 9]),
    stars,
    answer: (p) =>
      p.includes('노드="8"')
        ? ops([{ op: "new", content: "급한 일이 생기면 먼저 범위를 묻고 작게 나누려 한다", nodeIds: [8] }])
        : ops([{ op: "new", content: "산책하며 기분을 푼다", nodeIds: [9] }]),
  });
  const out = await consolidateMode.run(ctx);
  assert.equal(prompts.length, 2, "노드 하나에 한 번");
  assert.deepEqual(marked.nodes, [[8], [9]]);
  assert.ok(prompts[1].includes("[#3]"), "앞 노드에서 바뀐 별을 다음 노드가 이어 본다");
  assert.equal(out.length, 2, "같은 뜻의 별은 중복되지 않는다");
  assert.deepEqual(out.find((s) => s.id === 3)!.sourceNodeIds, [1, 8]);
});

test("정리: 모델이 그냥 글로 답해도(모의·JSON 실패) 그 노드를 근거로 새 별이 된다", async () => {
  const { ctx } = makeCtx({ nodes: [node(4, "오늘 피곤해")], answer: () => "피곤한 날에는 말수가 줄어든다." });
  const out = await consolidateMode.run(ctx);
  assert.equal(out.length, 1);
  assert.deepEqual(out[0].sourceNodeIds, [4]);
});

test("입장: 꿈꾸는 것은 대화해 온 AI 자신 — 노드는 '이 사람이 한 말 / 내가 한 말'로, 해석 근거는 이 사람의 말뿐", async () => {
  const { DREAM_SYSTEM_PROMPT, CONSOLIDATE_SYSTEM_PROMPT, formatMemory } = await import("../../src/lib/prompts/rem.ts");
  for (const sys of [DREAM_SYSTEM_PROMPT, CONSOLIDATE_SYSTEM_PROMPT]) {
    assert.ok(sys.includes("너는 이 사람과 대화해 온 바로 그 AI야"));
    assert.ok(sys.includes("해석의 근거는 \"이 사람이 한 말\"뿐"));
    assert.ok(!sys.includes("대화 상대"), "'대화 상대'처럼 누구인지 모호한 말을 쓰지 않는다");
  }
  const chat = formatMemory({ id: 3, user: "시험이 걱정돼", ai: "범위를 작게 나눠 봐요" });
  assert.ok(chat.includes("이 사람이 한 말: 시험이 걱정돼"));
  assert.ok(chat.includes("내가 한 말: 범위를 작게 나눠 봐요"));
  const story = formatMemory({ id: 4, user: "여름에 바다에 갔다", ai: "이야기 잘 들었어요.", storyId: 1 });
  assert.ok(story.includes("긴 이야기의 한 조각"));
});
