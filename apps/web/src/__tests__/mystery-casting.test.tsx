import type { CastingView, MysteryView } from "@mafia/engine";
import { act, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { RoomSession } from "../lib/roomSession";
import { FakeRoom, seat } from "../test/fakeRoom";
import { renderApp, seedProfile } from "../test/utils";

// MM_ROLE_01 배역 고르기 (2026-11-24 "배역은 스스로 정하도록", 피그마 468:7056)
// 저택은 5명·배역 5개 (사용자 2026-11-26 "무조건 5명이서 할 수 있게")

function cast(over: Partial<CastingView> = {}): CastingView {
  return {
    viewerId: "h1",
    story: { id: "test-mansion", title: "저택 살인사건", intro: "회장이 서재에서 쓰러졌다." },
    roles: [
      { id: "gardener", name: "정원사", profile: "장미 정원을 가꾼다.", takenBy: null, open: true },
      { id: "butler", name: "집사", profile: "모든 열쇠를 가진다.", takenBy: "h2", open: false },
      { id: "niece", name: "조카", profile: "어제 도착했다.", takenBy: null, open: true },
      { id: "cook", name: "요리사", profile: "저녁을 차렸다.", takenBy: null, open: true },
      { id: "doctor", name: "주치의", profile: "회장의 주치의.", takenBy: null, open: true },
    ],
    players: [
      { id: "h1", name: "민지", isAI: false, roleId: null },
      { id: "h2", name: "수아", isAI: false, roleId: "butler" },
      { id: "ai1", name: "안개", isAI: true, roleId: null },
      { id: "ai2", name: "이끼", isAI: true, roleId: null },
      { id: "ai3", name: "바람", isAI: true, roleId: null },
    ],
    seats: 5,
    ...over,
  };
}

async function open(v: CastingView, opts: { spectator?: boolean; rules?: boolean } = {}) {
  seedProfile();
  // 룰지는 따로 시험한다 (v2.81). 기본은 이미 읽은 상태
  if (opts.rules) window.sessionStorage.removeItem("mafia.rulesRead.ABCD");
  else window.sessionStorage.setItem("mafia.rulesRead.ABCD", "1");
  const room = new FakeRoom({
    kind: "mystery",
    mode: "mystery",
    story: "저택 살인사건",
    seats: [seat("h1", "민지"), seat("h2", "수아"), seat("ai1", "안개", { isAI: true }), seat("ai2", "이끼", { isAI: true }), seat("ai3", "바람", { isAI: true })],
    phase: "casting",
  });
  const session = new RoomSession();
  await session.adopt(room);
  room.emit("you", opts.spectator ? { spectator: true } : { seatId: "h1" });
  room.emit("mcast", v);
  renderApp("/r/ABCD", session);
  return { room, session, user: userEvent.setup() };
}

const card = (name: string) => screen.getByRole("button", { name: new RegExp(`^${name}`) });

describe("MM_ROLE_01 rule sheet before casting (v2.81)", () => {
  it("shows the rules first; the button unlocks after checking and leads to casting, and does not come back", async () => {
    const { user } = await open(cast(), { rules: true });
    expect(screen.getByRole("heading", { level: 2, name: "머더 미스터리는 이렇게 해요" })).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "배역 목록" })).not.toBeInTheDocument();
    const go = screen.getByRole("button", { name: "배역 고르러 가기" });
    expect(go).toBeDisabled();
    await user.click(screen.getByRole("checkbox", { name: "규칙을 읽었어요" }));
    await user.click(go);
    expect(screen.getByRole("heading", { level: 2, name: "배역 고르기" })).toBeInTheDocument();
    expect(window.sessionStorage.getItem("mafia.rulesRead.ABCD")).toBe("1");
  });

  it("spectators skip the rule sheet", async () => {
    await open(cast({ viewerId: null }), { spectator: true, rules: true });
    expect(screen.getByRole("heading", { level: 2, name: "배역 고르기" })).toBeInTheDocument();
  });
});

describe("mystery pause when someone leaves (사용자 2026-12-08)", () => {
  it("shows who left and that the game is paused, on any mystery screen", async () => {
    const { room } = await open(cast());
    act(() =>
      room.setState({
        paused: true,
        seats: [seat("h1", "민지"), seat("h2", "수아", { connected: false }), seat("ai1", "안개", { isAI: true }), seat("ai2", "이끼", { isAI: true }), seat("ai3", "바람", { isAI: true })],
      }),
    );
    expect(await screen.findByText(/수아 님이 나갔어요. 돌아올 때까지 게임을 멈춰요./)).toBeInTheDocument();
    act(() => room.setState({ paused: false }));
    expect(screen.queryByText(/게임을 멈춰요/)).not.toBeInTheDocument();
  });
});

