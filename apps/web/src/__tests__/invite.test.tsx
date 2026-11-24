import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Room } from "@colyseus/sdk";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { InviteToasts } from "../components/InviteToasts";
import * as net from "../lib/net";
import { ProfileProvider } from "../lib/ProfileContext";
import { RoomProvider } from "../lib/RoomContext";
import { RoomSession } from "../lib/roomSession";
import { FakeRoom, seat } from "../test/fakeRoom";
import { Loc, renderApp, seedProfile } from "../test/utils";

vi.mock("../lib/net", async (orig) => ({
  ...(await orig<typeof import("../lib/net")>()),
  findRoom: vi.fn(),
  reconnect: vi.fn(),
  joinPresence: vi.fn(),
}));

beforeEach(() => {
  vi.mocked(net.findRoom).mockReset().mockResolvedValue({ roomId: "r1", visibility: "public", status: "waiting", players: 2, capacity: 6 });
  vi.mocked(net.reconnect).mockReset().mockResolvedValue(null);
  vi.mocked(net.joinPresence).mockReset();
});

/** 방장(h1)으로 대기실 /r/ABCD 에 들어와 있는 상태 */
async function lobby() {
  seedProfile();
  const room = new FakeRoom({ seats: [seat("h1", "민지"), seat("h2", "하늘")], capacity: 6 });
  const session = new RoomSession();
  await session.adopt(room);
  room.emit("you", { seatId: "h1" });
  renderApp("/r/ABCD", session);
  const user = userEvent.setup();
  await user.click((await screen.findAllByRole("button", { name: "빈자리 채우기" }))[0]!);
  return { room, user, dialog: await screen.findByRole("dialog", { name: "빈자리 채우기" }) };
}

// 사용자 2026-10-28 "빈자리 + AI 눌렀을 때 ai 플레이어 넣는게 아니라 코드 추가를 할지 ai플레이어를 넣을지 버튼을 선택하는 팝업이 정중앙에 뜨고
// 팝업 컨테이너 밖을 누르면 팝업이 꺼져야해. 방 만들기 페이지처럼 카드 두개가 있는거야"
describe("empty seat chooser", () => {
  it("opens with two cards and sends nothing until one is picked", async () => {
    const { room, dialog } = await lobby();
    expect(within(dialog).getByRole("button", { name: /코드 추가/ })).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: /AI 넣기/ })).toBeInTheDocument();
    expect(room.sentOf("setAiSeats")).toEqual([]);
  });

  it("closes on a click outside the panel, without adding an AI", async () => {
    const { room, user, dialog } = await lobby();
    await user.click(dialog.parentElement!);
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "빈자리 채우기" })).not.toBeInTheDocument());
    expect(room.sentOf("setAiSeats")).toEqual([]);
  });

  it("closes on Esc", async () => {
    const { user } = await lobby();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "빈자리 채우기" })).not.toBeInTheDocument());
  });

  it("[AI 넣기] adds one AI like the old empty seat did, and closes", async () => {
    const { room, user, dialog } = await lobby();
    await user.click(within(dialog).getByRole("button", { name: /AI 넣기/ }));
    expect(room.sentOf("setAiSeats").map((m) => m.payload)).toEqual([{ count: 1 }]);
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "빈자리 채우기" })).not.toBeInTheDocument());
  });

  it("[코드 추가] sends the trimmed, upper-cased code and shows the sent message", async () => {
    const { room, user, dialog } = await lobby();
    await user.click(within(dialog).getByRole("button", { name: /코드 추가/ }));
    const form = await screen.findByRole("dialog", { name: "코드 추가" });
    const input = within(form).getByLabelText("초대할 사람의 코드");
    expect(input).toHaveFocus();
    await user.type(input, "  s60wbijr6yygqj ");
    await user.click(within(form).getByRole("button", { name: "추가하기" }));
    expect(room.sentOf("invite").map((m) => m.payload)).toEqual([{ code: "S60WBIJR6YYGQJ" }]);
    act(() => room.emit("inviteSent", {}));
    expect(await within(form).findByText("초대를 보냈어요. 상대가 수락하면 이 방으로 들어와요.")).toBeInTheDocument();
    expect(input).toHaveValue("");
    // 초대는 자리를 채우지 않는다 (수락하면 방으로만 이동, 사용자 2026-10-28)
    expect(room.sentOf("setAiSeats")).toEqual([]);
  });

  it("shows the server refusal inside the dialog, with one generic text for offline / in game", async () => {
    const { room, user, dialog } = await lobby();
    await user.click(within(dialog).getByRole("button", { name: /코드 추가/ }));
    const form = await screen.findByRole("dialog", { name: "코드 추가" });
    await user.type(within(form).getByLabelText("초대할 사람의 코드"), "S60WBIJR6YYGQJ");
    await user.click(within(form).getByRole("button", { name: "추가하기" }));
    act(() => room.emit("error", { code: "invite_unavailable" }));
    expect(await within(form).findByText(/초대할 수 없는 코드예요/)).toBeInTheDocument();
    // [이전] 으로 카드 선택으로 돌아간다
    await user.click(within(form).getByRole("button", { name: "이전" }));
    expect(await screen.findByRole("dialog", { name: "빈자리 채우기" })).toBeInTheDocument();
  });
});

