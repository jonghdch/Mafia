import type { MysteryView } from "@mafia/engine";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import { voiceDeps } from "../components/VoiceLink";
import { browserVoiceEnv } from "../lib/voice";
import { fakeVoiceEnv } from "../test/fakeVoice";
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

async function open(v: MysteryView, talkMode = "text") {
  seedProfile();
  const room = new FakeRoom({
    kind: "mystery",
    mode: "mystery",
    talkMode,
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

  // 허탕 = 692:434: 결과 글만, 단서 카드 없음. 특별 단서 = 692:815: 결과 글 아래 단서 카드
  it("a miss shows only the scene; a found clue shows a 특별 단서 card with round and place", async () => {
    const miss = { round: 2, locationId: "study", text: "책상 서랍을 열어 본다", narration: "서랍 안쪽까지 뒤졌지만 별다른 것은 없다.", clue: null };
    const { room } = await open(mview({ searches: [miss] }));
    const box = screen.getByRole("region", { name: "조사 활동" });
    expect(box).toHaveTextContent("서랍 안쪽까지 뒤졌지만 별다른 것은 없다.");
    expect(within(box).queryByRole("note", { name: "특별 단서" })).toBeNull();
    const hit = { ...miss, narration: "접힌 종이가 끼어 있다.", clue: { id: "pills", text: "찻주전자 바닥에 녹다 만 알약 찌꺼기가 남아 있다." } };
    act(() => room.emit("mview", mview({ searches: [hit] })));
    const card = within(screen.getByRole("region", { name: "조사 활동" })).getByRole("note", { name: "특별 단서" });
    expect(card).toHaveTextContent("특별 단서");
    expect(card).toHaveTextContent("찻주전자 바닥에 녹다 만 알약 찌꺼기가 남아 있다.");
    expect(card).toHaveTextContent("2라운드 · 서재");
  });

  // 말풍선 접음 = 350:2367: 오른쪽 42px 탭(장소 이름), 접은 뒤 새로 온 줄 수를 빨간 숫자로
  it("folding the chat leaves a side tab that counts new lines", async () => {
    const said = (text: string) => ({ round: 2, locationId: "study", playerId: "ai1", text });
    const { room, user } = await open(mview({}, { messages: [said("여기 책장은 제가 정리합니다.")] }));
    await user.click(screen.getByRole("button", { name: "채팅 접기" }));
    const tab = screen.getByRole("button", { name: "서재 채팅 펼치기" });
    expect(tab).toHaveTextContent("서재");
    expect(within(tab).queryByLabelText(/새 줄/)).toBeNull();
    act(() => room.emit("mview", mview({}, { messages: [said("여기 책장은 제가 정리합니다."), said("서랍은 열어 봤어요."), said("초안은 없었어요.")] })));
    expect(within(screen.getByRole("button", { name: "서재 채팅 펼치기" })).getByLabelText("새 줄 2개")).toHaveTextContent("2");
    await user.click(screen.getByRole("button", { name: "서재 채팅 펼치기" }));
    expect(screen.getByRole("region", { name: "대화" })).toHaveTextContent("초안은 없었어요.");
  });

  // 사진 찍은 직후 = 607:6494: 찍은 사진이 봉투(z 40)와 파일철(z 42) 사이에 꽂힌다 → 장면 밖 body 로 꺼내 그린다
  it("the shot photo flies at body level so it can sit between the envelope and the folder", async () => {
    const { room, user } = await open(mview());
    await user.click(screen.getByRole("button", { name: "카메라" }));
    await user.keyboard(" ");
    expect(room.sentOf("photo")).toHaveLength(1);
    const fly = Array.from(document.body.children).find((el) => /fly/.test(el.className));
    expect(fly).toBeTruthy();
  });

  // 파일철 펼침 = 609:6481: 장면을 어둡게 하지 않고 펼치며, 오른쪽 아래 닫힌 파일철은 치운다
  it("the case file opens over the scene without darkening it and the closed folder goes away", async () => {
    const { user } = await open(mview());
    await user.click(screen.getByRole("button", { name: "사건 파일 열기" }));
    const dialog = screen.getByRole("dialog", { name: "사건 파일" });
    expect(dialog.parentElement).toHaveAttribute("data-clear");
    expect(screen.queryByRole("button", { name: "사건 파일 열기" })).toBeNull();
  });

  // 봉투 펼침 = 655:6765: 처음 자리는 피그마 자리 (단서 카드 첫 장 가운데 165·218.5, 사진 첫 장 360·321)
  it("spread evidence starts at the Figma spots", async () => {
    const { user } = await open(
      mview({
        clues: [{ id: "c1", text: "찻잔 바닥에 하얀 가루", round: 1, locationId: "study", revealed: false }],
        photos: [{ id: "p1", round: 1, locationId: "study", frame: { x: 40, y: 20, w: 20, h: 40 }, revealed: false }],
      } as Partial<You>),
    );
    await user.click(screen.getByRole("button", { name: /봉투 열기/ }));
    const list = screen.getByRole("list", { name: /봉투 속 자료/ });
    const [clue, photo] = within(list).getAllByRole("listitem");
    expect(parseFloat(clue!.style.left)).toBeCloseTo((165 / 1440) * 100, 2);
    expect(parseFloat(clue!.style.top)).toBeCloseTo((218.5 / 900) * 100, 2);
    expect(parseFloat(photo!.style.left)).toBeCloseTo((360 / 1440) * 100, 2);
    expect(parseFloat(photo!.style.top)).toBeCloseTo((321 / 900) * 100, 2);
  });

});

// 음성 켜기 창 = 350:1194: 음성 방식 판에서 조사 장소를 고를 때 한 번 묻는다
describe("MM_PLAY_01 investigate · voice join (350:1194)", () => {
  afterEach(() => {
    voiceDeps.env = browserVoiceEnv;
    window.sessionStorage.clear();
  });

  it("asks once on the map; [마이크 켜기] opens the mic in push-to-talk and the bar shows 음성 꺼짐 until a place", async () => {
    const fake = fakeVoiceEnv();
    voiceDeps.env = () => fake.env;
    const { user } = await open(mview({ move: null, here: [] }), "voice");
    const dialog = await screen.findByRole("dialog", { name: "목소리로 같이 할까요?" });
    expect(within(dialog).getByRole("radio", { name: /누르고 말하기/ })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByText("음성 꺼짐")).toBeInTheDocument();
    expect(screen.getByText("장소에 들어가면 그 방 사람과 이어져요")).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "마이크 켜기" }));
    expect(fake.env.getMic).toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "목소리로 같이 할까요?" })).toBeNull());
    // 누르고 말하기: Space 를 누르는 동안만 내 소리 트랙이 켜진다
    await user.keyboard("[Space>]");
    expect((fake.track as { enabled?: boolean }).enabled).toBe(true);
    await user.keyboard("[/Space]");
    expect((fake.track as { enabled?: boolean }).enabled).toBe(false);
  });

  it("[글로만 할게요] closes it for this room without opening the mic; at a place the headset button turns listening back on", async () => {
    const fake = fakeVoiceEnv();
    voiceDeps.env = () => fake.env;
    const { room, user } = await open(mview({ move: null, here: [] }), "voice");
    const dialog = await screen.findByRole("dialog", { name: "목소리로 같이 할까요?" });
    await user.click(within(dialog).getByRole("button", { name: "글로만 할게요" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "목소리로 같이 할까요?" })).toBeNull());
    expect(window.sessionStorage.getItem("mm-voice-join:ABCD")).toBe("1");
    expect(fake.env.getMic).toHaveBeenCalledTimes(1); // 창의 소리 막대만 잠깐 열었다
    act(() => room.emit("mview", mview()));
    await user.click(screen.getByRole("button", { name: "듣기 켜기" }));
    expect(screen.getByRole("button", { name: "듣기 끄기" })).toHaveAttribute("aria-pressed", "true");
  });
});
