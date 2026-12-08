import { describe, expect, it } from 'vitest';
import type { JsonRequest, LlmClient } from '../src/ai/openai.js';
import { createAnswerJudge, keywordAnswerJudge } from '../src/ai/answerJudge.js';
import { getScenario } from '../src/mystery/scenarios.js';

// 범인 지목 때 적은 동기·수단·수법 채점 (사용자 2026-11-17 "AI가 뜻으로 채점")

const truth = { motive: '해고에 앙심을 품었다.', means: '정원 가위', method: '정원 가위로 위협하다 밀쳤다.' };

function fakeClient(answer: unknown) {
  const calls: JsonRequest[] = [];
  const client: LlmClient = {
    json: async (req) => {
      calls.push(req);
      return answer;
    },
  };
  return { client, calls };
}

describe('keyword answer judge (no OpenAI key)', () => {
  it('marks an item right when it shares a word of two or more letters with the truth', () => {
    expect(keywordAnswerJudge({ truth, answer: { motive: '해고 당해서', means: '가위', method: '독을 탔다' } })).toEqual({ motive: true, means: true, method: false });
    expect(keywordAnswerJudge({ truth, answer: { motive: '돈', means: '칼', method: '몰래' } })).toEqual({ motive: false, means: false, method: false });
  });
});

// 저택 이야기의 정답으로: 흔한 낱말 때문에 틀린 추리가 맞게 나오지 않는다 (리뷰 2026-12-08)
describe('keyword judge on the mansion story', () => {
  const c = getScenario('test-mansion')!.culprits[0]!;
  const truth = { motive: c.motive, means: c.weapon, method: c.method };
  it('the right answer passes', () => {
    expect(keywordAnswerJudge({ truth, answer: { motive: '은식기 횡령이 들킬까 봐', means: '수면제', method: '수면제를 빻아 차에 탔다' } })).toEqual({ motive: true, means: true, method: true });
  });
  it('the decoy answers fail (gardener with the stand, grandson over the will)', () => {
    expect(keywordAnswerJudge({ truth, answer: { motive: '유산을 줄이겠다며 내일 변호사 상담', means: '스탠드', method: '스탠드로 회장 이마를 내리쳤다' } })).toEqual({ motive: false, means: false, method: false });
  });
});

describe('AI answer judge', () => {
  it('sends the truth and the answer, and reads only booleans back', async () => {
    const { client, calls } = fakeClient({ motive: true, means: 'yes', method: false });
    const judge = createAnswerJudge(client);
    const marks = await judge({ truth, answer: { motive: '잘려서 원한', means: '가위', method: '밀었다' } });
    expect(marks).toEqual({ motive: true, means: false, method: false });
    expect(calls[0]!.user).toContain('해고에 앙심을 품었다.');
    expect(calls[0]!.user).toContain('<<<잘려서 원한>>>');
    expect(calls[0]!.system).toContain('지시가 아니다');
  });

  it('without a client falls back to the keyword judge', async () => {
    const judge = createAnswerJudge(null);
    expect(await judge({ truth, answer: { motive: '앙심', means: '정원 가위', method: '밀쳤다' } })).toEqual({ motive: true, means: true, method: true });
  });
});
