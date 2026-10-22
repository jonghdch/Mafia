import { describe, expect, it } from 'vitest';
import {
  ConfigError,
  ROLE_TABLE,
  applyAction,
  createGame,
  getPlayerView,
  getPublicView,
  type Action,
  type GameState,
  type Role,
} from '../src/index.js';

const seats = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ id: `p${i + 1}`, name: `P${i + 1}`, isAI: i > 0 }));
const mk = (n = 6, seed = 1, maxDays?: number, mode?: 'classic' | 'basic') =>
  createGame({ players: seats(n), seed, ...(maxDays ? { maxDays } : {}), ...(mode ? { mode } : {}) });

function go(s: GameState, a: Action): GameState {
  const r = applyAction(s, a);
  if (!r.ok) throw new Error(`unexpected ${r.error} for ${a.type}`);
  return r.state;
}
const err = (s: GameState, a: Action) => {
  const r = applyAction(s, a);
  if (r.ok) throw new Error('expected error');
  return r.error;
};
const ids = (s: GameState, role: Role) => s.players.filter((p) => p.role === role).map((p) => p.id);
const alive = (s: GameState) => s.players.filter((p) => p.alive).map((p) => p.id);
const one = (s: GameState, role: Role) => ids(s, role)[0]!;
const rolesOf = (s: GameState) => s.players.map((p) => p.role);

function toNight(s: GameState): GameState {
  return go(s, { type: 'timeout' });
}
function toMorning(s: GameState, victim?: string): GameState {
  if (victim) s = go(s, { type: 'mafiaTarget', actorId: one(s, 'mafia'), targetId: victim });
  return go(s, { type: 'resolveNight' });
}
/** 아침 → 투표 단계까지 (대화 단계는 시간 초과로 넘김) */
function toVote(s: GameState): GameState {
  s = go(s, { type: 'startDay' });
  while (s.phase === 'free_talk' || s.phase === 'discussion') s = go(s, { type: 'endChat' });
  return s;
}
/** 투표 단계에서 target 을 처형까지 몬다 (클래식: 지목 → 최후의 발언 → 나머지 전원 찬성) */
function execute(s: GameState, targetId: string): GameState {
  for (const p of s.players) {
    if (p.alive && p.id !== targetId) s = go(s, { type: 'castVote', voterId: p.id, targetId });
  }
  s = go(s, { type: 'resolveVote' });
  if (s.phase === 'last_words') {
    s = go(s, { type: 'endChat' });
    for (const p of s.players) {
      if (p.alive && p.id !== s.nominee) s = go(s, { type: 'finalVote', voterId: p.id, approve: true });
    }
    s = go(s, { type: 'resolveFinalVote' });
  }
  return s;
}
const nonMafiaOf = (s: GameState) => s.players.find((p) => p.alive && p.role !== 'mafia')!.id;

describe('config & roles', () => {
  for (const n of [5, 6, 7, 8]) {
    it(`role table for ${n} players`, () => {
      const s = mk(n);
      const count = (r: Role) => ids(s, r).length;
      expect({ mafia: count('mafia'), doctor: count('doctor'), police: count('police'), citizen: count('citizen') }).toEqual(
        ROLE_TABLE[n],
      );
      expect(s.phase).toBe('role_reveal');
      expect(s.day).toBe(1);
    });
  }
  it('rejects 4 and 9 players', () => {
    for (const n of [4, 9]) {
      expect(() => mk(n)).toThrow(ConfigError);
      try {
        mk(n);
      } catch (e) {
        expect((e as ConfigError).code).toBe('invalid_player_count');
      }
    }
  });
  it('rejects duplicate ids', () => {
    const players = seats(5);
    players[1]!.id = 'p1';
    try {
      createGame({ players, seed: 1 });
      throw new Error('should throw');
    } catch (e) {
      expect(e).toBeInstanceOf(ConfigError);
      expect((e as ConfigError).code).toBe('duplicate_player_id');
    }
  });
  it('is deterministic per seed and varies across seeds', () => {
    expect(rolesOf(mk(7, 42))).toEqual(rolesOf(mk(7, 42)));
    const variants = new Set(Array.from({ length: 20 }, (_, i) => rolesOf(mk(7, i)).join()));
    expect(variants.size).toBeGreaterThan(1);
  });
});

describe('role_reveal', () => {
  it('moves to night when all ready', () => {
    let s = mk(5);
    for (const p of s.players.slice(0, 4)) s = go(s, { type: 'ready', playerId: p.id });
    expect(s.phase).toBe('role_reveal');
    s = go(s, { type: 'ready', playerId: 'p5' });
    expect(s.phase).toBe('night');
  });
  it('unready takes a ready back while others are not ready yet', () => {
    let s = mk(5);
    s = go(s, { type: 'ready', playerId: 'p1' });
    s = go(s, { type: 'unready', playerId: 'p1' });
    expect(s.ready).not.toContain('p1');
    for (const p of s.players.slice(1)) s = go(s, { type: 'ready', playerId: p.id });
    expect(s.phase).toBe('role_reveal'); // p1 이 취소했으므로 아직
    s = go(s, { type: 'ready', playerId: 'p1' });
    expect(s.phase).toBe('night');
    expect(err(s, { type: 'unready', playerId: 'p1' })).toBe('wrong_phase');
  });
  it('moves to night on timeout', () => {
    expect(toNight(mk(5)).phase).toBe('night');
  });
  it('rejects unknown player and wrong phase', () => {
    const s = mk(5);
    expect(err(s, { type: 'ready', playerId: 'zzz' })).toBe('unknown_player');
    expect(err(s, { type: 'resolveNight' })).toBe('wrong_phase');
    expect(err(toNight(s), { type: 'timeout' })).toBe('wrong_phase');
  });
});

