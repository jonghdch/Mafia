import type { MysteryView } from "@mafia/engine";
import type { Seat } from "../../lib/roomSession";

// 머더 미스터리 화면 조각들이 함께 쓰는 작은 도우미

/** 참가자 이름 = 페르소나 이름(있으면). 원래 닉네임은 `nick` 에 */
export type Named = Omit<MysteryView, "players"> & { players: (MysteryView["players"][number] & { nick: string; photo: string })[] };
export function withPersonaNames(v: MysteryView, seats: Seat[]): Named {
  return {
    ...v,
    players: v.players.map((p) => {
      const seat = seats.find((s) => s.id === p.id);
      // 서버도 보기의 이름을 페르소나로 바꿔 보내므로(2026-10-24) 원래 닉네임은 자리에서 읽는다
      return { ...p, name: seat?.personaName || p.name, nick: seat?.nickname || p.name, photo: seat?.personaPhoto || seat?.photo || "" };
    }),
  };
}

export const nameOf = (v: MysteryView, id: string | null) => v.players.find((p) => p.id === id)?.name ?? "";
export const placeOf = (v: MysteryView, id: string | null) => v.story.map.locations.find((l) => l.id === id)?.name ?? "";
export { toPlace } from "../../lib/mysteryNarration";

/** 조사 단계에서 장소에 간 뒤: 방 그림 + 행동 | 장소 대화 두 칸 (사용자 2026-10-23) */
export const inRoom = (v: MysteryView) => v.phase === "investigate" && !!v.you?.move;

/** 이번 단계에 할 일을 마쳤나 (준비·이동·지목) */
export function doneIds(v: MysteryView): string[] {
  // 조사 = [토론하기]를 누른 사람 (사용자 2026-10-23, 버튼 이름 2026-11-19). 전에는 이동만 해도 ✓
  if (v.phase === "investigate") return v.ready;
  if (v.phase === "accuse") return v.voted;
  return v.ready;
}

/** 이번 판에 내가 마지막으로 간 곳 (조사 중이면 지금 고른 곳) */
export function lastPlace(v: MysteryView): string | null {
  return v.you?.move ?? v.you?.seen.at(-1)?.locationId ?? null;
}
