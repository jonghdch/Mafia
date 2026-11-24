import type { MafiaState } from '../state.js';
import type { MysterySession } from '../game/MysterySession.js';

// 머더 미스터리 대화 방식 (사용자 2026-11-24): ① 음성 ② 음성 채팅 ③ 일반 채팅. 방장이 방을 만들 때 고르고 게임 시작 전까지 바꿀 수 있다.
// ① 음성은 브라우저끼리 직접 연결(WebRTC mesh)하고 서버는 연결 신호(offer/answer/ice)만 중계한다.
// 누구와 연결할지는 서버가 정한다: 조사 중엔 같은 장소 사람끼리, 그 밖의 단계는 모두. 클라이언트가 고른 상대는 믿지 않는다.

export const TALK_MODES = ['voice', 'voiceChat', 'text'] as const;
export type TalkMode = (typeof TALK_MODES)[number];
/** 기본값 = 일반 채팅 (Claude 판단 2026-11-24: 마이크 권한 없이 누구나 바로 쓸 수 있다) */
export const DEFAULT_TALK_MODE: TalkMode = 'text';

export function isTalkMode(v: unknown): v is TalkMode {
  return typeof v === 'string' && (TALK_MODES as readonly string[]).includes(v);
}

/** 방 만들기 옵션의 대화 방식. 없으면 기본값, 잘못된 값이면 null */
export function parseTalkMode(raw: unknown): TalkMode | null {
  if (raw === undefined) return DEFAULT_TALK_MODE;
  return isTalkMode(raw) ? raw : null;
}

/**
 * 방 설정의 talkMode 부분. 머더 미스터리 방만 바꿀 수 있다.
 * rest = talkMode 말고 다른 설정도 함께 왔는가 (그러면 나머지는 lobby.setRoom 이 검사한다)
 */
export function talkModeChange(
  mystery: boolean,
  msg: unknown,
): { ok: true; mode: TalkMode | undefined; rest: boolean } | { ok: false; code: string } {
  if (!msg || typeof msg !== 'object') return { ok: true, mode: undefined, rest: true };
  const o = msg as Record<string, unknown>;
  const rest = Object.keys(o).some((k) => k !== 'talkMode' && o[k] !== undefined);
  if (o.talkMode === undefined) return { ok: true, mode: undefined, rest: true };
  if (!mystery || !isTalkMode(o.talkMode)) return { ok: false, code: 'invalid_payload' };
  return { ok: true, mode: o.talkMode, rest };
}

/**
 * 지금 이 자리가 음성으로 연결돼야 할 상대들 (자기 제외, 접속 중인 사람만, id 순).
 * 음성 방식이 아니거나 게임 중이 아니면 없다. 조사 중엔 같은 장소에 있는 사람만, 장소를 아직 안 골랐으면 아무도 없다.
 */
export function voicePeers(st: MafiaState, session: MysterySession | undefined, seatId: string): string[] {
  if (st.talkMode !== 'voice' || !session) return [];
  const me = st.seats.find((s) => s.id === seatId);
  if (!me || me.isAI || !me.connected) return [];
  // 배역 고르기 중에는 엔진 상태가 아직 없다 → 모두에게 들린다
  const s = session.inCasting ? null : session.snapshot;
  const investigating = !!s && s.phase === 'investigate' && !session.inLineup;
  const place = investigating ? s.moves[seatId] : undefined;
  if (investigating && !place) return [];
  return st.seats
    .filter((x) => x.id !== seatId && !x.isAI && x.connected)
    .filter((x) => !investigating || s.moves[x.id] === place)
    .map((x) => x.id)
    .sort();
}

const SIGNAL_KINDS = ['offer', 'answer', 'ice'] as const;
export type SignalKind = (typeof SIGNAL_KINDS)[number];
export interface Signal {
  to: string;
  kind: SignalKind;
  data: unknown;
}

const MAX_SDP = 20_000;
const MAX_CANDIDATE = 1_000;
/** ice 는 클라이언트가 모아서 보낸다 (메시지 수 제한 때문) */
const MAX_CANDIDATES = 30;

/** 중계할 연결 신호의 모양만 본다. 내용(SDP)은 브라우저끼리의 것이라 서버는 해석하지 않는다 */
export function parseSignal(msg: unknown): Signal | null {
  if (!msg || typeof msg !== 'object') return null;
  const o = msg as Record<string, unknown>;
  if (typeof o.to !== 'string' || o.to.length < 1 || o.to.length > 40) return null;
  if (!(SIGNAL_KINDS as readonly unknown[]).includes(o.kind)) return null;
  const kind = o.kind as SignalKind;
  if (kind === 'ice') {
    if (!Array.isArray(o.data) || o.data.length < 1 || o.data.length > MAX_CANDIDATES) return null;
    const list = o.data.map(cleanCandidate);
    if (list.some((c) => c === null)) return null;
    return { to: o.to, kind, data: list };
  }
  const d = (o.data && typeof o.data === 'object' ? o.data : null) as Record<string, unknown> | null;
  if (!d || d.type !== kind || typeof d.sdp !== 'string' || d.sdp.length < 1 || d.sdp.length > MAX_SDP) return null;
  return { to: o.to, kind, data: { type: kind, sdp: d.sdp } };
}

function cleanCandidate(c: unknown): { candidate: string; sdpMid: string | null; sdpMLineIndex: number | null } | null {
  if (!c || typeof c !== 'object') return null;
  const o = c as Record<string, unknown>;
  if (typeof o.candidate !== 'string' || o.candidate.length > MAX_CANDIDATE) return null;
  const sdpMid = typeof o.sdpMid === 'string' && o.sdpMid.length <= 40 ? o.sdpMid : null;
  const sdpMLineIndex = typeof o.sdpMLineIndex === 'number' && Number.isInteger(o.sdpMLineIndex) && o.sdpMLineIndex >= 0 && o.sdpMLineIndex < 16 ? o.sdpMLineIndex : null;
  return { candidate: o.candidate, sdpMid, sdpMLineIndex };
}

/**
 * 자리별로 마지막에 알린 연결 상대를 기억하고, 바뀐 자리에만 'voicePeers' 를 보낸다.
 * 상대 목록에서 빠지면 클라이언트는 그 연결을 끊고, 새로 들어오면 새로 맺는다 (장소를 옮길 때도 이것으로 알린다).
 */
export class VoiceRoster {
  private sent = new Map<string, string>();

  sync(seatIds: Iterable<string>, peersOf: (seatId: string) => string[], send: (seatId: string, peers: string[]) => void, force?: string) {
    const live = new Set<string>();
    for (const id of seatIds) {
      live.add(id);
      const peers = peersOf(id);
      const key = peers.join(',');
      if (this.sent.get(id) === key && id !== force) continue;
      // 처음 알릴 때 빈 목록이면 보낼 필요가 없다 (강제로 다시 알리는 재접속은 예외)
      if (!this.sent.has(id) && peers.length === 0 && id !== force) continue;
      this.sent.set(id, key);
      send(id, peers);
    }
    for (const id of [...this.sent.keys()]) if (!live.has(id)) this.sent.delete(id);
  }
}
