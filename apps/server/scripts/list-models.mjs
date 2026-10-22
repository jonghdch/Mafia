// 이 키로 쓸 수 있는 OpenAI 모델 이름만 출력한다. 키 값은 출력하지 않는다.
// 실행: node --env-file=../../.env scripts/list-models.mjs  (apps/server 에서)
const key = process.env.OPENAI_API_KEY;
if (!key || key === '__REDACTED__') {
  console.error('OPENAI_API_KEY 가 비어 있어요. 저장소 루트 .env 에 넣어 주세요.');
  process.exit(1);
}
const res = await fetch('https://api.openai.com/v1/models', { headers: { Authorization: `Bearer ${key}` } });
if (!res.ok) {
  console.error(`요청 실패: HTTP ${res.status}`);
  process.exit(1);
}
const { data } = await res.json();
const ids = data.map((m) => m.id).filter((id) => /^(gpt|o\d|chatgpt)/.test(id)).sort();
console.log(ids.join('\n'));
console.log(`(${ids.length}개)`);
