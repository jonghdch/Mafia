/**
 * 머더 미스터리 이야기 목록 — 방 만들기 화면에 보이는 공개 정보만.
 * 진실(범인·비밀·단서)은 서버에만 둔다 (docs/features/murder-mystery/design.md).
 * 이야기는 사용자가 직접 쓴다. 아직 등록된 이야기가 없다.
 */
export interface ScenarioCard {
  id: string;
  title: string;
  theme: { id: string; label: string };
  /** 카드에 보이는 한두 줄 소개 */
  summary: string;
  players: { min: number; max: number };
  /** 어려움(결정적 증거·수법까지 맞히기)을 고를 수 있나 — 작가가 증거·수법 보기를 썼을 때만 */
  hard: boolean;
  /** 카드 그림. 없으면 기본 바탕 */
  image?: string;
}

const SCENARIOS: readonly ScenarioCard[] = [];

export function listScenarios(): readonly ScenarioCard[] {
  return SCENARIOS;
}

/** 테마별로 묶는다. 처음 나온 테마 순서를 지킨다 */
export function groupByTheme(list: readonly ScenarioCard[]) {
  const groups = new Map<string, { label: string; items: ScenarioCard[] }>();
  for (const s of list) {
    const g = groups.get(s.theme.id) ?? { label: s.theme.label, items: [] };
    g.items.push(s);
    groups.set(s.theme.id, g);
  }
  return [...groups.entries()].map(([id, g]) => ({ id, ...g }));
}
