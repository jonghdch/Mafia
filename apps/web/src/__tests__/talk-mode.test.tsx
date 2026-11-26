import type { MysteryView } from "@mafia/engine";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { voiceDeps } from "../components/VoiceLink";
import * as net from "../lib/net";
import { RoomSession } from "../lib/roomSession";
import * as scenarios from "../lib/scenarios";
import { browserVoiceEnv } from "../lib/voice";
import { speechSupported } from "../lib/speechInput";
import { FakeRoom, seat } from "../test/fakeRoom";
import { FakePC, FakeRecognition, fakeVoiceEnv } from "../test/fakeVoice";
import { renderApp, seedProfile } from "../test/utils";

// 머더 미스터리 대화 방식 (사용자 2026-11-24): ① 음성 ② 음성 채팅 ③ 일반 채팅.
// 방장이 방을 만들 때 고르고, 게임 시작 전까지 방 설정에서 바꾼다. 대기실 설정 줄에도 보인다. 어느 방식이든 타자로도 쓴다

const STORY = { id: "test-mansion", title: "저택 살인사건", theme: { id: "mansion", label: "저택" }, summary: "", players: { min: 5, max: 5 }, test: true };

beforeEach(() => {
  FakePC.all = [];
  FakeRecognition.all = [];
});
afterEach(() => {
  vi.restoreAllMocks();
  voiceDeps.env = browserVoiceEnv;
  voiceDeps.recognition = null;
  voiceDeps.supported = speechSupported;
});

describe("MM_CREATE_01 대화 방식", () => {
  it("three choices, 일반 채팅 by default; the pick is sent with the new room", async () => {
    vi.spyOn(scenarios, "fetchScenarios").mockResolvedValue([STORY]);
    const room = new FakeRoom({ code: "MYST", kind: "mystery", story: "저택 살인사건", seats: [seat("h1", "민지")] });
    const create = vi.spyOn(net, "createRoom").mockResolvedValue(room as never);
    const user = userEvent.setup();
    seedProfile();
    renderApp("/create/mystery/test-mansion");
    const group = await screen.findByRole("group", { name: "대화 방식" });
    expect(within(group).getAllByRole("radio").map((r) => r.closest("label")!.textContent)).toEqual(["음성", "음성 채팅", "일반 채팅"]);
    expect(within(group).getByRole("radio", { name: "일반 채팅" })).toBeChecked();
    await user.click(within(group).getByRole("radio", { name: "음성" }));
    expect(screen.getByText(/같은 장소 사람끼리만 들려요/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "방 만들기" }));
    await waitFor(() => expect(create).toHaveBeenCalled());
    expect(create.mock.calls[0]![0]).toMatchObject({ kind: "mystery", talkMode: "voice" });
  });
});

async function mysteryLobby(me: string, state: Record<string, unknown> = {}) {
  seedProfile();
  const room = new FakeRoom({
    kind: "mystery", mode: "mystery", story: "저택 살인사건", capacity: 5, minPlayers: 5, maxPlayers: 5,
    seats: [seat("h1", "민지"), seat("h2", "하늘")], hostId: "h1", ...state,
  });
  const session = new RoomSession();
  await session.adopt(room);
  room.emit("you", { seatId: me });
  renderApp("/r/ABCD", session);
  return { room, user: userEvent.setup() };
}

describe("ROOM_LOBBY_01 대화 방식", () => {
  it("the settings line shows the talk mode to everyone", async () => {
    await mysteryLobby("h2", { talkMode: "voiceChat" });
    expect(await screen.findByText("스토리 · 저택 살인사건 · 인원 5 · 음성 채팅")).toBeInTheDocument();
  });

  it("the host changes it in the room edit form; only the change is sent", async () => {
    const { room, user } = await mysteryLobby("h1", { talkMode: "text" });
    await user.click(await screen.findByRole("button", { name: "방 수정" }));
    // 인원은 이야기가 정한 5명 고정: 고를 칸 없이 "5명"만 (사용자 2026-11-26 "무조건 5명이서 할 수 있게")
    const cap = screen.getByRole("group", { name: "인원" });
    expect(within(cap).getByText("5명")).toBeInTheDocument();
    expect(within(cap).queryAllByRole("radio")).toEqual([]);
    const group = screen.getByRole("group", { name: "대화 방식" });
    expect(within(group).getByRole("radio", { name: "일반 채팅" })).toBeChecked();
    await user.click(within(group).getByRole("radio", { name: "음성" }));
    await user.click(screen.getByRole("button", { name: "저장" }));
    expect(room.sentOf("setRoom")[0]!.payload).toEqual({ talkMode: "voice" });
    act(() => room.setState({ talkMode: "voice" }));
    expect(await screen.findByText("스토리 · 저택 살인사건 · 인원 5 · 음성")).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "대화 방식" })).toBeNull();
  });
});

