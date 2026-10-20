import {
  DEFAULT_TIMES,
  applyAction,
  createGame,
  dayPlan,
  getPlayerView,
  getPublicView,
  type Action,
  type GameConfig,
  type GameState,
  type PlayerView,
  type RoomTimes,
} from '@mafia/engine';
import type { Bot, BotAction } from '../ai/stubBot.js';
import type { timers as TimerConfig } from '../config.js';
import type { PrivateChatLine } from '../protocol.js';
import type { ReplayLogEntry, ReplayPlayer } from '../replay/types.js';
import { limits } from '../config.js';
import { cleanText } from '../profile.js';

export type ClientGameAction =
  | { type: 'ready' }
  | { type: 'unready' }
  | { type: 'mafiaTarget'; targetId: string }
  | { type: 'doctorProtect'; targetId: string }
  | { type: 'policeInvestigate'; targetId: string }
  | { type: 'speak'; text: string }
  | { type: 'suspect'; targetId: string | null }
  | { type: 'castVote'; targetId: string | null }
  | { type: 'finalVote'; approve: boolean };

export type Outcome = { ok: true } | { ok: false; code: string };

export interface SessionHooks {
  /** state changed: send every connected human their own view */
  publish(state: GameState): void;
  /** phase/day/deadline for the synced room state (`deadline` = epoch ms, 0 when none; `serverNow` = clock the deadline was set from) */
  progress(p: { phase: string; day: number; deadline: number; serverNow: number; result: string }): void;
  /** targeted delivery of a private chat line */
  deliverChat(channel: 'mafia' | 'dead', recipients: string[], line: PrivateChatLine): void;
  /** 게임이 끝났다 (판마다 한 번). 사건 일지 저장에 쓴다 */
  ended?(): void;
}

/**
 * Owns the engine state and every server-driven transition. The room only forwards
 * validated client intents (`act`, chats) here. Phase-driving engine actions
 * (`timeout`, `resolveNight`, `startDay`, `endChat`, `resolveVote`, `resolveFinalVote`)
 * exist only in this class.
 */
export class GameSession {
  /** 보기를 보내는 메시지 이름 (머더 미스터리는 'mview') */
  readonly viewChannel = 'view';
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
  /** 공개 대화(speak)도 한 자리가 1초에 한 번만. 거절된 말은 간격을 시작하지 않는다 */
  private lastSpeakAt = new Map<string, number>();
  /** 사건 일지용 기록. 위 100줄 제한과 상관없이 전부 남긴다 */
  private log: ReplayLogEntry[] = [];
  private deaths = new Map<string, { diedDay: number; death: 'executed' | 'killed' }>();
  private endedFired = false;

