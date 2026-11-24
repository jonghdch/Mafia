import type { MysteryView } from "@mafia/engine";

/**
 * 머더 미스터리 진행 멘트. 단계가 바뀔 때 채팅창에 사회자 줄로 올린다 (사용자 2026-10-20 "진행 맨트는 채팅창에 올려줘").
 * AI 사회자 문장이 생기기 전까지 쓰는 기본 문장이다.
 */
export const OPENING_LINE =
  "한 사람씩 자기 배역을 소개해 주세요. 비밀은 말하지 않아도 돼요. 한 사람당 두 줄까지 쓸 수 있어요. 모두 두 줄을 쓰면 바로 조사가 시작돼요.";
/** "서재로" / "정원으로": 받침이 있으면(ㄹ 받침 빼고) 으로 */
export function toPlace(name: string): string {
  const code = name.charCodeAt(name.length - 1) - 0xac00;
  const jong = code >= 0 && code < 11172 ? code % 28 : 0;
  return `${name}${jong === 0 || jong === 8 ? "로" : "으로"}`;
}
/**
 * 조사 시작 멘트는 없앴고, 내가 장소로 가면 그때 한 줄 (사용자 2026-10-23 "…문구 빼고 사회자는 유저가 장소 이동을 하면 …
 * ㅇㅇ으로 이동했습니다. 같은 장소에 있는 사람과만 이야기할 수 있어요 라는 안내만 해").
 * 옮긴 사람 화면에만, 그 사람이 간 장소로 (사용자 2026-10-23 "서재로 이동했어요. 같은 장소에 있는 사람과만 이야기할 수 있습니다.라는 문구를 띄우고 장소에 대한건 해당 유저한테 맞춰서 해야지")
 */
export const moveLine = (place: string) => `${toPlace(place)} 이동했어요. 같은 장소에 있는 사람과만 이야기할 수 있습니다.`;
export const discussLine = (round: number) =>
  `${round}라운드 토론이에요. 찾은 단서를 공개할지 골라 이야기를 나눠 보세요. 모두 [다음으로]를 누르면 넘어가요.`;
export const ACCUSE_LINE = "범인을 지목할 시간이에요. 범인이라고 생각하는 사람을 골라 주세요.";

/**
 * 직전 보기와 이번 보기를 비교해 새로 올릴 멘트. 처음 받은 보기면 지금 단계의 멘트.
 * 이동 멘트: 이번 라운드 내 장소가 새로 생기면 한 번. 처음 받은 보기(새로고침)에 이미 가 있으면 그때 한 번 (Claude 판단)
 */
export function mysteryNarrate(prev: MysteryView | null, next: MysteryView): string[] {
  const samePhase = !!prev && prev.phase === next.phase && prev.round === next.round;
  const at = next.phase === "investigate" ? (next.you?.move ?? null) : null;
  if (at && (!samePhase || prev!.you?.move !== at)) {
    return [moveLine(next.story.map.locations.find((l) => l.id === at)?.name ?? "")];
  }
  if (samePhase) return [];
  switch (next.phase) {
    case "opening":
      return [next.story.intro, OPENING_LINE];
    case "discuss":
      return [discussLine(next.round)];
    case "accuse":
      return [ACCUSE_LINE];
    default:
      return [];
  }
}
