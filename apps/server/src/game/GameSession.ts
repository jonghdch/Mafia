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
import type { Bot, BotAction, BotContext, BotPace } from '../ai/stubBot.js';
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

/** 방 상태(state.phase)에만 쓰는 단계 이름. 엔진 단계가 아니다 */
export const LINEUP_PHASE = 'lineup';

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
  /** 참가자 소개 중이면 직업 확인이 끝난 뒤의 상태를 들고 기다린다 (엔진은 아직 넘기지 않는다) */
  private lineup: { action: Action; next: GameState } | null = null;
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
  /** 대화에 반응하는 봇: 이번 단계에서 말한 줄 수, 부르는 중인 봇, 반응 예약 */
  private botLines = new Map<string, number>();
  private botBusy = new Set<string>();
  /** 예약된 봇 -> 깨울 때 넘길 맥락 (기다리는 사이 새 말이 오면 최신 것으로 바꾼다) */
  private botQueued = new Map<string, BotContext>();
  /** 다음 능동적 재판단 타이머. 새 판단을 했으면 간격을 다시 잰다. */
  private botPulse = new Map<string, ReturnType<typeof setTimeout>>();
  /** 부르는 중에 이름이 불린 봇: 끝나면 그 말로 한 번 더 부른다 */
  private botMissed = new Map<string, BotContext>();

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

  /**
   * 페르소나 이름으로 부른다 (사용자 2026-10-24 "사용하고 있는 페르소나로 이름이 불리지 않아"). 모든 보기·봇·비밀 대화 이름이 따라간다.
   * 직업 확인 때만 부른다(부르는 쪽이 확인)
   */
  rename(seatId: string, name: string): void {
    this.nicknames.set(seatId, name);
    this.state = { ...this.state, players: this.state.players.map((p) => (p.id === seatId ? { ...p, name } : p)) };
  }

  /** 참가자 소개 단계인가 (직업 확인과 첫 밤 사이) */
  get inLineup(): boolean {
    return this.lineup !== null;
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
    if (r.ok) {
      this.lastSpeakAt.set(seatId, now);
      this.scheduleReactions(seatId, a.text);
    }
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
    // 마피아 봇은 동료 말을 듣고 대상을 다시 고를 수 있다
    for (const id of to) {
      const bot = this.bots.get(id);
      if (id !== seatId && bot?.reactsToChat) this.queueBot(bot, id, { trigger: 'mafiaChat' }, this.timers.aiActMs);
    }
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
    if (this.disposed || this.lineup) return { ok: false, code: 'wrong_phase' };
    const r = applyAction(this.state, action);
    if (!r.ok) return { ok: false, code: r.error };
    // 모두 준비했거나 시간이 다 돼 직업 확인이 끝나면, 첫 밤 전에 참가자 소개를 둔다 (사용자 2026-10-23)
    if (this.state.phase === 'role_reveal' && r.state.phase !== 'role_reveal' && this.timers.lineupMs > 0) {
      this.holdLineup(action, r.state);
      return { ok: true };
    }
    this.record(this.state, action, r.state);
    this.state = r.state;
    this.afterChange();
    return { ok: true };
  }

  /** 참가자 소개: lineupMs 동안 게임 시간·행동을 멈췄다가, 들고 있던 다음 상태로 넘어간다 */
  private holdLineup(action: Action, next: GameState): void {
    this.lineup = { action, next };
    clearTimeout(this.phaseTimer);
    for (const t of this.aiTimers) clearTimeout(t);
    this.aiTimers.clear();
    const ms = this.timers.lineupMs;
    const now = Date.now();
    this.phaseTimer = setTimeout(() => {
      const l = this.lineup;
      this.lineup = null;
      if (!l || this.disposed) return;
      this.record(this.state, l.action, l.next);
      this.state = l.next;
      this.afterChange();
    }, ms);
    this.hooks.progress({ phase: LINEUP_PHASE, day: this.state.day, deadline: now + ms, serverNow: now, result: '' });
    this.hooks.publish(this.state);
  }

  private afterChange(): void {
    const s = this.state;
    for (const p of s.players) if (!p.alive && !this.diedAtSeq.has(p.id)) this.diedAtSeq.set(p.id, this.mafiaSeq);
    const key = `${s.phase}|${s.day}`;
    const entering = key !== this.stepKey;
    if (entering) {
      this.stepKey = key;
      if (s.phase === 'night') this.mafiaChatUsed.clear();
      this.botLines.clear();
      this.botQueued.clear();
      this.botMissed.clear();
      this.botPulse.clear();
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
        void this.runBot(bot, p.id, key, { trigger: 'step' });
      }, this.botDelay(s.phase));
      this.aiTimers.add(t);
    }
  }

  /**
   * 새 공개 발언에 대화형 봇이 반응한다 (사용자 2026-10-21 "능동적으로 심리전을 하고 사람들과 상호작용").
   * 이름이 불린 봇은 꼭, 나머지는 확률로 다시 부른다. 봇마다 단계당 줄 수 상한이 있고, 부르는 중이면 겹쳐 부르지 않는다.
   */
  private scheduleReactions(speakerId: string, text: string): void {
    const s = this.state;
    if (s.phase !== 'free_talk' && s.phase !== 'discussion') return;
    const fromBot = this.bots.has(speakerId);
    const from = this.nicknames.get(speakerId) ?? speakerId;
    for (const p of s.players) {
      const bot = this.bots.get(p.id);
      if (!bot?.reactsToChat || !p.alive || p.id === speakerId) continue;
      const pace = this.paceOf(bot);
      const toMe = text.includes(this.nicknames.get(p.id) ?? p.name);
      if ((this.botLines.get(p.id) ?? 0) >= lineCap(pace, toMe)) continue;
      // 봇마다 자기 성향으로 끼어들지 정한다 (이름이 불리면 꼭)
      if (!toMe && Math.random() >= (fromBot ? pace.reactChanceToAi : pace.reactChance)) continue;
      const ctx: BotContext = { trigger: 'chat', line: { from, text, toMe } };
      if (this.botBusy.has(p.id)) {
        if (toMe) this.botMissed.set(p.id, ctx);
        continue;
      }
      this.queueBot(bot, p.id, ctx, between(pace.readMs));
    }
  }

  /** 봇의 참여 성향. 없으면 config 기본값 */
  private paceOf(bot: Bot): BotPace {
    return (
      bot.pace ?? {
        reactChance: limits.aiReactChance,
        reactChanceToAi: limits.aiReactChanceToAi,
        linesPerStep: limits.aiLinesPerStep,
        readMs: [this.timers.aiReactMs, this.timers.aiReactMs + this.timers.aiReactJitterMs],
        typeMsPerChar: 0,
      }
    );
  }

  /** 봇 한 번 부르기를 예약한다. 이미 예약됐으면 맥락만 최신 말로 바꾸고(이름이 불린 말이 우선), 부르는 중이면 건너뛴다 */
  private queueBot(bot: Bot, seatId: string, ctx: BotContext, delay: number): void {
    if (this.botBusy.has(seatId)) return;
    const queued = this.botQueued.get(seatId);
    if (queued) {
      if (ctx.line && (ctx.line.toMe || !queued.line?.toMe)) this.botQueued.set(seatId, ctx);
      return;
    }
    this.botQueued.set(seatId, ctx);
    const key = this.stepKey;
    const fire = (ms: number) => {
      const t = setTimeout(() => {
        this.aiTimers.delete(t);
        if (this.disposed || this.stepKey !== key) return this.botQueued.delete(seatId);
        // 같은 봇이 연달아 말하지 않게, 부르기 직전에 마지막 발언과의 간격을 다시 본다 (기다리는 사이 말했을 수 있다)
        const latest = this.botQueued.get(seatId) ?? ctx;
        const wait = latest.trigger === 'chat' ? this.timers.aiLineGapMs - (Date.now() - (this.lastSpeakAt.get(seatId) ?? -Infinity)) : 0;
        if (wait > 0) return fire(wait);
        this.botQueued.delete(seatId);
        if (this.botBusy.has(seatId)) return;
        void this.runBot(bot, seatId, key, latest);
      }, ms);
      this.aiTimers.add(t);
    };
    fire(delay);
  }

  /** 사람처럼 치는 시간을 기다린다. 단계가 바뀌거나 세션이 끝나면 false */
  private typing(ms: number, key: string): Promise<boolean> {
    if (ms <= 0) return Promise.resolve(this.stepKey === key && !this.disposed);
    return new Promise((resolve) => {
      const t = setTimeout(() => {
        this.aiTimers.delete(t);
        resolve(this.stepKey === key && !this.disposed);
      }, ms);
      this.aiTimers.add(t);
    });
  }

  /** 마피아 봇에게 이번 판 마피아 대화를 붙여 준다 */
  private contextFor(seatId: string, ctx: BotContext): BotContext {
    const p = this.state.players.find((x) => x.id === seatId);
    if (!p || p.role !== 'mafia' || !p.alive) return ctx;
    return { ...ctx, mafiaChat: this.mafiaChat.map((m) => ({ from: m.line.nickname, text: m.line.text, day: m.line.day })) };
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

  private async runBot(bot: Bot, seatId: string, key: string, ctx: BotContext): Promise<void> {
    // 생각하고 치는 동안은 "부르는 중" — 그사이 온 반응 요청은 겹쳐 부르지 않는다
    this.botBusy.add(seatId);
    try {
      await this.runBotOnce(bot, seatId, key, ctx);
    } finally {
      this.botBusy.delete(seatId);
    }
    // 부르는 사이 이름이 불렸으면 그 말로 한 번 더
    const missed = this.botMissed.get(seatId);
    if (missed && this.stepKey === key && !this.disposed) {
      this.botMissed.delete(seatId);
      this.queueBot(bot, seatId, missed, between(this.paceOf(bot).readMs));
    }
    this.schedulePulse(bot, seatId, key);
  }

  /** 사람이 먼저 말하지 않아도 AI 가 자유 대화 중 스스로 다시 상황을 판단한다. */
  private schedulePulse(bot: Bot, seatId: string, key: string): void {
    const phase = this.state.phase;
    if (
      this.disposed || this.stepKey !== key ||
      (phase !== 'free_talk' && phase !== 'discussion') ||
      (this.botLines.get(seatId) ?? 0) >= this.paceOf(bot).linesPerStep
    ) return;
    const old = this.botPulse.get(seatId);
    if (old) {
      clearTimeout(old);
      this.aiTimers.delete(old);
    }
    const t = setTimeout(() => {
      this.aiTimers.delete(t);
      this.botPulse.delete(seatId);
      if (!this.disposed && this.stepKey === key) this.queueBot(bot, seatId, { trigger: 'pulse' }, 0);
    }, between([this.timers.aiPulseMinMs, this.timers.aiPulseMaxMs]));
    this.botPulse.set(seatId, t);
    this.aiTimers.add(t);
  }

  private async runBotOnce(bot: Bot, seatId: string, key: string, ctx: BotContext): Promise<void> {
    let decision: BotAction | BotAction[] | null = null;
    try {
      decision = await bot.decide(getPlayerView(this.state, seatId), this.contextFor(seatId, ctx));
    } catch {
      return; // a failing bot behaves like a timed-out seat
    }
    if (!decision || this.disposed || this.stepKey !== key) return;
    for (const a of Array.isArray(decision) ? decision : [decision]) {
      if (this.stepKey !== key) return; // 앞의 행동이 단계를 넘겼다
      if (a.type === 'mafiaChat') {
        this.mafiaSay(seatId, a.text);
        continue;
      }
      if (a.type === 'speak' && bot.reactsToChat) {
        const pace = this.paceOf(bot);
        if ((this.botLines.get(seatId) ?? 0) >= lineCap(pace, !!ctx.line?.toMe)) continue;
        // 글자 수만큼 치되, 한 응답을 여러 채팅으로 나눴을 때도 1초 도배 방지 간격을 지킨다
        const typed = Math.min(6_000, [...a.text].length * pace.typeMsPerChar);
        const sinceLast = Date.now() - (this.lastSpeakAt.get(seatId) ?? -Infinity);
        const rateLimitWait = Math.max(0, limits.chatIntervalMs - sinceLast);
        if (!(await this.typing(Math.max(typed, rateLimitWait), key))) return;
        if (this.act(seatId, a).ok) this.botLines.set(seatId, (this.botLines.get(seatId) ?? 0) + 1);
        continue;
      }
      this.act(seatId, a);
    }
  }
}

/** 이름이 불려 대답하는 말은 성향의 줄 수를 넘어 2줄까지 더 (사용자 2026-10-21 "올라온 채팅을 읽고 대답") */
const REPLY_EXTRA_LINES = 2;
function lineCap(pace: BotPace, toMe: boolean): number {
  return pace.linesPerStep + (toMe ? REPLY_EXTRA_LINES : 0);
}

function between([min, max]: [number, number]): number {
  return min + Math.random() * (max - min);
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
