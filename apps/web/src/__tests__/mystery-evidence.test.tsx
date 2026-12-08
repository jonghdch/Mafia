import type { MysteryView } from "@mafia/engine";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { RoomSession } from "../lib/roomSession";
import { FakeRoom, seat } from "../test/fakeRoom";
import { renderApp, seedProfile } from "../test/utils";

// MM_PLAY_01 봉투·토론 탁자 (사용자 2026-11-24 "무조건 소지하고 있다가 마우스로 끌어다 메인 화면에 두면 그걸로 끝")

const LOCS = [
  { id: "study", name: "서재", x: 19, y: 20 },
  { id: "parlor", name: "응접실", x: 50, y: 22 },
];

const CLUES = [
  { id: "will", text: "고친 유언장", round: 1, locationId: "study", revealed: false },
  { id: "cup", text: "쓴 찻잔", round: 1, locationId: "parlor", revealed: false },
];

function mview(over: Partial<MysteryView> = {}, you: Partial<NonNullable<MysteryView["you"]>> = {}): MysteryView {
  return {
    viewerId: "h1",
    story: { id: "test-mansion", title: "저택 살인사건", intro: "회장이 서재에서 쓰러졌다.", rounds: 2, map: { locations: LOCS } },
    phase: "discuss",
    round: 1,
    players: [
      { id: "h1", name: "민지", isAI: false, role: { id: "niece", name: "조카", profile: "" } },
      { id: "h2", name: "안개", isAI: false, role: { id: "butler", name: "집사", profile: "" } },
    ],
    you: {
      roleId: "niece",
      keywords: [],
      secret: "",
      goals: [],
      talk: [],
      ask: [],
      culprit: false,
      accomplice: false,
      move: null,
      clues: CLUES,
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

async function open(v: MysteryView, opts: { spectator?: boolean } = {}) {
  seedProfile();
  const room = new FakeRoom({ kind: "mystery", mode: "mystery", story: "저택 살인사건", seats: [seat("h1", "민지"), seat("h2", "안개")], phase: v.phase, day: v.round });
  const session = new RoomSession();
  await session.adopt(room);
  room.emit("you", opts.spectator ? { spectator: true } : { seatId: "h1" });
  room.emit("mview", v);
  renderApp("/r/ABCD", session);
  return { room, user: userEvent.setup() };
}

// jsdom 에는 PointerEvent 가 없어 좌표·버튼이 빠진다. 마우스 이벤트로 대신한다
if (typeof window.PointerEvent === "undefined") {
  (window as unknown as { PointerEvent: typeof MouseEvent }).PointerEvent = class extends MouseEvent {} as typeof MouseEvent;
}

/** jsdom 은 배치를 계산하지 않으므로 상자 크기를 정해 준다 */
function sizeAs(el: Element, r: { left: number; top: number; width: number; height: number }) {
  el.getBoundingClientRect = () => ({ ...r, right: r.left + r.width, bottom: r.top + r.height, x: r.left, y: r.top, toJSON: () => r }) as DOMRect;
}

/** 포인터 끌기: 누르고 → 창에서 움직이고 → 뗀다 */
function drag(el: Element, from: { x: number; y: number }, to: { x: number; y: number }) {
  fireEvent.pointerDown(el, { button: 0, clientX: from.x, clientY: from.y });
  fireEvent.pointerMove(window, { clientX: to.x, clientY: to.y });
  fireEvent.pointerUp(window, { clientX: to.x, clientY: to.y });
}

describe("봉투 (envelope)", () => {
  it("players see the envelope with how many items are in it; spectators and the opening don't", async () => {
    await open(mview({ phase: "investigate" }, { move: "study" }));
    expect(screen.getByRole("button", { name: "봉투 열기, 자료 2개" })).toBeInTheDocument();
  });

  it("no envelope for spectators", async () => {
    await open(mview({ viewerId: null, you: null }), { spectator: true });
    expect(screen.queryByRole("button", { name: /봉투/ })).toBeNull();
  });

  it("no envelope in the opening", async () => {
    await open(mview({ phase: "opening", round: 0 }));
    expect(screen.queryByRole("button", { name: /봉투/ })).toBeNull();
  });

  it("while investigating, opening it spreads the items over the screen; they move freely (arrow keys too); Esc closes", async () => {
    const { room, user } = await open(mview({ phase: "investigate" }, { move: "study" }));
    await user.click(screen.getByRole("button", { name: /봉투 열기/ }));
    expect(screen.getByRole("button", { name: "봉투 닫기" })).toHaveAttribute("aria-expanded", "true");
    const list = screen.getByRole("list", { name: /봉투 속 자료/ });
    const item = within(list).getByRole("listitem", { name: /고친 유언장 \(1R · 서재\)/ });
    expect(item).toHaveTextContent("1R · 서재");
    const left = item.style.left;
    item.focus();
    await user.keyboard("{ArrowRight}");
    expect(item.style.left).not.toBe(left);
    // 조사 중 배치는 나만 보는 것이라 서버에 보내지 않는다. 공개도 아니다
    expect(room.sentOf("reveal")).toHaveLength(0);
    expect(room.sentOf("place")).toHaveLength(0);
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("list", { name: /봉투 속 자료/ })).toBeNull());
  });

  it("an empty envelope says so", async () => {
    const { user } = await open(mview({ phase: "investigate" }, { move: "study", clues: [] }));
    await user.click(screen.getByRole("button", { name: "봉투 열기, 자료 0개" }));
    expect(screen.getByText(/봉투가 비었어요\./)).toBeInTheDocument();
  });
});

describe("토론: 봉투 패널 → 탁자", () => {
  it("opens a 3-column panel; dragging an item onto the table reveals it at that spot (no [공개] button)", async () => {
    const { room, user } = await open(mview());
    await user.click(screen.getByRole("button", { name: /봉투 열기/ }));
    const panel = screen.getByRole("complementary", { name: "봉투" });
    expect(panel).toHaveTextContent("끌어서 탁자에 놓으면 모두에게 공개돼요. 놓은 자료는 다시 가져올 수 없어요.");
    expect(within(panel).queryByRole("button", { name: /^공개/ })).toBeNull();
    const table = document.querySelector("[data-mm-table]")!;
    sizeAs(table, { left: 0, top: 100, width: 800, height: 400 });
    const item = within(panel).getAllByRole("listitem")[0]!;
    drag(item, { x: 1000, y: 300 }, { x: 200, y: 300 });
    expect(room.sentOf("reveal")[0]!.payload).toEqual({ clueId: "will", x: 25, y: 50 });
    // 보낸 자료는 패널에서 바로 빠진다
    expect(within(panel).queryByText("고친 유언장")).toBeNull();
  });

  it("dropping back on the panel (even with the table under it) does nothing", async () => {
    const { room, user } = await open(mview());
    await user.click(screen.getByRole("button", { name: /봉투 열기/ }));
    sizeAs(document.querySelector("[data-mm-table]")!, { left: 0, top: 100, width: 1200, height: 400 });
    const panel = screen.getByRole("complementary", { name: "봉투" });
    sizeAs(panel, { left: 900, top: 56, width: 480, height: 800 });
    drag(within(panel).getAllByRole("listitem")[0]!, { x: 1000, y: 300 }, { x: 1000, y: 350 });
    expect(room.sentOf("reveal")).toHaveLength(0);
  });

  it("dropping outside the table does nothing", async () => {
    const { room, user } = await open(mview());
    await user.click(screen.getByRole("button", { name: /봉투 열기/ }));
    sizeAs(document.querySelector("[data-mm-table]")!, { left: 0, top: 100, width: 800, height: 400 });
    const item = within(screen.getByRole("complementary", { name: "봉투" })).getAllByRole("listitem")[0]!;
    drag(item, { x: 1000, y: 300 }, { x: 1100, y: 600 });
    expect(room.sentOf("reveal")).toHaveLength(0);
  });

  it("keyboard path: [탁자에 놓기] on a focused item reveals it (접근성)", async () => {
    const { room, user } = await open(mview());
    await user.click(screen.getByRole("button", { name: /봉투 열기/ }));
    await user.click(screen.getByRole("button", { name: "쓴 찻잔 (1R · 응접실) 탁자에 놓기" }));
    expect(room.sentOf("reveal")[0]!.payload).toEqual({ clueId: "cup" });
  });

  it("items already on the table are gone from the panel for good", async () => {
    const { user } = await open(mview({ table: [{ id: "will", by: "h1", x: 30, y: 40, kind: "clue", text: "고친 유언장", round: 1, locationId: "study" }] }));
    await user.click(screen.getByRole("button", { name: "봉투 열기, 자료 1개" }));
    const panel = screen.getByRole("complementary", { name: "봉투" });
    expect(within(panel).queryByText("고친 유언장")).toBeNull();
    expect(within(panel).getByText("쓴 찻잔")).toBeInTheDocument();
  });

  // 피그마 drawer 에는 X 가 없다 (사용자 2026-11-25 "피그마랑 똑같이"): 봉투를 다시 누르거나 Esc
  it("the panel closes by pressing the envelope again, with Esc, and when the phase changes", async () => {
    const { room, user } = await open(mview());
    await user.click(screen.getByRole("button", { name: /봉투 열기/ }));
    const panel = screen.getByRole("complementary", { name: "봉투" });
    expect(within(panel).queryByRole("button", { name: "봉투 닫기" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "봉투 닫기" }));
    expect(screen.queryByRole("complementary", { name: "봉투" })).toBeNull();
    await user.click(screen.getByRole("button", { name: /봉투 열기/ }));
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("complementary", { name: "봉투" })).toBeNull();
    await user.click(screen.getByRole("button", { name: /봉투 열기/ }));
    act(() => room.emit("mview", mview({ phase: "accuse" })));
    await waitFor(() => expect(screen.queryByRole("complementary", { name: "봉투" })).toBeNull());
  });
});

