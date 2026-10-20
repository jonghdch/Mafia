import { act, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { PlayerView } from "@mafia/engine";
import { describe, expect, it, vi } from "vitest";
import { RoomSession, narrate } from "../lib/roomSession";
import { FakeRoom, makeView, seat } from "../test/fakeRoom";
import { renderApp, seedProfile } from "../test/utils";

vi.mock("../lib/net", async (orig) => ({
  ...(await orig<typeof import("../lib/net")>()),
  listRooms: vi.fn(),
  findRoom: vi.fn(),
  joinByCode: vi.fn(),
  createRoom: vi.fn(),
  reconnect: vi.fn(),
}));

const humans = [seat("h1", "민지"), seat("h2", "하늘")];

async function enter(opts: { state?: Record<string, unknown>; view: PlayerView; me?: string }) {
  seedProfile();
  const room = new FakeRoom({ seats: humans, ...opts.state });
  const session = new RoomSession();
  await session.adopt(room);
  room.emit("you", { seatId: opts.me ?? "h1" });
  room.emit("view", opts.view);
  renderApp("/r/ABCD", session);
  return { room, session, user: userEvent.setup() };
}
const st = (phase: string, sec = 30) => ({ phase, day: 1, deadline: Date.now() + sec * 1000 });

describe("phase labels in the header", () => {
  it.each([
    ["night", "밤"],
    ["morning", "아침"],
    ["free_talk", "자유발언"],
    ["discussion", "토론"],
    ["vote", "투표"],
    ["last_words", "최후의 발언"],
    ["final_vote", "찬반 투표"],
  ] as const)("%s -> %s", async (phase, label) => {
    await enter({ state: st(phase), view: makeView({ phase, nominee: phase === "last_words" || phase === "final_vote" ? "ai1" : null }) });
    expect(await screen.findByRole("heading", { level: 1 })).toHaveTextContent(`1일째 · ${label}`);
  });
});

describe("free chat (free_talk, discussion)", () => {
  it("alive players can type any time and the old turn UI is gone", async () => {
    const { room, user } = await enter({ state: st("free_talk"), view: makeView({ phase: "free_talk" }) });
    const input = await screen.findByLabelText("발언");
    expect(input).toBeEnabled();
    expect(input).toHaveAttribute("maxlength", "500");
    expect(screen.queryByText(/님이 말하는 중/)).not.toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "의심 표시" })).not.toBeInTheDocument(); // 자유발언엔 의심 표시 없음
    await user.type(input, "안녕하세요");
    await user.click(screen.getByRole("button", { name: "보내기" }));
    await user.type(screen.getByLabelText("발언"), "또 말해요");
    await user.click(screen.getByRole("button", { name: "보내기" }));
    expect(room.sentOf("speak").map((s) => s.payload)).toEqual([{ text: "안녕하세요" }, { text: "또 말해요" }]);
  });

  it("basic discussion: free chat, no suspicion picker", async () => {
    await enter({ state: st("discussion"), view: makeView({ phase: "discussion", mode: "basic" }) });
    expect(await screen.findByLabelText("발언")).toBeEnabled();
    expect(screen.queryByRole("group", { name: "의심 표시" })).not.toBeInTheDocument();
  });

  it("dead players cannot type in the public chat", async () => {
    const players = makeView().players.map((p) => (p.id === "h1" ? { ...p, alive: false } : p));
    await enter({ state: st("free_talk"), view: makeView({ phase: "free_talk", players }) });
    expect(await screen.findByText(/쓰러졌어요/)).toBeInTheDocument();
    expect(screen.queryByLabelText("발언")).not.toBeInTheDocument();
  });
});

