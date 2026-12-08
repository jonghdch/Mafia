import { nextInt, shuffle } from '../rng.js';

/**
 * 머더 미스터리 이야기(시나리오) 형식. 작가(사용자)가 쓰고 서버에만 둔다 — 범인·비밀·단서가 들어 있다.
 * 설계 = docs/features/murder-mystery/design.md, 칸 설명 = docs/features/murder-mystery/spec.md
 */

export interface MapLocation {
  id: string;
  name: string;
  /** 지도 그림 위 위치(%, 왼쪽 위가 0,0) */
  x: number;
  y: number;
  /**
   * 그 장소에 갔을 때 보여 줄 방 그림 주소 (선택, "/" 로 시작하는 경로 또는 https). 없으면 평면도에서 그 방만 잘라 보여 준다
   * (사용자 2026-10-23 "지도 사라지고 그 장소 이미지")
   */
  image?: string;
}

export interface RoleGoal {
  id: string;
  text: string;
  /** 지금은 "이 단서를 손에 넣기"만 자동으로 판정한다 */
  kind: 'obtain_clue';
  clueId: string;
}

export interface ScenarioRole {
  id: string;
  name: string;
  /** candidate = 판에 따라 범인이 될 수 있다 / accomplice = 공범 / innocent = 일반 */
  side: 'candidate' | 'accomplice' | 'innocent';
  /** 인원이 적으면 먼저 빠지는 배역 (일반 배역만) */
  optional?: boolean;
  keywords: string[];
  /** 모두에게 공개되는 기본 설정 */
  profile: string;
  /** 본인만 아는 비밀 */
  secret: string;
  goals?: RoleGoal[];
  /** 연기 도우미: 이렇게 말해 보세요 (예시 대사, 사용자 2026-10-20) */
  talk?: string[];
  /** 연기 도우미: 다른 배역에게 물어볼 것 */
  ask?: string[];
}

/** 범인 후보 한 명이 범인일 때의 사건 */
export interface CulpritCase {
  roleId: string;
  /** 이 사건에서 공범이 되는 배역 (선택) */
  accompliceRoleId?: string;
  motive: string;
  /** 범행 도구 (사용자 2026-10-23 "배역 설명에 동기랑 수법 사이에 범행도구 넣어") */
  weapon: string;
  method: string;
  timeline: string[];
  /** 엔딩 해설 기본 문장 (AI 가 실패하면 이대로) */
  ending: string;
  /** 연기 도우미(범인 쪽만): 의심받을 때 둘러댈 말 */
  cover?: string[];
}

export interface Clue {
  id: string;
  /**
   * 플레이어에게 보이는 기본 문장 (AI 가 각색한다). 찾은 물건 자체를 적어, 어느 숨은 자리(spots)에서 나와도 말이 되게 쓴다.
   * 다른 곳에 있는 물건을 이미 본 것처럼 쓰지 않는다 (사용자 2026-11-25: 장식장에서 "장부의 목록과 맞지 않는다"가 나와 장부가 갑자기 등장)
   */
  text: string;
  /** 시스템용 사실 메모 (플레이어에게 보이지 않는다) */
  fact: string;
  /** 이 단서가 가리키는 배역. 범인 유일성 검사에 쓴다. 아무도 안 가리키면 null */
  pointsTo: string | null;
  /** 어느 범인 후보일 때 쓰는 단서인가. 없으면 모든 사건에 쓴다 */
  cases?: string[];
  /** 놓일 수 있는 장소 후보. 판마다 하나를 고른다 */
  locations: string[];
  /**
   * 장소별로 이 단서가 숨은 자리 (예: { study: "책상 서랍 속" }). 플레이어가 글로 쓴 행동이 이 자리를 뒤져야 찾는다
   * (사용자 2026-10-23 "맞는 곳을 뒤져야 찾음"). 플레이어에게는 보이지 않고 판정하는 AI 만 본다. locations 마다 하나씩
   */
  spots: Record<string, string>;
}

export interface Scenario {
  id: string;
  title: string;
  /** 테스트용 이야기: 혼자 돌려 볼 수 있게 AI 자리를 허용한다 (실제 이야기는 사람만, 사용자 2026-10-20) */
  test?: boolean;
  theme: { id: string; label: string };
  /** 이야기 고르기 카드의 소개 */
  summary: string;
  /** 오프닝에서 모두에게 공개하는 사건 개요 */
  intro: string;
  /** 참가자 소개 화면 카드 위 한 줄 (선택, 80자 이내). 없으면 기본 문구 (사용자 2026-10-23 "머더 미스터리 스토리 각각에서 나오는 문구 다 다르게") */
  lineup?: string;
  players: { min: number; max: number };
  map: { image?: string; locations: MapLocation[] };
  roles: ScenarioRole[];
  culprits: CulpritCase[];
  clues: Clue[];
}

