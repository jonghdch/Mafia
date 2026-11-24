import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { punctuate, SendQueue, SpeechInput, type SpeechStatus } from "../lib/speechInput";
import { iceServers, VoiceMesh } from "../lib/voice";
import { FakePC, FakeRecognition, fakeVoiceEnv } from "../test/fakeVoice";

// 머더 미스터리 대화 방식 (사용자 2026-11-24): ② 음성 채팅의 받아쓰기·보낼 줄, ① 음성의 연결 묶음

beforeEach(() => {
  FakePC.all = [];
  FakeRecognition.all = [];
});
afterEach(() => {
  vi.useRealTimers();
});

describe("punctuate", () => {
  it("adds a period, a question mark for asking endings, and keeps existing marks", () => {
    expect(punctuate("저는 서재에 있었어요")).toBe("저는 서재에 있었어요.");
    expect(punctuate("누가 차를 가져갔나요")).toBe("누가 차를 가져갔나요?");
    expect(punctuate("어디 있었니")).toBe("어디 있었니?");
    expect(punctuate("범인은 누굴까")).toBe("범인은 누굴까?");
    expect(punctuate("정말요!")).toBe("정말요!");
    expect(punctuate("  ")).toBe("");
  });
});

describe("SendQueue (서버 채팅 속도 제한 1초에 한 줄)", () => {
  it("sends the first line at once and spaces the rest", () => {
    vi.useFakeTimers();
    const sent: string[] = [];
    const q = new SendQueue((t) => sent.push(t), 1_100);
    q.push("하나");
    q.push("둘");
    q.push("셋");
    expect(sent).toEqual(["하나"]);
    vi.advanceTimersByTime(1_099);
    expect(sent).toEqual(["하나"]);
    vi.advanceTimersByTime(1);
    expect(sent).toEqual(["하나", "둘"]);
    vi.advanceTimersByTime(1_100);
    expect(sent).toEqual(["하나", "둘", "셋"]);
    q.push("넷");
    expect(sent).toHaveLength(3);
    vi.advanceTimersByTime(1_100);
    expect(sent.at(-1)).toBe("넷");
  });
});

describe("SpeechInput", () => {
  function setup() {
    vi.useFakeTimers();
    let t = 0;
    const out = { interim: [] as string[], final: [] as string[], status: [] as SpeechStatus[] };
    const s = new SpeechInput(
      { onInterim: (x) => out.interim.push(x), onFinal: (x) => out.final.push(x), onStatus: (x) => out.status.push(x) },
      () => new FakeRecognition(),
      () => t,
    );
    return { s, out, tick: (ms: number) => { t += ms; vi.advanceTimersByTime(ms); } };
  }

  it("listens in Korean with interim results; finals come out punctuated", () => {
    const { s, out } = setup();
    s.start();
    const rec = FakeRecognition.last();
    expect(rec).toMatchObject({ lang: "ko-KR", continuous: true, interimResults: true });
    expect(rec.start).toHaveBeenCalled();
    rec.say("저는 정원", false);
    expect(out.interim.at(-1)).toBe("저는 정원");
    rec.say("저는 정원에 있었어요", true);
    expect(out.final).toEqual(["저는 정원에 있었어요."]);
    expect(out.status).toEqual(["listening"]);
  });

  it("when recognition ends it keeps listening (a new session), also after silence", () => {
    const { s, tick } = setup();
    s.start();
    const first = FakeRecognition.last();
    tick(5_000);
    first.say("안녕", true);
    first.end();
    tick(300);
    expect(FakeRecognition.all).toHaveLength(2);
    FakeRecognition.last().end("no-speech");
    tick(300);
    expect(FakeRecognition.all).toHaveLength(3);
    expect(s.listening).toBe(true);
  });

  it("gives up after failures with nothing heard: 음성 인식을 쓸 수 없어요", () => {
    const { s, out, tick } = setup();
    s.start();
    FakeRecognition.last().end("network");
    tick(300);
    expect(FakeRecognition.all).toHaveLength(2);
    FakeRecognition.last().end("network");
    tick(300);
    expect(FakeRecognition.all).toHaveLength(2);
    expect(out.status.at(-1)).toBe("unavailable");
    expect(s.listening).toBe(false);
  });

  it("a heard sentence resets the failure count", () => {
    const { s, tick } = setup();
    s.start();
    FakeRecognition.last().end("network");
    tick(300);
    FakeRecognition.last().say("말했어요", true);
    FakeRecognition.last().end("network");
    tick(300);
    FakeRecognition.last().end("network");
    tick(300);
    expect(s.listening).toBe(true);
  });

  it("no microphone permission stops at once (denied)", () => {
    const { s, out } = setup();
    s.start();
    FakeRecognition.last().end("not-allowed");
    expect(out.status.at(-1)).toBe("denied");
  });

  it("stop() stops and does not restart", () => {
    const { s, out, tick } = setup();
    s.start();
    const rec = FakeRecognition.last();
    s.stop();
    expect(rec.stop).toHaveBeenCalled();
    rec.end();
    tick(500);
    expect(FakeRecognition.all).toHaveLength(1);
    expect(out.status.at(-1)).toBe("off");
  });
});

