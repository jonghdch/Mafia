import { act, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LOADING_DELAY_MS, LoadingScreen } from "../components/LoadingScreen";
import * as net from "../lib/net";
import { lazyPage } from "../lib/lazyPage";
import { RoomSession } from "../lib/roomSession";
import { FakeRoom } from "../test/fakeRoom";
import { renderApp, seedProfile } from "../test/utils";

// LOADING_01 (사용자 2026-10-23 "페이지 이동 중 로딩 시간동안 뜨는 화면")

vi.mock("../lib/net", async (orig) => ({
  ...(await orig<typeof import("../lib/net")>()),
  reconnect: vi.fn(),
}));

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("LoadingScreen", () => {
  it("stays hidden for the first 300ms so fast loads do not flash", () => {
    vi.useFakeTimers();
    render(<LoadingScreen />);
    act(() => void vi.advanceTimersByTime(LOADING_DELAY_MS - 1));
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    act(() => void vi.advanceTimersByTime(1));
    const status = screen.getByRole("status");
    expect(status).toHaveAttribute("aria-live", "polite");
    expect(status).toHaveTextContent("불러오는 중이에요");
    // v2.63: 상황 문구는 막대 아래에 눈에 보인다 (화면 읽기 전용이 아님)
    expect(screen.getByText("불러오는 중이에요")).not.toHaveClass("sr-only");
    // 머-피아 글자는 꾸밈이라 읽지 않는다
    expect(status.querySelector("[aria-hidden='true']")).toHaveTextContent("머-피아");
  });

  it("marks reduced motion when the user prefers it", () => {
    vi.useFakeTimers();
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: q.includes("reduce"), media: q, addEventListener() {}, removeEventListener() {} }));
    const first = render(<LoadingScreen />);
    act(() => void vi.advanceTimersByTime(LOADING_DELAY_MS));
    expect(screen.getByRole("status")).toHaveAttribute("data-reduced-motion", "true");
    first.unmount();
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} }));
    render(<LoadingScreen />);
    act(() => void vi.advanceTimersByTime(LOADING_DELAY_MS));
    expect(screen.getByRole("status")).not.toHaveAttribute("data-reduced-motion");
  });
});

describe("lazy pages", () => {
  it("show the loading screen while the page loads, then the page; once loaded it renders at once", async () => {
    let resolve!: (c: () => JSX.Element) => void;
    const Page = lazyPage(() => new Promise<() => JSX.Element>((r) => (resolve = r)), <LoadingScreen />);
    const tree = <Page />;
    const first = render(tree);
    expect(await screen.findByRole("status", {}, { timeout: 2000 })).toHaveTextContent("불러오는 중이에요");
    await act(async () => resolve(() => <h1>도착</h1>));
    expect(await screen.findByRole("heading", { name: "도착" })).toBeInTheDocument();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    first.unmount();
    render(tree);
    expect(screen.getByRole("heading", { name: "도착" })).toBeInTheDocument();
  });
});

describe("page navigation", () => {
  // 라우터는 이동을 transition 으로 처리한다. 새로 마운트되는 페이지 Suspense 라서 이전 화면에 붙잡히지 않고 로딩 화면이 뜬다
  it("navigating to a page that is still loading shows the loading screen instead of keeping the old page", async () => {
    const { MemoryRouter, Link, Route, Routes } = await import("react-router-dom");
    const Slow = lazyPage(() => new Promise<() => JSX.Element>(() => {}), <LoadingScreen />);
    render(
      <MemoryRouter initialEntries={["/"]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <Routes>
          <Route path="/" element={<Link to="/slow">가기</Link>} />
          <Route path="/slow" element={<Slow />} />
        </Routes>
      </MemoryRouter>,
    );
    await act(async () => screen.getByRole("link", { name: "가기" }).click());
    expect(screen.queryByRole("link", { name: "가기" })).not.toBeInTheDocument();
    expect(await screen.findByRole("status", {}, { timeout: 2000 })).toHaveTextContent("불러오는 중이에요");
  });
});

describe("room gate", () => {
  it("shows the loading screen while reconnecting to a room", async () => {
    vi.mocked(net.reconnect).mockReturnValue(new Promise(() => {}));
    seedProfile();
    net.saveToken("ABCD", "tok");
    renderApp("/r/ABCD");
    const label = await screen.findByText("다시 접속하는 중이에요", {}, { timeout: 2000 });
    expect(label.closest("[role='status']")).toHaveTextContent("머-피아");
  });

  it("a normal reconnect still finishes and shows the room", async () => {
    let finish: (r: FakeRoom) => void = () => {};
    vi.mocked(net.reconnect).mockReturnValue(new Promise((res) => (finish = res as (r: FakeRoom) => void)) as never);
    seedProfile();
    net.saveToken("ABCD", "tok");
    const session = new RoomSession();
    renderApp("/r/ABCD", session);
    await screen.findByText("다시 접속하는 중이에요", {}, { timeout: 2000 });
    const room = new FakeRoom({ code: "ABCD" });
    await act(async () => finish(room));
    expect(room.leave).not.toHaveBeenCalled();
    await act(async () => void (await new Promise((r) => setTimeout(r, 0))));
    expect(screen.queryByText("다시 접속하는 중이에요")).not.toBeInTheDocument();
  });

  // 버그: 재접속을 기다리다 방 화면을 떠났는데, 늦게 온 연결이 다시 방에 붙어 서버에는 방에 남았다
  it("leaving the page while reconnecting closes the late connection instead of joining", async () => {
    let finish: (r: FakeRoom) => void = () => {};
    vi.mocked(net.reconnect).mockReturnValue(new Promise((res) => (finish = res as (r: FakeRoom) => void)) as never);
    seedProfile();
    net.saveToken("ABCD", "tok");
    const session = new RoomSession();
    const view = renderApp("/r/ABCD", session);
    await screen.findByText("다시 접속하는 중이에요", {}, { timeout: 2000 });
    view.unmount();
    const late = new FakeRoom({ code: "ABCD" });
    await act(async () => finish(late));
    expect(late.leave).toHaveBeenCalled();
    expect(session.getState().connection).not.toBe("connected");
    expect(session.getState().code).not.toBe("ABCD");
  });
});
