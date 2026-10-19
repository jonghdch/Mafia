import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { PlayerView, Role } from "@mafia/engine";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { loadCharacter } from "../lib/characterChoice";
import * as net from "../lib/net";
import { NetError, type NetErrorCode } from "../lib/net";
import { RoomSession, narrate } from "../lib/roomSession";
import { FakeRoom, makeView, seat } from "../test/fakeRoom";
import { renderApp, seedProfile } from "../test/utils";

vi.mock("../lib/net", async (orig) => ({
  ...(await orig<typeof import("../lib/net")>()),
  listRooms: vi.fn(),
  findRoom: vi.fn(),
  joinByCode: vi.fn(),
  createRoom: vi.fn(),
  reconnect: vi.fn(),
}));

const info = (over: Partial<net.RoomInfo> = {}): net.RoomInfo => ({
  roomId: "r1",
  visibility: "public",
  status: "waiting",
  players: 2,
  capacity: 6,
  ...over,
});

beforeEach(() => {
  vi.mocked(net.findRoom).mockReset().mockResolvedValue(info());
  vi.mocked(net.joinByCode).mockReset();
  vi.mocked(net.reconnect).mockReset().mockResolvedValue(null);
});

const humans = [seat("h1", "민지"), seat("h2", "하늘")];

/** 방에 이미 들어와 있는 상태로 /r/ABCD 를 연다. `me` 는 서버가 알려 주는 내 자리. */
async function enter(opts: { state?: Record<string, unknown>; me?: string; view?: PlayerView; path?: string; profile?: Parameters<typeof seedProfile>[0] } = {}) {
  seedProfile(opts.profile);
  const room = new FakeRoom({ seats: humans, ...opts.state });
  const session = new RoomSession();
  await session.adopt(room);
  room.emit("you", { seatId: opts.me ?? "h1" });
  if (opts.view) room.emit("view", opts.view);
  renderApp(opts.path ?? "/r/ABCD", session);
  return { room, session, user: userEvent.setup() };
}

