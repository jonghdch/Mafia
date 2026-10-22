import { randomBytes, randomInt } from 'node:crypto';
import { Room, ServerError, type Client } from '@colyseus/core';
import { ConfigError, DEFAULT_TIMES, MURDER_MIN_PLAYERS, isValidTimes, rolesFit, supportsHard, teamOf, type GameConfig, type GameMode, type Scenario, type SpecialRoles } from '@mafia/engine';
import { createMysteryBot, type MysteryBot } from '../ai/mysteryBot.js';
import { MysterySession, type ClientMysteryAction } from '../game/MysterySession.js';
import { getScenario } from '../mystery/scenarios.js';
import { createLlmBot, STYLES, TEMPERAMENTS } from '../ai/llmBot.js';
import { LlmError, openAiFromEnv, withBudget } from '../ai/openai.js';
import { createSearchJudge } from '../ai/searchJudge.js';
import { createStubBot, type Bot } from '../ai/stubBot.js';
import { AI_NAMES, AI_NAMES_FALLBACK, DEFAULT_THEME, limits, timers } from '../config.js';
import { GameSession, type ClientGameAction, type Outcome } from '../game/GameSession.js';
import { cleanText, hashPassword, parseAiPersona, parsePersona, isValidPassword, parseProfile, verifyPassword, type AiPersona, type Profile } from '../profile.js';
import {
  AUTH_ERROR_NUMBER,
  GAME_MESSAGES,
  MYSTERY_MESSAGES,
  type AuthErrorCode,
  type ErrorMessage,
  type RoomListing,
  type RoomStatus,
  type Visibility,
} from '../protocol.js';
import { getReplayStore, type Outcome3 } from '../replay/ReplayStore.js';
import { ChatLineSchema, MafiaState, SeatSchema, SpectatorSchema } from '../state.js';

export const ROOM_NAME = 'mafia';
const INVALID_OPTIONS = 4002;
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ';

interface Human {
  seatId: string;
  profileId: string;
  joinSeq: number;
}

/** 관전자: 자리 없이 공개 정보만 본다. 대기실에서만 들어올 수 있다 */
interface Spectator {
  id: string;
  profileId: string;
  /** 다시 참가자로 들어갈 때 자리에 쓸 이름·사진 */
  nickname: string;
  photo: string;
}

/** onAuth 가 돌려주는 값: 검증된 프로필 + 관전 여부 */
type Auth = Profile & { spectate: boolean };

const authError = (code: AuthErrorCode) => new ServerError(AUTH_ERROR_NUMBER, code);

export class MafiaRoom extends Room<{ state: MafiaState; metadata: RoomListing }> {
  /** 4-letter codes of live rooms in this process. */
  private static liveCodes = new Set<string>();

  private passwordHash: string | null = null;
  private inviteToken: string | null = null;
  private readonly banned = new Set<string>(); // profileIds
  private readonly humans = new Map<string, Human>(); // seatId -> human
  private readonly sessionToSeat = new Map<string, string>();
  private readonly clientBySeat = new Map<string, Client>();
  private readonly spectators = new Map<string, Spectator>(); // spectatorId -> spectator
  private readonly sessionToSpectator = new Map<string, string>();
  private readonly clientBySpectator = new Map<string, Client>();
  private readonly reconnecting = new Set<string>();
  private readonly reconnectWaits = new Map<string, { reject: Function }>(); // seatId -> pending allowReconnection
  private readonly lastChatAt = new Map<string, number>();
  private joinCounter = 0;
  /** 방장이 나가 방을 닫는 중. 이후의 onLeave 는 정리하지 않는다 */
  private closing = false;
  private spectatorCounter = 0;
  private aiCounter = 0;
  /** 클라이언트 동기화 상태에 놓지 않는, AI 자리별 LLM 캐릭터 설정 */
  private readonly aiPersonas = new Map<string, Pick<AiPersona, 'intro' | 'personality'>>();
  private session: GameSession | MysterySession | undefined;
  /** 머더 미스터리 방의 이야기. 마피아 방이면 null */
  private scenario: Scenario | null = null;
  /** 이번 판의 사건 일지 번호. 저장에 실패했거나 아직 안 끝났으면 null */
  private replayId: number | null = null;

  onCreate(options: unknown) {
    const o = (options ?? {}) as Record<string, unknown>;
    const name = typeof o.name === 'string' ? o.name.trim() : '';
    const visibility: Visibility | null = o.visibility === 'private' ? 'private' : o.visibility === 'public' ? 'public' : null;
    const capacity = o.capacity;
    if ([...name].length < 1 || [...name].length > 30 || !visibility || typeof capacity !== 'number' || !Number.isInteger(capacity)) {
      throw new ServerError(INVALID_OPTIONS, 'invalid_options');
    }
    if (o.kind === 'mystery') return this.createMystery(o, name, visibility, capacity);
    const mode: GameMode | null = o.mode === 'basic' ? 'basic' : o.mode === 'classic' ? 'classic' : null;
    const theme = typeof o.theme === 'string' && o.theme.length > 0 && o.theme.length <= 40 ? o.theme : DEFAULT_THEME;
    if (!mode || capacity < limits.capacityMin || capacity > limits.capacityMax) {
      throw new ServerError(INVALID_OPTIONS, 'invalid_options');
    }
    // 밤·낮 길이: 없으면 모드 기본값, 있으면 허용 범위여야 한다
    const nightSec = o.nightSec === undefined ? DEFAULT_TIMES[mode ?? 'classic'].nightSec : o.nightSec;
    const daySec = o.daySec === undefined ? DEFAULT_TIMES[mode ?? 'classic'].daySec : o.daySec;
    if (!isValidTimes(nightSec, daySec)) throw new ServerError(INVALID_OPTIONS, 'invalid_options');
    const roles = parseRoles(o.roles);
    if (roles === undefined || (roles && !rolesFit(mode, roles, capacity))) throw new ServerError(INVALID_OPTIONS, 'invalid_options');
    this.setPassword(visibility, o.password);
    const st = this.initState(name, visibility, capacity);
    setRoles(st, roles);
    st.kind = 'mafia';
    st.mode = mode;
    st.theme = theme;
    st.nightSec = nightSec as number;
    st.daySec = daySec as number;
    this.setState(st);
    this.syncMeta();
    this.registerMessages();
  }

