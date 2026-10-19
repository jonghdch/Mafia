import { act, renderHook, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { PlayerView } from "@mafia/engine";
import { describe, expect, it, vi } from "vitest";
import { bufferMessages } from "../lib/earlyMessages";
import { RoomSession } from "../lib/roomSession";
import { useCountdown } from "../lib/useCountdown";
import { FakeRoom, makeView, seat } from "../test/fakeRoom";
import { renderApp, seedProfile } from "../test/utils";

vi.mock("../lib/net", async (orig) => ({
  ...(await orig<typeof import("../lib/net")>()),
  findRoom: vi.fn(),
  reconnect: vi.fn().mockResolvedValue(null),
}));

describe("clock skew", () => {
  it("derives the offset from the server clock sent with the deadline", async () => {
    const session = new RoomSession();
    const room = new FakeRoom();
    await session.adopt(room);
    const serverNow = Date.now() - 60_000; // the server clock runs a minute behind this browser
    room.setState({ phase: "night", day: 1, deadline: serverNow + 30_000, serverNow });
    const s = session.getState();
    expect(Math.abs(s.clockOffset + 60_000)).toBeLessThan(500);
    const { result } = renderHook(() => useCountdown(s.deadline, s.clockOffset));
    expect(result.current).toBeGreaterThan(29);
    expect(result.current).toBeLessThanOrEqual(30);
  });

  it("without an offset the countdown still follows the local clock", () => {
    const { result } = renderHook(() => useCountdown(Date.now() + 10_000));
    expect(result.current).toBeGreaterThan(9);
  });
});

describe("handlers are registered before any await", () => {
  it("adopt keeps the new room's first messages while the old room is still being left", async () => {
    const session = new RoomSession();
    const first = new FakeRoom({ phase: "night" });
    await session.adopt(first);
    let finishLeave!: () => void;
    first.leave.mockImplementation(() => new Promise<undefined>((r) => (finishLeave = () => r(undefined))));

    const next = new FakeRoom({ code: "WXYZ", phase: "night" });
    const adopting = session.adopt(next);
    next.emit("you", { seatId: "h9" });
    next.emit("view", makeView({ viewerId: "h9" }));
    finishLeave();
    await adopting;
    expect(session.getState().mySeatId).toBe("h9");
    expect(session.getState().view?.viewerId).toBe("h9");
  });

  it("messages that arrive between obtaining the room and attach are replayed once", async () => {
    const session = new RoomSession();
    const room = new FakeRoom({ phase: "night" });
    bufferMessages(room); // what net.ts does right after the SDK hands over the Room
    room.emit("you", { seatId: "h3" });
    room.emit("mafiaChat", { seatId: "h3", nickname: "a", text: "hi", day: 1 });
    await session.adopt(room);
    expect(session.getState().mySeatId).toBe("h3");
    expect(session.getState().mafiaChat).toHaveLength(1);
    room.emit("mafiaChat", { seatId: "h3", nickname: "a", text: "again", day: 1 });
    expect(session.getState().mafiaChat).toHaveLength(2);
  });
});

async function enterNight(view: PlayerView) {
  seedProfile();
  const room = new FakeRoom({
    seats: [seat("h1", "민지"), seat("h2", "하늘")],
    phase: "night",
    day: 1,
    deadline: Date.now() + 30_000,
  });
  const session = new RoomSession();
  await session.adopt(room);
  room.emit("you", { seatId: "h1" });
  room.emit("view", view);
  renderApp("/r/ABCD", session);
  return { room, user: userEvent.setup() };
}

const mafiaView = () => makeView({ you: { role: "mafia", teammates: ["ai1"] } });

describe("a server error only resets the request that failed", () => {
  it("a failed mafia chat keeps the picked target and frees the chat", async () => {
    const { room, user } = await enterNight(mafiaView());
    const picker = await screen.findByRole("group", { name: "제거할 대상" });
    await user.click(within(picker).getByRole("button", { name: "이끼" }));
    await user.type(screen.getByLabelText("마피아 제안"), "수상해");
    await user.click(screen.getByRole("button", { name: "제안" }));
    expect(screen.getByLabelText("마피아 제안")).toBeDisabled();

    act(() => room.emit("error", { type: "error", code: "rate_limited" }));
    expect(screen.getByText("선택함: 이끼")).toBeInTheDocument();
    expect(within(picker).getByRole("button", { name: "이끼" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByLabelText("마피아 제안")).toBeEnabled();
  });

  it("a failed target pick clears the pick but not the sent chat", async () => {
    const { room, user } = await enterNight(mafiaView());
    const picker = await screen.findByRole("group", { name: "제거할 대상" });
    await user.type(screen.getByLabelText("마피아 제안"), "수상해");
    await user.click(screen.getByRole("button", { name: "제안" }));
    await user.click(within(picker).getByRole("button", { name: "이끼" }));

    act(() => room.emit("error", { type: "error", code: "invalid_target" }));
    expect(screen.queryByText("선택함: 이끼")).not.toBeInTheDocument();
    expect(screen.getByLabelText("마피아 제안")).toBeDisabled();
  });
});