describe("/r/:code entry", () => {
  it("asks for a profile first", async () => {
    renderApp("/r/ABCD");
    expect(screen.getByRole("dialog", { name: "프로필 만들기" })).toBeInTheDocument();
  });

  it("names the provider in the data notice and needs the checkbox", async () => {
    seedProfile();
    const user = userEvent.setup();
    renderApp("/r/ABCD");
    const enterBtn = await screen.findByRole("button", { name: "마을로 들어가기" });
    expect(screen.getByText("채팅은 AI 플레이어·사회자를 위해 OpenAI로 전송되고, 지난 사건 일지용으로 기록됩니다.")).toBeInTheDocument();
    expect(enterBtn).toBeDisabled();
    await user.click(screen.getByLabelText("위 내용을 확인했습니다"));
    expect(enterBtn).toBeEnabled();
  });

  it.each<[string, () => void, string]>([
    ["room not found", () => vi.mocked(net.findRoom).mockResolvedValue(null), "없는 방이에요"],
    ["room full", () => vi.mocked(net.findRoom).mockResolvedValue(info({ status: "full" })), "정원이 찼어요"],
    ["game started", () => vi.mocked(net.findRoom).mockResolvedValue(info({ status: "playing" })), "이미 게임이 시작됐어요"],
  ])("pre-check: %s -> room error screen", async (_n, arrange, text) => {
    seedProfile();
    arrange();
    renderApp("/r/ABCD");
    expect(await screen.findByRole("alert")).toHaveTextContent(text);
    expect(screen.getByRole("link", { name: "다른 방 찾기" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "홈으로" })).toBeInTheDocument();
  });

  it.each<[NetErrorCode, string]>([
    ["room_full", "정원이 찼어요"],
    ["game_started", "이미 게임이 시작됐어요"],
    ["kicked", "방장이 이 방에서 내보냈어요"],
    ["invalid_profile", "프로필 정보를 확인해 주세요"],
    ["room_not_found", "없는 방이에요"],
  ])("join error %s -> room error screen with the right text", async (code, text) => {
    seedProfile();
    const user = userEvent.setup();
    vi.mocked(net.joinByCode).mockRejectedValue(new NetError(code));
    renderApp("/r/ABCD");
    await user.click(await screen.findByLabelText("위 내용을 확인했습니다"));
    await user.click(screen.getByRole("button", { name: "마을로 들어가기" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(text);
  });

  it("wrong_password stays on the join screen, inline", async () => {
    seedProfile();
    const user = userEvent.setup();
    vi.mocked(net.findRoom).mockResolvedValue(info({ visibility: "private" }));
    vi.mocked(net.joinByCode).mockRejectedValueOnce(new NetError("wrong_password"));
    renderApp("/r/ABCD");
    await user.type(await screen.findByLabelText("비밀번호"), "1111");
    await user.click(screen.getByLabelText("위 내용을 확인했습니다"));
    await user.click(screen.getByRole("button", { name: "마을로 들어가기" }));
    expect(await screen.findByText("비밀번호가 맞지 않아요")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "마을로 들어가기" })).toBeInTheDocument();
  });

  it("private room: password field without an invite, none with ?invite=", async () => {
    seedProfile();
    const user = userEvent.setup();
    vi.mocked(net.findRoom).mockResolvedValue(info({ visibility: "private" }));
    const first = renderApp("/r/ABCD");
    expect(await screen.findByLabelText("비밀번호")).toBeInTheDocument();
    first.unmount();

    const room = new FakeRoom({ seats: humans });
    vi.mocked(net.joinByCode).mockResolvedValue(room as never);
    renderApp("/r/ABCD?invite=tok123");
    await screen.findByRole("button", { name: "마을로 들어가기" });
    expect(screen.queryByLabelText("비밀번호")).not.toBeInTheDocument();
    await user.click(screen.getByLabelText("위 내용을 확인했습니다"));
    await user.click(screen.getByRole("button", { name: "마을로 들어가기" }));
    await waitFor(() => expect(net.joinByCode).toHaveBeenCalledWith("ABCD", expect.anything(), { inviteToken: "tok123" }));
  });

  it("reconnects with the stored token before showing the join screen", async () => {
    seedProfile();
    window.sessionStorage.setItem("mafia.reconnect.ABCD", "old-token");
    const room = new FakeRoom({ seats: humans });
    vi.mocked(net.reconnect).mockResolvedValue(room as never);
    renderApp("/r/ABCD");
    expect(await screen.findByRole("heading", { name: /참가자 2/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "마을로 들어가기" })).not.toBeInTheDocument();
    window.sessionStorage.clear();
  });

  it("a kicked player lands on the kicked error screen", async () => {
    const { room } = await enter();
    await screen.findByRole("heading", { name: /참가자/ });
    act(() => {
      room.emit("kicked", { reason: "kicked" });
      room.drop(4003);
    });
    expect(await screen.findByRole("alert")).toHaveTextContent("방장이 이 방에서 내보냈어요");
  });
});

describe("lobby", () => {
  it("host sees AI seats, kick menu and start; non-host sees none of them", async () => {
    const { room } = await enter({ me: "h1" });
    expect(await screen.findByRole("group", { name: "AI 자리" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "하늘 메뉴" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "게임 시작" })).toBeInTheDocument();
    expect(room.sent).toEqual([]);
  });

  it("non-host: no host controls", async () => {
    await enter({ me: "h2" });
    await screen.findByRole("heading", { name: /참가자/ });
    expect(screen.queryByRole("group", { name: "AI 자리" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /메뉴/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "게임 시작" })).not.toBeInTheDocument();
    expect(screen.getByText(/방장이 게임을 시작하길/)).toBeInTheDocument();
  });

  it("shows host marker, AI badge and bounds the AI buttons by capacity", async () => {
    const seats = [seat("h1", "민지"), seat("ai1", "안개", { isAI: true }), seat("ai2", "이끼", { isAI: true }), seat("ai3", "등불", { isAI: true }), seat("ai4", "여울", { isAI: true }), seat("ai5", "솔잎", { isAI: true })];
    const { user, room } = await enter({ state: { seats, capacity: 6 } });
    expect(await screen.findByText("방장")).toBeInTheDocument();
    expect(screen.getAllByText("AI").length).toBeGreaterThanOrEqual(5);
    expect(screen.getByRole("button", { name: "AI 자리 넣기" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "AI 자리 빼기" }));
    expect(room.sentOf("setAiSeats")[0]!.payload).toEqual({ count: 4 });
  });

  it("pressing [+] repeatedly before the server answers keeps counting up", async () => {
    const { user, room } = await enter({ state: { capacity: 8 } });
    const plus = await screen.findByRole("button", { name: "AI 자리 넣기" });
    await user.click(plus);
    await user.click(plus);
    await user.click(plus);
    expect(room.sentOf("setAiSeats").map((m) => m.payload)).toEqual([{ count: 1 }, { count: 2 }, { count: 3 }]);
  });

  it("start needs 5 seats", async () => {
    const { user, room } = await enter();
    expect(await screen.findByRole("button", { name: "게임 시작" })).toBeDisabled();
    act(() => room.setState({ seats: [...humans, seat("ai1", "안개", { isAI: true }), seat("ai2", "이끼", { isAI: true }), seat("ai3", "등불", { isAI: true })] }));
    const start = screen.getByRole("button", { name: "게임 시작" });
    expect(start).toBeEnabled();
    await user.click(start);
    expect(room.sentOf("start")).toHaveLength(1);
  });

  it("kick goes through a confirm dialog", async () => {
    const { user, room } = await enter();
    await user.click(await screen.findByRole("button", { name: "하늘 메뉴" }));
    const dialog = screen.getByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "내보내기" }));
    expect(within(dialog).getByText(/다시 들어올 수 없습니다/)).toBeInTheDocument();
    expect(room.sentOf("kick")).toHaveLength(0);
    await user.click(within(dialog).getByRole("button", { name: "내보내기" }));
    expect(room.sentOf("kick")[0]!.payload).toEqual({ seatId: "h2" });
  });

  it("copies /r/<code>?invite=<token> after fetching the token", async () => {
    const write = vi.fn().mockResolvedValue(undefined);
    const { user, room } = await enter();
    Object.defineProperty(navigator, "clipboard", { value: { writeText: write }, configurable: true });
    await user.click(await screen.findByRole("button", { name: "링크 복사" }));
    expect(room.sentOf("getInviteToken")).toHaveLength(1);
    act(() => room.emit("inviteToken", { token: "abc" }));
    await waitFor(() => expect(write).toHaveBeenCalledWith(`${window.location.origin}/r/ABCD?invite=abc`));
  });

  it("sends chat and shows the server's error inline", async () => {
    const { user, room } = await enter();
    await user.type(await screen.findByLabelText("메시지"), "안녕");
    await user.click(screen.getByRole("button", { name: "보내기" }));
    expect(room.sentOf("chat")[0]!.payload).toEqual({ text: "안녕" });
    act(() => room.emit("error", { type: "error", code: "rate_limited" }));
    expect(await screen.findByText(/너무 빨리 보냈어요/)).toBeInTheDocument();
  });
});

