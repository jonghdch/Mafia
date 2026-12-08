import {
  MYSTERY_SECONDS,
  applyCasting,
  applyMystery,
  castingDone,
  createCasting,
  fillCasting,
  getCastingView,
  type CastingState,
  type CastingView,
  createMystery,
  getMysteryView,
  searchCandidates,
  type MysteryAction,
  type MysteryConfig,
  type MysteryState,
  type MysteryView,
} from '@mafia/engine';
import type { MysteryBot, MysteryBotAction } from '../ai/mysteryBot.js';
import { keywordAnswerJudge, type AnswerJudge } from '../ai/answerJudge.js';
import { keywordJudge, type SearchJudge } from '../ai/searchJudge.js';
import type { timers as TimerConfig } from '../config.js';
import { limits } from '../config.js';
import { LINEUP_PHASE, type Outcome } from './GameSession.js';

/** 클라이언트가 보낼 수 있는 것 = 봇과 같다 (자리 id 는 서버가 붙인다) */
export type ClientMysteryAction =
  | MysteryBotAction
  | { type: 'unready' }
  | { type: 'addRound' }
  | { type: 'conclude' }
  /** 배역 고르기: 이 배역을 맡는다 / roleId 가 null 이면 [다시 고르기] (2026-11-24) */
  | { type: 'pickRole'; roleId: string | null }
  /** 봉투에서 탁자로 끌어다 놓은 공개: 놓은 자리(%) (사용자 2026-11-24) */
  | { type: 'reveal'; clueId: string; x?: number; y?: number }
  /** 탁자 위 자료 옮기기 */
  | { type: 'place'; itemId: string; x: number; y: number }
  /** 조사 중 사진 찍기: 방 그림 위 영역(%) */
  | { type: 'photo'; frame: { x: number; y: number; w: number; h: number } };

/** 배역 고르기 중의 진행 칸 이름 (대기실 다음, 대본 읽기 전) */
export const CASTING_PHASE = 'casting';

export interface MysteryHooks {
  publish(): void;
  /** 그 자리 사람에게만 오류 코드를 보낸다 (예: 판정 실패) */
  notify(seatId: string, code: string): void;
  progress(p: { phase: string; day: number; deadline: number; serverNow: number; result: string }): void;
  /** 판이 멈췄거나 다시 움직인다 (사람이 나가 기다리는 중) */
  paused?(on: boolean): void;
}

type Progress = Parameters<MysteryHooks['progress']>[0];

/** 이어 할 때 단계에 남겨 주는 최소 시간 */
const RESUME_MIN_MS = 10_000;

/**
 * 저장해 둔 판 (사용자 2026-12-08 "데이터로 남기고 불러오기로 멤버 다시 모이면 재개"). 엔진 상태는 순수 데이터라 그대로 JSON 으로.
 * 참가자 소개 중이었으면 소개 다음 상태를 넣는다(재개하면 소개는 건너뛴다)
 */
export interface SavedMystery {
  casting: CastingState | null;
  state: MysteryState | null;
  /** 멈춘 때 그 단계에 남은 시간 */
  leftMs: number;
}

/**
 * 머더 미스터리 한 판. 엔진 상태와 시간·봇을 맡는다. 방은 검증한 요청만 넘긴다.
 * `timeout` 은 이 클래스만 보낸다.
 */
export class MysterySession {
  /** 보기를 보내는 메시지 이름 (마피아는 'view'). 배역 고르기 중에는 'mcast' */
  get viewChannel(): 'mview' | 'mcast' {
    return this.casting ? 'mcast' : 'mview';
  }
  /** 배역 고르기가 끝나야 만든다 (범인은 배역이 다 정해진 뒤에 정한다) */
  private state!: MysteryState;
  /** 배역 고르기 중이면 그 상태. 끝나면 null */
  private casting: CastingState | null = null;
  private stepKey = '';
  private phaseTimer: NodeJS.Timeout | undefined;
  private botTimers = new Set<NodeJS.Timeout>();
  private lastSpeakAt = new Map<string, number>();
  private disposed = false;
  /** 참가자 소개 중이면 대본 읽기가 끝난 뒤의 상태를 들고 기다린다 (엔진은 아직 넘기지 않는다) */
  private lineup: MysteryState | null = null;
  // 단계 시계. 멈추면 남은 시간을 들고 있다가 다시 걸어 준다 (사용자 2026-12-08 "머더 미스터리는 한 명이 나가면 게임 진행이 멈춰야함")
  private paused = false;
  private deadlineAt = 0;
  private onDeadline: (() => void) | null = null;
  private pausedLeft = 0;
  private lastProgress: Progress | null = null;

