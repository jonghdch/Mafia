import type { MysteryView } from "@mafia/engine";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { EXP_KEY } from "../lib/exp";
import { mysteryNarrate, toPlace } from "../lib/mysteryNarration";
import { RoomSession } from "../lib/roomSession";
import { FakeRoom, seat } from "../test/fakeRoom";
import { renderApp, seedProfile } from "../test/utils";

// MM_PLAY_01: 저택 살인사건을 처음부터 끝까지 (사용자 2026-10-20 "임시로 플레이해볼 수 있게")

const LOCS = [
  { id: "study", name: "서재", x: 19, y: 20 },
  { id: "parlor", name: "응접실", x: 50, y: 22 },
  { id: "garden", name: "정원", x: 50, y: 84 },
];

function mview(over: Partial<MysteryView> = {}, you: Partial<NonNullable<MysteryView["you"]>> = {}): MysteryView {
  return {
    viewerId: "h1",
    story: { id: "test-mansion", title: "저택 살인사건", intro: "회장이 서재에서 쓰러졌다.", rounds: 2, map: { image: "test-mansion", locations: LOCS } },
    phase: "reading",
    round: 0,
    players: [
      { id: "h1", name: "민지", isAI: false, role: { id: "niece", name: "조카", profile: "어제 도착했다." } },
      { id: "ai1", name: "안개", isAI: true, role: { id: "butler", name: "집사", profile: "열쇠를 가진다." } },
      { id: "ai2", name: "이끼", isAI: true, role: { id: "gardener", name: "정원사", profile: "장미를 돌본다." } },
      { id: "ai3", name: "등불", isAI: true, role: { id: "cook", name: "요리사", profile: "저녁을 차렸다." } },
    ],
    you: {
      roleId: "niece",
      keywords: ["유산"],
      secret: "도박 빚이 크다.",
      goals: [{ id: "will", text: "유언장 초안을 손에 넣는다", done: false }],
      talk: ["저는 침실에 있었어요."],
      ask: ["집사님, 차는 몇 시에 가져갔죠?"],
      culprit: false,
      accomplice: false,
      move: null,
      clues: [],
      seen: [],
      here: [],
      searching: null,
      searches: [],
      photos: [],
      vote: null,
      answer: null,
      ...you,
    },
    ready: [],
    moved: [],
    voted: [],
    lastRound: false,
    canAddRound: false,
    revealed: [],
    table: [],
    messages: [],
    result: null,
    ...over,
  };
}

const ended = mview({
  phase: "ended",
  round: 2,
  result: {
    culpritId: "ai1",
    accompliceId: null,
    accused: "ai1",
    caught: true,
    winners: ["h1", "ai2", "ai3"],
    scores: [
      { id: "h1", points: 5, rank: 1, exp: 124, correct: true, answers: 0, goals: ["will"], escaped: false, chat: 4 },
      { id: "ai2", points: 3, rank: 2, exp: 100, correct: true, answers: 0, goals: [], escaped: false, chat: 0 },
      { id: "ai3", points: 3, rank: 2, exp: 100, correct: true, answers: 0, goals: [], escaped: false, chat: 0 },
      { id: "ai1", points: 0, rank: 4, exp: 60, correct: false, answers: 0, goals: [], escaped: false, chat: 0 },
    ],
    culpritRoleId: "butler",
    motive: "횡령이 들킬까 봐",
    weapon: "수면제",
    method: "수면제를 탄 차",
    timeline: ["21:30 주방"],
    ending: "범인은 집사였다.",
    clues: [{ id: "cup", text: "쓴 찻잔", locationId: "study", holder: "h1", pointsTo: "butler" }, { id: "pills", text: "빈 수면제 통", locationId: "parlor", holder: null, pointsTo: "butler" }],
    roles: [{ playerId: "ai1", roleId: "butler", secret: "은식기를 팔았다." }],
    votes: {},
    graded: true,
  },
});

async function open(v: MysteryView, opts: { spectator?: boolean; keepProfile?: boolean; seats?: Record<string, Partial<ReturnType<typeof seat>>> } = {}) {
  if (!opts.keepProfile) seedProfile();
  const extra = (id: string) => opts.seats?.[id] ?? {};
  const room = new FakeRoom({
    kind: "mystery",
    mode: "mystery",
    story: "저택 살인사건",
    seats: [
      seat("h1", "민지", extra("h1")),
      seat("ai1", "안개", { isAI: true, ...extra("ai1") }),
      seat("ai2", "이끼", { isAI: true, ...extra("ai2") }),
      seat("ai3", "등불", { isAI: true, ...extra("ai3") }),
    ],
    phase: v.phase,
    day: v.round,
  });
  const session = new RoomSession();
  await session.adopt(room);
  room.emit("you", opts.spectator ? { spectator: true } : { seatId: "h1" });
  room.emit("mview", v);
  renderApp("/r/ABCD", session);
  return { room, session, user: userEvent.setup() };
}

describe("MM_ROLE_01 reading: role check (사용자 2026-10-20, 페르소나 선택 없앰 2026-11-17)", () => {
  it("shows the story and my role with its secret and goal, then [준비 완료] on the same screen", async () => {
    await open(mview());
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("게임 준비 · 저택 살인사건");
    expect(screen.getByText("회장이 서재에서 쓰러졌다.")).toBeInTheDocument();
    const mine = screen.getByRole("region", { name: "당신의 배역" });
    expect(within(mine).getByTestId("role-name")).toHaveTextContent("조카");
    expect(within(mine).getByText("도박 빚이 크다.")).toBeInTheDocument();
    expect(within(mine).getByText("유언장 초안을 손에 넣는다")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "준비 완료" })).toBeInTheDocument();
  });

  // 사용자 2026-11-17 "머더미스터리 파이프라인에 페르소나 선택 없애자"
  it("has no persona step: no [다음], no persona picker", async () => {
    await open(mview());
    expect(screen.queryByRole("button", { name: "다음" })).toBeNull();
    expect(screen.queryByRole("radio", { name: /내 프로필/ })).toBeNull();
    expect(screen.queryByText("페르소나 선택")).toBeNull();
  });

  it("header: title far left, remaining time in the centre slot, leave far right (사용자 2026-10-23)", async () => {
    await open(mview());
    const title = screen.getByRole("heading", { level: 1 });
    const bar = title.parentElement!;
    expect(Array.from(bar.children).map((c) => c.className.split(" ").pop())).toEqual(["start", "center", "action"]);
    expect(within(bar.children[1] as HTMLElement).getByLabelText("남은 시간")).toBeInTheDocument();
    expect(within(bar.children[2] as HTMLElement).getByRole("button", { name: "나가기" })).toBeInTheDocument();
  });

  it("already ready (e.g. back after a reconnect) shows the role with [준비 취소]", async () => {
    await open(mview({ ready: ["h1"] }));
    expect(screen.getByRole("button", { name: "준비 취소" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "당신의 배역" })).toBeInTheDocument();
  });

  it("[준비 완료] sends only ready, never a persona; ready can be cancelled", async () => {
    const { room, user } = await open(mview());
    await user.click(screen.getByRole("button", { name: "준비 완료" }));
    expect(room.sentOf("ready")).toHaveLength(1);
    expect(room.sentOf("persona")).toHaveLength(0);
    room.emit("mview", mview({ ready: ["h1"] }));
    await user.click(await screen.findByRole("button", { name: "준비 취소" }));
    expect(room.sentOf("unready")).toHaveLength(1);
  });

  it("a persona saved for this room earlier is not sent either", async () => {
    seedProfile({ characters: [{ id: "c1", name: "에이다", intro: "", personality: "", photo: null }] });
    window.localStorage.setItem("mafia.character.ABCD", "c1");
    const { room, user } = await open(mview(), { keepProfile: true });
    await user.click(screen.getByRole("button", { name: "준비 완료" }));
    expect(room.sentOf("persona")).toHaveLength(0);
  });

  it("the culprit is told so, with the case", async () => {
    await open(mview({}, { culprit: true, case: { motive: "유산이 줄어서", weapon: "촛대", method: "서재에서 다투다 내려쳤다", timeline: ["22:00 서재"], cover: [] } }));
    const mine = screen.getByRole("region", { name: "당신의 배역" });
    expect(within(mine).getByText("당신이 범인이에요")).toBeInTheDocument();
    expect(within(mine).getByText("유산이 줄어서")).toBeInTheDocument();
    // 동기 → 범행 도구 → 수법 (사용자 2026-10-23)
    const terms = within(mine).getAllByRole("term").map((t) => t.textContent);
    expect(terms.slice(terms.indexOf("동기"), terms.indexOf("동기") + 3)).toEqual(["동기", "범행 도구", "수법"]);
    expect(within(mine).getByText("촛대")).toBeInTheDocument();
  });

  it("an innocent's role card has no 범행 도구", async () => {
    await open(mview());
    expect(within(screen.getByRole("region", { name: "당신의 배역" })).queryByText("범행 도구")).toBeNull();
  });

  it("spectators only wait", async () => {
    await open(mview({ viewerId: null, you: null }), { spectator: true });
    expect(screen.getByText("참가자들이 배역을 확인하는 중이에요")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "준비 완료" })).toBeNull();
    expect(screen.queryByRole("button", { name: "다음" })).toBeNull();
  });
});