describe("classic discussion: suspicion marks", () => {
  const view = (over: Partial<PlayerView> = {}) =>
    makeView({ phase: "discussion", suspicion: { ai1: 2, ai2: 1 }, mySuspect: "ai1", ...over });

  it("shows live counts next to names", async () => {
    await enter({ state: st("discussion"), view: view() });
    const list = await screen.findByRole("list", { name: "플레이어" });
    const rows = within(list).getAllByRole("listitem");
    expect(rows.find((r) => r.textContent?.includes("안개"))).toHaveTextContent("의심 2");
    expect(rows.find((r) => r.textContent?.includes("이끼"))).toHaveTextContent("의심 1");
    expect(rows.find((r) => r.textContent?.includes("등불"))).not.toHaveTextContent("의심");
  });

  it("picker marks one person (changeable), clicking the marked one again clears it, and echoes the server's mark", async () => {
    const { room, user } = await enter({ state: st("discussion"), view: view() });
    const picker = await screen.findByRole("group", { name: "의심 표시" });
    expect(within(picker).queryByRole("button", { name: "민지" })).not.toBeInTheDocument(); // 자기 자신 제외
    expect(within(picker).getByRole("button", { name: "안개" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("선택함: 안개")).toBeInTheDocument();
    await user.click(within(picker).getByRole("button", { name: "이끼" }));
    expect(room.sentOf("suspect")[0]!.payload).toEqual({ targetId: "ai2" });
    // [표시 지우기] 는 없다. 고른 사람을 한 번 더 누르면 취소 (사용자 2026-10-21)
    expect(within(picker).queryByRole("button", { name: "표시 지우기" })).not.toBeInTheDocument();
    await user.click(within(picker).getByRole("button", { name: "안개" }));
    expect(room.sentOf("suspect")[1]!.payload).toEqual({ targetId: null });
    // 서버가 바뀐 표시를 내려 주면 그대로 따라간다
    act(() => room.emit("view", view({ mySuspect: "ai2", suspicion: { ai2: 2 } })));
    expect(await screen.findByText("선택함: 이끼")).toBeInTheDocument();
    act(() => room.emit("view", view({ mySuspect: null, suspicion: {} })));
    expect(screen.queryByText(/선택함/)).not.toBeInTheDocument();
  });

  it("counts are not shown outside the discussion", async () => {
    await enter({ state: st("vote"), view: makeView({ phase: "vote", suspicion: {} }) });
    const list = await screen.findByRole("list", { name: "플레이어" });
    expect(list).not.toHaveTextContent("의심");
  });
});

describe("vote labels", () => {
  it("classic: 지목 투표; basic: 처형할 사람", async () => {
    const a = await enter({ state: st("vote"), view: makeView({ phase: "vote" }) });
    expect(await screen.findByRole("group", { name: "지목 투표" })).toBeInTheDocument();
    await a.user.click(within(screen.getByRole("group", { name: "지목 투표" })).getByRole("button", { name: "등불" }));
    expect(a.room.sentOf("castVote")[0]!.payload).toEqual({ targetId: "ai3" });
  });
});

describe("last_words", () => {
  const lw = (nominee: string) => makeView({ phase: "last_words", nominee });

  it("only the nominee gets the input", async () => {
    const { room, user } = await enter({ state: st("last_words", 60), view: lw("h1") });
    const input = await screen.findByLabelText("발언");
    await user.type(input, "저는 시민이에요");
    await user.click(screen.getByRole("button", { name: "보내기" }));
    expect(room.sentOf("speak")[0]!.payload).toEqual({ text: "저는 시민이에요" });
  });

  it("everybody else sees whose last words these are and cannot type", async () => {
    await enter({ state: st("last_words", 60), view: lw("ai1") });
    expect(await screen.findByText("안개님의 최후의 발언 중이에요")).toBeInTheDocument();
    expect(screen.queryByLabelText("발언")).not.toBeInTheDocument();
    const list = screen.getByRole("list", { name: "플레이어" });
    expect(within(list).getByText("최후의 발언 중")).toBeInTheDocument();
  });
});

describe("final_vote", () => {
  const fv = makeView({ phase: "final_vote", nominee: "ai1" });

  it("eligible players pick 찬성 or 반대 and see their choice", async () => {
    const { room, user } = await enter({ state: st("final_vote", 20), view: fv });
    const group = await screen.findByRole("group", { name: "찬반 투표" });
    expect(screen.getByText(/안개님을 처형할까요/)).toBeInTheDocument();
    await user.click(within(group).getByRole("button", { name: "찬성" }));
    expect(room.sentOf("finalVote")[0]!.payload).toEqual({ approve: true });
    expect(screen.getByText("선택함: 찬성")).toBeInTheDocument();
    await user.click(within(group).getByRole("button", { name: "반대" }));
    expect(room.sentOf("finalVote")[1]!.payload).toEqual({ approve: false });
    expect(screen.getByText("선택함: 반대")).toBeInTheDocument();
  });

  it("a server error clears the 선택함 mark", async () => {
    const { room, user } = await enter({ state: st("final_vote", 20), view: fv });
    await user.click(within(await screen.findByRole("group", { name: "찬반 투표" })).getByRole("button", { name: "찬성" }));
    expect(screen.getByText("선택함: 찬성")).toBeInTheDocument();
    act(() => room.emit("error", { type: "error", code: "wrong_phase" }));
    expect(await screen.findByText("지금은 할 수 없는 행동이에요.")).toBeInTheDocument();
    expect(screen.queryByText("선택함: 찬성")).not.toBeInTheDocument();
  });

  it("the nominee only waits", async () => {
    await enter({ state: st("final_vote", 20), view: makeView({ phase: "final_vote", nominee: "h1" }) });
    expect(await screen.findByText("투표를 기다리는 중")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "찬성" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "반대" })).not.toBeInTheDocument();
  });
});

