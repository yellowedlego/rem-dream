import type {
  Meaning,
  MemoryNode,
  ModelPurpose,
  PersonaScope,
  RemModeId,
} from "../types.ts";
import type { StarDraft } from "./stars.ts";

export interface RemContext {
  runId: string;
  sessionId: string;
  scope?: PersonaScope;
  /** 지난 잠 이후 새로 생긴 노드만 (이미 별이 된 옛 노드는 들어오지 않는다) */
  nodes: MemoryNode[];
  /** 새 노드와 이어진 이야기 의미 (긴 이야기를 처음 쪼갤 때 묶어 둔 것) */
  meanings: Meaning[];
  /** 지금까지의 별 (이 세션) */
  stars: StarDraft[];
  /** 이 세션에 실제로 있는 노드 번호 (별 근거 검증용) */
  validNodeIds: Set<number>;
  /** 지금 인격의 말투·태도 파트 (꿈이 함께 본다) */
  attitude?: string;
  temperature: number;
  ask(
    prompt: string,
    opts?: {
      temperature?: number;
      systemInstruction?: string;
      purpose?: ModelPurpose;
    }
  ): Promise<{ text: string }>;
  markReading(nodeIds: number[]): Promise<void>;
  markMeaning(meaningIds: number[]): Promise<void>;
  /** 이 모드가 몇 단계로 돌지 알린다 (화면 진행 막대용). markReading/markMeaning 한 번 = 한 단계 */
  setTotal?(steps: number): Promise<void>;
  shouldStop(): boolean;
  signal?: AbortSignal;
}

export interface RemMode {
  id: RemModeId;
  label: string;
  defaultTemperature: number;
  /** 꿈이 끝난 뒤의 별 목록 전체 (바뀐 별은 touched, 새 별은 id 없음, 합쳐진 별 번호는 mergedFrom) */
  run(ctx: RemContext): Promise<StarDraft[]>;
}