describe("MM_ROLE_01 casting: players pick their own role", () => {
  it("lists every role with its public profile; taken and closed roles cannot be pressed", async () => {
    await open(cast());
    expect(screen.getByRole("heading", { level: 2, name: "배역 고르기" })).toBeInTheDocument();
    expect(within(screen.getByRole("list", { name: "배역 목록" })).getAllByRole("listitem")).toHaveLength(5);
    expect(card("정원사")).toBeEnabled();
    // 피그마 파일철 표지에는 공개 설정 글이 없다: 마우스를 올리면 보인다
    expect(card("정원사")).toHaveAttribute("title", "장미 정원을 가꾼다.");
    expect(card("집사")).toBeDisabled();
    expect(card("집사")).toHaveTextContent("수아 님이 골랐어요");
    expect(card("주치의")).toBeEnabled();
    expect(screen.getByText(/사람 2명 · AI 3명 · 배역 5개 중 5개를 맡아요/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "다시 고르기" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "이 배역으로 준비 완료" })).toBeDisabled();
  });

  // 피그마 468:7056: 파일철을 눌러 고르고 [이 배역으로 준비 완료]로 맡는다
  it("pressing a folder picks it; [이 배역으로 준비 완료] sends pickRole; [다시 고르기] sends null", async () => {
    const { room, user } = await open(cast());
    await user.click(card("조카"));
    expect(card("조카")).toHaveAttribute("aria-pressed", "true");
    expect(room.sentOf("pickRole")).toHaveLength(0);
    await user.click(screen.getByRole("button", { name: "이 배역으로 준비 완료" }));
    expect(room.sentOf("pickRole").map((s) => s.payload)).toEqual([{ roleId: "niece" }]);
    const mine = cast({
      roles: cast().roles.map((r) => (r.id === "niece" ? { ...r, takenBy: "h1" } : r)),
      players: cast().players.map((p) => (p.id === "h1" ? { ...p, roleId: "niece" } : p)),
    });
    act(() => room.emit("mcast", mine));
    expect(card("조카")).toHaveAttribute("aria-pressed", "true");
    expect(card("조카")).toHaveTextContent("내 배역");
    expect(screen.getByRole("button", { name: "이 배역으로 준비 완료" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "다시 고르기" }));
    expect(room.sentOf("pickRole").at(-1)!.payload).toEqual({ roleId: null });
  });

  // 빠질 수 있는 배역(엔진 일반 기능, 다른 이야기용)이 닫히면 누를 수 없다고 보인다
  it("a closed optional role cannot be pressed and says why", async () => {
    await open(cast({ roles: cast().roles.map((r) => (r.id === "doctor" ? { ...r, open: false } : r)) }));
    expect(card("주치의")).toBeDisabled();
    expect(card("주치의")).toHaveTextContent("이번 인원에서는 고를 수 없어요");
  });

  it("shows why a pick was refused", async () => {
    const { room } = await open(cast());
    act(() => room.emit("error", { code: "role_taken" }));
    expect(screen.getByRole("alert")).toHaveTextContent("다른 사람이 먼저 고른 배역이에요.");
  });

  it("a spectator sees the list without buttons", async () => {
    await open(cast({ viewerId: null, roles: cast().roles.map((r) => ({ ...r, open: false })) }), { spectator: true });
    expect(screen.getByText("참가자들이 배역을 고르는 중이에요.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^정원사/ })).not.toBeInTheDocument();
  });

  it("once the game view arrives, the role reading screen replaces casting", async () => {
    const { room } = await open(cast());
    const reading = {
      viewerId: "h1",
      story: { id: "test-mansion", title: "저택 살인사건", intro: "회장이 서재에서 쓰러졌다.", rounds: 2, map: { locations: [] } },
      phase: "reading",
      round: 0,
      players: [{ id: "h1", name: "민지", isAI: false, role: { id: "niece", name: "조카", profile: "어제 도착했다." } }],
      you: {
        roleId: "niece", keywords: [], secret: "빚이 있다.", goals: [], talk: [], ask: [], culprit: false, accomplice: false,
        move: null, clues: [], seen: [], here: [], searching: null, searches: [], vote: null, answer: null, photos: [],
      },
      ready: [], moved: [], lastRound: false, canAddRound: false, voted: [], revealed: [], table: [], messages: [], result: null,
    } satisfies MysteryView;
    act(() => {
      room.setState({ phase: "reading" });
      room.emit("mview", reading);
    });
    expect(screen.queryByRole("heading", { name: "배역 고르기" })).not.toBeInTheDocument();
    expect(screen.getByTestId("role-name")).toHaveTextContent("조카");
  });
});
