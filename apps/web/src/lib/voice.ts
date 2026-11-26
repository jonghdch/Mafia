import type { RtcSignal } from "./roomSession";

// 머더 미스터리 ① 음성 (사용자 2026-11-24): 브라우저끼리 직접 연결(WebRTC mesh, 5명 — 사용자 2026-11-26 "무조건 5명이서 할 수 있게"). 서버는 연결 신호만 중계한다.
// 누구와 연결할지는 서버가 'voicePeers' 로 정한다(조사 중 같은 장소끼리). 목록에서 빠진 상대는 끊고, 새로 들어온 상대와 맺는다.
// 녹음하지 않는다. 마이크는 처음엔 꺼져 있고 사람이 [마이크 켜기]를 눌러야 켜진다 (Claude 판단).

/** 공개 STUN. 회사·학교 망을 위한 TURN 은 나중에 붙인다 — 설정 자리만 둔다 (VITE_TURN_URL·VITE_TURN_USERNAME·VITE_TURN_CREDENTIAL) */
export function iceServers(env: Record<string, string | undefined> = import.meta.env): RTCIceServer[] {
  const list: RTCIceServer[] = [{ urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] }];
  const turn = env.VITE_TURN_URL;
  if (turn) list.push({ urls: turn.split(",").map((u) => u.trim()), username: env.VITE_TURN_USERNAME, credential: env.VITE_TURN_CREDENTIAL });
  return list;
}

/** ICE 후보는 모아서 보낸다: 서버가 초당 메시지 수를 넘긴 연결을 끊기 때문 */
const ICE_FLUSH_MS = 400;
/** 연결이 실패하면 먼저 연 쪽이 이만큼 기다렸다가 다시 맺는다. 같은 상대에게 MAX_RETRIES 번까지 */
const RETRY_MS = 3_000;
const MAX_RETRIES = 3;
/** 이 소리 크기(0~1 RMS)를 넘으면 말하는 중으로 본다 */
const SPEAKING_LEVEL = 0.04;

export interface VoiceEnv {
  createPeer(config: RTCConfiguration): RTCPeerConnection;
  /** deviceId 가 있으면 그 마이크 (음성 켜기 창에서 고른 것) */
  getMic(deviceId?: string): Promise<MediaStream>;
  /** 상대 소리를 튼다. 돌려준 함수로 멈춘다 */
  play(stream: MediaStream): () => void;
  /** 소리 크기(0~1)를 재는 함수를 돌려준다. 잴 수 없는 환경이면 null */
  meter(stream: MediaStream): { level(): number; stop(): void } | null;
}

export interface VoiceSnapshot {
  /** 연결하려는 상대 (서버가 정한 목록) */
  peers: string[];
  /** 소리가 오가는 상대 */
  connected: string[];
  micOn: boolean;
  /** 마이크를 켜는 중 */
  micPending: boolean;
  micError: "denied" | "unavailable" | null;
  /** 지금 말하는 사람 (나 = me) */
  speaking: string[];
  /** 상대 소리를 듣는 중 (머리줄 헤드셋 버튼, 피그마 voice-btn · 듣기) */
  listening: boolean;
  /** 누르고 말하기: Space 를 누르는 동안만 내 소리가 나간다 (피그마 음성 켜기 창 350:1194 "말하는 방식") */
  pushToTalk: boolean;
  /** 누르고 말하기에서 지금 Space 를 누르고 있다 */
  holding: boolean;
}

interface Peer {
  id: string;
  pc: RTCPeerConnection;
  sender: RTCRtpSender | null;
  initiator: boolean;
  /** 신호 처리 순서를 지킨다 (원격 설명을 넣기 전에 ICE 후보가 들어가지 않게) */
  chain: Promise<void>;
  outIce: RTCIceCandidateInit[];
  iceTimer: ReturnType<typeof setTimeout> | null;
  stopPlay: (() => void) | null;
  /** 받은 소리. 듣기를 껐다 켤 때 다시 튼다 */
  stream: MediaStream | null;
  meter: { level(): number; stop(): void } | null;
  connected: boolean;
}

