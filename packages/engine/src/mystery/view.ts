import { cluesFor } from './scenario.js';
import { culpritSide, hardOptions, hideable, introLines, theCase, triesLeft } from './rules.js';
import { OPENING_LINES, type MysteryMessage, type MysteryState, type MysteryView } from './types.js';

// 보기: 한 사람(또는 관전자·공개 = null)이 볼 수 있는 것만 걸러 낸다. 끝나기 전에는 진실·남의 비밀을 넣지 않는다

export function getMysteryView(s: MysteryState, viewerId: string | null): MysteryView {
  const roleOf = (roleId: string) => s.scenario.roles.find((r) => r.id === roleId)!;
  const clueText = (id: string) => s.scenario.clues.find((c) => c.id === id)!.text;
  const me = viewerId === null ? undefined : s.players.find((p) => p.id === viewerId);
  const c = theCase(s);
  let you: MysteryView['you'] = null;
  if (me) {
    const role = roleOf(me.roleId);
    const side = culpritSide(s, me.id);
    const loc = s.moves[me.id] ?? null;
    const mine = s.finds.filter((f) => f.playerId === me.id);
    you = {
      roleId: role.id,
      keywords: [...role.keywords],
      secret: role.secret,
      goals: (role.goals ?? []).map((g) => ({ id: g.id, text: g.text, done: !!s.holders[g.clueId]?.includes(me.id) })),
      talk: [...(role.talk ?? [])],
      ask: [...(role.ask ?? [])],
      culprit: me.roleId === c.roleId,
      accomplice: c.accompliceRoleId !== undefined && me.roleId === c.accompliceRoleId,
      ...(side ? { case: { motive: c.motive, weapon: c.weapon, method: c.method, timeline: [...c.timeline], cover: [...(c.cover ?? [])] } } : {}),
      move: s.phase === 'investigate' ? loc : null,
      hideOptions:
        side && s.phase === 'investigate' && loc && !s.hideDecided.includes(me.id)
          ? hideable(s, loc).map((id) => ({ id, text: clueText(id) }))
          : [],
      hideDecided: s.hideDecided.includes(me.id),
      canKill: s.murder && side && s.phase === 'investigate' && !!loc && !s.hideDecided.includes(me.id),
      killing: s.phase === 'investigate' && s.killers.includes(me.id),
      introLeft: s.phase === 'opening' ? Math.max(0, OPENING_LINES - introLines(s, me.id)) : 0,
      hid: Object.entries(s.hidden).filter(([, by]) => by === me.id).map(([id]) => ({ id, text: clueText(id) })),
      clues: mine.map((f) => ({
        id: f.clueId,
        text: clueText(f.clueId),
        round: f.round,
        locationId: f.locationId,
        revealed: s.revealed.some((r) => r.clueId === f.clueId),
      })),
      seen: s.visits
        .filter((v) => v.playerId === me.id)
        .map((v) => ({
          round: v.round,
          locationId: v.locationId,
          with: s.visits.filter((o) => o.round === v.round && o.locationId === v.locationId && o.playerId !== me.id).map((o) => o.playerId),
        })),
      here: loc && s.phase === 'investigate' ? Object.keys(s.moves).filter((id) => id !== me.id && s.moves[id] === loc) : [],
      triesLeft: s.phase === 'investigate' ? triesLeft(s, me.id) : 0,
      searching: s.phase === 'investigate' ? (s.pending[me.id] ?? null) : null,
      searches: s.searches
        .filter((x) => x.playerId === me.id)
        .map((x) => ({
          round: x.round,
          locationId: x.locationId,
          text: x.text,
          narration: x.narration,
          clue: x.clueId ? { id: x.clueId, text: clueText(x.clueId) } : null,
        })),
      vote: s.votes[me.id] ?? null,
    };
  }
  // 장소 대화는 그 라운드에 그 장소에 있던 사람만 본다. 끝나면 모두 (관전자도 끝나기 전에는 못 본다)
  const wasThere = (m: MysteryMessage) => {
    if (!m.locationId) return true;
    if (s.phase === 'ended') return true;
    if (!me) return false;
    if (m.round === s.round && s.phase === 'investigate') return s.moves[me.id] === m.locationId;
    return s.visits.some((v) => v.round === m.round && v.playerId === me.id && v.locationId === m.locationId);
  };
  const ended = s.phase === 'ended' && s.result;
  return {
    viewerId: me ? me.id : null,
    story: {
      id: s.scenario.id,
      title: s.scenario.title,
      intro: s.scenario.intro,
      rounds: s.scenario.rounds,
      ...(s.scenario.lineup ? { lineup: s.scenario.lineup } : {}),
      map: { ...(s.scenario.map.image ? { image: s.scenario.map.image } : {}), locations: s.scenario.map.locations.map((l) => ({ ...l })) },
    },
    match: s.match,
    difficulty: s.difficulty,
    murder: s.murder,
    phase: s.phase,
    round: s.round,
    players: s.players.map((p) => {
      const r = roleOf(p.roleId);
      return { id: p.id, name: p.name, isAI: p.isAI, alive: p.alive, role: { id: r.id, name: r.name, profile: r.profile } };
    }),
    deaths: s.deaths.map((d) => ({ ...d })),
    you,
    ready: [...s.ready],
    moved: s.phase === 'investigate' ? Object.keys(s.moves) : [],
    voted: s.phase === 'accuse' || s.phase === 'revote' ? Object.keys(s.votes) : [],
    revealed: s.revealed.map((r) => ({ id: r.clueId, text: clueText(r.clueId), by: r.by })),
    alerts: s.alerts.map((a) => ({ round: a.round, playerIds: [...a.playerIds] })),
    messages: s.messages.filter(wasThere).map((m) => ({ ...m })),
    accuse: {
      candidates: s.candidates ? [...s.candidates] : null,
      options: s.difficulty === 'hard' ? hardOptions(s.scenario) : null,
    },
    result: ended
      ? {
          ...s.result!,
          winners: [...s.result!.winners],
          scores: s.result!.scores.map((x) => ({ ...x, goals: [...x.goals] })),
          culpritRoleId: c.roleId,
          motive: c.motive,
          weapon: c.weapon,
          method: c.method,
          timeline: [...c.timeline],
          ending: c.ending,
          hard: c.hard ? { evidence: c.hard.evidence.answer, method: c.hard.method.answer } : null,
          clues: cluesFor(s.scenario, s.setup.culprit).map((cl) => ({
            id: cl.id,
            text: cl.text,
            locationId: s.setup.placements[cl.id] ?? null,
            holders: [...(s.holders[cl.id] ?? [])],
            hidden: cl.id in s.hidden,
            pointsTo: cl.pointsTo,
          })),
          roles: s.players.map((p) => ({ playerId: p.id, roleId: p.roleId, secret: roleOf(p.roleId).secret })),
          votes: Object.fromEntries(Object.entries(s.votes).map(([k, v]) => [k, { ...v }])),
        }
      : null,
  };
}
