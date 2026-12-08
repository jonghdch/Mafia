import { randomBytes } from 'node:crypto';
import { Room, ServerError, type Client } from '@colyseus/core';
import { DEFAULT_TIMES, isValidTimes, normalizeUserCode, rolesFit, type GameMode, type Scenario } from '@mafia/engine';
import { presence } from '../presence.js';
import { accountForToken } from '../auth/routes.js';
import { MysterySession, type SavedMystery } from '../game/MysterySession.js';
import { getScenario } from '../mystery/scenarios.js';
import { DEFAULT_THEME, limits, timers } from '../config.js';
import { GameSession, type Outcome } from '../game/GameSession.js';
import { hashPassword, isValidPassword, parsePersona, parseProfile } from '../profile.js';
import { getReplayStore, ownsSeat, type SaveOwner, type SavedGame, type SavedSeat } from '../replay/ReplayStore.js';
import {
  GAME_MESSAGES,
  MYSTERY_MESSAGES,
  type ErrorMessage,
  type RoomListing,
  type RoomStatus,
  type Visibility,
} from '../protocol.js';
import { SeatSchema, type MafiaState } from '../state.js';
import { createMafiaSession, createMysterySession, resetToLobby } from './gameLifecycle.js';
import * as lobby from './lobby.js';
import * as members from './membership.js';
import { authError, type Auth } from './membership.js';
import { parseGameAction, parseMysteryAction, parseRoles } from './messages.js';
import { saveReplay } from './replay.js';
import { parseSignal, parseTalkMode, talkModeChange, voicePeers, VoiceRoster } from './voice.js';

// Colyseus 방 수명주기와 메시지 연결만 맡는다. 명부 = membership.ts, 대기실 설정·AI 자리 = lobby.ts,
// 판 만들기 = gameLifecycle.ts, 사건 일지 = replay.ts, 입력 검사 = messages.ts.

export const ROOM_NAME = 'mafia';
const INVALID_OPTIONS = 4002;

export class MafiaRoom extends Room<{ state: MafiaState; metadata: RoomListing }> {
  /** 4-letter codes of live rooms in this process. */
  private static liveCodes = new Set<string>();
  /** 살아 있는 방 전부. 코드로 초대할 때 그 사람이 지금 게임 중인지 본다 (사용자 2026-10-28) */
  private static live = new Set<MafiaRoom>();
  /** 저장 번호 → 그 판을 이어 하는 방의 코드. 같은 판을 두 방에서 따로 열지 못하게 (리뷰 2026-12-08) */
  private static openSaves = new Map<number, string>();
  /** 방장 연결별 최근 1분 초대 시각 */
  private inviteTimes = new Map<string, number[]>();

