import { act, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as net from "../lib/net";
import { RoomSession } from "../lib/roomSession";
import * as scenarios from "../lib/scenarios";
import { FakeRoom, seat } from "../test/fakeRoom";
import { renderApp, seedProfile } from "../test/utils";

// 멈춘 판 저장 → 이어하기 (사용자 2026-12-08 "데이터로 남기고 불러오기로 멤버 다시 모이면 재개".
// 저장 = 방장 버튼·자동 둘 다, 불러오기 = 방 만들기 > 스토리 > 이어하기, 재개 = 원래 멤버 전원 + 방장 [재개])

afterEach(() => vi.restoreAllMocks());

const saved: net.SavedGameSummary = {
  id: 7,
  savedAt: Date.now(),
  scenarioId: "test-mansion",
  story: "저택 살인사건",
  talkMode: "text",
  phase: "investigate",
  round: 1,
  players: [
    { nickname: "민지", isAI: false },
    { nickname: "수아", isAI: false },
    { nickname: "안개", isAI: true },
  ],
};

describe("이어하기 on the story list", () => {
  it("lists my saved games and opens a resume room with the save id", async () => {
    seedProfile();
    vi.spyOn(scenarios, "fetchScenarios").mockResolvedValue([]);
    vi.spyOn(net, "listSaved").mockResolvedValue([saved]);
    const room = new FakeRoom({ kind: "mystery", seats: [seat("h1", "민지")], resumeId: 7 });
    const create = vi.spyOn(net, "createRoom").mockResolvedValue(room as never);
    renderApp("/create/mystery");
    expect(await screen.findByRole("heading", { name: "이어하기" })).toBeInTheDocument();
    expect(screen.getByText("저택 살인사건 · 1라운드 조사")).toBeInTheDocument();
    expect(screen.getByText(/민지, 수아$/)).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole("button", { name: "이어하기" }));
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ kind: "mystery", resumeId: 7, scenarioId: "test-mansion", capacity: 3 }), expect.anything());
  });

  it("shows nothing when there is no saved game", async () => {
    seedProfile();
    vi.spyOn(scenarios, "fetchScenarios").mockResolvedValue([]);
    vi.spyOn(net, "listSaved").mockResolvedValue([]);
    renderApp("/create/mystery");
    await screen.findByText(/아직 열린 이야기가 없어요/);
    expect(screen.queryByRole("heading", { name: "이어하기" })).not.toBeInTheDocument();
  });
});

describe("resume room lobby", () => {
  async function lobby(connected: boolean, me = "h1") {
    seedProfile();
    const room = new FakeRoom({
      kind: "mystery",
      mode: "mystery",
      story: "저택 살인사건",
      hostId: "h1",
      capacity: 3,
      minPlayers: 3,
      resumeId: 7,
      seats: [seat("h1", "민지"), seat("h2", "수아", { connected }), seat("ai1", "안개", { isAI: true })],
    });
    const session = new RoomSession();
    await session.adopt(room);
    room.emit("you", { seatId: me });
    renderApp("/r/ABCD", session);
    return { room, user: userEvent.setup() };
  }

  it("the host's [재개] waits until every original member is back", async () => {
    const { room, user } = await lobby(false);
    expect(await screen.findByText(/수아 님이 들어오면 재개할 수 있어요/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "재개" })).toBeDisabled();
    expect(screen.getByText("기다리는 중")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "게임 시작" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "방 수정" })).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: /관전자/ })).not.toBeInTheDocument();
    act(() => room.setState({ seats: [seat("h1", "민지"), seat("h2", "수아"), seat("ai1", "안개", { isAI: true })] }));
    await user.click(screen.getByRole("button", { name: "재개" }));
    expect(room.sentOf("start")).toHaveLength(1);
  });

  it("a guest waits for the host to resume", async () => {
    await lobby(true, "h2");
    expect(await screen.findByText(/방장이 재개하길 기다리는 중이에요/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "재개" })).not.toBeInTheDocument();
  });
});

describe("saving a paused game", () => {
  it("the host's banner button saves; everyone lands on a 'saved' screen", async () => {
    seedProfile();
    const room = new FakeRoom({
      kind: "mystery",
      mode: "mystery",
      story: "저택 살인사건",
      hostId: "h1",
      phase: "casting",
      paused: true,
      seats: [seat("h1", "민지"), seat("h2", "수아", { connected: false })],
    });
    const session = new RoomSession();
    await session.adopt(room);
    room.emit("you", { seatId: "h1" });
    renderApp("/r/ABCD", session);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "저장하고 나가기" }));
    expect(room.sentOf("saveGame")).toHaveLength(1);
    act(() => {
      room.emit("closed", { reason: "saved" });
      room.drop(4004);
    });
    expect(await screen.findByRole("heading", { name: "게임을 저장했어요" })).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("방 만들기 > 스토리 > 이어하기");
  });
});

// 머더 미스터리는 사람만: 빈자리 창에 [AI 넣기] 가 없다 (사용자 2026-12-08)
describe("humans-only mystery lobby", () => {
  it("the fill-seat dialog offers only [코드 추가] when the room does not allow AI", async () => {
    seedProfile();
    const room = new FakeRoom({ kind: "mystery", mode: "mystery", story: "저택 살인사건", hostId: "h1", capacity: 5, minPlayers: 5, aiAllowed: false, seats: [seat("h1", "민지")] });
    const session = new RoomSession();
    await session.adopt(room);
    room.emit("you", { seatId: "h1" });
    renderApp("/r/ABCD", session);
    const user = userEvent.setup();
    await user.click((await screen.findAllByRole("button", { name: "빈자리 채우기" }))[0]!);
    expect(screen.getByRole("button", { name: /코드 추가/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /AI 넣기/ })).not.toBeInTheDocument();
  });
});
