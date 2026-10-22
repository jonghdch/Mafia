import type { MysteryView } from "@mafia/engine";

/**
 * 머더 미스터리 진행 멘트. 단계가 바뀔 때 채팅창에 사회자 줄로 올린다 (사용자 2026-10-20 "진행 맨트는 채팅창에 올려줘").
 * AI 사회자 문장이 생기기 전까지 쓰는 기본 문장이다.
 */
export const OPENING_LINE =
  "한 사람씩 자기 배역을 소개해 주세요. 비밀은 말하지 않아도 돼요. 한 사람당 두 줄까지 쓸 수 있어요. 모두 두 줄을 쓰면 바로 조사가 시작돼요.";
export const investigateLine = (round: number) =>
  `${round}라운드 조사를 시작해요. 지도에서 장소를 고르고, 거기서 무엇을 할지 글로 써 [실행하기]를 누르세요. 같은 장소에 있는 사람과만 이야기할 수 있어요. 다 살펴봤으면 [조사 마치기]를 누르세요. 모두 마치면 바로 토론이에요.`;
export const discussLine = (round: number) =>
  `${round}라운드 토론이에요. 찾은 단서를 공개할지 골라 이야기를 나눠 보세요. 모두 [다음으로]를 누르면 넘어가요.`;
/** 결정적 단서를 찾은 사람만 알린다. 무엇인지는 말하지 않는다 (사용자 2026-10-20 "2번으로 하고") */
export const alertLine = (names: string[]) => `${names.join(", ")} 님이 결정적 단서를 찾았어요. 무엇을 찾았는지 물어보세요.`;
/** 머피아: 조사 중 쓰러진 사람. 누가 해쳤는지는 말하지 않는다 */
export const deathLine = (name: string, place: string) => `${name} 님이 ${place}에서 쓰러진 채 발견됐어요.`;
export const ACCUSE_LINE = "범인을 지목할 시간이에요. 범인이라고 생각하는 사람을 골라 주세요.";
export const REVOTE_LINE = "표가 같아요. 동률인 사람끼리 한 번 더 지목해요.";

/** 직전 보기와 이번 보기를 비교해 새로 올릴 멘트. 처음 받은 보기면 지금 단계의 멘트 */
export function mysteryNarrate(prev: MysteryView | null, next: MysteryView, nameOf: (id: string) => string = (id) => id): string[] {
  if (prev && prev.phase === next.phase && prev.round === next.round) return [];
  switch (next.phase) {
    case "opening":
      return [next.story.intro, OPENING_LINE];
    case "investigate":
      return [investigateLine(next.round)];
    case "discuss": {
      const alert = next.alerts.find((a) => a.round === next.round);
      const place = (id: string) => next.story.map.locations.find((l) => l.id === id)?.name ?? "";
      const deaths = next.deaths.filter((d) => d.round === next.round).map((d) => deathLine(nameOf(d.playerId), place(d.locationId)));
      return [...deaths, discussLine(next.round), ...(alert ? [alertLine(alert.playerIds.map(nameOf))] : [])];
    }
    case "accuse":
      return [ACCUSE_LINE];
    case "revote":
      return [REVOTE_LINE];
    default:
      return [];
  }
}
