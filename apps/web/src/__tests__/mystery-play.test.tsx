import type { MysteryView } from "@mafia/engine";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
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
      introLeft: 0,
      clues: [],
      seen: [],
      here: [],
      searching: null,
      searches: [],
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
    const { room } = await open(mview());
    room.emit("mview", mview({ phase: "opening" }));
    const feed = await screen.findByRole("region", { name: "대화" });
    expect(within(feed).getByText(/한 사람씩 자기 배역을 소개해 주세요/).closest("li")).toHaveTextContent("사회자");
    expect(within(feed).getByText("회장이 서재에서 쓰러졌다.")).toBeInTheDocument();
    // 안내 문구는 채팅창 밖에 따로 두지 않는다
    expect(screen.getAllByText(/한 사람씩 자기 배역을 소개해 주세요/)).toHaveLength(1);
    room.emit("mview", mview({ phase: "opening", messages: [{ round: 0, playerId: "ai1", text: "저는 집사예요." }] }));
    room.emit("mview", mview({ phase: "investigate", round: 1, messages: [{ round: 0, playerId: "ai1", text: "저는 집사예요." }] }));
    room.emit("mview", mview({ phase: "discuss", round: 1, messages: [{ round: 0, playerId: "ai1", text: "저는 집사예요." }] }));
    const lines = within(await screen.findByRole("region", { name: "대화" })).getAllByRole("listitem").map((li) => li.textContent);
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
    const line = within(chat).getByText("정원으로 이동했어요. 같은 장소에 있는 사람과만 이야기할 수 있습니다.");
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
    expect(mysteryNarrate(null, mview({ phase: "investigate", round: 1 }, { move: "parlor" }))).toEqual(["응접실로 이동했어요. 같은 장소에 있는 사람과만 이야기할 수 있습니다."]);
    expect(mysteryNarrate(null, mview({ phase: "investigate", round: 1 }))).toEqual([]);
  });
});

