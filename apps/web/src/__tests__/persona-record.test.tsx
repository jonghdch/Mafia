import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { saveCharacter } from "../lib/characterChoice";
import { RECORD_KEY, getRecord } from "../lib/personaRecord";
import { RoomSession } from "../lib/roomSession";
import { FakeRoom, makeView } from "../test/fakeRoom";
import { renderApp, seedProfile } from "../test/utils";

const seraph = { id: "c1", name: "한서린", intro: "항구 마을 잡화점 주인", personality: "", photo: null };

async function playedRoom() {
  const session = new RoomSession();
  const room = new FakeRoom({ phase: "night" });
  await session.adopt(room);
  return room;
}

describe("persona record", () => {
  it("starts at 0 games, 0 wins and survives broken storage", () => {
    expect(getRecord("c1")).toEqual({ played: 0, won: 0 });
    window.localStorage.setItem(RECORD_KEY, "{not json");
    expect(getRecord("c1")).toEqual({ played: 0, won: 0 });
  });

  it("a game seen ending counts once for the chosen persona; my team winning is a win", async () => {
    saveCharacter("ABCD", "c1");
    const room = await playedRoom();
    room.emit("view", makeView({ you: { role: "citizen" } }));
    room.emit("view", makeView({ phase: "ended", result: "citizens" }));
    room.emit("view", makeView({ phase: "ended", result: "citizens" }));
    expect(getRecord("c1")).toEqual({ played: 1, won: 1 });
  });

  it("a loss or a draw counts as a game but not a win", async () => {
    saveCharacter("ABCD", "c1");
    const room = await playedRoom();
    room.emit("view", makeView());
    room.emit("view", makeView({ phase: "ended", result: "mafia" }));
    room.setState({ phase: "" }); // 다시 하기 → 대기실
    saveCharacter("ABCD", "c1");
    room.setState({ phase: "night" });
    room.emit("view", makeView({ you: { role: "mafia" } }));
    room.emit("view", makeView({ you: { role: "mafia" }, phase: "ended", result: "draw" }));
    expect(getRecord("c1")).toEqual({ played: 2, won: 0 });
  });

  it("rejoining after the game already ended does not count it again", async () => {
    saveCharacter("ABCD", "c1");
    const room = await playedRoom();
    room.emit("view", makeView({ phase: "ended", result: "citizens" }));
    expect(getRecord("c1")).toEqual({ played: 0, won: 0 });
  });

  it("playing without a persona records nothing", async () => {
    saveCharacter("ABCD", "none");
    const room = await playedRoom();
    room.emit("view", makeView());
    room.emit("view", makeView({ phase: "ended", result: "citizens" }));
    expect(window.localStorage.getItem(RECORD_KEY)).toBeNull();
  });

  it("the card front shows games and wins under the title", () => {
    seedProfile({ guest: false, characters: [seraph] });
    window.localStorage.setItem(RECORD_KEY, JSON.stringify({ c1: { played: 3, won: 2 } }));
    renderApp("/persona/c1");
    const front = within(screen.getByRole("region", { name: "요원증 미리보기" })).getByRole("group", {
      name: "카드 앞면",
    });
    expect(within(front).getByText("3판 · 2승")).toBeInTheDocument();
  });

  it("a persona with no games shows 0판 · 0승", () => {
    seedProfile({ guest: false, characters: [seraph] });
    renderApp("/persona/c1");
    expect(screen.getByText("0판 · 0승")).toBeInTheDocument();
  });
});
