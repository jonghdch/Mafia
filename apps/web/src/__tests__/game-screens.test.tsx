import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { PlayerView, Role } from "@mafia/engine";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { loadCharacter, saveCharacter } from "../lib/characterChoice";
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
  it("a guest goes straight to the entry screen (no profile popup)", async () => {
    renderApp("/r/ABCD");
    expect(await screen.findByRole("button", { name: "마을로 들어가기" })).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("names the provider in the data notice and needs the checkbox", async () => {
    seedProfile();
    const user = userEvent.setup();
    renderApp("/r/ABCD");
    const enterBtn = await screen.findByRole("button", { name: "마을로 들어가기" });
    expect(screen.getByText("채팅은 AI 플레이어·사회자를 위해 OpenAI로 전송되고, 사건 일지용으로 기록됩니다.")).toBeInTheDocument();
    expect(enterBtn).toBeDisabled();
    await user.click(screen.getByLabelText("위 내용을 확인했습니다"));
    expect(enterBtn).toBeEnabled();
  });

  it.each<[string, () => void, string]>([
    ["room not found", () => vi.mocked(net.findRoom).mockResolvedValue(null), "없는 방이에요"],
    // 정원이 찬 방은 관전할 수 있어서 오류 화면이 아니라 입장 화면에 남는다 (spectator.test.tsx)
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
    expect(await screen.findByText("비밀번호가 맞지 않아요.")).toBeInTheDocument();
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

/** 방장이 빈자리를 눌러 창에서 [AI 넣기] (사용자 2026-10-28: 빈자리는 이제 고르는 창을 띄운다) */
async function addAi(user: ReturnType<typeof userEvent.setup>, i = 0) {
  await user.click((await screen.findAllByRole("button", { name: "빈자리 채우기" }))[i]!);
  await user.click(within(await screen.findByRole("dialog", { name: "빈자리 채우기" })).getByRole("button", { name: /AI 넣기/ }));
}

describe("lobby", () => {
  it("host sees AI seats and start, but no ⋯ menu on cards (사용자 2026-10-21); non-host sees none of them", async () => {
    const { room } = await enter({ me: "h1" });
    // AI 자리 칸은 없어지고, 빈자리를 누르면 고르는 창 (사용자 2026-10-20, 2026-10-28)
    expect((await screen.findAllByRole("button", { name: "빈자리 채우기" })).length).toBeGreaterThan(0);
    expect(screen.queryByRole("group", { name: "AI 자리" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "하늘 메뉴" })).not.toBeInTheDocument();
    expect(screen.queryByText("⋯")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "게임 시작" })).toBeInTheDocument();
    expect(room.sent).toEqual([]);
  });

  it("non-host: no host controls", async () => {
    await enter({ me: "h2" });
    await screen.findByRole("heading", { name: /참가자/ });
    expect(screen.queryByRole("button", { name: "빈자리 채우기" })).not.toBeInTheDocument();
    expect(screen.getAllByText("빈자리").length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: /메뉴/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "게임 시작" })).not.toBeInTheDocument();
    expect(screen.getByText(/방장이 게임을 시작하길/)).toBeInTheDocument();
  });

  it("a full room has no empty seats to click; double-clicking a clone asks first, then removes it (사용자 2026-10-21)", async () => {
    const seats = [seat("h1", "민지"), seat("ai1", "안개", { isAI: true }), seat("ai2", "이끼", { isAI: true }), seat("ai3", "등불", { isAI: true }), seat("ai4", "여울", { isAI: true }), seat("ai5", "솔잎", { isAI: true })];
    const { user, room } = await enter({ state: { seats, capacity: 6 } });
    expect(await screen.findByText("방장")).toBeInTheDocument();
    expect(screen.getAllByText("AI").length).toBeGreaterThanOrEqual(5);
    expect(screen.queryByRole("button", { name: "빈자리 채우기" })).not.toBeInTheDocument();
    await user.dblClick(screen.getByRole("button", { name: "등불 클론 설정" }));
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent("클론을 삭제하시겠습니까?");
    // 창 안을 눌러도 그대로, 바깥을 누르면 닫힌다 (사용자 2026-10-21)
    await user.click(within(dialog).getByText("클론을 삭제하시겠습니까?"));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    await user.click(dialog.parentElement!);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await user.dblClick(screen.getByRole("button", { name: "등불 클론 설정" }));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "취소" }));
    // 더블 클릭의 첫 클릭으로 페르소나 창이 뒤늦게 뜨지 않는다
    await new Promise((r) => setTimeout(r, 400));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(room.sentOf("removeAi")).toHaveLength(0);
    await user.dblClick(screen.getByRole("button", { name: "등불 클론 설정" }));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "삭제" }));
    expect(room.sentOf("removeAi")).toEqual([expect.objectContaining({ payload: { seatId: "ai3" } })]);
  });

  it("one click on a person shows their ID card; double-click asks to kick by name; keyboard Delete asks too", async () => {
    const seats = [seat("h1", "민지"), seat("h2", "하늘"), seat("h3", "Kim")];
    const { user, room } = await enter({ state: { seats } });
    // 한 번 누르면 (잠깐 뒤) 요원증
    await user.click(await screen.findByRole("button", { name: "하늘 프로필 카드" }));
    expect(await screen.findByRole("dialog", { name: "하늘 프로필 카드" })).toHaveTextContent("FIELD AGENT ID");
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await user.dblClick(screen.getByRole("button", { name: "하늘 프로필 카드" }));
    let dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent("하늘을 강퇴하시겠습니까?");
    await user.click(within(dialog).getByRole("button", { name: "강퇴" }));
    expect(room.sentOf("kick")[0]!.payload).toEqual({ seatId: "h2" });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    screen.getByRole("button", { name: "Kim 프로필 카드" }).focus();
    await user.keyboard("{Delete}");
    dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent("Kim을(를) 강퇴하시겠습니까?");
    // 내 카드에는 없다
    expect(screen.getByRole("button", { name: "민지 프로필 카드" })).not.toHaveAttribute("aria-keyshortcuts");
  });

  it("a clicked empty seat turns into a waiting AI seat in place, so the grid never shrinks (사용자 2026-10-20)", async () => {
    const { user, room } = await enter({ state: { capacity: 8 } });
    const before = within(await screen.findByRole("list", { name: /참가자/ })).getAllByRole("listitem").length;
    await addAi(user);
    const list = screen.getByRole("list", { name: /참가자/ });
    expect(within(list).getAllByRole("listitem")).toHaveLength(before);
    expect(within(list).getByText("AI 부르는 중")).toBeInTheDocument();
    act(() => room.setState({ seats: [...humans, seat("ai1", "안개", { isAI: true })] }));
    expect(within(list).queryByText("AI 부르는 중")).not.toBeInTheDocument();
    expect(within(list).getAllByRole("listitem")).toHaveLength(before);
  });

  it("the clicked empty seat is replaced in place; the next empty seat button doesn't slide under the pointer", async () => {
    const { user } = await enter({ state: { capacity: 8 } });
    const [clicked, next] = await screen.findAllByRole("button", { name: "빈자리 채우기" });
    const nextSlot = next!.closest("li")!;
    const at = (li: Element) => Array.from(li.parentElement!.children).indexOf(li);
    const nextAt = at(nextSlot);
    await user.click(clicked!);
    await user.click(within(await screen.findByRole("dialog", { name: "빈자리 채우기" })).getByRole("button", { name: /AI 넣기/ }));
    // 누른 버튼이 옆 칸으로 밀려나면 브라우저가 호버 상태를 그대로 들고 간다 (사용자 2026-10-20)
    expect(clicked!.isConnected).toBe(false);
    expect(next!.isConnected).toBe(true);
    expect(next!.closest("li")).toBe(nextSlot);
    expect(at(nextSlot)).toBe(nextAt);
  });

  it("every seated player and AI has a card icon that opens their profile card (사용자 2026-10-20)", async () => {
    const seats = [seat("h1", "민지"), seat("h2", "하늘"), seat("ai1", "안개", { isAI: true })];
    const { user, room } = await enter({ me: "h2", state: { seats } });
    await user.click(await screen.findByRole("button", { name: "민지 프로필 카드" }));
    let dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("FIELD AGENT ID")).toBeInTheDocument();
    expect(within(dialog).getAllByText("민지").length).toBeGreaterThan(0);
    expect(within(dialog).getByText("신입 주민")).toBeInTheDocument();
    // 카드만 뜬다: 닫기 버튼 없이 카드 바깥을 누르면 닫힌다 (사용자 2026-10-20)
    expect(within(dialog).queryByRole("button")).not.toBeInTheDocument();
    await user.click(within(dialog).getByText("FIELD AGENT ID"));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    await user.click(dialog.parentElement!);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: "안개 프로필 카드" }));
    dialog = screen.getByRole("dialog");
    expect(within(within(dialog).getByRole("group", { name: "카드 앞면" })).getByText("AI 플레이어")).toBeInTheDocument();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(room.sent).toEqual([]);
  });

  it("an (i) next to 참가자 opens a small card below it explaining clicks; the kick line is for the host only (사용자 2026-10-21)", async () => {
    const { user } = await enter();
    const info = await screen.findByRole("button", { name: "참가자 카드 사용법" });
    expect(info).toHaveAttribute("aria-expanded", "false");
    await user.click(info);
    expect(info).toHaveAttribute("aria-expanded", "true");
    const tip = screen.getByRole("note");
    expect(tip).toHaveTextContent("카드를 한 번 누르면 요원증을 볼 수 있어요.");
    expect(tip).toHaveTextContent("두 번 누르면 내보낼 수 있어요.");
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("note")).not.toBeInTheDocument();
    await user.click(info);
    await user.click(screen.getByRole("heading", { name: /참가자/ }));
    expect(screen.queryByRole("note")).not.toBeInTheDocument();
  });

  it("non-host (i) only explains viewing", async () => {
    const { user } = await enter({ me: "h2" });
    await user.click(await screen.findByRole("button", { name: "참가자 카드 사용법" }));
    expect(screen.getByRole("note")).toHaveTextContent("카드를 한 번 누르면 요원증을 볼 수 있어요.");
    expect(screen.getByRole("note")).not.toHaveTextContent("내보낼");
  });

  it("my own card has no card icon; clicking it shows my profile card, never my persona (사용자 2026-10-21)", async () => {
    const seats = [seat("h1", "민지"), seat("h2", "하늘")];
    window.localStorage.setItem("mafia.character.ABCD", "c1");
    const { user, room } = await enter({ state: { seats }, profile: { characters: [{ id: "c1", name: "한서린", intro: "비밀 소개", personality: "", photo: null }] } });
    const mine = await screen.findByRole("button", { name: "민지 프로필 카드" });
    expect(mine).not.toHaveClass(/cardBtn/);
    expect(mine.querySelector("svg")).toBeNull();
    // 다른 사람 카드도 아이콘 없이 카드 자체를 누른다 (v1.59)
    expect(screen.getByRole("button", { name: "하늘 프로필 카드" }).querySelector("svg")).toBeNull();
    await user.click(mine);
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getAllByText("민지").length).toBeGreaterThan(0);
    expect(within(dialog).queryByText("한서린")).not.toBeInTheDocument();
    expect(within(dialog).queryByText("비밀 소개")).not.toBeInTheDocument();
    expect(room.sent).toEqual([]);
  });

  it("clone cards have no card icon; the host's one click opens the persona window, not removal (사용자 2026-10-21)", async () => {
    const seats = [seat("h1", "민지"), seat("ai1", "안개", { isAI: true })];
    const { user, room } = await enter({ state: { seats } });
    await screen.findByRole("button", { name: "민지 프로필 카드" });
    expect(screen.queryByRole("button", { name: "안개 프로필 카드" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "안개 클론 설정" }));
    expect(await screen.findByRole("dialog", { name: "안개에 페르소나 입히기" })).toBeInTheDocument();
    expect(room.sentOf("removeAi")).toHaveLength(0);
  });

  it("keyboard on a clone card: Enter opens the persona window, Delete asks to remove it", async () => {
    const seats = [seat("h1", "민지"), seat("ai1", "안개", { isAI: true })];
    const { user } = await enter({ state: { seats } });
    (await screen.findByRole("button", { name: "안개 클론 설정" })).focus();
    await user.keyboard("{Enter}");
    expect(await screen.findByRole("dialog", { name: "안개에 페르소나 입히기" })).toBeInTheDocument();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    screen.getByRole("button", { name: "안개 클론 설정" }).focus();
    await user.keyboard("{Delete}");
    expect(screen.getByRole("dialog")).toHaveTextContent("클론을 삭제하시겠습니까?");
  });

  describe("AI에 페르소나 입히기 (사용자 2026-10-21)", () => {
    const characters = [
      { id: "c1", name: "검은 고양이", intro: "밤마다 지붕을 돌아다닌다", personality: "말이 짧고 새침하다", photo: "data:image/png;base64,AAAA" },
      { id: "c2", name: "한서린", intro: "", personality: "", photo: null },
    ];

    it("host: the AI card opens a carousel — the AI's own card first, then my personas, never my profile", async () => {
      const seats = [seat("h1", "민지"), seat("ai1", "안개", { isAI: true, aiName: "안개" })];
      const { user, room } = await enter({ state: { seats }, profile: { characters } });
      await user.click(await screen.findByRole("button", { name: "안개 클론 설정" }));
      const dialog = await screen.findByRole("dialog", { name: "안개에 페르소나 입히기" });
      const radios = within(dialog).getAllByRole("radio");
      expect(radios.map((r) => r.getAttribute("aria-label"))).toEqual(["안개 (기본)", "검은 고양이", "한서린"]);
      expect(radios[0]).toHaveAttribute("aria-checked", "true");
      expect(within(dialog).queryByRole("radio", { name: "내 프로필" })).not.toBeInTheDocument();
      // 안내 문구는 없다 (사용자 2026-10-21 "이문구도 그냥 지우자")
      expect(within(dialog).queryByText(/입힐 페르소나를 골라요/)).not.toBeInTheDocument();
      // 지금 입은 카드(기본 클론 포함)면 [선택하기]가 아예 없다 (사용자 2026-10-21)
      expect(within(dialog).queryByRole("button", { name: "선택하기" })).not.toBeInTheDocument();

      // 넘기기만으로는 입히지 않는다
      await user.click(within(dialog).getByRole("button", { name: "다음 페르소나" }));
      expect(room.sentOf("aiPersona")).toHaveLength(0);
      expect(within(dialog).getByRole("radio", { name: "검은 고양이" })).toHaveAttribute("aria-checked", "true");
      const select = within(dialog).getByRole("button", { name: "선택하기" });
      expect(select).toBeEnabled();
      // 카드 아래 이름 줄은 없다 (카드에 이름이 있다). 클론 창의 페르소나 칭호는 "AI 플레이어" (사용자 2026-10-21)
      for (const el of within(dialog).getAllByText("검은 고양이")) expect(el.closest('[role="radio"]')).not.toBeNull();
      expect(within(dialog).queryByText("신입 주민")).not.toBeInTheDocument();
      expect(within(within(dialog).getByRole("radio", { name: "검은 고양이" })).getByText("AI 플레이어")).toBeInTheDocument();
      await user.click(select);
      // 서버가 입혔다고 알려 오면 가운데가 지금 입은 카드가 되어 버튼이 사라진다
      act(() => room.setState({ seats: [seat("h1", "민지"), seat("ai1", "검은 고양이", { isAI: true, aiName: "안개", photo: "data:image/png;base64,AAAA" })] }));
      expect(within(dialog).queryByRole("button", { name: "선택하기" })).not.toBeInTheDocument();
      expect(room.sentOf("aiPersona").at(-1)!.payload).toEqual({
        seatId: "ai1",
        persona: {
          name: "검은 고양이",
          photo: "data:image/png;base64,AAAA",
          intro: "밤마다 지붕을 돌아다닌다",
          personality: "말이 짧고 새침하다",
        },
      });
    });

    it("the centred card flips to its back when pressed, including the AI's own card; side cards don't flip", async () => {
      const seats = [seat("h1", "민지"), seat("ai1", "안개", { isAI: true, aiName: "안개" })];
      const { user } = await enter({ state: { seats }, profile: { characters } });
      await user.click(await screen.findByRole("button", { name: "안개 클론 설정" }));
      const dialog = await screen.findByRole("dialog");
      // 가운데가 AI 기본 카드여도 뒤집힌다 (사용자 2026-11-04)
      expect(within(dialog).getAllByRole("button", { name: "카드 뒤집기" })).toHaveLength(1);
      await user.click(within(dialog).getByRole("button", { name: "다음 페르소나" }));
      const flips = within(dialog).getAllByRole("button", { name: "카드 뒤집기" });
      expect(flips).toHaveLength(1);
      expect(within(dialog).getByRole("radio", { name: "검은 고양이" })).toContainElement(flips[0]!);
      await user.click(flips[0]!);
      expect(flips[0]).toHaveAttribute("aria-pressed", "true");
    });

    it("the carousel centres the persona the AI is wearing; flipping back to the AI's card takes it off", async () => {
      const seats = [seat("h1", "민지"), seat("ai1", "검은 고양이", { isAI: true, aiName: "안개", photo: "data:image/png;base64,AAAA" })];
      const { user, room } = await enter({ state: { seats }, profile: { characters } });
      await user.click(await screen.findByRole("button", { name: "검은 고양이 클론 설정" }));
      const dialog = await screen.findByRole("dialog", { name: "검은 고양이에 페르소나 입히기" });
      expect(within(dialog).getByRole("radio", { name: "검은 고양이" })).toHaveAttribute("aria-checked", "true");
      await user.click(within(dialog).getByRole("button", { name: "이전 페르소나" }));
      await user.click(within(dialog).getByRole("button", { name: "선택하기" }));
      expect(room.sentOf("aiPersona").at(-1)!.payload).toEqual({ seatId: "ai1", persona: null });
    });

    it("host without personas sees only the AI card and a hint", async () => {
      const seats = [seat("h1", "민지"), seat("ai1", "안개", { isAI: true, aiName: "안개" })];
      const { user } = await enter({ state: { seats } });
      await user.click(await screen.findByRole("button", { name: "안개 클론 설정" }));
      const dialog = await screen.findByRole("dialog");
      expect(within(within(dialog).getByRole("group", { name: "카드 앞면" })).getByText("AI 플레이어")).toBeInTheDocument();
      expect(within(dialog).getByText("페르소나를 만들면 클론에게 입힐 수 있어요.")).toBeInTheDocument();
    });

    it("non-host only sees the AI's card", async () => {
      const seats = [seat("h1", "민지"), seat("h2", "하늘"), seat("ai1", "검은 고양이", { isAI: true, aiName: "안개" })];
      const { user, room } = await enter({ me: "h2", state: { seats }, profile: { characters } });
      await user.click(await screen.findByRole("button", { name: "검은 고양이 프로필 카드" }));
      const dialog = screen.getByRole("dialog", { name: "검은 고양이 프로필 카드" });
      expect(within(dialog).queryByRole("radio")).not.toBeInTheDocument();
      expect(within(within(dialog).getByRole("group", { name: "카드 앞면" })).getByText("AI 플레이어")).toBeInTheDocument();
      expect(room.sent).toEqual([]);
    });
  });

  it("adding then removing an AI before the server answers leaves no stuck placeholder (review 2026-10-20)", async () => {
    const { user, room } = await enter({ state: { capacity: 8, seats: [...humans, seat("ai1", "안개", { isAI: true })] } });
    await addAi(user);
    expect(screen.getByText("AI 부르는 중")).toBeInTheDocument();
    await user.dblClick(screen.getByRole("button", { name: "안개 클론 설정" }));
    // 빈자리 창이 닫히는 중일 수 있어 이름으로 찾는다
    await user.click(within(await screen.findByRole("dialog", { name: "클론 삭제" })).getByRole("button", { name: "삭제" }));
    // 서버는 둘을 한 번에 반영: 안개가 빠지고 새 AI 가 들어와 AI 수는 그대로 1
    act(() => room.setState({ seats: [...humans, seat("ai2", "이끼", { isAI: true })] }));
    expect(screen.queryByText("AI 부르는 중")).not.toBeInTheDocument();
    await addAi(user);
    expect(room.sentOf("setAiSeats").map((m) => m.payload)).toEqual([{ count: 2 }, { count: 2 }]);
  });

  it("AI badge comes before the AI name; the host card is marked", async () => {
    const seats = [seat("h1", "민지"), seat("h2", "하늘"), seat("ai1", "안개", { isAI: true })];
    await enter({ state: { seats } });
    const ai = (await screen.findByText("안개")).closest("li")!;
    const badge = within(ai).getByText("AI");
    expect(badge.compareDocumentPosition(within(ai).getByText("안개")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(ai).queryByText("빼기")).not.toBeInTheDocument();
    expect(screen.getByText("민지").closest("li")).toHaveAttribute("data-host", "true");
    expect(screen.getByText("하늘").closest("li")).not.toHaveAttribute("data-host");
  });

  it("clicking empty seats quickly keeps counting up before the server answers", async () => {
    const { user, room } = await enter({ state: { capacity: 8 } });
    await addAi(user);
    await addAi(user);
    await addAi(user);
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

  it("copies /r/<code>?invite=<token> after fetching the token", async () => {
    const write = vi.fn().mockResolvedValue(undefined);
    const { user, room } = await enter();
    Object.defineProperty(navigator, "clipboard", { value: { writeText: write }, configurable: true });
    // 링크 복사는 헤더 #코드 왼쪽의 아이콘 버튼
    const heading = await screen.findByRole("heading", { level: 1 });
    const linkBtn = within(heading).getByRole("button", { name: "초대 링크 복사" });
    expect(linkBtn.compareDocumentPosition(within(heading).getByRole("button", { name: /방 코드/ })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await user.click(linkBtn);
    expect(room.sentOf("getInviteToken")).toHaveLength(1);
    act(() => room.emit("inviteToken", { token: "abc" }));
    await waitFor(() => expect(write).toHaveBeenCalledWith(`${window.location.origin}/r/ABCD?invite=abc`));
    expect(await screen.findByRole("status", { name: "알림" })).toHaveTextContent("초대 링크를 복사했어요");
  });

  it("나가기 is a bordered button, not a ghost one", async () => {
    await enter();
    expect(await screen.findByRole("button", { name: "나가기" })).not.toHaveClass(/ghost/);
  });

  it("the header shows only #ABCD (copies the bare code); the room name sits above the settings line", async () => {
    const write = vi.fn().mockResolvedValue(undefined);
    const { user } = await enter();
    Object.defineProperty(navigator, "clipboard", { value: { writeText: write }, configurable: true });
    const heading = await screen.findByRole("heading", { level: 1 });
    expect(heading).toHaveTextContent(/^#ABCD$/);
    // 방 제목은 설정 줄 위에, 설정 줄에서는 빠진다
    expect(screen.getByRole("heading", { level: 2, name: "오늘 밤의 마을" })).toBeInTheDocument();
    expect(screen.getByText(/클래식 · 인원 6/)).not.toHaveTextContent("오늘 밤의 마을");
    await user.click(within(heading).getByRole("button", { name: "방 코드 ABCD 복사" }));
    expect(write).toHaveBeenCalledWith("ABCD");
    // 본문 줄이 아니라 아래쪽 짧은 알림으로 떴다가 사라진다
    const toast = await screen.findByRole("status", { name: "알림" });
    expect(toast).toHaveTextContent("방 코드를 복사했어요");
    expect(screen.queryByText("방 코드를 복사했어요.")).not.toBeInTheDocument();
    await waitFor(() => expect(toast).toBeEmptyDOMElement(), { timeout: 3000 });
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
  // 마감은 쓰는 순간에 계산한다. 파일을 읽을 때 한 번만 정하면 앞 테스트가 길어질수록 남은 시간이 줄어 깨진다
  const inGame = { phase: "role_reveal", day: 0, get deadline() { return Date.now() + 30_000; } };

  it("shows the role card; mafia also see teammate names", async () => {
    await enter({ state: inGame, view: roleView("mafia") });
    expect(await screen.findByTestId("role-name")).toHaveTextContent("마피아");
    expect(screen.getByText("동료 마피아: 안개")).toBeInTheDocument();
    expect(screen.getByLabelText("남은 시간")).toHaveTextContent(/남은 시간 0:(30|2\d)/);
  });

  it("header: title far left, remaining time centred, leave far right; persona note behind (i) (사용자 2026-10-23)", async () => {
    const { user } = await enter({ state: inGame, view: roleView("citizen") });
    const title = await screen.findByRole("heading", { level: 1, name: "게임 준비" });
    const bar = title.parentElement!;
    expect(Array.from(bar.children).map((c) => c.className.split(" ").pop())).toEqual(["start", "center", "action"]);
    expect(within(bar.children[1] as HTMLElement).getByLabelText("남은 시간")).toBeInTheDocument();
    expect(screen.queryByText("(나만 보임)")).toBeNull();
    await user.click(screen.getByRole("button", { name: "페르소나 공개 범위" }));
    // 마피아 페르소나도 공개 (사용자 2026-10-24 "공개로 바꿈")
    expect(screen.getByRole("note")).toHaveTextContent("고른 페르소나의 이름·사진은 모두에게 보여요.");
  });

  it("citizens see no teammate line", async () => {
    await enter({ state: inGame, view: roleView("citizen") });
    expect(await screen.findByTestId("role-name")).toHaveTextContent("시민");
    expect(screen.queryByText(/동료 마피아/)).not.toBeInTheDocument();
  });

  // 페르소나는 고르는 즉시 이름·사진만 보낸다(소개·성격은 안 보냄). [준비 완료]는 ready 만 (사용자 2026-10-24 "공개로 바꿈")
  it("picking a persona sends its name and photo right away (not intro/personality); ready sends only `ready`", async () => {
    const characters = [{ id: "c1", name: "한서린", intro: "비밀 소개", personality: "숨길 성격", photo: null }];
    const { user, room } = await enter({ state: inGame, view: roleView("police"), profile: { characters } });
    await user.click(await screen.findByRole("radio", { name: "한서린" }));
    expect(screen.getByRole("radio", { name: "한서린" })).toHaveAttribute("aria-checked", "true");
    await waitFor(() => expect(room.sentOf("persona").at(-1)!.payload).toEqual({ name: "한서린", photo: null }));
    expect(room.sentOf("ready")).toHaveLength(0);
    await user.click(screen.getByRole("button", { name: "준비 완료" }));
    expect(room.sent.at(-1)).toEqual({ type: "ready", payload: undefined });
    expect(loadCharacter("ABCD")).toBe("c1");
    expect(JSON.stringify(room.sent)).not.toMatch(/c1|비밀 소개|숨길 성격/);
    // 다른 사람이 아직이면 준비를 취소할 수 있다
    const cancel = screen.getByRole("button", { name: "준비 취소" });
    expect(cancel).toBeEnabled();
    expect(screen.getByRole("button", { name: "다음 페르소나" })).toBeDisabled();
    await user.click(cancel);
    expect(room.sent.at(-1)).toEqual({ type: "unready", payload: undefined });
    expect(screen.getByRole("button", { name: "준비 완료" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "다음 페르소나" })).toBeEnabled();
  });

  it("defaults to my profile card in the middle; no [+ 새 페르소나] button (사용자 2026-10-21)", async () => {
    const { room } = await enter({ state: inGame, view: roleView("citizen") });
    const group = await screen.findByRole("radiogroup", { name: "이번 판 페르소나" });
    expect(within(group).getByRole("radio", { name: "내 프로필" })).toHaveAttribute("aria-checked", "true");
    expect(screen.queryByText(/캐릭터 없이/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /새 페르소나/ })).not.toBeInTheDocument();
    // 내 프로필로 하기 = persona null
    await waitFor(() => expect(room.sent).toEqual([{ type: "persona", payload: null }]));
  });

  it("personas sit on both sides of the profile card; arrows and keys move the pick", async () => {
    const characters = ["c1", "c2", "c3"].map((id, i) => ({ id, name: `페르${i + 1}`, intro: "", personality: "", photo: null }));
    const { user } = await enter({ state: inGame, view: roleView("citizen"), profile: { characters } });
    const group = await screen.findByRole("radiogroup", { name: "이번 판 페르소나" });
    // 가운데 프로필, 오른쪽에 첫 번째·세 번째, 왼쪽에 두 번째
    expect(within(group).getAllByRole("radio").map((r) => r.getAttribute("aria-label"))).toEqual(["페르2", "내 프로필", "페르1", "페르3"]);
    await user.click(screen.getByRole("button", { name: "다음 페르소나" }));
    expect(within(group).getByRole("radio", { name: "페르1" })).toHaveAttribute("aria-checked", "true");
    expect(loadCharacter("ABCD")).toBe("c1");
    within(group).getByRole("radio", { name: "페르1" }).focus();
    await user.keyboard("{ArrowLeft}{ArrowLeft}");
    expect(within(group).getByRole("radio", { name: "페르2" })).toHaveFocus();
    expect(within(group).getByRole("radio", { name: "페르2" })).toHaveAttribute("aria-checked", "true");
    await user.click(screen.getByRole("button", { name: "준비 완료" }));
    expect(screen.getByRole("button", { name: "다음 페르소나" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "준비 취소" })).toBeInTheDocument();
  });

  it("loops: past the right end comes back from the left end, and the other way", async () => {
    const characters = ["c1", "c2"].map((id, i) => ({ id, name: `페르${i + 1}`, intro: "", personality: "", photo: null }));
    const { user } = await enter({ state: inGame, view: roleView("citizen"), profile: { characters } });
    const group = await screen.findByRole("radiogroup", { name: "이번 판 페르소나" });
    // 순서: 페르2, 내 프로필, 페르1
    const next = screen.getByRole("button", { name: "다음 페르소나" });
    await user.click(next); // 페르1 (오른쪽 끝)
    expect(next).toBeEnabled();
    await user.click(next); // 다시 왼쪽 끝 페르2
    expect(within(group).getByRole("radio", { name: "페르2" })).toHaveAttribute("aria-checked", "true");
    await user.click(screen.getByRole("button", { name: "이전 페르소나" })); // 거꾸로 오른쪽 끝 페르1
    expect(within(group).getByRole("radio", { name: "페르1" })).toHaveAttribute("aria-checked", "true");
  });
});

const play = { phase: "night", day: 1, deadline: Date.now() + 30_000 };

describe("GAME_PLAY_01 my persona (사용자 2026-10-21)", () => {
  it("my row and my chat lines use the persona I picked (only on my screen); others keep their names", async () => {
    window.localStorage.setItem("mafia.character.ABCD", "c1");
    const characters = [{ id: "c1", name: "검은 고양이", intro: "", personality: "", photo: "data:image/png;base64,AAAA" }];
    await enter({
      state: { ...play, phase: "discussion", day: 2 },
      profile: { characters },
      view: makeView({ phase: "discussion", day: 2, messages: [{ day: 2, playerId: "h1", text: "나 시민이야" }, { day: 2, playerId: "ai1", text: "글쎄" }] }),
    });
    const list = await screen.findByRole("list", { name: "플레이어" });
    const me = within(list).getByRole("button", { name: /검은 고양이/ });
    expect(me).toHaveTextContent("검은 고양이 (나)");
    expect(me.querySelector("img")).toHaveAttribute("src", "data:image/png;base64,AAAA");
    expect(within(list).queryByText("민지")).not.toBeInTheDocument();
    const feed = screen.getByRole("list", { name: "대화" });
    expect(within(feed).getByText("검은 고양이")).toBeInTheDocument();
    expect(within(feed).getByText("안개")).toBeInTheDocument();
  });

  it("with no persona picked, my profile name stays", async () => {
    window.localStorage.removeItem("mafia.character.ABCD");
    await enter({ state: { ...play, phase: "discussion", day: 2 }, view: makeView({ phase: "discussion", day: 2 }) });
    const list = await screen.findByRole("list", { name: "플레이어" });
    expect(within(list).getByRole("button", { name: /민지/ })).toHaveTextContent("민지 (나)");
  });
});

// 다른 사람의 페르소나 사진·이름이 보인다 (사용자 2026-10-24 "공개로 바꿈"). 이름은 서버가 보기에 바꿔 넣고, 사진은 자리의 personaPhoto
describe("GAME_PLAY_01 others' personas", () => {
  it("another player's persona photo shows in the players row and on their card", async () => {
    const photo = "data:image/png;base64,BBBB";
    const room = new FakeRoom({ seats: [seat("h1", "민지"), seat("ai1", "안개", { isAI: true, personaName: "검은 고양이", personaPhoto: photo })], ...play, phase: "discussion", day: 2 });
    seedProfile();
    const session = new RoomSession();
    await session.adopt(room);
    room.emit("you", { seatId: "h1" });
    const view = makeView({ phase: "discussion", day: 2 });
    room.emit("view", { ...view, players: view.players.map((p) => (p.id === "ai1" ? { ...p, name: "검은 고양이" } : p)) });
    renderApp("/r/ABCD", session);
    const user = userEvent.setup();
    const list = await screen.findByRole("list", { name: "플레이어" });
    const other = within(list).getByRole("button", { name: /검은 고양이/ });
    expect(other.querySelector("img")).toHaveAttribute("src", photo);
    await user.click(other);
    const card = await screen.findByRole("dialog", { name: "검은 고양이 프로필 카드" });
    expect(card.querySelector("img")).toHaveAttribute("src", photo);
  });
});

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

  it("vote: pick or abstain, shows 선택함", async () => {
    const state = { phase: "vote", day: 1, deadline: Date.now() + 30_000 };
    const { user, room } = await enter({ state, view: makeView({ phase: "vote", mode: "basic" }) });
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

  it("dead players: no pickers; the dead talk shows inside the main chat, not a separate box (사용자 2026-10-20)", async () => {
    const players = makeView().players.map((p) => (p.id === "h1" ? { ...p, alive: false } : p));
    const { user, room } = await enter({ state: play, view: makeView({ players, messages: [{ day: 1, playerId: "ai1", text: "안녕" }], you: { role: "citizen" } }) });
    expect(await screen.findByText(/쓰러졌어요/)).toBeInTheDocument();
    expect(screen.queryByRole("group")).not.toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "사망자 채널" })).not.toBeInTheDocument();
    act(() => room.emit("deadChat", { seatId: "ai2", nickname: "이끼", text: "억울해", day: 1 }));
    const feed = screen.getByRole("list", { name: "대화" });
    const line = await waitFor(() => within(feed).getAllByRole("listitem").find((li) => li.textContent?.endsWith("이끼: 억울해"))!);
    expect(line).toHaveAttribute("data-dead", "true");
    // 공개 대화 다음 자리에 들어간다
    const texts = within(feed).getAllByRole("listitem").map((li) => li.textContent ?? "");
    expect(texts.findIndex((t) => t.includes("억울해"))).toBeGreaterThan(texts.findIndex((t) => t.includes("안녕")));
    await user.type(screen.getByLabelText("사망자 채널 메시지"), "아쉽다");
    await user.click(screen.getAllByRole("button", { name: "보내기" })[0]!);
    expect(room.sentOf("deadChat")[0]!.payload).toEqual({ text: "아쉽다" });
  });

  it("dead talk from the night stays before the morning announcement (review 2026-10-20)", async () => {
    const players = makeView().players.map((p) => (p.id === "h1" ? { ...p, alive: false } : p));
    const { room } = await enter({ state: play, view: makeView({ phase: "night", players, you: { role: "citizen" } }) });
    await screen.findByText(/쓰러졌어요/);
    act(() => room.emit("deadChat", { seatId: "ai2", nickname: "이끼", text: "밤에 한 말", day: 1 }));
    act(() => room.emit("view", makeView({ phase: "morning", players, lastNightResult: { killed: "ai1" }, you: { role: "citizen" } })));
    const feed = screen.getByRole("list", { name: "대화" });
    const texts = await waitFor(() => {
      const t = within(feed).getAllByRole("listitem").map((li) => li.textContent ?? "");
      expect(t.some((x) => x.includes("보이지 않습니다"))).toBe(true);
      return t;
    });
    expect(texts.findIndex((t) => t.includes("밤에 한 말"))).toBeLessThan(texts.findIndex((t) => t.includes("보이지 않습니다")));
  });

  it("clicking a player in the list pops up their card; mine shows my chosen persona (사용자 2026-10-20)", async () => {
    const characters = [{ id: "c1", name: "한서린", intro: "", personality: "", photo: null }];
    saveCharacter("ABCD", "c1");
    const { user, room } = await enter({ state: play, view: makeView(), profile: { characters } });
    const list = await screen.findByRole("list", { name: "플레이어" });
    await user.click(within(list).getByRole("button", { name: "안개 프로필 카드" }));
    let dialog = screen.getByRole("dialog");
    expect(within(within(dialog).getByRole("group", { name: "카드 앞면" })).getByText("AI 플레이어")).toBeInTheDocument();
    await user.click(dialog.parentElement!);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    // 내 자리는 고른 페르소나 이름으로 보인다 (사용자 2026-10-21)
    await user.click(within(list).getByRole("button", { name: "한서린 프로필 카드" }));
    dialog = screen.getByRole("dialog");
    expect(within(dialog).getAllByText("한서린").length).toBeGreaterThan(0);
    expect(room.sent).toEqual([]);
  });

  it("police see investigation results; AI badges show in the list", async () => {
    const view = makeView({
      phase: "morning",
      you: { role: "police", investigations: [{ day: 1, targetId: "ai2", isMafia: true }] },
    });
    await enter({ state: { phase: "morning", day: 1, deadline: 0 }, view });
    expect(await screen.findByText("1일째 조사: 이끼 = 마피아")).toBeInTheDocument();
    // 아침에도 바로 말할 수 있다 (사용자 2026-10-20)
    expect(screen.getByPlaceholderText("자유롭게 말해 보세요")).toBeInTheDocument();
    const list = screen.getByRole("list", { name: "플레이어" });
    expect(within(list).getAllByText("AI")).toHaveLength(4);
  });

  // 방장이 나가면 방이 닫힌다 (사용자 2026-10-21) — 확인 창도 그렇게 말한다
  it("the host's leave confirmation says the room will close", async () => {
    const { user } = await enter({ state: play, view: makeView(), me: "h1" });
    await user.click(await screen.findByRole("button", { name: "나가기" }));
    expect(screen.getByText("방장이 나가면 방이 닫히고 모든 참가자가 퇴장 처리돼요.")).toBeInTheDocument();
    expect(screen.queryByText(/자리는 유지/)).not.toBeInTheDocument();
  });

  it("leaving asks for confirmation first", async () => {
    const { user, room } = await enter({ state: play, view: makeView(), me: "h2" });
    await user.click(await screen.findByRole("button", { name: "나가기" }));
    expect(screen.getByText("게임을 나가도 자리는 유지되며, 내 차례는 시간 초과로 넘어가요.")).toBeInTheDocument();
    expect(room.leave).not.toHaveBeenCalled();
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "나가기" }));
    expect(room.leave).toHaveBeenCalled();
    expect(screen.getByTestId("loc")).toHaveTextContent("/");
  });

  it("the role popover shows my role and the chosen persona (my profile by default)", async () => {
    const { user } = await enter({ state: play, view: makeView({ you: { role: "doctor" } }) });
    await user.click(await screen.findByRole("button", { name: /내 직업/ }));
    expect(screen.getByText("의사")).toBeInTheDocument();
    expect(screen.getByText("페르소나: 내 프로필")).toBeInTheDocument();
  });
});

