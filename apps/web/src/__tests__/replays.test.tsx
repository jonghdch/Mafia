import { act, fireEvent, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RoomSession } from "../lib/roomSession";
import { caseNo, type Replay, type ReplaySummary } from "../lib/replays";
import { FakeRoom, makeView, seat } from "../test/fakeRoom";
import { renderApp, seedProfile } from "../test/utils";

const at = new Date(2026, 9, 19, 21, 30).getTime();
const sum = (id: number, over: Partial<ReplaySummary> = {}): ReplaySummary => ({
  id, endedAt: at, mode: "classic", visibility: "public", theme: "fog-village", players: 8, days: 4,
  result: "citizens", myRole: "police", myOutcome: "win", ...over,
});

const json = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status }));
let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
  window.sessionStorage.clear();
});

describe("case number", () => {
  it("is mode letter (+ special rule letter) - 4 digits + O(공개)/L(비공개)", () => {
    expect(caseNo({ id: 142, mode: "classic", visibility: "public" })).toBe("C-0142O");
    expect(caseNo({ id: 139, mode: "basic", visibility: "private" })).toBe("B-0139L");
    expect(caseNo({ id: 7, mode: "story", visibility: "public" })).toBe("S-0007O");
    // 특수 규칙(v3)이 있을 때만 모드 뒤에 붙는다: 암전 D, 침묵 Q
    expect(caseNo({ id: 150, mode: "classic", visibility: "public", rule: "blackout" })).toBe("CD-0150O");
    expect(caseNo({ id: 151, mode: "story", visibility: "private", rule: "silence" })).toBe("SQ-0151L");
  });
});