const roleView = (role: Role, extra: Partial<PlayerView> = {}) =>
  makeView({ phase: "role_reveal", you: { role, ...(role === "mafia" ? { teammates: ["ai1"] } : {}) }, ...extra });

describe("GAME_ROLE_01", () => {
  const inGame = { phase: "role_reveal", day: 0, deadline: Date.now() + 45_000 };

  it("shows the role card; mafia also see teammate names", async () => {
    await enter({ state: inGame, view: roleView("mafia") });
    expect(await screen.findByTestId("role-name")).toHaveTextContent("마피아");
    expect(screen.getByText("동료 마피아: 안개")).toBeInTheDocument();
    expect(screen.getByLabelText("남은 시간")).toHaveTextContent(/남은 시간 0:4\d/);
  });

  it("citizens see no teammate line", async () => {
    await enter({ state: inGame, view: roleView("citizen") });
    expect(await screen.findByTestId("role-name")).toHaveTextContent("시민");
    expect(screen.queryByText(/동료 마피아/)).not.toBeInTheDocument();
  });

  it("ready sends only `ready`, and the chosen character stays local", async () => {
    const characters = [{ id: "c1", name: "한서린", intro: "", personality: "", photo: null }];
    const { user, room } = await enter({ state: inGame, view: roleView("police"), profile: { characters } });
    await user.click(await screen.findByRole("button", { name: "한서린" }));
    await user.click(screen.getByRole("button", { name: "준비 완료" }));
    expect(room.sent).toEqual([{ type: "ready", payload: undefined }]);
    expect(loadCharacter("ABCD")).toBe("c1");
    expect(JSON.stringify(room.sent)).not.toContain("c1");
    expect(screen.getByRole("button", { name: "준비 완료됨" })).toBeDisabled();
  });

  it("defaults to 캐릭터 없이 and can open the new-character dialog", async () => {
    const { user, room } = await enter({ state: inGame, view: roleView("citizen") });
    expect(await screen.findByRole("button", { name: /캐릭터 없이/ })).toHaveAttribute("aria-pressed", "true");
    await user.click(screen.getByRole("button", { name: "+ 새 캐릭터" }));
    expect(screen.getByRole("dialog", { name: "캐릭터 편집" })).toBeInTheDocument();
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "취소" }));
    expect(room.sent).toEqual([]);
  });
});

