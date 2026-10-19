import type { GameResult } from "@mafia/engine";

/** 사회자 문장. 게임 중 내레이션(roomSession)과 사건 일지가 같은 문장을 쓰도록 한 곳에 둔다. */
export const NIGHT_LINE = "밤이 찾아왔습니다";
export const FREE_TALK_LINE = "자유발언 시간입니다";
export const DISCUSSION_LINE = "토론 시간입니다";
export const VOTE_LINE = "투표 시간입니다";
export const FINAL_VOTE_LINE = "찬반 투표 시간입니다";
export const NO_NOMINEE_LINE = "지목된 사람이 없습니다";

export const morningLine = (killedName: string | null) =>
  killedName ? `아침, ${killedName}님이 보이지 않습니다` : "조용한 밤이었습니다";

export const lastWordsLine = (nomineeName: string) => `${nomineeName}님의 최후의 발언`;

/** "이었습니다/였습니다" 는 직업 이름의 받침으로 고른다. */
const wasLabel = (label: string) => {
  const c = label.charCodeAt(label.length - 1) - 0xac00;
  const batchim = c >= 0 && c <= 11171 && c % 28 !== 0;
  return `${label}${batchim ? "이었습니다" : "였습니다"}`;
};

/** `roleLabel` 은 직업을 바로 공개하는 베이직에서만 넘긴다. */
export const executionLine = (executedName: string | null, roleLabel?: string) =>
  executedName
    ? `${executedName}님이 처형되었습니다${roleLabel ? `. ${executedName}님은 ${wasLabel(roleLabel)}` : ""}`
    : "아무도 처형되지 않았습니다";

/** `tally` 는 득표 많은 순으로 넘긴다. */
export const tallyLine = (tally: { name: string; n: number }[]) =>
  tally.length ? `투표 결과: ${tally.map((t) => `${t.name} ${t.n}표`).join(", ")}` : "투표 결과: 득표가 없었습니다";

export const finalVoteLine = (approve: number, reject: number, nomineeName: string, executedName: string | null) =>
  `찬성 ${approve} · 반대 ${reject} — ${executedName ? `${executedName}님이 처형되었습니다` : `${nomineeName}님이 살아남았습니다`}`;

export const endLine = (result: GameResult | null) =>
  result === "mafia"
    ? "마피아가 마을을 차지했습니다"
    : result === "citizens"
      ? "마을에서 마피아가 모두 사라졌습니다"
      : "결판이 나지 않은 채 날이 저물었습니다";
