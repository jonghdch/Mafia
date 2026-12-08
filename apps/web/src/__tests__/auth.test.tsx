import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AUTH_KEY } from "../lib/auth";
import { PROFILE_KEY } from "../lib/profile";
import { RESET_SENT } from "../pages/FindAccount";
import { NO_CODE } from "../components/IdCard";
import { idCode } from "../lib/profile";
import { renderApp, seedLogin, seedProfile } from "../test/utils";

// 로그인·회원가입·찾기 (사용자 2026-10-23)

let fetchMock: ReturnType<typeof vi.fn>;
const reply = (status: number, body?: unknown) =>
  Promise.resolve(new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { "content-type": "application/json" } }));
/** 경로별 응답. 부르지 않은 경로는 404 */
function routes(table: Record<string, (body: Record<string, unknown>) => Promise<Response>>) {
  fetchMock.mockImplementation((url: string, init?: RequestInit) => {
    const path = new URL(String(url), "http://x").pathname;
    const handler = table[path];
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
    return handler ? handler(body) : reply(404, { error: "not_found" });
  });
}
const calls = (path: string) => fetchMock.mock.calls.filter(([u]) => String(u).endsWith(path));
const loc = () => screen.getByTestId("loc").textContent;
const stored = () => JSON.parse(window.localStorage.getItem(PROFILE_KEY)!);

beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  routes({});
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("guest profile page", () => {
  it("has no persona add, shows why, and a 로그인 button to the login page", async () => {
    const user = userEvent.setup();
    seedProfile({ characters: [{ id: "c1", name: "한서린", intro: "", personality: "", photo: null }] });
    renderApp("/profile");
    expect(screen.queryByRole("button", { name: "페르소나 추가" })).not.toBeInTheDocument();
    expect(screen.getByText("게스트는 페르소나를 만들거나 고칠 수 없어요. 로그인하면 쓸 수 있어요.")).toBeInTheDocument();
    // 예전에 만든 페르소나는 보이지만 열 수 없다
    expect(screen.getByRole("button", { name: "한서린" })).toBeDisabled();
    expect(screen.queryByRole("button", { name: "로그아웃" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("link", { name: "로그인" }));
    expect(loc()).toBe("/login");
  });
});

describe("LOGIN_01", () => {
  it("has 아이디·비밀번호, one 로그인 button and links to 회원가입 and 아이디/비밀번호 찾기 only", () => {
    renderApp("/login");
    expect(screen.getByRole("heading", { name: "로그인" })).toBeInTheDocument();
    expect(screen.getByLabelText("아이디")).toBeInTheDocument();
    expect(screen.getByLabelText("비밀번호")).toHaveAttribute("type", "password");
    // 다른 로그인 수단 없음: 버튼은 로그인 하나
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual(["로그인"]);
    expect(screen.getByRole("button", { name: "로그인" })).toBeDisabled();
    const nav = screen.getByRole("navigation", { name: "계정" });
    expect(within(nav).getByRole("link", { name: "회원가입" })).toHaveAttribute("href", "/signup");
    expect(within(nav).getByRole("link", { name: "아이디/비밀번호 찾기" })).toHaveAttribute("href", "/find");
  });

  it("a wrong ID or password shows one message that does not say which", async () => {
    const user = userEvent.setup();
    routes({ "/api/auth/login": () => reply(401, { error: "invalid_credentials" }) });
    renderApp("/login");
    await user.type(screen.getByLabelText("아이디"), "minji_01");
    await user.type(screen.getByLabelText("비밀번호"), "wrong-pass");
    await user.click(screen.getByRole("button", { name: "로그인" }));
    expect(await screen.findByText("아이디 또는 비밀번호가 맞지 않아요.")).toBeInTheDocument();
    expect(loc()).toBe("/login");
  });

  it("logging in turns the guest into a member; 로그아웃 turns it back", async () => {
    const user = userEvent.setup();
    routes({
      "/api/auth/login": () => reply(200, { token: "tok-1", loginId: "minji_01", code: "LOGINCODE00001" }),
      "/api/auth/me": () => reply(200, { loginId: "minji_01", code: "LOGINCODE00001" }),
      "/api/auth/logout": () => reply(204),
    });
    renderApp("/login");
    await user.type(screen.getByLabelText("아이디"), "minji_01");
    await user.type(screen.getByLabelText("비밀번호"), "correct-horse");
    await user.click(screen.getByRole("button", { name: "로그인" }));
    await waitFor(() => expect(loc()).toBe("/profile"));
    expect(JSON.parse(window.localStorage.getItem(AUTH_KEY)!)).toEqual({ token: "tok-1", loginId: "minji_01", code: "LOGINCODE00001" });
    expect(stored().guest).toBe(false);
    // 카드 코드 = 서버가 준 계정 코드 (사용자 2026-10-28 "계정에 묶어야지")
    expect(screen.getByText("LOGINCODE00001")).toBeInTheDocument();
    expect(screen.queryByText(idCode(stored().id))).not.toBeInTheDocument();
    expect(screen.getByText("minji_01")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "페르소나 추가" })).toBeInTheDocument();
    expect(screen.queryByText(/게스트는 페르소나를/)).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "로그아웃" }));
    expect(window.localStorage.getItem(AUTH_KEY)).toBeNull();
    expect(stored().guest).toBe(true);
    expect(screen.queryByRole("button", { name: "페르소나 추가" })).not.toBeInTheDocument();
    await waitFor(() => expect(calls("/api/auth/logout")).toHaveLength(1));
    expect(calls("/api/auth/logout")[0]![1].headers).toMatchObject({ authorization: "Bearer tok-1" });
  });

  it("a session saved before account codes shows a dash, then the code the server gives", async () => {
    routes({ "/api/auth/me": () => reply(200, { loginId: "minji_01", code: "OLDSESSION0001" }) });
    seedProfile({ guest: false });
    seedLogin("minji_01", null);
    renderApp("/profile");
    expect(screen.getByText(NO_CODE)).toBeInTheDocument();
    expect(await screen.findByText("OLDSESSION0001")).toBeInTheDocument();
    expect(JSON.parse(window.localStorage.getItem(AUTH_KEY)!)).toEqual({ token: "test-token", loginId: "minji_01", code: "OLDSESSION0001" });
    expect(screen.queryByText(idCode(stored().id))).not.toBeInTheDocument();
  });

  it("a stored session the server no longer knows falls back to guest", async () => {
    routes({ "/api/auth/me": () => reply(401, { error: "unauthorized" }) });
    seedProfile({ guest: false });
    renderApp("/profile");
    await waitFor(() => expect(window.localStorage.getItem(AUTH_KEY)).toBeNull());
    expect(stored().guest).toBe(true);
    expect(await screen.findByText(/게스트는 페르소나를/)).toBeInTheDocument();
  });

  it("an unreachable server keeps the stored session", async () => {
    fetchMock.mockImplementation(() => Promise.reject(new TypeError("down")));
    seedProfile({ guest: false });
    renderApp("/profile");
    await waitFor(() => expect(calls("/api/auth/me")).toHaveLength(1));
    expect(window.localStorage.getItem(AUTH_KEY)).not.toBeNull();
    expect(screen.getByRole("button", { name: "로그아웃" })).toBeInTheDocument();
  });
});