describe("MM_PLAY_01 progress lines in the chat (사용자 2026-10-20)", () => {
  it("posts the moderator lines into the chat feed as phases change", async () => {
    const { room, user } = await open(mview());
    room.emit("mview", mview({ phase: "opening" }));
    // 오프닝 (피그마 462:7624): 전체 대화는 오른쪽 [기록] 탭을 펼쳐서, 가운데 위 사회자 칸에는 마지막 멘트 첫 문장
    await user.click(await screen.findByRole("button", { name: /기록/ }));
    const feed = screen.getByRole("region", { name: "대화" });
    expect(within(feed).getByText(/한 사람씩 자기 배역을 소개해 주세요/).closest("li")).toHaveTextContent("사회자");
    expect(within(feed).getByText("회장이 서재에서 쓰러졌다.")).toBeInTheDocument();
    expect(screen.getByText("한 사람씩 자기 배역을 소개해 주세요.")).toBeInTheDocument();
    // 사건 개요는 가운데 종이
    expect(screen.getByRole("region", { name: "사건 개요" })).toHaveTextContent("회장이 서재에서 쓰러졌다.");
    room.emit("mview", mview({ phase: "opening", messages: [{ round: 0, playerId: "ai1", text: "저는 집사예요." }] }));
    room.emit("mview", mview({ phase: "investigate", round: 1, messages: [{ round: 0, playerId: "ai1", text: "저는 집사예요." }] }));
    room.emit("mview", mview({ phase: "discuss", round: 1, messages: [{ round: 0, playerId: "ai1", text: "저는 집사예요." }] }));
    // 토론 장면(피그마 691:7332)도 전체 대화는 오른쪽 [기록] 탭. 사회자 칸에 토론 멘트가 뜬 뒤에 펼쳐 읽는다
    await screen.findAllByText(/1라운드 토론이에요/);
    await user.click(screen.getByRole("button", { name: /기록/ }));
    const lines = within(screen.getByRole("region", { name: "대화" })).getAllByRole("listitem").map((li) => li.textContent);
    // 조사 시작 멘트는 없앰 (사용자 2026-10-23 "…문구 빼고")
    expect(lines.at(-2)).toContain("저는 집사예요.");
    expect(lines.at(-1)).toContain("1라운드 토론이에요");
    expect(screen.queryByText(/조사를 시작해요/)).toBeNull();
  });

  // 내가 장소로 가면 내 화면에만, 내가 간 장소로 사회자 한 줄 (사용자 2026-10-23 "장소에 대한건 해당 유저한테 맞춰서 해야지")
  it("when I move, one moderator line for me only: 서재로 / 응접실로 / 정원으로", async () => {
    const { room } = await open(mview({ phase: "investigate", round: 1 }));
    room.emit("mview", mview({ phase: "investigate", round: 1, moved: ["ai1"] }));
    expect(screen.queryByText(/이동했어요/)).toBeNull();
    room.emit("mview", mview({ phase: "investigate", round: 1, moved: ["ai1", "h1"] }, { move: "garden" }));
    const chat = await screen.findByRole("region", { name: "대화" });
    const line = within(chat).getByText("정원으로 이동했어요. 같은 장소에 있는 사람과만 이야기할 수 있어요.");
    expect(line.closest("li")).toHaveTextContent("사회자");
    room.emit("mview", mview({ phase: "investigate", round: 1, moved: ["ai1", "h1", "ai2"], messages: [{ round: 1, playerId: "ai3", text: "꽃이 밟혔네요.", locationId: "garden" }] }, { move: "garden", here: ["ai3"] }));
    await within(chat).findByText("꽃이 밟혔네요.");
    expect(within(chat).getAllByText(/이동했어요/)).toHaveLength(1);
    const items = within(chat).getAllByRole("listitem").map((li) => li.textContent);
    expect(items.at(-2)).toContain("정원으로 이동했어요");
    expect(items.at(-1)).toContain("꽃이 밟혔네요.");
  });

  it("toPlace particle and the move line", () => {
    expect(["서재", "응접실", "정원", "창고"].map(toPlace)).toEqual(["서재로", "응접실로", "정원으로", "창고로"]);
    expect(mysteryNarrate(null, mview({ phase: "investigate", round: 1 }, { move: "parlor" }))).toEqual(["응접실로 이동했어요. 같은 장소에 있는 사람과만 이야기할 수 있어요."]);
    expect(mysteryNarrate(null, mview({ phase: "investigate", round: 1 }))).toEqual([]);
  });
});

describe("MM_PLAY_01 story, map and player cards on demand (사용자 2026-10-20)", () => {
  // 참가자는 사건 개요·지도를 사건 파일에서 보므로 머리줄 [사건 개요]·[지도]는 관전자에게만 (Claude 판단, 2026-10-23). [규칙]은 모두
  // 머리줄이 남은 엔딩 화면에서 본다 (오프닝~지목은 피그마 장면이라 머리줄이 없다, 2026-11-25)
  const watching = (over: Partial<MysteryView> = {}) => open({ ...ended, viewerId: null, you: null, ...over }, { spectator: true });

  it("players have no header [사건 개요]/[지도] (they are in the case file); rules stay as (i)", async () => {
    await open(ended);
    const header = document.querySelector("header")!;
    expect(within(header).queryByRole("button", { name: "사건 개요" })).toBeNull();
    expect(within(header).queryByRole("button", { name: "지도" })).toBeNull();
    expect(within(header).getByRole("button", { name: "규칙 보기" })).toBeInTheDocument();
  });

  // 머리줄 규칙 = 제목 바로 오른쪽 (i), 남은 시간은 가운데 칸 (사용자 2026-10-23 "헤더의 규칙을 (i)로 바꾸고 저택 살인사건 · 3라운드 토론 바로 오른쪽에 둬. 타이머는 헤더의 한 가운데에 둬야함")
  it("header: title + (i) on the left (no [규칙] text button), the timer in the middle column, [나가기] right", async () => {
    await open(ended);
    const header = document.querySelector("header")!;
    expect(within(header).queryByRole("button", { name: "규칙" })).toBeNull();
    expect(within(header).queryByText("규칙")).toBeNull();
    const info = within(header).getByRole("button", { name: "규칙 보기" });
    const title = within(header).getByRole("heading", { level: 1 });
    expect(title).toHaveTextContent("저택 살인사건 · 엔딩");
    expect(title.nextElementSibling).toBe(info);
    expect(header.children[0]).toContainElement(info);
    expect(header.children[1]).toHaveAccessibleName("남은 시간");
    expect(header.children[2]).toContainElement(within(header).getByRole("button", { name: "나가기" }));
  });

  it("[사건 개요] opens the opening story (spectators)", async () => {
    const { user } = await watching();
    await user.click(screen.getByRole("button", { name: "사건 개요" }));
    const dlg = screen.getByRole("dialog", { name: "사건 개요" });
    expect(within(dlg).getByText("회장이 서재에서 쓰러졌다.")).toBeInTheDocument();
  });

  it("[지도] opens the map read-only (spectators)", async () => {
    const { user } = await watching();
    await user.click(screen.getByRole("button", { name: "지도" }));
    const dlg = screen.getByRole("dialog", { name: "지도" });
    const map = within(dlg).getByRole("group", { name: "저택 지도" });
    expect(within(map).getByRole("button", { name: "응접실" })).toBeDisabled();
    expect(within(map).getByRole("button", { name: "서재" })).toBeDisabled();
  });

  // 세 창 모두 닫을 길이 Esc 뿐이었다 (사용자 2026-10-22 "팝업 안꺼지는데"). [닫기] 단추와 바깥 누르기로 닫힌다
  it.each([
    ["사건 개요", "사건 개요"],
    ["지도", "지도"],
    ["규칙 보기", "게임 규칙"],
  ])("[%s] closes with its 닫기 button and with an outside click", async (button, title) => {
    const { user } = await watching();
    await user.click(screen.getByRole("button", { name: button }));
    await user.click(within(screen.getByRole("dialog", { name: title })).getByRole("button", { name: "닫기" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: title })).not.toBeInTheDocument());

    await user.click(screen.getByRole("button", { name: button }));
    const overlay = screen.getByRole("dialog", { name: title }).parentElement!;
    await user.click(overlay);
    await waitFor(() => expect(screen.queryByRole("dialog", { name: title })).not.toBeInTheDocument());
  });

  it("clicking a player opens their persona card", async () => {
    const { user } = await open(mview({ phase: "discuss", round: 1 }), { seats: { ai1: { personaName: "에이다" } } });
    await user.click(screen.getByRole("button", { name: "에이다 프로필 카드" }));
    const dlg = screen.getByRole("dialog", { name: "에이다 프로필 카드" });
    expect(dlg).toHaveTextContent("에이다");
  });

  // 페르소나 선택을 없앴다 (사용자 2026-11-17). 이 방 코드로 저장된 페르소나가 남아 있어도 내 카드는 프로필 카드
  it("my own card is my profile card even if a persona was saved for this room", async () => {
    seedProfile({ characters: [{ id: "c1", name: "에이다", intro: "", personality: "", photo: null }] });
    window.localStorage.setItem("mafia.character.ABCD", "c1");
    const { user } = await open(mview({ phase: "discuss", round: 1 }), { keepProfile: true });
    await user.click(screen.getByRole("button", { name: "민지 프로필 카드" }));
    const dlg = screen.getByRole("dialog", { name: "민지 프로필 카드" });
    expect(dlg).not.toHaveTextContent("에이다");
  });
});