  private passwordHash: string | null = null;
  private inviteToken: string | null = null;
  /** 참가자·관전자 명부 (membership.ts) */
  private readonly m = members.createMembers();
  /** 방장이 나가 방을 닫는 중. 이후의 onLeave 는 정리하지 않는다 */
  private closing = false;
  /** 클라이언트 동기화 상태에 놓지 않는, AI 자리별 LLM 캐릭터 설정 (테스트가 이 이름으로 읽는다) */
  private readonly aiPersonas: lobby.AiRoster['personas'] = new Map();
  /** AI 자리 명부 = 위 설정 + 이름 번호 (lobby.ts) */
  private readonly ai: lobby.AiRoster = { personas: this.aiPersonas, counter: 0 };
  private session: GameSession | MysterySession | undefined;
  /** 머더 미스터리 방의 이야기. 마피아 방이면 null */
  private scenario: Scenario | null = null;
  /** 저장해 둔 판을 불러온 방: 원래 멤버가 모여 방장이 [재개]를 누를 때까지 들고 있다 (사용자 2026-12-08) */
  private resume: SavedGame | null = null;
  /** 저장한 판에서 시작한 방: 이어 한 판이 끝나 대기실로 돌아와도 원래 멤버만 들어온다 */
  private savedMembers: SavedSeat[] | null = null;
  private openSaveId = 0;
  /** [저장하고 나가기]로 이미 저장했다 (닫힐 때 두 번 저장하지 않게) */
  private savedOnClose = false;
  /** 이번 판의 사건 일지 번호. 저장에 실패했거나 아직 안 끝났으면 null */
  private replayId: number | null = null;
  /** 음성 방식: 자리별로 마지막에 알린 연결 상대 (voice.ts) */
  private readonly voice = new VoiceRoster();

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
    lobby.setRoles(st, roles);
    st.kind = 'mafia';
    st.aiAllowed = true;
    st.mode = mode;
    st.theme = theme;
    st.nightSec = nightSec as number;
    st.daySec = daySec as number;
    this.setState(st);
    this.syncMeta();
    this.registerMessages();
  }

  /** 머더 미스터리 방: 이야기. 정원은 이야기 인원 범위 안 */
  private createMystery(o: Record<string, unknown>, name: string, visibility: Visibility, capacity: number) {
    if (o.resumeId !== undefined) return this.createResume(o, name);
    const scenario = getScenario(o.scenarioId);
    // 머피아(범인 쪽 살인)는 없앴다 (사용자 2026-11-17 "범인이 유저를 죽이지는 못하게 하자"). 옛 클라이언트가 보내는 murder 는 무시한다
    const min = scenario ? scenario.players.min : 0;
    // 대화 방식 (사용자 2026-11-24). 없으면 일반 채팅
    const talkMode = parseTalkMode(o.talkMode);
    if (
      !talkMode ||
      !scenario ||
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
    st.talkMode = talkMode;
    st.aiAllowed = mysteryAiAllowed(scenario);
    this.setState(st);
    this.syncMeta();
    this.registerMessages();
  }

  /**
   * 저장한 판 불러오기 (사용자 2026-12-08 "불러오기로 멤버 다시 모이면 재개"). 그 판의 참가자만 열 수 있고, 원래 자리 id 를 그대로 깐다.
   * 원래 멤버만 들어오므로 비밀번호 없는 비공개 방. 방 목록에는 나오지 않는다
   */
  private createResume(o: Record<string, unknown>, name: string) {
    const profile = parseProfile(o);
    const id = typeof o.resumeId === 'number' && Number.isInteger(o.resumeId) && o.resumeId > 0 ? o.resumeId : 0;
    let saved: SavedGame | null = null;
    try {
      saved = profile && id ? getReplayStore().getSaved(id, { profileId: profile.profileId, accountCode: accountOf(o) }) : null;
    } catch (e) {
      console.error('resume: load failed', e);
    }
    const scenario = saved ? getScenario(saved.scenarioId) : null;
    const talkMode = saved ? parseTalkMode(saved.talkMode) : null;
    if (!saved || !scenario || !talkMode || saved.seats.length === 0) throw new ServerError(INVALID_OPTIONS, 'invalid_options');
    // 사람만 하는 이야기인데 AI 자리가 든 예전 판은 열지 않는다 (리뷰 2026-12-08)
    if (!mysteryAiAllowed(scenario) && saved.seats.some((s) => s.isAI)) throw new ServerError(INVALID_OPTIONS, 'invalid_options');
    // 이미 다른 멤버가 이 판을 열었으면 그 방으로 보낸다
    const open = MafiaRoom.openSaves.get(saved.id);
    if (open) throw new ServerError(INVALID_OPTIONS, `resume_open:${open}`);
    this.scenario = scenario;
    this.resume = saved;
    this.savedMembers = saved.seats.filter((s) => !s.isAI);
    const st = this.initState(name, 'private', saved.seats.length);
    st.kind = 'mystery';
    st.mode = 'mystery';
    st.theme = scenario.theme.id;
    st.scenarioId = scenario.id;
    st.story = scenario.title;
    st.minPlayers = saved.seats.length;
    st.maxPlayers = saved.seats.length;
    st.talkMode = talkMode;
    st.aiAllowed = mysteryAiAllowed(scenario);
    st.resumeId = saved.id;
    for (const s of saved.seats) {
      st.seats.push(new SeatSchema({ id: s.id, nickname: s.nickname, photo: s.photo, isAI: s.isAI, connected: s.isAI, personaName: s.personaName, personaPhoto: s.personaPhoto, aiName: s.aiName, aiPhoto: s.aiPhoto }));
    }
    // 새로 생기는 자리 id 가 원래 id 와 겹치지 않게
    this.m.joinCounter = Math.max(0, ...saved.seats.map((s) => Number(/^h(\d+)$/.exec(s.id)?.[1] ?? 0)));
    this.ai.counter = Math.max(0, ...saved.seats.map((s) => Number(/^ai(\d+)$/.exec(s.id)?.[1] ?? 0)));
    this.openSaveId = saved.id;
    MafiaRoom.openSaves.set(saved.id, st.code);
    this.setState(st);
    this.syncMeta();
    this.registerMessages();
  }

  /** 불러온 방에 들어오는 사람: 그 판의 참가자이고 아직 자리에 앉지 않았어야 한다. 관전은 없다 */
  private authResume(options: unknown): Auth {
    const profile = parseProfile(options);
    if (!profile) throw authError('invalid_profile');
    if ((options as { spectate?: unknown } | null)?.spectate === true) throw authError('not_member');
    const who: SaveOwner = { profileId: profile.profileId, accountCode: accountOf(options) };
    const seat = this.resumeSeat(who);
    if (!seat) throw authError('not_member');
    if (this.m.humans.has(seat.id)) throw authError('invalid_profile');
    return { ...profile, spectate: false };
  }

  /** 불러온 판에서 이 사람의 자리: 프로필이 같거나 로그인한 같은 계정. 아직 아무도 앉지 않은 자리를 먼저 */
  private resumeSeat(who: SaveOwner): SavedSeat | undefined {
    const mine = this.resume!.seats.filter((s) => ownsSeat(s, who));
    const free = (s: SavedSeat) => !this.m.humans.has(s.id);
    // 프로필이 맞는 자리가 먼저 (리뷰 2026-12-08). 지금은 한 계정이 두 자리에 앉을 수 없지만 그 규칙이 바뀌어도 자리가 뒤바뀌지 않게
    return mine.find((s) => s.profileId === who.profileId && free(s)) ?? mine.find(free) ?? mine[0];
  }

  /** 저장한 판에서 시작한 방의 대기실: 비밀번호가 없으므로 원래 멤버만 (관전 포함). 아니면 null = 보통 입장 검사 */
  private authAfterResume(options: unknown): null {
    if (!this.savedMembers) return null;
    const profile = parseProfile(options);
    const who: SaveOwner | null = profile ? { profileId: profile.profileId, accountCode: accountOf(options) } : null;
    if (who && !this.savedMembers.some((s) => ownsSeat(s, who))) throw authError('not_member');
    return null;
  }

  private setPassword(visibility: Visibility, password: unknown) {
    if (visibility !== 'private') return;
    if (!isValidPassword(password)) throw new ServerError(INVALID_OPTIONS, 'invalid_options');
    this.passwordHash = hashPassword(password);
  }

  /** 두 종류 방에 공통인 첫 상태 (방 코드 포함) */
  private initState(name: string, visibility: Visibility, capacity: number): MafiaState {
    MafiaRoom.live.add(this);
    const code = lobby.newRoomCode(MafiaRoom.liveCodes);
    this.maxMessagesPerSecond = 30;
    return lobby.initialState(name, visibility, capacity, code);
  }

  onDispose() {
    if (this.openSaveId && MafiaRoom.openSaves.get(this.openSaveId) === this.state?.code) MafiaRoom.openSaves.delete(this.openSaveId);
    // 끝나지 않은 머더 미스터리 판이 닫히면(멈춘 채 모두 나감·방장이 나감) 저장해 둔다 (사용자 2026-12-08 "둘 다": 방장 버튼 + 자동)
    if (!this.savedOnClose && this.session instanceof MysterySession && !this.session.ended) this.saveMystery();
    this.session?.dispose();
    MafiaRoom.live.delete(this);
    if (this.state) MafiaRoom.liveCodes.delete(this.state.code);
  }

  // ---- join / leave ----

  onAuth(_client: Client, options: unknown): Auth {
    const auth = this.resume && !this.session ? this.authResume(options) : this.authAfterResume(options) ?? members.authenticate(
      this.m,
      this.state,
      { started: !!this.session, passwordHash: this.passwordHash, inviteToken: this.inviteToken },
      options,
    );
    // 로그인했으면 계정 코드를 붙여 둔다 — 초대할 때 '내 코드·이미 이 방·게임 중'을 계정으로 판단 (사용자 2026-10-28 "계정에 묶어야지")
    const token = (options as { token?: unknown } | null)?.token;
    const account = typeof token === 'string' && token.length <= 200 ? accountForToken(token) : null;
    return account ? { ...auth, accountCode: account.code } : auth;
  }

  onJoin(client: Client, _options: unknown, auth?: Auth) {
    const profile = (client.auth ?? auth) as Auth;
    if (profile.spectate) return this.joinSpectator(client, profile);
    // 인증과 입장 사이에 게임이 시작될 수 있다. 엔진에 없는 자리가 생기지 않게 한 번 더 막는다
    if (this.session) throw authError('game_started');
    if (this.resume) return this.joinResume(client, profile);
    if (this.state.seats.length >= this.state.capacity) throw authError('room_full');
    const seatId = members.addHuman(this.m, this.state, client, { profileId: profile.profileId, accountCode: profile.accountCode, nickname: profile.nickname, photo: profile.photo ?? '' });
    if (!this.state.hostId) this.state.hostId = seatId;
    this.state.serverNow = Date.now();
    client.send('you', { seatId });
    this.refresh();
  }

  /** 불러온 방: 원래 자리에 앉힌다. 먼저 들어온 사람이 방장 */
  private joinResume(client: Client, profile: Auth) {
    const seat = this.resumeSeat({ profileId: profile.profileId, accountCode: profile.accountCode ?? null });
    const st = seat ? this.state.seats.find((s) => s.id === seat.id) : undefined;
    if (!seat || !st || this.m.humans.has(seat.id)) throw authError('invalid_profile');
    this.m.humans.set(seat.id, { seatId: seat.id, profileId: profile.profileId, accountCode: profile.accountCode, joinSeq: ++this.m.joinCounter });
    this.m.sessionToSeat.set(client.sessionId, seat.id);
    this.m.clientBySeat.set(seat.id, client);
    st.connected = true;
    if (!this.state.hostId || !this.m.humans.has(this.state.hostId)) this.state.hostId = seat.id;
    this.state.serverNow = Date.now();
    client.send('you', { seatId: seat.id });
    this.refresh();
  }

  private joinSpectator(client: Client, profile: Auth) {
    if (this.session) throw authError('game_started');
    if (this.m.spectators.size >= limits.spectatorMax) throw authError('spectators_full');
    members.addSpectator(this.m, this.state, client, { profileId: profile.profileId, accountCode: profile.accountCode, nickname: profile.nickname, photo: profile.photo ?? '' });
    this.state.serverNow = Date.now();
    client.send('you', { spectator: true });
    this.refresh();
  }

  onDrop(client: Client) {
    const specId = this.m.sessionToSpectator.get(client.sessionId);
    const seatId = specId ?? this.m.sessionToSeat.get(client.sessionId);
    if (!seatId) return;
    this.m.reconnecting.add(seatId);
    if (!specId) members.setConnected(this.state, seatId, false);
    if (!specId) this.syncVoice();
    if (!specId) this.syncPause();
    // lobby: a shorter window; when it runs out onLeave removes the seat as for any leave
    const wait = this.allowReconnection(client, this.session ? timers.reconnectSeconds : timers.lobbyReconnectSeconds);
    this.m.reconnectWaits.set(seatId, wait);
    wait.catch(() => {});
  }

  onReconnect(client: Client) {
    const specId = this.m.sessionToSpectator.get(client.sessionId);
    if (specId) {
      this.m.reconnecting.delete(specId);
      this.m.reconnectWaits.delete(specId);
      this.m.clientBySpectator.set(specId, client);
      this.state.serverNow = Date.now();
      client.send('you', { spectator: true });
      if (this.session) client.send(this.session.viewChannel, this.session.publicView());
      return;
    }
    const seatId = this.m.sessionToSeat.get(client.sessionId);
    if (!seatId) return;
    this.m.reconnecting.delete(seatId);
    this.m.reconnectWaits.delete(seatId);
    this.m.clientBySeat.set(seatId, client);
    members.setConnected(this.state, seatId, true);
    this.state.serverNow = Date.now();
    this.fixHost();
    this.syncPause();
    client.send('you', { seatId });
    this.syncVoice(seatId);
    if (this.session) {
      client.send(this.session.viewChannel, this.session.view(seatId));
      if (this.session instanceof GameSession) client.send('privateChats', this.session.chatsFor(seatId));
      if (this.replayId !== null) client.send('replay', { id: this.replayId });
    }
  }

  onLeave(client: Client) {
    if (this.closing) return;
    const specId = this.m.sessionToSpectator.get(client.sessionId);
    if (specId) {
      this.m.reconnecting.delete(specId);
      this.m.reconnectWaits.delete(specId);
      members.removeSpectator(this.m, this.state, client.sessionId, specId);
      this.refresh();
      return;
    }
    const seatId = this.m.sessionToSeat.get(client.sessionId);
    if (!seatId) return; // kicked earlier, already cleaned up
    // 방장이 스스로 나가면 방을 닫고 모두 내보낸다 (사용자 2026-10-21).
    // 연결이 끊겨 재접속 시간이 지난 경우는, 사람이 남아 있으면 방을 두고 방장을 넘긴다 (사용자 2026-12-08 "방장 연결 없어도 사람 유저가 있으면 방이 유지가 되야해")
    const dropped = this.m.reconnecting.has(seatId);
    if (seatId === this.state.hostId && !(dropped && this.otherHumanAround(seatId))) return this.closeByHost();
    this.m.sessionToSeat.delete(client.sessionId);
    this.m.reconnecting.delete(seatId);
    this.m.reconnectWaits.delete(seatId);
    this.m.clientBySeat.delete(seatId);
    if (this.session) {
      members.setConnected(this.state, seatId, false); // seat stays; its turns follow the timeouts
      this.syncPause();
    } else if (this.resume) {
      // 불러온 방: 자리는 그 사람 몫으로 남긴다. 다시 들어오면 같은 자리에
      members.setConnected(this.state, seatId, false);
      this.m.humans.delete(seatId);
    } else {
      members.removeSeat(this.state, seatId);
      this.m.humans.delete(seatId);
    }
    this.fixHost();
    this.refresh();
  }

  // ---- messages ----

  /** 관전자는 어떤 요청도 보낼 수 없다 (사용자 2026-10-20: 채팅·조작 전부 거절). 예외: 대기실 채팅·빈자리 들어가기 (2026-10-21) */
  private onMember(type: string, fn: (client: Client, msg: unknown) => void) {
    this.onMessage(type, (client, msg) => {
      if (this.m.sessionToSpectator.has(client.sessionId)) return this.sendError(client, 'spectator');
      fn(client, msg);
    });
  }

  private registerMessages() {
    // 대기실 채팅은 관전자도 친다 (사용자 2026-10-21 "관전자도 대기실에서 채팅 칠 수 있게 해줘")
    this.onMessage('chat', (client, msg) => this.onChat(client, msg));
    this.onMember('setAiSeats', (client, msg) =>
      this.reply(client, this.inLobbyAsHost(client, () => (this.state.aiAllowed ? lobby.setAiSeats(this.state, this.ai, this.m.humans.size, msg) : { ok: false, code: 'humans_only' }), true)));
    this.onMember('removeAi', (client, msg) =>
      this.reply(client, this.inLobbyAsHost(client, () => lobby.removeAi(this.state, this.ai, msg), true)));
    this.onMember('aiPersona', (client, msg) =>
      this.reply(client, this.inLobbyAsHost(client, () => lobby.setAiPersona(this.state, this.ai, msg))));
    this.onMember('setTimes', (client, msg) =>
      this.reply(client, this.inLobbyAsHost(client, () => lobby.setTimes(this.state, !!this.scenario, msg))));
    this.onMember('setRoom', (client, msg) => this.reply(client, this.inLobbyAsHost(client, () => this.setRoom(msg), true)));
    this.onMember('kick', (client, msg) => this.reply(client, this.inLobbyAsHost(client, () => this.kick(client, msg), true)));
    this.onMember('spectate', (client) =>
      this.reply(client, this.resume ? { ok: false, code: 'resume_locked' } : this.refreshIfOk(members.moveToSpectators(this.m, this.state, client, !!this.session))));
    // 멈춘 판을 저장하고 방을 닫는다 (방장만, 사용자 2026-12-08)
    this.onMember('saveGame', (client) => this.reply(client, this.saveAndClose(client)));
    // 관전자가 보낼 수 있는 유일한 요청: 빈자리로 들어가기
    this.onMessage('takeSeat', (client) =>
      this.reply(client, this.refreshIfOk(members.takeSeat(this.m, this.state, client, !!this.session))));
    this.onMember('start', (client) => this.reply(client, this.startGame(client)));
    this.onMember('invite', (client, msg) => this.reply(client, this.invite(client, msg)));
    this.onMember('persona', (client, msg) => this.reply(client, this.setPersona(client, msg)));
    this.onMember('backToLobby', (client) => this.reply(client, this.backToLobby(client)));
    // 음성 방식의 연결 신호 중계 (사용자 2026-11-24). 지금 연결 상대가 아닌 사람에게 가는 신호는 버린다
    this.onMember('rtcSignal', (client, msg) => this.relaySignal(client, msg));
    this.onMember('getInviteToken', (client) => {
      if (!this.m.sessionToSeat.has(client.sessionId)) return this.sendError(client, 'not_member');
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
    const specId = this.m.sessionToSpectator.get(client.sessionId);
    const spec = specId ? this.state.spectators.find((x) => x.id === specId) : undefined;
    const seat = spec ?? members.seatOf(this.m, this.state, client);
    if (!seat) return this.sendError(client, 'not_member');
    if (this.session) return this.sendError(client, specId ? 'spectator' : 'game_started');
    this.reply(client, lobby.postLobbyChat(this.state, this.m.lastChatAt, seat, msg));
  }

  /** 대기실 설정은 방장만, 게임 전에만. refresh = 성공하면 방 목록·상태를 다시 맞춘다 */
  private inLobbyAsHost(client: Client, fn: () => Outcome, refresh = false): Outcome {
    const denied = members.requireHost(this.m, this.state, client);
    if (denied) return denied;
    if (this.session) return { ok: false, code: 'game_started' };
    // 불러온 방은 자리·설정을 저장한 그대로 둔다
    if (this.resume) return { ok: false, code: 'resume_locked' };
    const outcome = fn();
    return refresh ? this.refreshIfOk(outcome) : outcome;
  }

  private refreshIfOk(outcome: Outcome): Outcome {
    if (outcome.ok) this.refresh();
    return outcome;
  }

  private setRoom(msg: unknown): Outcome {
    // 대화 방식은 머더 미스터리만, 게임 전에만 (사용자 2026-11-24). 게임 중 거절은 inLobbyAsHost 가 한다
    const talk = talkModeChange(!!this.scenario, msg);
    if (!talk.ok) return talk;
    if (talk.rest) {
      const r = lobby.setRoom(this.state, { mystery: !!this.scenario, passwordHash: this.passwordHash }, msg);
      if (!r.ok) return r;
      this.passwordHash = r.passwordHash;
    }
    if (talk.mode) this.state.talkMode = talk.mode;
    return { ok: true };
  }

  /** 음성 방식: 보낸 사람과 받는 사람이 지금 서로 들리는 사이일 때만 연결 신호를 넘긴다 (조사 중 다른 장소면 버림) */
  private relaySignal(client: Client, msg: unknown) {
    const from = this.m.sessionToSeat.get(client.sessionId);
    if (!from) return this.sendError(client, 'not_member');
    const signal = parseSignal(msg);
    if (!signal) return this.sendError(client, 'invalid_payload');
    const session = this.session instanceof MysterySession ? this.session : undefined;
    if (!voicePeers(this.state, session, from).includes(signal.to)) return;
    this.m.clientBySeat.get(signal.to)?.send('rtcSignal', { from, kind: signal.kind, data: signal.data });
  }

  /** 연결 상대가 바뀐 사람에게만 'voicePeers' 를 보낸다. force = 그 자리에는 바뀌지 않았어도 다시 보낸다 (재접속) */
  private syncVoice(force?: string) {
    const session = this.session instanceof MysterySession ? this.session : undefined;
    this.voice.sync(
      this.m.clientBySeat.keys(),
      (id) => voicePeers(this.state, session, id),
      (id, peers) => this.m.clientBySeat.get(id)?.send('voicePeers', { peers }),
      force,
    );
  }

  private kick(client: Client, msg: unknown): Outcome {
    const outcome = members.kick(this.m, this.state, this.m.sessionToSeat.get(client.sessionId), msg);
    if (!outcome.ok) return outcome;
    // the old invite link must not let a kicked player back in under a new profile
    if (this.inviteToken) {
      this.inviteToken = randomBytes(16).toString('hex');
      for (const c of this.m.clientBySeat.values()) c.send('inviteToken', { token: this.inviteToken });
    }
    return outcome;
  }

  private startGame(client: Client): Outcome {
    const denied = members.requireHost(this.m, this.state, client);
    if (denied) return denied;
    if (this.session) return { ok: false, code: 'game_started' };
    if (this.resume) return this.resumeGame();
    const total = this.state.seats.length;
    const min = this.state.minPlayers;
    if (total < min || total > this.state.capacity) return { ok: false, code: 'not_enough_players' };
    const created = this.scenario
      ? createMysterySession(this.state, this.scenario, {
          publish: () => this.publishViews(),
          notify: (seatId, code) => {
            const c = this.m.clientBySeat.get(seatId);
            if (c) this.sendError(c, code);
          },
        })
      : createMafiaSession(this.state, this.ai.personas, {
          publish: () => this.publishViews(),
          deliverChat: (channel, recipients, line) => {
            for (const id of recipients) this.m.clientBySeat.get(id)?.send(channel === 'mafia' ? 'mafiaChat' : 'deadChat', line);
          },
          ended: () => this.saveReplay(),
        });
    if (!created.ok) return created;
    this.session = created.session;
    this.refresh();
    this.session.start();
    // 대기실에서 재접속을 기다리던 사람이 있으면 시작하자마자 멈춘다
    this.syncPause();
    return { ok: true };
  }

  /** 불러온 판 재개: 원래 사람 멤버가 모두 와 있어야 한다. 저장본은 재개하면 지운다(다시 멈추면 새로 저장) */
  private resumeGame(): Outcome {
    const saved = this.resume!;
    if (this.state.seats.some((s) => !s.isAI && !s.connected)) return { ok: false, code: 'not_all_back' };
    const created = createMysterySession(
      this.state,
      this.scenario!,
      {
        publish: () => this.publishViews(),
        notify: (seatId, code) => {
          const c = this.m.clientBySeat.get(seatId);
          if (c) this.sendError(c, code);
        },
      },
      saved.game as SavedMystery,
    );
    if (!created.ok) return created;
    this.resume = null;
    this.state.resumeId = 0;
    this.session = created.session;
    this.refresh();
    this.session.start();
    try {
      getReplayStore().deleteSaved(saved.id);
    } catch (e) {
      console.error('resume: delete failed', e);
    }
    return { ok: true };
  }

  /** 지금 판을 저장한다. 끝났거나 저장할 판이 없으면 null. 게임 중 나간 사람도 명부(humans)에 남아 있어 자리 주인을 적을 수 있다 */
  private saveMystery(): number | null {
    const session = this.session;
    if (!(session instanceof MysterySession) || !this.scenario) return null;
    const game = session.save();
    if (!game) return null;
    const seats: SavedSeat[] = this.state.seats.map((s) => ({
      id: s.id,
      nickname: s.nickname,
      photo: s.photo,
      isAI: s.isAI,
      personaName: s.personaName,
      personaPhoto: s.personaPhoto,
      aiName: s.aiName,
      aiPhoto: s.aiPhoto,
      profileId: s.isAI ? null : (this.m.humans.get(s.id)?.profileId ?? null),
      accountCode: s.isAI ? null : (this.m.humans.get(s.id)?.accountCode ?? null),
    }));
    try {
      return getReplayStore().saveGame({
        savedAt: Date.now(),
        scenarioId: this.scenario.id,
        story: this.scenario.title,
        talkMode: this.state.talkMode,
        phase: game.casting ? 'casting' : (game.state?.phase ?? ''),
        round: game.state?.round ?? 0,
        seats,
        game,
      });
    } catch (e) {
      console.error('mystery: save failed', e);
      return null;
    }
  }

  /** [저장하고 나가기]: 멈춘 판만, 방장만. 저장하면 모두에게 알리고 방을 닫는다 */
  private saveAndClose(client: Client): Outcome {
    const denied = members.requireHost(this.m, this.state, client);
    if (denied) return denied;
    if (!(this.session instanceof MysterySession)) return { ok: false, code: 'not_in_game' };
    if (!this.session.isPaused) return { ok: false, code: 'wrong_phase' };
    const id = this.saveMystery();
    if (id === null) return { ok: false, code: 'save_failed' };
    this.savedOnClose = true;
    this.closeAll('saved');
    return { ok: true };
  }

  /**
   * 마피아 직업 확인 때 내 자리의 이번 판 페르소나: 이름·사진만 모두에게 (사용자 2026-10-24 "공개로 바꿈" — 2026-10-19 "본인만 보는 캐릭터"를 뒤집음).
   * 머더 미스터리는 페르소나 선택을 없앴다 (사용자 2026-11-17)
   */
  private setPersona(client: Client, msg: unknown): Outcome {
    const seat = members.seatOf(this.m, this.state, client);
    if (!seat || !this.session) return { ok: false, code: 'not_in_game' };
    if (this.session instanceof MysterySession) return { ok: false, code: 'wrong_mode' };
    if (this.session.snapshot.phase !== 'role_reveal' || this.session.inLineup) return { ok: false, code: 'wrong_phase' };
    const persona = parsePersona(msg);
    if (persona === undefined) return { ok: false, code: 'invalid_payload' };
    seat.personaName = persona?.name ?? '';
    seat.personaPhoto = persona?.photo ?? '';
    // 보기의 이름도 바꿔 사회자 줄·투표·AI 가 모두 페르소나 이름으로 부른다
    this.session.rename(seat.id, persona?.name ?? seat.nickname);
    this.publishViews();
    return { ok: true };
  }

  /** 이 계정 코드의 사람이 어느 방에서든 게임 중(참가·관전, 대기실 다음 단계)인가 */
  private static inGame(code: string): boolean {
    for (const r of MafiaRoom.live) {
      if (!r.session) continue;
      for (const x of [...r.m.humans.values(), ...r.m.spectators.values()]) if (x.accountCode === code) return true;
    }
    return false;
  }

  /**
   * 빈자리 [코드 추가]: 방장이 프로필 카드 코드로 사람을 부른다 (사용자 2026-10-28 "코드 입력하고 추가하기 버튼을 누르면 해당 코드의 사람을 초대하는데
   * 초대받은 사람이 게임을 플레이 중이라면 초대 이벤트팝업이 안뜨고"). 대기실에서 방장만, 1분에 limits.invitesPerMinute 번.
   * 없는 코드·접속하지 않은 사람·게임 중인 사람은 모두 같은 'invite_unavailable' — 코드로 누가 접속했는지·뭘 하는지 캐 볼 수 없게 (Claude 판단)
   */
  private invite(client: Client, msg: unknown): Outcome {
    const denied = members.requireHost(this.m, this.state, client);
    if (denied) return denied;
    if (this.session) return { ok: false, code: 'game_started' };
    const code = normalizeUserCode((msg as { code?: unknown } | undefined)?.code);
    if (!code) return { ok: false, code: 'invite_bad_code' };
    const now = Date.now();
    const recent = (this.inviteTimes.get(client.sessionId) ?? []).filter((t) => now - t < 60_000);
    if (recent.length >= limits.invitesPerMinute) return { ok: false, code: 'rate_limited' };
    this.inviteTimes.set(client.sessionId, [...recent, now]);
    const hostSeat = this.m.sessionToSeat.get(client.sessionId)!;
    // 게스트 방장도 보낼 수 있다(받기만 로그인 필요). 그때는 '내 코드'가 없다
    if (this.m.humans.get(hostSeat)?.accountCode === code) return { ok: false, code: 'invite_self' };
    if ([...this.m.humans.values(), ...this.m.spectators.values()].some((x) => x.accountCode === code)) return { ok: false, code: 'invite_here' };
    if (MafiaRoom.inGame(code) || !presence.isOnline(code)) return { ok: false, code: 'invite_unavailable' };
    // 수락하면 방으로만 이동한다(자리를 잡아 두지 않음, 사용자 "방으로만 이동"). 비공개 방은 초대 링크 토큰을 붙인다
    let path = `/r/${this.state.code}`;
    if (this.state.visibility === 'private') path += `?invite=${(this.inviteToken ??= randomBytes(16).toString('hex'))}`;
    const hostName = this.state.seats.find((x) => x.id === hostSeat)?.nickname ?? '';
    presence.deliver(code, { id: randomBytes(8).toString('hex'), roomName: this.state.name, hostName, path, expiresAt: now + limits.inviteTtlMs });
    client.send('inviteSent', {});
    return { ok: true };
  }

  private backToLobby(client: Client): Outcome {
    const denied = members.requireHost(this.m, this.state, client);
    if (denied) return denied;
    if (!this.session || !this.session.ended) return { ok: false, code: 'game_not_ended' };
    // 머더 미스터리는 지목 답 채점이 끝난 뒤에만 (채점 결과가 버려지지 않게)
    if (this.session instanceof MysterySession && !this.session.graded) return { ok: false, code: 'grading' };
    this.session.dispose();
    this.session = undefined;
    this.replayId = null;
    members.dropAbsentHumans(this.m, this.state);
    resetToLobby(this.state);
    this.fixHost();
    this.refresh();
    return { ok: true };
  }

  /** 끝난 판을 사건 일지에 저장하고 접속 중인 사람에게 번호를 알린다. 실패해도 방은 계속 돈다. */
  private saveReplay() {
    const session = this.session;
    if (!(session instanceof GameSession)) return;
    saveReplay(session, this.m.humans.values(), this.state, (id) => {
      this.replayId = id;
      for (const client of this.m.clientBySeat.values()) client.send('replay', { id });
    });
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
    // 마지막 토론의 [다음 라운드]·[결론 내리기]는 방장만 (사용자 2026-11-19)
    if ((action.type === 'addRound' || action.type === 'conclude') && this.m.sessionToSeat.get(client.sessionId) !== this.state.hostId) {
      return this.sendError(client, 'not_host');
    }
    this.reply(client, this.withMystery(client, (s, id) => s.act(id, action)));
  }

  // ---- helpers ----

  private withMystery(client: Client, fn: (s: MysterySession, seatId: string) => Outcome): Outcome {
    const seatId = this.m.sessionToSeat.get(client.sessionId);
    if (!seatId || !this.session) return { ok: false, code: 'not_in_game' };
    if (!(this.session instanceof MysterySession)) return { ok: false, code: 'wrong_mode' };
    return fn(this.session, seatId);
  }

  private withSeat(client: Client, fn: (s: GameSession, seatId: string) => Outcome): Outcome {
    const seatId = this.m.sessionToSeat.get(client.sessionId);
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

  /** 남은 사람·관전자에게 닫힌 이유를 알리고 내보낸 뒤 방을 없앤다. 목록에서도 바로 빠진다 */
  private closeByHost() {
    this.closeAll('host_left');
  }

  private closeAll(reason: 'host_left' | 'saved') {
    this.closing = true;
    void this.lock();
    for (const c of this.clients) {
      c.send('closed', { reason });
      c.leave(4004, reason);
    }
    void this.disconnect();
  }

  /** 머더 미스터리는 사람 자리 하나라도 연결이 끊겨 있으면 판을 멈춘다 (사용자 2026-12-08 "한 명이 나가면 게임 진행이 멈춰야함") */
  private syncPause() {
    if (!(this.session instanceof MysterySession)) return;
    this.session.setPaused(this.state.seats.some((s) => !s.isAI && !s.connected));
  }

  /** 이 자리 말고 접속 중이거나 재접속을 기다리는 사람이 있는지 */
  private otherHumanAround(seatId: string) {
    return [...this.m.humans.keys()].some((id) => id !== seatId && (this.m.clientBySeat.has(id) || this.m.reconnecting.has(id)));
  }

  /** 방장이 더는 유효하지 않으면 가장 먼저 들어온 사람에게 넘긴다 (membership.nextHost) */
  private fixHost() {
    const next = members.nextHost(this.m, this.state.hostId);
    if (next === null) return;
    this.state.hostId = next;
    // 방 목록의 방장 이름도 바꾼다
    this.syncMeta();
  }

  private publishViews() {
    const session = this.session;
    if (!session) return;
    const ch = session.viewChannel;
    for (const [seatId, client] of this.m.clientBySeat) client.send(ch, session.view(seatId));
    this.syncVoice();
    if (this.m.clientBySpectator.size === 0) return;
    const pub = session.publicView(); // 관전자 모두 같은 공개 view
    for (const client of this.m.clientBySpectator.values()) client.send(ch, pub);
  }

  private refresh() {
    const total = this.state.seats.length;
    // 불러온 방은 자리가 다 깔려 있어도 원래 멤버를 기다리는 중
    const status: RoomStatus = this.session ? 'playing' : this.resume ? 'waiting' : total >= this.state.capacity ? 'full' : 'waiting';
    this.state.status = status;
    this.syncMeta();
    this.syncVoice();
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
      // 저장한 판에서 시작한 방은 끝난 뒤에도 목록에 내지 않는다
      resume: this.savedMembers !== null,
      host: s.seats.find((x) => x.id === s.hostId)?.nickname ?? '',
    };
    this.setMetadata(meta).catch(() => {});
  }
}

/** 입장·생성 옵션의 로그인 토큰을 계정 코드로. 로그인하지 않았거나 세션이 끝났으면 null */
function accountOf(options: unknown): string | null {
  const token = (options as { token?: unknown } | null)?.token;
  return typeof token === 'string' && token.length <= 200 ? (accountForToken(token)?.code ?? null) : null;
}

/**
 * 머더 미스터리는 사람만 한다 (사용자 2026-10-20 "사람만", 2026-12-08 "ai 플레이어로 안 넣기로 했잖아").
 * 테스트 이야기(test: true)와, 혼자 시험해 보려고 서버를 MYSTERY_AI=1 로 띄운 경우만 AI 자리를 연다
 */
function mysteryAiAllowed(scenario: Scenario): boolean {
  return scenario.test === true || process.env.MYSTERY_AI === '1';
}
