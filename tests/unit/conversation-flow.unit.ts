import { test } from "node:test";
import assert from "node:assert/strict";
import { CONVERSATION_FLOW, conversationFlowHint, withConversationFlow } from "../../src/lib/prompts/flow.ts";
import type { FlowTurn } from "../../src/lib/prompts/flow.ts";

const t = (user: string, ai: string): FlowTurn => ({ user, ai });

test("늘 붙는 규칙: 맞장구로 끝내지 않기 · 질문은 하나만", () => {
  const out = withConversationFlow("[인격]\n친절하다", [], "안녕");
  assert.ok(out.startsWith("[인격]\n친절하다\n\n[대화 이어 가기]"));
  assert.ok(CONVERSATION_FLOW.includes("맞장구 한마디로 끝내지 않는다"));
  assert.ok(!out.includes("[이번 답에서]"), "첫 대화에는 넘어가자는 지시가 없다");
});

test("한 이야기를 몇 번 안 주고받았으면 그대로 이어 간다", () => {
  assert.equal(conversationFlowHint([t("시험이 걱정돼", "어떤 과목이야?")], "수학이야"), null);
});

test("고민을 여러 번 털어놓으면 다른 일은 없었는지 묻게 한다", () => {
  const turns = [
    t("수학 시험이 걱정돼", "어떤 부분이 제일 걱정돼?"),
    t("범위가 너무 넓어서 막막해", "지금까지 어디까지 봤어?"),
    t("반도 못 봤어. 진짜 불안해", "남은 시간은 얼마나 있어?"),
  ];
  const hint = conversationFlowHint(turns, "일주일 남았어");
  assert.ok(hint?.includes("고민을 꽤 많이 털어놨어"));
  assert.ok(hint?.includes("다른 일은 없었어?"));
});

test("내가 같은 이야기를 계속 캐물었으면(질문으로 끝난 답이 이어지면) 넘어가게 한다", () => {
  const turns = [t("떡볶이 먹었어", "누구랑 먹었어?"), t("친구랑", "어디서 먹었어?"), t("학교 앞", "맛있었어?")];
  assert.ok(conversationFlowHint(turns, "응 맛있었어")?.includes("여러 번 주고받았어"));
});

test("바로 앞에서 이미 다른 일을 물었으면 또 재촉하지 않는다", () => {
  const turns = [
    t("걱정돼", "뭐가?"),
    t("시험이 걱정돼", "어떤 시험?"),
    t("수학 때문에 힘들어", "그랬구나. 그거 말고 오늘 다른 일은 없었어?"),
  ];
  assert.equal(conversationFlowHint(turns, "음"), null);
});

test("대답이 아주 짧아지면 새 이야깃거리를 열게 한다", () => {
  const hint = conversationFlowHint([t("오늘 학교 갔어", "무슨 수업이 제일 기억나?")], "그냥");
  assert.ok(hint?.includes("대답이 짧아졌어"));
});

test("REM이 바꾸는 인격 층과 섞이지 않게 맨 뒤에 붙는다", () => {
  const base = "[고정 규칙]\n...\n\n[인격]\n친절하다\n\n[말투]\n- 따뜻하게";
  const out = withConversationFlow(base, [], "안녕");
  assert.ok(out.startsWith(base));
});
