import type { Scenario } from '../../src/mystery/scenario.js';

/**
 * 테스트 전용 작은 이야기. 실제 이야기는 사용자가 쓴다 — 게임에 싣지 않는다.
 * 범인 후보 2명(정원사·집사), 공범 없음, 장소 4곳, 3라운드.
 */
export const sampleScenario: Scenario = {
  id: 'test-mansion',
  title: '테스트 저택',
  theme: { id: 'mansion', label: '저택' },
  summary: '테스트용 사건',
  intro: '저택 주인이 서재에서 쓰러진 채 발견되었다.',
  players: { min: 4, max: 5 },
  rounds: 3,
  map: {
    locations: [
      { id: 'study', name: '서재', x: 20, y: 20 },
      { id: 'kitchen', name: '주방', x: 70, y: 20 },
      { id: 'garden', name: '정원', x: 20, y: 75 },
      { id: 'cellar', name: '창고', x: 70, y: 75 },
    ],
  },
  roles: [
    { id: 'gardener', name: '정원사', side: 'candidate', keywords: ['흙 묻은 장갑'], profile: '20년째 정원을 돌본다.', secret: '주인에게 해고 통보를 받았다.', talk: ['저는 정원에만 있었어요.'], ask: ['집사님, 차는 몇 시에 가져갔죠?'] },
    { id: 'butler', name: '집사', side: 'candidate', keywords: ['열쇠 꾸러미'], profile: '저택의 모든 열쇠를 가진다.', secret: '은식기를 몰래 팔았다.' },
    { id: 'niece', name: '조카', side: 'innocent', keywords: ['유산'], profile: '어제 도착했다.', secret: '빚이 있다.', goals: [{ id: 'g1', text: '유언장 단서를 손에 넣는다', kind: 'obtain_clue', clueId: 'will' }] },
    { id: 'cook', name: '요리사', side: 'innocent', keywords: ['칼'], profile: '저녁을 차렸다.', secret: '주인과 다퉜다.' },
    { id: 'guest', name: '손님', side: 'innocent', optional: true, keywords: ['편지'], profile: '초대받았다.', secret: '주인의 옛 연인이다.' },
  ],
  culprits: [
    {
      roleId: 'gardener',
      motive: '해고에 앙심을 품었다.',
      weapon: '정원 가위',
      cover: ['그 시간엔 창고에서 가위를 갈고 있었다고 말한다.'],
      method: '정원 가위로 위협하다 밀쳤다.',
      timeline: ['21:00 정원 → 서재', '21:10 서재 → 창고'],
      ending: '범인은 정원사였다.',
      hard: {
        evidence: { answer: '흙 발자국', options: ['흙 발자국', '깨진 찻잔', '젖은 우산'] },
        method: { answer: '밀침', options: ['밀침', '독', '둔기'] },
      },
    },
    {
      roleId: 'butler',
      motive: '횡령이 들킬까 봐 두려웠다.',
      weapon: '수면제',
      method: '찻잔에 수면제를 탔다.',
      timeline: ['20:30 주방 → 서재'],
      ending: '범인은 집사였다.',
    },
  ],
  clues: [
    { id: 'mud', round: 1, text: '서재 바닥에 흙 발자국이 있다.', fact: '정원사의 신발', pointsTo: 'gardener', cases: ['gardener'], locations: ['study', 'garden'], spots: { study: '창가 바닥', garden: '화단 옆 흙길' } },
    { id: 'shears', round: 2, text: '창고에 날이 젖은 정원 가위가 있다.', fact: '정원사의 도구', pointsTo: 'gardener', cases: ['gardener'], locations: ['cellar'], spots: { cellar: '공구 선반' } },
    { id: 'pills', round: 1, text: '주방 서랍에 수면제 빈 통이 있다.', fact: '집사가 산 약', pointsTo: 'butler', cases: ['butler'], locations: ['kitchen', 'cellar'], spots: { kitchen: '찬장 서랍', cellar: '약 상자' } },
    { id: 'cup', round: 2, text: '서재 찻잔에서 쓴 냄새가 난다.', fact: '집사가 탄 차', pointsTo: 'butler', cases: ['butler'], locations: ['study'], spots: { study: '책상 위 찻잔' } },
    { id: 'will', round: 1, text: '고친 유언장 초안이 있다.', fact: '유산 분배가 바뀌었다', pointsTo: null, locations: ['study', 'cellar'], spots: { study: '책상 서랍', cellar: '낡은 궤짝' } },
  ],
};