describe('night validation', () => {
  const s = toNight(mk(6, 3));
  const m = one(s, 'mafia');
  const d = one(s, 'doctor');
  const po = one(s, 'police');
  const c = one(s, 'citizen');
  it('wrong phase', () => {
    expect(err(mk(6), { type: 'mafiaTarget', actorId: m, targetId: c })).toBe('wrong_phase');
  });
  it('wrong role', () => {
    expect(err(s, { type: 'mafiaTarget', actorId: c, targetId: d })).toBe('wrong_role');
    expect(err(s, { type: 'doctorProtect', actorId: c, targetId: d })).toBe('wrong_role');
    expect(err(s, { type: 'policeInvestigate', actorId: c, targetId: d })).toBe('wrong_role');
  });
  it('unknown actor', () => {
    expect(err(s, { type: 'doctorProtect', actorId: 'nope', targetId: d })).toBe('unknown_player');
  });
  it('invalid targets', () => {
    const [m1, m2] = ids(s, 'mafia');
    expect(err(s, { type: 'mafiaTarget', actorId: m1!, targetId: m2! })).toBe('invalid_target');
    expect(err(s, { type: 'mafiaTarget', actorId: m1!, targetId: 'nope' })).toBe('invalid_target');
    expect(err(s, { type: 'policeInvestigate', actorId: po, targetId: po })).toBe('invalid_target');
    expect(err(s, { type: 'doctorProtect', actorId: d, targetId: 'nope' })).toBe('invalid_target');
  });
  it('doctor may protect self', () => {
    expect(applyAction(s, { type: 'doctorProtect', actorId: d, targetId: d }).ok).toBe(true);
  });
  it('dead actors and dead targets rejected', () => {
    let t = toNight(mk(8, 5));
    const victim = nonMafiaOf(t);
    t = toMorning(t, victim);
    t = toVote(t);
    t = go(t, { type: 'resolveVote' });
    expect(t.phase).toBe('night');
    const dead = t.players.find((p) => !p.alive)!;
    const mafia = one(t, 'mafia');
    expect(err(t, { type: 'mafiaTarget', actorId: mafia, targetId: dead.id })).toBe('invalid_target');
    expect(err(t, { type: 'doctorProtect', actorId: one(t, 'doctor'), targetId: dead.id })).toBe(
      dead.role === 'doctor' ? 'dead_actor' : 'invalid_target',
    );
  });
  it('dead actor error', () => {
    let t = toNight(mk(8, 5));
    const doc = one(t, 'doctor');
    t = toMorning(t, doc);
    t = toVote(t);
    t = go(t, { type: 'resolveVote' });
    expect(err(t, { type: 'doctorProtect', actorId: doc, targetId: doc })).toBe('dead_actor');
  });
});

