import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { PlayerView } from "@mafia/engine";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as net from "../lib/net";
import { RECORD_KEY } from "../lib/personaRecord";
import { RoomSession } from "../lib/roomSession";
import { FakeRoom, makeView, seat } from "../test/fakeRoom";
import { ROOMS } from "../test/fixtures";
import { renderApp, seedProfile } from "../test/utils";

vi.mock("../lib/net", async (orig) => ({
  ...(await orig<typeof import("../lib/net")>()),
  listRooms: vi.fn(),
  findRoom: vi.fn(),
  joinByCode: vi.fn(),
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
  vi.mocked(net.listRooms).mockReset().mockResolvedValue(ROOMS);
  vi.mocked(net.reconnect).mockReset().mockResolvedValue(null);
});

const humans = [seat("h1", "민지"), seat("h2", "하늘")];
const watchers = [
  { id: "s1", nickname: "구경꾼" },
  { id: "s2", nickname: "나그네" },
];

/** 관전자로 방에 들어와 있는 상태로 /r/ABCD 를 연다 */
async function watch(opts: { state?: Record<string, unknown>; view?: PlayerView } = {}) {
  seedProfile();
  const room = new FakeRoom({ seats: humans, spectators: watchers, ...opts.state });
  const session = new RoomSession();
  await session.adopt(room);
  room.emit("you", { spectator: true });
  if (opts.view) room.emit("view", opts.view);
  renderApp("/r/ABCD", session);
  return { room, session, user: userEvent.setup() };
}

/** 관전자에게 가는 공개 view: 내 직업·viewerId 없음 */
const publicView = (over: Partial<PlayerView> = {}) => makeView({ viewerId: null, you: null, ...over });

describe("RoomJoin: 관전하기", () => {
  it("is enabled in a waiting lobby and joins with spectate", async () => {
    seedProfile();
    const user = userEvent.setup();
    const room = new FakeRoom({ seats: humans, spectators: [] });
    vi.mocked(net.joinByCode).mockResolvedValue(room as never);
    renderApp("/r/ABCD");
    const btn = await screen.findByRole("button", { name: "관전하기" });
    expect(btn).toBeDisabled(); // 데이터 고지 확인 전
    await user.click(screen.getByLabelText("위 내용을 확인했습니다"));
    expect(btn).toBeEnabled();
    await user.click(btn);
    await waitFor(() => expect(net.joinByCode).toHaveBeenCalledWith("ABCD", expect.objectContaining({ id: "test-id" }), { spectate: true }));
    // 들어오면 대기실이 보인다
    expect(await screen.findByRole("heading", { name: /참가자/ })).toBeInTheDocument();
  });

  it("private rooms need the password for spectators too", async () => {
    seedProfile();
    const user = userEvent.setup();
    vi.mocked(net.findRoom).mockResolvedValue(info({ visibility: "private" }));
    vi.mocked(net.joinByCode).mockResolvedValue(new FakeRoom({ seats: humans }) as never);
    renderApp("/r/ABCD");
    await user.type(await screen.findByLabelText("비밀번호"), "1234");
    await user.click(screen.getByLabelText("위 내용을 확인했습니다"));
    await user.click(screen.getByRole("button", { name: "관전하기" }));
    await waitFor(() => expect(net.joinByCode).toHaveBeenCalledWith("ABCD", expect.anything(), { password: "1234", spectate: true }));
  });

  // 정원이 차도 시작 전이면 관전으로 (사용자 2026-10-23 "참가자 꽉차도 플레이 시작 안하면 관전자로 사람 들어갈 수 있게 해")
  it("a full room in the lobby: says 관전 is possible, 관전하기 is the primary (Enter) button", async () => {
    seedProfile();
    const user = userEvent.setup();
    vi.mocked(net.findRoom).mockResolvedValue(info({ status: "full", players: 6, spectators: 1, spectatorMax: 2 }));
    vi.mocked(net.joinByCode).mockResolvedValue(new FakeRoom({ seats: humans }) as never);
    renderApp("/r/ABCD");
    expect(await screen.findByText("참가 자리는 찼어요. 관전으로 들어갈 수 있어요.")).toBeInTheDocument();
    expect(screen.queryByText(/자리가 나는 다른 방을 찾아/)).not.toBeInTheDocument();
    await user.click(screen.getByLabelText("위 내용을 확인했습니다"));
    expect(screen.getByRole("button", { name: "마을로 들어가기" })).toBeDisabled();
    const watchBtn = screen.getByRole("button", { name: "관전하기" });
    expect(watchBtn).toHaveAttribute("type", "submit");
    expect(watchBtn.className).toMatch(/primary/);
    await user.click(watchBtn);
    await waitFor(() => expect(net.joinByCode).toHaveBeenCalledWith("ABCD", expect.anything(), { spectate: true }));
  });

  it("a full room whose spectator seats are full too: both buttons off and the spectators_full text", async () => {
    seedProfile();
    const user = userEvent.setup();
    vi.mocked(net.findRoom).mockResolvedValue(info({ status: "full", players: 6, spectators: 2, spectatorMax: 2 }));
    renderApp("/r/ABCD");
    expect(await screen.findByRole("alert")).toHaveTextContent("관전 자리가 가득 찼어요");
    await user.click(screen.getByLabelText("위 내용을 확인했습니다"));
    expect(screen.getByRole("button", { name: "관전하기" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "마을로 들어가기" })).toBeDisabled();
    expect(net.joinByCode).not.toHaveBeenCalled();
  });

  it("?spectate=1 from the room list makes 관전하기 the Enter button even if a seat freed up", async () => {
    seedProfile();
    const user = userEvent.setup();
    vi.mocked(net.joinByCode).mockResolvedValue(new FakeRoom({ seats: humans }) as never);
    renderApp("/r/ABCD?spectate=1");
    await user.click(await screen.findByLabelText("위 내용을 확인했습니다"));
    expect(screen.getByRole("button", { name: "관전하기" })).toHaveAttribute("type", "submit");
    expect(screen.getByRole("button", { name: "마을로 들어가기" })).toBeEnabled();
    await user.keyboard("{Enter}");
    await waitFor(() => expect(net.joinByCode).toHaveBeenCalledWith("ABCD", expect.anything(), { spectate: true }));
  });

  it("while playing: the usual error screen, 관전하기 disabled and a note", async () => {
    seedProfile();
    vi.mocked(net.findRoom).mockResolvedValue(info({ status: "playing" }));
    renderApp("/r/ABCD");
    expect(await screen.findByRole("alert")).toHaveTextContent("이미 게임이 시작됐어요");
    expect(screen.getByRole("button", { name: "관전하기" })).toBeDisabled();
    expect(screen.getByText("게임 중에는 관전할 수 없어요")).toBeInTheDocument();
    expect(net.joinByCode).not.toHaveBeenCalled();
  });

  it("spectators_full from the server lands on the error screen", async () => {
    seedProfile();
    const user = userEvent.setup();
    vi.mocked(net.joinByCode).mockRejectedValue(new net.NetError("spectators_full"));
    renderApp("/r/ABCD");
    await user.click(await screen.findByLabelText("위 내용을 확인했습니다"));
    await user.click(screen.getByRole("button", { name: "관전하기" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("관전 자리가 가득 찼어요");
  });
});

describe("RoomList: 정원이 찬 방은 관전하기 (사용자 2026-10-23)", () => {
  const full = { ...ROOMS[0]!, code: "FULL", name: "꽉 찬 방", players: 8, capacity: 8, status: "full" as const };

  it("a full public room: enabled 관전하기 that opens the join screen in spectate mode", async () => {
    seedProfile();
    const user = userEvent.setup();
    vi.mocked(net.listRooms).mockResolvedValue([{ ...full, spectators: 1, spectatorMax: 2 }]);
    renderApp("/rooms");
    const btn = await screen.findByRole("button", { name: "꽉 찬 방 관전하기" });
    expect(btn).toBeEnabled();
    await user.click(btn);
    expect(screen.getByTestId("loc").textContent).toBe("/r/FULL?spectate=1");
  });

  it("a full private room: the password dialog says 관전 and joins with spectate", async () => {
    seedProfile();
    const user = userEvent.setup();
    vi.mocked(net.listRooms).mockResolvedValue([{ ...full, visibility: "private" }]);
    vi.mocked(net.joinByCode).mockResolvedValue(new FakeRoom({ code: "FULL", visibility: "private", seats: humans }) as never);
    renderApp("/rooms");
    await user.click(await screen.findByRole("button", { name: "꽉 찬 방 관전하기" }));
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent("꽉 찬 방 관전");
    expect(within(dialog).queryByRole("button", { name: "입장" })).not.toBeInTheDocument();
    await user.type(within(dialog).getByLabelText("비밀번호"), "1234");
    await user.click(within(dialog).getByRole("button", { name: "관전하기" }));
    await waitFor(() => expect(net.joinByCode).toHaveBeenCalledWith("FULL", expect.anything(), { password: "1234", spectate: true }));
    await waitFor(() => expect(screen.getByTestId("loc").textContent).toBe("/r/FULL"));
  });

  it("spectator seats full too: disabled 관전 마감 with a tooltip", async () => {
    seedProfile();
    vi.mocked(net.listRooms).mockResolvedValue([{ ...full, spectators: 2, spectatorMax: 2 }]);
    renderApp("/rooms");
    const btn = await screen.findByRole("button", { name: "꽉 찬 방 관전 마감" });
    expect(btn).toBeDisabled();
    expect(btn).toHaveAttribute("title", "참가 자리와 관전 자리가 모두 찼어요");
  });

  it("falls back to 2 spectator seats when the server does not say", async () => {
    seedProfile();
    vi.mocked(net.listRooms).mockResolvedValue([{ ...full, spectators: 2 }]);
    renderApp("/rooms");
    expect(await screen.findByRole("button", { name: "꽉 찬 방 관전 마감" })).toBeDisabled();
  });

  it("a room in play stays blocked", async () => {
    seedProfile();
    vi.mocked(net.listRooms).mockResolvedValue([{ ...full, status: "playing" }]);
    renderApp("/rooms");
    expect(await screen.findByRole("button", { name: "꽉 찬 방 들어가기" })).toBeDisabled();
  });
});

describe("RoomList: 관전 N", () => {
  it("shows the spectator count only when above zero", async () => {
    seedProfile();
    vi.mocked(net.listRooms).mockResolvedValue([
      { ...ROOMS[0]!, spectators: 3 },
      { ...ROOMS[1]!, spectators: 0 },
    ]);
    renderApp("/rooms");
    const rows = await screen.findAllByRole("row");
    expect(within(rows[1]!).getByText("관전 3")).toBeInTheDocument();
    expect(rows[2]).not.toHaveTextContent("관전");
  });
});

describe("lobby as a spectator", () => {
  it("shows no banner, lets the spectator chat (사용자 2026-10-21), no host or ready controls, and a leave button", async () => {
    const { room, user } = await watch({ state: { chat: [{ seatId: "h1", nickname: "민지", text: "어서 와", at: 1 }], hostId: "h1" } });
    expect(await screen.findByText(/어서 와/)).toBeInTheDocument();
    expect(screen.queryByText(/관전 중이에요/)).not.toBeInTheDocument();
    await user.type(screen.getByRole("textbox", { name: "메시지" }), "구경 왔어요");
    await user.click(screen.getByRole("button", { name: "보내기" }));
    expect(room.sentOf("chat")).toEqual([{ type: "chat", payload: { text: "구경 왔어요" } }]);
    expect(screen.queryByRole("button", { name: "게임 시작" })).not.toBeInTheDocument();
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "빈자리에 AI 넣기" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /메뉴/ })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "나가기" })).toBeInTheDocument();
    expect(screen.queryByText(/\(나\)/)).not.toBeInTheDocument();
  });

  it("everyone sees a spectator list under the participants; empty state when nobody watches (사용자 2026-10-20)", async () => {
    seedProfile();
    const room = new FakeRoom({ seats: humans, spectators: watchers });
    const session = new RoomSession();
    await session.adopt(room);
    room.emit("you", { seatId: "h1" });
    renderApp("/r/ABCD", session);
    expect(await screen.findByRole("heading", { name: "관전자 2 / 2" })).toBeInTheDocument();
    // 참가자 칸과 같은 카드, 관전 자리 2개 고정 (사용자 2026-10-21): 둘 다 차면 빈 칸 없음
    const list = screen.getByRole("list", { name: "관전자 2 / 2" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(2);
    expect(within(list).getByText("구경꾼")).toBeInTheDocument();
    expect(within(list).getByText("나그네")).toBeInTheDocument();
    expect(screen.queryByText(/관전 중이에요/)).not.toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "메시지" })).toBeInTheDocument();
    act(() => room.setState({ spectators: [] }));
    // 아무도 없으면 빈 관전 칸 2개 (방장 h1 에게는 눌리지 않는 칸)
    const empty = await screen.findByRole("list", { name: "관전자 0 / 2" });
    expect(within(empty).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["빈자리", "빈자리"]);
    expect(within(empty).queryByRole("button")).not.toBeInTheDocument();
  });

  it("leaving sends the user home and drops the room", async () => {
    const { room, user } = await watch();
    await user.click(await screen.findByRole("button", { name: "나가기" }));
    expect(room.leave).toHaveBeenCalled();
    expect(screen.getByTestId("loc")).toHaveTextContent("/");
  });
});

