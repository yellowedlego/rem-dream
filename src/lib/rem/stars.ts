/**
 * 별(통찰) 이어 가기 — 꿈의 핵심 규칙 (순수 함수, 모델·저장소 없음)
 *
 * 노드(입력·출력 한 쌍) A1~A4를 꿈에서 읽고 서로 연관된 것끼리 묶어 별 I1, I2를 만든다.
 * 다음에 A5~A6이 오면 A1~A4는 다시 읽지 않는다. 지금까지의 별 I1, I2와 새 노드만 보고
 * 별에 덧붙이거나(update), 사실이 바뀌었으면 고치거나(update), 새 별 I3를 만들거나(new), 겹치는 별을 합친다(merge).
 *
 * 모델은 "별을 이렇게 바꿔라"는 작업 목록(StarOp[])만 내고, 실제로 반영·검증하는 것은 이 파일이다.
 */
import type { Insight } from "../types.ts";

/** 한 세션이 들고 있을 수 있는 별 개수 상한. 넘치면 모델에게 합치라고 하고, 그래도 넘치면 근거가 가장 적은 별부터 뺀다 */
export const MAX_STARS = 10;
/** 별 한 개 문장 길이 상한 (압축 요약이 아니라 해석 한두 문장) */
export const STAR_MAX_CHARS = 120;

/** 작업 중인 별. id가 있으면 저장소에 이미 있는 별, 없으면 이번 꿈에서 새로 생긴 별 */
export interface StarDraft {
  /** 저장소의 별 번호 (새 별이면 없음) */
  id?: number;
  /** 이번 꿈 안에서 부르는 이름: 기존 별은 "#3", 새 별은 "새1" */
  key: string;
  content: string;
  sourceNodeIds: number[];
  /** 이번 꿈에서 바뀌었나 */
  touched: boolean;
  /** 이 별로 합쳐져 사라지는 기존 별 번호 */
  mergedFrom: number[];
}

export type StarOp =
  | { op: "update"; key: string; content: string; nodeIds: number[] }
  | { op: "new"; content: string; nodeIds: number[] }
  | { op: "merge"; keys: string[]; content: string; nodeIds: number[] };

/** 저장소의 별을 작업용으로 */
export function toDrafts(stars: Insight[]): StarDraft[] {
  return stars.map((s) => ({
    id: s.id,
    key: `#${s.id}`,
    content: s.content,
    sourceNodeIds: [...s.sourceNodeIds],
    touched: false,
    mergedFrom: [],
  }));
}

/** 모델에게 보여 줄 별 목록 */
export function formatStars(drafts: StarDraft[]): string {
  if (drafts.length === 0) return "(아직 별이 없음)";
  return drafts
    .map((d) => `[${d.key}] ${d.content} (근거 노드: ${d.sourceNodeIds.join(", ") || "없음"})`)
    .join("\n");
}

function clip(text: string): string {
  const t = text.replace(/\s+/g, " ").trim();
  return t.length > STAR_MAX_CHARS ? `${t.slice(0, STAR_MAX_CHARS - 1)}…` : t;
}

function nums(x: unknown): number[] {
  if (!Array.isArray(x)) return [];
  return x.map((v) => (typeof v === "string" ? parseInt(v, 10) : v)).filter((v): v is number => Number.isInteger(v));
}

function keyOf(x: unknown): string | null {
  if (typeof x === "number" && Number.isInteger(x)) return `#${x}`;
  if (typeof x !== "string") return null;
  const t = x.trim();
  if (/^\d+$/.test(t)) return `#${t}`;
  return t || null;
}

/**
 * 모델 답을 작업 목록으로 읽는다. 받는 모양:
 * - { "stars": [ {op, key|keys, content, nodeIds} ... ] } 또는 그 배열만
 * - 예전 모양 { content, sourceNodeIds } / { insights: [...] } → 새 별
 * - 그냥 글 (모의 응답·JSON 실패) → 새 별 하나 (근거는 fallbackNodeIds)
 */
export function parseStarOps(text: string, fallbackNodeIds: number[]): StarOp[] {
  let raw = text.trim();
  if (!raw) return [];
  if (raw.startsWith("```")) raw = raw.replace(/^```(?:json)?\n?/, "").replace(/\n?```$/, "").trim();

  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    if (raw.startsWith("{") || raw.startsWith("[")) return [];
    return [{ op: "new", content: clip(raw), nodeIds: [...fallbackNodeIds] }];
  }

  const list: unknown[] = Array.isArray(json)
    ? json
    : json && typeof json === "object"
      ? Array.isArray((json as { stars?: unknown }).stars)
        ? (json as { stars: unknown[] }).stars
        : Array.isArray((json as { insights?: unknown }).insights)
          ? (json as { insights: unknown[] }).insights
          : [json]
      : [];

  const ops: StarOp[] = [];
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const o = item as Record<string, unknown>;
    const content = typeof o.content === "string" ? clip(o.content) : "";
    if (!content) continue;
    if (typeof o.strength === "number" && o.strength < 0.3) continue; // 억지 연결은 버린다
    const nodeIds = nums(o.nodeIds ?? o.sourceNodeIds);
    const op = typeof o.op === "string" ? o.op : "new";
    if (op === "update") {
      const key = keyOf(o.key ?? o.id);
      if (key) ops.push({ op: "update", key, content, nodeIds });
    } else if (op === "merge") {
      const keys = (Array.isArray(o.keys) ? o.keys : Array.isArray(o.ids) ? o.ids : [])
        .map(keyOf)
        .filter((k): k is string => !!k);
      if (keys.length >= 2) ops.push({ op: "merge", keys, content, nodeIds });
    } else {
      ops.push({ op: "new", content, nodeIds: nodeIds.length ? nodeIds : [...fallbackNodeIds] });
    }
  }
  return ops;
}