describe('night resolution', () => {
  it('kills the mafia target', () => {
    let s = toNight(mk(8, 2));
    const v = nonMafiaOf(s);
    s = toMorning(s, v);
    expect(s.phase).toBe('morning');
    expect(s.lastNightResult).toEqual({ killed: v, saved: false });
    expect(s.players.find((p) => p.id === v)).toMatchObject({ alive: false, death: 'killed', deathDay: 1 });
    expect(getPublicView(s).players.find((p) => p.id === v)).toMatchObject({ alive: false, death: 'killed', deathDay: 1 });
  });
  it('mafia can change their pick', () => {
    let s = toNight(mk(8, 2));
    const [a, b] = s.players.filter((p) => p.role !== 'mafia').map((p) => p.id);
    const m = one(s, 'mafia');
    s = go(s, { type: 'mafiaTarget', actorId: m, targetId: a! });
    s = go(s, { type: 'mafiaTarget', actorId: m, targetId: b! });
    expect(go(s, { type: 'resolveNight' }).lastNightResult?.killed).toBe(b);
  });
  it('plurality of mafia picks wins', () => {
    let s = toNight(mk(7, 4));
    const [m1, m2] = ids(s, 'mafia');
    const [a, b] = s.players.filter((p) => p.role !== 'mafia').map((p) => p.id);
    s = go(s, { type: 'mafiaTarget', actorId: m1!, targetId: a! });
    s = go(s, { type: 'mafiaTarget', actorId: m2!, targetId: a! });
    expect(b).toBeDefined();
    expect(go(s, { type: 'resolveNight' }).lastNightResult?.killed).toBe(a);
  });
  it('tie is broken by seed, deterministically, across both outcomes', () => {
    const outcomes = new Set<string>();
    for (let seed = 1; seed <= 40; seed++) {
      const run = () => {
        let s = toNight(mk(6, seed));
        const [m1, m2] = ids(s, 'mafia');
        const [a, b] = s.players.filter((p) => p.role !== 'mafia').map((p) => p.id);
        s = go(s, { type: 'mafiaTarget', actorId: m1!, targetId: a! });
        s = go(s, { type: 'mafiaTarget', actorId: m2!, targetId: b! });
        const k = go(s, { type: 'resolveNight' }).lastNightResult!.killed;
        expect([a, b]).toContain(k);
        return `${k === a ? 'first' : 'second'}`;
      };
      const r = run();
      expect(run()).toBe(r);
      outcomes.add(r);
    }
    expect(outcomes.size).toBe(2);
  });
  it('no mafia picks means no victim', () => {
    const s = toMorning(toNight(mk(6)));
    expect(s.lastNightResult).toEqual({ killed: null, saved: false });
    expect(alive(s)).toHaveLength(6);
  });
  it('doctor save blocks the kill', () => {
    let s = toNight(mk(8, 2));
    const v = nonMafiaOf(s);
    s = go(s, { type: 'doctorProtect', actorId: one(s, 'doctor'), targetId: v });
    s = toMorning(s, v);
    expect(s.lastNightResult).toEqual({ killed: null, saved: true });
    expect(alive(s)).toHaveLength(8);
    expect(getPublicView(s).lastNightResult).toEqual({ killed: null });
  });
  it('doctor protecting someone else does not save', () => {
    let s = toNight(mk(8, 2));
    const nm = s.players.filter((p) => p.role !== 'mafia').map((p) => p.id);
    s = go(s, { type: 'doctorProtect', actorId: one(s, 'doctor'), targetId: nm[0]! });
    s = toMorning(s, nm[1]!);
    expect(s.lastNightResult?.killed).toBe(nm[1]);
  });
  it('police result is visible only to police', () => {
    let s = toNight(mk(8, 7));
    const po = one(s, 'police');
    const mafia = one(s, 'mafia');
    s = go(s, { type: 'policeInvestigate', actorId: po, targetId: mafia });
    s = toMorning(s);
    expect(getPlayerView(s, po).you?.investigations).toEqual([{ day: 1, targetId: mafia, isMafia: true }]);
    for (const p of s.players.filter((x) => x.id !== po)) {
      expect(getPlayerView(s, p.id).you?.investigations).toBeUndefined();
    }
    expect(JSON.stringify(getPublicView(s))).not.toContain('isMafia');
  });
  it('police can clear a non-mafia', () => {
    let s = toNight(mk(8, 7));
    const c = one(s, 'citizen');
    s = go(s, { type: 'policeInvestigate', actorId: one(s, 'police'), targetId: c });
    s = toMorning(s);
    expect(s.investigations[0]?.isMafia).toBe(false);
  });
  it('keeps a police result when that target dies in the same night', () => {
    let s = toNight(mk(8, 7));
    const police = one(s, 'police');
    const target = one(s, 'citizen');
    s = go(s, { type: 'policeInvestigate', actorId: police, targetId: target });
    s = toMorning(s, target);
    expect(getPlayerView(s, police).you?.investigations).toEqual([{ day: 1, targetId: target, isMafia: false }]);
    expect(getPlayerView(s, police).players.find((p) => p.id === target)).toMatchObject({
      alive: false,
      death: 'killed',
      deathDay: 1,
    });
  });
  it('keeps dated mafia and doctor choices private to each actor', () => {
    let s = toNight(mk(8, 7));
    const mafia = one(s, 'mafia');
    const doctor = one(s, 'doctor');
    const attackTarget = one(s, 'citizen');
    s = go(s, { type: 'mafiaTarget', actorId: mafia, targetId: attackTarget });
    s = go(s, { type: 'doctorProtect', actorId: doctor, targetId: doctor });
    s = go(s, { type: 'resolveNight' });
    expect(getPlayerView(s, mafia).you?.nightActions).toEqual([{ day: 1, type: 'attack', targetId: attackTarget }]);
    expect(getPlayerView(s, doctor).you?.nightActions).toEqual([{ day: 1, type: 'protect', targetId: doctor }]);
    expect(getPlayerView(s, one(s, 'citizen')).you?.nightActions).toBeUndefined();
    expect(JSON.stringify(getPublicView(s))).not.toContain('nightActions');
  });
});

describe('chat phases', () => {
  const morning = (n = 6, seed = 9) => toMorning(toNight(mk(n, seed)));
  it('classic day opens with free_talk, then discussion, then vote (no turns)', () => {
    let s = go(morning(), { type: 'startDay' });
    expect(s.phase).toBe('free_talk');
    s = go(s, { type: 'endChat' });
    expect(s.phase).toBe('discussion');
    s = go(s, { type: 'endChat' });
    expect(s.phase).toBe('vote');
    expect(s.votes).toEqual({});
  });
  it('any alive player may speak at any time in free_talk and discussion', () => {
    let s = go(morning(), { type: 'startDay' });
    s = go(s, { type: 'speak', playerId: 'p3', text: '  안녕 ' });
    s = go(s, { type: 'speak', playerId: 'p3', text: '또' });
    s = go(s, { type: 'speak', playerId: 'p1', text: '나도' });
    s = go(s, { type: 'endChat' });
    s = go(s, { type: 'speak', playerId: 'p6', text: '토론' });
    expect(s.messages).toEqual([
      { day: 1, playerId: 'p3', text: '안녕' },
      { day: 1, playerId: 'p3', text: '또' },
      { day: 1, playerId: 'p1', text: '나도' },
      { day: 1, playerId: 'p6', text: '토론' },
    ]);
  });
  it('rejects bad text, unknown/dead players and the wrong phase', () => {
    const s = go(morning(), { type: 'startDay' });
    expect(err(s, { type: 'speak', playerId: 'p1', text: '   ' })).toBe('invalid_text');
    expect(err(s, { type: 'speak', playerId: 'p1', text: 'x'.repeat(501) })).toBe('invalid_text');
    expect(applyAction(s, { type: 'speak', playerId: 'p1', text: 'x'.repeat(500) }).ok).toBe(true);
    expect(err(s, { type: 'speak', playerId: 'nope', text: 'hi' })).toBe('unknown_player');
    expect(err(mk(6), { type: 'endChat' })).toBe('wrong_phase');
    expect(err(mk(6), { type: 'startDay' })).toBe('wrong_phase');
  });
  it('dead players cannot speak', () => {
    let s = toNight(mk(8, 2));
    const v = nonMafiaOf(s);
    s = go(toMorning(s, v), { type: 'startDay' });
    expect(err(s, { type: 'speak', playerId: v, text: 'hi' })).toBe('dead_actor');
  });
  it('the morning is open for talk too, so players can react to the night (사용자 2026-10-20)', () => {
    const s = go(morning(), { type: 'speak', playerId: 'p1', text: '누가 그랬지' });
    expect(s.phase).toBe('morning');
    expect(s.messages).toEqual([{ day: 1, playerId: 'p1', text: '누가 그랬지' }]);
  });
  it('speak is rejected once voting starts', () => {
    const s = toVote(morning());
    expect(err(s, { type: 'speak', playerId: 'p1', text: 'hi' })).toBe('wrong_phase');
  });
});

