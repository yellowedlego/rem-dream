import { SAFETY_RULES, buildChatSystemPrompt } from "../prompts/safety.ts";
import { formatStyleLines } from "./style-lines.ts";
import type { PersonaNote, PersonaVersion } from "../types.ts";

export interface AssembleOptions {
  persona: PersonaVersion;
  recentUserMessages?: string[]; // Up to 3 recent turns
  currentMessage?: string;
  forceBaselineFormat?: boolean; // For exact byte parity test
}

export interface AssembledPersona {
  systemPrompt: string;
  usedNoteIds: number[];
}

/**
 * 인격 버전의 systemPrompt에서 기본 정체성(① 고정층의 [인격] 본문)만 꺼낸다.
 * 예전 승인 코드가 조립이 끝난 프롬프트(고정 규칙·말투·참고사항 포함)를 systemPrompt로 저장한 적이 있어서,
 * 그런 버전을 다시 조립해도 규칙·노트가 두 번 붙지 않게 한다. 깨끗한 본문은 그대로 돌려준다.
 */
export function identityOf(systemPrompt: string): string {
  if (!systemPrompt.startsWith(SAFETY_RULES)) return systemPrompt;
  const start = systemPrompt.indexOf("[인격]\n");
  if (start === -1) return systemPrompt;
  const body = systemPrompt.slice(start + "[인격]\n".length);
  const end = body.indexOf("\n\n[");
  return (end === -1 ? body : body.slice(0, end)).trim();
}

export function selectPersonaNotes(
  notes?: PersonaNote[],
  recentUserMessages: string[] = [],
  currentMessage = ""
): PersonaNote[] {
  if (!notes || notes.length === 0) return [];
  if (notes.length <= 6) return [...notes];

  const combinedContext = [...recentUserMessages, currentMessage].join(" ").toLowerCase();

  const scored = notes.map((note) => {
    let score = 0;
    if (!note.cues || note.cues.length === 0) {
      score = 0.5; // Baseline candidate
    } else {
      for (const cue of note.cues) {
        if (cue && combinedContext.includes(cue.toLowerCase())) {
          score += 1;
        }
      }
    }
    return { note, score };
  });

  // Sort descending by score, tie-break by addedInVersion desc, then note.id desc
  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    const aVer = a.note.addedInVersion ?? 0;
    const bVer = b.note.addedInVersion ?? 0;
    if (bVer !== aVer) return bVer - aVer;
    return b.note.id - a.note.id;
  });

  return scored.slice(0, 6).map((s) => s.note);
}

export function assemblePersonaPrompt(opts: AssembleOptions): AssembledPersona {
  const { recentUserMessages = [], currentMessage = "" } = opts;
  const persona = { ...opts.persona, systemPrompt: identityOf(opts.persona.systemPrompt) };
  const isNeutralStyle =
    !persona.style ||
    (persona.style.warmth === 0.5 &&
      persona.style.empathy === 0.5 &&
      persona.style.brevity === 0.5 &&
      persona.style.curiosity === 0.5);

  const selectedNotes = selectPersonaNotes(persona.notes, recentUserMessages, currentMessage);
  const usedNoteIds = selectedNotes.map((n) => n.id);

  // Non-negotiable acceptance criterion:
  // If notes are empty and style is 0.5 (or undefined), result MUST be byte-for-byte identical to baseline buildChatSystemPrompt
  if (selectedNotes.length === 0 && isNeutralStyle) {
    return {
      systemPrompt: buildChatSystemPrompt(persona.systemPrompt),
      usedNoteIds: [],
    };
  }

  const sections: string[] = [SAFETY_RULES, `[인격]\n${persona.systemPrompt.trim()}`];

  if (persona.style && !isNeutralStyle) {
    const styleLines = formatStyleLines(persona.style);
    sections.push(`[말투]\n${styleLines.join("\n")}`);
  }

  if (selectedNotes.length > 0) {
    const noteLines = selectedNotes.map((n) => `- ${n.text}`);
    sections.push(`[참고사항]\n${noteLines.join("\n")}`);
  }

  return {
    systemPrompt: sections.join("\n\n"),
    usedNoteIds,
  };
}