const MIN_CULPRIT_CLUES = 2;
/** 참가자 소개 문구 최대 길이 */
export const LINEUP_MAX = 80;

/** 형식 검사. 빈 배열이면 통과. 문장은 작가가 바로 고칠 수 있게 칸 경로를 앞에 붙인다 */
export function validateScenario(s: Scenario): string[] {
  const errs: string[] = [];
  const roleIds = new Set(s.roles.map((r) => r.id));
  const locIds = new Set(s.map.locations.map((l) => l.id));
  const clueIds = new Set(s.clues.map((c) => c.id));

  if (!s.id || !s.title) errs.push('id·title: 비어 있어요');
  if (s.lineup !== undefined && (!s.lineup.trim() || s.lineup.length > LINEUP_MAX)) errs.push(`lineup: 1~${LINEUP_MAX}자`);
  dupes(s.roles.map((r) => r.id)).forEach((d) => errs.push(`roles: 겹치는 id ${d}`));
  dupes(s.map.locations.map((l) => l.id)).forEach((d) => errs.push(`map.locations: 겹치는 id ${d}`));
  dupes(s.clues.map((c) => c.id)).forEach((d) => errs.push(`clues: 겹치는 id ${d}`));
  if (s.map.locations.length < 2) errs.push('map.locations: 장소는 2곳 이상');
  for (const l of s.map.locations) {
    if (l.image !== undefined && !/^(\/|https:\/\/)\S+$/.test(l.image)) errs.push(`map.locations.${l.id}.image: "/" 나 https:// 로 시작하는 주소만`);
  }

  const required = s.roles.filter((r) => !r.optional).length;
  if (s.players.min > s.players.max) errs.push('players: min 이 max 보다 커요');
  if (s.players.min < required) errs.push(`players.min: 꼭 필요한 배역 ${required}개보다 적어요`);
  if (s.players.max > s.roles.length) errs.push(`players.max: 배역 ${s.roles.length}개보다 많아요`);
  for (const r of s.roles) {
    if (r.optional && r.side !== 'innocent') errs.push(`roles.${r.id}: 빠질 수 있는 배역은 일반(innocent)만`);
    for (const g of r.goals ?? []) {
      if (!clueIds.has(g.clueId)) errs.push(`roles.${r.id}.goals.${g.id}: 없는 단서 ${g.clueId}`);
    }
  }

  // 범인 한 명 고정도 된다 (사용자 2026-12-08 "범인은 집사가 맞아")
  if (s.culprits.length < 1 || s.culprits.length > 3) errs.push('culprits: 범인 후보는 1~3명');
  for (const c of s.culprits) {
    const role = s.roles.find((r) => r.id === c.roleId);
    if (!role) errs.push(`culprits.${c.roleId}: 없는 배역`);
    else if (role.side !== 'candidate') errs.push(`culprits.${c.roleId}: 범인 후보(side=candidate) 배역이 아니에요`);
    if (c.accompliceRoleId !== undefined && s.roles.find((r) => r.id === c.accompliceRoleId)?.side !== 'accomplice') {
      errs.push(`culprits.${c.roleId}.accompliceRoleId: 공범(side=accomplice) 배역이 아니에요`);
    }
    if (!c.weapon?.trim()) errs.push(`culprits.${c.roleId}.weapon: 비어 있어요`);
    const n = cluesFor(s, c.roleId).filter((cl) => cl.pointsTo === c.roleId).length;
    if (n < MIN_CULPRIT_CLUES) errs.push(`culprits.${c.roleId}: 범인을 가리키는 단서가 ${MIN_CULPRIT_CLUES}개 이상 필요해요 (지금 ${n}개)`);
  }

  for (const cl of s.clues) {
    if (cl.locations.length === 0) errs.push(`clues.${cl.id}.locations: 비어 있어요`);
    for (const l of cl.locations) if (!locIds.has(l)) errs.push(`clues.${cl.id}.locations: 없는 장소 ${l}`);
    for (const l of cl.locations) if (!cl.spots?.[l]?.trim()) errs.push(`clues.${cl.id}.spots.${l}: 숨은 자리가 비어 있어요`);
    if (cl.pointsTo !== null && !roleIds.has(cl.pointsTo)) errs.push(`clues.${cl.id}.pointsTo: 없는 배역 ${cl.pointsTo}`);
    for (const k of cl.cases ?? []) {
      if (!s.culprits.some((c) => c.roleId === k)) errs.push(`clues.${cl.id}.cases: 범인 후보가 아닌 ${k}`);
    }
  }
  return errs;
}

