import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NetError } from "../lib/net";
import * as net from "../lib/net";
import { FakeRoom, seat } from "../test/fakeRoom";
import { ROOMS } from "../test/fixtures";
import { idNumber } from "../lib/profile";
import { renderApp, seedProfile } from "../test/utils";
import { parseLegal } from "../pages/LegalPage";

vi.mock("../lib/net", async (orig) => ({
  ...(await orig<typeof import("../lib/net")>()),
  listRooms: vi.fn(),
  findRoom: vi.fn(),
  joinByCode: vi.fn(),
  createRoom: vi.fn(),
  reconnect: vi.fn(),
}));

beforeEach(() => {
  vi.mocked(net.listRooms).mockReset().mockResolvedValue(ROOMS);
  vi.mocked(net.findRoom).mockReset().mockResolvedValue({ roomId: "r1", visibility: "public", status: "waiting", players: 3, capacity: 8 });
  vi.mocked(net.joinByCode).mockReset();
  vi.mocked(net.createRoom).mockReset();
  vi.mocked(net.reconnect).mockReset().mockResolvedValue(null);
});

const loc = () => screen.getByTestId("loc").textContent;

// 프로필이 없으면 게스트 프로필을 만들고 방 만들기·들어가기로 바로 간다 (사용자 2026-10-23)
describe("guest profile", () => {
  it("direct /rooms and /create work without a profile; no popup", () => {
    const first = renderApp("/rooms");
    expect(loc()).toBe("/rooms");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    first.unmount();
    renderApp("/create");
    expect(loc()).toBe("/create");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("names the guest 게스트 + 6 digits and keeps the same profile on reload", () => {
    const first = renderApp("/");
    const card = screen.getByRole("link", { name: /^프로필: 게스트\d{6}$/ });
    const name = card.getAttribute("aria-label");
    first.unmount();
    renderApp("/");
    expect(screen.getByRole("link", { name: name! })).toBeInTheDocument();
  });

  it("replaces an invalid stored nickname with a guest one, keeping the id", () => {
    seedProfile({ nickname: "x" });
    renderApp("/profile");
    expect(screen.getByRole("region", { name: "내 프로필" })).toHaveTextContent(/게스트\d{6}/);
    expect(JSON.parse(window.localStorage.getItem("mafia.profile.v1")!)).toMatchObject({ id: "test-id", guest: true });
  });

  it("lets a stored profile through", () => {
    seedProfile();
    renderApp("/create");
    expect(loc()).toBe("/create");
  });
});

describe("nickname validation UI", () => {
  it("shows an inline message and keeps save disabled", async () => {
    const user = userEvent.setup();
    renderApp("/profile");
    await user.click(screen.getByRole("button", { name: "수정" }));
    await user.clear(screen.getByLabelText("닉네임"));
    await user.type(screen.getByLabelText("닉네임"), "a");
    expect(screen.getByText("닉네임은 2~10자로 입력해 주세요.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "저장" })).toBeDisabled();
  });

  it("profile card shows the nickname and 수정 updates it", async () => {
    const user = userEvent.setup();
    renderApp("/profile");
    expect(within(screen.getByRole("region", { name: "내 프로필" })).getByText(/^게스트\d{6}$/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "수정" }));
    await user.clear(screen.getByLabelText("닉네임"));
    await user.type(screen.getByLabelText("닉네임"), "민지");
    await user.click(screen.getByRole("button", { name: "저장" }));
    const card = await screen.findByRole("region", { name: "내 프로필" });
    expect(within(card).getByText("민지")).toBeInTheDocument();
    expect(within(card).getByText("FIELD AGENT ID")).toBeInTheDocument();
    expect(within(card).getByText("OPS.")).toBeInTheDocument();
    expect(within(card).getByText(/^\d{2}$/)).toBeInTheDocument();
    expect(card.querySelector("svg[data-barcode]")?.querySelectorAll("rect").length).toBeGreaterThan(20);
    expect(within(card).getByText("신입 주민")).toBeInTheDocument();
    // 게스트는 유저 코드가 대시 (사용자 2026-10-19)
    expect(within(card).getByText("-".repeat(14))).toBeInTheDocument();
    expect(within(card).getByRole("meter", { name: "경험치" })).toHaveAttribute("aria-valuenow", "0");
    await user.click(screen.getByRole("button", { name: "수정" }));
    const name = screen.getByLabelText("닉네임");
    await user.clear(name);
    await user.type(name, "서린");
    await user.click(screen.getByRole("button", { name: "저장" }));
    const after = await screen.findByRole("region", { name: "내 프로필" });
    expect(within(after).getByText("서린")).toBeInTheDocument();
  });

  it("persona section is titled 내 페르소나 without the 나만 보여요 hint", () => {
    renderApp("/profile");
    expect(screen.getByRole("heading", { name: "내 페르소나" })).toBeInTheDocument();
    expect(screen.queryByText("나만 보여요.")).not.toBeInTheDocument();
  });

  it("a persona folder shows a rectangular ID photo, not a round avatar", () => {
    seedProfile({ guest: false, characters: [{ id: "c1", name: "한서린", intro: "", personality: "", photo: null }] });
    renderApp("/profile");
    const folder = screen.getByRole("button", { name: "한서린 편집" });
    expect(folder.querySelector("[data-photo-shape='id']")).not.toBeNull();
    expect(folder.querySelector("[data-photo-shape='circle']")).toBeNull();
    expect(folder.querySelector("[data-photo-shape='id']")).toHaveTextContent("?");
    expect(within(folder).getByText(`No.${idNumber("c1")}`)).toBeInTheDocument();
  });

  it("the add button is a dashed folder at the end of the persona list", () => {
    seedProfile({ guest: false });
    renderApp("/profile");
    const list = screen.getByRole("list", { name: "내 페르소나" });
    expect(within(list).getByRole("button", { name: "페르소나 추가" })).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /추가/ })).toHaveLength(1);
  });
});

