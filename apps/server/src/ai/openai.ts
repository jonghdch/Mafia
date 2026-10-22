/**
 * OpenAI Chat Completions 를 JSON 스키마 답으로 부르는 얇은 층. SDK 없이 fetch 만 쓴다.
 * 키는 환경 변수에서만 읽고, 오류 메시지·로그에 키를 넣지 않는다.
 */

/** 클론의 대화방에 쌓인 지난 차례 (우리 서버가 보관한다) */
export interface ChatTurn {
  role: 'user' | 'assistant';
  content: string;
}

export interface JsonRequest {
  system: string;
  /** 이 클론이 이번 판에 OpenAI 와 주고받은 지난 차례. system 과 user 사이에 넣는다 */
  history?: ChatTurn[];
  user: string;
  /** 스키마 이름 (영문·숫자·_) */
  name: string;
  schema: Record<string, unknown>;
  maxTokens?: number;
}

export interface LlmClient {
  json(req: JsonRequest): Promise<unknown>;
}

export class LlmError extends Error {
  constructor(readonly code: 'timeout' | 'http' | 'bad_output' | 'budget', message: string) {
    super(message);
  }
}

export interface OpenAiOptions {
  apiKey: string;
  model: string;
  /** gpt-5 계열의 생각 단계. 모델이 받지 않으면 한 번 빼고 다시 부른다 */
  reasoningEffort?: string;
  timeoutMs?: number;
  fetch?: typeof fetch;
}

const URL = 'https://api.openai.com/v1/chat/completions';

export function createOpenAiClient(o: OpenAiOptions): LlmClient {
  const doFetch = o.fetch ?? fetch;
  let effort = o.reasoningEffort;
  const call = async (req: JsonRequest, withEffort: boolean): Promise<Response> => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), o.timeoutMs ?? 15_000);
    try {
      return await doFetch(URL, {
        method: 'POST',
        signal: ctrl.signal,
        headers: { Authorization: `Bearer ${o.apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: o.model,
          messages: [{ role: 'system', content: req.system }, ...(req.history ?? []), { role: 'user', content: req.user }],
          response_format: { type: 'json_schema', json_schema: { name: req.name, strict: true, schema: req.schema } },
          max_completion_tokens: req.maxTokens ?? 400,
          ...(withEffort && effort ? { reasoning_effort: effort } : {}),
        }),
      });
    } catch (e) {
      throw new LlmError('timeout', ctrl.signal.aborted ? 'request timed out' : `request failed: ${(e as Error).message}`);
    } finally {
      clearTimeout(timer);
    }
  };
  return {
    async json(req) {
      let res = await call(req, true);
      if (res.status === 400 && effort) {
        const body = await res.text();
        if (body.includes('reasoning_effort')) {
          effort = undefined; // 이 모델은 받지 않는다. 다음부터 빼고 부른다
          res = await call(req, false);
        } else {
          throw new LlmError('http', `HTTP 400: ${shortError(body)}`);
        }
      }
      if (!res.ok) throw new LlmError('http', `HTTP ${res.status}: ${shortError(await res.text())}`);
      const body = (await res.json()) as { choices?: { message?: { content?: string | null; refusal?: string | null } }[] };
      const content = body.choices?.[0]?.message?.content;
      if (!content) throw new LlmError('bad_output', 'empty answer');
      try {
        return JSON.parse(content);
      } catch {
        throw new LlmError('bad_output', 'answer is not JSON');
      }
    },
  };
}

function shortError(body: string): string {
  try {
    const msg = (JSON.parse(body) as { error?: { message?: string } }).error?.message;
    if (msg) return msg.slice(0, 200);
  } catch {
    // not JSON
  }
  return body.slice(0, 200);
}

/** 한 판에서 AI 가 부를 수 있는 횟수 상한. 공개 저장소·공개 데모라 비용이 새지 않게 판마다 묶는다 */
export function withBudget(client: LlmClient, max: number): LlmClient & { used(): number } {
  let n = 0;
  return {
    used: () => n,
    json(req) {
      if (n >= max) return Promise.reject(new LlmError('budget', 'call budget used up'));
      n++;
      return client.json(req);
    },
  };
}

/** 환경 변수로 클라이언트를 만든다. 키가 없으면 null (AI 는 임시 봇으로 돈다) */
export function openAiFromEnv(env: NodeJS.ProcessEnv = process.env): LlmClient | null {
  if (env.OPENAI_DISABLED === '1' || env.NODE_ENV === 'test') return null;
  const apiKey = env.OPENAI_API_KEY;
  if (!apiKey || apiKey === '__REDACTED__') return null;
  return createOpenAiClient({
    apiKey,
    model: env.OPENAI_MODEL || 'gpt-5.4-mini',
    reasoningEffort: env.OPENAI_REASONING_EFFORT || 'low',
  });
}