function mview(over: Partial<MysteryView> = {}): MysteryView {
  return {
    viewerId: "h1",
    story: { id: "test-mansion", title: "저택 살인사건", intro: "", rounds: 2, map: { image: "test-mansion", locations: [{ id: "study", name: "서재", x: 1, y: 1 }] } },
    // 토론 장면: 음성 단추·상태는 장면 머리 가운데 막대에 있다 (피그마 voice-bar, 2026-11-25)
    phase: "discuss",
    round: 1,
    players: [
      { id: "h1", name: "민지", isAI: false, role: { id: "niece", name: "조카", profile: "" } },
      { id: "h2", name: "하늘", isAI: false, role: { id: "butler", name: "집사", profile: "" } },
    ],
    you: {
      roleId: "niece", keywords: [], secret: "", goals: [], talk: [], ask: [], culprit: false, accomplice: false, move: null,
      clues: [], seen: [], here: [], searching: null, searches: [], vote: null, answer: null, photos: [],
    },
    ready: [], moved: [], voted: [], lastRound: false, canAddRound: false, revealed: [], table: [], messages: [], result: null,
    ...over,
  };
}

async function game(talkMode: string, v: MysteryView = mview()) {
  seedProfile();
  const room = new FakeRoom({ kind: "mystery", mode: "mystery", story: "저택 살인사건", talkMode, seats: [seat("h1", "민지"), seat("h2", "하늘")], phase: v.phase, day: v.round });
  const session = new RoomSession();
  await session.adopt(room);
  room.emit("you", { seatId: "h1" });
  room.emit("mview", v);
  renderApp("/r/ABCD", session);
  return { room, session, user: userEvent.setup() };
}

describe("MM_PLAY_01 ③ 일반 채팅", () => {
  it("no voice controls; typing sends as before", async () => {
    const { room, user } = await game("text");
    await user.type(await screen.findByRole("textbox", { name: "메시지" }), "안녕{Enter}");
    expect(room.sentOf("speak")[0]!.payload).toEqual({ text: "안녕" });
    expect(screen.queryByRole("button", { name: /마이크|음성 입력/ })).toBeNull();
  });
});

describe("MM_PLAY_01 ② 음성 채팅", () => {
  it("interim words fill the input; a finished sentence is posted with punctuation; lines are spaced 1s apart", async () => {
    voiceDeps.supported = () => true;
    voiceDeps.recognition = () => new FakeRecognition();
    const { room, user } = await game("voiceChat");
    await user.click(await screen.findByRole("button", { name: "음성 입력 켜기" }));
    expect(screen.getByText("듣는 중")).toBeInTheDocument();
    const rec = FakeRecognition.last();
    expect(rec.lang).toBe("ko-KR");
    const input = screen.getByRole("textbox", { name: "메시지" });
    act(() => rec.say("저는 서재", false));
    expect(input).toHaveValue("저는 서재");
    expect(input).toHaveAttribute("readonly");
    act(() => rec.say("저는 서재에 있었어요", true));
    act(() => rec.say("누가 범인일까", true));
    expect(room.sentOf("speak").map((s) => s.payload)).toEqual([{ text: "저는 서재에 있었어요." }]);
    await waitFor(() => expect(room.sentOf("speak")).toHaveLength(2), { timeout: 2_000 });
    expect(room.sentOf("speak")[1]!.payload).toEqual({ text: "누가 범인일까?" });
    // 타자도 쓸 수 있다 (같은 줄을 탄다)
    act(() => rec.say("", false));
    expect(input).not.toHaveAttribute("readonly");
    await user.type(input, "타자로도{Enter}");
    await waitFor(() => expect(room.sentOf("speak")).toHaveLength(3), { timeout: 2_000 });
    await user.click(screen.getByRole("button", { name: "음성 입력 끄기" }));
    expect(rec.stop).toHaveBeenCalled();
  });

  it("repeated recognition failures stop it: 음성 인식을 쓸 수 없어요", async () => {
    voiceDeps.supported = () => true;
    voiceDeps.recognition = () => new FakeRecognition();
    const { user } = await game("voiceChat");
    await user.click(await screen.findByRole("button", { name: "음성 입력 켜기" }));
    act(() => FakeRecognition.last().end("network"));
    await waitFor(() => expect(FakeRecognition.all).toHaveLength(2));
    act(() => FakeRecognition.last().end("network"));
    // 머리 막대는 꺼짐으로 돌아간다 (오류 문장 칸은 피그마 막대에 없다)
    expect(await screen.findByRole("button", { name: "음성 입력 켜기" })).toBeInTheDocument();
    expect(screen.getByText("음성 입력 꺼짐")).toBeInTheDocument();
  });

  it("a browser without speech recognition (Firefox) types only, with a note", async () => {
    voiceDeps.supported = () => false;
    const { room, user } = await game("voiceChat");
    expect(await screen.findByText(/이 브라우저는 음성 입력을 지원하지 않아요/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "음성 입력 켜기" })).toBeDisabled();
    await user.type(screen.getByRole("textbox", { name: "메시지" }), "타자만{Enter}");
    expect(room.sentOf("speak")[0]!.payload).toEqual({ text: "타자만" });
  });
});

