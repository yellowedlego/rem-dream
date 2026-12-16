/**
 * 세션의 별을 저장소에서 꺼내고(꿈 전), 꿈이 끝난 별을 저장소에 반영한다(꿈 후). Store 객체만 다루는 순수 함수.
 */
import type { Insight, MemoryNode, RemModeId, Store } from "../types.ts";
import type { StarDraft } from "./stars.ts";
import { MAX_STARS, removedStarIds } from "./stars.ts";

/** 한 번의 잠에서 읽는 새 노드 상한 (넘치는 노드는 다음 잠이 이어 읽는다) */
export const MAX_NEW_NODES = 12;

/**
 * 이 세션의 지금 별. sessionId가 붙은 별이 기준이고, 예전 기록(sessionId 없음)은
 * 이 세션 노드를 근거로 하거나 이 세션 실행에서 나온 것을 이 세션 별로 본다. 최근 것 MAX_STARS개.
 */
export function sessionStars(store: Store, sessionId: string): Insight[] {
  const nodeIds = new Set((store.nodes || []).filter((n) => n.sessionId === sessionId).map((n) => n.id));
  const runInsightIds = new Set(
    (store.runs || []).filter((r) => r.sessionId === sessionId).flatMap((r) => r.insightIds || [])
  );
  const mine = (store.insights || []).filter((i) =>
    i.sessionId !== undefined
      ? i.sessionId === sessionId
      : runInsightIds.has(i.id) || (i.sourceNodeIds.length > 0 && i.sourceNodeIds.every((id) => nodeIds.has(id)))
  );
  return mine.slice(-MAX_STARS);
}

/**
 * 꿈이 어디까지 읽었나. 기록이 없으면(예전 세션) 지금 별의 근거 노드 중 가장 큰 번호까지 읽은 것으로 본다.
 */
export function dreamCursor(store: Store, sessionId: string, stars: Insight[]): number {
  const saved = store.dreamCursors?.[sessionId];
  if (typeof saved === "number") return saved;
  return stars.reduce((max, s) => Math.max(max, ...s.sourceNodeIds, 0), 0);
}

/** 지난 잠 뒤에 새로 생긴 노드 (오래된 것부터 MAX_NEW_NODES개) */
export function newNodesSince(store: Store, sessionId: string, cursor: number): MemoryNode[] {
  return (store.nodes || [])
    .filter((n) => n.sessionId === sessionId && n.id > cursor)
    .sort((a, b) => a.id - b.id)
    .slice(0, MAX_NEW_NODES);
}

export interface PersistResult {
  /** 이번 꿈에서 새로 생기거나 바뀐 별 번호 */
  touchedIds: number[];
  /** 꿈이 끝난 뒤 이 세션의 별 전체 */
  stars: Insight[];
}

/**
 * 꿈이 끝난 별을 저장소에 반영한다 (updateStore 안에서 부른다).
 * - 합쳐지거나 상한 때문에 빠진 기존 별은 지운다
 * - 바뀐 기존 별은 번호를 그대로 두고 문장·근거·revision을 고친다
 * - 새 별은 새 번호로 넣는다
 * - 커서를 이번에 읽은 노드의 가장 큰 번호로 옮긴다
 */
export function persistStars(
  store: Store,
  opts: { sessionId: string; mode: RemModeId; before: StarDraft[]; after: StarDraft[]; readNodeIds: number[] }
): PersistResult {
  if (!Array.isArray(store.insights)) store.insights = [];
  const now = new Date().toISOString();
  // 새 번호는 지우기 전에 정한다: 지운 별의 번호를 새 별이 다시 쓰면 옛 제안의 근거 번호가 엉뚱한 별을 가리킨다
  let nextId = store.insights.reduce((max, i) => Math.max(max, i.id), 0) + 1;
  const removed = new Set(removedStarIds(opts.before, opts.after));
  store.insights = store.insights.filter((i) => !removed.has(i.id));

  const touchedIds: number[] = [];
  const finalIds: number[] = [];

  for (const d of opts.after) {
    if (d.id !== undefined) {
      const ins = store.insights.find((i) => i.id === d.id);
      if (!ins) continue;
      if (d.touched) {
        ins.content = d.content;
        ins.sourceNodeIds = [...d.sourceNodeIds];
        ins.mode = opts.mode;
        ins.updatedAt = now;
        ins.revision = (ins.revision ?? 0) + 1;
        touchedIds.push(ins.id);
      }
      ins.sessionId = opts.sessionId;
      finalIds.push(ins.id);
    } else {
      const id = nextId++;
      store.insights.push({
        id,
        mode: opts.mode,
        sourceNodeIds: [...d.sourceNodeIds],
        content: d.content,
        createdAt: now,
        sessionId: opts.sessionId,
        updatedAt: now,
        revision: 0,
      });
      touchedIds.push(id);
      finalIds.push(id);
    }
  }

  if (opts.readNodeIds.length > 0) {
    if (!store.dreamCursors) store.dreamCursors = {};
    const prev = store.dreamCursors[opts.sessionId] ?? 0;
    store.dreamCursors[opts.sessionId] = Math.max(prev, ...opts.readNodeIds);
  }

  const byId = new Map(store.insights.map((i) => [i.id, i]));
  return { touchedIds, stars: finalIds.map((id) => byId.get(id)!).filter(Boolean) };
}
