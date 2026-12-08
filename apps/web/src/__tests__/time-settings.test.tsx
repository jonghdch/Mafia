import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as net from "../lib/net";
import { RoomSession } from "../lib/roomSession";
import { FakeRoom, seat } from "../test/fakeRoom";
import { renderApp, seedProfile } from "../test/utils";

vi.mock("../lib/net", async (orig) => ({
  ...(await orig<typeof import("../lib/net")>()),
  listRooms: vi.fn(),
  findRoom: vi.fn(),
  joinByCode: vi.fn(),
  createRoom: vi.fn(),
  reconnect: vi.fn(),
}));

beforeEach(() => {
  vi.mocked(net.createRoom).mockReset();
});

// 시간 휠 (사용자 2026-10-21 "밤 시간 낮 시간 … 위 아래로 스크롤 또는 잡아 올리고 내리는 형식")
const wheel = (name: string) => screen.getByRole("listbox", { name });
const picked = (name: string) => within(wheel(name)).getByRole("option", { selected: true }).textContent;
const optionTexts = (name: string) => within(wheel(name)).getAllByRole("option").map((o) => o.textContent);
const pick = (user: ReturnType<typeof userEvent.setup>, name: string, text: string) => user.click(within(wheel(name)).getByRole("option", { name: text }));

describe("room create: night and day", () => {
  it("offers the allowed steps in wheels and starts from the classic defaults", async () => {
    const user = userEvent.setup();
    seedProfile();
    renderApp("/create/mafia");
    await user.click(screen.getByRole("tab", { name: "시간" }));
    expect(screen.queryByText("밤 길이")).not.toBeInTheDocument();
    expect(optionTexts("밤 시간")).toEqual(["30초", "1분", "1분 30초", "2분", "2분 30초", "3분"]);
    expect(optionTexts("낮 시간")).toEqual(["3분", "4분", "5분", "6분", "7분", "8분", "9분", "10분"]);
    expect(picked("밤 시간")).toBe("1분");
    expect(picked("낮 시간")).toBe("5분");
  });

  it("the wheel moves with arrow keys, the mouse wheel and dragging; it stops at the ends", async () => {
    const user = userEvent.setup();
    seedProfile();
    renderApp("/create/mafia");
    await user.click(screen.getByRole("tab", { name: "시간" }));
    const night = wheel("밤 시간");
    night.focus();
    await user.keyboard("{ArrowDown}");
    expect(picked("밤 시간")).toBe("1분 30초");
    await user.keyboard("{ArrowUp}{ArrowUp}{ArrowUp}");
    expect(picked("밤 시간")).toBe("30초");
    // 휠을 내리면 다음 값, 올리면 이전 값
    fireEvent.wheel(night, { deltaY: 100 });
    expect(picked("밤 시간")).toBe("1분");
    // 트랙패드처럼 잘게 와도 모이면 한 칸
    fireEvent.wheel(night, { deltaY: 50 });
    expect(picked("밤 시간")).toBe("1분");
    fireEvent.wheel(night, { deltaY: 50 });
    expect(picked("밤 시간")).toBe("1분 30초");
    // 한 번에 크게 굴리면 여러 칸
    fireEvent.wheel(night, { deltaY: 200 });
    expect(picked("밤 시간")).toBe("2분 30초");
    fireEvent.wheel(night, { deltaY: -300 });
    expect(picked("밤 시간")).toBe("1분");
    // 끌어 올리면(한 줄 36px) 다음 값
    // jsdom 의 PointerEvent 는 좌표를 버려서 MouseEvent 로 같은 이름의 이벤트를 보낸다
    const ptr = (type: string, clientY: number) => fireEvent(night, new MouseEvent(type, { bubbles: true, clientY }));
    ptr("pointerdown", 200);
    ptr("pointermove", 128);
    ptr("pointerup", 128);
    expect(picked("밤 시간")).toBe("2분");
    await user.keyboard("{End}{ArrowDown}");
    expect(picked("밤 시간")).toBe("3분");
  });

  it("resets to the mode's defaults whenever the mode changes, discarding edits", async () => {
    const user = userEvent.setup();
    seedProfile();
    renderApp("/create/mafia");
    await user.click(screen.getByRole("tab", { name: "시간" }));
    await pick(user, "밤 시간", "2분 30초");
    await pick(user, "낮 시간", "9분");
    await user.click(screen.getByRole("tab", { name: "일반" }));
    await user.click(screen.getByLabelText("베이직"));
    await user.click(screen.getByRole("tab", { name: "시간" }));
    expect(picked("밤 시간")).toBe("30초");
    expect(picked("낮 시간")).toBe("3분");
    await pick(user, "낮 시간", "7분");
    await user.click(screen.getByRole("tab", { name: "일반" }));
    await user.click(screen.getByLabelText("클래식"));
    await user.click(screen.getByRole("tab", { name: "시간" }));
    expect(picked("밤 시간")).toBe("1분");
    expect(picked("낮 시간")).toBe("5분");
  });

  it("sends the chosen seconds with the room settings", async () => {
    const user = userEvent.setup();
    seedProfile();
    vi.mocked(net.createRoom).mockResolvedValue(new FakeRoom({ code: "WXYA", seats: [seat("h1", "민지")] }) as never);
    renderApp("/create/mafia");
    await user.click(screen.getByRole("tab", { name: "시간" }));
    await pick(user, "밤 시간", "1분 30초");
    await pick(user, "낮 시간", "8분");
    await user.click(screen.getByRole("button", { name: "방 만들기" }));
    await waitFor(() => expect(net.createRoom).toHaveBeenCalled());
    expect(vi.mocked(net.createRoom).mock.calls[0]![0]).toMatchObject({ mode: "classic", nightSec: 90, daySec: 480 });
  });
});