  constructor(
    config: MysteryConfig,
    private readonly hooks: MysteryHooks,
    private readonly timers: typeof TimerConfig,
    private readonly bots: Map<string, MysteryBot>,
    /** 조사 판정. 없으면 숨은 자리 낱말 비교 */
    private readonly judge: SearchJudge = async (i) => keywordJudge(i),
    /** 지목 답 채점. 없으면 정답 낱말 비교 */
    private readonly answerJudge: AnswerJudge = async (i) => keywordAnswerJudge(i),
    /** casting = 대본 읽기 전에 사람이 배역을 고른다 (방은 늘 켠다, 2026-11-24). 끄면 예전처럼 시스템이 무작위로 나눈다 */
    private readonly options: { casting?: boolean; restore?: SavedMystery } = {},
  ) {
    if (options.restore) {
      this.casting = options.restore.casting;
      if (options.restore.state) this.state = options.restore.state;
    } else if (options.casting) this.casting = createCasting(config);
    else this.state = createMystery(config);
  }

  start(): void {
    const restore = this.options.restore;
    // 남은 시간이 거의 없던 판은 다시 모인 사람들이 숨 돌릴 시간을 준다
    if (restore) return this.resume(Math.max(RESUME_MIN_MS, restore.leftMs));
    if (this.casting) this.enterCasting();
    else this.afterChange();
  }

  /** 저장해 둔 판을 남은 시간부터 이어 간다 */
  private resume(leftMs: number): void {
    if (this.casting) {
      this.setDeadline(leftMs, () => {
        if (this.casting && !this.disposed) this.finishCasting(fillCasting(this.casting));
      });
      this.report({ phase: CASTING_PHASE, day: 0, deadline: this.deadlineAt, serverNow: Date.now(), result: '' });
      this.hooks.publish();
      this.scheduleCastingBots();
      return;
    }
    const s = this.state;
    this.stepKey = `${s.phase}|${s.round}`;
    this.armTimer(leftMs);
    this.hooks.publish();
    this.scheduleBots();
  }

  /** 지금 판을 저장할 수 있는 모양으로. 끝난 판은 저장하지 않는다 */
  save(): SavedMystery | null {
    if (this.disposed || this.ended) return null;
    const left = this.paused ? this.pausedLeft : this.onDeadline ? Math.max(0, this.deadlineAt - Date.now()) : 0;
    if (this.casting) return { casting: this.casting, state: null, leftMs: left };
    // 참가자 소개 중이면 소개 다음 상태를 그 단계 시간 전부로
    if (this.lineup) return { casting: null, state: this.lineup, leftMs: (this.lineup.phase === 'ended' ? 0 : MYSTERY_SECONDS[this.lineup.phase]) * this.timers.secondMs };
    return { casting: null, state: this.state, leftMs: left };
  }

  /** 엔진 상태. 배역 고르기 중에는 아직 없다 (inCasting 으로 확인) */
  get snapshot(): MysteryState {
    return this.state;
  }

  /** 배역 고르기 단계인가 */
  get inCasting(): boolean {
    return this.casting !== null;
  }

  get ended(): boolean {
    return !this.casting && this.state.phase === 'ended';
  }

  /** 끝났고 지목 답 채점까지 마쳤나. 그 전에 세션을 버리면 점수·EXP 가 사라진다 */
  get graded(): boolean {
    return this.ended && this.state.result?.graded === true;
  }

  /** 참가자 소개 단계인가 (대본 읽기와 오프닝 사이) */
  get inLineup(): boolean {
    return this.lineup !== null;
  }

  view(seatId: string): MysteryView | CastingView {
    return this.casting ? getCastingView(this.casting, seatId) : getMysteryView(this.state, seatId);
  }

  publicView(): MysteryView | CastingView {
    return this.casting ? getCastingView(this.casting, null) : getMysteryView(this.state, null);
  }

  dispose(): void {
    this.disposed = true;
    clearTimeout(this.phaseTimer);
    for (const t of this.botTimers) clearTimeout(t);
    this.botTimers.clear();
  }

  act(seatId: string, a: ClientMysteryAction): Outcome {
    if (this.paused && a.type !== 'speak') return { ok: false, code: 'paused' };
    if (this.casting || a.type === 'pickRole') return this.cast(seatId, a);
    if (a.type !== 'speak') return this.dispatch(seatId, a);
    const now = Date.now();
    if (now - (this.lastSpeakAt.get(seatId) ?? -Infinity) < limits.chatIntervalMs) return { ok: false, code: 'rate_limited' };
    const r = this.apply(toEngine(seatId, a));
    if (r.ok) this.lastSpeakAt.set(seatId, now);
    return r;
  }

