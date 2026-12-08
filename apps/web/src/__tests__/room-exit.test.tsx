import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Link, MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { RoomExitGuard } from "../components/RoomExitGuard";
import { RoomProvider } from "../lib/RoomContext";
import { RoomSession } from "../lib/roomSession";
import { FakeRoom, seat } from "../test/fakeRoom";
import { renderApp, seedProfile } from "../test/utils";

// 방 화면을 떠나면 방에서도 나간다. 예전엔 연결이 남아 방장이 홈에 가도 방이 그대로였다 (사용자 2026-10-21)
describe("leaving the room page", () => {
  async function mount(path: string) {
    const room = new FakeRoom({ seats: [seat("h1", "민지")] });
    const session = new RoomSession();
    await session.adopt(room);
    render(
      <RoomProvider session={session}>
        <MemoryRouter initialEntries={[path]}>
          <RoomExitGuard />
          <Routes>
            <Route path="*" element={<Link to="/">홈</Link>} />
          </Routes>
          <Link to="/r/ABCD">방</Link>
        </MemoryRouter>
      </RoomProvider>,
    );
    return { room, session, user: userEvent.setup() };
  }

  it("going from /r/:code to another page leaves the room", async () => {
    const { room, session, user } = await mount("/r/ABCD");
    await user.click(screen.getByRole("link", { name: "홈" }));
    expect(room.leave).toHaveBeenCalledWith(true);
    expect(session.getState().code).toBeNull();
  });

  it("during a game, the browser back button asks first; cancelling keeps the room (점검 2026-12-08)", async () => {
    const room = new FakeRoom({ seats: [seat("h1", "민지")], hostId: "h1", phase: "discussion", day: 1 });
    const session = new RoomSession();
    await session.adopt(room);
    room.emit("you", { seatId: "h1" });
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    render(
      <RoomProvider session={session}>
        <MemoryRouter initialEntries={["/r/ABCD"]}>
          <RoomExitGuard />
        </MemoryRouter>
      </RoomProvider>,
    );
    act(() => {
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining("방장이 나가면 방이 닫히고"));
    expect(room.leave).not.toHaveBeenCalled();
    // 재접속처럼 상태가 다시 와도 같은 주소의 기록을 더 쌓지 않는다
    const before = window.history.length;
    act(() => room.emit("you", { seatId: "h1" }));
    expect(window.history.length).toBe(before);
    confirm.mockRestore();
  });

  it("arriving at the room page from elsewhere (방 만들기 → /r/:code) keeps the room", async () => {
    const { room, user } = await mount("/create/mafia");
    await user.click(screen.getByRole("link", { name: "방" }));
    expect(room.leave).not.toHaveBeenCalled();
  });
});

describe("ROOM_ERROR_01 host closed the room", () => {
  it("lands on a closed screen when the host leaves", async () => {
    seedProfile();
    const room = new FakeRoom({ seats: [seat("h1", "민지"), seat("h2", "하늘")] });
    const session = new RoomSession();
    await session.adopt(room);
    room.emit("you", { seatId: "h2" });
    renderApp("/r/ABCD", session);
    await screen.findByRole("heading", { name: /참가자/ });
    act(() => {
      room.emit("closed", { reason: "host_left" });
      room.drop(4004);
    });
    expect(await screen.findByRole("alert")).toHaveTextContent("방장이 나가서 방이 닫혔어요");
  });
});
