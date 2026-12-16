import "server-only";
import { readStore, updateStore } from "../store.ts";
import { callModel } from "../model/client.ts";
import { resolvePersona, sessionScope } from "../persona.ts";
import { getMode } from "./registry.ts";
import { createComparisonBefore } from "./compare.ts";
import { generateProposal } from "./proposal.ts";
import { loadAllReplays } from "./replay.ts";
import { toDrafts } from "./stars.ts";
import { dreamCursor, newNodesSince, persistStars, sessionStars } from "./session-stars.ts";
import { identityOf } from "../persona/assemble.ts";
import { formatStyleLines } from "../persona/style-lines.ts";
import type {
  MemoryNode,
  PersonaChangeItem,
  PersonaProposal,
  PersonaVersion,
  RemRun,
} from "../types.ts";
import type { RemContext } from "./types.ts";

/** 꿈이 함께 보는 지금 인격의 태도: 기본 정체성 + 말투 수치 문장 + 태도 노트 */
function attitudeOf(persona: PersonaVersion): string {
  const lines = [identityOf(persona.systemPrompt)];
  if (persona.style) lines.push(...formatStyleLines(persona.style));
  for (const n of persona.notes ?? []) lines.push(`- ${n.text}`);
  return lines.join("\n");
}

interface ActiveRunState {
  controller: AbortController;
  stopped: boolean;
}

const activeRuns = new Map<string, ActiveRunState>();

export async function isRemRunning(sessionId?: string): Promise<boolean> {
  const store = await readStore();
  return (
    store.runs?.some(
      (r) =>
        r.status === "running" &&
        (!sessionId || !r.sessionId || r.sessionId === sessionId)
    ) ?? false
  );
}

export async function stopRemRun(runId: string): Promise<boolean> {
  const active = activeRuns.get(runId);
  if (active) {
    active.stopped = true;
    active.controller.abort();
  }

  await updateStore((s) => {
    const r = s.runs?.find((item) => item.id === runId);
    if (r && r.status === "running") {
      r.status = "stopped";
      r.finishedAt = new Date().toISOString();
    }
  });

  return true;
}