  /** 머더 미스터리 방: 이야기·대결 방식·난이도. 정원은 이야기 인원 범위 안 */
  private createMystery(o: Record<string, unknown>, name: string, visibility: Visibility, capacity: number) {
    const scenario = getScenario(o.scenarioId);
    const match = o.match === 'team' || o.match === 'solo' ? o.match : null;
    const difficulty = o.difficulty === 'normal' || o.difficulty === 'hard' ? o.difficulty : null;
    // 머피아를 켜면 6명부터 (사용자 2026-10-20)
    const murder = o.murder === true;
    const min = scenario ? Math.max(scenario.players.min, murder ? MURDER_MIN_PLAYERS : 0) : 0;
    if (
      !scenario || !match || !difficulty || (difficulty === 'hard' && !supportsHard(scenario)) ||
      (o.murder !== undefined && typeof o.murder !== 'boolean') ||
      capacity < min || capacity > scenario.players.max
    ) {
      throw new ServerError(INVALID_OPTIONS, 'invalid_options');
    }
    this.scenario = scenario;
    this.setPassword(visibility, o.password);
    const st = this.initState(name, visibility, capacity);
    st.kind = 'mystery';
    st.mode = 'mystery';
    st.theme = scenario.theme.id;
    st.scenarioId = scenario.id;
    st.story = scenario.title;
    st.minPlayers = min;
    st.maxPlayers = scenario.players.max;
    st.murder = murder;
    st.match = match;
    st.difficulty = difficulty;
    this.setState(st);
    this.syncMeta();
    this.registerMessages();
  }

  private setPassword(visibility: Visibility, password: unknown) {
    if (visibility !== 'private') return;
    if (!isValidPassword(password)) throw new ServerError(INVALID_OPTIONS, 'invalid_options');
    this.passwordHash = hashPassword(password);
  }