describe("MM_PLAY_01 players row", () => {
  it("shows role before name (사용자 2026-10-20), persona names with the nickname small", async () => {
    await open(ended, { seats: { ai1: { personaName: "에이다" } } });
    const row = screen.getByRole("list", { name: "참가자" });
    expect(row).toHaveTextContent("조카민지");
    expect(row).toHaveTextContent("집사에이다(안개)");
  });
});

// 새 조사 방식 (사용자 2026-10-23): 장소를 고르면 라운드 끝까지 그곳. 거기 있는 사람과만 대화하고,
// 행동을 글로 써 [실행하기] → 판정(묘사 + 찾은 단서 원문)
describe("MM_PLAY_01 investigate", () => {
  it("picking a place on the map asks first; [이곳으로 가기] sends move", async () => {
    const { room, user } = await open(mview({ phase: "investigate", round: 1 }));
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("1라운드 조사");
    const map = screen.getByRole("group", { name: "저택 지도" });
    expect(within(map).getAllByRole("button").map((b) => b.textContent)).toEqual(["서재", "응접실", "정원"]);
    await user.click(within(map).getByRole("button", { name: "서재" }));
    expect(room.sentOf("move")).toHaveLength(0);
    expect(within(map).getByRole("button", { name: "서재" })).toHaveAttribute("aria-pressed", "true");
    await user.click(screen.getByRole("button", { name: "서재로 가기" }));
    expect(room.sentOf("move")[0]!.payload).toEqual({ locationId: "study" });
  });

  it("at a place: who is here, the action box, and [실행하기] sends search", async () => {
    const { room: fake, user } = await open(mview({ phase: "investigate", round: 1, moved: ["h1", "ai1"] }, { move: "study", here: ["ai1"] }));
    // 간 뒤에는 지도 대신 그 방 그림 + 이름표 (사용자 2026-10-23 "지도 사라지고 그 장소 이미지")
    expect(screen.queryByRole("group", { name: "저택 지도" })).toBeNull();
    // 피그마 350:1702: 화면 가득 방 그림, 왼쪽 위 장소 이름, 왼쪽 아래 함께 있는 사람 카드
    const room = screen.getByRole("figure", { name: "서재 모습" });
    expect(room.querySelector("svg")!.getAttribute("viewBox")).toBe("30 30 320 220");
    expect(screen.getByRole("heading", { level: 2, name: "서재" })).toBeInTheDocument();
    const here = screen.getByRole("list", { name: "이 장소에 있는 사람" });
    expect(within(here).getAllByRole("button").map((b) => b.getAttribute("aria-label"))).toEqual(["민지 프로필 카드", "안개 프로필 카드"]);
    expect(here).toHaveTextContent("조카 · 나");
    const box = screen.getByRole("region", { name: "조사 활동" });
    expect(box).not.toHaveTextContent("남은 행동");
    const run = within(box).getByRole("button", { name: "실행하기" });
    // 빈 칸이면 눌러도 아무것도 보내지 않는다 (버튼은 피그마처럼 밝게 둔다, 2026-11-25)
    await user.click(run);
    expect(fake.sentOf("search")).toHaveLength(0);
    await user.type(within(box).getByRole("textbox", { name: "무엇을 할까요?" }), "책상 서랍을 열어 본다");
    await user.click(run);
    expect(fake.sentOf("search")[0]!.payload).toEqual({ text: "책상 서랍을 열어 본다" });
  });

  it("a room picture from the story file wins over the floor-plan crop", async () => {
    const v = mview({ phase: "investigate", round: 1, moved: ["h1"] }, { move: "parlor" });
    v.story.map.locations = v.story.map.locations.map((l) => (l.id === "parlor" ? { ...l, image: "/rooms/parlor.webp" } : l));
    await open(v);
    const room = screen.getByRole("figure", { name: "응접실 모습" });
    expect(room.querySelector("img")).toHaveAttribute("src", "/rooms/parlor.webp");
    expect(room.querySelector("svg")).toBeNull();
  });

  it("the map until I move; then the room scene (room, action box, place chat) until the discussion", async () => {
    const { room } = await open(mview({ phase: "investigate", round: 1 }));
    expect(screen.getByRole("group", { name: "저택 지도" })).toBeInTheDocument();
    expect(screen.queryByRole("figure")).toBeNull();
    act(() => room.emit("mview", mview({ phase: "investigate", round: 1, moved: ["h1"] }, { move: "study" })));
    expect(await screen.findByRole("figure", { name: "서재 모습" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "조사 활동" })).toBeInTheDocument();
    const chat = screen.getByRole("region", { name: "대화" });
    expect(within(chat).getByRole("textbox", { name: "메시지" })).toBeInTheDocument();
    act(() => room.emit("mview", mview({ phase: "discuss", round: 1 })));
    await waitFor(() => expect(screen.queryByRole("figure", { name: "서재 모습" })).toBeNull());
  });

  // 피그마 350:1702 조사 활동: 이번 라운드 마지막 행동과 결과만 (지난 것은 사건 파일 조사 기록)
  it("while judging it says so; then the last action shows its scene and the found clue in its original text", async () => {
    const searches = [
      { round: 1, locationId: "study", text: "카펫을 들춘다", narration: "먼지뿐이다.", clue: null },
      { round: 1, locationId: "study", text: "책상 서랍을 연다", narration: "서랍 안쪽에 접힌 종이가 있다.", clue: { id: "will", text: "고쳐 쓴 유언장 초안" } },
    ];
    const { room } = await open(
      mview(
        { phase: "investigate", round: 1, moved: ["h1"] },
        {
          move: "study",
          searching: "괘종시계를 본다",
          searches,
        },
      ),
    );
    const box = screen.getByRole("region", { name: "조사 활동" });
    expect(box).toHaveTextContent("괘종시계를 본다");
    expect(box).toHaveTextContent("살펴보는 중…");
    expect(within(box).getByRole("button", { name: "실행하기" })).toBeDisabled();
    // 판정을 기다리는 동안은 옮길 수 없다
    expect(screen.getByRole("button", { name: "다른 장소로" })).toBeDisabled();
    act(() => room.emit("mview", mview({ phase: "investigate", round: 1, moved: ["h1"] }, { move: "study", searches })));
    const after = screen.getByRole("region", { name: "조사 활동" });
    expect(after).toHaveTextContent("책상 서랍을 연다");
    expect(after).toHaveTextContent("서랍 안쪽에 접힌 종이가 있다.");
    expect(after).toHaveTextContent("고쳐 쓴 유언장 초안");
    expect(after).not.toHaveTextContent("먼지뿐이다.");
  });

  // [토론하기]: 모두 누르면 시간 전에 토론으로 (사용자 2026-11-19, 전 [조사 마치기])
  it("[토론하기] shows after moving and sends ready; when pressed it can be undone", async () => {
    const { room, user } = await open(mview({ phase: "investigate", round: 1, moved: ["h1"] }, { move: "study" }));
    const box = screen.getByRole("region", { name: "조사 활동" });
    expect(within(box).getByRole("textbox", { name: "무엇을 할까요?" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "토론하기" }));
    expect(room.sentOf("ready")).toHaveLength(1);
    act(() => room.emit("mview", mview({ phase: "investigate", round: 1, moved: ["h1"], ready: ["h1"] }, { move: "study" })));
    expect(screen.getByText("다른 사람이 [토론하기]를 누르길 기다리는 중이에요…")).toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: "무엇을 할까요?" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "취소" }));
    expect(room.sentOf("unready")).toHaveLength(1);
  });

  it("no [토론하기] before moving", async () => {
    await open(mview({ phase: "investigate", round: 1, moved: ["ai1"] }));
    expect(screen.queryByRole("button", { name: "토론하기" })).toBeNull();
  });

  // 조사 중에는 장소를 자유롭게 옮긴다 (사용자 2026-11-19)
  it("[다른 장소로] opens the map again; picking another place sends move, [돌아가기] closes it", async () => {
    const { room, user } = await open(mview({ phase: "investigate", round: 1, moved: ["h1"] }, { move: "study" }));
    await user.click(screen.getByRole("button", { name: "다른 장소로" }));
    const map = screen.getByRole("group", { name: "저택 지도" });
    expect(screen.queryByRole("region", { name: "조사 활동" })).toBeNull();
    await user.click(within(map).getByRole("button", { name: "정원" }));
    await user.click(screen.getByRole("button", { name: "정원으로 가기" }));
    expect(room.sentOf("move")[0]!.payload).toEqual({ locationId: "garden" });
    await user.click(screen.getByRole("button", { name: "돌아가기" }));
    expect(screen.queryByRole("group", { name: "저택 지도" })).toBeNull();
    expect(screen.getByRole("region", { name: "조사 활동" })).toBeInTheDocument();
  });

  it("there is no hide box any more, even for the culprit", async () => {
    await open(mview({ phase: "investigate", round: 1, moved: ["h1"] }, { culprit: true, move: "study" }));
    expect(screen.queryByRole("region", { name: "흔적 지우기" })).toBeNull();
  });
});