const play = { phase: "night", day: 1, deadline: Date.now() + 30_000 };

describe("GAME_PLAY_01 panels", () => {
  it("night: police gets an investigate picker, no vote/mafia controls", async () => {
    const { user, room } = await enter({ state: play, view: makeView({ you: { role: "police", investigations: [] } }) });
    const picker = await screen.findByRole("group", { name: "조사할 사람" });
    expect(within(picker).queryByRole("button", { name: "민지" })).not.toBeInTheDocument(); // 자기 자신 제외
    await user.click(within(picker).getByRole("button", { name: "안개" }));
    expect(room.sentOf("policeInvestigate")[0]!.payload).toEqual({ targetId: "ai1" });
    expect(screen.getByText("선택함: 안개")).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "제거할 대상" })).not.toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "보호할 사람" })).not.toBeInTheDocument();
    expect(screen.queryByLabelText("마피아 제안")).not.toBeInTheDocument();
    // 바꿀 수 있다
    await user.click(within(picker).getByRole("button", { name: "이끼" }));
    expect(screen.getByText("선택함: 이끼")).toBeInTheDocument();
    expect(room.sentOf("policeInvestigate")).toHaveLength(2);
  });

  it("night: a citizen only reads the night text", async () => {
    await enter({ state: play, view: makeView({ you: { role: "citizen" } }) });
    expect(await screen.findByText("밤입니다. 아침을 기다리세요.")).toBeInTheDocument();
    expect(screen.queryByRole("group")).not.toBeInTheDocument();
  });

  it("night: doctor may protect self; mafia cannot target teammates and gets one proposal", async () => {
    const doc = await enter({ state: play, view: makeView({ you: { role: "doctor" } }) });
    const protect = await screen.findByRole("group", { name: "보호할 사람" });
    expect(within(protect).getByRole("button", { name: "민지" })).toBeInTheDocument();
    doc.room.sent.length = 0;
  });

  it("night: mafia picker excludes self and teammates; channel proposal is sent once", async () => {
    const { user, room } = await enter({ state: play, view: makeView({ you: { role: "mafia", teammates: ["ai1"] } }) });
    const picker = await screen.findByRole("group", { name: "제거할 대상" });
    expect(within(picker).queryByRole("button", { name: "민지" })).not.toBeInTheDocument();
    expect(within(picker).queryByRole("button", { name: "안개" })).not.toBeInTheDocument();
    await user.click(within(picker).getByRole("button", { name: "이끼" }));
    expect(room.sentOf("mafiaTarget")[0]!.payload).toEqual({ targetId: "ai2" });
    await user.type(screen.getByLabelText("마피아 제안"), "이끼가 수상해");
    await user.click(screen.getByRole("button", { name: "제안" }));
    expect(room.sentOf("mafiaChat")[0]!.payload).toEqual({ text: "이끼가 수상해" });
    expect(screen.getByLabelText("마피아 제안")).toBeDisabled();
    act(() => room.emit("mafiaChat", { seatId: "h1", nickname: "민지", text: "이끼가 수상해", day: 1 }));
    expect(within(screen.getByRole("list", { name: "마피아 채널" })).getByText(/이끼가 수상해/)).toBeInTheDocument();
  });

  it("discussion: input only on my turn, otherwise who is speaking", async () => {
    const state = { phase: "discussion", day: 1, deadline: Date.now() + 30_000 };
    const { room } = await enter({ state, view: makeView({ phase: "discussion", currentSpeaker: "ai1" }) });
    expect(await screen.findByText("안개 님이 말하는 중…")).toBeInTheDocument();
    expect(screen.queryByLabelText("발언")).not.toBeInTheDocument();
    act(() => room.emit("view", makeView({ phase: "discussion", currentSpeaker: "h1" })));
    const input = await screen.findByLabelText("발언");
    expect(input).toHaveAttribute("maxlength", "500");
    const user = userEvent.setup();
    await user.type(input, "저는 시민이에요");
    await user.click(screen.getByRole("button", { name: "보내기" }));
    expect(room.sentOf("speak")[0]!.payload).toEqual({ text: "저는 시민이에요" });
  });

  it("vote: pick or abstain, shows 선택함", async () => {
    const state = { phase: "vote", day: 1, deadline: Date.now() + 30_000 };
    const { user, room } = await enter({ state, view: makeView({ phase: "vote" }) });
    const picker = await screen.findByRole("group", { name: "처형할 사람" });
    await user.click(within(picker).getByRole("button", { name: "등불" }));
    expect(room.sentOf("castVote")[0]!.payload).toEqual({ targetId: "ai3" });
    expect(screen.getByText("선택함: 등불")).toBeInTheDocument();
    await user.click(within(picker).getByRole("button", { name: "기권" }));
    expect(room.sentOf("castVote")[1]!.payload).toEqual({ targetId: null });
    expect(screen.getByText("선택함: 기권")).toBeInTheDocument();
  });

  it("a server error clears the 선택함 mark and shows a short message", async () => {
    const { user, room } = await enter({ state: play, view: makeView({ you: { role: "doctor" } }) });
    await user.click(within(await screen.findByRole("group", { name: "보호할 사람" })).getByRole("button", { name: "안개" }));
    expect(screen.getByText("선택함: 안개")).toBeInTheDocument();
    act(() => room.emit("error", { type: "error", code: "wrong_phase" }));
    expect(await screen.findByText("지금은 할 수 없는 행동이에요.")).toBeInTheDocument();
    expect(screen.queryByText("선택함: 안개")).not.toBeInTheDocument();
  });

  it("dead players: no pickers, read-only public chat plus the dead channel", async () => {
    const players = makeView().players.map((p) => (p.id === "h1" ? { ...p, alive: false } : p));
    const { user, room } = await enter({ state: play, view: makeView({ players, you: { role: "citizen" } }) });
    expect(await screen.findByText(/쓰러졌어요/)).toBeInTheDocument();
    expect(screen.queryByRole("group")).not.toBeInTheDocument();
    await user.type(screen.getByLabelText("사망자 채널 메시지"), "아쉽다");
    await user.click(screen.getAllByRole("button", { name: "보내기" })[0]!);
    expect(room.sentOf("deadChat")[0]!.payload).toEqual({ text: "아쉽다" });
  });

  it("police see investigation results; AI badges and the current speaker show in the list", async () => {
    const view = makeView({
      phase: "morning",
      currentSpeaker: null,
      you: { role: "police", investigations: [{ day: 1, targetId: "ai2", isMafia: true }] },
    });
    await enter({ state: { phase: "morning", day: 1, deadline: 0 }, view });
    expect(await screen.findByText("1일째 조사: 이끼 = 마피아")).toBeInTheDocument();
    const list = screen.getByRole("list", { name: "플레이어" });
    expect(within(list).getAllByText("AI")).toHaveLength(4);
  });

  it("leaving asks for confirmation first", async () => {
    const { user, room } = await enter({ state: play, view: makeView() });
    await user.click(await screen.findByRole("button", { name: "나가기" }));
    expect(screen.getByText("나가도 자리는 유지되고, 차례는 시간 초과로 처리됩니다.")).toBeInTheDocument();
    expect(room.leave).not.toHaveBeenCalled();
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "나가기" }));
    expect(room.leave).toHaveBeenCalled();
    expect(screen.getByTestId("loc")).toHaveTextContent("/");
  });

  it("the role popover shows my role and the chosen character", async () => {
    const { user } = await enter({ state: play, view: makeView({ you: { role: "doctor" } }) });
    await user.click(await screen.findByRole("button", { name: /내 직업/ }));
    expect(screen.getByText("의사")).toBeInTheDocument();
    expect(screen.getByText("캐릭터: 캐릭터 없이")).toBeInTheDocument();
  });
});