  private apply(action: MysteryAction): Outcome {
    if (this.disposed || this.lineup) return { ok: false, code: 'wrong_phase' };
    const r = applyMystery(this.state, action);
    if (!r.ok) return { ok: false, code: r.error };
    // 모두 준비했거나 시간이 다 돼 대본 읽기가 끝나면, 오프닝 전에 참가자 소개를 둔다 (사용자 2026-10-23)
    if (this.state.phase === 'reading' && r.state.phase !== 'reading' && this.timers.lineupMs > 0) {
      this.holdLineup(r.state);
      return { ok: true };
    }
    this.state = r.state;
    this.afterChange();
    return { ok: true };
  }

  /** 조사 행동이면 판정까지 돌린다 */
  private dispatch(seatId: string, a: Exclude<ClientMysteryAction, { type: 'pickRole' }>): Outcome {
    const r = this.apply(toEngine(seatId, a));
    if (r.ok && a.type === 'search') void this.runSearch(seatId);
    return r;
  }

  /** 판정을 받아 엔진에 넣는다. 그사이 라운드가 끝났으면 버린다. 실패하면 횟수를 쓰지 않고 다시 하라고 알린다 */
  private async runSearch(seatId: string): Promise<void> {
    const s = this.state;
    const key = this.stepKey;
    const text = s.pending[seatId];
    const loc = s.moves[seatId];
    if (text === undefined || !loc) return;
    const place = s.scenario.map.locations.find((l) => l.id === loc)?.name ?? loc;
    let verdict: Awaited<ReturnType<SearchJudge>> | null = null;
    try {
      verdict = await this.judge({ place, action: text, candidates: searchCandidates(s, seatId) });
    } catch {
      verdict = null;
    }
    if (this.disposed || this.stepKey !== key) return;
    if (!verdict) {
      this.apply({ type: 'searchResult', playerId: seatId, clueId: null, narration: '', failed: true });
      this.hooks.notify(seatId, 'search_failed');
      return;
    }
    this.apply({ type: 'searchResult', playerId: seatId, clueId: verdict.clueId, narration: verdict.narration });
    // 봇이면 결과를 보고 다음 행동을 이어 간다
    const bot = this.bots.get(seatId);
    if (bot && this.stepKey === key && !this.paused) {
      const t = setTimeout(() => {
        this.botTimers.delete(t);
        if (!this.disposed && this.stepKey === key) this.runBot(bot, seatId, key);
      }, this.timers.aiActMs);
      this.botTimers.add(t);
    }
  }

  /**
   * 판이 끝나면 지목 답을 한꺼번에 채점해 넣는다 (사용자 2026-11-17). 한 사람 채점이 실패하면 그 사람만 낱말 비교로 대신해
   * 채점이 늘 끝나게 한다. 그 전까지 엔딩 화면은 "채점 중"
   */
  private grading = false;
  private async grade(): Promise<void> {
    this.grading = true;
    const s = this.state;
    const c = s.scenario.culprits.find((x) => x.roleId === s.setup.culprit)!;
    const truth = { motive: c.motive, means: c.weapon, method: c.method };
    const entries = await Promise.all(
      Object.entries(s.answers).map(async ([id, answer]) => {
        try {
          return [id, await this.answerJudge({ truth, answer })] as const;
        } catch {
          return [id, keywordAnswerJudge({ truth, answer })] as const;
        }
      }),
    );
    if (this.disposed) return;
    this.apply({ type: 'grade', marks: Object.fromEntries(entries) });
  }

  /** 참가자 소개: lineupMs 동안 시간·행동·봇을 멈췄다가, 들고 있던 다음 상태로 넘어간다 */
  private holdLineup(next: MysteryState): void {
    this.lineup = next;
    clearTimeout(this.phaseTimer);
    for (const t of this.botTimers) clearTimeout(t);
    this.botTimers.clear();
    const ms = this.timers.lineupMs;
    this.setDeadline(ms, () => {
      const held = this.lineup;
      this.lineup = null;
      if (!held || this.disposed) return;
      this.state = held;
      this.afterChange();
    });
    this.report({ phase: LINEUP_PHASE, day: this.state.round, deadline: this.deadlineAt, serverNow: Date.now(), result: '' });
    this.hooks.publish();
  }

