import { screen, within } from "@testing-library/react";
import { EXP_BY_OUTCOME, CHAT_EXP_PER_LINE } from "@mafia/engine";
import { describe, expect, it } from "vitest";
import { EXP_KEY, getExp } from "../lib/exp";
import { RoomSession } from "../lib/roomSession";
import { FakeRoom, makeView, seat } from "../test/fakeRoom";
import { renderApp, seedProfile } from "../test/utils";

// 사용자 2026-10-20: 끝난 판에 보상(EXP) 칸, 진 팀은 적게, 채팅을 많이 칠수록 조금 더
const players = [
  { id: "h1", name: "민지", isAI: false, alive: true, role: "citizen" as const },
  { id: "ai1", name: "안개", isAI: true, alive: false, role: "mafia" as const },
  { id: "ai2", name: "이끼", isAI: true, alive: true, role: "police" as const },
];
const messages = [
  { day: 1, playerId: "h1", text: "안녕" },
  { day: 1, playerId: "h1", text: "나 시민" },
  { day: 1, playerId: "ai1", text: "나도" },
];
const ended = (result: "citizens" | "mafia" | "draw") =>
  makeView({ phase: "ended", day: 3, result, players, messages, you: { role: "citizen" } });

async function show(result: "citizens" | "mafia" | "draw") {
  seedProfile();
  const room = new FakeRoom({ seats: [seat("h1", "민지")], phase: "ended", day: 3, deadline: 0, gameResult: result });
  const session = new RoomSession();
  await session.adopt(room);
  room.emit("you", { seatId: "h1" });
  room.emit("view", ended(result));
  renderApp("/r/ABCD", session);
  return room;
}

describe("game result: reward column", () => {
  it("every row shows only its total EXP; winners get more; no breakdown like 대화 +10 (사용자 2026-10-21)", async () => {
    await show("citizens");
    expect(await screen.findByRole("columnheader", { name: "보상" })).toBeInTheDocument();
    const rows = screen.getAllByRole("row").slice(1);
    expect(rows[0]).toHaveTextContent(`+${EXP_BY_OUTCOME.win + 2 * CHAT_EXP_PER_LINE} EXP`);
    expect(rows[0]).not.toHaveTextContent("대화");
    expect(rows[1]).toHaveTextContent(`+${EXP_BY_OUTCOME.loss + CHAT_EXP_PER_LINE} EXP`);
    expect(rows[2]).toHaveTextContent(`+${EXP_BY_OUTCOME.win} EXP`);
  });

  it("the headline is red for a mafia win and blue for a citizen win; mafia rows are marked red", async () => {
    await show("mafia");
    expect(await screen.findByRole("heading", { name: /마피아 승리/ })).toHaveAttribute("data-result", "mafia");
    const rows = screen.getAllByRole("row").slice(1);
    expect(rows[1]).toHaveAttribute("data-team", "mafia");
    expect(rows[0]).not.toHaveAttribute("data-team", "mafia");
  });

  it("citizen win headline is marked citizens", async () => {
    await show("citizens");
    expect(await screen.findByRole("heading", { name: /시민 승리/ })).toHaveAttribute("data-result", "citizens");
  });
});

describe("my EXP total", () => {
  it("grows once when I see the game end, and survives broken storage", async () => {
    expect(getExp()).toBe(0);
    window.localStorage.setItem(EXP_KEY, "{not json");
    expect(getExp()).toBe(0);
    const session = new RoomSession();
    const room = new FakeRoom({ phase: "night" });
    await session.adopt(room);
    room.emit("view", makeView({ you: { role: "citizen" } }));
    room.emit("view", ended("citizens"));
    room.emit("view", ended("citizens"));
    expect(getExp()).toBe(EXP_BY_OUTCOME.win + 2 * CHAT_EXP_PER_LINE);
  });

  it("rejoining an already-ended game adds nothing; spectators earn nothing", async () => {
    const session = new RoomSession();
    const room = new FakeRoom({ phase: "night" });
    await session.adopt(room);
    room.emit("view", ended("citizens"));
    expect(getExp()).toBe(0);
  });

  it("my profile card shows the total", async () => {
    window.localStorage.setItem(EXP_KEY, "250");
    seedProfile();
    renderApp("/profile");
    const card = await screen.findByText("FIELD AGENT ID");
    expect(within(card.closest("div")!.parentElement!).getByText("250")).toBeInTheDocument();
  });
});
