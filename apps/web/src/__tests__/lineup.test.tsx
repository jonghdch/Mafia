import type { MysteryView } from "@mafia/engine";
import { act, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { lineupColumns, lineupLine } from "../components/Lineup";
import { RoomSession } from "../lib/roomSession";
import { FakeRoom, makeView, seat } from "../test/fakeRoom";
import { renderApp, seedProfile } from "../test/utils";

// GAME_LINEUP_01 참가자 소개: 직업 확인(대본 읽기)이 끝나면 첫 밤(오프닝) 전에 참가자 카드를 한 줄에 5장 (사용자 2026-10-23)

const EIGHT = [
  seat("h1", "민지"),
  seat("h2", "서준"),
  seat("ai1", "안개", { isAI: true }),
  seat("ai2", "이끼", { isAI: true }),
  seat("ai3", "등불", { isAI: true }),
  seat("ai4", "여울", { isAI: true }),
  seat("ai5", "솔잎", { isAI: true }),
  seat("ai6", "달무리", { isAI: true }),
];
const lineup = { phase: "lineup", day: 0, get deadline() { return Date.now() + 20_000; } }; // 참가자 소개 20초 (사용자 2026-10-23)

async function mafia(opts: { spectator?: boolean; phase?: Record<string, unknown> } = {}) {
  const room = new FakeRoom({ seats: EIGHT, status: "playing", ...(opts.phase ?? lineup) });
  const session = new RoomSession();
  await session.adopt(room);
  room.emit("you", opts.spectator ? { spectator: true } : { seatId: "h1" });
  // 소개 동안 서버 엔진은 직업 확인 단계 그대로다
  room.emit("view", opts.spectator ? makeView({ viewerId: null, you: null, phase: "role_reveal", day: 0 }) : makeView({ phase: "role_reveal", day: 0, you: { role: "mafia", teammates: ["ai1"] } }));
  renderApp("/r/ABCD", session);
  return room;
}

describe("GAME_LINEUP_01 mafia", () => {
  it("shows every participant's card (8 → 4 a row), with the countdown centred in the header and no role text", async () => {
    seedProfile();
    await mafia();
    expect(await screen.findByRole("heading", { level: 1, name: "이번 판 참가자" })).toBeInTheDocument();
    const grid = screen.getByRole("list", { name: "참가자 카드" });
    expect(grid).toHaveClass("grid");
    expect(grid).toHaveAttribute("data-cols", "4");
    const cards = within(grid).getAllByRole("listitem");
    expect(cards).toHaveLength(8);
    expect(cards.map((c) => c.getAttribute("aria-label"))).toEqual(["민지 (나)", "서준", "안개", "이끼", "등불", "여울", "솔잎", "달무리"]);
    expect(within(cards[2]!).getByText("AI 플레이어")).toBeInTheDocument();
    // 내 카드 아래 "나" 표시는 없앴다 (사용자 2026-10-23 "나 표시 지워"). 화면 읽기용 이름에만 남긴다
    expect(within(grid).queryByText("나")).toBeNull();
    const timer = screen.getByLabelText("남은 시간");
    expect(timer).toHaveTextContent(/0:(20|1\d)/);
    // 머리줄 = 제목 | 시간 | 나가기 (1fr auto 1fr) — 시간이 가운데 칸
    const head = timer.parentElement!;
    expect(head).toHaveClass("header");
    expect(Array.from(head.children).map((c) => c.className)).toEqual(["title", "timer", "headRight"]);
    // 안내 문구는 없고 카드 줄은 남은 높이 세로 가운데 (사용자 2026-10-23 "문구 삭제하고 프로필 카드들 세로 중앙정렬해")
    expect(screen.queryByText(/곧 첫 밤이 시작돼요/)).toBeNull();
    expect(screen.queryByText(/함께할 \d+명이에요/)).toBeNull();
    // 카드 위 문구 + 카드가 한 덩어리(.block)로 .body 세로 가운데 (사용자 2026-10-23 "카드 위에 문구")
    expect(grid.parentElement).toHaveClass("block");
    expect(grid.parentElement!.parentElement).toHaveClass("body");
    for (const word of ["마피아", "시민", "의사", "경찰", "동료"]) expect(grid).not.toHaveTextContent(word);
    expect(screen.queryByRole("button", { name: "준비 완료" })).toBeNull();
  });

  it("my card shows the persona I chose (only on my screen); others show their public profile", async () => {
    seedProfile({ characters: [{ id: "c1", name: "한서린", intro: "", personality: "", photo: null }] });
    window.localStorage.setItem("mafia.character.ABCD", "c1");
    await mafia();
    const grid = await screen.findByRole("list", { name: "참가자 카드" });
    expect(within(grid).getAllByRole("listitem")[0]).toHaveTextContent("한서린");
    expect(within(grid).getAllByRole("listitem")[1]).toHaveTextContent("서준");
  });

  // 마피아도 다른 사람 카드에 그 사람이 고른 페르소나 이름·사진 (사용자 2026-10-24 "공개로 바꿈")
  it("mafia: others' cards show the persona they picked", async () => {
    seedProfile();
    const room = await mafia();
    act(() => room.setState({ seats: EIGHT.map((s) => (s.id === "h2" ? { ...s, personaName: "검은 고양이", personaPhoto: "data:image/png;base64,CCCC" } : s)) }));
    const grid = await screen.findByRole("list", { name: "참가자 카드" });
    const second = within(grid).getAllByRole("listitem")[1]!;
    await waitFor(() => expect(second).toHaveTextContent("검은 고양이"));
    expect(second.querySelector("img")).toHaveAttribute("src", "data:image/png;base64,CCCC");
  });

  it("spectators see the lineup too", async () => {
    seedProfile();
    await mafia({ spectator: true });
    const grid = await screen.findByRole("list", { name: "참가자 카드" });
    expect(within(grid).getAllByRole("listitem")).toHaveLength(8);
    expect(screen.queryByText("나")).toBeNull();
  });

  it("when the lineup ends the game goes on", async () => {
    seedProfile();
    const room = await mafia();
    await screen.findByRole("list", { name: "참가자 카드" });
    act(() => room.setState({ phase: "night", day: 1 }));
    act(() => room.emit("view", makeView({ phase: "night", day: 1, you: { role: "citizen" } })));
    expect(screen.queryByRole("list", { name: "참가자 카드" })).toBeNull();
  });
});

describe("GAME_LINEUP_01 rows (사용자 2026-10-23 \"짝수 6개부터 다음 줄로 … 8명이면 4개 4개\")", () => {
  it.each([
    [1, 1], [4, 4], [5, 5], [6, 3], [7, 4], [8, 4], [9, 5], [10, 5],
  ])("%i cards → %i a row", (n, cols) => {
    expect(lineupColumns(n)).toBe(cols);
  });

  it.each([[5, "5"], [6, "3"], [7, "4"]])("%i players render %s a row", async (n, cols) => {
    seedProfile();
    const room = new FakeRoom({ seats: EIGHT.slice(0, n), status: "playing", ...lineup });
    const session = new RoomSession();
    await session.adopt(room);
    room.emit("you", { seatId: "h1" });
    room.emit("view", makeView({ phase: "role_reveal", day: 0 }));
    renderApp("/r/ABCD", session);
    const grid = await screen.findByRole("list", { name: "참가자 카드" });
    expect(within(grid).getAllByRole("listitem")).toHaveLength(n);
    expect(grid).toHaveAttribute("data-cols", cols);
  });
});

describe("GAME_LINEUP_01 murder mystery", () => {
  it("shows the public persona names (nickname if none) and no role names", async () => {
    seedProfile();
    const seats = [seat("h1", "민지", { personaName: "에이다" }), seat("ai1", "안개", { isAI: true, personaName: "집사 로런스" }), seat("ai2", "이끼", { isAI: true }), seat("ai3", "등불", { isAI: true })];
    const room = new FakeRoom({ kind: "mystery", mode: "mystery", story: "저택 살인사건", seats, status: "playing", ...lineup });
    const session = new RoomSession();
    await session.adopt(room);
    room.emit("you", { spectator: true }); // 관전자 화면: 카드 4장 모두 공개 카드
    const v = {
      viewerId: null, you: null, story: { id: "test-mansion", title: "저택 살인사건", intro: "", rounds: 2, map: { image: "test-mansion", locations: [] } },
      phase: "reading", round: 0,
      players: seats.map((s) => ({ id: s.id, name: s.nickname, isAI: s.isAI, role: { id: "r", name: "정원사", profile: "" } })),
      ready: [], moved: [], voted: [], revealed: [], table: [], messages: [], result: null,
    } as unknown as MysteryView;
    room.emit("mview", v);
    renderApp("/r/ABCD", session);
    const grid = await screen.findByRole("list", { name: "참가자 카드" });
    expect(within(grid).getAllByRole("listitem").map((c) => c.getAttribute("aria-label"))).toEqual(["에이다", "집사 로런스", "이끼", "등불"]);
    expect(grid).not.toHaveTextContent("정원사");
    expect(screen.queryByText(/곧 오프닝이 시작돼요/)).toBeNull();
    expect(screen.queryByText(/함께할 \d+명이에요/)).toBeNull();
  });
});

describe("GAME_LINEUP_01 line above the cards (사용자 2026-10-23 \"카드 위에 문구\")", () => {
  const line = () => screen.getByRole("list", { name: "참가자 카드" }).previousElementSibling as HTMLElement;

  async function mafiaIn(mode: string) {
    seedProfile();
    const room = new FakeRoom({ seats: EIGHT.slice(0, 5), status: "playing", mode, ...lineup });
    const session = new RoomSession();
    await session.adopt(room);
    room.emit("you", { seatId: "h1" });
    room.emit("view", makeView({ phase: "role_reveal", day: 0, mode: mode as "classic" }));
    renderApp("/r/ABCD", session);
    await screen.findByRole("list", { name: "참가자 카드" });
  }

  async function mysteryWith(storyLine?: string) {
    seedProfile();
    const seats = [seat("h1", "민지"), seat("ai1", "안개", { isAI: true }), seat("ai2", "이끼", { isAI: true }), seat("ai3", "등불", { isAI: true })];
    const room = new FakeRoom({ kind: "mystery", mode: "mystery", story: "저택 살인사건", seats, status: "playing", ...lineup });
    const session = new RoomSession();
    await session.adopt(room);
    room.emit("you", { spectator: true });
    room.emit("mview", {
      viewerId: null, you: null,
      story: { id: "test-mansion", title: "저택 살인사건", intro: "", rounds: 2, map: { locations: [] }, ...(storyLine ? { lineup: storyLine } : {}) },
      phase: "reading", round: 0,
      players: seats.map((s) => ({ id: s.id, name: s.nickname, isAI: s.isAI, role: { id: "r", name: "정원사", profile: "" } })),
      ready: [], moved: [], voted: [], revealed: [], table: [], messages: [], result: null,
    } as unknown as MysteryView);
    renderApp("/r/ABCD", session);
    await screen.findByRole("list", { name: "참가자 카드" });
  }

  it("classic mafia has its own line", async () => {
    await mafiaIn("classic");
    expect(line()).toHaveTextContent("평범한 얼굴 뒤에 마피아가 숨어 있어요. 오늘 밤, 누구를 믿을 수 있을까요?");
    expect(line()).toHaveClass("line");
  });

  it("basic mafia has its own line", async () => {
    await mafiaIn("basic");
    expect(line()).toHaveTextContent("이 중 누군가는 마피아예요. 밤이 오기 전에 얼굴을 잘 기억해 두세요.");
  });

  it("a mode without a line falls back to the default", () => {
    expect(lineupLine(false, "someday")).toBe("이번 판 참가자예요. 얼굴을 잘 기억해 두세요.");
    expect(lineupLine(true, "mystery", "")).toBe("이번 판 참가자예요. 얼굴을 잘 기억해 두세요.");
  });

  it("a mystery story shows its own line", async () => {
    await mysteryWith("폭풍우에 갇힌 저택, 오늘 밤 이곳에 모인 사람들이에요. 이 가운데 범인이 있어요.");
    expect(line()).toHaveTextContent("폭풍우에 갇힌 저택, 오늘 밤 이곳에 모인 사람들이에요. 이 가운데 범인이 있어요.");
  });

  it("a mystery story without a line falls back to the default", async () => {
    await mysteryWith();
    expect(line()).toHaveTextContent("이번 판 참가자예요. 얼굴을 잘 기억해 두세요.");
  });
});