  // ---- 배역 고르기 (2026-11-24 "배역은 스스로 정하도록") ----

  /** 배역 고르기 중에는 pickRole 만 받는다. 모두 고르면 바로 대본 읽기 */
  private cast(seatId: string, a: ClientMysteryAction): Outcome {
    if (this.disposed || !this.casting || a.type !== 'pickRole') return { ok: false, code: 'wrong_phase' };
    const r = applyCasting(
      this.casting,
      a.roleId === null ? { type: 'unpick', playerId: seatId } : { type: 'pick', playerId: seatId, roleId: a.roleId },
    );
    if (!r.ok) return { ok: false, code: r.error };
    this.casting = r.state;
    if (castingDone(r.state)) this.finishCasting(r.state.picks);
    else {
      this.hooks.publish();
      this.scheduleCastingBots();
    }
    return { ok: true };
  }

  private enterCasting(): void {
    this.setDeadline(this.timers.castingMs, () => {
      // 시간이 다 되면 안 고른 사람은 남은 배역에 무작위로
      if (this.casting && !this.disposed) this.finishCasting(fillCasting(this.casting));
    });
    this.report({ phase: CASTING_PHASE, day: 0, deadline: this.deadlineAt, serverNow: Date.now(), result: '' });
    this.hooks.publish();
    this.scheduleCastingBots();
  }

  /** 배역이 다 정해졌다: 이제 범인·단서 배치를 정하고(setupMystery) 대본 읽기로 */
  private finishCasting(assignment: Record<string, string>): void {
    const c = this.casting!;
    this.casting = null;
    clearTimeout(this.phaseTimer);
    for (const t of this.botTimers) clearTimeout(t);
    this.botTimers.clear();
    this.state = createMystery({ scenario: c.scenario, players: c.players, seed: c.seed, assignment });
    this.afterChange();
  }

  /** 테스트 봇은 사람이 다 고른 뒤 남은 배역에서 무작위로 고른다 (봇이 사람보다 먼저 배역을 가져가지 않게) */
  private scheduleCastingBots(): void {
    if (this.paused) return; // 다시 움직일 때 setPaused(false) 가 건다
    for (const [seatId, bot] of this.bots) {
      const t = setTimeout(() => {
        this.botTimers.delete(t);
        if (this.disposed || !this.casting) return;
        const roleId = bot.cast?.(getCastingView(this.casting, seatId)) ?? null;
        if (roleId) this.cast(seatId, { type: 'pickRole', roleId });
      }, this.timers.aiActMs);
      this.botTimers.add(t);
    }
  }

  private afterChange(): void {
    const s = this.state;
    if (s.phase === 'ended' && s.result && !s.result.graded && !this.grading) void this.grade();
    const key = `${s.phase}|${s.round}`;
    const entering = key !== this.stepKey;
    if (entering) {
      this.stepKey = key;
      this.armTimer();
    }
    this.hooks.publish();
    if (entering) this.scheduleBots();
  }

  /** leftMs = 저장한 판을 이어 갈 때 남은 시간. 없으면 그 단계 시간 전부 */
  private armTimer(leftMs?: number): void {
    clearTimeout(this.phaseTimer);
    for (const t of this.botTimers) clearTimeout(t);
    this.botTimers.clear();
    const s = this.state;
    const sec = s.phase === 'ended' ? 0 : MYSTERY_SECONDS[s.phase];
    const ms = sec > 0 && leftMs !== undefined ? Math.max(1, leftMs) : sec * this.timers.secondMs;
    if (ms > 0) {
      const key = this.stepKey;
      this.setDeadline(ms, () => {
        if (this.stepKey === key) this.apply({ type: 'timeout' });
      });
    } else {
      this.onDeadline = null;
      this.deadlineAt = 0;
    }
    this.report({ phase: s.phase, day: s.round, deadline: ms > 0 ? this.deadlineAt : 0, serverNow: Date.now(), result: s.result ? 'done' : '' });
  }

  /** 단계 마감을 건다. 멈춰 있으면 시계를 걸지 않고 남은 시간만 들고 있는다 */
  private setDeadline(ms: number, fn: () => void): void {
    clearTimeout(this.phaseTimer);
    this.onDeadline = fn;
    if (this.paused) {
      this.pausedLeft = ms;
      this.deadlineAt = 0;
      return;
    }
    this.deadlineAt = Date.now() + ms;
    this.phaseTimer = setTimeout(() => {
      this.onDeadline = null;
      fn();
    }, ms);
  }