describe("토론 탁자", () => {
  const onTable = [
    { id: "mud", by: "h2", x: 30, y: 40, kind: "clue" as const, text: "흙 발자국", round: 1, locationId: "parlor" },
  ];

  it("shows what is on the table at its spot with who put it there; no round columns or place tabs", async () => {
    await open(mview({ table: onTable }));
    const region = screen.getByRole("region", { name: "탁자" });
    const piece = within(region).getByRole("button", { name: "흙 발자국 (1R · 응접실), 안개 공개" }).closest("li")!;
    expect(piece.style.left).toBe("30%");
    expect(piece.style.top).toBe("40%");
    expect(within(region).queryByRole("tab")).toBeNull();
  });

  it("an empty table says how to put things on it", async () => {
    await open(mview());
    expect(screen.getByRole("region", { name: "탁자" })).toHaveTextContent("아직 탁자에 놓인 자료가 없어요. 봉투를 열어 자료를 끌어다 놓아 보세요.");
  });

  it("anyone at the table can move a piece by dragging or with arrow keys; the spot goes to the server", async () => {
    const { room, user } = await open(mview({ table: onTable }));
    const table = document.querySelector("[data-mm-table]")!;
    sizeAs(table, { left: 0, top: 0, width: 1000, height: 500 });
    const piece = screen.getByRole("button", { name: /흙 발자국/ });
    drag(piece, { x: 300, y: 200 }, { x: 500, y: 250 });
    expect(room.sentOf("place")[0]!.payload).toEqual({ itemId: "mud", x: 50, y: 50 });
    // 끌었으면 크게 보지 않는다
    expect(piece).toHaveAttribute("aria-pressed", "false");
    piece.focus();
    await user.keyboard("{ArrowDown}");
    expect(room.sentOf("place")[1]!.payload).toEqual({ itemId: "mud", x: 50, y: 53 });
  });

  it("spectators only look: no moving (drag or arrows), but they can zoom", async () => {
    const { room, user } = await open(mview({ viewerId: null, you: null, table: onTable }), { spectator: true });
    const table = document.querySelector("[data-mm-table]")!;
    sizeAs(table, { left: 0, top: 0, width: 1000, height: 500 });
    const piece = screen.getByRole("button", { name: /흙 발자국/ });
    drag(piece, { x: 300, y: 200 }, { x: 500, y: 250 });
    piece.focus();
    await user.keyboard("{ArrowDown}");
    expect(room.sentOf("place")).toHaveLength(0);
    expect(piece.closest("li")!.style.left).toBe("30%");
    await user.keyboard("{Enter}");
    expect(piece).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("region", { name: "탁자" })).not.toHaveTextContent("봉투를 열어");
  });

  // 사용자 2026-11-24 "탁자 자료를 눌렀을 때 해당 자리에서 120%정도로 커지는걸로"
  describe("누르면 그 자리에서 크게 (1.2배)", () => {
    const two = [...onTable, { id: "cup", by: "h1", x: 60, y: 60, kind: "clue" as const, text: "쓴 찻잔", round: 1, locationId: "parlor" }];
    const zoomedOf = (el: HTMLElement) => el.closest("li")!.hasAttribute("data-zoomed");

    it("a press zooms it in place; a second press puts it back; nothing goes to the server", async () => {
      const { room } = await open(mview({ table: two }));
      const piece = screen.getByRole("button", { name: /흙 발자국/ });
      drag(piece, { x: 300, y: 200 }, { x: 300, y: 200 });
      expect(piece).toHaveAttribute("aria-pressed", "true");
      expect(zoomedOf(piece)).toBe(true);
      // 자리는 그대로
      expect(piece.closest("li")!.style.left).toBe("30%");
      drag(piece, { x: 300, y: 200 }, { x: 301, y: 201 }); // 4px 아래 흔들림은 누르기
      expect(piece).toHaveAttribute("aria-pressed", "false");
      expect(zoomedOf(piece)).toBe(false);
      expect(room.sentOf("place")).toHaveLength(0);
      expect(room.sentOf("reveal")).toHaveLength(0);
    });

    it("Enter/Space toggle it; Esc puts it back", async () => {
      const { user } = await open(mview({ table: two }));
      const piece = screen.getByRole("button", { name: /흙 발자국/ });
      piece.focus();
      await user.keyboard("{Enter}");
      expect(zoomedOf(piece)).toBe(true);
      await user.keyboard(" ");
      expect(zoomedOf(piece)).toBe(false);
      await user.keyboard(" ");
      expect(zoomedOf(piece)).toBe(true);
      await user.keyboard("{Escape}");
      expect(zoomedOf(piece)).toBe(false);
    });

    it("a press outside puts it back; pressing another one zooms that one instead", async () => {
      await open(mview({ table: two }));
      const mud = screen.getByRole("button", { name: /흙 발자국/ });
      const cup = screen.getByRole("button", { name: /쓴 찻잔/ });
      drag(mud, { x: 300, y: 200 }, { x: 300, y: 200 });
      expect(zoomedOf(mud)).toBe(true);
      fireEvent.pointerDown(document.body, { button: 0 });
      expect(zoomedOf(mud)).toBe(false);
      drag(mud, { x: 300, y: 200 }, { x: 300, y: 200 });
      drag(cup, { x: 600, y: 300 }, { x: 600, y: 300 });
      expect(zoomedOf(mud)).toBe(false);
      expect(zoomedOf(cup)).toBe(true);
    });

    it("dragging never zooms, and dragging a zoomed piece puts it back to size", async () => {
      const { room } = await open(mview({ table: two }));
      sizeAs(document.querySelector("[data-mm-table]")!, { left: 0, top: 0, width: 1000, height: 500 });
      const piece = screen.getByRole("button", { name: /흙 발자국/ });
      drag(piece, { x: 300, y: 200 }, { x: 310, y: 200 });
      expect(zoomedOf(piece)).toBe(false);
      drag(piece, { x: 310, y: 200 }, { x: 310, y: 200 });
      expect(zoomedOf(piece)).toBe(true);
      drag(piece, { x: 310, y: 200 }, { x: 400, y: 250 });
      expect(zoomedOf(piece)).toBe(false);
      expect(room.sentOf("place")).toHaveLength(2);
    });

    it("Esc with the envelope panel open only unzooms first", async () => {
      const { user } = await open(mview({ table: two }));
      await user.click(screen.getByRole("button", { name: /봉투 열기/ }));
      const piece = screen.getByRole("button", { name: /흙 발자국/ });
      piece.focus();
      await user.keyboard("{Enter}");
      await user.keyboard("{Escape}");
      expect(zoomedOf(piece)).toBe(false);
      expect(screen.getByRole("complementary", { name: "봉투" })).toBeInTheDocument();
    });
  });

  it("the table is there during the accusation too", async () => {
    await open(mview({ phase: "accuse", table: onTable }));
    expect(screen.getByRole("region", { name: "탁자" })).toHaveTextContent("흙 발자국");
  });
});

