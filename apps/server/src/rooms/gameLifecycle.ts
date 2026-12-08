import { randomInt } from 'node:crypto';
import { ConfigError, type GameConfig, type GameMode, type Scenario } from '@mafia/engine';
import { createMysteryBot, type MysteryBot } from '../ai/mysteryBot.js';
import { createLlmBot, STYLES, TEMPERAMENTS } from '../ai/llmBot.js';
import { LlmError, openAiFromEnv, withBudget } from '../ai/openai.js';
import { createAnswerJudge } from '../ai/answerJudge.js';
import { createSearchJudge } from '../ai/searchJudge.js';
import { createStubBot, type Bot } from '../ai/stubBot.js';
import { limits, timers } from '../config.js';
import { GameSession, type SessionHooks } from '../game/GameSession.js';
import { MysterySession, type MysteryHooks, type SavedMystery } from '../game/MysterySession.js';
import type { AiPersona } from '../profile.js';
import type { MafiaState } from '../state.js';
import { currentRoles } from './lobby.js';

// 판 시작·대기실로 돌아가기: 세션을 만들고 방 상태의 진행 칸을 채우거나 비운다. AI·조사 판정 만드는 곳.

type Started<S> = { ok: true; session: S } | { ok: false; code: string };

/** 세션이 알려 주는 단계·날짜·마감을 동기화 방 상태에 옮긴다 */
export function applyProgress(st: MafiaState, p: { phase: string; day: number; deadline: number; serverNow: number; result: string }) {
  st.phase = p.phase;
  st.day = p.day;
  st.deadline = p.deadline;
  st.serverNow = p.serverNow;
  st.gameResult = p.result;
}

/** 마피아 한 판을 만든다 (아직 start 전). 인원 확인은 부르는 쪽이 한다 */
export function createMafiaSession(
  st: MafiaState,
  aiPersonas: Map<string, Pick<AiPersona, 'intro' | 'personality'>>,
  hooks: Omit<SessionHooks, 'progress'>,
): Started<GameSession> {
  const bots = new Map<string, Bot>();
  const names = new Map<string, string>();
  const roles = currentRoles(st);
  const makeBot = aiFactory();
  const config: GameConfig = {
    mode: st.mode as GameMode,
    ...(roles ? { roles } : {}),
    seed: randomInt(0, 2 ** 32),
    players: st.seats.map((s) => {
      names.set(s.id, s.nickname);
      if (s.isAI) bots.set(s.id, makeBot(aiPersonas.get(s.id)));
      return { id: s.id, name: s.nickname, isAI: s.isAI };
    }),
  };
  try {
    const session = new GameSession(
      config,
      { ...hooks, progress: (p) => applyProgress(st, p) },
      timers,
      bots,
      names,
      { nightSec: st.nightSec, daySec: st.daySec },
    );
    return { ok: true, session };
  } catch (e) {
    // 직접 정한 직업 구성이 지금 모인 인원에 안 맞는다 (마피아가 나머지보다 적지 않음)
    if (e instanceof ConfigError && e.code === 'invalid_roles') return { ok: false, code: 'roles_not_fit' };
    return { ok: false, code: 'invalid_config' };
  }
}

/** 머더 미스터리 한 판을 만든다 (아직 start 전) */
/** restore = 저장해 둔 판을 이어 간다 (사용자 2026-12-08) */
export function createMysterySession(st: MafiaState, scenario: Scenario, hooks: Omit<MysteryHooks, 'progress'>, restore?: SavedMystery): Started<MysterySession> {
  const bots = new Map<string, MysteryBot>();
  for (const s of st.seats) if (s.isAI) bots.set(s.id, createMysteryBot());
  try {
    const session = new MysterySession(
      {
        scenario,
        players: st.seats.map((s) => ({ id: s.id, name: s.nickname, isAI: s.isAI })),
        seed: randomInt(0, 2 ** 32),
      },
      { ...hooks, progress: (p) => applyProgress(st, p), paused: (on) => { st.paused = on; } },
      timers,
      bots,
      searchJudge(),
      answerJudge(),
      restore ? { restore } : { casting: true },
    );
    return { ok: true, session };
  } catch {
    return { ok: false, code: 'invalid_config' };
  }
}

/** 끝난 판의 진행 칸을 비운다. 자리 정리는 membership.dropAbsentHumans */
export function resetToLobby(st: MafiaState) {
  st.phase = '';
  st.day = 0;
  st.deadline = 0;
  st.gameResult = '';
  st.paused = false;
  // 페르소나는 판마다 다시 고른다
  for (const seat of st.seats) {
    seat.personaName = '';
    seat.personaPhoto = '';
  }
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

/** 머더 미스터리 지목 답 채점. OpenAI 키가 있으면 AI(판마다 호출 상한), 없으면 정답 낱말 비교. 실패하면 세션이 낱말 비교로 대신한다 */
function answerJudge() {
  const client = openAiFromEnv();
  let warned = 0;
  const judge = createAnswerJudge(client ? withBudget(client, limits.aiCallsPerGame) : null);
  return async (input: Parameters<typeof judge>[0]) => {
    try {
      return await judge(input);
    } catch (e) {
      // 답 글·키는 남기지 않는다
      if (warned++ < 5) console.warn(`answer judge: ${e instanceof LlmError ? e.code : 'error'} ${(e as Error).message}`);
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