export async function startRemRun(run: RemRun): Promise<void> {
  const controller = new AbortController();
  activeRuns.set(run.id, { controller, stopped: false });

  // Run in background without awaiting caller
  (async () => {
    const readNodeIds = new Set<number>();
    // 진행 단계: [잠들기 전 답 1] + [모드 단계들] + [제안 만들기 1]
    let modeSteps = 0;
    let marks = 0;
    let nodesToProcess: MemoryNode[] = [];
    const stepsAt = (done: number) => ({ total: modeSteps + 2, done: Math.min(done, modeSteps + 2) });

    try {
      const mode = getMode(run.mode);
      if (!mode) {
        throw new Error(`Unregistered REM mode: ${run.mode}`);
      }

      const initialStore = await readStore();
      const sessionNodes = (initialStore.nodes || []).filter(
        (n) => n.sessionId === run.sessionId
      );
      const activePersona = resolvePersona(initialStore, run.scope ?? sessionScope(run.sessionId));

      // 지금까지의 별 + 지난 잠 이후 새로 생긴 노드만 읽는다 (이미 별이 된 옛 노드는 다시 읽지 않는다)
      const starsBefore = toDrafts(sessionStars(initialStore, run.sessionId));
      const cursor = dreamCursor(initialStore, run.sessionId, sessionStars(initialStore, run.sessionId));
      nodesToProcess = newNodesSince(initialStore, run.sessionId, cursor);
      const newIds = new Set(nodesToProcess.map((n) => n.id));
      const sessionMeanings = (initialStore.meanings || []).filter(
        (m) => m.sessionId === run.sessionId && m.nodeIds.some((id) => newIds.has(id))
      );

      const ctx: RemContext = {
        runId: run.id,
        sessionId: run.sessionId,
        nodes: nodesToProcess,
        meanings: sessionMeanings,
        stars: starsBefore,
        validNodeIds: new Set(sessionNodes.map((n) => n.id)),
        attitude: attitudeOf(activePersona),
        temperature: run.temperature,
        signal: controller.signal,
        shouldStop(): boolean {
          return (
            controller.signal.aborted ||
            activeRuns.get(run.id)?.stopped === true
          );
        },
        async markReading(nodeIds: number[]): Promise<void> {
          for (const id of nodeIds) {
            readNodeIds.add(id);
          }
          marks++;
          await updateStore((s) => {
            const r = s.runs?.find((item) => item.id === run.id);
            if (r && r.status === "running") {
              r.currentNodeIds = [...nodeIds];
              r.steps = stepsAt(marks); // 기준 답 1 + 앞서 끝난 단계 (marks - 1)
            }
          });
        },
        async markMeaning(meaningIds: number[]): Promise<void> {
          marks++;
          await updateStore((s) => {
            const r = s.runs?.find((item) => item.id === run.id);
            if (r && r.status === "running") {
              r.currentMeaningIds = [...meaningIds];
              r.steps = stepsAt(marks);
            }
          });
        },
        async setTotal(steps: number): Promise<void> {
          modeSteps = Math.max(0, Math.floor(steps));
          await updateStore((s) => {
            const r = s.runs?.find((item) => item.id === run.id);
            if (r && r.status === "running") r.steps = stepsAt(1);
          });
        },
        async ask(prompt, opts) {
          if (ctx.shouldStop()) {
            throw new Error("REM run stopped");
          }
          const res = await callModel({
            prompt,
            systemInstruction: opts?.systemInstruction,
            temperature: opts?.temperature ?? run.temperature,
            purpose: opts?.purpose ?? "rem-step",
            runId: run.id,
          });
          return { text: res.text };
        },
      };

      // 0. Probe comparison baseline before sleep (outside updateStore)
      try {
        await createComparisonBefore({
          runId: run.id,
          sessionId: run.sessionId,
          scope: run.scope,
        });
      } catch (compErr) {
        console.error("[rem/runner] createComparisonBefore error:", compErr);
      }

      // 1. 꿈: 별을 덧붙이고·고치고·새로 만들고·합친다 (updateStore 밖에서 모델 호출)
      const starsAfter = await mode.run(ctx);
      await updateStore((s) => {
        const r = s.runs?.find((item) => item.id === run.id);
        if (r && r.status === "running") r.steps = stepsAt(modeSteps + 1);
      });

      if (ctx.shouldStop()) {
        await updateStore((s) => {
          const r = s.runs?.find((item) => item.id === run.id);
          if (r) {
            r.status = "stopped";
            r.finishedAt = new Date().toISOString();
          }
        });
        return;
      }

      // 2. 별을 저장하고 커서를 옮긴다 (다음 잠은 이 뒤의 노드만 읽는다)
      const persisted = await updateStore((s) => {
        const r = s.runs?.find((item) => item.id === run.id);
        if (!r || r.status !== "running") return null;
        const res = persistStars(s, {
          sessionId: run.sessionId,
          mode: run.mode,
          before: starsBefore,
          after: starsAfter,
          readNodeIds: nodesToProcess.map((n) => n.id),
        });
        r.insightIds = res.touchedIds;
        r.currentNodeIds = nodesToProcess.map((n) => n.id);
        return res;
      });
      if (!persisted) return;

      // 3. 별 전체를 보고 말투·태도 파트 수정 제안을 만든다 (updateStore 밖)
      const generatedProposal = await generateProposal({
        runId: run.id,
        sessionId: run.sessionId,
        scope: run.scope,
        currentPersona: activePersona,
        insights: persisted.stars,
        meanings: sessionMeanings,
        sessionNodes: sessionNodes.slice(-40),
      });

      // 4. 제안 저장, 실행 끝
      await updateStore((s) => {
        const r = s.runs?.find((item) => item.id === run.id);
        if (!r) return;
        if (r.status === "stopped") return;

        if (!Array.isArray(s.proposals)) s.proposals = [];
        const nextProposalId =
          (s.proposals.reduce((max, p) => Math.max(max, p.id), 0) ?? 0) + 1;
        const now = new Date().toISOString();

        const newProposal: PersonaProposal = {
          id: nextProposalId,
          ...generatedProposal,
          sourceInsightIds: persisted.stars.map((i) => i.id),
          createdAt: now,
        };
        s.proposals.push(newProposal);

        r.status = "done";
        r.finishedAt = now;
        r.error = null;
        r.steps = stepsAt(modeSteps + 2);
        r.proposalId = nextProposalId;
        r.currentNodeIds = Array.from(new Set([...nodesToProcess.map((n) => n.id), ...readNodeIds]));
      });
    } catch (caught) {
      const err = caught as { message?: string; name?: string };
      const isStopped = activeRuns.get(run.id)?.stopped;
      if (!isStopped) {
        const isNetworkErr =
          err?.message?.includes("fetch failed") ||
          err?.message?.includes("ENOTFOUND") ||
          err?.message?.includes("ECONNREFUSED") ||
          err?.name === "NetworkError";

        if (isNetworkErr) {
          try {
            const replays = await loadAllReplays();
            const replay = replays[0];
            if (replay && replay.proposal) {
              // 인터넷이 끊겨도 관람객이 제안 카드까지 볼 수 있게, 녹화본 제안을 이 세션의 제안으로 만든다.
              // 근거 노드는 녹화본의 번호가 아니라 이 관람객의 대화 노드로 바꾼다 (승인 검증이 세션 노드를 본다)
              const evidence = nodesToProcess.slice(0, 2).map((n) => n.id);
              await updateStore((s) => {
                const r = s.runs?.find((item) => item.id === run.id);
                if (!r || r.status !== "running") return;
                const now = new Date().toISOString();
                if (!Array.isArray(s.insights)) s.insights = [];
                let insightId = s.insights.reduce((max, i) => Math.max(max, i.id), 0) + 1;
                const insightIds: number[] = [];
                for (const step of replay.steps || []) {
                  s.insights.push({
                    id: insightId,
                    mode: run.mode,
                    sourceNodeIds: evidence,
                    content: step.insight.content,
                    createdAt: now,
                  });
                  insightIds.push(insightId++);
                }
                const base = resolvePersona(s, run.scope ?? sessionScope(run.sessionId));
                const items: PersonaChangeItem[] =
                  evidence.length >= 2
                    ? (replay.proposal.items || []).map((item, idx) => ({
                        ...item,
                        id: idx + 1,
                        change: { ...item.change, id: idx + 1 },
                        evidenceNodeIds: evidence,
                        sourceInsightIds: insightIds,
                        sourceMeaningIds: [],
                        status: "pending" as const,
                      }))
                    : [];
                if (!Array.isArray(s.proposals)) s.proposals = [];
                const proposalId = s.proposals.reduce((max, p) => Math.max(max, p.id), 0) + 1;
                if (items.length > 0) {
                  s.proposals.push({
                    id: proposalId,
                    runId: run.id,
                    summary: replay.proposal.summary || "자는 동안 이렇게 바뀌려 해요.",
                    items,
                    sourceInsightIds: insightIds,
                    baseVersion: base.version,
                    status: "pending",
                    createdAt: now,
                    decidedAt: null,
                  });
                }
                r.status = "done";
                r.source = "replay";
                r.finishedAt = now;
                r.error = null;
                r.insightIds = insightIds;
                r.proposalId = items.length > 0 ? proposalId : null;
                r.steps = stepsAt(modeSteps + 2);
              });
              return;
            }
          } catch {}
        }
      }

      await updateStore((s) => {
        const r = s.runs?.find((item) => item.id === run.id);
        if (r) {
          if (isStopped) {
            r.status = "stopped";
          } else {
            r.status = "error";
            r.error = err instanceof Error ? err.message : String(err);
          }
          r.finishedAt = new Date().toISOString();
        }
      });
    } finally {
      activeRuns.delete(run.id);
    }
  })();
}