/** 한글 두 글자 조각 집합 (중복 별 찾기용) */
function bigrams(text: string): Set<string> {
  const t = text.replace(/[^0-9a-zA-Z가-힣]/g, "");
  const out = new Set<string>();
  for (let i = 0; i < t.length - 1; i++) out.add(t.slice(i, i + 2));
  return out;
}

/** 두 문장이 얼마나 겹치나 (0~1, 짧은 쪽 기준) */
export function overlap(a: string, b: string): number {
  const A = bigrams(a);
  const B = bigrams(b);
  if (A.size === 0 || B.size === 0) return 0;
  let hit = 0;
  for (const g of A) if (B.has(g)) hit++;
  return hit / Math.min(A.size, B.size);
}

/** 이 정도 겹치면 같은 별로 본다 */
export const DUPLICATE_OVERLAP = 0.7;

export interface ApplyOptions {
  /** 근거로 인정하는 노드 번호 (이 세션에 실제로 있는 것) */
  validNodeIds: Set<number>;
  /** 새 별의 근거 번호가 모두 틀렸을 때 대신 붙일 번호 (이번에 읽은 노드) */
  fallbackNodeIds?: number[];
  maxStars?: number;
}

/**
 * 작업 목록을 별 목록에 반영한다. 입력 배열은 건드리지 않고 새 배열을 돌려준다.
 * - update: 그 별의 문장을 바꾸고 근거 노드를 더한다 (없는 key면 새 별로)
 * - new: 기존 별과 거의 같으면(겹침 70% 이상) 그 별의 update로 바꾼다 → 중복이 안 생긴다
 * - merge: 여러 별을 하나로 합친다. 합쳐진 기존 별 번호는 mergedFrom에 남는다
 * - 근거 노드는 이 세션에 있는 번호만 남긴다
 */
export function applyStarOps(drafts: StarDraft[], ops: StarOp[], opts: ApplyOptions): StarDraft[] {
  const max = opts.maxStars ?? MAX_STARS;
  let stars = drafts.map((d) => ({ ...d, sourceNodeIds: [...d.sourceNodeIds], mergedFrom: [...d.mergedFrom] }));
  let newCount = stars.filter((s) => s.id === undefined).length;
  const valid = (ids: number[]) => Array.from(new Set(ids.filter((id) => opts.validNodeIds.has(id))));
  const addNodes = (s: StarDraft, ids: number[]) => {
    s.sourceNodeIds = Array.from(new Set([...s.sourceNodeIds, ...valid(ids)]));
  };

  for (const op of ops) {
    if (op.op === "update") {
      const target = stars.find((s) => s.key === op.key);
      if (target) {
        target.content = op.content;
        addNodes(target, op.nodeIds);
        target.touched = true;
        continue;
      }
      // 없는 별을 고치라고 하면 새 별로 받는다
    }
    if (op.op === "update" || op.op === "new") {
      const same = stars.find((s) => overlap(s.content, op.content) >= DUPLICATE_OVERLAP);
      if (same) {
        same.content = op.content;
        addNodes(same, op.nodeIds);
        same.touched = true;
        continue;
      }
      let ids = valid(op.nodeIds);
      if (ids.length === 0) ids = valid(opts.fallbackNodeIds ?? []);
      newCount++;
      stars.push({ key: `새${newCount}`, content: op.content, sourceNodeIds: ids, touched: true, mergedFrom: [] });
      continue;
    }
    // merge
    const parts = stars.filter((s) => op.keys.includes(s.key));
    if (parts.length < 2) continue;
    const keep = parts.find((p) => p.id !== undefined) ?? parts[0];
    keep.content = op.content;
    for (const p of parts) {
      if (p === keep) continue;
      addNodes(keep, p.sourceNodeIds);
      if (p.id !== undefined) keep.mergedFrom.push(p.id);
      keep.mergedFrom.push(...p.mergedFrom);
    }
    addNodes(keep, op.nodeIds);
    keep.touched = true;
    stars = stars.filter((s) => s === keep || !parts.includes(s));
  }

  // 근거가 하나도 없는 새 별은 버린다 (기억에 없는 것을 지어낸 별)
  stars = stars.filter((s) => s.id !== undefined || s.sourceNodeIds.length > 0);

  // 상한: 이번에 손대지 않은 별 중 근거가 가장 적은 것부터 뺀다 (그래도 넘치면 오래된 새 별부터)
  while (stars.length > max) {
    const pool = stars.filter((s) => !s.touched);
    const victims = (pool.length ? pool : stars).slice().sort((a, b) => a.sourceNodeIds.length - b.sourceNodeIds.length);
    const v = victims[0];
    stars = stars.filter((s) => s !== v);
  }
  return stars;
}

/** 저장소에서 사라져야 할 기존 별 번호 (합쳐졌거나 상한 때문에 빠진 것) */
export function removedStarIds(before: StarDraft[], after: StarDraft[]): number[] {
  const kept = new Set(after.map((s) => s.id).filter((id): id is number => id !== undefined));
  return before.map((s) => s.id).filter((id): id is number => id !== undefined && !kept.has(id));
}
