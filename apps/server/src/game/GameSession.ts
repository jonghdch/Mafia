import {
  applyAction,
  createGame,
  getPlayerView,
  type Action,
  type GameConfig,
  type GameState,
  type PlayerView,
} from '@mafia/engine';
import type { Bot, BotAction } from '../ai/stubBot.js';
import type { timers as TimerConfig } from '../config.js';
import type { PrivateChatLine } from '../protocol.js';
import { limits } from '../config.js';
import { cleanText } from '../profile.js';

export type ClientGameAction =
  | { type: 'ready' }
  | { type: 'mafiaTarget'; targetId: string }
  | { type: 'doctorProtect'; targetId: string }
  | { type: 'policeInvestigate'; targetId: string }
  | { type: 'speak'; text: string }
  | { type: 'castVote'; targetId: string | null };

export type Outcome = { ok: true } | { ok: false; code: string };

export interface SessionHooks {
  /** state changed: send every connected human their own view */
  publish(state: GameState): void;
  /** phase/day/deadline for the synced room state (`deadline` = epoch ms, 0 when none; `serverNow` = clock the deadline was set from) */
  progress(p: { phase: string; day: number; deadline: number; serverNow: number; result: string }): void;
  /** targeted delivery of a private chat line */
  deliverChat(channel: 'mafia' | 'dead', recipients: string[], line: PrivateChatLine): void;
}

/**
 * Owns the engine state and every server-driven transition. The room only forwards
 * validated client intents (`act`, chats) here. Phase-driving engine actions
 * (`timeout`, `resolveNight`, `startDiscussion`, `skipTurn`, `resolveVote`) exist
 * only in this class.
 */
export class GameSession {
  private state: GameState;
  private stepKey = '';
  private phaseTimer: NodeJS.Timeout | undefined;
  private aiTimers = new Set<NodeJS.Timeout>();
  private mafiaChatUsed = new Set<string>();
  private disposed = false;
  /** `seq` counts every mafia line ever sent, so a death can be placed between lines even after trimming. */
  private mafiaChat: { seq: number; line: PrivateChatLine }[] = [];
  private mafiaSeq = 0;
  /** seat -> value of `mafiaSeq` when it died: it saw only lines up to that point */
  private diedAtSeq = new Map<string, number>();
  private deadChat: PrivateChatLine[] = [];
  private lastDeadChatAt = new Map<string, number>();

  constructor(
    config: GameConfig,
    private readonly hooks: SessionHooks,
    private readonly timers: typeof TimerConfig,
    private readonly bots: Map<string, Bot>,
    private readonly nicknames: Map<string, string>,
  ) {
    this.state = createGame(config);
  }

  /** Separate from the constructor so the owner can store the session before hooks fire. */
  start(): void {
    this.afterChange();
  }

  get snapshot(): GameState {
    return this.state;
  }

  view(seatId: string): PlayerView {
    return getPlayerView(this.state, seatId);
  }

  get ended(): boolean {
    return this.state.phase === 'ended';
  }

  dispose(): void {
    this.disposed = true;
    clearTimeout(this.phaseTimer);
    for (const t of this.aiTimers) clearTimeout(t);
    this.aiTimers.clear();
  }

  /** Client intent -> engine action with the sender's own seat id. */
  act(seatId: string, a: ClientGameAction): Outcome {
    return this.apply(toEngine(seatId, a));
  }

  mafiaSay(seatId: string, rawText: unknown): Outcome {
    const text = cleanText(rawText);
    if (!text) return { ok: false, code: 'invalid_text' };
    const p = this.state.players.find((x) => x.id === seatId);
    if (!p || !p.alive || p.role !== 'mafia') return { ok: false, code: 'wrong_role' };
    if (this.state.phase !== 'night') return { ok: false, code: 'wrong_phase' };
    if (this.mafiaChatUsed.has(seatId)) return { ok: false, code: 'already_sent' };
    this.mafiaChatUsed.add(seatId);
    const line = this.line(seatId, text);
    this.mafiaChat.push({ seq: ++this.mafiaSeq, line });
    this.trim(this.mafiaChat);
    const to = this.state.players.filter((x) => x.alive && x.role === 'mafia').map((x) => x.id);
    this.hooks.deliverChat('mafia', to, line);
    return { ok: true };
  }

  deadSay(seatId: string, rawText: unknown): Outcome {
    const text = cleanText(rawText);
    if (!text) return { ok: false, code: 'invalid_text' };
    const p = this.state.players.find((x) => x.id === seatId);
    if (!p || p.alive) return { ok: false, code: 'not_dead' };
    if (this.ended) return { ok: false, code: 'wrong_phase' };
    const now = Date.now();
    if (now - (this.lastDeadChatAt.get(seatId) ?? 0) < limits.chatIntervalMs) return { ok: false, code: 'rate_limited' };
    this.lastDeadChatAt.set(seatId, now);
    const line = this.line(seatId, text);
    this.deadChat.push(line);
    this.trim(this.deadChat);
    const to = this.state.players.filter((x) => !x.alive).map((x) => x.id);
    this.hooks.deliverChat('dead', to, line);
    return { ok: true };
  }