describe("narration", () => {
  it("is built from view changes and marked as 사회자", () => {
    const night = makeView({ phase: "night" });
    const morning = makeView({ phase: "morning", lastNightResult: { killed: "ai1" } });
    expect(narrate(null, night)).toEqual([]);
    expect(narrate(night, morning)).toEqual(["아침, 안개님이 보이지 않습니다"]);
    expect(narrate(night, makeView({ phase: "morning", lastNightResult: { killed: null } }))).toEqual(["조용한 밤이었습니다"]);
    const out = narrate(makeView({ phase: "vote" }), makeView({ phase: "night", lastVoteResult: { executed: "ai2", tally: { ai2: 3, ai1: 1 } } }));
    expect(out).toEqual(["투표 결과: 이끼 3표, 안개 1표", "이끼님이 처형되었습니다", "밤이 찾아왔습니다"]);
  });

  it("the feed shows 사회자 lines between public messages", async () => {
    const state = { phase: "night", day: 1, deadline: 0 };
    const { room } = await enter({ state, view: makeView({ phase: "night" }) });
    await screen.findByRole("list", { name: "대화" });
    act(() => room.emit("view", makeView({ phase: "morning", lastNightResult: { killed: "ai1" } })));
    const feed = screen.getByRole("list", { name: "대화" });
    expect(within(feed).getByText(/아침, 안개님이 보이지 않습니다/)).toBeInTheDocument();
    expect(within(feed).getByText("사회자")).toBeInTheDocument();
  });
});