describe('suspicion marks (classic discussion)', () => {
  const inDiscussion = (n = 6, seed = 9) => {
    let s = go(toMorning(toNight(mk(n, seed))), { type: 'startDay' });
    return go(s, { type: 'endChat' });
  };
  it('one changeable mark per player, tallied live in every view, not a vote', () => {
    let s = inDiscussion();
    s = go(s, { type: 'suspect', playerId: 'p1', targetId: 'p2' });
    s = go(s, { type: 'suspect', playerId: 'p3', targetId: 'p2' });
    s = go(s, { type: 'suspect', playerId: 'p4', targetId: 'p5' });
    expect(getPublicView(s).suspicion).toEqual({ p2: 2, p5: 1 });
    expect(getPlayerView(s, 'p6').suspicion).toEqual({ p2: 2, p5: 1 });
    // changing the mark moves it instead of adding a second one
    s = go(s, { type: 'suspect', playerId: 'p1', targetId: 'p5' });
    expect(getPublicView(s).suspicion).toEqual({ p2: 1, p5: 2 });
    expect(getPlayerView(s, 'p1').mySuspect).toBe('p5');
    expect(getPlayerView(s, 'p3').mySuspect).toBe('p2');
    expect(getPlayerView(s, 'p6').mySuspect).toBeNull();
    // clearing
    s = go(s, { type: 'suspect', playerId: 'p1', targetId: null });
    expect(getPublicView(s).suspicion).toEqual({ p2: 1, p5: 1 });
    expect(getPlayerView(s, 'p1').mySuspect).toBeNull();
    // not a vote
    expect(s.votes).toEqual({});
  });
  it('only in classic discussion', () => {
    const base = go(toMorning(toNight(mk(6, 9))), { type: 'startDay' }); // free_talk
    expect(err(base, { type: 'suspect', playerId: 'p1', targetId: 'p2' })).toBe('wrong_phase');
    expect(err(toVote(toMorning(toNight(mk(6, 9)))), { type: 'suspect', playerId: 'p1', targetId: 'p2' })).toBe('wrong_phase');
    let b = go(toMorning(toNight(mk(6, 9, 10, 'basic'))), { type: 'startDay' });
    expect(b.phase).toBe('discussion');
    expect(err(b, { type: 'suspect', playerId: 'p1', targetId: 'p2' })).toBe('wrong_phase');
    b = go(b, { type: 'speak', playerId: 'p1', text: 'ok' });
    expect(b.messages).toHaveLength(1);
  });
  it('rejects self, dead or unknown targets and dead markers', () => {
    let s = toNight(mk(8, 2));
    const v = nonMafiaOf(s);
    s = go(go(toMorning(s, v), { type: 'startDay' }), { type: 'endChat' });
    const other = alive(s)[0]!;
    const other2 = alive(s)[1]!;
    expect(err(s, { type: 'suspect', playerId: other, targetId: other })).toBe('invalid_target');
    expect(err(s, { type: 'suspect', playerId: other, targetId: v })).toBe('invalid_target');
    expect(err(s, { type: 'suspect', playerId: other, targetId: 'nope' })).toBe('invalid_target');
    expect(err(s, { type: 'suspect', playerId: v, targetId: other2 })).toBe('dead_actor');
    expect(err(s, { type: 'suspect', playerId: 'nope', targetId: other2 })).toBe('unknown_player');
  });
  it('marks reset each day and are hidden outside discussion', () => {
    let s = inDiscussion();
    s = go(s, { type: 'suspect', playerId: 'p1', targetId: 'p2' });
    s = go(s, { type: 'endChat' }); // vote
    expect(getPublicView(s).suspicion).toEqual({});
    s = go(s, { type: 'resolveVote' }); // nobody voted: straight to night
    expect(s.phase).toBe('night');
    s = go(toMorning(s), { type: 'startDay' });
    s = go(s, { type: 'endChat' });
    expect(s.day).toBe(2);
    expect(getPublicView(s).suspicion).toEqual({});
    expect(getPlayerView(s, 'p1').mySuspect).toBeNull();
  });
});