describe("SIGNUP_01", () => {
  const AGREE = "만 14세 이상이며 이용약관과 개인정보처리방침에 동의합니다";
  const fill = async (user: ReturnType<typeof userEvent.setup>, v: { id?: string; pw?: string; pw2?: string; email?: string; agree?: boolean }) => {
    if (v.id) await user.type(screen.getByLabelText("아이디"), v.id);
    if (v.pw) await user.type(screen.getByLabelText("비밀번호"), v.pw);
    if (v.pw2) await user.type(screen.getByLabelText("비밀번호 확인"), v.pw2);
    if (v.email) await user.type(screen.getByLabelText("이메일"), v.email);
    if (v.agree) await user.click(screen.getByRole("checkbox", { name: AGREE }));
  };

  it("fields go 아이디 → 이메일 → 비밀번호 → 비밀번호 확인, and email has no hint (v2.66)", () => {
    renderApp("/signup");
    const order = Array.from(document.querySelectorAll("form label[for]")).map((l) => l.textContent);
    expect(order).toEqual(["아이디", "이메일", "비밀번호", "비밀번호 확인"]);
    expect(screen.queryByText("아이디를 찾을 때 써요.")).not.toBeInTheDocument();
  });

  it("checks each field: ID rule, password length, mismatch, email", async () => {
    const user = userEvent.setup();
    renderApp("/signup");
    const submit = screen.getByRole("button", { name: "가입하기" });
    expect(submit).toBeDisabled();
    await fill(user, { id: "Min", pw: "short", pw2: "shorx", email: "nope" });
    expect(screen.getByText("아이디는 4~20자로 입력해 주세요.")).toBeInTheDocument();
    expect(screen.getByText("비밀번호는 8~64자로 입력해 주세요.")).toBeInTheDocument();
    expect(screen.getByText("비밀번호가 서로 달라요.")).toBeInTheDocument();
    expect(screen.getByText("이메일 주소를 확인해 주세요.")).toBeInTheDocument();
    await user.type(screen.getByLabelText("아이디"), "ji");
    expect(screen.getByText("아이디는 영문 소문자, 숫자, 밑줄(_)만 쓸 수 있어요.")).toBeInTheDocument();
    expect(submit).toBeDisabled();
  });

  // 만 14세 이상 + 약관·처리방침 동의는 필수 (리뷰 2026-12-08). 동의 여부는 서버로 보내지 않는다
  it("the 14+/terms/privacy checkbox is required and not sent; success logs in and goes to the profile", async () => {
    const user = userEvent.setup();
    routes({
      "/api/auth/signup": () => reply(201, { token: "tok-2", loginId: "minji_01" }),
      "/api/auth/me": () => reply(200, { loginId: "minji_01" }),
    });
    renderApp("/signup");
    const terms = screen.getByRole("group", { name: "약관 동의" });
    expect(within(terms).getAllByRole("checkbox")).toHaveLength(1);
    const agree = within(terms).getByRole("checkbox", { name: AGREE });
    expect(agree).not.toBeChecked();
    expect(within(terms).getByRole("link", { name: "이용약관 보기" })).toHaveAttribute("href", "/terms");
    expect(within(terms).getByRole("link", { name: "개인정보처리방침 보기" })).toHaveAttribute("href", "/privacy");
    await fill(user, { id: "minji_01", pw: "correct-horse", pw2: "correct-horse", email: "minji@example.com" });
    const submit = screen.getByRole("button", { name: "가입하기" });
    // 칸이 모두 맞아도 동의 전에는 누를 수 없다
    expect(submit).toBeDisabled();
    await user.click(submit);
    expect(calls("/api/auth/signup")).toHaveLength(0);
    await user.click(agree);
    expect(submit).toBeEnabled();
    await user.click(agree);
    expect(submit).toBeDisabled();
    await user.click(agree);
    await user.click(submit);
    await waitFor(() => expect(loc()).toBe("/profile"));
    const [, init] = calls("/api/auth/signup")[0]!;
    expect(JSON.parse(String(init.body))).toEqual({ loginId: "minji_01", password: "correct-horse", email: "minji@example.com" });
    expect(stored().guest).toBe(false);
  });

  it("a taken ID shows under the ID field", async () => {
    const user = userEvent.setup();
    routes({ "/api/auth/signup": () => reply(409, { error: "login_id_taken" }) });
    renderApp("/signup");
    await fill(user, { id: "minji_01", pw: "correct-horse", pw2: "correct-horse", email: "minji@example.com", agree: true });
    await user.click(screen.getByRole("button", { name: "가입하기" }));
    expect(await screen.findByText("이미 쓰고 있는 아이디예요. 다른 아이디를 골라 주세요.")).toBeInTheDocument();
    expect(screen.getByLabelText("아이디")).toHaveAttribute("aria-invalid", "true");
  });
});