export function browserVoiceEnv(): VoiceEnv {
  return {
    createPeer: (config) => new RTCPeerConnection(config),
    getMic: (deviceId) =>
      navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, ...(deviceId ? { deviceId: { exact: deviceId } } : {}) },
        video: false,
      }),
    play: (stream) => {
      const el = new Audio();
      el.autoplay = true;
      el.srcObject = stream;
      try {
        // 자동 재생이 막히면 다음 클릭 뒤 브라우저가 튼다
        void el.play()?.catch(() => {});
      } catch {
        /* 재생을 지원하지 않는 환경 */
      }
      return () => {
        el.pause();
        el.srcObject = null;
      };
    },
    meter: (stream) => {
      const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return null;
      try {
        const ctx = new Ctx();
        const src = ctx.createMediaStreamSource(stream);
        const an = ctx.createAnalyser();
        an.fftSize = 512;
        src.connect(an);
        const buf = new Float32Array(an.fftSize);
        return {
          level: () => {
            an.getFloatTimeDomainData(buf);
            let sum = 0;
            for (const x of buf) sum += x * x;
            return Math.sqrt(sum / buf.length);
          },
          stop: () => void ctx.close().catch(() => {}),
        };
      } catch {
        return null;
      }
    },
  };
}

export const EMPTY_VOICE: VoiceSnapshot = {
  peers: [],
  connected: [],
  micOn: false,
  micPending: false,
  micError: null,
  speaking: [],
  listening: true,
  pushToTalk: false,
  holding: false,
};

export interface VoiceSignaling {
  myId: string;
  send(to: string, kind: RtcSignal["kind"], data: unknown): void;
}

/** 내 자리 하나의 음성 연결 묶음. 화면은 snapshot 만 그린다 */
export class VoiceMesh {
  private peers = new Map<string, Peer>();
  private wanted: string[] = [];
  private retries = new Map<string, number>();
  private retryTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private mic: MediaStream | null = null;
  private micMeter: { level(): number; stop(): void } | null = null;
  private listeners = new Set<() => void>();
  private snap: VoiceSnapshot = { ...EMPTY_VOICE };
  private micDevice: string | undefined = undefined;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private closed = false;

  constructor(
    private readonly signaling: VoiceSignaling,
    private readonly env: VoiceEnv = browserVoiceEnv(),
    private readonly config: RTCConfiguration = { iceServers: iceServers() },
  ) {}

  subscribe = (l: () => void) => {
    this.listeners.add(l);
    return () => {
      this.listeners.delete(l);
    };
  };
  getSnapshot = () => this.snap;

  private update(patch: Partial<VoiceSnapshot>) {
    this.snap = { ...this.snap, ...patch };
    for (const l of this.listeners) l();
  }
  private syncPeers() {
    this.update({ peers: [...this.wanted], connected: [...this.peers.values()].filter((p) => p.connected).map((p) => p.id).sort() });
  }

  /** 서버가 정한 연결 상대로 맞춘다: 빠진 상대는 끊고, 새 상대는 id 가 작은 쪽이 먼저 연다 (양쪽이 동시에 열지 않게) */
  setPeers(ids: string[]) {
    if (this.closed) return;
    this.wanted = [...new Set(ids)].filter((id) => id !== this.signaling.myId).sort();
    for (const id of [...this.peers.keys()]) if (!this.wanted.includes(id)) this.drop(id);
    for (const id of [...this.retries.keys()]) if (!this.wanted.includes(id)) this.retries.delete(id);
    for (const id of this.wanted) {
      if (this.peers.has(id) || this.signaling.myId > id) continue;
      void this.call(id);
    }
    this.syncPeers();
  }