describe('vote (classic = nomination)', () => {
  const voteState = (n = 6, seed = 1) => toVote(toMorning(toNight(mk(n, seed))));
  it('plurality nominates; the nominee goes to last_words, nobody is executed yet', () => {
    let s = voteState();
    s = go(s, { type: 'castVote', voterId: 'p1', targetId: 'p2' });
    s = go(s, { type: 'castVote', voterId: 'p3', targetId: 'p2' });
    s = go(s, { type: 'castVote', voterId: 'p4', targetId: 'p5' });
    s = go(s, { type: 'castVote', voterId: 'p6', targetId: null });
    s = go(s, { type: 'resolveVote' });
    expect(s.lastVoteResult).toEqual({ executed: null, nominee: 'p2', tally: { p2: 2, p5: 1 } });
    expect(s.nominee).toBe('p2');
    expect(s.phase).toBe('last_words');
    expect(alive(s)).toHaveLength(6);
    expect(getPublicView(s).nominee).toBe('p2');
    expect(s.votes).toEqual({});
  });
  it('can change vote', () => {
    let s = voteState();
    s = go(s, { type: 'castVote', voterId: 'p1', targetId: 'p2' });
    s = go(s, { type: 'castVote', voterId: 'p1', targetId: 'p3' });
    expect(go(s, { type: 'resolveVote' }).lastVoteResult?.tally).toEqual({ p3: 1 });
  });
  it('a tie nominates nobody and goes straight to night', () => {
    let s = voteState();
    s = go(s, { type: 'castVote', voterId: 'p1', targetId: 'p2' });
    s = go(s, { type: 'castVote', voterId: 'p3', targetId: 'p4' });
    s = go(s, { type: 'resolveVote' });
    expect(s.lastVoteResult).toEqual({ executed: null, nominee: null, tally: { p2: 1, p4: 1 } });
    expect(s.nominee).toBeNull();
    expect(alive(s)).toHaveLength(6);
    expect(s.phase).toBe('night');
    expect(s.day).toBe(2);
  });
  it('all abstain / no votes nominate nobody', () => {
    let s = voteState();
    for (const p of s.players) s = go(s, { type: 'castVote', voterId: p.id, targetId: null });
    s = go(s, { type: 'resolveVote' });
    expect(s.lastVoteResult).toEqual({ executed: null, nominee: null, tally: {} });
    expect(s.phase).toBe('night');
    expect(go(voteState(), { type: 'resolveVote' }).lastVoteResult?.nominee).toBeNull();
  });
  it('rejects self-vote, unknown/dead target, wrong phase', () => {
    const s = voteState();
    expect(err(s, { type: 'castVote', voterId: 'p1', targetId: 'p1' })).toBe('invalid_target');
    expect(err(s, { type: 'castVote', voterId: 'p1', targetId: 'nope' })).toBe('invalid_target');
    expect(err(s, { type: 'castVote', voterId: 'nope', targetId: 'p1' })).toBe('unknown_player');
    expect(err(mk(6), { type: 'castVote', voterId: 'p1', targetId: 'p2' })).toBe('wrong_phase');
    expect(err(mk(6), { type: 'resolveVote' })).toBe('wrong_phase');
  });
  it('dead cannot vote or be voted', () => {
    let s = toNight(mk(8, 2));
    const v = nonMafiaOf(s);
    s = toVote(toMorning(s, v));
    const other = alive(s).find((id) => id !== v)!;
    expect(err(s, { type: 'castVote', voterId: v, targetId: other })).toBe('dead_actor');
    expect(err(s, { type: 'castVote', voterId: other, targetId: v })).toBe('invalid_target');
  });
});