describe("game screens as a spectator", () => {
  const playing = { phase: "night", day: 1, deadline: 0, status: "playing" };

  it("GameRole: only the waiting message, no role card, personas or ready", async () => {
    const { room } = await watch({ state: { ...playing, phase: "role_reveal" }, view: publicView({ phase: "role_reveal" }) });
    expect(await screen.findByText("참가자들이 직업을 확인하는 중이에요")).toBeInTheDocument();
    expect(screen.queryByTestId("role-name")).not.toBeInTheDocument();
    expect(screen.queryByText("당신의 직업")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /준비/ })).not.toBeInTheDocument();
    expect(screen.queryByText(/페르소나/)).not.toBeInTheDocument();
    expect(room.sentOf("ready")).toHaveLength(0);
  });

  it("GamePlay: read-only with the 관전 중 tag, player list, public chat and narration", async () => {
    const view = publicView({
      phase: "discussion",
      day: 2,
      suspicion: { ai1: 2 },
      players: [
        { id: "h1", name: "민지", isAI: false, alive: true },
        { id: "ai1", name: "안개", isAI: true, alive: true },
        { id: "ai2", name: "이끼", isAI: true, alive: false },
      ],
      messages: [{ day: 2, playerId: "ai1", text: "누가 수상해요" }],
    });
    const { room } = await watch({ state: { ...playing, phase: "night", day: 2 }, view: publicView({ phase: "night", day: 2 }) });
    act(() => room.setState({ phase: "discussion" }));
    act(() => room.emit("view", view)); // 단계가 바뀌면 사회자 문장이 붙는다
    expect(await screen.findByText("관전 중")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /2일째/ })).toBeInTheDocument();
    const feed = screen.getByRole("list", { name: "대화" });
    expect(within(feed).getByText(/누가 수상해요/)).toBeInTheDocument();
    expect(within(feed).getByText("사회자")).toBeInTheDocument();
    const players = screen.getByRole("list", { name: "플레이어" });
    expect(within(players).getByText("의심 2")).toBeInTheDocument();
    expect(players).toHaveTextContent("사망");
    // 조작·입력 없음
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(screen.queryByRole("group")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /내 직업/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "보내기" })).not.toBeInTheDocument();
    expect(screen.queryByText(/\(나\)/)).not.toBeInTheDocument();
  });

  it.each(["night", "morning", "vote", "last_words", "final_vote", "free_talk"] as const)(
    "GamePlay %s: no panels, inputs or role-specific controls",
    async (phase) => {
      await watch({ state: { ...playing, phase }, view: publicView({ phase, nominee: phase === "last_words" || phase === "final_vote" ? "ai1" : null }) });
      await screen.findByText("관전 중");
      expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
      expect(screen.queryByRole("group")).not.toBeInTheDocument();
      expect(screen.queryByRole("region", { name: "행동" })).not.toBeInTheDocument();
      // 참가자 카드 보기(프로필 카드)만 빼고, 누를 수 있는 건 나가기뿐
      const buttons = screen.getAllByRole("button").filter((b) => !b.getAttribute("aria-label")?.endsWith("프로필 카드"));
      expect(buttons.map((b) => b.textContent)).toEqual(["나가기"]);
    },
  );

  it("GameResult: the result table without 다시 하기, with 나가기", async () => {
    const ended = publicView({
      phase: "ended",
      day: 4,
      result: "citizens",
      players: [
        { id: "h1", name: "민지", isAI: false, alive: true, role: "citizen" },
        { id: "ai1", name: "안개", isAI: true, alive: false, role: "mafia" },
      ],
    });
    const { room, user } = await watch({ state: { phase: "ended", day: 4, deadline: 0, gameResult: "citizens", status: "playing" }, view: ended });
    expect(await screen.findByRole("heading", { name: "시민 승리 (4일째)" })).toBeInTheDocument();
    expect(screen.getAllByRole("row").slice(1)).toHaveLength(2);
    expect(screen.queryByRole("button", { name: "다시 하기" })).not.toBeInTheDocument();
    expect(screen.queryByText(/방장이 다시 하기를 누르길/)).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "사건 일지 보기" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "나가기" }));
    expect(room.leave).toHaveBeenCalled();
  });

  it("never touches the persona record or the character choice", async () => {
    window.localStorage.removeItem(RECORD_KEY);
    window.localStorage.setItem("mafia.character.ABCD", "p1");
    const { room } = await watch({ state: { ...playing, phase: "discussion", day: 2 }, view: publicView({ phase: "discussion", day: 2 }) });
    await screen.findByText("관전 중");
    act(() => room.setState({ phase: "ended" }));
    act(() => room.emit("view", publicView({ phase: "ended", result: "citizens", day: 2 })));
    await screen.findByRole("heading", { name: /시민 승리/ });
    expect(window.localStorage.getItem(RECORD_KEY)).toBeNull();
  });
});