describe("FIND_01", () => {
  it("아이디 찾기 shows masked IDs for the email, or says there is none", async () => {
    const user = userEvent.setup();
    routes({
      "/api/auth/find-id": (b) => reply(200, { loginIds: b.email === "minji@example.com" ? ["mi*****1"] : [] }),
    });
    renderApp("/find");
    expect(screen.getByRole("radio", { name: "아이디 찾기" })).toBeChecked();
    await user.type(screen.getByLabelText("가입한 이메일"), "minji@example.com");
    await user.click(screen.getByRole("button", { name: "아이디 찾기" }));
    expect(await screen.findByText("mi*****1")).toBeInTheDocument();
    await user.clear(screen.getByLabelText("가입한 이메일"));
    await user.type(screen.getByLabelText("가입한 이메일"), "none@example.com");
    await user.click(screen.getByRole("button", { name: "아이디 찾기" }));
    expect(await screen.findByText("그 이메일로 가입한 아이디가 없어요.")).toBeInTheDocument();
  });

  it("after IDs are found the main button becomes 비밀번호 찾기 and opens the reset tab (v2.68)", async () => {
    const user = userEvent.setup();
    routes({ "/api/auth/find-id": () => reply(200, { loginIds: ["mi*****1"] }) });
    renderApp("/find");
    await user.type(screen.getByLabelText("가입한 이메일"), "minji@example.com");
    await user.click(screen.getByRole("button", { name: "아이디 찾기" }));
    await screen.findByText("mi*****1");
    expect(screen.queryByRole("button", { name: "아이디 찾기" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "로그인하러 가기" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "비밀번호 찾기" }));
    expect(loc()).toBe("/find?tab=password");
    expect(screen.getByRole("radio", { name: "비밀번호 재설정" })).toBeChecked();
  });

  it("비밀번호 재설정 always shows the same sent message", async () => {
    const user = userEvent.setup();
    routes({ "/api/auth/reset-request": () => reply(200, { ok: true }) });
    renderApp("/find");
    await user.click(screen.getByRole("radio", { name: "비밀번호 재설정" }));
    expect(loc()).toBe("/find?tab=password");
    await user.type(screen.getByLabelText("아이디"), "nobody_here");
    await user.click(screen.getByRole("button", { name: "재설정 링크 받기" }));
    expect(await screen.findByText(RESET_SENT)).toBeInTheDocument();
    expect(RESET_SENT).toBe("가입한 이메일로 재설정 링크를 보냈어요.");
    expect(JSON.parse(String(calls("/api/auth/reset-request")[0]![1].body))).toEqual({ loginId: "nobody_here" });
  });

  it("a rate limit says to wait", async () => {
    const user = userEvent.setup();
    routes({ "/api/auth/find-id": () => reply(429, { error: "too_many_requests" }) });
    renderApp("/find");
    await user.type(screen.getByLabelText("가입한 이메일"), "minji@example.com");
    await user.click(screen.getByRole("button", { name: "아이디 찾기" }));
    expect(await screen.findByText("요청이 너무 많아요. 1분 뒤에 다시 시도해 주세요.")).toBeInTheDocument();
  });
});