describe("MM_PLAY_01 investigate: place chat (사용자 2026-10-23)", () => {
  // 고르기 전 읽기 전용 대화 칸은 없앴다 (사용자 2026-10-23 "이거 빼.")
  it("before picking a place there is no chat at all; it appears once I move", async () => {
    const msgs = { messages: [{ round: 0, playerId: "ai1", text: "저는 집사예요." }] };
    const { room } = await open(mview({ phase: "investigate", round: 1, ...msgs }));
    expect(screen.queryByRole("region", { name: "대화" })).toBeNull();
    expect(screen.queryByText("저는 집사예요.")).toBeNull();
    expect(screen.queryByText(/장소를 고르면 거기 있는 사람과 이야기할 수 있어요/)).toBeNull();
    expect(screen.getByRole("group", { name: "저택 지도" })).toBeInTheDocument();
    act(() => room.emit("mview", mview({ phase: "investigate", round: 1, moved: ["h1"], ...msgs }, { move: "study" })));
    const chat = await screen.findByRole("region", { name: "대화" });
    expect(within(chat).getByRole("textbox", { name: "메시지" })).toBeInTheDocument();
  });

  it("spectators see no chat during investigate (they never move)", async () => {
    await open(mview({ viewerId: null, you: null, phase: "investigate", round: 1 }), { spectator: true });
    expect(screen.queryByRole("region", { name: "대화" })).toBeNull();
  });

  it("at a place I talk with the people there; place lines are marked with the place", async () => {
    const { room, user } = await open(
      mview({ phase: "investigate", round: 1, moved: ["h1"], messages: [{ round: 1, playerId: "ai1", text: "찻잔 봤어요?", locationId: "study" }] }, { move: "study" }),
    );
    // 피그마 350:1702: "서재 채팅 · 같은 장소 사람에게만 들려요", 줄마다 "이름 · 배역"
    const chat = screen.getByRole("region", { name: "대화" });
    expect(chat).toHaveTextContent("서재 채팅");
    expect(within(chat).getByText("찻잔 봤어요?").closest("li")).toHaveTextContent("안개 · 집사");
    // 안내 문구는 없앰, 장소 꼬리표만 (사용자 2026-10-23 "창고에 있는 사람에게만 보여요. 이 문구 지워")
    expect(within(chat).queryByText(/있는 사람에게만 보여요/)).toBeNull();
    await user.type(within(chat).getByRole("textbox", { name: "메시지" }), "아직이요");
    await user.click(within(chat).getByRole("button", { name: "보내기" }));
    expect(room.sentOf("speak").at(-1)!.payload).toEqual({ text: "아직이요" });
  });
});

describe("MM_PLAY_01 discuss", () => {
  it("chat is shown and sends speak; [조사하기] marks ready", async () => {
    const { room, user } = await open(
      mview(
        {
          phase: "discuss",
          round: 1,
          revealed: [{ id: "mud", text: "흙 발자국", by: "ai1" }],
          messages: [{ round: 1, playerId: "ai2", text: "저는 정원에 있었어요." }],
        },
        { clues: [{ id: "will", text: "고친 유언장", round: 1, locationId: "study", revealed: false }], seen: [{ round: 1, locationId: "study", with: ["ai1"] }] },
      ),
    );
    // 말풍선과 [기록] 둘 다에 있다
    expect(screen.getAllByText("저는 정원에 있었어요.").length).toBeGreaterThan(0);
    await user.type(screen.getByRole("textbox", { name: "메시지" }), "저는 서재에 갔어요{Enter}");
    expect(room.sentOf("speak")[0]!.payload).toEqual({ text: "저는 서재에 갔어요" });
    // 마지막이 아닌 토론은 모두 [조사하기]를 누르면 넘어간다 (사용자 2026-11-19)
    await user.click(screen.getByRole("button", { name: "조사하기" }));
    expect(room.sentOf("ready")).toHaveLength(1);
  });

  it("last round: the host picks [다음 라운드] or [결론 내리기]; no [조사하기]", async () => {
    const { room, user } = await open(mview({ phase: "discuss", round: 2, lastRound: true, canAddRound: true }));
    expect(screen.queryByRole("button", { name: "조사하기" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "다음 라운드" }));
    expect(room.sentOf("addRound")).toHaveLength(1);
    await user.click(screen.getByRole("button", { name: "결론 내리기" }));
    expect(room.sentOf("conclude")).toHaveLength(1);
  });

  it("last round at the max: only [결론 내리기]", async () => {
    await open(mview({ phase: "discuss", round: 3, lastRound: true, canAddRound: false }));
    expect(screen.queryByRole("button", { name: "다음 라운드" })).toBeNull();
    expect(screen.getByRole("button", { name: "결론 내리기" })).toBeInTheDocument();
  });

  it("last round, not the host: waits for the host", async () => {
    const { room } = await open(mview({ phase: "discuss", round: 2, lastRound: true, canAddRound: true }));
    act(() => room.setState({ hostId: "ai1" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "결론 내리기" })).toBeNull());
    // 피그마 691:7997 문구
    expect(screen.getByText("방장이 결론을 내리면 범인 지목으로 넘어가요.")).toBeInTheDocument();
  });

  // 토론은 피그마 장면 하나 (사용자 2026-11-25 "토론 헤더도 다르잖아"): 옛 머리줄·참가자 줄 없이 장면 머리와 사람 카드
  it("is one scene: scene HUD title, no old header or players row, people as cards around the table", async () => {
    await open(mview({ phase: "discuss", round: 2 }));
    expect(document.querySelector("header")).toBeNull();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("저택 살인사건 · 2라운드 토론");
    const people = screen.getByRole("list", { name: "참가자" });
    expect(within(people).getAllByRole("button", { name: /프로필 카드/ })).toHaveLength(4);
    expect(screen.getByRole("region", { name: "탁자" })).toBeInTheDocument();
  });

  it("[조사하기] puts ✓ under my name; pressing it again takes it back", async () => {
    const { room, user } = await open(mview({ phase: "discuss", round: 1, ready: ["h1", "ai2"] }));
    const people = screen.getByRole("list", { name: "참가자" });
    expect(within(people).getAllByText("✓ 조사하기")).toHaveLength(2);
    const btn = screen.getByRole("button", { name: "조사하기" });
    expect(btn).toHaveAttribute("aria-pressed", "true");
    await user.click(btn);
    expect(room.sentOf("unready")).toHaveLength(1);
  });

  it("the moderator pill says how this discussion ends (피그마 사회자 칸)", () => {
    expect(mysteryNarrate(mview({ phase: "investigate", round: 1 }), mview({ phase: "discuss", round: 1 }))).toEqual(["1라운드 토론이에요. 모두 [조사하기]를 누르면 2라운드 조사로 넘어가요."]);
    expect(mysteryNarrate(mview({ phase: "investigate", round: 2 }), mview({ phase: "discuss", round: 2, lastRound: true }))).toEqual(["2라운드 토론이에요. 마지막 토론이에요. 끝나면 범인을 지목해요."]);
  });
});