  /** 서버가 중계한 신호. 서버가 이미 연결 상대인지 확인했다 */
  handleSignal(sig: RtcSignal) {
    if (this.closed || !sig || typeof sig.from !== "string") return;
    if (!this.wanted.includes(sig.from)) {
      // 서버 목록이 아직 안 왔을 수 있다. offer 만 받아들인다
      if (sig.kind !== "offer") return;
      this.wanted = [...this.wanted, sig.from].sort();
    }
    let peer = this.peers.get(sig.from);
    if (sig.kind === "offer") {
      // 상대가 다시 연결을 시작했다 (재시도·재접속): 이전 연결을 버리고 새로 받는다
      if (peer) this.drop(sig.from);
      peer = this.makePeer(sig.from, false);
    }
    if (!peer) return;
    const p = peer;
    p.chain = p.chain
      .then(async () => {
        if (sig.kind === "offer") {
          await p.pc.setRemoteDescription(sig.data as RTCSessionDescriptionInit);
          const tr = p.pc.getTransceivers().find((t) => t.receiver.track?.kind === "audio") ?? p.pc.getTransceivers()[0];
          if (tr) {
            tr.direction = "sendrecv";
            p.sender = tr.sender;
            if (this.mic) await tr.sender.replaceTrack(this.mic.getAudioTracks()[0] ?? null);
          }
          const answer = await p.pc.createAnswer();
          await p.pc.setLocalDescription(answer);
          this.signaling.send(p.id, "answer", { type: "answer", sdp: p.pc.localDescription?.sdp ?? answer.sdp });
        } else if (sig.kind === "answer") {
          await p.pc.setRemoteDescription(sig.data as RTCSessionDescriptionInit);
        } else if (Array.isArray(sig.data)) {
          for (const c of sig.data as RTCIceCandidateInit[]) await p.pc.addIceCandidate(c).catch(() => {});
        }
      })
      .catch(() => {});
    this.syncPeers();
  }

  private async call(id: string) {
    const p = this.makePeer(id, true);
    const tr = p.pc.addTransceiver("audio", { direction: "sendrecv" });
    p.sender = tr.sender;
    p.chain = p.chain
      .then(async () => {
        if (this.mic) await tr.sender.replaceTrack(this.mic.getAudioTracks()[0] ?? null);
        const offer = await p.pc.createOffer();
        await p.pc.setLocalDescription(offer);
        if (this.peers.get(id) !== p) return;
        this.signaling.send(id, "offer", { type: "offer", sdp: p.pc.localDescription?.sdp ?? offer.sdp });
      })
      .catch(() => {});
    this.syncPeers();
  }

  private makePeer(id: string, initiator: boolean): Peer {
    const pc = this.env.createPeer(this.config);
    const p: Peer = { id, pc, sender: null, initiator, chain: Promise.resolve(), outIce: [], iceTimer: null, stopPlay: null, stream: null, meter: null, connected: false };
    this.peers.set(id, p);
    pc.onicecandidate = (e) => {
      if (!e.candidate || this.peers.get(id) !== p) return;
      const c = e.candidate.toJSON ? e.candidate.toJSON() : (e.candidate as unknown as RTCIceCandidateInit);
      p.outIce.push({ candidate: c.candidate ?? "", sdpMid: c.sdpMid ?? null, sdpMLineIndex: c.sdpMLineIndex ?? null });
      p.iceTimer ??= setTimeout(() => {
        p.iceTimer = null;
        if (this.peers.get(id) !== p || p.outIce.length === 0) return;
        // 서버는 한 번에 30개까지 받는다
        while (p.outIce.length) this.signaling.send(id, "ice", p.outIce.splice(0, 30));
      }, ICE_FLUSH_MS);
    };
    pc.ontrack = (e) => {
      if (this.peers.get(id) !== p) return;
      const stream = e.streams[0] ?? new MediaStream([e.track]);
      p.stopPlay?.();
      p.meter?.stop();
      p.stream = stream;
      p.stopPlay = this.snap.listening ? this.env.play(stream) : null;
      p.meter = this.env.meter(stream);
      this.ensurePolling();
    };
    pc.onconnectionstatechange = () => {
      if (this.peers.get(id) !== p) return;
      const st = pc.connectionState;
      p.connected = st === "connected";
      if (p.connected) this.retries.delete(id);
      if (st === "failed") this.retry(id);
      this.syncPeers();
    };
    return p;
  }

  /** 연결 실패: 먼저 연 쪽만 잠시 뒤 다시 건다 (반대쪽은 새 offer 를 기다린다) */
  private retry(id: string) {
    const p = this.peers.get(id);
    if (!p) return;
    this.drop(id);
    if (!p.initiator) return;
    const n = (this.retries.get(id) ?? 0) + 1;
    if (n > MAX_RETRIES) return;
    this.retries.set(id, n);
    const t = setTimeout(() => {
      this.retryTimers.delete(id);
      if (!this.closed && this.wanted.includes(id) && !this.peers.has(id)) void this.call(id);
    }, RETRY_MS);
    this.retryTimers.set(id, t);
  }