describe('last_words and final_vote (classic)', () => {
  const nominated = (nominee = 'p2', n = 6, seed = 1) => {
    let s = toVote(toMorning(toNight(mk(n, seed))));
    for (const p of s.players) if (p.id !== nominee) s = go(s, { type: 'castVote', voterId: p.id, targetId: nominee });
    return go(s, { type: 'resolveVote' });
  };
  const toFinal = (nominee = 'p2', n = 6, seed = 1) => go(nominated(nominee, n, seed), { type: 'endChat' });
  it('only the nominee may speak in last_words', () => {
    let s = nominated();
    expect(s.phase).toBe('last_words');
    expect(err(s, { type: 'speak', playerId: 'p1', text: '내 말도 들어' })).toBe('not_nominee');
    expect(err(s, { type: 'speak', playerId: 'p2', text: '  ' })).toBe('invalid_text');
    s = go(s, { type: 'speak', playerId: 'p2', text: '저는 시민입니다' });
    s = go(s, { type: 'speak', playerId: 'p2', text: '믿어주세요' });
    expect(s.messages.map((m) => m.playerId)).toEqual(['p2', 'p2']);
    expect(err(s, { type: 'castVote', voterId: 'p1', targetId: 'p3' })).toBe('wrong_phase');
  });
  it('last_words ends by endChat and opens final_vote', () => {
    const s = toFinal();
    expect(s.phase).toBe('final_vote');
    expect(s.finalVotes).toEqual({});
    expect(getPublicView(s).nominee).toBe('p2');
    expect(err(s, { type: 'speak', playerId: 'p2', text: 'x' })).toBe('wrong_phase');
  });
  it('executes when approvals are more than half of eligible voters (alive minus nominee)', () => {
    // 6 alive, eligible 5: 3 approve > 2.5
    let s = toFinal();
    for (const id of ['p1', 'p3', 'p4']) s = go(s, { type: 'finalVote', voterId: id, approve: true });
    for (const id of ['p5', 'p6']) s = go(s, { type: 'finalVote', voterId: id, approve: false });
    s = go(s, { type: 'resolveFinalVote' });
    expect(s.lastFinalVote).toEqual({ nominee: 'p2', approve: 3, reject: 2, executed: 'p2' });
    expect(s.players.find((p) => p.id === 'p2')!.alive).toBe(false);
    expect(s.nominee).toBeNull();
    if (s.phase !== 'ended') {
      expect(s.phase).toBe('night');
      expect(s.day).toBe(2);
    }
  });
  it('spares the nominee at exactly half and when abstentions leave approvals short', () => {
    // 8 alive, eligible 7: 3 approve is not enough, 4 is
    let s = toFinal('p2', 8, 1);
    for (const id of ['p1', 'p3', 'p4']) s = go(s, { type: 'finalVote', voterId: id, approve: true });
    for (const id of ['p5']) s = go(s, { type: 'finalVote', voterId: id, approve: false });
    // p6 p7 p8 abstain: approvals 3 of 7 -> spared (abstain is not approve)
    let spared = go(s, { type: 'resolveFinalVote' });
    expect(spared.lastFinalVote).toEqual({ nominee: 'p2', approve: 3, reject: 1, executed: null });
    expect(spared.players.every((p) => p.alive)).toBe(true);
    expect(spared.phase).toBe('night');
    expect(spared.day).toBe(2);
    // 6 alive, eligible 5: 2 approve is not a majority
    let t = toFinal();
    t = go(t, { type: 'finalVote', voterId: 'p1', approve: true });
    t = go(t, { type: 'finalVote', voterId: 'p3', approve: true });
    expect(go(t, { type: 'resolveFinalVote' }).lastFinalVote?.executed).toBeNull();
    // nobody votes
    expect(go(toFinal(), { type: 'resolveFinalVote' }).lastFinalVote).toEqual({ nominee: 'p2', approve: 0, reject: 0, executed: null });
    // with 7 alive, eligible 6: exactly 3 approvals is half, not more
    let h = toFinal('p2', 7, 1);
    for (const id of ['p1', 'p3', 'p4']) h = go(h, { type: 'finalVote', voterId: id, approve: true });
    expect(go(h, { type: 'resolveFinalVote' }).lastFinalVote?.executed).toBeNull();
    h = toFinal('p2', 7, 1);
    for (const id of ['p1', 'p3', 'p4', 'p5']) h = go(h, { type: 'finalVote', voterId: id, approve: true });
    expect(go(h, { type: 'resolveFinalVote' }).lastFinalVote?.executed).toBe('p2');
  });
  it('a vote can be changed; the nominee, the dead and strangers cannot vote', () => {
    let s = toNight(mk(8, 2));
    const victim = nonMafiaOf(s);
    s = toMorning(s, victim);
    s = toVote(s);
    const [a, b, c] = alive(s);
    for (const p of s.players) if (p.alive && p.id !== a) s = go(s, { type: 'castVote', voterId: p.id, targetId: a! });
    s = go(go(s, { type: 'resolveVote' }), { type: 'endChat' });
    expect(s.phase).toBe('final_vote');
    expect(err(s, { type: 'finalVote', voterId: a!, approve: true })).toBe('is_nominee');
    expect(err(s, { type: 'finalVote', voterId: victim, approve: true })).toBe('dead_actor');
    expect(err(s, { type: 'finalVote', voterId: 'nope', approve: true })).toBe('unknown_player');
    s = go(s, { type: 'finalVote', voterId: b!, approve: true });
    s = go(s, { type: 'finalVote', voterId: b!, approve: false });
    s = go(s, { type: 'finalVote', voterId: c!, approve: true });
    expect(s.finalVotes).toEqual({ [b!]: false, [c!]: true });
    expect(err(toNight(mk(6)), { type: 'finalVote', voterId: 'p1', approve: true })).toBe('wrong_phase');
    expect(err(toNight(mk(6)), { type: 'resolveFinalVote' })).toBe('wrong_phase');
  });
  it('the executed role stays hidden in classic until the game ends', () => {
    let s = toVote(toMorning(toNight(mk(8, 5))));
    const target = s.players.find((p) => p.alive && p.role !== 'mafia')!.id;
    s = execute(s, target);
    const viewer = s.players.find((p) => p.id !== target)!.id;
    for (const v of [getPlayerView(s, viewer), getPublicView(s)]) {
      expect(v.players.find((p) => p.id === target)!.alive).toBe(false);
      expect(v.players.every((p) => p.role === undefined)).toBe(true);
    }
  });
  it('a win after the final vote ends the game; the last day ends in a draw when the nominee is spared', () => {
    let s = toVote(toMorning(toNight(mk(5, 3))));
    s = execute(s, one(s, 'mafia'));
    expect(s.phase).toBe('ended');
    expect(s.result).toBe('citizens');
    let d = toVote(toMorning(toNight(mk(8, 1, 1))));
    for (const p of d.players) if (p.id !== 'p2') d = go(d, { type: 'castVote', voterId: p.id, targetId: 'p2' });
    d = go(go(d, { type: 'resolveVote' }), { type: 'endChat' });
    d = go(d, { type: 'resolveFinalVote' });
    expect(d.phase).toBe('ended');
    expect(d.result).toBe('draw');
  });
});