describe("카메라 · 사진 (사용자 2026-11-24)", () => {
  const inStudy = () => mview({ phase: "investigate" }, { move: "study" });
  const photo = { id: "photo-1", round: 1, locationId: "study", frame: { x: 38, y: 28.6, w: 24, h: 42.7 }, revealed: false };

  it("turning the camera on hides the place name and the place chat and shows how to shoot", async () => {
    const { user } = await open(inStudy());
    expect(screen.getByRole("region", { name: "대화" })).toBeInTheDocument();
    const room = screen.getByRole("figure", { name: "서재 모습" });
    expect(screen.getByRole("heading", { level: 2, name: "서재" })).toBeInTheDocument();
    const toggle = screen.getByRole("button", { name: "카메라" });
    expect(toggle).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByRole("button", { name: "사진 찍기" })).toBeDisabled();
    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByRole("heading", { level: 2, name: "서재" })).toBeNull();
    expect(screen.queryByRole("region", { name: "대화" })).toBeNull();
    expect(screen.getByText("끌어서 찍을 곳을 맞추고 [스페이스 바]를 누르세요")).toBeInTheDocument();
    expect(within(room).getByRole("img", { name: /찍을 영역/ })).toBeInTheDocument();
  });

  it("space shoots while the camera is on and stays on; not while typing, not when off", async () => {
    const { room, user } = await open(inStudy());
    await user.keyboard(" ");
    expect(room.sentOf("photo")).toHaveLength(0);
    await user.click(screen.getByRole("button", { name: "카메라" }));
    // 켜면 포커스가 찍을 영역으로 가서 스페이스 바가 카메라 버튼을 다시 누르지 않는다
    expect(screen.getByRole("img", { name: /찍을 영역/ })).toHaveFocus();
    await user.keyboard(" ");
    expect(room.sentOf("photo")[0]!.payload).toEqual({ frame: { x: 38.9, y: 30.8, w: 22.2, h: 39.5 } });
    expect(screen.getByRole("button", { name: "카메라" })).toHaveAttribute("aria-pressed", "true");
    await user.type(screen.getByRole("textbox", { name: "무엇을 할까요?" }), "책 뒤 를");
    expect(room.sentOf("photo")).toHaveLength(1);
  });

  it("the frame moves with arrow keys (no corner handles) and the shutter button shoots too", async () => {
    const { room, user } = await open(inStudy());
    await user.click(screen.getByRole("button", { name: "카메라" }));
    const frame = screen.getByRole("img", { name: /찍을 영역/ });
    frame.focus();
    await user.keyboard("{ArrowLeft}{ArrowUp}");
    await user.click(screen.getByRole("button", { name: "사진 찍기" }));
    expect(room.sentOf("photo")[0]!.payload).toEqual({ frame: { x: 35.9, y: 27.8, w: 22.2, h: 39.5 } });
  });

  it("dragging the frame moves it inside the room picture", async () => {
    const { room, user } = await open(inStudy());
    await user.click(screen.getByRole("button", { name: "카메라" }));
    const frame = screen.getByRole("img", { name: /찍을 영역/ });
    sizeAs(frame.parentElement!, { left: 0, top: 0, width: 1000, height: 500 });
    drag(frame, { x: 500, y: 250 }, { x: 900, y: 0 });
    await user.click(screen.getByRole("button", { name: "사진 찍기" }));
    // 오른쪽·위 끝에서 멈춘다
    expect(room.sentOf("photo")[0]!.payload).toEqual({ frame: { x: 77.8, y: 0, w: 22.2, h: 39.5 } });
  });

  it("photos live in the envelope next to clues; only one each", async () => {
    const { user } = await open(mview({ phase: "investigate" }, { move: "study", photos: [photo] }));
    await user.click(screen.getByRole("button", { name: "봉투 열기, 자료 3개" }));
    expect(screen.getByRole("listitem", { name: "사진 (1R · 서재)" })).toBeInTheDocument();
  });

  it("in the discussion a photo goes onto the table like a clue", async () => {
    const { room, user } = await open(mview({}, { photos: [photo] }));
    await user.click(screen.getByRole("button", { name: /봉투 열기/ }));
    await user.click(screen.getByRole("button", { name: "사진 (1R · 서재) 탁자에 놓기" }));
    expect(room.sentOf("reveal")[0]!.payload).toEqual({ clueId: "photo-1" });
  });

  it("a photo on the table shows who put it there", async () => {
    await open(mview({ table: [{ id: "photo-1", by: "h1", x: 50, y: 50, kind: "photo", round: 1, locationId: "study", frame: photo.frame }] }, { photos: [{ ...photo, revealed: true }] }));
    expect(within(screen.getByRole("region", { name: "탁자" })).getByRole("button", { name: "사진 (1R · 서재), 민지 공개" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "봉투 열기, 자료 2개" })).toBeInTheDocument();
  });
});
