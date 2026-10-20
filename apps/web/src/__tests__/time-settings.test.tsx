import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as net from "../lib/net";
import { RoomSession } from "../lib/roomSession";
import { FakeRoom, seat } from "../test/fakeRoom";
import { renderApp, seedProfile } from "../test/utils";

vi.mock("../lib/net", async (orig) => ({
  ...(await orig<typeof import("../lib/net")>()),
  listRooms: vi.fn(),
  findRoom: vi.fn(),
  joinByCode: vi.fn(),
  createRoom: vi.fn(),
  reconnect: vi.fn(),
}));

beforeEach(() => {
  vi.mocked(net.createRoom).mockReset();
});

const optionTexts = (select: HTMLElement) => within(select).getAllByRole("option").map((o) => o.textContent);

describe("room create: night and day", () => {
  it("offers the allowed steps and starts from the classic defaults", async () => {
    const user = userEvent.setup();
    seedProfile();
    renderApp("/create/mafia");
    await user.click(screen.getByRole("tab", { name: "시간" }));
    const night = screen.getByLabelText("밤 길이");
    const day = screen.getByLabelText("낮 길이");
    expect(optionTexts(night)).toEqual(["밤 30초", "밤 1분", "밤 1분 30초", "밤 2분", "밤 2분 30초", "밤 3분"]);
    expect(optionTexts(day)).toEqual(["낮 3분", "낮 4분", "낮 5분", "낮 6분", "낮 7분", "낮 8분", "낮 9분", "낮 10분"]);
    expect(night).toHaveValue("60");
    expect(day).toHaveValue("300");
  });

  it("resets to the mode's defaults whenever the mode changes, discarding edits", async () => {
    const user = userEvent.setup();
    seedProfile();
    renderApp("/create/mafia");
    await user.click(screen.getByRole("tab", { name: "시간" }));
    await user.selectOptions(screen.getByLabelText("밤 길이"), "150");
    await user.selectOptions(screen.getByLabelText("낮 길이"), "540");
    await user.click(screen.getByRole("tab", { name: "일반" }));
    await user.click(screen.getByLabelText("베이직"));
    await user.click(screen.getByRole("tab", { name: "시간" }));
    expect(screen.getByLabelText("밤 길이")).toHaveValue("30");
    expect(screen.getByLabelText("낮 길이")).toHaveValue("180");
    await user.selectOptions(screen.getByLabelText("낮 길이"), "420");
    await user.click(screen.getByRole("tab", { name: "일반" }));
    await user.click(screen.getByLabelText("클래식"));
    await user.click(screen.getByRole("tab", { name: "시간" }));
    expect(screen.getByLabelText("밤 길이")).toHaveValue("60");
    expect(screen.getByLabelText("낮 길이")).toHaveValue("300");
  });

  it("sends the chosen seconds with the room settings", async () => {
    const user = userEvent.setup();
    seedProfile();
    vi.mocked(net.createRoom).mockResolvedValue(new FakeRoom({ code: "WXYA", seats: [seat("h1", "민지")] }) as never);
    renderApp("/create/mafia");
    await user.click(screen.getByRole("tab", { name: "시간" }));
    await user.selectOptions(screen.getByLabelText("밤 길이"), "90");
    await user.selectOptions(screen.getByLabelText("낮 길이"), "480");
    await user.click(screen.getByRole("button", { name: "방 만들기" }));
    await waitFor(() => expect(net.createRoom).toHaveBeenCalled());
    expect(vi.mocked(net.createRoom).mock.calls[0]![0]).toMatchObject({ mode: "classic", nightSec: 90, daySec: 480 });
  });
});

async function lobby(me: string, state: Record<string, unknown> = {}) {
  seedProfile();
  const room = new FakeRoom({ seats: [seat("h1", "민지"), seat("h2", "하늘")], hostId: "h1", nightSec: 60, daySec: 300, ...state });
  const session = new RoomSession();
  await session.adopt(room);
  room.emit("you", { seatId: me });
  renderApp("/r/ABCD", session);
  return { room, user: userEvent.setup() };
}

describe("lobby: night and day", () => {
  it("the host sees the times only in the selects, not twice in the settings line", async () => {
    await lobby("h1");
    expect(await screen.findByText("클래식 · 안개 마을 · 정원 6")).toBeInTheDocument();
    expect(screen.queryByText(/밤 1분 · 낮 5분/)).not.toBeInTheDocument();
  });

  it("the host edits them and the message goes to the server", async () => {
    const { room, user } = await lobby("h1");
    const night = await screen.findByLabelText("밤 길이");
    expect(night).toHaveValue("60");
    expect(screen.getByLabelText("낮 길이")).toHaveValue("300");
    await user.selectOptions(night, "90");
    expect(room.sentOf("setTimes")[0]!.payload).toEqual({ nightSec: 90 });
    await user.selectOptions(screen.getByLabelText("낮 길이"), "420");
    expect(room.sentOf("setTimes")[1]!.payload).toEqual({ daySec: 420 });
  });

  it("follows the synced values when the server changes them", async () => {
    const { room } = await lobby("h1");
    await screen.findByLabelText("밤 길이");
    act(() => room.setState({ nightSec: 150, daySec: 240 }));
    await waitFor(() => expect(screen.getByLabelText("밤 길이")).toHaveValue("150"));
    expect(screen.getByLabelText("낮 길이")).toHaveValue("240");
  });

  it("others see the values read-only, with no selects", async () => {
    const { room } = await lobby("h2", { nightSec: 90, daySec: 480 });
    expect(await screen.findByText("클래식 · 안개 마을 · 정원 6 · 밤 1분 30초 · 낮 8분")).toBeInTheDocument();
    expect(screen.queryByLabelText("밤 길이")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("낮 길이")).not.toBeInTheDocument();
    expect(room.sentOf("setTimes")).toHaveLength(0);
  });

  it("falls back to the mode defaults when the server sent no times", async () => {
    await lobby("h2", { nightSec: undefined, daySec: undefined, mode: "basic" });
    expect(await screen.findByText("베이직 · 안개 마을 · 정원 6 · 밤 30초 · 낮 3분")).toBeInTheDocument();
  });
});
