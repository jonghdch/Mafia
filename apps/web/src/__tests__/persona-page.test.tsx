import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PROFILE_KEY, idCode } from "../lib/profile";
import { TEST_ACCOUNT_CODE, renderApp, seedProfile } from "../test/utils";

afterEach(() => vi.restoreAllMocks());

const loc = () => screen.getByTestId("loc").textContent;
const stored = () => JSON.parse(window.localStorage.getItem(PROFILE_KEY) ?? "null");
const card = () => screen.getByRole("region", { name: "요원증 미리보기" });
const SAVE_FAILED = "저장하지 못했어요. 브라우저 저장 공간을 확인해 주세요.";
const seraph = { id: "c1", name: "한서린", intro: "항구 마을 잡화점 주인", personality: "말이 많다", photo: null };

describe("persona page", () => {
  it("a folder opens its persona page with the fields filled in", async () => {
    const user = userEvent.setup();
    seedProfile({ guest: false, characters: [seraph] });
    renderApp("/profile");
    await user.click(screen.getByRole("button", { name: "한서린 편집" }));
    expect(loc()).toBe("/persona/c1");
    expect(screen.getByLabelText("이름")).toHaveValue("한서린");
    expect(screen.getByLabelText("한 줄 소개")).toHaveValue("항구 마을 잡화점 주인");
    expect(screen.getByLabelText("성격·말투")).toHaveValue("말이 많다");
  });

  it("photo buttons are 사진 업로드 and 기본 이미지", () => {
    seedProfile({ guest: false, characters: [seraph] });
    renderApp("/persona/c1");
    expect(screen.getByRole("button", { name: "사진 업로드" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "기본 이미지" })).toBeInTheDocument();
  });

  it("the photo preview in the picker is a 3:4 ID-photo rectangle", () => {
    seedProfile({ guest: false, characters: [seraph] });
    const { container } = renderApp("/persona/c1");
    const preview = container.querySelector("[data-photo-shape='id']") as HTMLElement;
    expect(preview).not.toBeNull();
    expect(preview.style.width).toBe("120px");
    expect(preview.style.height).toBe("160px");
  });

  it("character counts sit on the label row, right of the label", () => {
    seedProfile({ guest: false, characters: [seraph] });
    renderApp("/persona/c1");
    const label = screen.getByText("한 줄 소개", { selector: "label" });
    const count = screen.getByText("12 / 40");
    expect(count.parentElement).toBe(label.parentElement);
    expect(label.compareDocumentPosition(count) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByText("1~12자").parentElement).toBe(screen.getByText("이름", { selector: "label" }).parentElement);
    expect(screen.getByText("5 / 200").parentElement).toBe(
      screen.getByText("성격·말투", { selector: "label" }).parentElement,
    );
  });

  it("저장 and 삭제 sit under the card preview; there is no 취소", () => {
    seedProfile({ guest: false, characters: [seraph] });
    renderApp("/persona/c1");
    expect(within(card()).getByRole("button", { name: "저장" })).toBeInTheDocument();
    expect(within(card()).getByRole("button", { name: "삭제" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "취소" })).not.toBeInTheDocument();
  });

  it("저장 under the card still submits the form", async () => {
    const user = userEvent.setup();
    seedProfile({ guest: false, characters: [seraph] });
    renderApp("/persona/c1");
    const name = screen.getByLabelText("이름");
    await user.clear(name);
    await user.type(name, "강도윤");
    await user.click(within(card()).getByRole("button", { name: "저장" }));
    await waitFor(() => expect(loc()).toBe("/profile"));
    expect(stored().characters[0].name).toBe("강도윤");
  });

  it("canceling the delete confirm keeps the persona", async () => {
    const user = userEvent.setup();
    seedProfile({ guest: false, characters: [seraph] });
    renderApp("/persona/c1");
    await user.click(screen.getByRole("button", { name: "삭제" }));
    const dialog = screen.getByRole("dialog", { name: "페르소나 삭제" });
    await user.click(within(dialog).getByRole("button", { name: "취소" }));
    expect(loc()).toBe("/persona/c1");
    expect(stored().characters).toHaveLength(1);
  });

  it("the persona card shows its photo front first, and flips to a back with stats instead of EXP", async () => {
    const user = userEvent.setup();
    seedProfile({ guest: false, characters: [seraph] });
    renderApp("/persona/c1");
    const front = within(card()).getByRole("group", { name: "카드 앞면" });
    expect(within(front).getByText("한서린")).toBeInTheDocument();
    expect(within(front).getByText("신입 주민")).toBeInTheDocument();
    expect(within(front).getByText("?")).toBeInTheDocument();
    expect(document.querySelector("[data-photo-shape='id']")).toHaveTextContent("?");
    expect(card().querySelector('[aria-label="카드 뒷면"]')).toHaveAttribute("aria-hidden", "true");
    await user.click(screen.getByRole("button", { name: "카드 뒤집기" }));
    const back = within(card()).getByRole("group", { name: "카드 뒷면" });
    expect(back).not.toHaveAttribute("aria-hidden");
    for (const label of ["HP", "STR", "INT", "LUK"]) {
      expect(within(back).getByRole("meter", { name: label })).toBeInTheDocument();
    }
    expect(within(back).queryByRole("meter", { name: "경험치" })).not.toBeInTheDocument();
    expect(back.querySelector("[data-photo-shape]")).toBeNull();
    await user.click(screen.getByRole("button", { name: "카드 뒤집기" }));
    expect(within(card()).getByRole("group", { name: "카드 앞면" })).toBeInTheDocument();
  });

  it("logged in, persona cards show the user code on both sides and keep the barcode", async () => {
    const user = userEvent.setup();
    seedProfile({ guest: false, characters: [seraph] });
    renderApp("/persona/c1");
    const front = within(card()).getByRole("group", { name: "카드 앞면" });
    // 계정 코드 (사용자 2026-10-28 "계정에 묶어야지") — 브라우저 프로필 ID 에서 만든 값이 아니다
    expect(within(front).getByText(TEST_ACCOUNT_CODE)).toBeInTheDocument();
    expect(within(front).queryByText(idCode("test-id"))).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "카드 뒤집기" }));
    const back = within(card()).getByRole("group", { name: "카드 뒷면" });
    expect(within(back).getByText(TEST_ACCOUNT_CODE)).toBeInTheDocument();
    expect(back.querySelector("svg[data-barcode]")).not.toBeNull();
  });

  it("the ID card preview follows what you type", async () => {
    const user = userEvent.setup();
    seedProfile({ guest: false, characters: [seraph] });
    renderApp("/persona/c1");
    const name = screen.getByLabelText("이름");
    await user.clear(name);
    await user.type(name, "강도윤");
    expect(within(card()).getAllByText("강도윤").length).toBeGreaterThan(0);
  });

  it("the dashed folder opens a new persona page and 저장 adds it once", async () => {
    const user = userEvent.setup();
    seedProfile({ guest: false });
    renderApp("/profile");
    await user.click(screen.getByRole("button", { name: "페르소나 추가" }));
    expect(loc()).toBe("/persona/new");
    expect(screen.queryByRole("button", { name: "삭제" })).not.toBeInTheDocument();
    await user.type(screen.getByLabelText("이름"), "한서린");
    const save = screen.getByRole("button", { name: "저장" });
    fireEvent.click(save);
    fireEvent.click(save);
    await waitFor(() => expect(loc()).toBe("/profile"));
    expect(stored().characters.map((c: { name: string }) => c.name)).toEqual(["한서린"]);
    expect(screen.getAllByText("한서린")).toHaveLength(1);
  });

  // 게스트는 페르소나를 만들거나 고칠 수 없다 (사용자 2026-10-23)
  it("a guest opening /persona/new or /persona/:id is sent back to the profile page", () => {
    seedProfile({ characters: [seraph] });
    const first = renderApp("/persona/new");
    expect(loc()).toBe("/profile");
    first.unmount();
    renderApp("/persona/c1");
    expect(loc()).toBe("/profile");
  });

  it("삭제 asks first, then removes the persona and keeps the nickname", async () => {
    const user = userEvent.setup();
    seedProfile({ guest: false, characters: [seraph] });
    renderApp("/persona/c1");
    await user.click(screen.getByRole("button", { name: "삭제" }));
    const dialog = screen.getByRole("dialog", { name: "페르소나 삭제" });
    await user.click(within(dialog).getByRole("button", { name: "삭제" }));
    await waitFor(() => expect(loc()).toBe("/profile"));
    expect(stored().characters).toEqual([]);
    expect(stored().nickname).toBe("민지");
  });

  it("leaving with unsaved changes asks first", async () => {
    const user = userEvent.setup();
    seedProfile({ guest: false, characters: [seraph] });
    renderApp("/persona/c1");
    await user.type(screen.getByLabelText("이름"), "!");
    await user.click(screen.getByRole("link", { name: "프로필" }));
    const dialog = screen.getByRole("dialog", { name: "저장하지 않고 나갈까요?" });
    expect(loc()).toBe("/persona/c1");
    await user.click(within(dialog).getByRole("button", { name: "나가기" }));
    expect(loc()).toBe("/profile");
    expect(stored().characters[0].name).toBe("한서린");
  });

  it("leaving without changes does not ask", async () => {
    const user = userEvent.setup();
    seedProfile({ guest: false, characters: [seraph] });
    renderApp("/persona/c1");
    await user.click(screen.getByRole("link", { name: "프로필" }));
    expect(loc()).toBe("/profile");
  });

  it("an unknown persona id shows a message", () => {
    seedProfile({ guest: false });
    renderApp("/persona/nope");
    expect(screen.getByText("찾을 수 없는 페르소나예요.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "프로필로" })).toBeInTheDocument();
  });

  // 버그: 삭제 저장이 실패하면 메모리에서 먼저 지워져 "찾을 수 없는 페르소나" 화면으로 바뀌었다
  it("a failed delete shows the error and keeps the persona", async () => {
    const user = userEvent.setup();
    seedProfile({ guest: false, characters: [seraph] });
    renderApp("/persona/c1");
    vi.spyOn(window.localStorage, "setItem").mockImplementation(() => {
      throw new Error("quota");
    });
    await user.click(screen.getByRole("button", { name: "삭제" }));
    await user.click(within(screen.getByRole("dialog", { name: "페르소나 삭제" })).getByRole("button", { name: "삭제" }));
    expect(screen.getByText(SAVE_FAILED)).toBeInTheDocument();
    expect(screen.queryByText("찾을 수 없는 페르소나예요.")).not.toBeInTheDocument();
    expect(screen.getByLabelText("이름")).toHaveValue("한서린");
    expect(loc()).toBe("/persona/c1");
  });

  it("a storage failure shows an error and stays", async () => {
    const user = userEvent.setup();
    seedProfile({ guest: false, characters: [seraph] });
    renderApp("/persona/c1");
    vi.spyOn(window.localStorage, "setItem").mockImplementation(() => {
      throw new Error("quota");
    });
    await user.click(screen.getByRole("button", { name: "저장" }));
    expect(screen.getByText(SAVE_FAILED)).toBeInTheDocument();
    expect(loc()).toBe("/persona/c1");
  });
});