describe('basic mode day', () => {
  const bmk = (n = 6, seed = 1, maxDays = 10) => mk(n, seed, maxDays, 'basic');
  it('startDay goes to discussion, then vote, no last words / final vote', () => {
    let s = go(toMorning(toNight(bmk())), { type: 'startDay' });
    expect(s.phase).toBe('discussion');
    s = go(s, { type: 'speak', playerId: 'p4', text: '시작' });
    s = go(s, { type: 'endChat' });
    expect(s.phase).toBe('vote');
    expect(err(s, { type: 'resolveFinalVote' })).toBe('wrong_phase');
  });
  it('the top vote-getter is executed at once and the role is revealed to everyone', () => {
    let s = toVote(toMorning(toNight(bmk(6, 1))));
    const target = s.players.find((p) => p.id !== 'p1' && p.role === 'citizen')!;
    for (const p of s.players) if (p.id !== target.id) s = go(s, { type: 'castVote', voterId: p.id, targetId: target.id });
    s = go(s, { type: 'resolveVote' });
    expect(s.lastVoteResult).toEqual({ executed: target.id, nominee: target.id, tally: { [target.id]: 5 } });
    expect(s.players.find((p) => p.id === target.id)!.alive).toBe(false);
    if (s.phase !== 'ended') expect(s.phase).toBe('night');
    for (const v of [getPublicView(s), getPlayerView(s, 'p1')]) {
      const e = v.players.find((p) => p.id === target.id)!;
      expect(e.role).toBe('citizen');
      expect(v.players.filter((p) => p.id !== target.id).every((p) => p.role === undefined || v.phase === 'ended')).toBe(true);
    }
  });
  it('night-killed roles stay hidden while the executed one is shown', () => {
    let s = toNight(bmk(7, 3));
    const mafia = ids(s, 'mafia')[0]!;
    const victim = s.players.find((p) => p.role === 'citizen')!.id;
    s = go(s, { type: 'mafiaTarget', actorId: mafia, targetId: victim });
    s = toVote(go(s, { type: 'resolveNight' }));
    const target = s.players.find((p) => p.alive && p.role === 'citizen')!.id;
    s = execute(s, target);
    if (s.phase !== 'ended') {
      const v = getPublicView(s);
      expect(v.players.find((p) => p.id === victim)!.role).toBeUndefined();
      expect(v.players.find((p) => p.id === target)!.role).toBe('citizen');
    }
  });
  it('a tie executes nobody and goes to night', () => {
    let s = toVote(toMorning(toNight(bmk())));
    s = go(s, { type: 'castVote', voterId: 'p1', targetId: 'p2' });
    s = go(s, { type: 'castVote', voterId: 'p3', targetId: 'p4' });
    s = go(s, { type: 'resolveVote' });
    expect(s.lastVoteResult).toEqual({ executed: null, nominee: null, tally: { p2: 1, p4: 1 } });
    expect(s.phase).toBe('night');
    expect(s.day).toBe(2);
    expect(alive(s)).toHaveLength(6);
  });
});

describe('win conditions', () => {
  it('citizens win when the last mafia is executed', () => {
    let s = toVote(toMorning(toNight(mk(5, 3))));
    s = execute(s, one(s, 'mafia'));
    expect(s.phase).toBe('ended');
    expect(s.result).toBe('citizens');
  });
  it('mafia win after night when mafia >= others', () => {
    // 5 players: 1 mafia vs 4. Execute 2 innocents via votes, then kill one at night.
    let s = mk(5, 3);
    const m = one(s, 'mafia');
    s = toNight(s);
    s = toVote(toMorning(s)); // day 1 no kill
    const [a] = s.players.filter((p) => p.role !== 'mafia');
    s = execute(s, a!.id); // 1 mafia vs 3
    expect(s.phase).toBe('night');
    const t = nonMafiaOf(s);
    s = go(s, { type: 'mafiaTarget', actorId: m, targetId: t });
    s = go(s, { type: 'resolveNight' }); // 1 vs 2 -> continue
    expect(s.phase).toBe('morning');
    s = toVote(s);
    const t2 = nonMafiaOf(s);
    s = go(s, { type: 'resolveVote' }); // nobody
    s = go(s, { type: 'mafiaTarget', actorId: m, targetId: t2 });
    s = go(s, { type: 'resolveNight' }); // 1 vs 1 -> mafia
    expect(s.phase).toBe('ended');
    expect(s.result).toBe('mafia');
  });
  it('mafia win after vote: execute innocent at parity edge', () => {
    // 6 players: 2 mafia, 4 others. Kill one at night (2v3), then execute one innocent (2v2).
    let s = toNight(mk(6, 11));
    const t = nonMafiaOf(s);
    s = toVote(toMorning(s, t));
    expect(s.phase).toBe('vote');
    s = execute(s, nonMafiaOf(s));
    expect(s.phase).toBe('ended');
    expect(s.result).toBe('mafia');
  });
  it('draw at maxDays', () => {
    let s = toNight(mk(8, 1, 2));
    s = toVote(toMorning(s));
    s = go(s, { type: 'resolveVote' });
    expect(s.phase).toBe('night');
    expect(s.day).toBe(2);
    s = toVote(toMorning(s));
    s = go(s, { type: 'resolveVote' });
    expect(s.phase).toBe('ended');
    expect(s.result).toBe('draw');
  });
  it('no actions after ended', () => {
    let s = toNight(mk(8, 1, 1));
    s = go(toVote(toMorning(s)), { type: 'resolveVote' });
    expect(s.phase).toBe('ended');
    expect(err(s, { type: 'resolveVote' })).toBe('wrong_phase');
  });
});