  /** 두 종류 방에 공통인 첫 상태 (방 코드 포함) */
  private initState(name: string, visibility: Visibility, capacity: number): MafiaState {
    let code: string;
    do {
      code = Array.from({ length: 4 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('');
    } while (MafiaRoom.liveCodes.has(code));
    MafiaRoom.liveCodes.add(code);

    this.maxMessagesPerSecond = 30;
    const st = new MafiaState();
    st.name = name;
    st.visibility = visibility;
    st.kind = 'mafia';
    st.mode = '';
    st.theme = '';
    st.scenarioId = '';
    st.story = '';
    st.match = '';
    st.difficulty = '';
    st.murder = false;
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
    return st;
  }

  onDispose() {
    this.session?.dispose();
    if (this.state) MafiaRoom.liveCodes.delete(this.state.code);
  }

  // ---- join / leave ----

  onAuth(_client: Client, options: unknown): Auth {
    const profile = parseProfile(options);
    if (!profile) throw authError('invalid_profile');
    if (this.banned.has(profile.profileId)) throw authError('kicked');
    if (this.session) throw authError('game_started'); // 관전도 시작 전에만
    const spectate = (options as { spectate?: unknown } | null)?.spectate === true;
    if (spectate) {
      if (this.spectators.size >= limits.spectatorMax) throw authError('spectators_full');
    } else if (this.totalSeats() >= this.state.capacity) {
      throw authError('room_full');
    }
    const dup =
      [...this.humans.values()].some((h) => h.profileId === profile.profileId) ||
      [...this.spectators.values()].some((x) => x.profileId === profile.profileId);
    if (dup) throw authError('invalid_profile');
    if (this.passwordHash) {
      const o = (options ?? {}) as Record<string, unknown>;
      const viaInvite = typeof o.inviteToken === 'string' && this.inviteToken !== null && o.inviteToken === this.inviteToken;
      if (!viaInvite) {
        // No retry limit (user decision 2026-10-19): rooms close to joins once the game starts.
        if (!verifyPassword(o.password, this.passwordHash)) throw authError('wrong_password');
      }
    }
    return { ...profile, spectate };
  }

  onJoin(client: Client, _options: unknown, auth?: Auth) {
    const profile = (client.auth ?? auth) as Auth;
    if (profile.spectate) return this.joinSpectator(client, profile);
    // 인증과 입장 사이에 게임이 시작될 수 있다. 엔진에 없는 자리가 생기지 않게 한 번 더 막는다
    if (this.session) throw authError('game_started');
    if (this.totalSeats() >= this.state.capacity) throw authError('room_full');
    const seatId = `h${++this.joinCounter}`;
    this.humans.set(seatId, { seatId, profileId: profile.profileId, joinSeq: this.joinCounter });
    this.sessionToSeat.set(client.sessionId, seatId);
    this.clientBySeat.set(seatId, client);
    this.state.seats.push(
      new SeatSchema({ id: seatId, nickname: profile.nickname, photo: profile.photo ?? '', isAI: false, connected: true, personaName: '', personaPhoto: '', aiName: '' }),
    );
    if (!this.state.hostId) this.state.hostId = seatId;
    this.state.serverNow = Date.now();
    client.send('you', { seatId });
    this.refresh();
  }

  private joinSpectator(client: Client, profile: Auth) {
    if (this.session) throw authError('game_started');
    if (this.spectators.size >= limits.spectatorMax) throw authError('spectators_full');
    const id = `s${++this.spectatorCounter}`;
    this.spectators.set(id, { id, profileId: profile.profileId, nickname: profile.nickname, photo: profile.photo ?? '' });
    this.sessionToSpectator.set(client.sessionId, id);
    this.clientBySpectator.set(id, client);
    this.state.spectators.push(new SpectatorSchema({ id, nickname: profile.nickname }));
    this.state.serverNow = Date.now();
    client.send('you', { spectator: true });
    this.refresh();
  }

  onDrop(client: Client) {
    const specId = this.sessionToSpectator.get(client.sessionId);
    const seatId = specId ?? this.sessionToSeat.get(client.sessionId);
    if (!seatId) return;
    this.reconnecting.add(seatId);
    if (!specId) this.setConnected(seatId, false);
    // lobby: a shorter window; when it runs out onLeave removes the seat as for any leave
    const wait = this.allowReconnection(client, this.session ? timers.reconnectSeconds : timers.lobbyReconnectSeconds);
    this.reconnectWaits.set(seatId, wait);
    wait.catch(() => {});
  }

  onReconnect(client: Client) {
    const specId = this.sessionToSpectator.get(client.sessionId);
    if (specId) {
      this.reconnecting.delete(specId);
      this.reconnectWaits.delete(specId);
      this.clientBySpectator.set(specId, client);
      this.state.serverNow = Date.now();
      client.send('you', { spectator: true });
      if (this.session) client.send(this.session.viewChannel, this.session.publicView());
      return;
    }
    const seatId = this.sessionToSeat.get(client.sessionId);
    if (!seatId) return;
    this.reconnecting.delete(seatId);
    this.reconnectWaits.delete(seatId);
    this.clientBySeat.set(seatId, client);
    this.setConnected(seatId, true);
    this.state.serverNow = Date.now();
    this.fixHost();
    client.send('you', { seatId });
    if (this.session) {
      client.send(this.session.viewChannel, this.session.view(seatId));
      if (this.session instanceof GameSession) client.send('privateChats', this.session.chatsFor(seatId));
      if (this.replayId !== null) client.send('replay', { id: this.replayId });
    }
  }

  onLeave(client: Client) {
    if (this.closing) return;
    const specId = this.sessionToSpectator.get(client.sessionId);
    if (specId) {
      this.sessionToSpectator.delete(client.sessionId);
      this.reconnecting.delete(specId);
      this.reconnectWaits.delete(specId);
      this.clientBySpectator.delete(specId);
      this.spectators.delete(specId);
      const i = this.state.spectators.findIndex((x) => x.id === specId);
      if (i >= 0) this.state.spectators.splice(i, 1);
      this.refresh();
      return;
    }
    const seatId = this.sessionToSeat.get(client.sessionId);
    if (!seatId) return; // kicked earlier, already cleaned up
    // 방장이 나가면(재접속 대기가 끝난 경우 포함) 방을 닫고 모두 내보낸다 (사용자 2026-10-21)
    if (seatId === this.state.hostId) return this.closeByHost();
    this.sessionToSeat.delete(client.sessionId);
    this.reconnecting.delete(seatId);
    this.reconnectWaits.delete(seatId);
    this.clientBySeat.delete(seatId);
    if (this.session) {
      this.setConnected(seatId, false); // seat stays; its turns follow the timeouts
    } else {
      this.removeSeat(seatId);
      this.humans.delete(seatId);
    }
    this.fixHost();
    this.refresh();
  }

  // ---- messages ----

  /** 관전자는 어떤 요청도 보낼 수 없다 (사용자 2026-10-20: 채팅·조작 전부 거절). 예외: 대기실 채팅·빈자리 들어가기 (2026-10-21) */
  private onMember(type: string, fn: (client: Client, msg: unknown) => void) {
    this.onMessage(type, (client, msg) => {
      if (this.sessionToSpectator.has(client.sessionId)) return this.sendError(client, 'spectator');
      fn(client, msg);
    });
  }

  private registerMessages() {
    // 대기실 채팅은 관전자도 친다 (사용자 2026-10-21 "관전자도 대기실에서 채팅 칠 수 있게 해줘")
    this.onMessage('chat', (client, msg) => this.onChat(client, msg));
    this.onMember('setAiSeats', (client, msg) => this.reply(client, this.setAiSeats(client, msg)));
    this.onMember('removeAi', (client, msg) => this.reply(client, this.removeAi(client, msg)));
    this.onMember('aiPersona', (client, msg) => this.reply(client, this.setAiPersona(client, msg)));
    this.onMember('setTimes', (client, msg) => this.reply(client, this.setTimes(client, msg)));
    this.onMember('setRoom', (client, msg) => this.reply(client, this.setRoom(client, msg)));
    this.onMember('kick', (client, msg) => this.reply(client, this.kick(client, msg)));
    this.onMember('spectate', (client) => this.reply(client, this.moveToSpectators(client)));
    // 관전자가 보낼 수 있는 유일한 요청: 빈자리로 들어가기
    this.onMessage('takeSeat', (client) => this.reply(client, this.takeSeat(client)));
    this.onMember('start', (client) => this.reply(client, this.startGame(client)));
    this.onMember('persona', (client, msg) => this.reply(client, this.setPersona(client, msg)));
    this.onMember('backToLobby', (client) => this.reply(client, this.backToLobby(client)));
    this.onMember('getInviteToken', (client) => {
      if (!this.sessionToSeat.has(client.sessionId)) return this.sendError(client, 'not_member');
      this.inviteToken ??= randomBytes(16).toString('hex');
      client.send('inviteToken', { token: this.inviteToken });
    });
    this.onMember('mafiaChat', (client, msg) =>
      this.reply(client, this.withSeat(client, (s, id) => s.mafiaSay(id, (msg as { text?: unknown } | undefined)?.text))));
    this.onMember('deadChat', (client, msg) =>
      this.reply(client, this.withSeat(client, (s, id) => s.deadSay(id, (msg as { text?: unknown } | undefined)?.text))));
    for (const type of GAME_MESSAGES) {
      this.onMember(type, (client, msg) => this.onGameMessage(client, type, msg));
    }
    for (const type of MYSTERY_MESSAGES) {
      this.onMember(type, (client, msg) => this.onMysteryMessage(client, type, msg));
    }
    // Anything else (endChat, resolveNight, resolveVote, resolveFinalVote, startDay, timeout, ...) is refused.
    this.onMessage('*', (client) => this.sendError(client, 'unknown_message'));
  }

  private onChat(client: Client, msg: unknown) {
    const specId = this.sessionToSpectator.get(client.sessionId);
    const spec = specId ? this.state.spectators.find((x) => x.id === specId) : undefined;
    const seat = spec ?? this.seatOf(client);
    if (!seat) return this.sendError(client, 'not_member');
    if (this.session) return this.sendError(client, specId ? 'spectator' : 'game_started');
    const text = cleanText((msg as { text?: unknown } | undefined)?.text);
    if (!text) return this.sendError(client, 'invalid_text');
    const now = Date.now();
    if (now - (this.lastChatAt.get(seat.id) ?? 0) < limits.chatIntervalMs) return this.sendError(client, 'rate_limited');
    this.lastChatAt.set(seat.id, now);
    this.state.chat.push(new ChatLineSchema({ seatId: seat.id, nickname: seat.nickname, text, at: now }));
    while (this.state.chat.length > limits.lobbyChatKeep) this.state.chat.shift();
  }

  /** 대기실에서 방장이 고른 AI 한 자리를 뺀다 (사용자 2026-10-20: AI 카드를 누르면 빠짐) */
  private removeAi(client: Client, msg: unknown): Outcome {
    const denied = this.requireHost(client);
    if (denied) return denied;
    if (this.session) return { ok: false, code: 'game_started' };
    const seatId = (msg as { seatId?: unknown } | undefined)?.seatId;
    const i = this.state.seats.findIndex((s) => s.id === seatId);
    if (i < 0 || !this.state.seats[i]!.isAI) return { ok: false, code: 'not_ai' };
    this.aiPersonas.delete(seatId as string);
    this.state.seats.splice(i, 1);
    this.refresh();
    return { ok: true };
  }

  /**
   * 대기실에서 방장이 AI 자리에 자기 페르소나를 입힌다. null = 원래 AI 로.
   * 이름·사진은 공개 자리에, 소개·성격은 서버 전용 맵에 보관해 해당 클론의 LLM 프롬프트에만 넣는다.
   */
  private setAiPersona(client: Client, msg: unknown): Outcome {
    const denied = this.requireHost(client);
    if (denied) return denied;
    if (this.session) return { ok: false, code: 'game_started' };
    const o = (msg && typeof msg === 'object' ? msg : {}) as Record<string, unknown>;
    const seat = this.state.seats.find((s) => s.id === o.seatId);
    if (!seat || !seat.isAI) return { ok: false, code: 'not_ai' };
    const persona = parseAiPersona(o.persona);
    if (persona === undefined) return { ok: false, code: 'invalid_payload' };
    const name = persona?.name ?? seat.aiName;
    // 한 방에서 같은 이름이 둘이면 누가 누군지 모른다
    if (this.state.seats.some((s) => s.id !== seat.id && s.nickname === name)) return { ok: false, code: 'name_taken' };
    seat.nickname = name;
    seat.photo = persona?.photo ?? '';
    if (persona) this.aiPersonas.set(seat.id, { intro: persona.intro, personality: persona.personality });
    else this.aiPersonas.delete(seat.id);
    return { ok: true };
  }

  private setAiSeats(client: Client, msg: unknown): Outcome {
    const denied = this.requireHost(client);
    if (denied) return denied;
    if (this.session) return { ok: false, code: 'game_started' };
    // 머더 미스터리도 AI 를 넣을 수 있다 (사용자 2026-10-23 "머더 미스터리에 ai 넣을 수 있게 해봐", 같은 날 막았던 것을 되돌림)
    const n = typeof msg === 'number' ? msg : (msg as { count?: unknown } | undefined)?.count;
    const humans = this.humans.size;
    if (typeof n !== 'number' || !Number.isInteger(n) || n < 0 || humans + n > this.state.capacity) {
      return { ok: false, code: 'invalid_count' };
    }
    let current = this.state.seats.filter((s) => s.isAI).length;
    while (current > n) {
      for (let i = this.state.seats.length - 1; i >= 0; i--) {
        if (this.state.seats[i]!.isAI) {
          this.aiPersonas.delete(this.state.seats[i]!.id);
          this.state.seats.splice(i, 1);
          break;
        }
      }
      current--;
    }
    while (current < n) {
      const name = this.pickAiName();
      this.state.seats.push(
        new SeatSchema({ id: `ai${++this.aiCounter}`, nickname: name, photo: '', isAI: true, connected: true, personaName: '', personaPhoto: '', aiName: name }),
      );
      current++;
    }
    this.refresh();
    return { ok: true };
  }

  /**
   * 대기실에서 방장이 방 설정을 고친다: 이름·공개 여부·비밀번호·정원·마피아 방식·밤낮 길이(방식·시간은 마피아만) (사용자 2026-10-21 "방 설정 전체", "방장만").
   * 보낸 값만 바꾸고, 전부 검사한 뒤 한꺼번에 반영한다. 비공개인 채로 비밀번호를 안 보내면 그대로 둔다.
   */
  private setRoom(client: Client, msg: unknown): Outcome {
    const denied = this.requireHost(client);
    if (denied) return denied;
    if (this.session) return { ok: false, code: 'game_started' };
    if (!msg || typeof msg !== 'object') return { ok: false, code: 'invalid_payload' };
    const o = msg as Record<string, unknown>;
    const keys = ['name', 'visibility', 'password', 'mode', 'capacity', 'nightSec', 'daySec', 'roles'].filter((k) => o[k] !== undefined);
    if (keys.length === 0) return { ok: false, code: 'invalid_payload' };
    const st = this.state;

    const name = o.name === undefined ? st.name : typeof o.name === 'string' ? o.name.trim() : '';
    if ([...name].length < 1 || [...name].length > 30) return { ok: false, code: 'invalid_payload' };
    const visibility = o.visibility === undefined ? st.visibility : o.visibility;
    if (visibility !== 'public' && visibility !== 'private') return { ok: false, code: 'invalid_payload' };
    let passwordHash = this.passwordHash;
    if (visibility === 'public') passwordHash = null;
    else if (o.password !== undefined || !passwordHash) {
      if (!isValidPassword(o.password)) return { ok: false, code: 'invalid_payload' };
      passwordHash = hashPassword(o.password);
    }
    const capacity = o.capacity === undefined ? st.capacity : o.capacity;
    const [min, max] = [st.minPlayers, st.maxPlayers];
    if (typeof capacity !== 'number' || !Number.isInteger(capacity) || capacity < min || capacity > max) return { ok: false, code: 'invalid_payload' };
    if (capacity < this.totalSeats()) return { ok: false, code: 'capacity_too_small' };
    if (this.scenario && (o.nightSec !== undefined || o.daySec !== undefined || o.mode !== undefined || o.roles !== undefined)) return { ok: false, code: 'invalid_payload' };
    const mode = o.mode === undefined ? st.mode : o.mode;
    if (!this.scenario && mode !== 'basic' && mode !== 'classic') return { ok: false, code: 'invalid_payload' };
    const nightSec = o.nightSec === undefined ? st.nightSec : o.nightSec;
    const daySec = o.daySec === undefined ? st.daySec : o.daySec;
    if (!this.scenario && !isValidTimes(nightSec, daySec)) return { ok: false, code: 'invalid_payload' };
    // 직업 구성: 보내면 그 값(null = 인원표), 안 보내면 지금 값. 방식을 바꾸면 직접 정한 구성은 인원표로 돌아간다
    let roles: SpecialRoles | null = currentRoles(st);
    if (o.roles !== undefined) {
      const parsed = parseRoles(o.roles);
      if (parsed === undefined) return { ok: false, code: 'invalid_payload' };
      roles = parsed;
    } else if (mode !== st.mode) roles = null;
    if (!this.scenario && roles && !rolesFit(mode as GameMode, roles, capacity)) return { ok: false, code: 'invalid_payload' };

    st.name = name;
    st.visibility = visibility;
    this.passwordHash = passwordHash;
    st.capacity = capacity;
    if (!this.scenario) {
      setRoles(st, roles);
      st.mode = mode as GameMode;
      st.nightSec = nightSec as number;
      st.daySec = daySec as number;
    }
    this.refresh();
    return { ok: true };
  }

  /** 대기실에서만, 방장만. 보낸 쪽만 바꾸고 나머지는 그대로 둔 채 전체가 범위 안인지 본다 */
  private setTimes(client: Client, msg: unknown): Outcome {
    const denied = this.requireHost(client);
    if (denied) return denied;
    if (this.session) return { ok: false, code: 'game_started' };
    if (this.scenario) return { ok: false, code: 'wrong_mode' };
    const o = (msg && typeof msg === 'object' ? msg : {}) as Record<string, unknown>;
    const nightSec = o.nightSec === undefined ? this.state.nightSec : o.nightSec;
    const daySec = o.daySec === undefined ? this.state.daySec : o.daySec;
    if ((o.nightSec === undefined && o.daySec === undefined) || !isValidTimes(nightSec, daySec)) {
      return { ok: false, code: 'invalid_times' };
    }
    this.state.nightSec = nightSec as number;
    this.state.daySec = daySec as number;
    return { ok: true };
  }

  /** 대기실에서 참가자가 자리를 내놓고 관전자로 옮긴다. 방장은 관전할 수 없다 (사용자 2026-10-21) */
  private moveToSpectators(client: Client): Outcome {
    const seatId = this.sessionToSeat.get(client.sessionId);
    const seat = seatId ? this.state.seats.find((s) => s.id === seatId) : undefined;
    const human = seatId ? this.humans.get(seatId) : undefined;
    if (!seatId || !seat || !human) return { ok: false, code: 'not_member' };
    if (seatId === this.state.hostId) return { ok: false, code: 'host_cannot_spectate' };
    if (this.session) return { ok: false, code: 'game_started' };
    if (this.spectators.size >= limits.spectatorMax) return { ok: false, code: 'spectators_full' };
    const { nickname, photo } = seat;
    this.sessionToSeat.delete(client.sessionId);
    this.clientBySeat.delete(seatId);
    this.lastChatAt.delete(seatId);
    this.removeSeat(seatId);
    this.humans.delete(seatId);
    const id = `s${++this.spectatorCounter}`;
    this.spectators.set(id, { id, profileId: human.profileId, nickname, photo });
    this.sessionToSpectator.set(client.sessionId, id);
    this.clientBySpectator.set(id, client);
    this.state.spectators.push(new SpectatorSchema({ id, nickname }));
    this.state.serverNow = Date.now();
    client.send('you', { spectator: true });
    this.refresh();
    return { ok: true };
  }

  /** 대기실에서 관전자가 빈자리를 눌러 참가자로 들어간다 (사용자 2026-10-21). 들어온 순서는 지금부터 센다 */
  private takeSeat(client: Client): Outcome {
    const specId = this.sessionToSpectator.get(client.sessionId);
    const spec = specId ? this.spectators.get(specId) : undefined;
    if (!specId || !spec) return { ok: false, code: 'not_spectator' };
    if (this.session) return { ok: false, code: 'game_started' };
    if (this.totalSeats() >= this.state.capacity) return { ok: false, code: 'room_full' };
    this.sessionToSpectator.delete(client.sessionId);
    this.clientBySpectator.delete(specId);
    this.spectators.delete(specId);
    const i = this.state.spectators.findIndex((x) => x.id === specId);
    if (i >= 0) this.state.spectators.splice(i, 1);
    const seatId = `h${++this.joinCounter}`;
    this.humans.set(seatId, { seatId, profileId: spec.profileId, joinSeq: this.joinCounter });
    this.sessionToSeat.set(client.sessionId, seatId);
    this.clientBySeat.set(seatId, client);
    this.state.seats.push(
      new SeatSchema({ id: seatId, nickname: spec.nickname, photo: spec.photo, isAI: false, connected: true, personaName: '', personaPhoto: '', aiName: '' }),
    );
    this.state.serverNow = Date.now();
    client.send('you', { seatId });
    this.refresh();
    return { ok: true };
  }

  private kick(client: Client, msg: unknown): Outcome {
    const denied = this.requireHost(client);
    if (denied) return denied;
    if (this.session) return { ok: false, code: 'game_started' };
    const target = typeof msg === 'string' ? msg : (msg as { seatId?: unknown } | undefined)?.seatId;
    const self = this.sessionToSeat.get(client.sessionId);
    if (typeof target !== 'string' || target === self) return { ok: false, code: 'invalid_target' };
    const human = this.humans.get(target);
    if (!human) return { ok: false, code: 'invalid_target' }; // unknown seat or AI seat
    const kicked = this.clientBySeat.get(target);
    this.banned.add(human.profileId);
    this.removeSeat(target);
    this.humans.delete(target);
    this.clientBySeat.delete(target);
    this.reconnecting.delete(target);
    this.reconnectWaits.get(target)?.reject(); // a seat waiting to reconnect is gone for good
    this.reconnectWaits.delete(target);
    if (kicked) {
      this.sessionToSeat.delete(kicked.sessionId);
      kicked.send('kicked', { reason: 'kicked' });
      kicked.leave(4003, 'kicked');
    }
    // the old invite link must not let a kicked player back in under a new profile
    if (this.inviteToken) {
      this.inviteToken = randomBytes(16).toString('hex');
      for (const c of this.clientBySeat.values()) c.send('inviteToken', { token: this.inviteToken });
    }
    this.refresh();
    return { ok: true };
  }

  private startGame(client: Client): Outcome {
    const denied = this.requireHost(client);
    if (denied) return denied;
    if (this.session) return { ok: false, code: 'game_started' };
    const total = this.totalSeats();
    const min = this.state.minPlayers;
    if (total < min || total > this.state.capacity) return { ok: false, code: 'not_enough_players' };
    if (this.scenario) return this.startMystery(this.scenario);

    const bots = new Map<string, Bot>();
    const names = new Map<string, string>();
    const roles = currentRoles(this.state);
    const makeBot = aiFactory();
    const config: GameConfig = {
      mode: this.state.mode as GameMode,
      ...(roles ? { roles } : {}),
      seed: randomInt(0, 2 ** 32),
      players: this.state.seats.map((s) => {
        names.set(s.id, s.nickname);
        if (s.isAI) bots.set(s.id, makeBot(this.aiPersonas.get(s.id)));
        return { id: s.id, name: s.nickname, isAI: s.isAI };
      }),
    };
    try {
      this.session = new GameSession(
        config,
        {
          publish: () => this.publishViews(),
          progress: (p) => {
            this.state.phase = p.phase;
            this.state.day = p.day;
            this.state.deadline = p.deadline;
            this.state.serverNow = p.serverNow;
            this.state.gameResult = p.result;
          },
          deliverChat: (channel, recipients, line) => {
            for (const id of recipients) this.clientBySeat.get(id)?.send(channel === 'mafia' ? 'mafiaChat' : 'deadChat', line);
          },
          ended: () => this.saveReplay(),
        },
        timers,
        bots,
        names,
        { nightSec: this.state.nightSec, daySec: this.state.daySec },
      );
    } catch (e) {
      // 직접 정한 직업 구성이 지금 모인 인원에 안 맞는다 (마피아가 나머지보다 적지 않음)
      if (e instanceof ConfigError && e.code === 'invalid_roles') return { ok: false, code: 'roles_not_fit' };
      return { ok: false, code: 'invalid_config' };
    }
    this.refresh();
    this.session.start();
    return { ok: true };
  }

  /** 머더 미스터리 대본 읽기 단계에서만: 내 자리의 페르소나 (사용자 2026-10-20 "페르소나 결정할 수 있게") */
  private setPersona(client: Client, msg: unknown): Outcome {
    const seat = this.seatOf(client);
    if (!seat || !this.session) return { ok: false, code: 'not_in_game' };
    if (!(this.session instanceof MysterySession)) return { ok: false, code: 'wrong_mode' }; // 마피아 페르소나는 나만 본다
    if (this.session.snapshot.phase !== 'reading' || this.session.inLineup) return { ok: false, code: 'wrong_phase' };
    const persona = parsePersona(msg);
    if (persona === undefined) return { ok: false, code: 'invalid_payload' };
    seat.personaName = persona?.name ?? '';
    seat.personaPhoto = persona?.photo ?? '';
    return { ok: true };
  }

  private startMystery(scenario: Scenario): Outcome {
    const bots = new Map<string, MysteryBot>();
    for (const s of this.state.seats) if (s.isAI) bots.set(s.id, createMysteryBot());
    try {
      this.session = new MysterySession(
        {
          scenario,
          players: this.state.seats.map((s) => ({ id: s.id, name: s.nickname, isAI: s.isAI })),
          seed: randomInt(0, 2 ** 32),
          match: this.state.match === 'solo' ? 'solo' : 'team',
          difficulty: this.state.difficulty === 'hard' ? 'hard' : 'normal',
          murder: this.state.murder,
        },
        {
          publish: () => this.publishViews(),
          notify: (seatId, code) => {
            const c = this.clientBySeat.get(seatId);
            if (c) this.sendError(c, code);
          },
          progress: (p) => {
            this.state.phase = p.phase;
            this.state.day = p.day;
            this.state.deadline = p.deadline;
            this.state.serverNow = p.serverNow;
            this.state.gameResult = p.result;
          },
        },
        timers,
        bots,
        searchJudge(),
      );
    } catch {
      return { ok: false, code: 'invalid_config' };
    }
    this.refresh();
    this.session.start();
    return { ok: true };
  }

  private backToLobby(client: Client): Outcome {
    const denied = this.requireHost(client);
    if (denied) return denied;
    if (!this.session || !this.session.ended) return { ok: false, code: 'game_not_ended' };
    this.session.dispose();
    this.session = undefined;
    this.replayId = null;
    for (const h of [...this.humans.values()]) {
      if (!this.clientBySeat.has(h.seatId)) {
        this.removeSeat(h.seatId);
        this.humans.delete(h.seatId);
        this.reconnecting.delete(h.seatId);
        this.reconnectWaits.delete(h.seatId);
      }
    }
    this.state.phase = '';
    this.state.day = 0;
    this.state.deadline = 0;
    this.state.gameResult = '';
    // 페르소나는 판마다 다시 고른다
    for (const seat of this.state.seats) {
      seat.personaName = '';
      seat.personaPhoto = '';
    }
    this.fixHost();
    this.refresh();
    return { ok: true };
  }

  /** 끝난 판을 사건 일지에 저장하고 접속 중인 사람에게 번호를 알린다. 실패해도 방은 계속 돈다. */
  private saveReplay() {
    const session = this.session;
    if (!(session instanceof GameSession)) return;
    try {
      const data = session.replayData();
      const result = session.snapshot.result;
      if (!result) return;
      const participants = [...this.humans.values()].flatMap((h) => {
        const p = data.players.find((x) => x.id === h.seatId);
        if (!p) return [];
        const outcome: Outcome3 = result === 'draw' ? 'draw' : teamOf(p.role) === result ? 'win' : 'loss';
        return [{ profileId: h.profileId, seatId: h.seatId, role: p.role, outcome }];
      });
      const id = getReplayStore().save({
        endedAt: Date.now(),
        mode: this.state.mode as GameMode,
        visibility: this.state.visibility === 'private' ? 'private' : 'public',
        theme: this.state.theme,
        result,
        days: data.days,
        players: data.players,
        log: data.log,
        participants,
      });
      this.replayId = id;
      for (const client of this.clientBySeat.values()) client.send('replay', { id });
    } catch (e) {
      console.error('replay: save failed', e);
    }
  }

  private onGameMessage(client: Client, type: (typeof GAME_MESSAGES)[number], msg: unknown) {
    if (this.session instanceof MysterySession) {
      // 머더 미스터리에서 같이 쓰는 것은 준비·대화뿐
      if (type !== 'ready' && type !== 'unready' && type !== 'speak') return this.sendError(client, 'wrong_mode');
      const a = parseGameAction(type, msg);
      if (!a || (a.type !== 'ready' && a.type !== 'unready' && a.type !== 'speak')) return this.sendError(client, 'invalid_payload');
      return this.reply(client, this.withMystery(client, (s, id) => s.act(id, a)));
    }
    const action = parseGameAction(type, msg);
    if (!action) return this.sendError(client, 'invalid_payload');
    this.reply(client, this.withSeat(client, (s, id) => s.act(id, action)));
  }

  private onMysteryMessage(client: Client, type: (typeof MYSTERY_MESSAGES)[number], msg: unknown) {
    if (this.session instanceof GameSession) return this.sendError(client, 'wrong_mode');
    const action = parseMysteryAction(type, msg);
    if (!action) return this.sendError(client, 'invalid_payload');
    this.reply(client, this.withMystery(client, (s, id) => s.act(id, action)));
  }

  // ---- helpers ----

  private withMystery(client: Client, fn: (s: MysterySession, seatId: string) => Outcome): Outcome {
    const seatId = this.sessionToSeat.get(client.sessionId);
    if (!seatId || !this.session) return { ok: false, code: 'not_in_game' };
    if (!(this.session instanceof MysterySession)) return { ok: false, code: 'wrong_mode' };
    return fn(this.session, seatId);
  }

  private withSeat(client: Client, fn: (s: GameSession, seatId: string) => Outcome): Outcome {
    const seatId = this.sessionToSeat.get(client.sessionId);
    if (!seatId || !this.session) return { ok: false, code: 'not_in_game' };
    if (!(this.session instanceof GameSession)) return { ok: false, code: 'wrong_mode' };
    return fn(this.session, seatId);
  }

  private reply(client: Client, outcome: Outcome) {
    if (!outcome.ok) this.sendError(client, outcome.code);
  }

  private sendError(client: Client, code: string) {
    const msg: ErrorMessage = { type: 'error', code };
    client.send('error', msg);
  }

  private requireHost(client: Client): Outcome | null {
    const seatId = this.sessionToSeat.get(client.sessionId);
    if (!seatId) return { ok: false, code: 'not_member' };
    return seatId === this.state.hostId ? null : { ok: false, code: 'not_host' };
  }

  private seatOf(client: Client) {
    const id = this.sessionToSeat.get(client.sessionId);
    return id ? this.state.seats.find((s) => s.id === id) : undefined;
  }

  private totalSeats() {
    return this.state.seats.length;
  }

  private removeSeat(seatId: string) {
    const i = this.state.seats.findIndex((s) => s.id === seatId);
    if (i >= 0) this.state.seats.splice(i, 1);
  }

  private setConnected(seatId: string, connected: boolean) {
    const seat = this.state.seats.find((s) => s.id === seatId);
    if (seat) seat.connected = connected;
  }

  private pickAiName(): string {
    const pool = AI_NAMES[this.state.theme] ?? AI_NAMES_FALLBACK;
    // 페르소나를 입은 AI의 원래 이름도 쓰는 중으로 본다 (벗겼을 때 겹치지 않게)
    const used = new Set(this.state.seats.toArray().flatMap((s) => [s.nickname, s.aiName]));
    const free = pool.filter((n) => !used.has(n));
    if (free.length > 0) return free[randomInt(free.length)]!;
    return `${pool[randomInt(pool.length)]!}${this.aiCounter}`;
  }

  /** 남은 사람·관전자에게 닫힌 이유를 알리고 내보낸 뒤 방을 없앤다. 목록에서도 바로 빠진다 */
  private closeByHost() {
    this.closing = true;
    void this.lock();
    for (const c of this.clients) {
      c.send('closed', { reason: 'host_left' });
      c.leave(4004, 'host_left');
    }
    void this.disconnect();
  }

  /** Host = earliest-joined human who is still around; kept if the current host is still valid. */
  private fixHost() {
    const valid = (id: string) => {
      const h = this.humans.get(id);
      return !!h && (this.clientBySeat.has(id) || this.reconnecting.has(id));
    };
    if (this.state.hostId && valid(this.state.hostId)) return;
    const byJoin = [...this.humans.values()].sort((a, b) => a.joinSeq - b.joinSeq);
    const next = byJoin.find((h) => this.clientBySeat.has(h.seatId)) ?? byJoin.find((h) => this.reconnecting.has(h.seatId));
    this.state.hostId = next ? next.seatId : '';
    // 방 목록의 방장 이름도 바꾼다
    this.syncMeta();
  }

  private publishViews() {
    const session = this.session;
    if (!session) return;
    const ch = session.viewChannel;
    for (const [seatId, client] of this.clientBySeat) client.send(ch, session.view(seatId));
    if (this.clientBySpectator.size === 0) return;
    const pub = session.publicView(); // 관전자 모두 같은 공개 view
    for (const client of this.clientBySpectator.values()) client.send(ch, pub);
  }

  private refresh() {
    const total = this.totalSeats();
    const status: RoomStatus = this.session ? 'playing' : total >= this.state.capacity ? 'full' : 'waiting';
    this.state.status = status;
    this.syncMeta();
  }

  private syncMeta() {
    const s = this.state;
    const meta: RoomListing = {
      code: s.code,
      name: s.name,
      visibility: s.visibility as Visibility,
      mode: s.mode as RoomListing['mode'],
      kind: s.kind === 'mystery' ? 'mystery' : 'mafia',
      story: s.story,
      theme: s.theme,
      players: s.seats.length,
      capacity: s.capacity,
      status: s.status as RoomStatus,
      spectators: s.spectators.length,
      spectatorMax: limits.spectatorMax,
      host: s.seats.find((x) => x.id === s.hostId)?.nickname ?? '',
    };
    this.setMetadata(meta).catch(() => {});
  }
}

function parseGameAction(type: (typeof GAME_MESSAGES)[number], msg: unknown): ClientGameAction | null {
  const o = (msg && typeof msg === 'object' ? msg : {}) as Record<string, unknown>;
  switch (type) {
    case 'ready':
    case 'unready':
      return { type };
    case 'mafiaTarget':
    case 'doctorProtect':
    case 'policeInvestigate':
      return typeof o.targetId === 'string' ? { type, targetId: o.targetId } : null;
    case 'speak':
      return typeof o.text === 'string' ? { type, text: o.text } : null;
    case 'suspect':
    case 'castVote':
      if (o.targetId === undefined || o.targetId === null) return { type, targetId: null };
      return typeof o.targetId === 'string' ? { type, targetId: o.targetId } : null;
    case 'finalVote':
      return typeof o.approve === 'boolean' ? { type, approve: o.approve } : null;
  }
}

function parseMysteryAction(type: (typeof MYSTERY_MESSAGES)[number], msg: unknown): ClientMysteryAction | null {
  const o = (msg && typeof msg === 'object' ? msg : {}) as Record<string, unknown>;
  const str = (v: unknown) => typeof v === 'string' && v.length > 0 && v.length <= 200;
  switch (type) {
    case 'move':
      return str(o.locationId) ? { type, locationId: o.locationId as string } : null;
    case 'search':
      // 길이는 엔진이 다시 본다 (100자)
      return str(o.text) ? { type, text: o.text as string } : null;
    case 'hide':
      if (o.clueId === null || o.clueId === undefined) return { type, clueId: null };
      return str(o.clueId) ? { type, clueId: o.clueId as string } : null;
    case 'kill':
      return { type };
    case 'reveal':
      return str(o.clueId) ? { type, clueId: o.clueId as string } : null;
    case 'accuse':
      if (!str(o.targetId)) return null;
      if ((o.evidence !== undefined && !str(o.evidence)) || (o.method !== undefined && !str(o.method))) return null;
      return {
        type,
        targetId: o.targetId as string,
        ...(o.evidence !== undefined ? { evidence: o.evidence as string } : {}),
        ...(o.method !== undefined ? { method: o.method as string } : {}),
      };
  }
}

/** 직업 구성 입력: null/없음 = 인원표, 숫자 셋 = 직접 정함, 그 밖은 undefined(잘못됨). 맞는지는 rolesFit 이 본다 */
function parseRoles(raw: unknown): SpecialRoles | null | undefined {
  if (raw === null || raw === undefined) return null;
  if (typeof raw !== 'object') return undefined;
  const o = raw as Record<string, unknown>;
  const ok = (x: unknown): x is number => typeof x === 'number' && Number.isInteger(x) && x >= 0 && x <= 8;
  return ok(o.mafia) && ok(o.doctor) && ok(o.police) ? { mafia: o.mafia, doctor: o.doctor, police: o.police } : undefined;
}

function currentRoles(st: MafiaState): SpecialRoles | null {
  return st.customRoles ? { mafia: st.roleMafia, doctor: st.roleDoctor, police: st.rolePolice } : null;
}

function setRoles(st: MafiaState, roles: SpecialRoles | null) {
  st.customRoles = roles !== null;
  st.roleMafia = roles?.mafia ?? 0;
  st.roleDoctor = roles?.doctor ?? 0;
  st.rolePolice = roles?.police ?? 0;
}

/** 머더 미스터리 조사 판정. OpenAI 키가 있으면 AI(판마다 호출 상한), 없으면 숨은 자리 낱말 비교 */
function searchJudge() {
  const client = openAiFromEnv();
  let warned = 0;
  const judge = createSearchJudge(client ? withBudget(client, limits.aiCallsPerGame) : null);
  return async (input: Parameters<typeof judge>[0]) => {
    try {
      return await judge(input);
    } catch (e) {
      // 행동 글·키는 남기지 않는다
      if (warned++ < 5) console.warn(`search judge: ${e instanceof LlmError ? e.code : 'error'} ${(e as Error).message}`);
      throw e;
    }
  };
}

/**
 * 이번 판의 AI 를 만드는 함수. OpenAI 키가 있으면 LLM 봇(판마다 호출 상한, 성격은 겹치지 않게 무작위),
 * 없으면 임시 봇. 키는 저장소 루트 `.env` 의 OPENAI_API_KEY (index.ts 가 읽는다).
 */
function aiFactory(): (persona?: Pick<AiPersona, 'intro' | 'personality'>) => Bot {
  const client = openAiFromEnv();
  if (!client) return () => createStubBot();
  const budget = withBudget(client, limits.aiCallsPerGame);
  const styles = [...STYLES].sort(() => Math.random() - 0.5);
  const temperaments = [...TEMPERAMENTS].sort(() => Math.random() - 0.5);
  let n = 0;
  let warned = 0;
  const onError = (e: unknown) => {
    // 키·대화는 남기지 않는다. 같은 판에서 너무 많이 찍지 않게 몇 번만
    if (warned++ < 5) console.warn(`ai: ${e instanceof LlmError ? e.code : 'error'} ${(e as Error).message}`);
  };
  return (persona) => {
    const i = n++;
    return createLlmBot({
      client: budget,
      style: styles[i % styles.length]!,
      temperament: temperaments[i % temperaments.length]!,
      persona,
      fallback: createStubBot(),
      onError,
    });
  };
}
