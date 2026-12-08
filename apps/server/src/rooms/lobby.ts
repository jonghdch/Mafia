import { randomInt } from 'node:crypto';
import { isValidTimes, rolesFit, type GameMode, type SpecialRoles } from '@mafia/engine';
import { AI_NAMES, AI_NAMES_FALLBACK, AI_PHOTOS, limits } from '../config.js';
import type { Outcome } from '../game/GameSession.js';
import { cleanText, hashPassword, isValidPassword, parseAiPersona, type AiPersona } from '../profile.js';
import type { Visibility } from '../protocol.js';
import { ChatLineSchema, MafiaState, SeatSchema } from '../state.js';
import { parseRoles } from './messages.js';
import { DEFAULT_TALK_MODE } from './voice.js';

// 대기실: 첫 방 상태·방 설정·밤낮 길이·AI 자리·대기실 채팅. 방장 확인·게임 중 여부는 부르는 쪽(MafiaRoom)이 먼저 본다.

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ';

/** 대기실 AI 자리 명부 */
export interface AiRoster {
  /** 클라이언트 동기화 상태에 놓지 않는, AI 자리별 LLM 캐릭터 설정 */
  readonly personas: Map<string, Pick<AiPersona, 'intro' | 'personality'>>;
  counter: number;
}

/** 이 프로세스에서 아직 안 쓰는 4글자 방 코드. 고른 코드는 live 에 넣는다 */
export function newRoomCode(live: Set<string>): string {
  let code: string;
  do {
    code = Array.from({ length: 4 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('');
  } while (live.has(code));
  live.add(code);
  return code;
}

/** 두 종류 방에 공통인 첫 상태 */
export function initialState(name: string, visibility: Visibility, capacity: number, code: string): MafiaState {
  const st = new MafiaState();
  st.name = name;
  st.visibility = visibility;
  st.kind = 'mafia';
  st.mode = '';
  st.theme = '';
  st.scenarioId = '';
  st.story = '';
  setRoles(st, null);
  st.capacity = capacity;
  st.minPlayers = limits.capacityMin;
  st.maxPlayers = limits.capacityMax;
  st.nightSec = 0;
  st.daySec = 0;
  st.code = code;
  st.status = 'waiting';
  st.hostId = '';
  st.phase = '';
  st.day = 0;
  st.deadline = 0;
  st.serverNow = Date.now();
  st.gameResult = '';
  st.paused = false;
  st.resumeId = 0;
  st.talkMode = DEFAULT_TALK_MODE;
  return st;
}

export function currentRoles(st: MafiaState): SpecialRoles | null {
  return st.customRoles ? { mafia: st.roleMafia, doctor: st.roleDoctor, police: st.rolePolice } : null;
}

export function setRoles(st: MafiaState, roles: SpecialRoles | null) {
  st.customRoles = roles !== null;
  st.roleMafia = roles?.mafia ?? 0;
  st.roleDoctor = roles?.doctor ?? 0;
  st.rolePolice = roles?.police ?? 0;
}

/** 대기실 채팅 한 줄. 말한 사람 확인은 부르는 쪽이 한다 */
export function postLobbyChat(st: MafiaState, lastChatAt: Map<string, number>, speaker: { id: string; nickname: string }, msg: unknown): Outcome {
  const text = cleanText((msg as { text?: unknown } | undefined)?.text);
  if (!text) return { ok: false, code: 'invalid_text' };
  const now = Date.now();
  if (now - (lastChatAt.get(speaker.id) ?? 0) < limits.chatIntervalMs) return { ok: false, code: 'rate_limited' };
  lastChatAt.set(speaker.id, now);
  st.chat.push(new ChatLineSchema({ seatId: speaker.id, nickname: speaker.nickname, text, at: now }));
  while (st.chat.length > limits.lobbyChatKeep) st.chat.shift();
  return { ok: true };
}

/** 대기실에서 방장이 고른 AI 한 자리를 뺀다 (사용자 2026-10-20: AI 카드를 누르면 빠짐) */
export function removeAi(st: MafiaState, ai: AiRoster, msg: unknown): Outcome {
  const seatId = (msg as { seatId?: unknown } | undefined)?.seatId;
  const i = st.seats.findIndex((s) => s.id === seatId);
  if (i < 0 || !st.seats[i]!.isAI) return { ok: false, code: 'not_ai' };
  ai.personas.delete(seatId as string);
  st.seats.splice(i, 1);
  return { ok: true };
}

/**
 * 대기실에서 방장이 AI 자리에 자기 페르소나를 입힌다. null = 원래 AI 로.
 * 이름·사진은 공개 자리에, 소개·성격은 서버 전용 맵에 보관해 해당 클론의 LLM 프롬프트에만 넣는다.
 */
export function setAiPersona(st: MafiaState, ai: AiRoster, msg: unknown): Outcome {
  const o = (msg && typeof msg === 'object' ? msg : {}) as Record<string, unknown>;
  const seat = st.seats.find((s) => s.id === o.seatId);
  if (!seat || !seat.isAI) return { ok: false, code: 'not_ai' };
  const persona = parseAiPersona(o.persona);
  if (persona === undefined) return { ok: false, code: 'invalid_payload' };
  const name = persona?.name ?? seat.aiName;
  // 한 방에서 같은 이름이 둘이면 누가 누군지 모른다
  if (st.seats.some((s) => s.id !== seat.id && s.nickname === name)) return { ok: false, code: 'name_taken' };
  seat.nickname = name;
  seat.photo = persona ? persona.photo : seat.aiPhoto;
  if (persona) ai.personas.set(seat.id, { intro: persona.intro, personality: persona.personality });
  else ai.personas.delete(seat.id);
  return { ok: true };
}

export function setAiSeats(st: MafiaState, ai: AiRoster, humans: number, msg: unknown): Outcome {
  // 머더 미스터리도 AI 를 넣을 수 있다 (사용자 2026-10-23 "머더 미스터리에 ai 넣을 수 있게 해봐", 같은 날 막았던 것을 되돌림)
  const n = typeof msg === 'number' ? msg : (msg as { count?: unknown } | undefined)?.count;
  if (typeof n !== 'number' || !Number.isInteger(n) || n < 0 || humans + n > st.capacity) {
    return { ok: false, code: 'invalid_count' };
  }
  let current = st.seats.filter((s) => s.isAI).length;
  while (current > n) {
    for (let i = st.seats.length - 1; i >= 0; i--) {
      if (st.seats[i]!.isAI) {
        ai.personas.delete(st.seats[i]!.id);
        st.seats.splice(i, 1);
        break;
      }
    }
    current--;
  }
  while (current < n) {
    const name = pickAiName(st, ai);
    const photo = AI_PHOTOS[name] ?? '';
    st.seats.push(
      new SeatSchema({ id: `ai${++ai.counter}`, nickname: name, photo, isAI: true, connected: true, personaName: '', personaPhoto: '', aiName: name, aiPhoto: photo }),
    );
    current++;
  }
  return { ok: true };
}

function pickAiName(st: MafiaState, ai: AiRoster): string {
  const pool = AI_NAMES[st.theme] ?? AI_NAMES_FALLBACK;
  // 페르소나를 입은 AI의 원래 이름도 쓰는 중으로 본다 (벗겼을 때 겹치지 않게)
  const used = new Set(st.seats.toArray().flatMap((s) => [s.nickname, s.aiName]));
  const free = pool.filter((n) => !used.has(n));
  if (free.length > 0) return free[randomInt(free.length)]!;
  return `${pool[randomInt(pool.length)]!}${ai.counter}`;
}

/**
 * 대기실에서 방장이 방 설정을 고친다: 이름·공개 여부·비밀번호·정원·마피아 방식·밤낮 길이(방식·시간은 마피아만) (사용자 2026-10-21 "방 설정 전체", "방장만").
 * 보낸 값만 바꾸고, 전부 검사한 뒤 한꺼번에 반영한다. 비공개인 채로 비밀번호를 안 보내면 그대로 둔다.
 * 성공하면 새 비밀번호 해시를 돌려준다 (방이 보관).
 */
export function setRoom(
  st: MafiaState,
  room: { mystery: boolean; passwordHash: string | null },
  msg: unknown,
): { ok: true; passwordHash: string | null } | { ok: false; code: string } {
  if (!msg || typeof msg !== 'object') return { ok: false, code: 'invalid_payload' };
  const o = msg as Record<string, unknown>;
  const keys = ['name', 'visibility', 'password', 'mode', 'capacity', 'nightSec', 'daySec', 'roles'].filter((k) => o[k] !== undefined);
  if (keys.length === 0) return { ok: false, code: 'invalid_payload' };

  const name = o.name === undefined ? st.name : typeof o.name === 'string' ? o.name.trim() : '';
  if ([...name].length < 1 || [...name].length > 30) return { ok: false, code: 'invalid_payload' };
  const visibility = o.visibility === undefined ? st.visibility : o.visibility;
  if (visibility !== 'public' && visibility !== 'private') return { ok: false, code: 'invalid_payload' };
  let passwordHash = room.passwordHash;
  if (visibility === 'public') passwordHash = null;
  else if (o.password !== undefined || !passwordHash) {
    if (!isValidPassword(o.password)) return { ok: false, code: 'invalid_payload' };
    passwordHash = hashPassword(o.password);
  }
  const capacity = o.capacity === undefined ? st.capacity : o.capacity;
  const [min, max] = [st.minPlayers, st.maxPlayers];
  if (typeof capacity !== 'number' || !Number.isInteger(capacity) || capacity < min || capacity > max) return { ok: false, code: 'invalid_payload' };
  if (capacity < st.seats.length) return { ok: false, code: 'capacity_too_small' };
  if (room.mystery && (o.nightSec !== undefined || o.daySec !== undefined || o.mode !== undefined || o.roles !== undefined)) return { ok: false, code: 'invalid_payload' };
  const mode = o.mode === undefined ? st.mode : o.mode;
  if (!room.mystery && mode !== 'basic' && mode !== 'classic') return { ok: false, code: 'invalid_payload' };
  const nightSec = o.nightSec === undefined ? st.nightSec : o.nightSec;
  const daySec = o.daySec === undefined ? st.daySec : o.daySec;
  if (!room.mystery && !isValidTimes(nightSec, daySec)) return { ok: false, code: 'invalid_payload' };
  // 직업 구성: 보내면 그 값(null = 인원표), 안 보내면 지금 값. 방식을 바꾸면 직접 정한 구성은 인원표로 돌아간다
  let roles: SpecialRoles | null = currentRoles(st);
  if (o.roles !== undefined) {
    const parsed = parseRoles(o.roles);
    if (parsed === undefined) return { ok: false, code: 'invalid_payload' };
    roles = parsed;
  } else if (mode !== st.mode) roles = null;
  if (!room.mystery && roles && !rolesFit(mode as GameMode, roles, capacity)) return { ok: false, code: 'invalid_payload' };

  st.name = name;
  st.visibility = visibility;
  st.capacity = capacity;
  if (!room.mystery) {
    setRoles(st, roles);
    st.mode = mode as GameMode;
    st.nightSec = nightSec as number;
    st.daySec = daySec as number;
  }
  return { ok: true, passwordHash };
}

/** 대기실에서만, 방장만. 보낸 쪽만 바꾸고 나머지는 그대로 둔 채 전체가 범위 안인지 본다 */
export function setTimes(st: MafiaState, mystery: boolean, msg: unknown): Outcome {
  if (mystery) return { ok: false, code: 'wrong_mode' };
  const o = (msg && typeof msg === 'object' ? msg : {}) as Record<string, unknown>;
  const nightSec = o.nightSec === undefined ? st.nightSec : o.nightSec;
  const daySec = o.daySec === undefined ? st.daySec : o.daySec;
  if ((o.nightSec === undefined && o.daySec === undefined) || !isValidTimes(nightSec, daySec)) {
    return { ok: false, code: 'invalid_times' };
  }
  st.nightSec = nightSec as number;
  st.daySec = daySec as number;
  return { ok: true };
}