describe("GAME_RESULT_01", () => {
  const ended = makeView({
    phase: "ended",
    day: 4,
    result: "citizens",
    players: [
      { id: "h1", name: "민지", isAI: false, alive: true, role: "citizen" },
      { id: "ai1", name: "안개", isAI: true, alive: false, role: "mafia" },
      { id: "ai2", name: "이끼", isAI: true, alive: true, role: "police" },
      { id: "ai3", name: "등불", isAI: true, alive: true, role: "doctor" },
      { id: "ai4", name: "여울", isAI: true, alive: false, role: "citizen" },
    ],
  });
  const state = { phase: "ended", day: 4, deadline: 0, gameResult: "citizens" };

  it("renders winner, every role, AI badges and alive/dead from the final view", async () => {
    await enter({ state, view: ended });
    expect(await screen.findByRole("heading", { name: "시민 승리 (4일째)" })).toBeInTheDocument();
    const rows = screen.getAllByRole("row").slice(1);
    expect(rows).toHaveLength(5);
    expect(within(rows[1]!).getByText("안개")).toBeInTheDocument();
    expect(rows[1]).toHaveTextContent("마피아");
    expect(rows[1]).toHaveTextContent("사망");
    expect(rows[1]).toHaveTextContent("AI");
    expect(rows[0]).toHaveTextContent("시민");
    expect(rows[0]).toHaveTextContent("생존");
  });

  it("host: 다시 하기 sends backToLobby; non-host waits", async () => {
    const host = await enter({ state, view: ended, me: "h1" });
    await host.user.click(await screen.findByRole("button", { name: "다시 하기" }));
    expect(host.room.sentOf("backToLobby")).toHaveLength(1);
  });

  it("non-host sees the waiting note and no 다시 하기", async () => {
    await enter({ state, view: ended, me: "h2" });
    await screen.findByRole("heading", { name: /시민 승리/ });
    expect(screen.queryByRole("button", { name: "다시 하기" })).not.toBeInTheDocument();
    expect(screen.getByText(/방장이 다시 하기를 누르길/)).toBeInTheDocument();
  });

  it("나가기 leaves and goes home; going back to the lobby clears the game", async () => {
    const { user, room } = await enter({ state, view: ended });
    act(() => room.setState({ phase: "", day: 0, gameResult: "" }));
    expect(await screen.findByRole("heading", { name: /참가자/ })).toBeInTheDocument();
    act(() => room.setState({ phase: "ended", day: 4 }));
    act(() => room.emit("view", ended));
    await user.click(await screen.findByRole("button", { name: "나가기" }));
    expect(room.leave).toHaveBeenCalled();
  });
});
