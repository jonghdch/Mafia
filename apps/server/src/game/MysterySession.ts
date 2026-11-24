import {
  MYSTERY_SECONDS,
  applyMystery,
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
export type ClientMysteryAction = MysteryBotAction | { type: 'unready' };

export interface MysteryHooks {
  publish(): void;
  /** 그 자리 사람에게만 오류 코드를 보낸다 (예: 판정 실패) */
  notify(seatId: string, code: string): void;
  progress(p: { phase: string; day: number; deadline: number; serverNow: number; result: string }): void;
}

/**
 * 머더 미스터리 한 판. 엔진 상태와 시간·봇을 맡는다. 방은 검증한 요청만 넘긴다.
 * `timeout` 은 이 클래스만 보낸다.
 */
export class MysterySession {
  /** 보기를 보내는 메시지 이름 (마피아는 'view') */
  readonly viewChannel = 'mview';
  private state: MysteryState;
  private stepKey = '';
  private phaseTimer: NodeJS.Timeout | undefined;
  private botTimers = new Set<NodeJS.Timeout>();
  private lastSpeakAt = new Map<string, number>();
  private disposed = false;
  /** 참가자 소개 중이면 대본 읽기가 끝난 뒤의 상태를 들고 기다린다 (엔진은 아직 넘기지 않는다) */
  private lineup: MysteryState | null = null;

  constructor(
    config: MysteryConfig,
    private readonly hooks: MysteryHooks,
    private readonly timers: typeof TimerConfig,
    private readonly bots: Map<string, MysteryBot>,
    /** 조사 판정. 없으면 숨은 자리 낱말 비교 */
    private readonly judge: SearchJudge = async (i) => keywordJudge(i),
    /** 지목 답 채점. 없으면 정답 낱말 비교 */
    private readonly answerJudge: AnswerJudge = async (i) => keywordAnswerJudge(i),
  ) {
    this.state = createMystery(config);
  }

  start(): void {
    this.afterChange();
  }

  get snapshot(): MysteryState {
    return this.state;
  }

  get ended(): boolean {
    return this.state.phase === 'ended';
  }

  /** 참가자 소개 단계인가 (대본 읽기와 오프닝 사이) */
  /** 페르소나 이름으로 부른다 (사용자 2026-10-24). 대본 읽기 때만 부른다(부르는 쪽이 확인) */
  rename(seatId: string, name: string): void {
    this.state = { ...this.state, players: this.state.players.map((p) => (p.id === seatId ? { ...p, name } : p)) };
  }

  get inLineup(): boolean {
    return this.lineup !== null;
  }

  view(seatId: string): MysteryView {
    return getMysteryView(this.state, seatId);
  }

  publicView(): MysteryView {
    return getMysteryView(this.state, null);
  }

  dispose(): void {
    this.disposed = true;
    clearTimeout(this.phaseTimer);
    for (const t of this.botTimers) clearTimeout(t);
    this.botTimers.clear();
  }

  act(seatId: string, a: ClientMysteryAction): Outcome {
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
  private dispatch(seatId: string, a: ClientMysteryAction): Outcome {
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
    if (bot && this.stepKey === key) {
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
    const now = Date.now();
    this.phaseTimer = setTimeout(() => {
      const held = this.lineup;
      this.lineup = null;
      if (!held || this.disposed) return;
      this.state = held;
      this.afterChange();
    }, ms);
    this.hooks.progress({ phase: LINEUP_PHASE, day: this.state.round, deadline: now + ms, serverNow: now, result: '' });
    this.hooks.publish();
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

  private armTimer(): void {
    clearTimeout(this.phaseTimer);
    for (const t of this.botTimers) clearTimeout(t);
    this.botTimers.clear();
    const s = this.state;
    const sec = s.phase === 'ended' ? 0 : MYSTERY_SECONDS[s.phase];
    const ms = sec * this.timers.secondMs;
    const now = Date.now();
    if (ms > 0) {
      const key = this.stepKey;
      this.phaseTimer = setTimeout(() => {
        if (this.stepKey === key) this.apply({ type: 'timeout' });
      }, ms);
    }
    this.hooks.progress({ phase: s.phase, day: s.round, deadline: ms > 0 ? now + ms : 0, serverNow: now, result: s.result ? 'done' : '' });
  }

  private scheduleBots(): void {
    if (this.state.phase === 'ended') return;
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
      let d: ReturnType<MysteryBot['decide']>;
      try {
        d = bot.decide(this.view(seatId));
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

function toEngine(id: string, a: ClientMysteryAction): MysteryAction {
  switch (a.type) {
    case 'ready': return { type: 'ready', playerId: id };
    case 'unready': return { type: 'unready', playerId: id };
    case 'search': return { type: 'search', playerId: id, text: a.text };
    case 'speak': return { type: 'speak', playerId: id, text: a.text };
    case 'move': return { type: 'move', playerId: id, locationId: a.locationId };
    case 'hide': return { type: 'hide', playerId: id, clueId: a.clueId };
    case 'reveal': return { type: 'reveal', playerId: id, clueId: a.clueId };
    case 'accuse': return { type: 'accuse', playerId: id, targetId: a.targetId, ...(a.answer !== undefined ? { answer: a.answer } : {}) };
  }
}