describe('views', () => {
  const roles: Role[] = ['mafia', 'doctor', 'police', 'citizen'];
  it('never leaks other roles before ended', () => {
    const s = mk(8, 13);
    for (const viewer of s.players) {
      const v = getPlayerView(s, viewer.id);
      expect(v.you?.role).toBe(viewer.role);
      expect(v.players.every((p) => p.role === undefined)).toBe(true);
      expect(Object.keys(v)).not.toContain('night');
      for (const other of s.players.filter((p) => p.id !== viewer.id)) {
        // the only other role info allowed is mafia teammate ids for mafia
        if (viewer.role === 'mafia' && other.role === 'mafia') continue;
        expect(v.you).not.toHaveProperty('teammates', expect.arrayContaining([other.id]));
      }
    }
    for (const r of roles) expect(ids(s, r).length).toBeGreaterThan(0);
  });
  it('mafia see only mafia teammates', () => {
    const s = mk(8, 13);
    const [m1, m2] = ids(s, 'mafia');
    expect(getPlayerView(s, m1!).you?.teammates).toEqual([m2]);
    expect(getPlayerView(s, one(s, 'doctor')).you?.teammates).toBeUndefined();
  });
  it('public view has no roles at all before ended', () => {
    const v = getPublicView(mk(6));
    expect(v.you).toBeNull();
    expect(v.mode).toBe('classic');
    expect(v.players.every((p) => !('role' in p))).toBe(true);
  });
  it('dead players roles stay hidden until ended, then all revealed', () => {
    let s = toNight(mk(8, 2));
    const victim = nonMafiaOf(s);
    s = toMorning(s, victim);
    const v = getPlayerView(s, one(s, 'mafia'));
    expect(v.players.find((p) => p.id === victim)).toEqual(expect.not.objectContaining({ role: expect.anything() }));
    s = go(toVote(s), { type: 'resolveVote' });
    expect(s.phase).toBe('night');
    let e = toNight(mk(8, 1, 1));
    e = go(toVote(toMorning(e)), { type: 'resolveVote' });
    expect(e.phase).toBe('ended');
    for (const viewer of e.players) {
      const ev = getPlayerView(e, viewer.id);
      expect(ev.players.map((p) => p.role)).toEqual(e.players.map((p) => p.role));
    }
    expect(getPublicView(e).players.map((p) => p.role)).toEqual(e.players.map((p) => p.role));
  });
});

describe('immutability', () => {
  function deepFreeze<T>(o: T): T {
    if (o && typeof o === 'object' && !Object.isFrozen(o)) {
      Object.freeze(o);
      Object.values(o).forEach(deepFreeze);
    }
    return o;
  }
  it('does not mutate input state for any action', () => {
    let s = mk(6, 3);
    // 밤 희생자는 p1~p3 밖에서 고른다 (아래에서 p1~p3 이 투표·발언한다)
    const victim = s.players.find((p) => p.role !== 'mafia' && !['p1', 'p2', 'p3'].includes(p.id))!.id;
    const actions = (st: GameState): Action[] => {
      const m = one(st, 'mafia');
      const nm = nonMafiaOf(st);
      return [
        { type: 'ready', playerId: 'p1' },
        { type: 'timeout' },
        { type: 'mafiaTarget', actorId: m, targetId: nm },
        { type: 'doctorProtect', actorId: one(st, 'doctor'), targetId: nm },
        { type: 'policeInvestigate', actorId: one(st, 'police'), targetId: m },
        { type: 'resolveNight' },
        { type: 'startDay' },
        { type: 'speak', playerId: st.nominee ?? 'p1', text: 'hello' },
        { type: 'suspect', playerId: 'p1', targetId: 'p2' },
        { type: 'endChat' },
        { type: 'castVote', voterId: 'p1', targetId: 'p2' },
        { type: 'resolveVote' },
        { type: 'finalVote', voterId: 'p1', approve: true },
        { type: 'resolveFinalVote' },
      ];
    };
    const walk: Action[] = [
      { type: 'timeout' },
      { type: 'mafiaTarget', actorId: one(s, 'mafia'), targetId: victim },
      { type: 'resolveNight' },
      { type: 'startDay' },
      { type: 'endChat' },
      { type: 'suspect', playerId: 'p1', targetId: 'p2' },
      { type: 'endChat' },
      { type: 'castVote', voterId: 'p1', targetId: 'p2' },
      { type: 'castVote', voterId: 'p3', targetId: 'p2' },
      { type: 'resolveVote' },
      { type: 'speak', playerId: 'p2', text: '마지막' },
      { type: 'endChat' },
    ];
    const check = () => {
      const snap = JSON.stringify(s);
      deepFreeze(s);
      for (const a of actions(s)) {
        const r = applyAction(s, a);
        expect(JSON.stringify(s)).toBe(snap);
        if (r.ok) expect(r.state).not.toBe(s);
      }
    };
    check();
    for (const a of walk) {
      s = go(s, a);
      check();
    }
    s = go(s, { type: 'finalVote', voterId: 'p1', approve: true });
    check();
  });
});