describe("VoiceMesh", () => {
  function mesh(myId: string, opts: Parameters<typeof fakeVoiceEnv>[0] = {}) {
    const sent: { to: string; kind: string; data: any }[] = [];
    const v = fakeVoiceEnv(opts);
    const m = new VoiceMesh({ myId, send: (to, kind, data) => sent.push({ to, kind, data }) }, v.env, { iceServers: [] });
    return { m, sent, ...v };
  }
  const flush = () => new Promise((r) => setTimeout(r, 0));

  it("the smaller id calls: sends an offer; the bigger id waits", async () => {
    const a = mesh("a");
    a.m.setPeers(["b"]);
    await flush();
    expect(a.sent).toEqual([{ to: "b", kind: "offer", data: { type: "offer", sdp: "offer-sdp" } }]);
    const c = mesh("c");
    c.m.setPeers(["b"]);
    await flush();
    expect(c.sent).toEqual([]);
    expect(c.env.createPeer).not.toHaveBeenCalled();
  });

  it("answers an offer, applies the answer, and plays the remote sound", async () => {
    const b = mesh("b");
    b.m.setPeers(["a"]);
    b.m.handleSignal({ from: "a", kind: "offer", data: { type: "offer", sdp: "x" } });
    await flush();
    await flush();
    expect(b.sent).toEqual([{ to: "a", kind: "answer", data: { type: "answer", sdp: "answer-sdp" } }]);
    const pc = FakePC.all.at(-1)!;
    expect(pc.transceivers[0]!.direction).toBe("sendrecv");
    pc.ontrack?.({ streams: [{ id: "s" }], track: {} });
    expect(b.env.play).toHaveBeenCalledWith({ id: "s" });
    pc.setState("connected");
    expect(b.m.getSnapshot().connected).toEqual(["a"]);
  });

  it("batches ICE candidates into one message", async () => {
    vi.useFakeTimers();
    const a = mesh("a");
    a.m.setPeers(["b"]);
    const pc = FakePC.all.at(-1)!;
    for (let i = 0; i < 3; i++) pc.onicecandidate?.({ candidate: { toJSON: () => ({ candidate: `c${i}`, sdpMid: "0", sdpMLineIndex: 0 }) } });
    vi.advanceTimersByTime(500);
    const ice = a.sent.filter((s) => s.kind === "ice");
    expect(ice).toHaveLength(1);
    expect(ice[0]!.data.map((c: any) => c.candidate)).toEqual(["c0", "c1", "c2"]);
  });

  it("peers dropped by the server are closed (moving to another place)", async () => {
    const a = mesh("a");
    a.m.setPeers(["b", "c"]);
    await flush();
    const [pb, pc] = FakePC.all;
    a.m.setPeers(["c"]);
    expect(pb!.closed).toBe(true);
    expect(pc!.closed).toBe(false);
    a.m.setPeers([]);
    expect(pc!.closed).toBe(true);
  });

  it("the mic starts off; turning it on sends the track to every peer, off releases the device", async () => {
    const a = mesh("a");
    a.m.setPeers(["b"]);
    await flush();
    expect(a.m.getSnapshot().micOn).toBe(false);
    expect(a.env.getMic).not.toHaveBeenCalled();
    await a.m.setMic(true);
    const sender = FakePC.all[0]!.transceivers[0]!.sender;
    expect(sender.replaceTrack).toHaveBeenLastCalledWith(a.track);
    expect(a.m.getSnapshot().micOn).toBe(true);
    await a.m.setMic(false);
    expect(sender.replaceTrack).toHaveBeenLastCalledWith(null);
    expect(a.track.stop).toHaveBeenCalled();
  });

  it("a refused microphone is reported as denied", async () => {
    const a = mesh("a", { micError: "NotAllowedError" });
    await a.m.setMic(true);
    expect(a.m.getSnapshot()).toMatchObject({ micOn: false, micError: "denied" });
  });

  it("speaking: the loud ones are marked", async () => {
    const a = mesh("a", { level: () => 0.2 });
    a.m.setPeers(["b"]);
    await flush();
    FakePC.all[0]!.ontrack?.({ streams: [{}], track: {} });
    await a.m.setMic(true);
    a.m.pollLevels();
    expect(a.m.getSnapshot().speaking).toEqual(["me", "b"]);
    a.m.close();
  });

  it("a failed connection is retried by the caller", async () => {
    vi.useFakeTimers();
    const a = mesh("a");
    a.m.setPeers(["b"]);
    await vi.advanceTimersByTimeAsync(0);
    FakePC.all[0]!.setState("failed");
    expect(FakePC.all[0]!.closed).toBe(true);
    await vi.advanceTimersByTimeAsync(3_000);
    expect(FakePC.all).toHaveLength(2);
    expect(a.sent.filter((s) => s.kind === "offer")).toHaveLength(2);
  });
});

describe("iceServers", () => {
  it("public STUN, plus TURN only when configured", () => {
    expect(iceServers({})).toHaveLength(1);
    const withTurn = iceServers({ VITE_TURN_URL: "turn:t.example:3478", VITE_TURN_USERNAME: "u", VITE_TURN_CREDENTIAL: "p" });
    expect(withTurn[1]).toEqual({ urls: ["turn:t.example:3478"], username: "u", credential: "p" });
  });
});