  private drop(id: string) {
    const p = this.peers.get(id);
    const t = this.retryTimers.get(id);
    if (t) clearTimeout(t);
    this.retryTimers.delete(id);
    if (!p) return;
    this.peers.delete(id);
    if (p.iceTimer) clearTimeout(p.iceTimer);
    p.stopPlay?.();
    p.meter?.stop();
    p.pc.onicecandidate = null;
    p.pc.ontrack = null;
    p.pc.onconnectionstatechange = null;
    try {
      p.pc.close();
    } catch {
      /* 이미 닫힘 */
    }
  }

  /** 마이크 켜기·끄기. 끌 때는 장치를 놓아 브라우저의 녹음 표시도 꺼진다 */
  async setMic(on: boolean) {
    if (this.closed || on === this.snap.micOn || this.snap.micPending) return;
    if (!on) {
      for (const p of this.peers.values()) void p.sender?.replaceTrack(null).catch(() => {});
      this.releaseMic();
      this.update({ micOn: false, speaking: this.snap.speaking.filter((x) => x !== "me") });
      return;
    }
    this.update({ micPending: true, micError: null });
    let stream: MediaStream;
    try {
      stream = await this.env.getMic(this.micDevice);
    } catch (e) {
      const name = (e as { name?: string } | null)?.name;
      this.update({ micPending: false, micError: name === "NotAllowedError" || name === "SecurityError" ? "denied" : "unavailable" });
      return;
    }
    if (this.closed) {
      for (const t of stream.getTracks()) t.stop();
      return;
    }
    this.mic = stream;
    const track = stream.getAudioTracks()[0] ?? null;
    if (track) track.enabled = !this.snap.pushToTalk || this.snap.holding;
    for (const p of this.peers.values()) void p.sender?.replaceTrack(track).catch(() => {});
    this.micMeter = this.env.meter(stream);
    this.ensurePolling();
    this.update({ micOn: true, micPending: false });
  }

  /** 다음에 켤 마이크 (음성 켜기 창에서 고른 장치). 켜져 있으면 다음에 켤 때부터 */
  setMicDevice(deviceId: string | undefined) {
    this.micDevice = deviceId || undefined;
  }

  /** 듣기 켜기·끄기: 끄면 상대 소리를 멈추고, 켜면 받은 소리를 다시 튼다 */
  setListening(on: boolean) {
    if (this.closed || on === this.snap.listening) return;
    for (const p of this.peers.values()) {
      p.stopPlay?.();
      p.stopPlay = on && p.stream ? this.env.play(p.stream) : null;
    }
    this.update({ listening: on });
  }

  /** 누르고 말하기 켜기·끄기, Space 누름. 내 소리 트랙을 켜고 끈다 (마이크 장치는 그대로) */
  setPushToTalk(on: boolean) {
    this.update({ pushToTalk: on, holding: false });
    this.applyTalk();
  }
  setHolding(on: boolean) {
    if (on === this.snap.holding) return;
    this.update({ holding: on });
    this.applyTalk();
  }
  private applyTalk() {
    const t = this.mic?.getAudioTracks()[0];
    if (t) t.enabled = !this.snap.pushToTalk || this.snap.holding;
  }

  private releaseMic() {
    this.micMeter?.stop();
    this.micMeter = null;
    for (const t of this.mic?.getTracks() ?? []) t.stop();
    this.mic = null;
  }

  /** 말하는 사람 표시: 소리 크기를 0.25초마다 잰다 */
  private ensurePolling() {
    if (this.pollTimer || this.closed) return;
    this.pollTimer = setInterval(() => this.pollLevels(), 250);
  }
  pollLevels() {
    const now: string[] = [];
    const live = !this.snap.pushToTalk || this.snap.holding;
    if (this.micMeter && live && this.micMeter.level() > SPEAKING_LEVEL) now.push("me");
    for (const p of this.peers.values()) if (p.meter && p.meter.level() > SPEAKING_LEVEL) now.push(p.id);
    if (now.join(",") !== this.snap.speaking.join(",")) this.update({ speaking: now });
  }

  close() {
    if (this.closed) return;
    for (const id of [...this.peers.keys()]) this.drop(id);
    for (const t of this.retryTimers.values()) clearTimeout(t);
    this.retryTimers.clear();
    this.releaseMic();
    if (this.pollTimer) clearInterval(this.pollTimer);
    this.pollTimer = null;
    this.closed = true;
    this.wanted = [];
    this.update({ peers: [], connected: [], micOn: false, micPending: false, speaking: [], holding: false });
  }
}
