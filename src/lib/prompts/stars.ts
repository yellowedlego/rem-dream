/**
 * 별 칸: 꿈에서 쌓인 이 사람에 대한 해석(별 I1, I2…)을 대화 AI가 직접 참고하게 한다.
 * 말투·노트(사람이 승인한 행동 지침)와 따로, 승인 없이 꿈이 끝나자마자 반영된다.
 * 그래서 "참고만" 하게 쓴다: 그대로 읊거나 기억을 드러내지 않고, 지금 대화와 다르면 지금 대화를 따른다.
 */
export const STARS_HEADER = "[이 사람에 대해 이해한 것 — 꿈에서 쌓인 별]";

const STARS_GUIDE = `(대화하며 내가 이 사람에 대해 이해한 것이야. 말투와 질문을 고를 때 참고만 해.
- 이 내용을 그대로 말하거나 "기억하고 있어", "전에 그랬지?"처럼 드러내지 않는다.
- 지금 대화가 이와 다르면 지금 대화를 따른다. 사람은 바뀐다.)`;

export interface StarLine {
  id: number;
  content: string;
}

/** 별이 없으면 빈 문자열 */
export function formatStarsSection(stars: StarLine[]): string {
  if (stars.length === 0) return "";
  const lines = stars.map((s) => `- I${s.id}: ${s.content.trim()}`);
  return `${STARS_HEADER}\n${STARS_GUIDE}\n${lines.join("\n")}`;
}

/** 조립된 시스템 프롬프트 뒤에 별 칸을 붙인다 */
export function withStars(systemPrompt: string, stars: StarLine[]): string {
  const section = formatStarsSection(stars);
  return section ? `${systemPrompt}\n\n${section}` : systemPrompt;
}