describe("MM_PLAY_01 story, map and player cards on demand (사용자 2026-10-20)", () => {
  // 참가자는 사건 개요·지도를 사건 파일에서 보므로 머리줄 [사건 개요]·[지도]는 관전자에게만 (Claude 판단, 2026-10-23). [규칙]은 모두
  const watching = (over: Partial<MysteryView> = {}) => open(mview({ viewerId: null, you: null, phase: "discuss", round: 1, ...over }), { spectator: true });

  it("players have no header [사건 개요]/[지도] (they are in the case file); rules stay as (i)", async () => {
    await open(mview({ phase: "discuss", round: 1 }));
    const header = document.querySelector("header")!;
    expect(within(header).queryByRole("button", { name: "사건 개요" })).toBeNull();
    expect(within(header).queryByRole("button", { name: "지도" })).toBeNull();
    expect(within(header).getByRole("button", { name: "규칙 보기" })).toBeInTheDocument();
  });

  // 머리줄 규칙 = 제목 바로 오른쪽 (i), 남은 시간은 가운데 칸 (사용자 2026-10-23 "헤더의 규칙을 (i)로 바꾸고 저택 살인사건 · 3라운드 토론 바로 오른쪽에 둬. 타이머는 헤더의 한 가운데에 둬야함")
  it("header: title + (i) on the left (no [규칙] text button), the timer in the middle column, [나가기] right", async () => {
    await open(mview({ phase: "discuss", round: 3 }));
    const header = document.querySelector("header")!;
    expect(within(header).queryByRole("button", { name: "규칙" })).toBeNull();
    expect(within(header).queryByText("규칙")).toBeNull();
    const info = within(header).getByRole("button", { name: "규칙 보기" });
    const title = within(header).getByRole("heading", { level: 1 });
    expect(title).toHaveTextContent("저택 살인사건 · 3라운드 토론");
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
    await open(mview({ phase: "discuss", round: 1 }), { seats: { ai1: { personaName: "에이다" } } });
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
    const room = screen.getByRole("figure", { name: "서재 모습" });
    expect(room).toHaveTextContent("서재");
    expect(room.querySelector("svg")!.getAttribute("viewBox")).toBe("30 30 320 220");
    expect(screen.getByText(/서재에 있어요/)).toHaveTextContent("함께 있는 사람: 안개");
    const box = screen.getByRole("region", { name: "조사 행동" });
    expect(box).not.toHaveTextContent("남은 행동");
    const run = within(box).getByRole("button", { name: "실행하기" });
    expect(run).toBeDisabled();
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

  it("two columns (room + action | place chat) only after moving in investigate", async () => {
    const { room } = await open(mview({ phase: "investigate", round: 1 }));
    const cols = () => document.querySelector(".roomCols");
    expect(cols()).toBeNull();
    expect(screen.getByRole("group", { name: "저택 지도" })).toBeInTheDocument();
    act(() => room.emit("mview", mview({ phase: "investigate", round: 1, moved: ["h1"] }, { move: "study" })));
    await waitFor(() => expect(cols()).not.toBeNull());
    const [left, right] = Array.from(cols()!.children);
    expect(within(left as HTMLElement).getByRole("figure", { name: "서재 모습" })).toBeInTheDocument();
    expect(within(left as HTMLElement).getByRole("region", { name: "조사 행동" })).toBeInTheDocument();
    const chat = within(right as HTMLElement).getByRole("region", { name: "대화" });
    expect(within(chat).getByRole("textbox", { name: "메시지" })).toBeInTheDocument();
    act(() => room.emit("mview", mview({ phase: "discuss", round: 1 })));
    await waitFor(() => expect(cols()).toBeNull());
  });

  it("while judging it says so; results show the scene and the found clue in its original text", async () => {
    await open(
      mview(
        { phase: "investigate", round: 1, moved: ["h1"] },
        {
          move: "study",
          searching: "괘종시계를 본다",
          searches: [
            { round: 1, locationId: "study", text: "책상 서랍을 연다", narration: "서랍 안쪽에 접힌 종이가 있다.", clue: { id: "will", text: "고쳐 쓴 유언장 초안" } },
            { round: 1, locationId: "study", text: "카펫을 들춘다", narration: "먼지뿐이다.", clue: null },
          ],
        },
      ),
    );
    const box = screen.getByRole("region", { name: "조사 행동" });
    expect(box).toHaveTextContent("살펴보는 중…");
    expect(within(box).getByRole("button", { name: "실행하기" })).toBeDisabled();
    // 판정을 기다리는 동안은 옮길 수 없다
    expect(within(box).getByRole("button", { name: "다른 장소로" })).toBeDisabled();
    const results = within(box).getByRole("list", { name: "이번 라운드 행동" });
    expect(results).toHaveTextContent("책상 서랍을 연다");
    expect(results).toHaveTextContent("서랍 안쪽에 접힌 종이가 있다.");
    expect(results).toHaveTextContent("고쳐 쓴 유언장 초안");
    expect(results).toHaveTextContent("먼지뿐이다.");
  });

  // [토론하기]: 모두 누르면 시간 전에 토론으로 (사용자 2026-11-19, 전 [조사 마치기])
  it("[토론하기] shows after moving and sends ready; when pressed it can be undone", async () => {
    const { room, user } = await open(mview({ phase: "investigate", round: 1, moved: ["h1"] }, { move: "study" }));
    const box = screen.getByRole("region", { name: "조사 행동" });
    expect(within(box).getByRole("textbox", { name: "무엇을 할까요?" })).toBeInTheDocument();
    await user.click(within(box).getByRole("button", { name: "토론하기" }));
    expect(room.sentOf("ready")).toHaveLength(1);
    act(() => room.emit("mview", mview({ phase: "investigate", round: 1, moved: ["h1"], ready: ["h1"] }, { move: "study" })));
    const after = screen.getByRole("region", { name: "조사 행동" });
    expect(within(after).getByText("다른 사람이 [토론하기]를 누르길 기다리는 중이에요…")).toBeInTheDocument();
    expect(within(after).queryByRole("textbox", { name: "무엇을 할까요?" })).toBeNull();
    // 참가자 줄 ✓ = [토론하기]를 누른 사람
    expect(screen.getByRole("button", { name: /민지 프로필 카드/ })).toHaveTextContent("완료");
    await user.click(within(after).getByRole("button", { name: "취소" }));
    expect(room.sentOf("unready")).toHaveLength(1);
  });

  it("no [토론하기] before moving; moving alone is not a ✓", async () => {
    await open(mview({ phase: "investigate", round: 1, moved: ["ai1"] }));
    expect(screen.queryByRole("button", { name: "토론하기" })).toBeNull();
    expect(screen.getByRole("button", { name: /안개 프로필 카드/ })).not.toHaveTextContent("완료");
  });

  // 조사 중에는 장소를 자유롭게 옮긴다 (사용자 2026-11-19)
  it("[다른 장소로] opens the map again; picking another place sends move, [돌아가기] closes it", async () => {
    const { room, user } = await open(mview({ phase: "investigate", round: 1, moved: ["h1"] }, { move: "study" }));
    await user.click(screen.getByRole("button", { name: "다른 장소로" }));
    const map = screen.getByRole("group", { name: "저택 지도" });
    expect(screen.queryByRole("region", { name: "조사 행동" })).toBeNull();
    // 지도가 폭을 다 쓰게 두 칸 배치를 끈다
    expect(document.querySelector(".roomCols")).toBeNull();
    expect(document.querySelector(".bodyWide")).toBeNull();
    await user.click(within(map).getByRole("button", { name: "정원" }));
    await user.click(screen.getByRole("button", { name: "정원으로 가기" }));
    expect(room.sentOf("move")[0]!.payload).toEqual({ locationId: "garden" });
    await user.click(screen.getByRole("button", { name: "돌아가기" }));
    expect(screen.queryByRole("group", { name: "저택 지도" })).toBeNull();
    expect(document.querySelector(".roomCols")).not.toBeNull();
    expect(screen.getByRole("region", { name: "조사 행동" })).toBeInTheDocument();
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
    const chat = screen.getByRole("region", { name: "대화" });
    expect(within(chat).getByText("찻잔 봤어요?").closest("li")).toHaveTextContent("서재");
    // 안내 문구는 없앰, 장소 꼬리표만 (사용자 2026-10-23 "창고에 있는 사람에게만 보여요. 이 문구 지워")
    expect(within(chat).queryByText(/있는 사람에게만 보여요/)).toBeNull();
    await user.type(within(chat).getByRole("textbox", { name: "메시지" }), "아직이요");
    await user.click(within(chat).getByRole("button", { name: "보내기" }));
    expect(room.sentOf("speak").at(-1)!.payload).toEqual({ text: "아직이요" });
  });
});

describe("MM_PLAY_01 discuss", () => {
  it("my clues can be revealed; revealed clues and chat are shown; chat sends speak", async () => {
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
    // 내 단서·공개는 사건 파일에서, 공개된 단서는 머리줄 창에서 (사용자 2026-10-23) — 자세한 건 아래 case file 테스트
    await user.click(screen.getByRole("button", { name: /^공개된 단서/ }));
    const pub = screen.getByRole("dialog", { name: "공개된 단서" });
    expect(within(pub).getByText("흙 발자국")).toBeInTheDocument();
    expect(within(pub).getByText(/안개/)).toBeInTheDocument();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "공개된 단서" })).toBeNull());
    expect(screen.getByText("저는 정원에 있었어요.")).toBeInTheDocument();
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
    expect(screen.getByText("방장이 다음 라운드로 갈지, 결론을 낼지 정해요.")).toBeInTheDocument();
  });
});

