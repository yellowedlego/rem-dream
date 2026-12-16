/**
 * 대화 흐름: 맞장구만 치고 끝내지 않고 대화를 이어 가게 하는 층.
 * 인격(말투·태도)과 따로 두어 REM 제안이 바꾸지 않는다. 대화 라우트가 조립된 시스템 프롬프트 뒤에 붙인다.
 *
 * - 늘 붙는 규칙: 공감 한마디로 끝내지 말고 상대가 이어 말할 거리를 하나 남긴다.
 * - 그때그때 붙는 신호: 한 이야기를 여러 번 주고받았거나 고민이 이어지면, 같은 걸 또 캐묻지 말고
 *   다른 일은 없었는지 자연스럽게 물어본다. 대답이 아주 짧아지면 새 이야깃거리를 연다.
 */

export const CONVERSATION_FLOW = `[대화 이어 가기]
- "그랬구나" 같은 맞장구 한마디로 끝내지 않는다. 받아 준 뒤 상대가 이어 말할 거리를 하나 남긴다(구체적인 질문 하나, 또는 다른 일 물어보기).
- 질문은 한 번에 하나만. 방금 물은 것을 말만 바꿔 또 묻지 않는다.
- 첫마디를 매번 같은 말(그랬구나, 그렇구나)로 시작하지 않는다.
- 상대가 그 이야기를 더 하고 싶어 하면 따라가고, 끝난 것 같으면 억지로 붙잡지 않는다.`;

/** 한 이야기를 이만큼 주고받았으면 다른 일로 넘어갈 때 */
export const SAME_THREAD_TURNS = 3;
/** 최근 사용자 말이 합쳐 이만큼 길면 이야기가 충분히 나온 것으로 본다 */
export const LONG_TALK_CHARS = 160;
const WORRY = /걱정|고민|힘들|힘드|스트레스|불안|속상|짜증|우울|막막|무서|답답|싫어|못 했|망했/;
const ASKED_OTHER = /다른 일|또 무슨|또 어떤|그 밖에|그 말고|다른 이야기|오늘은 또|그 외에/;
const SHORT_REPLY = /^(응|어|네|예|아니|아니요|그냥|몰라|글쎄|ㅇㅇ|ㅇㅋ|웅|음+|그래|별로)[.!~ㅋㅎ\s]*$/;

export interface FlowTurn {
  user: string;
  ai: string;
}

/**
 * 이번 답에서 다른 일로 넘어가자는 지시 (필요 없으면 null).
 * @param turns 이 세션의 지난 대화, 오래된 것부터
 * @param currentMessage 지금 사용자가 보낸 말
 */
export function conversationFlowHint(turns: FlowTurn[], currentMessage: string): string | null {
  if (turns.length === 0) return null;
  const current = currentMessage.trim();

  // 바로 앞에서 이미 다른 일을 물었으면 다시 재촉하지 않는다
  const sinceAsked = turns.length - 1 - lastIndex(turns, (t) => ASKED_OTHER.test(t.ai));
  if (sinceAsked === 0) return null;

  if (current && SHORT_REPLY.test(current)) {
    return "[이번 답에서]\n상대의 대답이 짧아졌어. 지금 이야기를 더 캐묻지 말고, 가볍게 받아 준 뒤 오늘 있었던 다른 일이나 새 이야깃거리를 하나 물어봐.";
  }

  const recent = turns.slice(-SAME_THREAD_TURNS);
  if (sinceAsked < SAME_THREAD_TURNS || recent.length < SAME_THREAD_TURNS) return null;

  const userTexts = [...recent.map((t) => t.user), current];
  const aiKeptAsking = recent.filter((t) => /[?？]\s*$/.test(t.ai.trim())).length >= SAME_THREAD_TURNS - 1;
  const longTalk = userTexts.join("").length >= LONG_TALK_CHARS;
  const worries = userTexts.filter((u) => WORRY.test(u)).length >= 2;

  if (!aiKeptAsking && !longTalk && !worries) return null;
  const why = worries ? "고민을 꽤 많이 털어놨어" : "이 이야기는 여러 번 주고받았어";
  return `[이번 답에서]\n${why}. 이번 답에서는 같은 걸 또 묻지 말고, 들은 내용을 짧게 받아 준 다음 "그거 말고 오늘 다른 일은 없었어?"처럼 다른 일이 있었는지 자연스럽게 한 가지 물어봐. 상대가 이 이야기를 더 하고 싶어 하면 그쪽을 따라가도 돼.`;
}

/** 조립된 시스템 프롬프트 뒤에 대화 흐름 규칙(과 이번 답의 신호)을 붙인다 */
export function withConversationFlow(systemPrompt: string, turns: FlowTurn[], currentMessage: string): string {
  const hint = conversationFlowHint(turns, currentMessage);
  return [systemPrompt, CONVERSATION_FLOW, ...(hint ? [hint] : [])].join("\n\n");
}

function lastIndex<T>(arr: T[], pred: (x: T) => boolean): number {
  for (let i = arr.length - 1; i >= 0; i--) if (pred(arr[i])) return i;
  return -1;
}