  /** 진행 칸을 알린다. 멈춘 동안에는 마감을 비워 화면의 시계가 서게 한다 */
  private report(p: Progress): void {
    this.lastProgress = p;
    this.hooks.progress(this.paused ? { ...p, deadline: 0 } : p);
  }

  /**
   * 사람이 나가면 판을 멈추고, 모두 돌아오면 남은 시간부터 이어 간다 (사용자 2026-12-08).
   * 멈춘 동안 시계·봇이 서고, 말하기 말고는 아무 행동도 받지 않는다
   */
  setPaused(on: boolean): void {
    if (this.disposed || this.ended || on === this.paused) return;
    if (on) {
      clearTimeout(this.phaseTimer);
      for (const t of this.botTimers) clearTimeout(t);
      this.botTimers.clear();
      this.pausedLeft = this.onDeadline ? Math.max(0, this.deadlineAt - Date.now()) : 0;
      this.paused = true;
    } else {
      this.paused = false;
      const fn = this.onDeadline;
      if (fn) this.setDeadline(this.pausedLeft, fn);
      if (this.casting) this.scheduleCastingBots();
      else if (!this.lineup) this.scheduleBots();
    }
    this.hooks.paused?.(on);
    if (this.lastProgress) this.report({ ...this.lastProgress, deadline: this.onDeadline ? this.deadlineAt : 0, serverNow: Date.now() });
    this.hooks.publish();
  }

  get isPaused(): boolean {
    return this.paused;
  }

  private scheduleBots(): void {
    if (this.state.phase === 'ended' || this.paused) return; // 다시 움직일 때 setPaused(false) 가 건다
    const key = this.stepKey;
    const talk = this.state.phase === 'opening' || this.state.phase === 'discuss';
    for (const [seatId, bot] of this.bots) {
      const delay = talk ? this.timers.aiSpeakMs + Math.random() * this.timers.aiSpeakJitterMs : this.timers.aiActMs;
      const t = setTimeout(() => {
        this.botTimers.delete(t);
        if (!this.disposed && this.stepKey === key) this.runBot(bot, seatId, key);
      }, delay);
      this.botTimers.add(t);
    }
  }

  /** 한 단계에서 여러 번 묻는다 (예: 이동한 뒤에야 숨길 단서가 보인다). 할 일이 없으면 멈춘다 */
  private runBot(bot: MysteryBot, seatId: string, key: string): void {
    for (let i = 0; i < 3; i++) {
      if (this.paused) return;
      let d: ReturnType<MysteryBot['decide']>;
      try {
        d = bot.decide(getMysteryView(this.state, seatId));
      } catch {
        return;
      }
      if (!d) return;
      const actions = Array.isArray(d) ? d : [d];
      for (const a of actions) {
        if (this.disposed || this.stepKey !== key) return;
        this.dispatch(seatId, a);
      }
      // 소개 줄은 한 번에 몰아 쓰지 않고 사이를 둔다
      if (this.state.phase === 'opening' && actions.some((a) => a.type === 'speak')) {
        const t = setTimeout(() => {
          this.botTimers.delete(t);
          if (!this.disposed && this.stepKey === key) this.runBot(bot, seatId, key);
        }, this.timers.aiSpeakMs + Math.random() * this.timers.aiSpeakJitterMs);
        this.botTimers.add(t);
        return;
      }
    }
  }
}

function toEngine(id: string, a: Exclude<ClientMysteryAction, { type: 'pickRole' }>): MysteryAction {
  switch (a.type) {
    case 'ready': return { type: 'ready', playerId: id };
    case 'unready': return { type: 'unready', playerId: id };
    case 'search': return { type: 'search', playerId: id, text: a.text };
    case 'speak': return { type: 'speak', playerId: id, text: a.text };
    case 'move': return { type: 'move', playerId: id, locationId: a.locationId };
    case 'addRound': return { type: 'addRound', playerId: id };
    case 'conclude': return { type: 'conclude', playerId: id };
    case 'reveal': return { type: 'reveal', playerId: id, clueId: a.clueId, ...('x' in a && a.x !== undefined && a.y !== undefined ? { x: a.x, y: a.y } : {}) };
    case 'place': return { type: 'place', playerId: id, itemId: a.itemId, x: a.x, y: a.y };
    case 'photo': return { type: 'photo', playerId: id, frame: a.frame };
    case 'accuse': return { type: 'accuse', playerId: id, targetId: a.targetId, ...(a.answer !== undefined ? { answer: a.answer } : {}) };
  }
}
