import { randomBytes, randomInt } from 'node:crypto';
import { Room, ServerError, type Client } from '@colyseus/core';
import type { GameConfig, GameMode } from '@mafia/engine';
import { createStubBot, type Bot } from '../ai/stubBot.js';
import { AI_NAMES, AI_NAMES_FALLBACK, DEFAULT_THEME, limits, timers } from '../config.js';
import { GameSession, type ClientGameAction, type Outcome } from '../game/GameSession.js';
import { cleanText, hashPassword, isValidPassword, parseProfile, verifyPassword, type Profile } from '../profile.js';
import {
  AUTH_ERROR_NUMBER,
  GAME_MESSAGES,
  type AuthErrorCode,
  type ErrorMessage,
  type RoomListing,
  type RoomStatus,
  type Visibility,
} from '../protocol.js';
import { ChatLineSchema, MafiaState, SeatSchema } from '../state.js';

export const ROOM_NAME = 'mafia';
const INVALID_OPTIONS = 4002;
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ';

interface Human {
  seatId: string;
  profileId: string;
  joinSeq: number;
}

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
  private readonly reconnecting = new Set<string>();
  private readonly reconnectWaits = new Map<string, { reject: Function }>(); // seatId -> pending allowReconnection
  private readonly lastChatAt = new Map<string, number>();
  private joinCounter = 0;
  private aiCounter = 0;
  private session: GameSession | undefined;

  onCreate(options: unknown) {
    const o = (options ?? {}) as Record<string, unknown>;
    const name = typeof o.name === 'string' ? o.name.trim() : '';
    const visibility: Visibility | null = o.visibility === 'private' ? 'private' : o.visibility === 'public' ? 'public' : null;
    const mode: GameMode | null = o.mode === 'basic' ? 'basic' : o.mode === 'classic' ? 'classic' : null;
    const capacity = o.capacity;
    const theme = typeof o.theme === 'string' && o.theme.length > 0 && o.theme.length <= 40 ? o.theme : DEFAULT_THEME;
    if (
      [...name].length < 1 || [...name].length > 30 || !visibility || !mode ||
      typeof capacity !== 'number' || !Number.isInteger(capacity) ||
      capacity < limits.capacityMin || capacity > limits.capacityMax
    ) {
      throw new ServerError(INVALID_OPTIONS, 'invalid_options');
    }
    if (visibility === 'private') {
      if (!isValidPassword(o.password)) throw new ServerError(INVALID_OPTIONS, 'invalid_options');
      this.passwordHash = hashPassword(o.password);
    }

    let code: string;
    do {
      code = Array.from({ length: 4 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('');
    } while (MafiaRoom.liveCodes.has(code));
    MafiaRoom.liveCodes.add(code);

    this.maxMessagesPerSecond = 30;
    const st = new MafiaState();
    st.name = name;
    st.visibility = visibility;
    st.mode = mode;
    st.theme = theme;
    st.capacity = capacity;
    st.code = code;
    st.status = 'waiting';
    st.hostId = '';
    st.phase = '';
    st.day = 0;
    st.deadline = 0;
    st.serverNow = Date.now();
    st.gameResult = '';
    this.setState(st);
    this.syncMeta();

    this.registerMessages();
  }

  onDispose() {
    this.session?.dispose();
    if (this.state) MafiaRoom.liveCodes.delete(this.state.code);
  }

  // ---- join / leave ----

  onAuth(_client: Client, options: unknown): Profile {
    const profile = parseProfile(options);
    if (!profile) throw authError('invalid_profile');
    if (this.banned.has(profile.profileId)) throw authError('kicked');
    if (this.session) throw authError('game_started');
    if (this.totalSeats() >= this.state.capacity) throw authError('room_full');
    const dup = [...this.humans.values()].some((h) => h.profileId === profile.profileId);
    if (dup) throw authError('invalid_profile');
    if (this.passwordHash) {
      const o = (options ?? {}) as Record<string, unknown>;
      const viaInvite = typeof o.inviteToken === 'string' && this.inviteToken !== null && o.inviteToken === this.inviteToken;
      if (!viaInvite) {
        // No retry limit (user decision 2026-10-19): rooms close to joins once the game starts.
        if (!verifyPassword(o.password, this.passwordHash)) throw authError('wrong_password');
      }
    }
    return profile;
  }

  onJoin(client: Client, _options: unknown, auth?: Profile) {
    const profile = (client.auth ?? auth) as Profile;
    if (this.totalSeats() >= this.state.capacity) throw authError('room_full');
    const seatId = `h${++this.joinCounter}`;
    this.humans.set(seatId, { seatId, profileId: profile.profileId, joinSeq: this.joinCounter });
    this.sessionToSeat.set(client.sessionId, seatId);
    this.clientBySeat.set(seatId, client);
    this.state.seats.push(
      new SeatSchema({ id: seatId, nickname: profile.nickname, photo: profile.photo ?? '', isAI: false, connected: true }),
    );
    if (!this.state.hostId) this.state.hostId = seatId;
    this.state.serverNow = Date.now();
    client.send('you', { seatId });
    this.refresh();
  }

  onDrop(client: Client) {
    const seatId = this.sessionToSeat.get(client.sessionId);
    if (!seatId) return;
    this.reconnecting.add(seatId);
    this.setConnected(seatId, false);
    // lobby: a shorter window; when it runs out onLeave removes the seat as for any leave
    const wait = this.allowReconnection(client, this.session ? timers.reconnectSeconds : timers.lobbyReconnectSeconds);
    this.reconnectWaits.set(seatId, wait);
    wait.catch(() => {});
  }

  onReconnect(client: Client) {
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
      client.send('view', this.session.view(seatId));
      client.send('privateChats', this.session.chatsFor(seatId));
    }
  }

  onLeave(client: Client) {
    const seatId = this.sessionToSeat.get(client.sessionId);
    if (!seatId) return; // kicked earlier, already cleaned up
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

  private registerMessages() {
    this.onMessage('chat', (client, msg) => this.onChat(client, msg));
    this.onMessage('setAiSeats', (client, msg) => this.reply(client, this.setAiSeats(client, msg)));
    this.onMessage('kick', (client, msg) => this.reply(client, this.kick(client, msg)));
    this.onMessage('start', (client) => this.reply(client, this.startGame(client)));
    this.onMessage('backToLobby', (client) => this.reply(client, this.backToLobby(client)));
    this.onMessage('getInviteToken', (client) => {
      if (!this.sessionToSeat.has(client.sessionId)) return this.sendError(client, 'not_member');
      this.inviteToken ??= randomBytes(16).toString('hex');
      client.send('inviteToken', { token: this.inviteToken });
    });
    this.onMessage('mafiaChat', (client, msg) =>
      this.reply(client, this.withSeat(client, (s, id) => s.mafiaSay(id, (msg as { text?: unknown } | undefined)?.text))));
    this.onMessage('deadChat', (client, msg) =>
      this.reply(client, this.withSeat(client, (s, id) => s.deadSay(id, (msg as { text?: unknown } | undefined)?.text))));
    for (const type of GAME_MESSAGES) {
      this.onMessage(type, (client, msg) => this.onGameMessage(client, type, msg));
    }
    // Anything else (skipTurn, resolveNight, resolveVote, startDiscussion, timeout, ...) is refused.
    this.onMessage('*', (client) => this.sendError(client, 'unknown_message'));
  }

  private onChat(client: Client, msg: unknown) {
    const seat = this.seatOf(client);
    if (!seat) return this.sendError(client, 'not_member');
    if (this.session) return this.sendError(client, 'game_started');
    const text = cleanText((msg as { text?: unknown } | undefined)?.text);
    if (!text) return this.sendError(client, 'invalid_text');
    const now = Date.now();
    if (now - (this.lastChatAt.get(seat.id) ?? 0) < limits.chatIntervalMs) return this.sendError(client, 'rate_limited');
    this.lastChatAt.set(seat.id, now);
    this.state.chat.push(new ChatLineSchema({ seatId: seat.id, nickname: seat.nickname, text, at: now }));
    while (this.state.chat.length > limits.lobbyChatKeep) this.state.chat.shift();
  }

  private setAiSeats(client: Client, msg: unknown): Outcome {
    const denied = this.requireHost(client);
    if (denied) return denied;
    if (this.session) return { ok: false, code: 'game_started' };
    const n = typeof msg === 'number' ? msg : (msg as { count?: unknown } | undefined)?.count;
    const humans = this.humans.size;
    if (typeof n !== 'number' || !Number.isInteger(n) || n < 0 || humans + n > this.state.capacity) {
      return { ok: false, code: 'invalid_count' };
    }
    let current = this.state.seats.filter((s) => s.isAI).length;
    while (current > n) {
      for (let i = this.state.seats.length - 1; i >= 0; i--) {
        if (this.state.seats[i]!.isAI) {
          this.state.seats.splice(i, 1);
          break;
        }
      }
      current--;
    }
    while (current < n) {
      this.state.seats.push(
        new SeatSchema({ id: `ai${++this.aiCounter}`, nickname: this.pickAiName(), photo: '', isAI: true, connected: true }),
      );
      current++;
    }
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
    if (total < limits.capacityMin || total > this.state.capacity) return { ok: false, code: 'not_enough_players' };

    const bots = new Map<string, Bot>();
    const names = new Map<string, string>();
    const config: GameConfig = {
      mode: this.state.mode as GameMode,
      seed: randomInt(0, 2 ** 32),
      players: this.state.seats.map((s) => {
        names.set(s.id, s.nickname);
        if (s.isAI) bots.set(s.id, createStubBot());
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
        },
        timers,
        bots,
        names,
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
    this.fixHost();
    this.refresh();
    return { ok: true };
  }

  private onGameMessage(client: Client, type: (typeof GAME_MESSAGES)[number], msg: unknown) {
    const action = parseGameAction(type, msg);
    if (!action) return this.sendError(client, 'invalid_payload');
    this.reply(client, this.withSeat(client, (s, id) => s.act(id, action)));
  }

  // ---- helpers ----

  private withSeat(client: Client, fn: (s: GameSession, seatId: string) => Outcome): Outcome {
    const seatId = this.sessionToSeat.get(client.sessionId);
    if (!seatId || !this.session) return { ok: false, code: 'not_in_game' };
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
    const used = new Set(this.state.seats.map((s) => s.nickname));
    const free = pool.filter((n) => !used.has(n));
    if (free.length > 0) return free[randomInt(free.length)]!;
    return `${pool[randomInt(pool.length)]!}${this.aiCounter}`;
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
  }

  private publishViews() {
    if (!this.session) return;
    for (const [seatId, client] of this.clientBySeat) client.send('view', this.session.view(seatId));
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
      mode: s.mode as GameMode,
      theme: s.theme,
      players: s.seats.length,
      capacity: s.capacity,
      status: s.status as RoomStatus,
    };
    this.setMetadata(meta).catch(() => {});
  }
}

function parseGameAction(type: (typeof GAME_MESSAGES)[number], msg: unknown): ClientGameAction | null {
  const o = (msg && typeof msg === 'object' ? msg : {}) as Record<string, unknown>;
  switch (type) {
    case 'ready':
      return { type };
    case 'mafiaTarget':
    case 'doctorProtect':
    case 'policeInvestigate':
      return typeof o.targetId === 'string' ? { type, targetId: o.targetId } : null;
    case 'speak':
      return typeof o.text === 'string' ? { type, text: o.text } : null;
    case 'castVote':
      if (o.targetId === undefined || o.targetId === null) return { type, targetId: null };
      return typeof o.targetId === 'string' ? { type, targetId: o.targetId } : null;
  }
}
