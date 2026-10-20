import {
  MYSTERY_SECONDS,
  applyMystery,
  createMystery,
  getMysteryView,
  type MysteryAction,
  type MysteryConfig,
  type MysteryState,
  type MysteryView,
} from '@mafia/engine';
import type { MysteryBot, MysteryBotAction } from '../ai/mysteryBot.js';
import type { timers as TimerConfig } from '../config.js';
import { limits } from '../config.js';
import type { Outcome } from './GameSession.js';

/** 클라이언트가 보낼 수 있는 것 = 봇과 같다 (자리 id 는 서버가 붙인다) */
export type ClientMysteryAction = MysteryBotAction | { type: 'unready' };

export interface MysteryHooks {
  publish(): void;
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

  constructor(
    config: MysteryConfig,
    private readonly hooks: MysteryHooks,
    private readonly timers: typeof TimerConfig,
    private readonly bots: Map<string, MysteryBot>,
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
    if (a.type !== 'speak') return this.apply(toEngine(seatId, a));
    const now = Date.now();
    if (now - (this.lastSpeakAt.get(seatId) ?? -Infinity) < limits.chatIntervalMs) return { ok: false, code: 'rate_limited' };
    const r = this.apply(toEngine(seatId, a));
    if (r.ok) this.lastSpeakAt.set(seatId, now);
    return r;
  }

  private apply(action: MysteryAction): Outcome {
    if (this.disposed) return { ok: false, code: 'wrong_phase' };
    const r = applyMystery(this.state, action);
    if (!r.ok) return { ok: false, code: r.error };
    this.state = r.state;
    this.afterChange();
    return { ok: true };
  }

  private afterChange(): void {
    const s = this.state;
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
        this.apply(toEngine(seatId, a));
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
    case 'speak': return { type: 'speak', playerId: id, text: a.text };
    case 'move': return { type: 'move', playerId: id, locationId: a.locationId };
    case 'hide': return { type: 'hide', playerId: id, clueId: a.clueId };
    case 'kill': return { type: 'kill', playerId: id };
    case 'reveal': return { type: 'reveal', playerId: id, clueId: a.clueId };
    case 'accuse': return { type: 'accuse', playerId: id, targetId: a.targetId, ...(a.evidence !== undefined ? { evidence: a.evidence } : {}), ...(a.method !== undefined ? { method: a.method } : {}) };
  }
}
