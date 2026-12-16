import { test } from "node:test";
import assert from "node:assert/strict";
import { MAX_STARS, applyStarOps, overlap, parseStarOps, removedStarIds, toDrafts } from "../../src/lib/rem/stars.ts";
import { dreamCursor, newNodesSince, persistStars, sessionStars } from "../../src/lib/rem/session-stars.ts";
import type { Insight, MemoryNode, Store } from "../../src/lib/types.ts";

const ins = (id: number, content: string, nodes: number[], sessionId?: string): Insight => ({
  id, mode: "consolidate", sourceNodeIds: nodes, content, createdAt: "", ...(sessionId ? { sessionId } : {}),
});
const node = (id: number, sessionId = "s"): MemoryNode => ({ id, sessionId, order: id, createdAt: "", user: `말 ${id}`, ai: "응" });

function store(over: Partial<Store>): Store {
  return { nodes: [], insights: [], personas: [], activePersona: 1, proposals: [], runs: [], stories: [], meanings: [], ...over };
}

test("parseStarOps: 새 모양·예전 모양·그냥 글·깨진 JSON", () => {
  assert.deepEqual(parseStarOps('{"stars":[{"op":"update","key":3,"content":"고침","nodeIds":["5"]}]}', []), [
    { op: "update", key: "#3", content: "고침", nodeIds: [5] },
  ]);
  assert.deepEqual(parseStarOps('```json\n{"content":"예전","sourceNodeIds":[1]}\n```', [9]), [
    { op: "new", content: "예전", nodeIds: [1] },
  ]);
  assert.deepEqual(parseStarOps("그냥 문장", [9]), [{ op: "new", content: "그냥 문장", nodeIds: [9] }]);
  assert.deepEqual(parseStarOps('{"stars": [', [9]), []);
  assert.deepEqual(parseStarOps('{"stars":[{"op":"merge","keys":["#1"],"content":"x"}]}', []), [], "합치기는 별 2개 이상");
});

test("parseStarOps: 별 문장은 120자로 자른다", () => {
  const [op] = parseStarOps(JSON.stringify({ stars: [{ op: "new", content: "가".repeat(300), nodeIds: [1] }] }), []);
  assert.ok(op.op === "new" && op.content.length === 120);
});

test("applyStarOps: 근거 노드는 이 세션에 있는 번호만, 다 틀리면 이번에 읽은 노드로", () => {
  const out = applyStarOps([], [{ op: "new", content: "새 별", nodeIds: [999] }], {
    validNodeIds: new Set([1, 2]),
    fallbackNodeIds: [2],
  });
  assert.deepEqual(out[0].sourceNodeIds, [2]);
  const none = applyStarOps([], [{ op: "new", content: "근거 없음", nodeIds: [999] }], { validNodeIds: new Set([1]) });
  assert.equal(none.length, 0, "근거 없는 새 별은 버린다");
});

test("applyStarOps: 없는 별을 고치라고 하면 새 별로 받는다", () => {
  const out = applyStarOps([], [{ op: "update", key: "#77", content: "새로", nodeIds: [1] }], { validNodeIds: new Set([1]) });
  assert.equal(out.length, 1);
  assert.equal(out[0].id, undefined);
});

test("applyStarOps: 거의 같은 새 별은 기존 별 갱신이 된다 (중복 없음)", () => {
  assert.ok(overlap("시험 전에는 범위를 작게 나눈다", "시험 전에는 범위를 작게 나눈다.") >= 0.7);
  const before = toDrafts([ins(1, "시험 전에는 범위를 작게 나눈다", [1])]);
  const out = applyStarOps(before, [{ op: "new", content: "시험 전에는 범위를 작게 나눈다.", nodeIds: [2] }], {
    validNodeIds: new Set([1, 2]),
  });
  assert.equal(out.length, 1);
  assert.deepEqual(out[0].sourceNodeIds, [1, 2]);
  assert.equal(before[0].sourceNodeIds.length, 1, "입력 배열은 건드리지 않는다");
});