describe("MM_PLAY_01 opening: two intro lines each (사용자 2026-10-20)", () => {
  it("tells me how many lines are left and closes the input after two", async () => {
    const { room, user } = await open(mview({ phase: "opening" }, { introLeft: 2 }));
    expect(screen.getByText("소개 0/2")).toBeInTheDocument();
    await user.type(screen.getByRole("textbox", { name: "메시지" }), "저는 조카예요{Enter}");
    expect(room.sentOf("speak")).toHaveLength(1);
    room.emit("mview", mview({ phase: "opening", messages: [{ round: 0, playerId: "h1", text: "저는 조카예요" }] }, { introLeft: 1 }));
    expect(await screen.findByText("소개 1/2")).toBeInTheDocument();
    room.emit("mview", mview({ phase: "opening", messages: [{ round: 0, playerId: "h1", text: "a" }, { round: 0, playerId: "h1", text: "b" }] }, { introLeft: 0 }));
    expect(await screen.findByText(/소개를 다 했어요/)).toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: "메시지" })).not.toBeInTheDocument();
  });

  it("the moderator explains the two-line rule", async () => {
    await open(mview({ phase: "opening" }, { introLeft: 2 }));
    expect(screen.getByText(/두 줄/)).toBeInTheDocument();
  });
});