describe("narration", () => {
  it("is built from view changes and marked as 사회자", () => {
    const night = makeView({ phase: "night" });
    const morning = makeView({ phase: "morning", lastNightResult: { killed: "ai1" } });
    expect(narrate(null, night)).toEqual([]);
    expect(narrate(night, morning)).toEqual(["아침, 안개님이 보이지 않습니다"]);
    expect(narrate(night, makeView({ phase: "morning", lastNightResult: { killed: null } }))).toEqual(["조용한 밤이었습니다"]);
    const out = narrate(makeView({ phase: "vote", mode: "basic" }), makeView({ phase: "night", mode: "basic", lastVoteResult: { executed: "ai2", nominee: "ai2", tally: { ai2: 3, ai1: 1 } } }));
    expect(out).toEqual(["투표 결과: 이끼 3표, 안개 1표", "이끼님이 처형되었습니다", "밤이 찾아왔습니다"]);
  });

  it("basic: the executed role is named in the line", () => {
    const players = makeView().players.map((p) => (p.id === "ai2" ? { ...p, alive: false, role: "citizen" as const } : p));
    const out = narrate(
      makeView({ phase: "vote", mode: "basic" }),
      makeView({ phase: "night", mode: "basic", players, lastVoteResult: { executed: "ai2", nominee: "ai2", tally: { ai2: 3 } } }),
    );
    expect(out).toEqual(["투표 결과: 이끼 3표", "이끼님이 처형되었습니다. 이끼님은 시민이었습니다", "밤이 찾아왔습니다"]);
  });

  it("chat lines are bubbles: mine on the right, a run by the same speaker shows the name once (v2.82)", async () => {
    const messages = [
      { day: 2, playerId: "ai1", text: "첫 마디" },
      { day: 2, playerId: "ai1", text: "둘째 마디" },
      { day: 2, playerId: "h1", text: "내 말" },
    ];
    await enter({ state: { ...play, phase: "discussion", day: 2 }, view: makeView({ phase: "discussion", day: 2, messages }) });
    const feed = await screen.findByRole("list", { name: "대화" });
    const items = within(feed).getAllByRole("listitem");
    const [first, second, mine] = items.slice(-3);
    expect(first).toHaveTextContent("안개: 첫 마디");
    expect(second).toHaveTextContent("안개: 둘째 마디");
    // 이어지는 말은 이름·AI 배지를 다시 보이지 않는다 (화면에는 숨긴 이름만)
    expect(within(first!).getByText("AI")).toBeInTheDocument();
    expect(within(second!).queryByText("AI")).not.toBeInTheDocument();
    expect(mine).toHaveAttribute("data-mine", "true");
    expect(first).not.toHaveAttribute("data-mine");
  });

  it("two speakers with the same name are not merged into one run (review 2026-12-08)", async () => {
    const view = makeView({ phase: "discussion", day: 2, messages: [{ day: 2, playerId: "ai1", text: "하나" }, { day: 2, playerId: "ai2", text: "둘" }] });
    await enter({ state: { ...play, phase: "discussion", day: 2 }, view: { ...view, players: view.players.map((p) => (p.id === "ai2" ? { ...p, name: "안개" } : p)) } });
    const feed = await screen.findByRole("list", { name: "대화" });
    const [a, b] = within(feed).getAllByRole("listitem").slice(-2);
    expect(within(a!).getByText("AI")).toBeInTheDocument();
    expect(within(b!).getByText("AI")).toBeInTheDocument();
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
    const again = await screen.findByRole("button", { name: "다시 하기" });
    // [나가기] [사건 일지 보기] [다시 하기] 순서, 다시 하기가 맨 오른쪽 (사용자 2026-10-21)
    expect(again.parentElement!.lastElementChild).toBe(again);
    expect(again.parentElement!.firstElementChild).toHaveTextContent("나가기");
    await host.user.click(again);
    expect(host.room.sentOf("backToLobby")).toHaveLength(1);
  });

  // 기다림 안내는 없앴다 (사용자 2026-10-21)
  it("non-host sees no 다시 하기 and no waiting note", async () => {
    await enter({ state, view: ended, me: "h2" });
    await screen.findByRole("heading", { name: /시민 승리/ });
    expect(screen.queryByRole("button", { name: "다시 하기" })).not.toBeInTheDocument();
    expect(screen.queryByText(/방장이 다시 하기를 누르길/)).not.toBeInTheDocument();
  });

  // 사회자 한 줄 아래에 이번 판에 쓴 카드. 지면 흑백, 이기면 이펙트 자리만 (사용자 2026-10-21)
  it("shows the card I played with under the closing line: persona if picked, grey when I lost", async () => {
    window.localStorage.setItem("mafia.character.ABCD", "c1");
    const characters = [{ id: "c1", name: "검은 고양이", intro: "", personality: "", photo: null }];
    await enter({ state: { ...state, gameResult: "mafia" }, view: { ...ended, result: "mafia" }, profile: { characters } });
    const card = await screen.findByRole("group", { name: "내 카드" });
    expect(card).toHaveTextContent("검은 고양이");
    expect(card).toHaveAttribute("data-outcome", "lose");
    window.localStorage.removeItem("mafia.character.ABCD");
  });

  it("with no persona the card is my profile, marked as a win when my team won", async () => {
    window.localStorage.removeItem("mafia.character.ABCD");
    await enter({ state, view: ended });
    const card = await screen.findByRole("group", { name: "내 카드" });
    expect(card).toHaveTextContent("민지");
    expect(card).toHaveAttribute("data-outcome", "win");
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