  constructor(
    config: GameConfig,
    private readonly hooks: SessionHooks,
    private readonly timers: typeof TimerConfig,
    private readonly bots: Map<string, Bot>,
    private readonly nicknames: Map<string, string>,
    /** 방 설정의 밤·낮 길이(초). 없으면 모드 기본값 */
    private readonly times: RoomTimes = DEFAULT_TIMES[config.mode ?? 'classic'],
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

  /** 관전자가 보는 공개 view (직업·개인 정보 없음) */
  publicView(): PlayerView {
    return getPublicView(this.state);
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
    if (a.type !== 'speak') return this.apply(toEngine(seatId, a));
    const now = Date.now();
    if (now - (this.lastSpeakAt.get(seatId) ?? -Infinity) < limits.chatIntervalMs) return { ok: false, code: 'rate_limited' };
    const r = this.apply(toEngine(seatId, a));
    if (r.ok) this.lastSpeakAt.set(seatId, now);
    return r;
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
    this.log.push({ kind: 'mafia', day: this.state.day, from: seatId, text });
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
    this.log.push({ kind: 'dead', day: this.state.day, from: seatId, text });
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

  /** 끝난 판의 사건 기록 (참가자 정보는 방이 붙인다) */
  replayData(): { players: ReplayPlayer[]; log: ReplayLogEntry[]; days: number } {
    return {
      players: this.state.players.map((p) => {
        const d = this.deaths.get(p.id);
        return { id: p.id, name: p.name, isAI: p.isAI, role: p.role, diedDay: d?.diedDay ?? null, death: d?.death ?? null };
      }),
      log: [...this.log],
      days: this.state.day,
    };
  }

  /** 엔진 액션 하나가 바꾼 것을 기록에 옮긴다. 게임 진행에는 영향이 없다 */
  private record(prev: GameState, action: Action, next: GameState): void {
    switch (action.type) {
      case 'speak': {
        const m = next.messages.at(-1);
        if (m) this.log.push({ kind: 'chat', day: prev.day, from: m.playerId, text: m.text });
        break;
      }
      case 'resolveNight': {
        const killed = next.lastNightResult?.killed ?? null;
        // 습격 대상 = 죽었거나(killed), 의사가 막았거나(doctorTarget 과 같음)
        const mafia = killed ?? (next.lastNightResult?.saved ? prev.night.doctorTarget : null);
        this.log.push({ kind: 'night', day: prev.day, mafia, doctor: prev.night.doctorTarget, police: prev.night.policeTarget, killed });
        if (killed) this.deaths.set(killed, { diedDay: prev.day, death: 'killed' });
        break;
      }
      case 'resolveVote': {
        const executed = next.lastVoteResult?.executed ?? null;
        // 클래식은 지목만 하므로 nominee 를 함께 남긴다 (처형은 찬반 투표 기록에)
        const nominee = next.mode === 'classic' ? { nominee: next.lastVoteResult?.nominee ?? null } : {};
        this.log.push({ kind: 'vote', day: prev.day, votes: { ...prev.votes }, executed, ...nominee });
        if (executed) this.deaths.set(executed, { diedDay: prev.day, death: 'executed' });
        break;
      }
      case 'resolveFinalVote': {
        const r = next.lastFinalVote;
        if (!r) break;
        this.log.push({ kind: 'final_vote', day: prev.day, nominee: r.nominee, votes: { ...prev.finalVotes }, approve: r.approve, reject: r.reject, executed: r.executed });
        if (r.executed) this.deaths.set(r.executed, { diedDay: prev.day, death: 'executed' });
        break;
      }
    }
    if (next.phase !== prev.phase) {
      this.log.push({ kind: 'phase', day: next.day, phase: next.phase });
      if (next.phase === 'ended' && next.result) this.log.push({ kind: 'end', day: next.day, result: next.result });
    }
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
    this.record(this.state, action, r.state);
    this.state = r.state;
    this.afterChange();
    return { ok: true };
  }

  private afterChange(): void {
    const s = this.state;
    for (const p of s.players) if (!p.alive && !this.diedAtSeq.has(p.id)) this.diedAtSeq.set(p.id, this.mafiaSeq);
    const key = `${s.phase}|${s.day}`;
    const entering = key !== this.stepKey;
    if (entering) {
      this.stepKey = key;
      if (s.phase === 'night') this.mafiaChatUsed.clear();
      this.armTimer();
    }
    this.hooks.publish(s);
    if (s.phase === 'ended' && !this.endedFired) {
      this.endedFired = true;
      try {
        this.hooks.ended?.();
      } catch (e) {
        console.error('replay: ended hook failed', e);
      }
    }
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
    // 밤과 대화 단계는 방 설정(초) x secondMs, 나머지는 config 의 고정값
    const plan = dayPlan(this.state.mode, this.times.daySec);
    switch (phase) {
      case 'role_reveal': return this.timers.roleRevealMs;
      case 'night': return this.times.nightSec * this.timers.secondMs;
      case 'morning': return this.timers.morningMs;
      case 'free_talk': return plan.freeTalk * this.timers.secondMs;
      case 'discussion': return plan.discussion * this.timers.secondMs;
      case 'vote': return this.timers.voteMs;
      case 'last_words': return this.timers.lastWordsMs;
      case 'final_vote': return this.timers.finalVoteMs;
      default: return 0;
    }
  }

  /** 시간이 다 됐을 때: 투표는 기권으로 마감, 밤 행동은 안 함, 대화 단계는 다음으로 */
  private timeoutAction(phase: GameState['phase']): Action {
    switch (phase) {
      case 'role_reveal': return { type: 'timeout' };
      case 'night': return { type: 'resolveNight' };
      case 'morning': return { type: 'startDay' };
      case 'free_talk':
      case 'discussion':
      case 'last_words': return { type: 'endChat' };
      case 'final_vote': return { type: 'resolveFinalVote' };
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
    } else if (s.phase === 'final_vote') {
      if (s.players.every((p) => !p.alive || p.id === s.nominee || p.id in s.finalVotes)) {
        this.apply({ type: 'resolveFinalVote' });
      }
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
      const t = setTimeout(() => {
        this.aiTimers.delete(t);
        if (this.disposed || this.stepKey !== key) return;
        void this.runBot(bot, p.id, key);
      }, this.botDelay(s.phase));
      this.aiTimers.add(t);
    }
  }

  /** 대화 단계는 말하는 때를 흩뿌린다 (모두 같은 순간에 말하지 않게). 그 밖의 단계는 짧게 */
  private botDelay(phase: GameState['phase']): number {
    switch (phase) {
      case 'role_reveal': return 0;
      case 'free_talk':
      case 'discussion':
      case 'last_words': {
        const spread = Math.min(this.timers.aiSpeakJitterMs, this.durationFor(phase) * 0.6);
        return this.timers.aiSpeakMs + Math.random() * spread;
      }
      default: return this.timers.aiActMs;
    }
  }

  private async runBot(bot: Bot, seatId: string, key: string): Promise<void> {
    let decision: BotAction | BotAction[] | null = null;
    try {
      decision = await bot.decide(getPlayerView(this.state, seatId));
    } catch {
      return; // a failing bot behaves like a timed-out seat
    }
    if (!decision || this.disposed || this.stepKey !== key) return;
    for (const a of Array.isArray(decision) ? decision : [decision]) {
      if (this.stepKey !== key) return; // 앞의 행동이 단계를 넘겼다
      this.act(seatId, a);
    }
  }
}

function toEngine(id: string, a: ClientGameAction): Action {
  switch (a.type) {
    case 'ready': return { type: 'ready', playerId: id };
    case 'unready': return { type: 'unready', playerId: id };
    case 'mafiaTarget': return { type: 'mafiaTarget', actorId: id, targetId: a.targetId };
    case 'doctorProtect': return { type: 'doctorProtect', actorId: id, targetId: a.targetId };
    case 'policeInvestigate': return { type: 'policeInvestigate', actorId: id, targetId: a.targetId };
    case 'speak': return { type: 'speak', playerId: id, text: a.text };
    case 'suspect': return { type: 'suspect', playerId: id, targetId: a.targetId };
    case 'castVote': return { type: 'castVote', voterId: id, targetId: a.targetId };
    case 'finalVote': return { type: 'finalVote', voterId: id, approve: a.approve };
  }
}