describe("REPLAY_LIST_01", () => {
  it("renders each game as one link with a tab number and an accessible name", async () => {
    seedProfile();
    fetchMock.mockImplementation(() => json({ items: [sum(142), sum(139, { mode: "basic", visibility: "private", myRole: "mafia", myOutcome: "loss" })], more: false }));
    renderApp("/replays");
    const link = await screen.findByRole("link", { name: "CASE C-0142O, 2026년 10월 19일 21시 30분, 안개 마을, 시민 승, 승리" });
    expect(link).toHaveAttribute("href", "/replays/142");
    expect(link).toHaveTextContent("CASE No.C-0142O");
    // 순서: 탭 → 결과("시민 승 - 승리") → 내 직업 (2026-10-22 자리 바꿈) → 날짜·마을 줄(오른쪽 정렬) (사용자 2026-10-20)
    expect(link).toHaveTextContent(/CASE No\.C-0142O\s*시민 승 - 승리\s*경찰\s*안개 마을 · 8명 · 4일째\s*2026-10-19 21:30/);
    expect(screen.getByRole("link", { name: /CASE B-0139L.*시민 승, 패배/ })).toHaveTextContent("마피아");
    expect(link).not.toHaveTextContent("내 직업");
    expect(String(fetchMock.mock.calls[0]![0])).toContain("profile=test-id");
    expect(screen.queryByRole("button", { name: "더 보기" })).not.toBeInTheDocument();
  });

  // 전체 / 일반 / 스토리 (사용자 2026-10-22, 승리·패배 거르기 대신)
  it("filters by kind (전체 / 일반 / 스토리) through the server and marks the pressed button", async () => {
    seedProfile();
    fetchMock.mockImplementation((url: string) =>
      json({ items: url.includes("kind=story") ? [] : [sum(142)], more: false }));
    const user = userEvent.setup();
    renderApp("/replays");
    await screen.findByRole("link", { name: /CASE C-0142O/ });
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual(expect.arrayContaining(["전체", "일반", "스토리"]));
    expect(screen.queryByRole("button", { name: "승리" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "전체" })).toHaveAttribute("aria-pressed", "true");
    await user.click(screen.getByRole("button", { name: "스토리" }));
    expect(await screen.findByText("스토리 사건이 없어요.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "스토리" })).toHaveAttribute("aria-pressed", "true");
    expect(String(fetchMock.mock.calls.at(-1)![0])).toContain("kind=story");
    await user.click(screen.getByRole("button", { name: "일반" }));
    expect(String(fetchMock.mock.calls.at(-1)![0])).toContain("kind=mafia");
  });

  it("empty, error and guest states", async () => {
    seedProfile();
    fetchMock.mockImplementation(() => json({ items: [], more: false }));
    const first = renderApp("/replays");
    expect(await screen.findByText("아직 기록된 사건이 없어요.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "방 만들기" })).toHaveAttribute("href", "/create");
    first.unmount();

    fetchMock.mockReset();
    fetchMock.mockImplementation(() => json({ items: [sum(7)], more: false }));
    fetchMock.mockImplementationOnce(() => Promise.reject(new TypeError("down")));
    const user = userEvent.setup();
    const second = renderApp("/replays");
    expect(await screen.findByText("사건 일지를 불러오지 못했어요. 잠시 뒤 다시 시도해 주세요.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "다시 시도" }));
    expect(await screen.findByRole("link", { name: /CASE C-0007O/ })).toBeInTheDocument();
    second.unmount();

    // 프로필이 없으면 게스트 프로필이 생기고, 그 ID 로 내 기록을 찾는다 (사용자 2026-10-23)
    window.localStorage.clear();
    fetchMock.mockReset();
    fetchMock.mockImplementation(() => json({ items: [], more: false }));
    renderApp("/replays");
    expect(await screen.findByText("아직 기록된 사건이 없어요.")).toBeInTheDocument();
    const guestId = JSON.parse(window.localStorage.getItem("mafia.profile.v1")!).id as string;
    expect(String(fetchMock.mock.calls[0]![0])).toContain(`profile=${encodeURIComponent(guestId)}`);
  });

  it("shows empty sheets while loading", () => {
    seedProfile();
    fetchMock.mockImplementation(() => new Promise(() => {}));
    renderApp("/replays");
    expect(screen.getByLabelText("불러오는 중").querySelectorAll("li")).toHaveLength(3);
  });

  it("더 보기 appends the next page and disappears when there is no more", async () => {
    seedProfile();
    fetchMock.mockImplementation((url: string) =>
      json(url.includes("before=") ? { items: [sum(3), sum(2)], more: false } : { items: [sum(5), sum(4)], more: true }));
    const user = userEvent.setup();
    renderApp("/replays");
    await screen.findByRole("link", { name: /CASE C-0005O/ });
    await user.click(screen.getByRole("button", { name: "더 보기" }));
    await screen.findByRole("link", { name: /CASE C-0002O/ });
    expect(String(fetchMock.mock.calls.at(-1)![0])).toContain("before=4");
    expect(screen.getAllByRole("link", { name: /^CASE/ })).toHaveLength(4);
    expect(screen.queryByRole("button", { name: "더 보기" })).not.toBeInTheDocument();
  });
});

const replay: Replay = {
  id: 142, endedAt: at, mode: "classic", visibility: "public", theme: "fog-village", result: "citizens", days: 2, me: "h1", myOutcome: "win",
  players: [
    { id: "h1", name: "민지", isAI: false, role: "police", diedDay: null, death: null },
    { id: "ai1", name: "바다", isAI: true, role: "mafia", diedDay: 2, death: "executed" },
    { id: "h2", name: "솔", isAI: false, role: "mafia", diedDay: null, death: null },
    { id: "ai2", name: "별", isAI: true, role: "citizen", diedDay: 1, death: "killed" },
    { id: "h3", name: "강", isAI: false, role: "doctor", diedDay: null, death: null },
  ],
  log: [
    { kind: "phase", day: 1, phase: "night" },
    { kind: "mafia", day: 1, from: "h2", text: "별을 지우자" },
    { kind: "night", day: 1, mafia: "ai2", doctor: "h3", police: "ai1", killed: "ai2" },
    { kind: "phase", day: 1, phase: "morning" },
    { kind: "dead", day: 1, from: "ai2", text: "억울하다" },
    { kind: "phase", day: 1, phase: "discussion" },
    { kind: "chat", day: 1, from: "h1", text: "바다를 조사했어" },
    { kind: "phase", day: 1, phase: "vote" },
    { kind: "vote", day: 1, votes: { h1: "ai1", h2: "h1", h3: "ai1" }, executed: "ai1" },
    { kind: "phase", day: 2, phase: "night" },
    { kind: "phase", day: 2, phase: "ended" },
    { kind: "end", day: 2, result: "citizens" },
  ],
};

describe("REPLAY_VIEW_01", () => {
  // 기록(지금까지의 내용)은 두 번째 탭. 기본은 기록 탭까지 열어 둔다 (사용자 2026-10-20)
  const open = async (r: Replay = replay, tab: "summary" | "log" = "log") => {
    seedProfile();
    fetchMock.mockImplementation(() => json(r));
    const user = userEvent.setup();
    renderApp("/replays/142");
    await screen.findByText(/CASE No\.C-0142O/);
    if (tab === "log") await user.click(screen.getByRole("tab", { name: "사건 기록" }));
    return user;
  };

  it("the first tab (case number) shows who won and the participants; the log is the second tab", async () => {
    const user = await open(replay, "summary");
    const caseTab = screen.getByRole("tab", { name: /CASE No\.C-0142O/ });
    expect(caseTab).toHaveAttribute("aria-selected", "true");
    const panel = screen.getByRole("tabpanel");
    expect(within(panel).getByRole("heading", { name: "시민 승리" })).toHaveAttribute("data-result", "citizens");
    const rows = within(panel).getAllByRole("row").slice(1);
    expect(rows).toHaveLength(5);
    expect(rows[0]).toHaveTextContent("민지");
    expect(rows[0]).toHaveTextContent("(나)");
    expect(rows[0]).toHaveTextContent("경찰");
    expect(rows[1]).toHaveTextContent("바다");
    expect(rows[1]).toHaveTextContent("AI");
    expect(rows[1]).toHaveTextContent("처형 2일");
    expect(rows[1]).toHaveAttribute("data-team", "mafia");
    expect(rows[4]).toHaveTextContent("생존");
    expect(within(panel).queryByRole("heading", { level: 3 })).not.toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: "사건 기록" }));
    expect(screen.getByRole("tab", { name: "사건 기록" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText("별을 지우자")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "시민 승리" })).not.toBeInTheDocument();
  });

  it("shows the header, roster with roles, AI badges, deaths and phase headings", async () => {
    const user = await open();
    expect(screen.getByText(/2026-10-19 21:30 · 안개 마을 · 5명 · 2일째 · 시민 승 · 나: 승리/)).toBeInTheDocument();
    const roster = screen.getAllByRole("list")[0]!;
    const rows = within(roster).getAllByRole("listitem");
    expect(rows).toHaveLength(5);
    expect(rows[0]).toHaveTextContent("민지(나)경찰");
    expect(rows[1]).toHaveTextContent("바다");
    expect(rows[1]).toHaveTextContent("AI");
    expect(rows[1]).toHaveTextContent("마피아");
    expect(rows[1]).toHaveTextContent("처형 2일");
    expect(rows[3]).toHaveTextContent("사망 1일");
    expect(rows[2]).not.toHaveTextContent("AI");
    const headings = screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent);
    // 하루씩 따로 본다 (사용자 2026-10-20). 처음엔 1일째만
    expect(headings).toEqual(["1일째 밤", "1일째 아침", "1일째 낮 토론", "1일째 투표"]);
    expect(screen.getByText("마피아 → 별 · 의사 → 강 · 경찰 → 바다")).toBeInTheDocument();
    expect(screen.getByText("바다 2표 → 처형")).toBeInTheDocument();
    expect(screen.getByText("아침, 별님이 보이지 않습니다")).toBeInTheDocument();
    expect(screen.getByText("바다님이 처형되었습니다")).toBeInTheDocument();
    expect(screen.getByText("별을 지우자")).toBeInTheDocument();
    expect(screen.queryByText("마을에서 마피아가 모두 사라졌습니다")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "2일" }));
    expect(screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual(["2일째 밤", "2일째 · 시민 승"]);
    expect(screen.getByText("마을에서 마피아가 모두 사라졌습니다")).toBeInTheDocument();
    expect(screen.queryByText("별을 지우자")).not.toBeInTheDocument();
  });

  it("toggles hide night, mafia and dead lines", async () => {
    const user = await open();
    await user.click(screen.getByRole("checkbox", { name: "밤 행동" }));
    expect(screen.queryByText("마피아 → 별 · 의사 → 강 · 경찰 → 바다")).not.toBeInTheDocument();
    await user.click(screen.getByRole("checkbox", { name: "마피아 채널" }));
    expect(screen.queryByText("별을 지우자")).not.toBeInTheDocument();
    await user.click(screen.getByRole("checkbox", { name: "죽은 사람 채널" }));
    expect(screen.queryByText("억울하다")).not.toBeInTheDocument();
    expect(screen.getByText("바다를 조사했어")).toBeInTheDocument();
    await user.click(screen.getByRole("checkbox", { name: "밤 행동" }));
    expect(screen.getByText("마피아 → 별 · 의사 → 강 · 경찰 → 바다")).toBeInTheDocument();
  });

  it("clicking a name highlights only that person's lines; clicking again clears", async () => {
    const user = await open();
    const dimmed = () => document.querySelectorAll("[data-dim]").length;
    expect(dimmed()).toBe(0);
    const btn = screen.getByRole("button", { name: "솔" });
    await user.click(btn);
    expect(btn).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("별을 지우자").closest("p")).not.toHaveAttribute("data-dim");
    expect(screen.getByText("바다를 조사했어").closest("p")).toHaveAttribute("data-dim");
    expect(screen.getByText("억울하다").closest("p")).toHaveAttribute("data-dim");
    await user.click(btn);
    expect(btn).toHaveAttribute("aria-pressed", "false");
    expect(dimmed()).toBe(0);
  });

  it("day buttons switch which single day is shown, not scroll through all days", async () => {
    const user = await open();
    expect(screen.getByRole("button", { name: "1일" })).toHaveAttribute("aria-current", "true");
    await user.click(screen.getByRole("button", { name: "2일" }));
    expect(screen.getByRole("button", { name: "2일" })).toHaveAttribute("aria-current", "true");
    expect(screen.getByRole("button", { name: "1일" })).not.toHaveAttribute("aria-current");
    expect(screen.queryByRole("heading", { name: "1일째 밤" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "1일" }));
    expect(screen.getByRole("heading", { name: "1일째 밤" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "2일째 밤" })).not.toBeInTheDocument();
  });

  it("not found, error and loading states", async () => {
    seedProfile();
    fetchMock.mockImplementation(() => json({ error: "not_found" }, 404));
    const a = renderApp("/replays/9");
    expect(await screen.findByText("볼 수 없는 사건이에요.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "목록으로" })).toHaveAttribute("href", "/replays");
    a.unmount();

    fetchMock.mockReset().mockImplementation(() => json({ error: "x" }, 500));
    const b = renderApp("/replays/9");
    expect(await screen.findByText(/사건 일지를 불러오지 못했어요/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "다시 시도" })).toBeInTheDocument();
    b.unmount();

    fetchMock.mockReset().mockImplementation(() => new Promise(() => {}));
    renderApp("/replays/9");
    expect(screen.getByText("사건 일지를 펼치는 중…")).toBeInTheDocument();
  });
});

describe("GAME_RESULT_01 replay link", () => {
  // 결과 화면의 [사건 일지 보기]는 없앴다 — 지난 사건 일지는 사건 일지 목록에서 (사용자 2026-10-21)
  it("has no [사건 일지 보기] link even after the server sends the replay number", async () => {
    seedProfile();
    const room = new FakeRoom({
      seats: [seat("h1", "민지"), seat("h2", "하늘")],
      phase: "ended", day: 4, gameResult: "citizens",
    });
    const session = new RoomSession();
    await session.adopt(room);
    room.emit("you", { seatId: "h1" });
    room.emit("view", makeView({ phase: "ended", day: 4, result: "citizens" }));
    renderApp("/r/ABCD", session);
    await screen.findByRole("heading", { name: /시민 승리/ });
    expect(screen.queryByRole("link", { name: "사건 일지 보기" })).not.toBeInTheDocument();
    act(() => room.emit("replay", { id: 142 }));
    await screen.findByRole("button", { name: "나가기" });
    expect(screen.queryByRole("link", { name: /사건 일지/ })).not.toBeInTheDocument();
  });
});

describe("REPLAY_VIEW_01 new day flow", () => {
  const classic: Replay = {
    id: 150, endedAt: at, mode: "classic", visibility: "public", theme: "fog-village", result: "mafia", days: 2, me: "h1", myOutcome: "loss",
    players: [
      { id: "h1", name: "민지", isAI: false, role: "citizen", diedDay: null, death: null },
      { id: "ai1", name: "바다", isAI: true, role: "mafia", diedDay: null, death: null },
      { id: "h2", name: "솔", isAI: false, role: "citizen", diedDay: 1, death: "executed" },
    ],
    log: [
      { kind: "phase", day: 1, phase: "night" },
      { kind: "phase", day: 1, phase: "morning" },
      { kind: "phase", day: 1, phase: "free_talk" },
      { kind: "chat", day: 1, from: "h1", text: "자유롭게 이야기해요" },
      { kind: "phase", day: 1, phase: "discussion" },
      { kind: "phase", day: 1, phase: "vote" },
      { kind: "vote", day: 1, votes: { h1: "h2", ai1: "h2", h2: null }, executed: null, nominee: "h2" },
      { kind: "phase", day: 1, phase: "last_words" },
      { kind: "chat", day: 1, from: "h2", text: "저는 시민이에요" },
      { kind: "phase", day: 1, phase: "final_vote" },
      { kind: "final_vote", day: 1, nominee: "h2", votes: { h1: true, ai1: false }, approve: 1, reject: 1, executed: null },
      { kind: "phase", day: 2, phase: "night" },
      { kind: "phase", day: 2, phase: "ended" },
      { kind: "end", day: 2, result: "mafia" },
    ],
  };
  const openIt = async (r: Replay) => {
    seedProfile();
    fetchMock.mockImplementation(() => json(r));
    renderApp(`/replays/${r.id}`);
    await screen.findByText(/CASE No\./);
    fireEvent.click(screen.getByRole("tab", { name: "사건 기록" }));
  };

  it("renders the new phases, the nomination and each final ballot", async () => {
    await openIt(classic);
    const headings = screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent);
    expect(headings).toEqual([
      "1일째 밤", "1일째 아침", "1일째 자유발언", "1일째 낮 토론", "1일째 투표", "1일째 최후의 발언", "1일째 찬반 투표",
    ]);
    expect(screen.getByText("자유발언 시간입니다")).toBeInTheDocument();
    expect(screen.getByText("토론 시간입니다")).toBeInTheDocument();
    expect(screen.getByText("솔 2표 → 지목")).toBeInTheDocument();
    expect(screen.getByText("솔님의 최후의 발언")).toBeInTheDocument();
    expect(screen.getByText("저는 시민이에요")).toBeInTheDocument();
    expect(screen.getByText("찬반 투표 시간입니다")).toBeInTheDocument();
    expect(screen.getByText("찬성 1 · 반대 1 → 살림")).toBeInTheDocument();
    expect(screen.getByText("민지 → 찬성 · 바다 → 반대")).toBeInTheDocument();
    expect(screen.getByText("찬성 1 · 반대 1 — 솔님이 살아남았습니다")).toBeInTheDocument();
    // 클래식 지목은 처형 문장을 내지 않는다
    expect(screen.queryByText("솔님이 처형되었습니다")).not.toBeInTheDocument();
  });

  it("a classic tie nominates nobody", async () => {
    await openIt({ ...classic, id: 151, log: [{ kind: "phase", day: 1, phase: "vote" }, { kind: "vote", day: 1, votes: { h1: "h2", h2: "h1" }, executed: null, nominee: null }] });
    expect(screen.getByText("지목된 사람이 없습니다")).toBeInTheDocument();
  });

  it("final vote execution", async () => {
    await openIt({
      ...classic, id: 152,
      log: [{ kind: "final_vote", day: 1, nominee: "h2", votes: { h1: true, ai1: true }, approve: 2, reject: 0, executed: "h2" }],
    });
    expect(screen.getByText("찬성 2 · 반대 0 → 처형")).toBeInTheDocument();
    expect(screen.getByText("찬성 2 · 반대 0 — 솔님이 처형되었습니다")).toBeInTheDocument();
  });

  it("basic: the executed role is named; the old vote entry shape still renders", async () => {
    await openIt({
      ...classic, id: 153, mode: "basic",
      log: [{ kind: "phase", day: 1, phase: "vote" }, { kind: "vote", day: 1, votes: { h1: "ai1", h2: "ai1" }, executed: "ai1" }],
    });
    expect(screen.getByText("바다 2표 → 처형")).toBeInTheDocument();
    expect(screen.getByText("바다님이 처형되었습니다. 바다님은 마피아였습니다")).toBeInTheDocument();
  });
});
