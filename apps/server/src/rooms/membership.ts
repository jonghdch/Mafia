import { ServerError, type Client } from '@colyseus/core';
import { limits } from '../config.js';
import type { Outcome } from '../game/GameSession.js';
import { parseProfile, verifyPassword, type Profile } from '../profile.js';
import { AUTH_ERROR_NUMBER, type AuthErrorCode } from '../protocol.js';
import { SeatSchema, SpectatorSchema, type MafiaState } from '../state.js';

// 참가자·관전자 명부: 들어오기·관전·나가기·재접속·내보내기. 방 상태(state)와 명부(Members)만 만진다.

export interface Human {
  seatId: string;
  profileId: string;
  /** 로그인한 사람의 계정 코드 (초대: 내 코드·이미 이 방·게임 중 판단). 게스트는 없음 */
  accountCode?: string;
  joinSeq: number;
}

/** 관전자: 자리 없이 공개 정보만 본다. 대기실에서만 들어올 수 있다 */
export interface Spectator {
  id: string;
  profileId: string;
  accountCode?: string;
  /** 다시 참가자로 들어갈 때 자리에 쓸 이름·사진 */
  nickname: string;
  photo: string;
}

/** onAuth 가 돌려주는 값: 검증된 프로필 + 관전 여부 */
export type Auth = Profile & { spectate: boolean; accountCode?: string };

/** 방 하나의 사람 명부. 클라이언트 동기화 상태에는 올리지 않는다 */
export interface Members {
  readonly banned: Set<string>; // profileIds
  readonly humans: Map<string, Human>; // seatId -> human
  readonly sessionToSeat: Map<string, string>;
  readonly clientBySeat: Map<string, Client>;
  readonly spectators: Map<string, Spectator>; // spectatorId -> spectator
  readonly sessionToSpectator: Map<string, string>;
  readonly clientBySpectator: Map<string, Client>;
  readonly reconnecting: Set<string>;
  readonly reconnectWaits: Map<string, { reject: Function }>; // seatId -> pending allowReconnection
  readonly lastChatAt: Map<string, number>;
  joinCounter: number;
  spectatorCounter: number;
}

export function createMembers(): Members {
  return {
    banned: new Set(),
    humans: new Map(),
    sessionToSeat: new Map(),
    clientBySeat: new Map(),
    spectators: new Map(),
    sessionToSpectator: new Map(),
    clientBySpectator: new Map(),
    reconnecting: new Set(),
    reconnectWaits: new Map(),
    lastChatAt: new Map(),
    joinCounter: 0,
    spectatorCounter: 0,
  };
}

export const authError = (code: AuthErrorCode) => new ServerError(AUTH_ERROR_NUMBER, code);

/** onAuth: 프로필·내보냄·시작 여부·자리·중복·비밀번호를 본다. 막히면 authError 를 던진다 */
export function authenticate(
  m: Members,
  st: MafiaState,
  room: { started: boolean; passwordHash: string | null; inviteToken: string | null },
  options: unknown,
): Auth {
  const profile = parseProfile(options);
  if (!profile) throw authError('invalid_profile');
  if (m.banned.has(profile.profileId)) throw authError('kicked');
  if (room.started) throw authError('game_started'); // 관전도 시작 전에만
  const spectate = (options as { spectate?: unknown } | null)?.spectate === true;
  if (spectate) {
    if (m.spectators.size >= limits.spectatorMax) throw authError('spectators_full');
  } else if (st.seats.length >= st.capacity) {
    throw authError('room_full');
  }
  const dup =
    [...m.humans.values()].some((h) => h.profileId === profile.profileId) ||
    [...m.spectators.values()].some((x) => x.profileId === profile.profileId);
  if (dup) throw authError('invalid_profile');
  if (room.passwordHash) {
    const o = (options ?? {}) as Record<string, unknown>;
    const viaInvite = typeof o.inviteToken === 'string' && room.inviteToken !== null && o.inviteToken === room.inviteToken;
    if (!viaInvite) {
      // No retry limit (user decision 2026-10-19): rooms close to joins once the game starts.
      if (!verifyPassword(o.password, room.passwordHash)) throw authError('wrong_password');
    }
  }
  return { ...profile, spectate };
}

/** 사람 자리를 하나 만든다 (새로 들어옴·관전자가 빈자리로). 들어온 순서는 지금부터 센다 */
export function addHuman(m: Members, st: MafiaState, client: Client, p: { profileId: string; accountCode?: string; nickname: string; photo: string }): string {
  const seatId = `h${++m.joinCounter}`;
  m.humans.set(seatId, { seatId, profileId: p.profileId, accountCode: p.accountCode, joinSeq: m.joinCounter });
  m.sessionToSeat.set(client.sessionId, seatId);
  m.clientBySeat.set(seatId, client);
  st.seats.push(
    new SeatSchema({ id: seatId, nickname: p.nickname, photo: p.photo, isAI: false, connected: true, personaName: '', personaPhoto: '', aiName: '', aiPhoto: '' }),
  );
  return seatId;
}

/** 관전자를 하나 들인다 (새로 들어옴·참가자가 자리를 내놓음) */
export function addSpectator(m: Members, st: MafiaState, client: Client, p: { profileId: string; accountCode?: string; nickname: string; photo: string }): string {
  const id = `s${++m.spectatorCounter}`;
  m.spectators.set(id, { id, profileId: p.profileId, accountCode: p.accountCode, nickname: p.nickname, photo: p.photo });
  m.sessionToSpectator.set(client.sessionId, id);
  m.clientBySpectator.set(id, client);
  st.spectators.push(new SpectatorSchema({ id, nickname: p.nickname }));
  return id;
}

