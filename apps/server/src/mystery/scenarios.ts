import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { supportsHard, validateScenario, type Scenario } from '@mafia/engine';

/**
 * 머더 미스터리 이야기 파일(`apps/server/scenarios/*.json`). 정답이 들어 있어 서버에만 둔다.
 * 형식이 틀린 파일은 싣지 않고 로그만 남긴다 (서버는 계속 뜬다).
 */
const DIR = fileURLToPath(new URL('../../scenarios/', import.meta.url));

let cache: Map<string, Scenario> | null = null;

export function loadScenarios(dir = DIR): Map<string, Scenario> {
  const out = new Map<string, Scenario>();
  let files: string[] = [];
  try {
    files = readdirSync(dir).filter((f) => f.endsWith('.json')).sort();
  } catch (e) {
    console.error('scenarios: cannot read folder', e);
  }
  for (const f of files) {
    try {
      const s = JSON.parse(readFileSync(`${dir}/${f}`, 'utf8')) as Scenario;
      const errs = validateScenario(s);
      if (errs.length) {
        console.error(`scenarios: ${f} skipped\n  ${errs.join('\n  ')}`);
        continue;
      }
      out.set(s.id, s);
    } catch (e) {
      console.error(`scenarios: ${f} skipped`, e);
    }
  }
  return out;
}

export function getScenario(id: unknown): Scenario | undefined {
  cache ??= loadScenarios();
  return typeof id === 'string' ? cache.get(id) : undefined;
}

/** 방 만들기 카드에 보이는 공개 정보만 */
export function scenarioCards() {
  cache ??= loadScenarios();
  return [...cache.values()].map((s) => ({
    id: s.id,
    title: s.title,
    theme: s.theme,
    summary: s.summary,
    players: s.players,
    hard: supportsHard(s),
    test: !!s.test,
  }));
}