describe("MM_PLAY_01 accuse", () => {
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

  it("after an investigation, the clues I found are shown one by one", async () => {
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
          seen: [{ round: 1, locationId: "study", with: ["ai1"] }],
        },
      ),
    );
    const dlg = await screen.findByRole("dialog", { name: "1라운드 조사 결과" });
    expect(dlg).toHaveTextContent("흙 발자국");
    expect(dlg).not.toHaveTextContent("쓴 찻잔");
    expect(dlg).toHaveTextContent("안개");
    await user.click(within(dlg).getByRole("button", { name: "다음 단서" }));
    expect(dlg).toHaveTextContent("쓴 찻잔");
    await user.click(within(dlg).getByRole("button", { name: "닫기" }));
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

describe("MM_PLAY_01 case file (사용자 2026-10-23)", () => {
  const culprit = { culprit: true, case: { motive: "유산이 줄어서", weapon: "촛대", method: "서재에서 다투다 내려쳤다", timeline: ["22:00 서재"], cover: ["창고에 있었다고 말한다."] } };
  const twoClues = {
    clues: [
      { id: "will", text: "고친 유언장", round: 1, locationId: "study", revealed: false },
      { id: "cup", text: "쓴 찻잔", round: 1, locationId: "parlor", revealed: true },
    ],
    seen: [{ round: 1, locationId: "study", with: ["ai1"] }],
  };
  type User = ReturnType<typeof userEvent.setup>;
  async function openFile(user: User) {
    await user.click(screen.getByRole("button", { name: "사건 파일" }));
    const dlg = screen.getByRole("dialog", { name: "사건 파일" });
    return { dlg, page: () => within(dlg).getByRole("article") };
  }
  const tab = (dlg: HTMLElement, name: RegExp) => within(dlg).getByRole("tab", { name });
  /** 그 이름의 장이 나올 때까지 → 로 넘긴다 */
  async function flipTo(user: User, dlg: HTMLElement, name: string) {
    for (let i = 0; i < 20 && !within(dlg).queryByRole("article", { name }); i++) await user.keyboard("{ArrowRight}");
    return within(dlg).getByRole("article", { name });
  }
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

  it("[공개된 단서] [사건 파일] sit at the right end of the players row, not in the header", async () => {
    await open(mview({ phase: "discuss", round: 1 }));
    const caseBtn = screen.getByRole("button", { name: "사건 파일" });
    const revBtn = screen.getByRole("button", { name: /^공개된 단서/ });
    expect(caseBtn.closest("header")).toBeNull();
    expect(revBtn.closest("header")).toBeNull();
    const row = screen.getByRole("list", { name: "참가자" }).parentElement!;
    expect(row).toHaveClass("playersRow");
    const actions = row.lastElementChild as HTMLElement;
    expect(actions).toHaveClass("rowActions");
    expect(Array.from(actions.children)).toEqual([revBtn, caseBtn]);
    expect(within(screen.getByRole("list", { name: "참가자" })).queryByRole("button", { name: "사건 파일" })).toBeNull();
  });

  it("사건 파일 tab: 사건 개요(+ map) → 내 배역(+ 비밀) → 개인 목표 → 연기 도우미; side arrows and arrow keys; no [닫기], outside click closes", async () => {
    const { user } = await open(mview({ phase: "discuss", round: 1 }, { goals: [{ id: "will", text: "유언장 초안을 손에 넣는다", done: true }] }));
    const { dlg, page } = await openFile(user);
    expect(tab(dlg, /사건 파일/)).toHaveAttribute("aria-selected", "true");
    expect(page()).toHaveAccessibleName("사건 개요");
    expect(page()).toHaveTextContent("회장이 서재에서 쓰러졌다.");
    expect(within(page()).getByRole("button", { name: "지도 크게 보기" })).toBeInTheDocument();
    expect(page()).toHaveClass("sheet"); // 종이 = A4 세로 비율 (CSS aspect-ratio 210 / 297)
    // 지도 아래 안내 문구는 없앴다 (사용자 2026-10-23 "문구 지워"), 조사 기록도 사건 개요에서 뺐다
    expect(page()).not.toHaveTextContent("아직 간 곳이 없어요.");
    expect(page()).not.toHaveTextContent("지도를 누르면 크게 보여요.");
    expect(page()).not.toHaveTextContent("내가 간 곳");
    expect(within(dlg).queryByRole("button", { name: "닫기" })).toBeNull();
    // 쪽수 "n / 전체"는 없앰 (사용자 2026-10-23 "사건 파일 아래에 쪽수 표시 없애"). 넘기기 ‹ ›는 그대로
    expect(dlg).not.toHaveTextContent(/\d+ \/ \d+/);
    // 넘기기 버튼은 서류철 밖 양옆
    const prev = within(dlg).getByRole("button", { name: "이전 장" });
    const next = within(dlg).getByRole("button", { name: "다음 장" });
    const folder = page().closest(".folder")!;
    expect(folder.contains(prev)).toBe(false);
    expect(folder.contains(next)).toBe(false);
    expect(prev.nextElementSibling).toBe(folder);
    expect(folder.nextElementSibling).toBe(next);
    expect(prev).toBeDisabled();
    await user.click(next);
    // 내 배역 + 비밀 한 장 (사용자 2026-10-23 "내 배역이랑 비밀 합쳐")
    expect(page()).toHaveAccessibleName("내 배역");
    expect(page()).toHaveTextContent("조카");
    expect(page()).toHaveTextContent("유산");
    const secret = within(page()).getByRole("region", { name: "비밀" });
    expect(secret).toHaveTextContent("도박 빚이 크다.");
    expect(secret).toHaveTextContent("CONFIDENTIAL");
    await user.keyboard("{ArrowRight}");
    expect(page()).toHaveAccessibleName("개인 목표");
    expect(page()).toHaveTextContent("달성");
    await user.keyboard("{ArrowRight}");
    expect(page()).toHaveAccessibleName("연기 도우미");
    expect(next).toBeDisabled();
    expect(dlg).not.toHaveTextContent("아직 찾은 단서가 없어요.");
    await user.click(prev);
    expect(page()).toHaveAccessibleName("개인 목표");
    await user.click(outside(dlg));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "사건 파일" })).toBeNull());
  });

  it("단서 tab holds my clue sheets; each tab keeps its own page", async () => {
    const { room, user } = await open(mview({ phase: "discuss", round: 1 }, twoClues));
    const { dlg, page } = await openFile(user);
    await user.keyboard("{ArrowRight}{ArrowRight}");
    expect(page()).toHaveAccessibleName("개인 목표");
    await user.click(tab(dlg, /단서/));
    expect(tab(dlg, /단서/)).toHaveAttribute("aria-selected", "true");
    expect(within(dlg).getByRole("tabpanel")).toHaveAttribute("aria-labelledby", "casefile-tab-clues");
    expect(page()).toHaveAccessibleName("단서 1");
    expect(page()).toHaveTextContent("고친 유언장");
    expect(page()).toHaveTextContent("1라운드 · 서재");
    expect(page()).not.toHaveTextContent("공개됨");
    expect(within(dlg).getByRole("button", { name: "이전 장" })).toBeDisabled();
    await user.click(within(page()).getByRole("button", { name: "고친 유언장 공개" }));
    expect(room.sentOf("reveal")[0]!.payload).toEqual({ clueId: "will" });
    await user.click(within(dlg).getByRole("button", { name: "다음 장" }));
    expect(page()).toHaveAccessibleName("단서 2");
    expect(page()).toHaveTextContent("쓴 찻잔");
    expect(page()).toHaveTextContent("공개됨");
    expect(within(page()).queryByRole("button", { name: /공개$/ })).toBeNull();
    // 사건 파일 탭으로 돌아가면 보던 장(개인 목표) 그대로
    await user.click(tab(dlg, /사건 파일/));
    expect(page()).toHaveAccessibleName("개인 목표");
    await user.click(tab(dlg, /단서/));
    expect(page()).toHaveAccessibleName("단서 2");
  });

  it("←/→ on a focused tab switches tabs (not pages)", async () => {
    const { user } = await open(mview({ phase: "discuss", round: 1 }, twoClues));
    const { dlg, page } = await openFile(user);
    tab(dlg, /사건 파일/).focus();
    await user.keyboard("{ArrowRight}");
    expect(tab(dlg, /단서/)).toHaveAttribute("aria-selected", "true");
    expect(tab(dlg, /단서/)).toHaveFocus();
    expect(page()).toHaveAccessibleName("단서 1");
    await user.keyboard("{ArrowLeft}");
    expect(page()).toHaveAccessibleName("사건 개요");
  });

  it("조사 기록 tab right of 단서: per round place and who was there (사용자 2026-10-23)", async () => {
    const seen = [
      { round: 1, locationId: "study", with: ["ai1"] },
      { round: 2, locationId: "garden", with: [] },
    ];
    const { user } = await open(mview({ phase: "discuss", round: 2 }, { seen }));
    const { dlg, page } = await openFile(user);
    expect(within(dlg).getAllByRole("tab").map((t) => t.textContent?.replace(/\d+$/, ""))).toEqual(["사건 파일", "단서", "조사 기록"]);
    await user.click(tab(dlg, /조사 기록/));
    expect(page()).toHaveAccessibleName("조사 기록");
    const rows = within(page()).getAllByRole("listitem");
    expect(rows[0]).toHaveTextContent("1라운드서재안개");
    expect(rows[1]).toHaveTextContent("2라운드정원아무도 없었어요");
    expect(within(dlg).getByRole("button", { name: "이전 장" })).toBeDisabled();
    expect(within(dlg).getByRole("button", { name: "다음 장" })).toBeDisabled();
  });

  it("조사 기록 is empty before the first visit", async () => {
    const { user } = await open(mview({ phase: "investigate", round: 1 }));
    const { dlg, page } = await openFile(user);
    await user.click(tab(dlg, /조사 기록/));
    expect(page()).toHaveTextContent("아직 조사 기록이 없어요.");
  });

  // 내 배역 장 오른쪽 위 사원증, 누르면 크게 (사용자 2026-10-23 "사건 파일의 내 배역 오른쪽 위에 사원증 넣어 사원증도 클릭하면 팝업으로 확대해서 볼 수 있어")
  it("내 배역 has an ID badge (story · photo · name · role); it zooms, and Esc/outside close the zoom only", async () => {
    const { user } = await open(mview({ phase: "discuss", round: 1 }));
    const { dlg, page } = await openFile(user);
    await user.click(within(dlg).getByRole("button", { name: "다음 장" }));
    expect(page()).toHaveAccessibleName("내 배역");
    const badge = within(page()).getByRole("button", { name: "사원증 크게 보기" });
    expect(badge).toHaveTextContent("저택 살인사건");
    expect(badge).toHaveTextContent(/민지/);
    expect(badge.querySelector("[data-photo-shape='id']")).not.toBeNull();
    await user.click(badge);
    const zoom = screen.getByRole("dialog", { name: "사원증" });
    expect(zoom).toHaveTextContent(/민지/);
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "사원증" })).toBeNull());
    expect(screen.getByRole("dialog", { name: "사건 파일" })).toBeInTheDocument();
    await user.click(within(page()).getByRole("button", { name: "사원증 크게 보기" }));
    await user.click(outside(screen.getByRole("dialog", { name: "사원증" })));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "사원증" })).toBeNull());
    expect(screen.getByRole("dialog", { name: "사건 파일" })).toBeInTheDocument();
    expect(page()).toHaveAccessibleName("내 배역");
    expect(dlg).not.toHaveTextContent(/\d+ \/ \d+/);
  });

  it("no clues: the 단서 tab says so", async () => {
    const { user } = await open(mview({ phase: "discuss", round: 1 }));
    const { dlg, page } = await openFile(user);
    await user.click(tab(dlg, /단서/));
    expect(page()).toHaveTextContent("아직 찾은 단서가 없어요.");
    expect(within(dlg).getByRole("button", { name: "이전 장" })).toBeDisabled();
    expect(within(dlg).getByRole("button", { name: "다음 장" })).toBeDisabled();
  });

  it("no [공개] outside discussion/accusation (e.g. during investigation)", async () => {
    const { user } = await open(mview({ phase: "investigate", round: 2 }, { ...twoClues, move: "study" }));
    const { dlg, page } = await openFile(user);
    await user.click(tab(dlg, /단서/));
    expect(within(page()).queryByRole("button", { name: "고친 유언장 공개" })).toBeNull();
  });

  it("the map is under the story; it is display only; clicking it opens a zoomed map", async () => {
    const { room, user } = await open(mview({ phase: "investigate", round: 1 }, { move: "study", seen: [{ round: 1, locationId: "study", with: ["ai1"] }] }));
    const { page } = await openFile(user);
    expect(page()).toHaveAccessibleName("사건 개요");
    const mapBtn = within(page()).getByRole("button", { name: "지도 크게 보기" });
    const map = within(mapBtn).getByRole("group", { name: "저택 지도" });
    expect(within(map).queryAllByRole("button")).toHaveLength(0);
    expect(within(map).getByText("서재")).toHaveAttribute("data-here");
    await user.click(within(map).getByText("응접실"));
    expect(room.sentOf("move")).toHaveLength(0);
    const zoom = screen.getByRole("dialog", { name: "지도" });
    const big = within(zoom).getByRole("group", { name: "저택 지도" });
    expect(within(big).queryAllByRole("button")).toHaveLength(0);
    await user.click(within(big).getByText("정원"));
    expect(room.sentOf("move")).toHaveLength(0);
  });

  it("outside click on the zoomed map closes only the zoom; a second outside click closes the case file", async () => {
    const { user } = await open(mview({ phase: "discuss", round: 1 }));
    const { dlg, page } = await openFile(user);
    await user.click(within(page()).getByRole("button", { name: "지도 크게 보기" }));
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
    await user.click(within(page()).getByRole("button", { name: "지도 크게 보기" }));
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "지도" })).toBeNull());
    expect(screen.getByRole("dialog", { name: "사건 파일" })).toBeInTheDocument();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "사건 파일" })).toBeNull());
  });

  it("revealing from the case file shows up in 공개된 단서", async () => {
    const { room, user } = await open(mview({ phase: "discuss", round: 1 }, twoClues));
    const { dlg, page } = await openFile(user);
    await user.click(tab(dlg, /단서/));
    await user.click(within(page()).getByRole("button", { name: "고친 유언장 공개" }));
    act(() => room.emit("mview", mview({ phase: "discuss", round: 1, revealed: [{ id: "will", text: "고친 유언장", by: "h1" }] }, { ...twoClues, clues: [{ ...twoClues.clues[0]!, revealed: true }, twoClues.clues[1]!] })));
    expect(page()).toHaveTextContent("공개됨");
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "사건 파일" })).toBeNull());
    await user.click(screen.getByRole("button", { name: /^공개된 단서/ }));
    expect(screen.getByRole("dialog", { name: "공개된 단서" })).toHaveTextContent("고친 유언장");
  });

  it("empty pages are skipped", async () => {
    const { user } = await open(mview({ phase: "discuss", round: 1 }, { goals: [], talk: [], ask: [] }));
    const { dlg } = await openFile(user);
    // 사건 개요 · 내 배역(+ 비밀) — 두 장
    await user.click(within(dlg).getByRole("button", { name: "다음 장" }));
    expect(within(dlg).getByRole("button", { name: "다음 장" })).toBeDisabled();
  });

  it("the culprit gets the case page last in the 사건 파일 tab; innocents don't", async () => {
    const { user } = await open(mview({ phase: "discuss", round: 1 }, culprit));
    const { dlg } = await openFile(user);
    const page = await flipTo(user, dlg, "이번 사건");
    expect(page).toHaveTextContent("당신이 범인이에요");
    expect(page).toHaveTextContent("유산이 줄어서");
    // 동기 → 범행 도구 → 수법 (사용자 2026-10-23)
    const terms = within(page).getAllByRole("term").map((t) => t.textContent);
    expect(terms.slice(0, 3)).toEqual(["동기", "범행 도구", "수법"]);
    expect(page).toHaveTextContent("촛대");
    expect(page).toHaveTextContent("22:00 서재");
    expect(page).toHaveTextContent("창고에 있었다고 말한다.");
    expect(within(dlg).getByRole("button", { name: "다음 장" })).toBeDisabled();
  });

  it("an innocent's file has no case page", async () => {
    const { user } = await open(mview({ phase: "discuss", round: 1 }));
    const { dlg } = await openFile(user);
    for (let i = 0; i < 8; i++) await user.keyboard("{ArrowRight}");
    expect(within(dlg).getByRole("article")).toHaveAccessibleName("연기 도우미");
    expect(dlg).not.toHaveTextContent("이번 사건");
    expect(dlg).not.toHaveTextContent("범행 도구");
  });
});