/** 관전자를 명부·방 상태에서 뺀다 (재접속 대기 정리는 부르는 쪽이) */
export function removeSpectator(m: Members, st: MafiaState, sessionId: string, specId: string) {
  m.sessionToSpectator.delete(sessionId);
  m.clientBySpectator.delete(specId);
  m.spectators.delete(specId);
  const i = st.spectators.findIndex((x) => x.id === specId);
  if (i >= 0) st.spectators.splice(i, 1);
}

/** 대기실에서 참가자가 자리를 내놓고 관전자로 옮긴다. 방장은 관전할 수 없다 (사용자 2026-10-21) */
export function moveToSpectators(m: Members, st: MafiaState, client: Client, started: boolean): Outcome {
  const seatId = m.sessionToSeat.get(client.sessionId);
  const seat = seatId ? st.seats.find((s) => s.id === seatId) : undefined;
  const human = seatId ? m.humans.get(seatId) : undefined;
  if (!seatId || !seat || !human) return { ok: false, code: 'not_member' };
  if (seatId === st.hostId) return { ok: false, code: 'host_cannot_spectate' };
  if (started) return { ok: false, code: 'game_started' };
  if (m.spectators.size >= limits.spectatorMax) return { ok: false, code: 'spectators_full' };
  const { nickname, photo } = seat;
  m.sessionToSeat.delete(client.sessionId);
  m.clientBySeat.delete(seatId);
  m.lastChatAt.delete(seatId);
  removeSeat(st, seatId);
  m.humans.delete(seatId);
  addSpectator(m, st, client, { profileId: human.profileId, accountCode: human.accountCode, nickname, photo });
  st.serverNow = Date.now();
  client.send('you', { spectator: true });
  return { ok: true };
}

/** 대기실에서 관전자가 빈자리를 눌러 참가자로 들어간다 (사용자 2026-10-21). 들어온 순서는 지금부터 센다 */
export function takeSeat(m: Members, st: MafiaState, client: Client, started: boolean): Outcome {
  const specId = m.sessionToSpectator.get(client.sessionId);
  const spec = specId ? m.spectators.get(specId) : undefined;
  if (!specId || !spec) return { ok: false, code: 'not_spectator' };
  if (started) return { ok: false, code: 'game_started' };
  if (st.seats.length >= st.capacity) return { ok: false, code: 'room_full' };
  removeSpectator(m, st, client.sessionId, specId);
  const seatId = addHuman(m, st, client, spec);
  st.serverNow = Date.now();
  client.send('you', { seatId });
  return { ok: true };
}

/** 방장이 사람 자리 하나를 내보낸다: 다시 못 들어오게 막고 연결을 끊는다. 초대 링크 교체는 방이 한다 */
export function kick(m: Members, st: MafiaState, selfSeatId: string | undefined, msg: unknown): Outcome {
  const target = typeof msg === 'string' ? msg : (msg as { seatId?: unknown } | undefined)?.seatId;
  if (typeof target !== 'string' || target === selfSeatId) return { ok: false, code: 'invalid_target' };
  const human = m.humans.get(target);
  if (!human) return { ok: false, code: 'invalid_target' }; // unknown seat or AI seat
  const kicked = m.clientBySeat.get(target);
  m.banned.add(human.profileId);
  removeSeat(st, target);
  m.humans.delete(target);
  m.clientBySeat.delete(target);
  m.reconnecting.delete(target);
  m.reconnectWaits.get(target)?.reject(); // a seat waiting to reconnect is gone for good
  m.reconnectWaits.delete(target);
  if (kicked) {
    m.sessionToSeat.delete(kicked.sessionId);
    kicked.send('kicked', { reason: 'kicked' });
    kicked.leave(4003, 'kicked');
  }
  return { ok: true };
}

/** 대기실로 돌아갈 때: 연결이 끊긴 채인 사람 자리는 없앤다 */
export function dropAbsentHumans(m: Members, st: MafiaState) {
  for (const h of [...m.humans.values()]) {
    if (!m.clientBySeat.has(h.seatId)) {
      removeSeat(st, h.seatId);
      m.humans.delete(h.seatId);
      m.reconnecting.delete(h.seatId);
      m.reconnectWaits.delete(h.seatId);
    }
  }
}

/** Host = earliest-joined human who is still around; null = keep the current host (still valid). */
export function nextHost(m: Members, current: string): string | null {
  const valid = (id: string) => {
    const h = m.humans.get(id);
    return !!h && (m.clientBySeat.has(id) || m.reconnecting.has(id));
  };
  if (current && valid(current)) return null;
  const byJoin = [...m.humans.values()].sort((a, b) => a.joinSeq - b.joinSeq);
  const next = byJoin.find((h) => m.clientBySeat.has(h.seatId)) ?? byJoin.find((h) => m.reconnecting.has(h.seatId));
  return next ? next.seatId : '';
}

export function requireHost(m: Members, st: MafiaState, client: Client): Outcome | null {
  const seatId = m.sessionToSeat.get(client.sessionId);
  if (!seatId) return { ok: false, code: 'not_member' };
  return seatId === st.hostId ? null : { ok: false, code: 'not_host' };
}

export function seatOf(m: Members, st: MafiaState, client: Client) {
  const id = m.sessionToSeat.get(client.sessionId);
  return id ? st.seats.find((s) => s.id === id) : undefined;
}

export function removeSeat(st: MafiaState, seatId: string) {
  const i = st.seats.findIndex((s) => s.id === seatId);
  if (i >= 0) st.seats.splice(i, 1);
}

export function setConnected(st: MafiaState, seatId: string, connected: boolean) {
  const seat = st.seats.find((s) => s.id === seatId);
  if (seat) seat.connected = connected;
}
