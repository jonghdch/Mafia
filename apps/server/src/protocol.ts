import type { PlayerView } from '@mafia/engine';

/** Stable error codes. Auth errors are the ServerError message; message errors go in `{type:'error', code}`. */
export const AUTH_ERRORS = ['room_full', 'game_started', 'wrong_password', 'kicked', 'invalid_profile', 'spectators_full', 'not_member'] as const;
export type AuthErrorCode = (typeof AUTH_ERRORS)[number];

/** Numeric close/error code used with ServerError for auth failures (message carries the stable string). */
export const AUTH_ERROR_NUMBER = 4001;

export type RoomStatus = 'waiting' | 'full' | 'playing';
export type Visibility = 'public' | 'private';

export interface RoomListing {
  code: string;
  name: string;
  visibility: Visibility;
  mode: 'basic' | 'classic' | 'mystery';
  kind: 'mafia' | 'mystery';
  /** 머더 미스터리 이야기 제목 (마피아는 빈 문자열) */
  story: string;
  theme: string;
  players: number;
  capacity: number;
  status: RoomStatus;
  /** 관전 중인 사람 수 */
  spectators: number;
  /** 관전 자리 수 (limits.spectatorMax). 정원이 찬 방의 [관전하기] 를 막을지 웹이 이걸로 정한다 (사용자 2026-10-23) */
  spectatorMax: number;
  /** 방장 닉네임 (방 목록에 보인다) */
  host: string;
  /** 저장한 판을 불러온 방 (원래 멤버만, 비밀번호 없음). 목록에는 나오지 않는다 */
  resume?: boolean;
}

/** Client -> server messages that are valid only in a running game. */
export const GAME_MESSAGES = [
  'ready',
  'unready',
  'mafiaTarget',
  'doctorProtect',
  'policeInvestigate',
  'speak',
  'suspect',
  'castVote',
  'finalVote',
] as const;

/** 머더 미스터리에서만 쓰는 요청. ready·unready·speak 는 GAME_MESSAGES 를 같이 쓴다. addRound·conclude 는 방장만 (방이 확인한다) */
export const MYSTERY_MESSAGES = ['move', 'search', 'reveal', 'accuse', 'addRound', 'conclude', 'pickRole', 'place', 'photo'] as const;

export interface ErrorMessage {
  type: 'error';
  code: string;
}

export interface PrivateChatLine {
  seatId: string;
  nickname: string;
  text: string;
  day: number;
}

export interface PrivateChats {
  mafia: PrivateChatLine[];
  dead: PrivateChatLine[];
}

export type ViewMessage = PlayerView;
