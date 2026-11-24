import { vi } from "vitest";
import type { RecognitionLike } from "../lib/speechInput";
import type { VoiceEnv } from "../lib/voice";

// 대화 방식 테스트용 가짜 WebRTC·마이크·음성 인식 (브라우저 없이 연결 흐름만 본다)

export class FakePC {
  static all: FakePC[] = [];
  onicecandidate: ((e: { candidate: unknown }) => void) | null = null;
  ontrack: ((e: { streams: unknown[]; track: unknown }) => void) | null = null;
  onconnectionstatechange: (() => void) | null = null;
  connectionState = "new";
  localDescription: { type: string; sdp: string } | null = null;
  remoteDescription: { type: string; sdp: string } | null = null;
  transceivers: { direction: string; receiver: { track: { kind: string } }; sender: { replaceTrack: ReturnType<typeof vi.fn> } }[] = [];
  closed = false;
  addIceCandidate = vi.fn(async () => undefined);

  constructor(public config: unknown) {
    FakePC.all.push(this);
  }
  addTransceiver(_kind: string, init: { direction: string }) {
    const t = { direction: init.direction, receiver: { track: { kind: "audio" } }, sender: { replaceTrack: vi.fn(async () => undefined) } };
    this.transceivers.push(t);
    return t;
  }
  getTransceivers() {
    return this.transceivers;
  }
  async createOffer() {
    return { type: "offer", sdp: "offer-sdp" };
  }
  async createAnswer() {
    return { type: "answer", sdp: "answer-sdp" };
  }
  async setLocalDescription(d: { type: string; sdp: string }) {
    this.localDescription = d;
  }
  async setRemoteDescription(d: { type: string; sdp: string }) {
    this.remoteDescription = d;
    if (d.type === "offer" && this.transceivers.length === 0) this.addTransceiver("audio", { direction: "recvonly" });
  }
  close() {
    this.closed = true;
  }
  /** 테스트가 연결 상태를 바꾼다 */
  setState(s: string) {
    this.connectionState = s;
    this.onconnectionstatechange?.();
  }
}

export function fakeVoiceEnv(opts: { micError?: string; level?: () => number } = {}) {
  const track = { kind: "audio", stop: vi.fn() };
  const stream = { getAudioTracks: () => [track], getTracks: () => [track] };
  const env = {
    createPeer: vi.fn((c: RTCConfiguration) => new FakePC(c) as unknown as RTCPeerConnection),
    getMic: vi.fn(async () => {
      if (opts.micError) throw Object.assign(new Error("no"), { name: opts.micError });
      return stream as unknown as MediaStream;
    }),
    play: vi.fn(() => vi.fn()),
    meter: vi.fn(() => ({ level: opts.level ?? (() => 0), stop: vi.fn() })),
  } satisfies VoiceEnv;
  return { env, track, stream };
}

export class FakeRecognition implements RecognitionLike {
  static all: FakeRecognition[] = [];
  lang = "";
  continuous = false;
  interimResults = false;
  onresult: RecognitionLike["onresult"] = null;
  onerror: RecognitionLike["onerror"] = null;
  onend: RecognitionLike["onend"] = null;
  started = false;
  start = vi.fn(() => {
    this.started = true;
  });
  stop = vi.fn(() => {
    this.started = false;
  });
  abort = vi.fn();
  constructor() {
    FakeRecognition.all.push(this);
  }
  static last() {
    return FakeRecognition.all.at(-1)!;
  }
  /** 결과 하나: 중간이면 isFinal=false */
  say(text: string, isFinal: boolean) {
    const r = Object.assign([{ transcript: text }], { isFinal });
    this.onresult?.({ resultIndex: 0, results: [r] });
  }
  end(error?: string) {
    if (error) this.onerror?.({ error });
    this.started = false;
    this.onend?.();
  }
}
