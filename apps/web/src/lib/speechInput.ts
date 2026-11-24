// 머더 미스터리 ② 음성 채팅 (사용자 2026-11-24): 말하는 동안 글자가 입력 칸에 실시간으로 보이고(중간 결과),
// 문장이 끝나면(최종 결과) 채팅에 올라간다. 브라우저 내장 Web Speech API (ko-KR, continuous, interimResults).
// 인식이 끊기면 이어 듣는다. 글자를 하나도 못 받은 실패가 이어지면 멈추고 "음성 인식을 쓸 수 없어요" (포켓 앱 RecognitionRetry 와 같은 규칙).

/** Web Speech API 중 쓰는 부분 (타입 정의가 브라우저마다 달라 좁혀 둔다) */
export interface RecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

type RecognitionCtor = new () => RecognitionLike;

function recognitionCtor(): RecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

/** 이 브라우저가 음성 인식을 지원하는가 (파이어폭스는 아니다) */
export function speechSupported(): boolean {
  return recognitionCtor() !== null;
}

/**
 * 문장 부호 넣기 (사용자 2026-11-24 "문장 부호를 자동으로 넣는다"). 브라우저 인식은 한국어에 부호를 거의 안 붙인다.
 * 이미 부호가 있으면 그대로, 묻는 말 끝(까·니·냐·나요·가요·래)이면 '?', 아니면 '.' (Claude 판단)
 */
export function punctuate(raw: string): string {
  const t = raw.trim().replace(/\s+/g, " ");
  if (!t) return "";
  if (/[.?!…~,]$/.test(t)) return t;
  return /(까|니|냐|나요|가요|래)$/.test(t) ? `${t}?` : `${t}.`;
}

export type SpeechStatus = "off" | "listening" | "unavailable" | "denied";

export interface SpeechHandlers {
  onInterim(text: string): void;
  onFinal(text: string): void;
  onStatus(status: SpeechStatus): void;
}

/** 다시 듣기 전 잠깐 쉰다 (끝나자마자 다시 켜다 헛도는 것을 막는다) */
const RESTART_MS = 250;
/** 글자 없이 이만큼 안에 끝나면 실패로 센다 */
const QUICK_END_MS = 1_000;
const GIVE_UP_AFTER = 2;

export class SpeechInput {
  private rec: RecognitionLike | null = null;
  private wanted = false;
  private silentFailures = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly h: SpeechHandlers,
    private readonly make: () => RecognitionLike | null = () => {
      const C = recognitionCtor();
      return C ? new C() : null;
    },
    private readonly now: () => number = () => Date.now(),
  ) {}

  get listening() {
    return this.wanted;
  }

  start() {
    if (this.wanted) return;
    this.wanted = true;
    this.silentFailures = 0;
    this.h.onStatus("listening");
    this.begin();
  }

  stop() {
    if (!this.wanted) return;
    this.wanted = false;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const rec = this.rec;
    this.rec = null;
    try {
      rec?.stop();
    } catch {
      /* 이미 멈춤 */
    }
    this.h.onInterim("");
    this.h.onStatus("off");
  }

  private begin() {
    const rec = this.make();
    if (!rec) return this.giveUp("unavailable");
    this.rec = rec;
    rec.lang = "ko-KR";
    rec.continuous = true;
    rec.interimResults = true;
    let heard = false;
    let error: string | null = null;
    const startedAt = this.now();
    rec.onresult = (e) => {
      if (this.rec !== rec) return;
      let interim = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i]!;
        const text = r[0]?.transcript ?? "";
        if (!text.trim()) continue;
        heard = true;
        if (r.isFinal) {
          const line = punctuate(text);
          if (line) this.h.onFinal(line);
        } else interim += text;
      }
      this.h.onInterim(interim.trim());
    };
    rec.onerror = (e) => {
      if (this.rec === rec) error = e.error;
    };
    rec.onend = () => {
      if (this.rec !== rec) return;
      this.rec = null;
      this.h.onInterim("");
      if (!this.wanted) return;
      if (error === "not-allowed" || error === "service-not-allowed") return this.giveUp("denied");
      // 조용해서 끝난 것(no-speech)·정상 끝은 실패가 아니다. 그 밖의 오류나 곧바로 끝난 경우를 센다
      const failed = (error !== null && error !== "no-speech" && error !== "aborted") || (!heard && error === null && this.now() - startedAt < QUICK_END_MS);
      if (heard) this.silentFailures = 0;
      else if (failed && ++this.silentFailures >= GIVE_UP_AFTER) return this.giveUp("unavailable");
      this.timer = setTimeout(() => {
        this.timer = null;
        if (this.wanted && !this.rec) this.begin();
      }, RESTART_MS);
    };
    try {
      rec.start();
    } catch {
      this.rec = null;
      if (++this.silentFailures >= GIVE_UP_AFTER) return this.giveUp("unavailable");
      this.timer = setTimeout(() => {
        this.timer = null;
        if (this.wanted && !this.rec) this.begin();
      }, RESTART_MS);
    }
  }

  private giveUp(status: "unavailable" | "denied") {
    this.wanted = false;
    this.rec = null;
    this.h.onInterim("");
    this.h.onStatus(status);
  }
}

/**
 * 서버 채팅 속도 제한(한 사람 1초에 한 줄)에 걸리지 않게 줄을 세워 보낸다.
 * 음성 채팅에서는 말로 한 줄과 타자로 친 줄이 모두 이 줄을 탄다.
 */
export class SendQueue {
  private queue: string[] = [];
  private lastAt = -Infinity;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly send: (text: string) => void,
    private readonly intervalMs = 1_100,
    private readonly now: () => number = () => Date.now(),
  ) {}

  push(text: string) {
    this.queue.push(text);
    this.pump();
  }

  get pending() {
    return this.queue.length;
  }

  private pump() {
    if (this.timer || this.queue.length === 0) return;
    const wait = this.lastAt + this.intervalMs - this.now();
    if (wait <= 0) {
      this.lastAt = this.now();
      this.send(this.queue.shift()!);
      if (this.queue.length) this.pump();
      return;
    }
    this.timer = setTimeout(() => {
      this.timer = null;
      this.pump();
    }, wait);
  }

  clear() {
    this.queue = [];
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }
}