describe("profile mode", () => {
  it("[수정] under the card opens the same page with only photo and nickname", async () => {
    const user = userEvent.setup();
    seedProfile({ guest: false });
    renderApp("/profile");
    await user.click(screen.getByRole("button", { name: "수정" }));
    expect(loc()).toBe("/profile/edit");
    expect(screen.getByRole("heading", { name: "프로필 수정" })).toBeInTheDocument();
    expect(screen.getByLabelText("닉네임")).toHaveValue("민지");
    expect(screen.queryByLabelText("한 줄 소개")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "삭제" })).not.toBeInTheDocument();
  });

  it("saving a new nickname updates the card and keeps personas", async () => {
    const user = userEvent.setup();
    seedProfile({ guest: false, characters: [seraph] });
    renderApp("/profile/edit");
    const nick = screen.getByLabelText("닉네임");
    await user.clear(nick);
    await user.type(nick, "서린");
    expect(within(card()).getByText("서린")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "저장" }));
    await waitFor(() => expect(loc()).toBe("/profile"));
    expect(within(screen.getByRole("region", { name: "내 프로필" })).getByText("서린")).toBeInTheDocument();
    expect(stored().characters).toHaveLength(1);
  });

  it("a guest can still change the nickname; 저장 is off until it is valid", async () => {
    const user = userEvent.setup();
    renderApp("/profile");
    await user.click(screen.getByRole("button", { name: "수정" }));
    expect(screen.getByRole("heading", { name: "프로필 수정" })).toBeInTheDocument();
    expect((screen.getByLabelText("닉네임") as HTMLInputElement).value).toMatch(/^게스트\d{6}$/);
    await user.clear(screen.getByLabelText("닉네임"));
    expect(screen.getByRole("button", { name: "저장" })).toBeDisabled();
    await user.type(screen.getByLabelText("닉네임"), "민지");
    expect(screen.getByRole("button", { name: "저장" })).toBeEnabled();
  });

  it("an old ?next= link goes there after saving", async () => {
    const user = userEvent.setup();
    seedProfile({ guest: false });
    renderApp("/profile/edit?next=/rooms");
    await user.click(screen.getByRole("button", { name: "저장" }));
    await waitFor(() => expect(loc()).toBe("/rooms"));
  });
});

describe("card buttons", () => {
  it("수정 and 프로필 공유 sit under the card; 공유 is off for a guest", () => {
    renderApp("/profile");
    expect(screen.getByRole("button", { name: "프로필 공유" })).toBeDisabled();
  });
});