  /** Private chat history a seat is entitled to (for reconnects); mirrors who got each line live. */
  chatsFor(seatId: string): { mafia: PrivateChatLine[]; dead: PrivateChatLine[] } {
    const p = this.state.players.find((x) => x.id === seatId);
    // live delivery goes to living mafia only, so a dead mafia saw nothing sent after its death
    const until = p && !p.alive ? (this.diedAtSeq.get(seatId) ?? 0) : Infinity;
    return {
      mafia: p && p.role === 'mafia' ? this.mafiaChat.filter((m) => m.seq <= until).map((m) => m.line) : [],
      dead: p && !p.alive ? [...this.deadChat] : [],
    };
  }

  private trim(list: unknown[]): void {
    if (list.length > limits.privateChatKeep) list.splice(0, list.length - limits.privateChatKeep);
  }

  private line(seatId: string, text: string): PrivateChatLine {
    return { seatId, nickname: this.nicknames.get(seatId) ?? seatId, text, day: this.state.day };
  }

  private apply(action: Action): Outcome {
    if (this.disposed) return { ok: false, code: 'wrong_phase' };
    const r = applyAction(this.state, action);
    if (!r.ok) return { ok: false, code: r.error };
    this.state = r.state;
    this.afterChange();
    return { ok: true };
  }

  private afterChange(): void {
    const s = this.state;
    for (const p of s.players) if (!p.alive && !this.diedAtSeq.has(p.id)) this.diedAtSeq.set(p.id, this.mafiaSeq);
    const key = `${s.phase}|${s.day}|${s.discussion?.turn ?? ''}`;
    const entering = key !== this.stepKey;
    if (entering) {
      this.stepKey = key;
      if (s.phase === 'night') this.mafiaChatUsed.clear();
      this.armTimer();
    }
    this.hooks.publish(s);
    if (entering) this.scheduleBots();
    this.maybeResolveEarly();
  }

  private armTimer(): void {
    clearTimeout(this.phaseTimer);
    for (const t of this.aiTimers) clearTimeout(t);
    this.aiTimers.clear();
    const s = this.state;
    const ms = this.durationFor(s.phase);
    const now = Date.now();
    const deadline = ms > 0 ? now + ms : 0;
    if (ms > 0) {
      const key = this.stepKey;
      this.phaseTimer = setTimeout(() => {
        if (this.stepKey === key) this.apply(this.timeoutAction(s.phase));
      }, ms);
    }
    this.hooks.progress({ phase: s.phase, day: s.day, deadline, serverNow: now, result: s.result ?? '' });
  }

  private durationFor(phase: GameState['phase']): number {
    switch (phase) {
      case 'role_reveal': return this.timers.roleRevealMs;
      case 'night': return this.timers.nightMs;
      case 'morning': return this.timers.morningMs;
      case 'discussion': return this.timers.discussionTurnMs;
      case 'vote': return this.timers.voteMs;
      default: return 0;
    }
  }

  private timeoutAction(phase: GameState['phase']): Action {
    switch (phase) {
      case 'role_reveal': return { type: 'timeout' };
      case 'night': return { type: 'resolveNight' };
      case 'morning': return { type: 'startDiscussion' };
      case 'discussion': return { type: 'skipTurn' };
      default: return { type: 'resolveVote' };
    }
  }

  /** Resolve night / vote as soon as everyone who can act has acted. */
  private maybeResolveEarly(): void {
    const s = this.state;
    if (s.phase === 'night') {
      const done = s.players.every((p) => {
        if (!p.alive) return true;
        if (p.role === 'mafia') return s.night.mafiaPicks[p.id] !== undefined;
        if (p.role === 'doctor') return s.night.doctorTarget !== null;
        if (p.role === 'police') return s.night.policeTarget !== null;
        return true;
      });
      if (done) this.apply({ type: 'resolveNight' });
    } else if (s.phase === 'vote') {
      if (s.players.every((p) => !p.alive || p.id in s.votes)) this.apply({ type: 'resolveVote' });
    }
  }

  private scheduleBots(): void {
    const s = this.state;
    if (s.phase === 'ended') return;
    const key = this.stepKey;
    for (const p of s.players) {
      const bot = this.bots.get(p.id);
      if (!bot || !p.alive) continue;
      if (s.phase === 'morning') continue;
      const delay = s.phase === 'discussion' ? this.timers.aiSpeakMs : this.timers.aiActMs;
      const t = setTimeout(() => {
        this.aiTimers.delete(t);
        if (this.disposed || this.stepKey !== key) return;
        void this.runBot(bot, p.id, key);
      }, s.phase === 'role_reveal' ? 0 : delay);
      this.aiTimers.add(t);
    }
  }

  private async runBot(bot: Bot, seatId: string, key: string): Promise<void> {
    let decision: BotAction | null = null;
    try {
      decision = await bot.decide(getPlayerView(this.state, seatId));
    } catch {
      return; // a failing bot behaves like a timed-out seat
    }
    if (!decision || this.disposed || this.stepKey !== key) return;
    this.act(seatId, decision);
  }
}

function toEngine(id: string, a: ClientGameAction): Action {
  switch (a.type) {
    case 'ready': return { type: 'ready', playerId: id };
    case 'mafiaTarget': return { type: 'mafiaTarget', actorId: id, targetId: a.targetId };
    case 'doctorProtect': return { type: 'doctorProtect', actorId: id, targetId: a.targetId };
    case 'policeInvestigate': return { type: 'policeInvestigate', actorId: id, targetId: a.targetId };
    case 'speak': return { type: 'speak', playerId: id, text: a.text };
    case 'castVote': return { type: 'castVote', voterId: id, targetId: a.targetId };
  }
}