describe("home keyboard navigation", () => {
  it("ArrowDown then Enter goes to 방 들어가기", async () => {
    const user = userEvent.setup();
    seedProfile();
    renderApp("/");
    await user.keyboard("{ArrowDown}{Enter}");
    expect(loc()).toBe("/rooms");
  });

  it("Enter alone selects the first item", async () => {
    const user = userEvent.setup();
    seedProfile();
    renderApp("/");
    await user.keyboard("{Enter}");
    expect(loc()).toBe("/create");
  });

  it("as a guest, clicking 방 만들기 goes straight to /create", async () => {
    const user = userEvent.setup();
    renderApp("/");
    await user.click(screen.getByRole("link", { name: /방 만들기/ }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(loc()).toBe("/create");
  });

  it("as a guest, ArrowDown then Enter goes straight to /rooms", async () => {
    const user = userEvent.setup();
    renderApp("/");
    await user.keyboard("{ArrowDown}{Enter}");
    expect(loc()).toBe("/rooms");
  });

  it("사건 일지 does not need a profile", async () => {
    const user = userEvent.setup();
    renderApp("/");
    await user.click(screen.getByRole("link", { name: /사건 일지/ }));
    expect(loc()).toBe("/replays");
  });
});

describe("room list", () => {
  const rows = async () => (await screen.findAllByRole("row")).slice(1);

  it("loads rooms from the API", async () => {
    seedProfile();
    renderApp("/rooms");
    expect(screen.getByText(/불러오는 중/)).toBeInTheDocument();
    expect(await rows()).toHaveLength(8);
    expect(net.listRooms).toHaveBeenCalled();
    expect(screen.getByText("오늘 밤의 마을")).toBeInTheDocument();
  });

  it("no theme column or filter (테마는 잠김, 사용자 2026-10-21); a mystery room shows its story in the mode cell", async () => {
    seedProfile();
    vi.mocked(net.listRooms).mockResolvedValue([
      ROOMS[0]!,
      { ...ROOMS[0]!, code: "MYST", name: "저택 사건", mode: "mystery", kind: "mystery", story: "저택 살인사건" },
    ]);
    renderApp("/rooms");
    const [, mystery] = await rows();
    expect(screen.queryByRole("columnheader", { name: "테마" })).not.toBeInTheDocument();
    expect(screen.queryByLabelText("테마")).not.toBeInTheDocument();
    expect(screen.queryByText("안개 마을")).not.toBeInTheDocument();
    // 모드 칸: 일반 · 클래식 / 스토리 · 이야기 제목 (사용자 2026-10-21, 이름 2026-10-22)
    expect(within(mystery!).getByText("스토리 · 저택 살인사건")).toBeInTheDocument();
  });

  it("mode reads 일반 · 클래식; the host name sits right of 상태", async () => {
    seedProfile();
    vi.mocked(net.listRooms).mockResolvedValue([{ ...ROOMS[0]!, host: "하늘" }, { ...ROOMS[0]!, code: "BASI", mode: "basic", host: "" }]);
    renderApp("/rooms");
    const [classic, basic] = await rows();
    const headers = screen.getAllByRole("columnheader").map((h) => h.textContent);
    expect(headers.indexOf("방장")).toBe(headers.indexOf("상태") + 1);
    expect(within(classic!).getByText("일반 · 클래식")).toBeInTheDocument();
    expect(within(basic!).getByText("일반 · 베이직")).toBeInTheDocument();
    const cells = within(classic!).getAllByRole("cell").map((c) => c.textContent);
    expect(cells[cells.indexOf("대기 중") + 1]).toBe("하늘");
  });

  it("shows an error with retry, then the list once the server answers", async () => {
    const user = userEvent.setup();
    seedProfile();
    vi.mocked(net.listRooms).mockRejectedValueOnce(new NetError("network"));
    renderApp("/rooms");
    expect(await screen.findByRole("alert")).toHaveTextContent("방 목록을 불러오지 못했어요");
    await user.click(screen.getByRole("button", { name: "다시 시도" }));
    expect(await rows()).toHaveLength(8);
  });

  it("shows the empty state", async () => {
    seedProfile();
    vi.mocked(net.listRooms).mockResolvedValue([]);
    renderApp("/rooms");
    expect(await screen.findByText("지금 열린 방이 없어요. 직접 방을 만들어 보세요.")).toBeInTheDocument();
  });

  it("polls again about every 3 seconds", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      seedProfile();
      renderApp("/rooms");
      await vi.waitFor(() => expect(net.listRooms).toHaveBeenCalledTimes(1));
      await vi.advanceTimersByTimeAsync(3100);
      expect(vi.mocked(net.listRooms).mock.calls.length).toBeGreaterThanOrEqual(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("private tab shows only private rooms", async () => {
    const user = userEvent.setup();
    seedProfile();
    renderApp("/rooms");
    expect(await rows()).toHaveLength(8);
    await user.click(screen.getByLabelText("비공개"));
    expect(await rows()).toHaveLength(4);
    (await rows()).forEach((r) => expect(r).toHaveTextContent("비공개"));
  });

  it("'대기 중인 방만' hides full and in-game rooms", async () => {
    const user = userEvent.setup();
    seedProfile();
    renderApp("/rooms");
    await rows();
    await user.click(screen.getByLabelText("대기 중인 방만"));
    (await rows()).forEach((r) => expect(r).toHaveTextContent("대기 중"));
    expect(await rows()).toHaveLength(5);
  });

  it("disables in-game rooms; full rooms offer 관전하기 instead (사용자 2026-10-23)", async () => {
    seedProfile();
    renderApp("/rooms");
    await rows();
    expect(screen.getByRole("button", { name: "안개 낀 항구 관전하기" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "동아리 모임 들어가기" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "퇴근 후 한 판 들어가기" })).toBeDisabled();
  });

  it("the server checks the password: wrong shows a message, right enters", async () => {
    const user = userEvent.setup();
    seedProfile();
    const room = new FakeRoom({ code: "KLMN", visibility: "private", seats: [seat("h1", "민지")] });
    vi.mocked(net.joinByCode).mockRejectedValueOnce(new NetError("wrong_password")).mockResolvedValueOnce(room as never);
    renderApp("/rooms");
    await rows();
    await user.click(screen.getByRole("button", { name: "우리끼리 한 판 들어가기" }));
    // 데이터 고지 없이 비밀번호만, 버튼은 [입장] [취소] 순서 (사용자 2026-10-21)
    expect(screen.queryByText(/OpenAI로 전송/)).not.toBeInTheDocument();
    expect(screen.queryByLabelText("위 내용을 확인했습니다")).not.toBeInTheDocument();
    const enter = screen.getByRole("button", { name: "입장" });
    expect(enter.parentElement!.firstElementChild).toBe(enter);
    const input = screen.getByLabelText("비밀번호");
    await user.type(input, "9999");
    await user.click(enter);
    expect(await screen.findByText("비밀번호가 맞지 않아요.")).toBeInTheDocument();
    expect(loc()).toBe("/rooms");
    await user.clear(input);
    await user.type(input, "1234{Enter}");
    await waitFor(() => expect(loc()).toBe("/r/KLMN"));
    expect(net.joinByCode).toHaveBeenLastCalledWith("KLMN", expect.objectContaining({ id: "test-id" }), { password: "1234" });
  });

  it("Escape closes the password dialog and returns focus", async () => {
    const user = userEvent.setup();
    seedProfile();
    renderApp("/rooms");
    await rows();
    const trigger = screen.getByRole("button", { name: "우리끼리 한 판 들어가기" });
    await user.click(trigger);
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(trigger).toHaveFocus();
  });

  it("모드 filter shows only basic rooms", async () => {
    const user = userEvent.setup();
    seedProfile();
    renderApp("/rooms");
    await rows();
    await user.selectOptions(screen.getByLabelText("모드"), "basic");
    expect(await rows()).toHaveLength(2);
    (await rows()).forEach((r) => expect(r).toHaveTextContent("베이직"));
    await user.selectOptions(screen.getByLabelText("모드"), "classic");
    expect(await rows()).toHaveLength(6);
    (await rows()).forEach((r) => expect(r).toHaveTextContent("클래식"));
  });

  it("joins by code through the join screen (no password bypass)", async () => {
    const user = userEvent.setup();
    seedProfile();
    renderApp("/rooms");
    await user.type(screen.getByLabelText("초대 코드"), "abcd");
    await user.click(screen.getByRole("button", { name: "참가" }));
    expect(loc()).toBe("/r/ABCD");
    expect(await screen.findByRole("button", { name: "마을로 들어가기" })).toBeDisabled();
    expect(net.joinByCode).not.toHaveBeenCalled();
  });
});

/** 직업 구성 칸을 "마피아 2 · 의사 1 · 경찰 1 · 시민 4" 로 읽는다 */
const compText = () =>
  Array.from(screen.getByTestId("composition").querySelectorAll("[data-role]"))
    .map((r) => `${r.getAttribute("data-role")} ${r.getAttribute("data-count")}`)
    .join(" · ");

describe("room create", () => {
  it("role preview follows capacity", async () => {
    const user = userEvent.setup();
    seedProfile();
    renderApp("/create/mafia");
    const comp = compText;
    expect(comp()).toBe("마피아 2 · 의사 1 · 경찰 1 · 시민 4");
    await user.click(screen.getByLabelText("5명"));
    expect(comp()).toBe("마피아 1 · 의사 1 · 경찰 1 · 시민 2");
    await user.click(screen.getByLabelText("7명"));
    expect(comp()).toBe("마피아 2 · 의사 1 · 경찰 1 · 시민 3");
  });

  it("the role mix starts at the table and the host can change it; citizens are the rest (사용자 2026-10-21)", async () => {
    const user = userEvent.setup();
    seedProfile();
    renderApp("/create/mafia");
    const box = screen.getByRole("group", { name: "직업 구성" });
    expect(within(box).queryByText(/미리보기/)).not.toBeInTheDocument();
    expect(compText()).toBe("마피아 2 · 의사 1 · 경찰 1 · 시민 4");
    expect(within(box).queryByRole("button", { name: "기본값으로" })).not.toBeInTheDocument();
    await user.click(within(box).getByRole("button", { name: "마피아 늘리기" }));
    expect(compText()).toBe("마피아 3 · 의사 1 · 경찰 1 · 시민 3");
    // 8명에서 마피아 4는 나머지와 같아서 안 된다
    expect(within(box).getByRole("button", { name: "마피아 늘리기" })).toBeDisabled();
    await user.click(within(box).getByRole("button", { name: "의사 줄이기" }));
    expect(compText()).toBe("마피아 3 · 의사 0 · 경찰 1 · 시민 4");
    expect(within(box).getByRole("button", { name: "의사 줄이기" })).toBeDisabled();
    expect(within(box).getByText("설정한 정원보다 적은 인원으로 시작하면 시민 배역 수가 줄어들어요.")).toBeInTheDocument();
    await user.click(within(box).getByRole("button", { name: "기본값으로" }));
    expect(compText()).toBe("마피아 2 · 의사 1 · 경찰 1 · 시민 4");
    // 인원을 바꾸면 그 인원의 기본값
    await user.click(within(box).getByRole("button", { name: "마피아 줄이기" }));
    await user.click(screen.getByLabelText("6명"));
    expect(compText()).toBe("마피아 2 · 의사 1 · 경찰 1 · 시민 2");
    expect(within(box).getByRole("button", { name: "마피아 줄이기" })).toBeEnabled();
    await user.click(within(box).getByRole("button", { name: "마피아 줄이기" }));
    expect(within(box).getByRole("button", { name: "마피아 줄이기" })).toBeDisabled();
  });

  it("mode switch changes the role preview", async () => {
    const user = userEvent.setup();
    seedProfile();
    renderApp("/create/mafia");
    expect(screen.getByRole("radio", { name: "클래식" })).toBeChecked();
    await user.click(screen.getByLabelText("베이직"));
    expect(compText()).toBe("마피아 2 · 시민 6");
    await user.click(screen.getByLabelText("5명"));
    expect(compText()).toBe("마피아 1 · 시민 4");
    await user.click(screen.getByLabelText("클래식"));
    expect(compText()).toBe("마피아 1 · 의사 1 · 경찰 1 · 시민 2");
  });

  it("the mafia form has no mode picker any more (chosen on the previous step); 방식 = 베이직 | 클래식 | 스토리", async () => {
    seedProfile();
    renderApp("/create/mafia");
    expect(screen.queryByRole("group", { name: "모드" })).not.toBeInTheDocument();
    const sub = screen.getByRole("group", { name: "마피아 모드" });
    expect(within(sub).getByRole("radio", { name: "클래식" })).toBeChecked();
    expect(within(sub).getByRole("radio", { name: /스토리/ })).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByRole("link", { name: /뒤로|모드 고르기/ })).toHaveAttribute("href", "/create");
  });

  it("스토리 is locked: not selectable, shows a note when activated", async () => {
    const user = userEvent.setup();
    seedProfile();
    renderApp("/create/mafia");
    const story = screen.getByRole("radio", { name: /스토리/ });
    expect(story).not.toBeDisabled();
    expect(story).toHaveAttribute("aria-disabled", "true");
    expect(screen.queryByText("곧 열려요")).not.toBeInTheDocument();
    await user.click(screen.getByText("스토리"));
    expect(screen.getByText("곧 열려요")).toBeInTheDocument();
    expect(story).not.toBeChecked();
    expect(screen.getByRole("radio", { name: "클래식" })).toBeChecked();
    expect(compText()).toBe("마피아 2 · 의사 1 · 경찰 1 · 시민 4");
  });

  it("map row is locked in classic and hidden in basic; 특수 규칙 stays locked", async () => {
    const user = userEvent.setup();
    seedProfile();
    renderApp("/create/mafia");
    await user.click(screen.getByRole("tab", { name: "상세" }));
    expect(screen.getByRole("switch", { name: "맵 사용" })).toBeDisabled();
    expect(screen.getByText("특수 규칙")).toBeInTheDocument();
    expect(screen.getByText("암전 · 침묵 · 랜덤 버프/디버프")).toBeInTheDocument();
    await user.click(screen.getByLabelText("베이직"));
    expect(screen.queryByText("맵")).not.toBeInTheDocument();
    expect(screen.queryByRole("switch")).not.toBeInTheDocument();
    expect(screen.getByText("특수 규칙")).toBeInTheDocument();
  });

  it("테마 is locked like 맵·특수 규칙: shows 안개 마을 with 준비 중, nothing to pick (사용자 2026-10-21)", async () => {
    const user = userEvent.setup();
    seedProfile();
    renderApp("/create/mafia");
    await user.click(screen.getByRole("tab", { name: "상세" }));
    const row = screen.getByRole("group", { name: "테마" });
    expect(row).toHaveTextContent("안개 마을");
    expect(row).toHaveTextContent("준비 중");
    expect(within(row).queryByRole("radio")).not.toBeInTheDocument();
  });

  it("password field only for private, needs 4 digits", async () => {
    const user = userEvent.setup();
    seedProfile();
    renderApp("/create/mafia");
    expect(screen.queryByLabelText("비밀번호")).not.toBeInTheDocument();
    await user.click(screen.getByLabelText("비공개"));
    await user.type(screen.getByLabelText("비밀번호"), "12a3");
    expect(screen.getByLabelText("비밀번호")).toHaveValue("123");
    await user.click(screen.getByRole("button", { name: "방 만들기" }));
    expect(loc()).toBe("/create/mafia");
    await user.type(screen.getByLabelText("비밀번호"), "4");
    vi.mocked(net.createRoom).mockResolvedValue(new FakeRoom({ code: "WXYA", seats: [seat("h1", "민지")] }) as never);
    await user.click(screen.getByRole("button", { name: "방 만들기" }));
    await waitFor(() => expect(loc()).toBe("/r/WXYA"));
  });

  it("posts the chosen settings and the profile to the server", async () => {
    const user = userEvent.setup();
    seedProfile();
    vi.mocked(net.createRoom).mockResolvedValue(new FakeRoom({ code: "QQQQ", seats: [seat("h1", "민지")] }) as never);
    renderApp("/create/mafia");
    await user.clear(screen.getByLabelText("방 이름"));
    await user.type(screen.getByLabelText("방 이름"), "내 방");
    await user.click(screen.getByLabelText("베이직"));
    await user.click(screen.getByLabelText("5명"));
    await user.click(screen.getByRole("button", { name: "방 만들기" }));
    await waitFor(() => expect(loc()).toBe("/r/QQQQ"));
    expect(net.createRoom).toHaveBeenCalledWith(
      { name: "내 방", visibility: "public", mode: "basic", theme: "fog-village", capacity: 5, nightSec: 30, daySec: 180 },
      { id: "test-id", nickname: "민지", photo: null },
    );
  });

  it("a changed role mix is sent with the room; the default mix is not", async () => {
    const user = userEvent.setup();
    seedProfile();
    vi.mocked(net.createRoom).mockResolvedValue(new FakeRoom({ code: "QQQQ", seats: [seat("h1", "민지")] }) as never);
    renderApp("/create/mafia");
    await user.click(screen.getByRole("button", { name: "경찰 줄이기" }));
    await user.click(screen.getByRole("button", { name: "방 만들기" }));
    await waitFor(() => expect(loc()).toBe("/r/QQQQ"));
    expect(vi.mocked(net.createRoom).mock.calls.at(-1)![0]).toMatchObject({ roles: { mafia: 2, doctor: 1, police: 0 } });
  });

  it("shows a server failure under the button and stays on the page", async () => {
    const user = userEvent.setup();
    seedProfile();
    vi.mocked(net.createRoom).mockRejectedValue(new NetError("network"));
    renderApp("/create/mafia");
    await user.click(screen.getByRole("button", { name: "방 만들기" }));
    expect(await screen.findByText(/서버에 연결하지 못했어요/)).toBeInTheDocument();
    expect(loc()).toBe("/create/mafia");
  });
});

describe("placeholders", () => {
  it.each(["/terms", "/privacy", "/nope"])("%s renders with a home link", (p) => {
    renderApp(p);
    expect(screen.getByRole("link", { name: "홈으로" })).toBeInTheDocument();
  });
});

// 이용약관·개인정보처리방침 (사용자 2026-12-08 "이용약관과 개인정보처리방침 문서 너가 써야해"). 예전엔 "준비 중이에요"
describe("legal pages", () => {
  it("/terms shows the articles, not a placeholder", () => {
    renderApp("/terms");
    expect(screen.getByRole("heading", { level: 1, name: "이용약관" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: /제1조/ })).toBeInTheDocument();
    expect(screen.queryByText("준비 중이에요.")).not.toBeInTheDocument();
  });

  it("/privacy shows the overseas transfer table to OpenAI", () => {
    renderApp("/privacy");
    expect(screen.getByRole("heading", { level: 1, name: "개인정보처리방침" })).toBeInTheDocument();
    const tables = screen.getAllByRole("table");
    expect(tables.some((t) => t.textContent?.includes("OpenAI"))).toBe(true);
  });

  // 표 감싸개는 키보드로 스크롤할 수 있고 앞 제목을 이름으로 쓴다 (리뷰 2026-12-08)
  it("table wrappers are focusable regions named after the section", () => {
    renderApp("/privacy");
    const region = screen.getByRole("region", { name: "4. 개인정보의 국외 이전" });
    expect(region).toHaveAttribute("tabindex", "0");
    expect(within(region).getByRole("table")).toHaveTextContent("방장이 입력한 AI 플레이어 소개·성격");
  });

  it("parser skips only a real separator line and names a table without a heading 표", () => {
    const withSep = parseLegal("| a | b |\n|:--|---:|\n| 1 | 2 |\n");
    expect(withSep.blocks).toEqual([{ kind: "table", head: ["a", "b"], rows: [["1", "2"]], label: "표" }]);
    const noSep = parseLegal("## 표 제목\n| a | b |\n| 1 | 2 |\n| 3 | 4 |\n");
    expect(noSep.blocks[1]).toEqual({ kind: "table", head: ["a", "b"], rows: [["1", "2"], ["3", "4"]], label: "표 제목" });
  });
});