describe("basic: the executed role in the player list", () => {
  it("shows the role of an executed player and keeps the night-killed hidden", async () => {
    const players = makeView().players.map((p) =>
      p.id === "ai1" ? { ...p, alive: false, role: "mafia" as const } : p.id === "ai2" ? { ...p, alive: false } : p,
    );
    await enter({ state: st("night"), view: makeView({ phase: "night", mode: "basic", players }) });
    const list = await screen.findByRole("list", { name: "플레이어" });
    const rows = within(list).getAllByRole("listitem");
    expect(rows.find((r) => r.textContent?.includes("안개"))).toHaveTextContent("사망 · 마피아");
    expect(rows.find((r) => r.textContent?.includes("이끼"))).toHaveTextContent("사망");
    expect(rows.find((r) => r.textContent?.includes("이끼"))).not.toHaveTextContent("마피아");
  });
});

describe("narration for the new phases", () => {
  const players = (patch: Record<string, object>) =>
    makeView().players.map((p) => ({ ...p, ...(patch[p.id] ?? {}) }));

  it("announces each chat phase", () => {
    const prev = makeView({ phase: "morning" });
    expect(narrate(prev, makeView({ phase: "free_talk" }))).toEqual(["자유발언 시간입니다"]);
    expect(narrate(makeView({ phase: "free_talk" }), makeView({ phase: "discussion" }))).toEqual(["토론 시간입니다"]);
    expect(narrate(makeView({ phase: "discussion" }), makeView({ phase: "vote" }))).toEqual(["투표 시간입니다"]);
  });

  it("classic nomination: tally, then the nominee's last words", () => {
    const out = narrate(
      makeView({ phase: "vote" }),
      makeView({ phase: "last_words", nominee: "ai1", lastVoteResult: { executed: null, nominee: "ai1", tally: { ai1: 3, ai2: 1 } } }),
    );
    expect(out).toEqual(["투표 결과: 안개 3표, 이끼 1표", "안개님의 최후의 발언"]);
  });

  it("classic tie: nobody is nominated and the night follows", () => {
    const out = narrate(
      makeView({ phase: "vote" }),
      makeView({ phase: "night", lastVoteResult: { executed: null, nominee: null, tally: { ai1: 1, ai2: 1 } } }),
    );
    expect(out).toEqual(["투표 결과: 안개 1표, 이끼 1표", "지목된 사람이 없습니다", "밤이 찾아왔습니다"]);
  });

  it("last words -> final vote", () => {
    expect(narrate(makeView({ phase: "last_words", nominee: "ai1" }), makeView({ phase: "final_vote", nominee: "ai1" }))).toEqual([
      "찬반 투표 시간입니다",
    ]);
  });

  it("final vote result: executed or spared", () => {
    const executed = narrate(
      makeView({ phase: "final_vote", nominee: "ai1" }),
      makeView({ phase: "night", lastFinalVote: { nominee: "ai1", approve: 3, reject: 1, executed: "ai1" }, players: players({ ai1: { alive: false } }) }),
    );
    expect(executed).toEqual(["찬성 3 · 반대 1 — 안개님이 처형되었습니다", "밤이 찾아왔습니다"]);
    const spared = narrate(
      makeView({ phase: "final_vote", nominee: "ai1" }),
      makeView({ phase: "night", lastFinalVote: { nominee: "ai1", approve: 1, reject: 2, executed: null } }),
    );
    expect(spared).toEqual(["찬성 1 · 반대 2 — 안개님이 살아남았습니다", "밤이 찾아왔습니다"]);
  });

  it("the feed shows the new lines", async () => {
    const { room } = await enter({ state: st("free_talk"), view: makeView({ phase: "morning" }) });
    act(() => room.emit("view", makeView({ phase: "free_talk" })));
    expect(within(await screen.findByRole("list", { name: "대화" })).getByText("자유발언 시간입니다")).toBeInTheDocument();
  });
});
