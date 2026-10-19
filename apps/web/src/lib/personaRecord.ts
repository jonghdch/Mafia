import { teamOf, type PlayerView } from "@mafia/engine";
import { loadCharacter } from "./characterChoice";

/**
 * 페르소나별 전적(판수·승수). 프로필처럼 이 브라우저에만 둔다 — 로그인(v1 M5)이 생기면 서버 기록으로 옮긴다.
 * 페르소나 목록과 따로 두어서, 페르소나를 고쳐 저장해도 전적이 지워지지 않는다.
 */
export const RECORD_KEY = "mafia.personaRecord.v1";

export interface PersonaRecord {
  played: number;
  won: number;
}

const count = (v: unknown) => (typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : 0);

function loadAll(): Record<string, PersonaRecord> {
  try {
    const o: unknown = JSON.parse(window.localStorage.getItem(RECORD_KEY) ?? "{}");
    return typeof o === "object" && o !== null ? (o as Record<string, PersonaRecord>) : {};
  } catch {
    return {};
  }
}

export function getRecord(personaId: string): PersonaRecord {
  const r = loadAll()[personaId];
  return { played: count(r?.played), won: Math.min(count(r?.won), count(r?.played)) };
}

/** 끝난 판 하나를 그 판에 고른 페르소나 전적에 더한다. "캐릭터 없이"면 아무것도 하지 않는다. */
export function recordGame(roomCode: string, ended: PlayerView) {
  const personaId = loadCharacter(roomCode);
  if (!personaId || personaId === "none" || !ended.you || !ended.result) return;
  const won = ended.result === teamOf(ended.you.role);
  const prev = getRecord(personaId);
  try {
    window.localStorage.setItem(
      RECORD_KEY,
      JSON.stringify({ ...loadAll(), [personaId]: { played: prev.played + 1, won: prev.won + (won ? 1 : 0) } }),
    );
  } catch {
    /* 저장소를 못 쓰면 이번 판 전적은 남지 않는다 */
  }
}