describe("MM_PLAY_01 opening: intro chat (소개 줄 수 제한 없음, 사용자 2026-11-25)", () => {
  it("I can keep writing; there is no line counter and the input stays open", async () => {
    const { room, user } = await open(mview({ phase: "opening" }));
    expect(screen.queryByText(/소개 \d\/2/)).toBeNull();
    await user.type(screen.getByRole("textbox", { name: "메시지" }), "저는 조카예요{Enter}");
    room.emit("mview", mview({ phase: "opening", messages: [{ round: 0, playerId: "h1", text: "a" }, { round: 0, playerId: "h1", text: "b" }, { round: 0, playerId: "h1", text: "c" }] }));
    await user.type(screen.getByRole("textbox", { name: "메시지" }), "하나 더{Enter}");
    expect(room.sentOf("speak").map((x) => x.payload)).toEqual([{ text: "저는 조카예요" }, { text: "하나 더" }]);
    expect(screen.queryByText(/소개를 다 했어요/)).toBeNull();
  });

  // 피그마 462:7624: 사람마다 카드·이름표, 마지막으로 한 말은 말풍선. 내 이름표는 "배역 · 나". 오른쪽 아래 내 파일철을 누르면 사건 파일
  it("shows each person's card with their last line as a bubble; my folder opens the case file", async () => {
    const { user } = await open(
      mview({ phase: "opening", messages: [{ round: 0, playerId: "ai1", text: "처음 말" }, { round: 0, playerId: "ai1", text: "집사 안개입니다." }] }),
    );
    const people = screen.getByRole("list", { name: "참가자" });
    expect(within(people).getAllByRole("listitem")).toHaveLength(4);
    expect(within(people).getByText("조카 · 나")).toBeInTheDocument();
    expect(within(people).getByText("집사 안개입니다.")).toBeInTheDocument();
    expect(within(people).queryByText("처음 말")).toBeNull();
    await user.click(screen.getByRole("button", { name: "사건 파일 열기" }));
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
  });

  it("a bubble closes 7 seconds after the line; a new line opens it again (사용자 2026-11-25)", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const { room } = await open(mview({ phase: "opening", messages: [{ round: 0, playerId: "ai1", text: "집사 안개입니다." }] }));
      const people = screen.getByRole("list", { name: "참가자" });
      expect(within(people).getByText("집사 안개입니다.")).toBeInTheDocument();
      act(() => vi.advanceTimersByTime(6900));
      expect(within(people).getByText("집사 안개입니다.")).toBeInTheDocument();
      act(() => vi.advanceTimersByTime(200));
      expect(within(people).queryByText("집사 안개입니다.")).toBeNull();
      act(() => room.emit("mview", mview({ phase: "opening", messages: [{ round: 0, playerId: "ai1", text: "집사 안개입니다." }, { round: 0, playerId: "ai1", text: "열쇠는 제가 가져요." }] })));
      expect(within(people).getByText("열쇠는 제가 가져요.")).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("the moderator says to press [다음으로] when done", async () => {
    await open(mview({ phase: "opening" }));
    expect(screen.getByText(/소개가 끝나면 \[다음으로\]를 눌러 주세요/)).toBeInTheDocument();
  });
});

describe("MM_PLAY_01 accuse", () => {
  // 버그 (사용자 2026-11-25 "범인 지목 팝업도 안떠"): 토론 화면이 길어 아래로 내려 [결론 내리기]를 누르면
  // 지목 칸이 화면 위쪽 밖에 생겨 안 보였다. 단계가 바뀌면 맨 위로 올린다
  it("when the phase changes the page goes back to the top so the accuse form is in view", async () => {
    const scroll = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    try {
      const { room } = await open(mview({ phase: "discuss", round: 2, lastRound: true }));
      scroll.mockClear();
      act(() => room.emit("mview", mview({ phase: "accuse", round: 2 })));
      expect(await screen.findByRole("button", { name: "지목하기" })).toBeInTheDocument();
      expect(scroll).toHaveBeenCalledWith(0, 0);
    } finally {
      scroll.mockRestore();
    }
  });

  it("pick a suspect (not me) and send it", async () => {
    const { room, user } = await open(mview({ phase: "accuse", round: 2 }, { accomplice: true }));
    const form = screen.getByRole("group", { name: "범인 지목" });
    expect(within(form).queryByRole("radio", { name: /민지/ })).toBeNull();
    await user.click(within(form).getByRole("radio", { name: /안개/ }));
    await user.click(screen.getByRole("button", { name: "지목하기" }));
    expect(room.sentOf("accuse")[0]!.payload).toEqual({ targetId: "ai1" });
  });

  // 지목 답 (사용자 2026-11-17 "범인 지목에서 동기, 수단, 수법에 대해 적어서 맞추도록")
  it("I also write motive, means and method; [지목하기] waits for all three", async () => {
    const { room, user } = await open(mview({ phase: "accuse", round: 2 }));
    await user.click(screen.getByRole("radio", { name: /안개/ }));
    expect(screen.getByRole("button", { name: "지목하기" })).toBeDisabled();
    await user.type(screen.getByLabelText("동기"), "횡령");
    await user.type(screen.getByLabelText("수단"), "수면제");
    expect(screen.getByRole("button", { name: "지목하기" })).toBeDisabled();
    await user.type(screen.getByLabelText("수법"), "차에 탔다");
    await user.click(screen.getByRole("button", { name: "지목하기" }));
    expect(room.sentOf("accuse")[0]!.payload).toEqual({ targetId: "ai1", answer: { motive: "횡령", means: "수면제", method: "차에 탔다" } });
  });

  it("the culprit side and the re-vote only pick a suspect, no answer boxes", async () => {
    const { room, user } = await open(mview({ phase: "accuse", round: 2 }, { culprit: true }));
    expect(screen.queryByLabelText("동기")).toBeNull();
    await user.click(screen.getByRole("radio", { name: /안개/ }));
    await user.click(screen.getByRole("button", { name: "지목하기" }));
    expect(room.sentOf("accuse")[0]!.payload).toEqual({ targetId: "ai1" });
  });

  // 피그마 458:4653 (사용자 2026-11-25 "범인 지목 팝업도 안떠 지금"): 탁자 장면 위 지목서 종이, 옛 머리줄 없음
  it("is a paper on the table scene: scene HUD, the picked card gets the 지목 stamp, answer boxes count n/100", async () => {
    const { user } = await open(mview({ phase: "accuse", round: 2 }));
    expect(document.querySelector("header")).toBeNull();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("저택 살인사건 · 범인 지목");
    const paper = screen.getByRole("form", { name: "범인 지목" });
    expect(within(paper).getByText("ACCUSATION")).toBeInTheDocument();
    expect(within(paper).queryByText("지목")).toBeNull();
    await user.click(within(paper).getByRole("radio", { name: /이끼/ }));
    expect(within(paper).getByText("지목")).toBeInTheDocument();
    await user.type(within(paper).getByLabelText("수단"), "가위");
    expect(within(paper).getByText("2/100")).toBeInTheDocument();
    // 탁자 장면의 채팅 칸은 그대로
    expect(screen.getByRole("textbox", { name: "메시지" })).toBeInTheDocument();
  });

  // 피그마 693:407: 낸 뒤에는 잠기고 [고치기]로 다시 고쳐 낸다
  it("after sending, the paper locks with [고치기]; editing and sending again works", async () => {
    const voted = mview({ phase: "accuse", round: 2 }, { vote: { targetId: "ai2" }, answer: { motive: "쫓겨나서", means: "가위", method: "밀쳤다", marks: null } });
    const { room, user } = await open(voted);
    const paper = screen.getByRole("form", { name: "범인 지목" });
    expect(within(paper).getByText("이끼 님을 지목했어요. 다른 사람을 기다리는 중이에요.")).toBeInTheDocument();
    expect(within(paper).getByLabelText("동기")).toHaveAttribute("readonly");
    expect(within(paper).getByRole("radio", { name: /이끼/ })).toBeDisabled();
    await user.click(within(paper).getByRole("button", { name: "고치기" }));
    await user.click(within(paper).getByRole("radio", { name: /안개/ }));
    await user.click(within(paper).getByRole("button", { name: "지목하기" }));
    expect(room.sentOf("accuse")[0]!.payload).toEqual({ targetId: "ai1", answer: { motive: "쫓겨나서", means: "가위", method: "밀쳤다" } });
  });
});

describe("MM_PLAY_01 ending", () => {

  it("shows who won, the truth, every clue and the score table", async () => {
    const { user } = await open(ended);
    await user.click(screen.getByRole("button", { name: "모두 보기" }));
    expect(screen.getByRole("heading", { level: 2, name: "범인을 잡았어요" })).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "수단" })).getByText("수면제")).toBeInTheDocument();
    expect(screen.getByText("범인은 집사였다.")).toBeInTheDocument();
    expect(screen.getByText(/범인: 안개 · 집사/)).toBeInTheDocument();
    expect(screen.getByText("수면제를 탄 차")).toBeInTheDocument();
    const clues = screen.getByRole("region", { name: "모든 단서" });
    expect(within(clues).getByText("빈 수면제 통").closest("li")).not.toHaveTextContent("숨겨짐");
    const table = screen.getByRole("table", { name: "점수" });
    const rows = within(table).getAllByRole("row");
    expect(rows[1]).toHaveTextContent("1등");
    expect(rows[1]).toHaveTextContent("민지");
    expect(rows[1]).toHaveTextContent("+124 EXP");
    expect(screen.getByText("은식기를 팔았다.")).toBeInTheDocument();
  });

  it("adds my EXP once when I see the game end", async () => {
    window.localStorage.setItem(EXP_KEY, "10");
    const { room } = await open(mview({ phase: "accuse", round: 2 }));
    // 지목 답 채점 전엔 더하지 않는다 (v2.74)
    room.emit("mview", { ...ended, result: { ...ended.result!, graded: false } });
    expect(window.localStorage.getItem(EXP_KEY)).toBe("10");
    room.emit("mview", ended);
    expect(window.localStorage.getItem(EXP_KEY)).toBe("134");
    room.emit("mview", ended);
    expect(window.localStorage.getItem(EXP_KEY)).toBe("134");
  });
});