describe("RESET_01", () => {
  it("without a token asks to request again", () => {
    renderApp("/reset");
    expect(screen.getByText("링크가 올바르지 않아요. 비밀번호 재설정을 다시 요청해 주세요.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "다시 요청하기" })).toHaveAttribute("href", "/find?tab=password");
  });

  it("sets a new password with the token, then logs this browser out", async () => {
    const user = userEvent.setup();
    routes({
      "/api/auth/reset": () => reply(200, { ok: true }),
      "/api/auth/me": () => reply(200, { loginId: "minji_01" }),
      "/api/auth/logout": () => reply(204),
    });
    seedProfile();
    seedLogin();
    renderApp("/reset?token=abc");
    await user.type(screen.getByLabelText("새 비밀번호"), "brand-new-pass");
    await user.type(screen.getByLabelText("새 비밀번호 확인"), "brand-new-pasx");
    expect(screen.getByText("비밀번호가 서로 달라요.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "비밀번호 바꾸기" })).toBeDisabled();
    await user.clear(screen.getByLabelText("새 비밀번호 확인"));
    await user.type(screen.getByLabelText("새 비밀번호 확인"), "brand-new-pass");
    await user.click(screen.getByRole("button", { name: "비밀번호 바꾸기" }));
    expect(await screen.findByText("비밀번호를 바꿨어요. 새 비밀번호로 로그인해 주세요.")).toBeInTheDocument();
    expect(JSON.parse(String(calls("/api/auth/reset")[0]![1].body))).toEqual({ token: "abc", password: "brand-new-pass" });
    expect(window.localStorage.getItem(AUTH_KEY)).toBeNull();
  });

  it("a used or expired link says so", async () => {
    const user = userEvent.setup();
    routes({ "/api/auth/reset": () => reply(400, { error: "invalid_token" }) });
    renderApp("/reset?token=used");
    await user.type(screen.getByLabelText("새 비밀번호"), "brand-new-pass");
    await user.type(screen.getByLabelText("새 비밀번호 확인"), "brand-new-pass");
    await user.click(screen.getByRole("button", { name: "비밀번호 바꾸기" }));
    expect(await screen.findByText("링크가 만료됐거나 이미 쓴 링크예요. 비밀번호 재설정을 다시 요청해 주세요.")).toBeInTheDocument();
  });
});