/** 판 하나의 배정 결과. 서버만 들고 있는다 */
export interface MysterySetup {
  /** 이번 판 범인 배역 */
  culprit: string;
  /** playerId → roleId */
  assignment: Record<string, string>;
  /** clueId → locationId (이번 사건에 쓰는 단서만) */
  placements: Record<string, string>;
}

/**
 * 판마다 시스템이 범인 사건을 고르고, 배역을 나누고, 단서를 놓는다 (사용자 결정 2026-10-20: AI 는 배정하지 않는다).
 * 같은 seed 면 같은 결과.
 *
 * `chosen` = 플레이어가 배역 고르기에서 정한 배역 (2026-11-24 "배역은 스스로 정하도록", casting.ts).
 * 주면 배역은 그대로 쓰고, 범인은 판에 나온 범인 후보 중에서 고른다. 없으면 배역도 무작위로 나눈다.
 */
export function setupMystery(s: Scenario, playerIds: readonly string[], seed: number, chosen?: Readonly<Record<string, string>>): MysterySetup {
  const errs = validateScenario(s);
  if (errs.length) throw new Error(`invalid scenario: ${errs.join('; ')}`);
  const n = playerIds.length;
  if (n < s.players.min || n > s.players.max) throw new Error(`players: ${s.players.min}~${s.players.max}, got ${n}`);
  if (chosen) checkChosen(s, playerIds, chosen);

  let st = seed >>> 0;
  // 범인은 배역이 다 정해진 뒤, 판에 나온 범인 후보(와 그 사건의 공범) 중에서
  const inPlay = chosen ? new Set(Object.values(chosen)) : null;
  const cases = inPlay
    ? s.culprits.filter((c) => inPlay.has(c.roleId) && (c.accompliceRoleId === undefined || inPlay.has(c.accompliceRoleId)))
    : s.culprits;
  if (cases.length === 0) throw new Error('chosen: no culprit candidate in play');
  let pick: number;
  [pick, st] = nextInt(st, cases.length);
  const theCase = cases[pick]!;

  let assignment: Record<string, string>;
  if (chosen) {
    assignment = Object.fromEntries(playerIds.map((p) => [p, chosen[p]!]));
  } else {
    // 꼭 필요한 배역 + 빠질 수 있는 배역 중 무작위로 남은 자리만큼
    const required = s.roles.filter((r) => !r.optional).map((r) => r.id);
    let optional: string[];
    [optional, st] = shuffle(s.roles.filter((r) => r.optional).map((r) => r.id), st);
    const roles = [...required, ...optional.slice(0, n - required.length)];
    let order: string[];
    [order, st] = shuffle(roles, st);
    assignment = Object.fromEntries(playerIds.map((p, i) => [p, order[i]!]));
  }

  const placements: Record<string, string> = {};
  for (const cl of cluesFor(s, theCase.roleId)) {
    let i: number;
    [i, st] = nextInt(st, cl.locations.length);
    placements[cl.id] = cl.locations[i]!;
  }
  return { culprit: theCase.roleId, assignment, placements };
}

/** 이 범인 후보의 사건에 쓰는 단서 (공통 단서 포함) */
export function cluesFor(s: Scenario, culprit: string): Clue[] {
  return s.clues.filter((c) => !c.cases || c.cases.includes(culprit));
}

/** 고른 배역이 맞나: 모든 플레이어가 하나씩, 겹치지 않게, 있는 배역, 꼭 필요한 배역은 모두 */
function checkChosen(s: Scenario, playerIds: readonly string[], chosen: Readonly<Record<string, string>>): void {
  const roles = playerIds.map((p) => chosen[p]);
  if (Object.keys(chosen).length !== playerIds.length || roles.some((r) => r === undefined)) throw new Error('chosen: every player needs a role');
  if (new Set(roles).size !== roles.length) throw new Error('chosen: duplicate role');
  for (const r of roles) if (!s.roles.some((x) => x.id === r)) throw new Error(`chosen: unknown role ${r}`);
  for (const r of s.roles) if (!r.optional && !roles.includes(r.id)) throw new Error(`chosen: required role ${r.id} missing`);
}

function dupes(ids: string[]): string[] {
  const seen = new Set<string>();
  const out = new Set<string>();
  for (const id of ids) (seen.has(id) ? out : seen).add(id);
  return [...out];
}