describe("atmosphere and help (사용자 2026-10-20)", () => {
  it("role screen: sample lines, questions to ask, and a folding rules guide", async () => {
    await open(mview());
    const mine = screen.getByRole("region", { name: "당신의 배역" });
    expect(within(mine).getByText("저는 침실에 있었어요.")).toBeInTheDocument();
    expect(within(mine).getByText("집사님, 차는 몇 시에 가져갔죠?")).toBeInTheDocument();
    expect(screen.getByText("머더 미스터리는 이렇게 해요")).toBeInTheDocument();
  });

  it("the culprit gets a cover story", async () => {
    await open(mview({}, { culprit: true, case: { motive: "m", weapon: "w", method: "x", timeline: [], cover: ["창고에 있었다고 말한다."] } }));
    expect(within(screen.getByRole("region", { name: "당신의 배역" })).getByText("창고에 있었다고 말한다.")).toBeInTheDocument();
  });

  it("the header (i) opens the rules during play", async () => {
    const { user } = await open(mview({ phase: "discuss", round: 1 }));
    await user.click(screen.getByRole("button", { name: "규칙 보기" }));
    expect(screen.getByRole("dialog", { name: "게임 규칙" })).toHaveTextContent("범인");
  });

  // 피그마 536:6515 (사용자 2026-11-25 "피그마랑 똑같이"): 다닌 장소마다 한 곳씩 — 장소 사진·마주친 사람·그곳 단서, 아래 다닌 순서와 찾은 수
  it("after an investigation, the result shows each place I visited in order with what I found there", async () => {
    const { room, user } = await open(mview({ phase: "investigate", round: 1 }, { move: "study" }));
    room.emit(
      "mview",
      mview(
        { phase: "discuss", round: 1 },
        {
          clues: [
            { id: "a", text: "흙 발자국", round: 1, locationId: "study", revealed: false },
            { id: "b", text: "쓴 찻잔", round: 1, locationId: "study", revealed: false },
          ],
          seen: [
            { round: 1, locationId: "study", with: ["ai1"] },
            { round: 1, locationId: "garden", with: [] },
          ],
        },
      ),
    );
    const dlg = await screen.findByRole("dialog", { name: "1라운드 조사 결과" });
    expect(dlg).toHaveTextContent("서재 · 마주친 사람: 안개");
    const found = within(dlg).getByRole("list", { name: "찾은 단서" });
    expect(within(found).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      expect.stringContaining("흙 발자국"),
      expect.stringContaining("쓴 찻잔"),
    ]);
    const visited = within(dlg).getByRole("list", { name: "다닌 순서" });
    expect(within(visited).getAllByRole("button").map((b) => b.getAttribute("aria-label"))).toEqual(["서재, 찾은 단서 2개", "정원, 찾은 단서 0개"]);
    await user.click(within(dlg).getByRole("button", { name: "다음 장소" }));
    expect(dlg).toHaveTextContent("정원 · 아무도 마주치지 않았어요.");
    expect(dlg).toHaveTextContent("아무것도 찾지 못했어요.");
    expect(within(dlg).queryByText("흙 발자국")).toBeNull();
    // 띠에서 눌러 되돌아갈 수 있다
    await user.click(within(visited).getByRole("button", { name: "서재, 찾은 단서 2개" }));
    expect(within(dlg).getByText("흙 발자국")).toBeInTheDocument();
    await user.click(within(visited).getByRole("button", { name: "정원, 찾은 단서 0개" }));
    await user.click(within(dlg).getByRole("button", { name: "닫기" }));
    expect(screen.queryByRole("dialog", { name: "1라운드 조사 결과" })).toBeNull();
  });

  it("the result window closes with Esc", async () => {
    const { room, user } = await open(mview({ phase: "investigate", round: 1 }, { move: "garden" }));
    room.emit("mview", mview({ phase: "discuss", round: 1 }, { seen: [{ round: 1, locationId: "garden", with: [] }] }));
    await screen.findByRole("dialog", { name: "1라운드 조사 결과" });
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog", { name: "1라운드 조사 결과" })).toBeNull();
  });

  it("nothing found says so", async () => {
    const { room } = await open(mview({ phase: "investigate", round: 1 }, { move: "garden" }));
    room.emit("mview", mview({ phase: "discuss", round: 1 }, { seen: [{ round: 1, locationId: "garden", with: [] }] }));
    expect(await screen.findByRole("dialog", { name: "1라운드 조사 결과" })).toHaveTextContent("아무것도 찾지 못했어요");
  });

  // 내 답 ↔ 진상 대조 (사용자 2026-11-17)
  it("under motive, means and method it shows my answer and whether it was right; before grading it says so", async () => {
    const mine = { motive: "들킬까 봐", means: "독", method: "차에 탔다" };
    const graded = { ...ended, you: { ...ended.you!, answer: { ...mine, marks: { motive: true, means: false, method: true } } } };
    const { user, room } = await open({ ...graded, result: { ...graded.result!, graded: false }, you: { ...graded.you!, answer: { ...mine, marks: null } } });
    await user.click(screen.getByRole("button", { name: "모두 보기" }));
    const motive = screen.getByRole("region", { name: "동기" });
    expect(motive).toHaveTextContent("내 답들킬까 봐");
    expect(motive).toHaveTextContent("채점 중이에요");
    expect(screen.getByText(/지목 답을 채점하는 중이에요/)).toBeInTheDocument();
    room.emit("mview", graded);
    expect(await within(screen.getByRole("region", { name: "동기" })).findByText("맞음")).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "수단" })).getByText("틀림")).toBeInTheDocument();
    expect(screen.queryByText(/지목 답을 채점하는 중이에요/)).toBeNull();
  });

  it("the ending is revealed step by step", async () => {
    const { user } = await open(ended);
    expect(screen.getByText(/범인: 안개 · 집사/)).toBeInTheDocument();
    expect(screen.queryByText("횡령이 들킬까 봐")).toBeNull();
    await user.click(screen.getByRole("button", { name: "다음" }));
    expect(screen.getByText("횡령이 들킬까 봐")).toBeInTheDocument();
    expect(screen.queryByRole("table", { name: "점수" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "모두 보기" }));
    expect(screen.getByRole("table", { name: "점수" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "다음" })).toBeNull();
  });
});