describe("MM_PLAY_01 ① 음성", () => {
  it("connects to the peers the server names; the mic starts off and toggles; leaving peers are closed", async () => {
    const fake = fakeVoiceEnv();
    voiceDeps.env = () => fake.env;
    const { room, user } = await game("voice");
    act(() => room.emit("voicePeers", { peers: ["h2"] }));
    await waitFor(() => expect(room.sentOf("rtcSignal")).toHaveLength(1));
    expect(room.sentOf("rtcSignal")[0]!.payload).toEqual({ to: "h2", kind: "offer", data: { type: "offer", sdp: "offer-sdp" } });
    act(() => room.emit("rtcSignal", { from: "h2", kind: "answer", data: { type: "answer", sdp: "a" } }));
    await waitFor(() => expect(FakePC.all[0]!.remoteDescription).toEqual({ type: "answer", sdp: "a" }));
    await user.click(screen.getByRole("button", { name: "마이크 켜기" }));
    expect(fake.env.getMic).toHaveBeenCalled();
    expect(await screen.findByRole("button", { name: "마이크 끄기" })).toHaveAttribute("aria-pressed", "true");
    // 타자도 그대로
    await user.type(screen.getByRole("textbox", { name: "메시지" }), "들려요?{Enter}");
    expect(room.sentOf("speak")[0]!.payload).toEqual({ text: "들려요?" });
    act(() => room.emit("voicePeers", { peers: [] }));
    expect(FakePC.all[0]!.closed).toBe(true);
  });

  // 버그: 토론에서 마이크를 켠 채 엔딩으로 가면 끌 버튼이 없는데 마이크가 켜진 채 남았다
  it("the mic turns off when the game moves to a phase without a chat box (ending)", async () => {
    const fake = fakeVoiceEnv();
    voiceDeps.env = () => fake.env;
    const { room, user } = await game("voice");
    await user.click(screen.getByRole("button", { name: "마이크 켜기" }));
    expect(await screen.findByRole("button", { name: "마이크 끄기" })).toBeInTheDocument();
    act(() => room.setState({ phase: "ended" }));
    await waitFor(() => expect(fake.track.stop).toHaveBeenCalled());
  });

  it("spectators do not join the voice", async () => {
    const fake = fakeVoiceEnv();
    voiceDeps.env = () => fake.env;
    seedProfile();
    const room = new FakeRoom({ kind: "mystery", mode: "mystery", talkMode: "voice", seats: [seat("h1", "민지"), seat("h2", "하늘")], phase: "discuss", day: 1 });
    const session = new RoomSession();
    await session.adopt(room);
    room.emit("you", { spectator: true });
    room.emit("mview", mview({ viewerId: null, you: null }));
    renderApp("/r/ABCD", session);
    await screen.findByText("관전 중");
    act(() => room.emit("voicePeers", { peers: ["h2"] }));
    expect(fake.env.createPeer).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "마이크 켜기" })).toBeNull();
  });
});