// 사용자 2026-10-28 "초대받은 사람이 게임을 플레이 중이라면 초대 이벤트팝업이 안뜨고 플레이 중이 아니라면 우측에 방 이름, 방장 이름, 수락 거절 팝업이 뜨게 해줘"
describe("invite toasts", () => {
  afterEach(() => vi.useRealTimers());

  const invite = (over: Partial<net.InviteMessage> = {}): net.InviteMessage => ({
    id: "i1",
    roomName: "오늘 밤의 마을",
    hostName: "하늘",
    path: "/r/WXYZ",
    expiresAt: Date.now() + 60_000,
    ...over,
  });

  function mount(session?: RoomSession, login = true) {
    seedProfile({ guest: !login });
    const presence = new FakeRoom();
    vi.mocked(net.joinPresence).mockResolvedValue(presence as unknown as Room);
    render(
      <ProfileProvider>
        <RoomProvider session={session}>
          <MemoryRouter initialEntries={["/"]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
            <InviteToasts />
            <Loc />
          </MemoryRouter>
        </RoomProvider>
      </ProfileProvider>,
    );
    return presence;
  }

  it("a guest never connects (no code on the card)", async () => {
    mount(undefined, false);
    await act(async () => {});
    expect(net.joinPresence).not.toHaveBeenCalled();
  });

  it("shows room name and host on the right; [수락] goes to the room", async () => {
    const presence = mount();
    await waitFor(() => expect(net.joinPresence).toHaveBeenCalledWith("test-token"));
    act(() => presence.emit("invite", invite()));
    const toast = await screen.findByRole("article", { name: "하늘님의 초대" });
    expect(within(toast).getByText("오늘 밤의 마을")).toBeInTheDocument();
    expect(within(toast).getByText("하늘")).toBeInTheDocument();
    await userEvent.setup().click(within(toast).getByRole("button", { name: "수락" }));
    expect(screen.getByTestId("loc")).toHaveTextContent("/r/WXYZ");
    expect(screen.queryByRole("article")).not.toBeInTheDocument();
  });

  it("[거절] removes only that invite; the same id twice shows once", async () => {
    const presence = mount();
    await waitFor(() => expect(net.joinPresence).toHaveBeenCalled());
    act(() => {
      presence.emit("invite", invite());
      presence.emit("invite", invite());
      presence.emit("invite", invite({ id: "i2", hostName: "민수" }));
    });
    expect(await screen.findAllByRole("article")).toHaveLength(2);
    await userEvent.setup().click(within(screen.getByRole("article", { name: "하늘님의 초대" })).getByRole("button", { name: "거절" }));
    expect(screen.getAllByRole("article").map((a) => a.getAttribute("aria-label"))).toEqual(["민수님의 초대"]);
    expect(screen.getByTestId("loc")).toHaveTextContent(/^\/$/);
  });

  it("disappears when it expires", async () => {
    const presence = mount();
    await waitFor(() => expect(net.joinPresence).toHaveBeenCalled());
    act(() => presence.emit("invite", invite({ expiresAt: Date.now() + 200 })));
    expect(await screen.findByRole("article")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("article")).not.toBeInTheDocument(), { timeout: 2000 });
  });

  it("is hidden while I am in a game", async () => {
    const room = new FakeRoom({ seats: [seat("h1", "민지")], status: "playing" });
    const session = new RoomSession();
    await session.adopt(room);
    const presence = mount(session);
    await waitFor(() => expect(net.joinPresence).toHaveBeenCalled());
    act(() => presence.emit("invite", invite()));
    await act(async () => {});
    expect(screen.queryByRole("article")).not.toBeInTheDocument();
  });
});