describe("MM_PLAY_01 case file (사용자 2026-10-23, 피그마 파일철 펼침 2026-11-24)", () => {
  const culprit = { culprit: true, case: { motive: "유산이 줄어서", weapon: "촛대", method: "서재에서 다투다 내려쳤다", timeline: ["22:00 서재에서 다툼"], cover: ["창고에 있었다고 말한다."] } };
  const twoClues = {
    clues: [
      { id: "will", text: "고친 유언장", round: 1, locationId: "study", revealed: false },
      { id: "cup", text: "쓴 찻잔", round: 1, locationId: "parlor", revealed: true },
    ],
    seen: [{ round: 1, locationId: "study", with: ["ai1"] }],
  };
  type User = ReturnType<typeof userEvent.setup>;
  async function openFile(user: User) {
    // 조사 중에는 오른쪽 아래 파일철 [사건 파일 열기], 토론 중에는 참가자 줄 [사건 파일]
    await user.click(screen.getByRole("button", { name: /^사건 파일/ }));
    const dlg = screen.getByRole("dialog", { name: "사건 파일" });
    const panel = () => within(dlg).getByRole("tabpanel");
    return { dlg, page: () => within(panel()).getByRole("article"), left: () => within(dlg).getByRole("article", { name: "캐릭터 정보" }) };
  }
  const tab = (dlg: HTMLElement, name: RegExp) => within(dlg).getByRole("tab", { name });
  const outside = (el: HTMLElement) => el.closest("[data-state]") as HTMLElement;

  it("the side column is gone: no role, no clue panel, no revealed panel", async () => {
    await open(mview({ phase: "discuss", round: 1 }, twoClues));
    expect(screen.queryByRole("region", { name: "내 배역" })).toBeNull();
    expect(screen.queryByRole("region", { name: "내 단서" })).toBeNull();
    expect(screen.queryByRole("region", { name: "공개된 단서" })).toBeNull();
    expect(screen.queryByText("도박 빚이 크다.")).toBeNull();
    expect(screen.queryByText("고친 유언장")).toBeNull();
    expect(document.querySelector("aside")).toBeNull();
  });

  it("[사건 파일] sits at the right end of the players row; [공개된 단서] is gone (사용자 2026-11-24)", async () => {
    await open({ ...ended, revealed: [{ id: "mud", text: "흙 발자국", by: "ai1" }] });
    const caseBtn = screen.getByRole("button", { name: "사건 파일" });
    expect(caseBtn.closest("header")).toBeNull();
    expect(screen.queryByRole("button", { name: /공개된 단서/ })).toBeNull();
    const row = screen.getByRole("list", { name: "참가자" }).parentElement!;
    expect(row).toHaveClass("playersRow");
    const actions = row.lastElementChild as HTMLElement;
    expect(actions).toHaveClass("rowActions");
    expect(Array.from(actions.children)).toEqual([caseBtn]);
  });

  // 피그마 파일철 펼침: 왼쪽 면 = 늘 캐릭터 정보, 오른쪽 면 = 세로 탭 셋 (사용자 2026-11-24 "파일철 피그마랑 똑같이")
  it("an open book: the left page is always 캐릭터 정보, the right page follows three vertical tabs; no page flipping, no [닫기]", async () => {
    const { user } = await open(mview({ phase: "discuss", round: 1 }, twoClues));
    const { dlg, page, left } = await openFile(user);
    expect(within(dlg).getByRole("tablist")).toHaveAttribute("aria-orientation", "vertical");
    expect(within(dlg).getAllByRole("tab").map((t) => t.textContent)).toEqual(["사건 개요", "조사 기록", "캐릭터 정보"]);
    expect(tab(dlg, /사건 개요/)).toHaveAttribute("aria-selected", "true");
    expect(within(dlg).getByRole("tabpanel")).toHaveAttribute("aria-labelledby", "casefile-tab-story");
    // 고른 탭에 맞는 뒤판 그림 (고른 탭이 붙어 있는 피그마 그림)
    expect(dlg.querySelector("img[src='/mystery/folder-right-story.webp']")).not.toBeNull();
    expect(left()).toHaveTextContent("CHARACTER");
    expect(left()).toHaveTextContent("PROFILE");
    expect(left()).toHaveTextContent("조카");
    expect(left()).toHaveTextContent("어제 도착했다.");
    expect(left()).toHaveTextContent("유산");
    expect(page()).toHaveAccessibleName("사건 개요");
    expect(page()).toHaveTextContent("CASE FILE");
    expect(page()).toHaveTextContent("회장이 서재에서 쓰러졌다.");
    // 단서는 사건 파일에 없다
    expect(dlg).not.toHaveTextContent("고친 유언장");
    expect(within(dlg).queryByRole("tab", { name: /단서/ })).toBeNull();
    expect(within(dlg).queryByRole("button", { name: "닫기" })).toBeNull();
    expect(within(dlg).queryByRole("button", { name: "다음 장" })).toBeNull();
    expect(within(dlg).queryByRole("button", { name: "이전 장" })).toBeNull();
    await user.click(tab(dlg, /캐릭터 정보/));
    expect(dlg.querySelector("img[src='/mystery/folder-right-char.webp']")).not.toBeNull();
    // 왼쪽 면은 그대로
    expect(left()).toHaveTextContent("PROFILE");
    await user.click(outside(dlg));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "사건 파일" })).toBeNull());
  });

  it("the left page lists goals with done ones ticked", async () => {
    const { user } = await open(mview({ phase: "discuss", round: 1 }, { goals: [{ id: "will", text: "유언장 초안을 손에 넣는다", done: true }] }));
    const { left } = await openFile(user);
    const goals = within(left()).getByRole("region", { name: "목표" });
    expect(goals).toHaveTextContent("유언장 초안을 손에 넣는다");
    expect(goals).toHaveTextContent("달성");
  });

  it("캐릭터 정보 tab: alibi lines, secret, things to ask (피그마 CHARACTER · ALIBI)", async () => {
    const { user } = await open(mview({ phase: "discuss", round: 1 }));
    const { dlg, page } = await openFile(user);
    await user.click(tab(dlg, /캐릭터 정보/));
    expect(within(dlg).getByRole("tabpanel")).toHaveAttribute("aria-labelledby", "casefile-tab-char");
    expect(page()).toHaveAccessibleName("알리바이와 비밀");
    expect(page()).toHaveTextContent("ALIBI");
    expect(within(page()).getByRole("region", { name: "알리바이 · 남에게 하는 말" })).toHaveTextContent("“저는 침실에 있었어요.”");
    expect(within(page()).getByRole("region", { name: "비밀 · 들키면 안 된다" })).toHaveTextContent("도박 빚이 크다.");
    expect(within(page()).getByRole("region", { name: "물어볼 것" })).toHaveTextContent("집사님, 차는 몇 시에 가져갔죠?");
    // 범인이 아니면 이번 사건·타임라인이 없다
    expect(dlg).not.toHaveTextContent("이번 사건");
    expect(dlg).not.toHaveTextContent("범행 도구");
    expect(dlg).not.toHaveTextContent("타임라인");
  });

  it("↑/↓ (and ←/→) on a focused tab switch tabs", async () => {
    const { user } = await open(mview({ phase: "discuss", round: 1 }, twoClues));
    const { dlg, page } = await openFile(user);
    tab(dlg, /사건 개요/).focus();
    await user.keyboard("{ArrowDown}");
    expect(tab(dlg, /조사 기록/)).toHaveAttribute("aria-selected", "true");
    expect(tab(dlg, /조사 기록/)).toHaveFocus();
    expect(page()).toHaveAccessibleName("조사 기록");
    await user.keyboard("{ArrowRight}");
    expect(page()).toHaveAccessibleName("알리바이와 비밀");
    await user.keyboard("{ArrowUp}{ArrowLeft}");
    expect(page()).toHaveAccessibleName("사건 개요");
  });

  it("조사 기록 tab: per round place, who was there, and what I did (사용자 2026-10-23)", async () => {
    const seen = [
      { round: 1, locationId: "study", with: ["ai1"] },
      { round: 2, locationId: "garden", with: [] },
    ];
    const searches = [{ round: 1, locationId: "study", text: "책상 서랍을 열어 본다", narration: "접힌 종이가 있다.", clue: { id: "will", text: "고친 유언장" } }];
    const { user } = await open(mview({ phase: "discuss", round: 2 }, { seen, searches }));
    const { dlg, page } = await openFile(user);
    await user.click(tab(dlg, /조사 기록/));
    expect(page()).toHaveAccessibleName("조사 기록");
    expect(page()).toHaveTextContent("LOG");
    const rows = within(page()).getAllByRole("listitem");
    expect(rows[0]).toHaveTextContent("1라운드서재안개(집사)와 함께");
    expect(rows[0]).toHaveTextContent("› 책상 서랍을 열어 본다접힌 종이가 있다.단서 발견 · 고친 유언장");
    expect(rows[1]).toHaveTextContent("2라운드정원아무도 없었어요");
  });

  it("조사 기록 is empty before the first visit", async () => {
    const { user } = await open(mview({ phase: "investigate", round: 1 }));
    const { dlg, page } = await openFile(user);
    await user.click(tab(dlg, /조사 기록/));
    expect(page()).toHaveTextContent("아직 조사 기록이 없어요.");
  });

  // 캐릭터 카드를 누르면 크게 (전 사원증 확대, 사용자 2026-10-23 "사원증도 클릭하면 팝업으로 확대해서 볼 수 있어")
  it("the character card zooms; Esc/outside close the zoom only", async () => {
    const { user } = await open(mview({ phase: "discuss", round: 1 }));
    const { left } = await openFile(user);
    const card = within(left()).getByRole("button", { name: "캐릭터 카드 크게 보기" });
    expect(card).toHaveTextContent(/민지/);
    expect(card).toHaveTextContent("조카");
    await user.click(card);
    const zoom = screen.getByRole("dialog", { name: "캐릭터 카드" });
    expect(zoom).toHaveTextContent(/민지/);
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "캐릭터 카드" })).toBeNull());
    expect(screen.getByRole("dialog", { name: "사건 파일" })).toBeInTheDocument();
    await user.click(within(left()).getByRole("button", { name: "캐릭터 카드 크게 보기" }));
    await user.click(outside(screen.getByRole("dialog", { name: "캐릭터 카드" })));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "캐릭터 카드" })).toBeNull());
    expect(screen.getByRole("dialog", { name: "사건 파일" })).toBeInTheDocument();
  });

  it("the map photo is under the story (피그마 저택 평면도 사진); clicking it opens a zoomed, display-only map", async () => {
    const { room, user } = await open(mview({ phase: "investigate", round: 1 }, { move: "study", seen: [{ round: 1, locationId: "study", with: ["ai1"] }] }));
    const { page } = await openFile(user);
    expect(page()).toHaveAccessibleName("사건 개요");
    const panel = page().parentElement!;
    const mapBtn = within(panel).getByRole("button", { name: "지도 크게 보기" });
    expect(mapBtn.querySelector("img[src='/mystery/folder-map.webp']")).not.toBeNull();
    expect(mapBtn).toHaveTextContent("저택 지도 · 서재");
    await user.click(mapBtn);
    const zoom = screen.getByRole("dialog", { name: "지도" });
    const big = within(zoom).getByRole("group", { name: "저택 지도" });
    expect(within(big).queryAllByRole("button")).toHaveLength(0);
    expect(within(big).getByText("서재")).toHaveAttribute("data-here");
    await user.click(within(big).getByText("정원"));
    expect(room.sentOf("move")).toHaveLength(0);
  });

  it("outside click on the zoomed map closes only the zoom; a second outside click closes the case file", async () => {
    const { user } = await open(mview({ phase: "discuss", round: 1 }));
    const { dlg, page } = await openFile(user);
    await user.click(within(page().parentElement!).getByRole("button", { name: "지도 크게 보기" }));
    const zoom = screen.getByRole("dialog", { name: "지도" });
    await user.click(outside(zoom));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "지도" })).toBeNull());
    expect(screen.getByRole("dialog", { name: "사건 파일" })).toBeInTheDocument();
    await user.click(outside(dlg));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "사건 파일" })).toBeNull());
  });

  it("Esc likewise: first the zoom, then the case file", async () => {
    const { user } = await open(mview({ phase: "discuss", round: 1 }));
    const { page } = await openFile(user);
    await user.click(within(page().parentElement!).getByRole("button", { name: "지도 크게 보기" }));
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "지도" })).toBeNull());
    expect(screen.getByRole("dialog", { name: "사건 파일" })).toBeInTheDocument();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "사건 파일" })).toBeNull());
  });

  it("empty sections are skipped", async () => {
    const { user } = await open(mview({ phase: "discuss", round: 1 }, { goals: [], talk: [], ask: [] }));
    const { dlg, page, left } = await openFile(user);
    expect(within(left()).queryByRole("region", { name: "목표" })).toBeNull();
    await user.click(tab(dlg, /캐릭터 정보/));
    expect(within(page()).queryByRole("region", { name: "알리바이 · 남에게 하는 말" })).toBeNull();
    expect(within(page()).queryByRole("region", { name: "물어볼 것" })).toBeNull();
    expect(within(page()).getByRole("region", { name: "비밀 · 들키면 안 된다" })).toBeInTheDocument();
  });

  it("the culprit's 캐릭터 정보 page adds the timeline and the case (동기 → 범행 도구 → 수법)", async () => {
    const { user } = await open(mview({ phase: "discuss", round: 1 }, culprit));
    const { dlg, page } = await openFile(user);
    await user.click(tab(dlg, /캐릭터 정보/));
    const timeline = within(page()).getByRole("region", { name: "그날 밤 · 내 타임라인" });
    expect(timeline).toHaveTextContent("22:00서재에서 다툼");
    const kase = within(page()).getByRole("region", { name: "이번 사건 · 당신이 범인이에요" });
    expect(kase).toHaveTextContent("유산이 줄어서");
    // 동기 → 범행 도구 → 수법 (사용자 2026-10-23)
    expect(within(kase).getAllByRole("term").map((t) => t.textContent)).toEqual(["동기", "범행 도구", "수법"]);
    expect(kase).toHaveTextContent("촛대");
    expect(kase).toHaveTextContent("창고에 있었다고 말한다.");
  });
});

