import { existsSync } from 'node:fs';
import { createServer } from './server.js';
import { startCleanup } from './cleanup.js';

// 저장소 루트의 .env (OPENAI_API_KEY 등). 없으면 환경 변수만 쓴다. 테스트는 이 파일을 거치지 않는다
const envFile = new URL('../../../.env', import.meta.url);
if (existsSync(envFile)) process.loadEnvFile(envFile);

const port = Number(process.env.PORT ?? 2567);
const server = createServer();
await server.listen(port);
const stopCleanup = startCleanup();
server.onShutdown(() => stopCleanup());
console.log(`mafia server listening on http://localhost:${port}`);
console.log(process.env.OPENAI_API_KEY ? `ai: OpenAI ${process.env.OPENAI_MODEL || 'gpt-5.4-mini'}` : 'ai: OPENAI_API_KEY 없음 — 임시 봇');