async function lobby(me: string, state: Record<string, unknown> = {}) {
  seedProfile();
  const room = new FakeRoom({ seats: [seat("h1", "민지"), seat("h2", "하늘")], hostId: "h1", nightSec: 60, daySec: 300, ...state });
  const session = new RoomSession();
  await session.adopt(room);
  room.emit("you", { seatId: me });
  renderApp("/r/ABCD", session);
  return { room, user: userEvent.setup() };
}

describe("lobby: room edit (사용자 2026-10-21 \"방 설정 전체\", \"방장만\")", () => {
  it("title and settings line are one block with a pencil on the same row for the host; times are in the line for everyone", async () => {
    await lobby("h1");
    const line = await screen.findByText("클래식 · 인원 6 · 밤 1분 · 낮 5분");
    const edit = screen.getByRole("button", { name: "방 수정" });
    expect(line.parentElement).toContainElement(screen.getByRole("heading", { level: 2, name: "오늘 밤의 마을" }));
    expect(line.parentElement!.parentElement).toContainElement(edit);
    // 글자 대신 연필 아이콘 (사용자 2026-10-21 "수정 버튼 말고 수정 아이콘을 넣자")
    expect(edit).toHaveTextContent("");
    expect(edit.querySelector("svg")).not.toBeNull();
    // 시간 칸이 빠진 자리에 구분선
    expect(screen.getByRole("separator")).toBeInTheDocument();
    expect(screen.queryByRole("listbox", { name: "밤 시간" })).not.toBeInTheDocument();
  });

  it("others see the line but no pencil", async () => {
    const { room } = await lobby("h2", { nightSec: 90, daySec: 480 });
    expect(await screen.findByText("클래식 · 인원 6 · 밤 1분 30초 · 낮 8분")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "방 수정" })).not.toBeInTheDocument();
    expect(room.sent).toEqual([]);
  });

  it("the pencil keeps the title and line and shows the room-create form below, in place of the lobby; only changes are sent", async () => {
    const { room, user } = await lobby("h1");
    await user.click(await screen.findByRole("button", { name: "방 수정" }));
    // 페이지 이동 없음 (사용자 2026-10-21 "수정 페이지 이동이 아니라")
    expect(screen.getByTestId("loc")).toHaveTextContent(/^\/r\/ABCD$/);
    expect(screen.getByRole("heading", { level: 2, name: "오늘 밤의 마을" })).toBeInTheDocument();
    expect(screen.getByText("클래식 · 인원 6 · 밤 1분 · 낮 5분")).toBeInTheDocument();
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual(["일반", "상세", "시간"]);
    expect(screen.getByTestId("composition")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: /참가자/ })).not.toBeInTheDocument();
    expect(screen.getByLabelText("방 이름")).toHaveValue("오늘 밤의 마을");
    await user.clear(screen.getByLabelText("방 이름"));
    await user.type(screen.getByLabelText("방 이름"), "새 이름");
    await user.click(screen.getByRole("radio", { name: "8명" }));
    await user.click(screen.getByRole("tab", { name: "시간" }));
    expect(picked("밤 시간")).toBe("1분");
    await pick(user, "밤 시간", "1분 30초");
    await user.click(screen.getByRole("button", { name: "저장" }));
    expect(room.sentOf("setRoom")[0]!.payload).toEqual({ name: "새 이름", capacity: 8, nightSec: 90 });
    // 서버가 바꿔 주면 대기실로
    act(() => room.setState({ name: "새 이름", capacity: 8, nightSec: 90 }));
    expect(await screen.findByRole("heading", { name: /참가자/ })).toBeInTheDocument();
  });

  it("switching basic ↔ classic is sent with that mode's default times", async () => {
    const { room, user } = await lobby("h1");
    await user.click(await screen.findByRole("button", { name: "방 수정" }));
    await user.click(screen.getByRole("radio", { name: "베이직" }));
    await user.click(screen.getByRole("button", { name: "저장" }));
    expect(room.sentOf("setRoom")[0]!.payload).toMatchObject({ mode: "basic" });
  });

  it("the role mix starts from the room's custom mix and is sent only when changed; back to the table sends null", async () => {
    const { room, user } = await lobby("h1", { capacity: 8, customRoles: true, roleMafia: 3, roleDoctor: 1, rolePolice: 0 });
    await user.click(await screen.findByRole("button", { name: "방 수정" }));
    const box = screen.getByRole("group", { name: "직업 구성" });
    expect(within(box).getByRole("button", { name: "마피아 늘리기" })).toBeDisabled();
    await user.click(within(box).getByRole("button", { name: "기본값으로" }));
    await user.click(screen.getByRole("button", { name: "저장" }));
    expect(room.sentOf("setRoom")[0]!.payload).toEqual({ roles: null });
  });

  it("going private needs a 4-digit password; already private may leave it empty to keep it", async () => {
    const { room, user } = await lobby("h1");
    await user.click(await screen.findByRole("button", { name: "방 수정" }));
    await user.click(screen.getByRole("radio", { name: "비공개" }));
    await user.click(screen.getByRole("button", { name: "저장" }));
    expect(screen.getByText("비밀번호는 숫자 4자리로 입력해 주세요.")).toBeInTheDocument();
    expect(room.sentOf("setRoom")).toHaveLength(0);
    await user.type(screen.getByLabelText("비밀번호"), "1234");
    await user.click(screen.getByRole("button", { name: "저장" }));
    expect(room.sentOf("setRoom")[0]!.payload).toEqual({ visibility: "private", password: "1234" });
    act(() => room.setState({ visibility: "private" }));
    expect(await screen.findByRole("heading", { name: /참가자/ })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "방 수정" }));
    expect(screen.getByText("비워 두면 지금 비밀번호 그대로예요.")).toBeInTheDocument();
    await user.click(screen.getByRole("radio", { name: "공개" }));
    await user.click(screen.getByRole("button", { name: "저장" }));
    expect(room.sentOf("setRoom")[1]!.payload).toEqual({ visibility: "public" });
  });

  it("capacity options start at the number already seated; a server refusal stays in the form", async () => {
    const seats = [seat("h1", "민지"), seat("h2", "하늘"), ...["ai1", "ai2", "ai3", "ai4"].map((id) => seat(id, id, { isAI: true }))];
    const { room, user } = await lobby("h1", { seats, capacity: 8 });
    await user.click(await screen.findByRole("button", { name: "방 수정" }));
    expect(screen.queryByRole("radio", { name: "5명" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("radio", { name: "6명" }));
    await user.click(screen.getByRole("button", { name: "저장" }));
    act(() => room.emit("error", { code: "capacity_too_small" }));
    expect(await screen.findByText("지금 모인 인원보다 정원을 줄일 수 없어요.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "저장" })).toBeInTheDocument();
  });

  it("[취소] (or the pencil again) goes back to the lobby without sending", async () => {
    const { room, user } = await lobby("h1");
    await user.click(await screen.findByRole("button", { name: "방 수정" }));
    await user.click(screen.getByRole("button", { name: "취소" }));
    expect(await screen.findByRole("heading", { name: /참가자/ })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "방 수정" }));
    await user.click(screen.getByRole("button", { name: "방 수정" }));
    expect(screen.getByRole("heading", { name: /참가자/ })).toBeInTheDocument();
    expect(room.sent).toEqual([]);
  });

  it("falls back to the mode defaults when the server sent no times", async () => {
    await lobby("h2", { nightSec: undefined, daySec: undefined, mode: "basic" });
    expect(await screen.findByText("베이직 · 인원 6 · 밤 30초 · 낮 3분")).toBeInTheDocument();
  });
});