describe("MM_PLAY_01 공개된 단서 (사용자 2026-10-23)", () => {
  const revealed = [{ id: "mud", text: "흙 발자국", by: "ai1" }];
  it("opens a dialog listing revealed clues and who revealed them, with a count", async () => {
    const { user } = await open(mview({ phase: "discuss", round: 1, revealed }));
    const btn = screen.getByRole("button", { name: /^공개된 단서/ });
    expect(btn).toHaveTextContent("1");
    await user.click(btn);
    const dlg = screen.getByRole("dialog", { name: "공개된 단서" });
    expect(dlg).toHaveTextContent("흙 발자국");
    expect(dlg).toHaveTextContent("안개 공개");
    await user.click(within(dlg).getByRole("button", { name: "닫기" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "공개된 단서" })).toBeNull());
  });

  it("nothing revealed yet says so", async () => {
    const { user } = await open(mview({ phase: "discuss", round: 1 }));
    await user.click(screen.getByRole("button", { name: /^공개된 단서/ }));
    expect(screen.getByRole("dialog", { name: "공개된 단서" })).toHaveTextContent("아직 공개된 단서가 없어요.");
  });

  it("spectators see only [공개된 단서] in the players row (no case file)", async () => {
    const { user } = await open(mview({ viewerId: null, you: null, phase: "discuss", round: 1, revealed }), { spectator: true });
    expect(screen.queryByRole("button", { name: "사건 파일" })).toBeNull();
    const btn = screen.getByRole("button", { name: /^공개된 단서/ });
    expect(btn.closest(".playersRow")).not.toBeNull();
    await user.click(btn);
    expect(screen.getByRole("dialog", { name: "공개된 단서" })).toHaveTextContent("흙 발자국");
  });
});