describe("MM_PLAY_01 spectator", () => {
  it("shows public info only: no role panel, no chat box", async () => {
    await open(mview({ viewerId: null, you: null, phase: "discuss", round: 1 }), { spectator: true });
    expect(screen.queryByRole("button", { name: "사건 파일" })).toBeNull();
    expect(screen.queryByRole("region", { name: "내 단서" })).toBeNull();
    expect(screen.queryByRole("textbox", { name: "메시지" })).toBeNull();
    expect(screen.getByText("관전 중")).toBeInTheDocument();
    // [공개된 단서]도 없다 (사용자 2026-11-24)
    expect(screen.queryByRole("button", { name: /공개된 단서/ })).toBeNull();
  });
});

// 머피아(범인 쪽 살인)는 없앴다 (사용자 2026-11-17 "범인이 유저를 죽이지는 못하게 하자"). 단서 숨기기도 없앴다 (2026-11-19)
describe("머더 미스터리 방 (머피아 없앰)", () => {
  it("lobby settings line has no 머피아", async () => {
    seedProfile();
    const room = new FakeRoom({ kind: "mystery", story: "저택 살인사건", minPlayers: 5, maxPlayers: 5, capacity: 5, seats: [seat("h1", "민지")] });
    const session = new RoomSession();
    await session.adopt(room);
    room.emit("you", { seatId: "h1" });
    renderApp("/r/ABCD", session);
    expect(await screen.findByText(/스토리 · 저택 살인사건 · 인원 5/)).toBeInTheDocument();
    expect(screen.queryByText(/머피아/)).toBeNull();
  });

  // 머더 미스터리도 AI 를 넣을 수 있다 (사용자 2026-10-23 "머더 미스터리에 ai 넣을 수 있게 해봐")
  // 사람만 하는 정식 이야기에서는 서버가 aiAllowed=false 를 준다 (사용자 2026-12-08). 테스트 이야기만 AI 를 연다
  it("the host can add AI to a mystery room's empty seats when the server allows it (test story)", async () => {
    seedProfile();
    const room = new FakeRoom({ kind: "mystery", story: "저택 살인사건", minPlayers: 5, maxPlayers: 5, capacity: 5, aiAllowed: true, seats: [seat("h1", "민지")] });
    const session = new RoomSession();
    await session.adopt(room);
    room.emit("you", { seatId: "h1" });
    renderApp("/r/ABCD", session);
    const [first] = await screen.findAllByRole("button", { name: "빈자리 채우기" });
    const user = userEvent.setup();
    await user.click(first!);
    await user.click(within(await screen.findByRole("dialog", { name: "빈자리 채우기" })).getByRole("button", { name: /AI 넣기/ }));
    expect(room.sentOf("setAiSeats").at(-1)!.payload).toEqual({ count: 1 });
  });

  it("the culprit has no kill choice", async () => {
    await open(mview({ phase: "investigate", round: 1, moved: ["h1"] }, { culprit: true, move: "study" }));
    expect(screen.queryByRole("button", { name: "살인 시도" })).toBeNull();
    expect(screen.queryByRole("button", { name: "아무것도 안 함" })).toBeNull();
  });
});