describe("RoomSession", () => {
  it("marks a spectator from the `you` message; a player stays a non-spectator", async () => {
    const room = new FakeRoom({ seats: humans, spectators: watchers });
    const session = new RoomSession();
    await session.adopt(room);
    expect(session.getState().spectator).toBe(false);
    room.emit("you", { seatId: "h1" });
    expect(session.getState()).toMatchObject({ spectator: false, mySeatId: "h1" });
    expect(session.getState().spectators).toEqual(watchers);

    const other = new RoomSession();
    const room2 = new FakeRoom({ seats: humans });
    await other.adopt(room2);
    room2.emit("you", { spectator: true });
    room2.emit("view", publicView());
    expect(other.getState()).toMatchObject({ spectator: true, mySeatId: null });
    expect(other.getState().view?.viewerId).toBeNull();
  });
});

// 참가자는 관전으로 옮길 수 있고, 방장에게는 버튼이 없다 (사용자 2026-10-21)
describe("RoomLobby: 관전으로 옮기기", () => {
  async function seated(me: string) {
    seedProfile();
    const room = new FakeRoom({ seats: humans, spectators: [watchers[0]!], hostId: "h1" });
    const session = new RoomSession();
    await session.adopt(room);
    room.emit("you", { seatId: me });
    renderApp("/r/ABCD", session);
    return { room, user: userEvent.setup() };
  }

  it("a participant sends spectate and the lobby turns into the spectator view", async () => {
    const { room, user } = await seated("h2");
    await user.click(await screen.findByRole("button", { name: "관전으로 옮기기" }));
    expect(room.sent.map((m) => m.type)).toContain("spectate");
    act(() => room.emit("you", { spectator: true }));
    // 관전자가 되면 참가자 빈자리는 "참가하기" 칸이 된다. 대기실 채팅 입력칸은 그대로
    await waitFor(() => expect(screen.getAllByRole("button", { name: "빈자리로 참가하기" }).length).toBeGreaterThan(0));
    expect(screen.getByRole("textbox", { name: "메시지" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "관전으로 옮기기" })).not.toBeInTheDocument();
  });

  it("the host has no such button", async () => {
    await seated("h1");
    await screen.findByText("관전자 1 / 2");
    expect(screen.queryByRole("button", { name: "관전으로 옮기기" })).not.toBeInTheDocument();
  });
});

describe("RoomLobby: 관전자가 빈자리로 참가하기", () => {
  it("a spectator presses an empty seat to take it; spectators show as cards", async () => {
    const { room, user } = await watch();
    const list = screen.getByRole("list", { name: /관전자/ });
    expect(within(list).getByText("구경꾼")).toBeInTheDocument();
    await user.click(screen.getAllByRole("button", { name: "빈자리로 참가하기" })[0]!);
    expect(room.sent.map((m) => m.type)).toContain("takeSeat");
  });
});
