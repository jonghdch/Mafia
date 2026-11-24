import { cluesFor } from './scenario.js';
import { culpritSide, introLines, lastRound, theCase } from './rules.js';
import { MYSTERY_MAX_ROUNDS, OPENING_LINES, type MysteryMessage, type MysteryState, type MysteryTableView, type MysteryView } from './types.js';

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
      goals: (role.goals ?? []).map((g) => ({ id: g.id, text: g.text, done: s.holder[g.clueId] === me.id })),
      talk: [...(role.talk ?? [])],
      ask: [...(role.ask ?? [])],
      culprit: me.roleId === c.roleId,
      accomplice: c.accompliceRoleId !== undefined && me.roleId === c.accompliceRoleId,
      ...(side ? { case: { motive: c.motive, weapon: c.weapon, method: c.method, timeline: [...c.timeline], cover: [...(c.cover ?? [])] } } : {}),
      move: s.phase === 'investigate' ? loc : null,
      introLeft: s.phase === 'opening' ? Math.max(0, OPENING_LINES - introLines(s, me.id)) : 0,
      clues: mine.map((f) => ({
        id: f.clueId,
        text: clueText(f.clueId),
        round: f.round,
        locationId: f.locationId,
        revealed: s.revealed.some((r) => r.clueId === f.clueId),
      })),
      // 라운드·장소마다 한 줄. 장소를 오가며 같은 곳에 또 가도 한 번, 같은 사람도 한 번
      seen: [...new Map(s.visits.filter((v) => v.playerId === me.id).map((v) => [`${v.round}|${v.locationId}`, v])).values()].map((v) => ({
        round: v.round,
        locationId: v.locationId,
        with: [...new Set(s.visits.filter((o) => o.round === v.round && o.locationId === v.locationId && o.playerId !== me.id).map((o) => o.playerId))],
      })),
      here: loc && s.phase === 'investigate' ? Object.keys(s.moves).filter((id) => id !== me.id && s.moves[id] === loc) : [],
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
      photos: s.photos
        .filter((x) => x.playerId === me.id)
        .map((x) => ({ id: x.id, round: x.round, locationId: x.locationId, frame: { ...x.frame }, revealed: s.table.some((t) => t.id === x.id) })),
      vote: s.votes[me.id] ?? null,
      answer: s.answers[me.id] ? { ...s.answers[me.id]!, marks: s.marks?.[me.id] ? { ...s.marks[me.id]! } : null } : null,
    };
  }
  // 장소 대화는 말할 때 그 장소에 있던 사람만 본다. 끝나면 모두 (관전자도 끝나기 전에는 못 본다)
  const wasThere = (m: MysteryMessage) => {
    if (!m.locationId) return true;
    if (s.phase === 'ended') return true;
    if (!me) return false;
    return m.to?.includes(me.id) ?? false;
  };
  const ended = s.phase === 'ended' && s.result;
  return {
    viewerId: me ? me.id : null,
    story: {
      id: s.scenario.id,
      title: s.scenario.title,
      intro: s.scenario.intro,
      rounds: s.rounds,
      ...(s.scenario.lineup ? { lineup: s.scenario.lineup } : {}),
      map: { ...(s.scenario.map.image ? { image: s.scenario.map.image } : {}), locations: s.scenario.map.locations.map((l) => ({ ...l })) },
    },
    phase: s.phase,
    round: s.round,
    players: s.players.map((p) => {
      const r = roleOf(p.roleId);
      return { id: p.id, name: p.name, isAI: p.isAI, role: { id: r.id, name: r.name, profile: r.profile } };
    }),
    you,
    ready: [...s.ready],
    moved: s.phase === 'investigate' ? Object.keys(s.moves) : [],
    lastRound: s.phase === 'discuss' && lastRound(s),
    canAddRound: s.phase === 'discuss' && lastRound(s) && s.rounds < MYSTERY_MAX_ROUNDS,
    voted: s.phase === 'accuse' ? Object.keys(s.votes) : [],
    revealed: s.revealed.map((r) => ({ id: r.clueId, text: clueText(r.clueId), by: r.by })),
    table: s.table.map((p): MysteryTableView => {
      const ph = s.photos.find((x) => x.id === p.id);
      if (ph) return { ...p, kind: 'photo', round: ph.round, locationId: ph.locationId, frame: { ...ph.frame } };
      const f = s.finds.find((x) => x.clueId === p.id);
      return { ...p, kind: 'clue', text: clueText(p.id), round: f?.round ?? 0, locationId: f?.locationId ?? '' };
    }),
    messages: s.messages.filter(wasThere).map(({ to: _, ...m }) => m),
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
          clues: cluesFor(s.scenario, s.setup.culprit).map((cl) => ({
            id: cl.id,
            text: cl.text,
            locationId: s.setup.placements[cl.id] ?? null,
            holder: s.holder[cl.id] ?? null,
            pointsTo: cl.pointsTo,
          })),
          roles: s.players.map((p) => ({ playerId: p.id, roleId: p.roleId, secret: roleOf(p.roleId).secret })),
          votes: Object.fromEntries(Object.entries(s.votes).map(([k, v]) => [k, { ...v }])),
        }
      : null,
  };
}
