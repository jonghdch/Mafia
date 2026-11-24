import type { MysteryView } from "@mafia/engine";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { RoomSession } from "../lib/roomSession";
import { FakeRoom, seat } from "../test/fakeRoom";
import { renderApp, seedProfile } from "../test/utils";

// MM_PLAY_01 조사 · 피그마 섹션 465:7041 의 상태 프레임들 (사용자 2026-11-25 "이 프레임들도 이어서 맞춰야지")

const LOCS = [
  { id: "study", name: "서재", x: 19, y: 20 },
  { id: "parlor", name: "응접실", x: 50, y: 22 },
];

type You = NonNullable<MysteryView["you"]>;
function mview(you: Partial<You> = {}, over: Partial<MysteryView> = {}): MysteryView {
  return {
    viewerId: "h1",
    story: { id: "test-mansion", title: "저택 살인사건", intro: "회장이 서재에서 쓰러졌다.", rounds: 2, map: { image: "test-mansion", locations: LOCS } },
    phase: "investigate",
    round: 2,
    players: [
      { id: "h1", name: "민지", isAI: false, role: { id: "niece", name: "조카", profile: "어제 도착했다." } },
      { id: "ai1", name: "안개", isAI: true, role: { id: "butler", name: "집사", profile: "열쇠를 가진다." } },
    ],
    you: {
      roleId: "niece",
      keywords: [],
      secret: "도박 빚이 크다.",
      goals: [],
      talk: [],
      ask: [],
      culprit: false,
      accomplice: false,
      move: "study",
      clues: [],
      seen: [],
      here: ["ai1"],
      searching: null,
      searches: [],
      photos: [],
      vote: null,
      answer: null,
      ...you,
    },
    ready: [],
    moved: ["h1"],
    voted: [],
    lastRound: false,
    canAddRound: false,
    revealed: [],
    table: [],
    messages: [],
    result: null,
    ...over,
  } as MysteryView;
}

async function open(v: MysteryView) {
  seedProfile();
  const room = new FakeRoom({
    kind: "mystery",
    mode: "mystery",
    story: "저택 살인사건",
    seats: [seat("h1", "민지"), seat("ai1", "안개", { isAI: true })],
    phase: v.phase,
    day: v.round,
  });
  const session = new RoomSession();
  await session.adopt(room);
  room.emit("you", { seatId: "h1" });
  room.emit("mview", v);
  renderApp("/r/ABCD", session);
  return { room, user: userEvent.setup() };
}

describe("MM_PLAY_01 investigate · Figma state frames", () => {
  // 피그마 조사 프레임의 hud-right = IconButton · 나가기 (글자 버튼이 아니다)
  it("leave is an icon button named 나가기", async () => {
    await open(mview());
    const leave = screen.getByRole("button", { name: "나가기" });
    expect(leave).not.toHaveTextContent("나가기");
  });

  // 판정 중 = 692:40: 행동 줄과 "살펴보는 중…" 이 따로 한 줄씩
  it("judging: the action and 살펴보는 중… are separate lines", async () => {
    await open(mview({ searching: "책상 서랍을 열어 본다" }));
    const box = screen.getByRole("region", { name: "조사 활동" });
    const status = within(box).getByRole("status");
    const lines = Array.from(status.querySelectorAll("p")).map((p) => p.textContent);
    expect(lines).toEqual(["› 책상 서랍을 열어 본다", "살펴보는 중…"]);
  });
});