describe("MM_PLAY_01 spectator", () => {
  it("shows public info only: no role panel, no chat box", async () => {
    await open(mview({ viewerId: null, you: null, phase: "discuss", round: 1 }), { spectator: true });
    expect(screen.queryByRole("button", { name: "사건 파일" })).toBeNull();
    expect(screen.queryByRole("region", { name: "내 단서" })).toBeNull();
    expect(screen.queryByRole("textbox", { name: "메시지" })).toBeNull();
    expect(screen.getByText("관전 중")).toBeInTheDocument();
  });
});

// 머피아(범인 쪽 살인)는 없앴다 (사용자 2026-11-17 "범인이 유저를 죽이지는 못하게 하자"). 단서 숨기기도 없앴다 (2026-11-19)
describe("머더 미스터리 방 (머피아 없앰)", () => {
  it("lobby settings line has no 머피아", async () => {
    seedProfile();
    const room = new FakeRoom({ kind: "mystery", story: "저택 살인사건", minPlayers: 4, capacity: 4, seats: [seat("h1", "민지")] });
    const session = new RoomSession();
    await session.adopt(room);
    room.emit("you", { seatId: "h1" });
    renderApp("/r/ABCD", session);
    expect(await screen.findByText(/스토리 · 저택 살인사건 · 인원 4/)).toBeInTheDocument();
    expect(screen.queryByText(/머피아/)).toBeNull();
  });

  // 머더 미스터리도 AI 를 넣을 수 있다 (사용자 2026-10-23 "머더 미스터리에 ai 넣을 수 있게 해봐")
  it("the host can add AI to a mystery room's empty seats", async () => {
    seedProfile();
    const room = new FakeRoom({ kind: "mystery", story: "저택 살인사건", minPlayers: 4, capacity: 4, seats: [seat("h1", "민지")] });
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