test("applyStarOps: 상한을 넘으면 이번에 안 건드린 별 중 근거가 적은 것부터 뺀다", () => {
  const before = toDrafts(Array.from({ length: MAX_STARS }, (_, i) => ins(i + 1, `서로 다른 별 ${"가나다라마바사아자차"[i]}${i}`, i === 0 ? [1] : [1, 2])));
  const out = applyStarOps(before, [{ op: "new", content: "완전히 새로운 면모 하나", nodeIds: [3] }], {
    validNodeIds: new Set([1, 2, 3]),
  });
  assert.equal(out.length, MAX_STARS);
  assert.ok(!out.some((s) => s.id === 1), "근거 1개짜리 별이 빠진다");
  assert.deepEqual(removedStarIds(before, out), [1]);
});

test("sessionStars: sessionId가 붙은 별 + 예전 기록(이 세션 노드가 근거)만", () => {
  const st = store({
    nodes: [node(1), node(2), node(3, "other")],
    insights: [ins(1, "내 별", [1], "s"), ins(2, "예전 별", [2]), ins(3, "남의 별", [3]), ins(4, "남의 세션", [1], "other")],
  });
  assert.deepEqual(sessionStars(st, "s").map((i) => i.id), [1, 2]);
});

test("dreamCursor·newNodesSince: 다음 잠은 지난번에 읽은 뒤의 노드만 (오래된 것부터 12개)", () => {
  const nodes = Array.from({ length: 20 }, (_, i) => node(i + 1));
  const st = store({ nodes, dreamCursors: { s: 4 } });
  assert.equal(dreamCursor(st, "s", []), 4);
  const fresh = newNodesSince(st, "s", 4);
  assert.equal(fresh.length, 12);
  assert.equal(fresh[0].id, 5);
  // 커서 기록이 없는 예전 세션은 별의 근거 노드까지 읽은 것으로 본다
  assert.equal(dreamCursor(store({ nodes }), "s", [ins(1, "x", [2, 7])]), 7);
});

test("persistStars: 고친 별은 번호 유지·revision 증가, 새 별은 새 번호, 합쳐진 별은 삭제, 커서 이동", () => {
  const st = store({
    nodes: [1, 2, 3, 4, 5, 6].map((id) => node(id)),
    insights: [ins(11, "I1", [1, 3], "s"), ins(12, "I2", [2, 4], "s"), ins(13, "I2와 같은 뜻", [2], "s")],
    dreamCursors: { s: 4 },
  });
  const before = toDrafts(st.insights);
  const after = applyStarOps(
    before,
    [
      { op: "update", key: "#11", content: "I1 고침", nodeIds: [5] },
      { op: "merge", keys: ["#12", "#13"], content: "I2 합침", nodeIds: [] },
      { op: "new", content: "I3 새 면모", nodeIds: [6] },
    ],
    { validNodeIds: new Set([1, 2, 3, 4, 5, 6]) }
  );
  const res = persistStars(st, { sessionId: "s", mode: "dream", before, after, readNodeIds: [5, 6] });

  const i1 = st.insights.find((i) => i.id === 11)!;
  assert.equal(i1.content, "I1 고침");
  assert.equal(i1.revision, 1);
  assert.equal(i1.mode, "dream");
  assert.deepEqual(i1.sourceNodeIds, [1, 3, 5]);
  assert.ok(!st.insights.some((i) => i.id === 13), "합쳐진 별은 사라진다");
  assert.equal(st.insights.find((i) => i.id === 12)!.content, "I2 합침");
  const i3 = st.insights.find((i) => i.content === "I3 새 면모")!;
  assert.equal(i3.id, 14);
  assert.equal(i3.sessionId, "s");
  assert.deepEqual(res.touchedIds.sort(), [11, 12, 14]);
  assert.deepEqual(res.stars.map((i) => i.id).sort(), [11, 12, 14]);
  assert.equal(st.dreamCursors!.s, 6);
});
