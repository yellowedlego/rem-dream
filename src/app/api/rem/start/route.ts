import { NextResponse } from "next/server";
import { readStore, updateStore } from "@/lib/store";
import { getMode } from "@/lib/rem/registry";
import { startRemRun } from "@/lib/rem/runner";
import { dreamCursor, newNodesSince, sessionStars } from "@/lib/rem/session-stars";
import type { RemModeId, RemRun } from "@/lib/types";

export async function POST(req: Request) {
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const { sessionId, temperature } = body;
  // 잠들기는 꿈 하나다. mode를 안 보내면 꿈. ("consolidate"는 예전 호환용으로만 남아 있다)
  const mode = body.mode ?? "dream";

  if (!sessionId || typeof sessionId !== "string" || !sessionId.trim()) {
    return NextResponse.json({ error: "sessionId is required" }, { status: 400 });
  }

  if (!mode || typeof mode !== "string") {
    return NextResponse.json({ error: "mode is required" }, { status: 400 });
  }

  const registeredMode = getMode(mode as RemModeId);
  if (!registeredMode) {
    return NextResponse.json(
      { error: `Invalid or unsupported REM mode: ${mode}` },
      { status: 400 }
    );
  }

  const trimmedSessionId = sessionId.trim();
  const store = await readStore();

  // Concurrency check: 409 Conflict if active run exists for this session or globally
  const isRunning = store.runs?.some(
    (r) =>
      r.status === "running" &&
      (!r.sessionId || r.sessionId === trimmedSessionId)
  );
  if (isRunning) {
    return NextResponse.json(
      { error: "A REM run is already in progress for this session." },
      { status: 409 }
    );
  }

  // Precondition: At least 1 memory node required
  const sessionNodes = (store.nodes || []).filter(
    (n) => n.sessionId === trimmedSessionId
  );
  if (sessionNodes.length === 0) {
    return NextResponse.json(
      { error: "At least 1 memory node is required to start REM." },
      { status: 422 }
    );
  }

  // 꿈은 꿀 거리가 있어야 한다: 지난 잠 이후 새 노드가 하나라도 있거나, 다시 비춰 볼 별이 둘 이상
  if (mode === "dream") {
    const stars = sessionStars(store, trimmedSessionId);
    const fresh = newNodesSince(store, trimmedSessionId, dreamCursor(store, trimmedSessionId, stars));
    if (fresh.length === 0 && stars.length < 2) {
      return NextResponse.json(
        { error: "지난 잠 이후 새 기억이 없어요. 이야기를 조금 더 나눈 뒤 잠들어 주세요." },
        { status: 422 }
      );
    }
  }

  const runId = `run-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const run: RemRun = {
    id: runId,
    sessionId: trimmedSessionId,
    mode: mode as RemModeId,
    temperature:
      typeof temperature === "number"
        ? temperature
        : registeredMode.defaultTemperature,
    status: "running",
    startedAt: new Date().toISOString(),
    finishedAt: null,
    currentNodeIds: [],
    insightIds: [],
    proposalId: null,
    error: null,
    // 관람객 REM은 그 관람객의 개인 인격만 바꾼다
    scope: `session:${trimmedSessionId}`,
  };

  await updateStore((s) => {
    if (!Array.isArray(s.runs)) {
      s.runs = [];
    }
    s.runs.push(run);
  });

  // Launch asynchronous execution
  startRemRun(run);

  return NextResponse.json({ runId }, { status: 202 });
}
