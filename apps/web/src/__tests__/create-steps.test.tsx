import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as net from "../lib/net";
import * as scenarios from "../lib/scenarios";
import { FakeRoom, seat } from "../test/fakeRoom";
import { renderApp, seedProfile } from "../test/utils";

// 방 만들기를 단계로 나눈다 (사용자 2026-10-20):
// 1) 마피아 / 머더 미스터리 카드 → 2) 마피아 = 지금의 방 만들기, 머더 미스터리 = 테마별 이야기 카드 → 3) 이야기를 고르면 방 만들기
const loc = () => screen.getByTestId("loc").textContent;

afterEach(() => {
  vi.restoreAllMocks();
});

describe("room create: step 1 picks the kind", () => {
  it("shows two picture cards, 일반 and 스토리 (사용자 2026-10-22)", async () => {
    seedProfile();
    renderApp("/create");
    const cards = screen.getByRole("list", { name: "모드 고르기" });
    const links = within(cards).getAllByRole("link");
    expect(links.map((l) => l.textContent)).toEqual(["일반", "스토리"]);
    expect(links[0]).toHaveAttribute("href", "/create/mafia");
    expect(links[1]).toHaveAttribute("href", "/create/mystery");
  });

  it("마피아 goes to the room form", async () => {
    const user = userEvent.setup();
    seedProfile();
    renderApp("/create");
    await user.click(screen.getByRole("link", { name: "일반" }));
    expect(loc()).toBe("/create/mafia");
    expect(screen.getByRole("group", { name: "마피아 모드" })).toBeInTheDocument();
  });
});

describe("room create: murder mystery stories", () => {
  it("with no stories yet, says so", async () => {
    vi.spyOn(scenarios, "fetchScenarios").mockResolvedValue([]);
    seedProfile();
    renderApp("/create/mystery");
    expect(await screen.findByText("아직 열린 이야기가 없어요")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /뒤로|모드 고르기/ })).toHaveAttribute("href", "/create");
  });

  it("groups story cards by theme; picking one opens the room form for that story", async () => {
    vi.spyOn(scenarios, "fetchScenarios").mockResolvedValue([
      { id: "s1", title: "등대지기의 마지막 밤", theme: { id: "harbor", label: "항구" }, summary: "폭풍이 몰아친 밤", players: { min: 5, max: 7 } },
      { id: "s2", title: "저택의 초대장", theme: { id: "mansion", label: "저택" }, summary: "초대받은 여섯 명", players: { min: 6, max: 6 } },
    ]);
    const user = userEvent.setup();
    seedProfile();
    renderApp("/create/mystery");
    const harbor = await screen.findByRole("region", { name: "항구" });
    expect(within(harbor).getByRole("link", { name: /등대지기의 마지막 밤/ })).toHaveAttribute("href", "/create/mystery/s1");
    expect(screen.getByRole("region", { name: "저택" })).toBeInTheDocument();
    await user.click(within(harbor).getByRole("link", { name: /등대지기의 마지막 밤/ }));
    expect(loc()).toBe("/create/mystery/s1");
    expect(await screen.findByText("등대지기의 마지막 밤")).toBeInTheDocument();
    expect(screen.getByLabelText("방 이름")).toBeInTheDocument();
    // 정원은 이야기의 인원 범위만
    const cap = screen.getByRole("group", { name: "인원" });
    expect(within(cap).getAllByRole("radio").map((r) => r.getAttribute("value"))).toEqual(["5", "6", "7"]);
    expect(screen.getByRole("button", { name: "방 만들기" })).toBeEnabled();
    expect(screen.getByRole("link", { name: /뒤로|스토리 고르기/ })).toHaveAttribute("href", "/create/mystery");
  });

  it("an unknown story id shows a not-found message with a way back", async () => {
    vi.spyOn(scenarios, "fetchScenarios").mockResolvedValue([]);
    seedProfile();
    renderApp("/create/mystery/nope");
    expect(await screen.findByText("없는 이야기예요")).toBeInTheDocument();
  });

  it("a failed story fetch says so", async () => {
    vi.spyOn(scenarios, "fetchScenarios").mockRejectedValue(new Error("down"));
    seedProfile();
    renderApp("/create/mystery");
    expect(await screen.findByText("스토리를 불러오지 못했어요")).toBeInTheDocument();
  });

  // 카드 왼쪽 위 상자 = 인원 (사용자 2026-11-24 "테스트 박스 말고 4~5로 넣어", 2026-11-26 "무조건 5명이서 할 수 있게")
  it("the card box shows the player count, not 테스트", async () => {
    vi.spyOn(scenarios, "fetchScenarios").mockResolvedValue([
      { id: "test-mansion", title: "저택 살인사건", theme: { id: "mansion", label: "저택" }, summary: "폭풍우 치는 밤", players: { min: 5, max: 5 }, test: true },
    ]);
    seedProfile();
    renderApp("/create/mystery");
    const link = await screen.findByRole("link", { name: /저택 살인사건/ });
    expect(within(link).getByText("5명")).toBeInTheDocument();
    expect(within(link).queryByText("테스트")).toBeNull();
    expect(within(link).getByText("폭풍우 치는 밤")).toBeInTheDocument();
  });

  it("[방 만들기] creates a mystery room with the story and capacity, then opens it", async () => {
    vi.spyOn(scenarios, "fetchScenarios").mockResolvedValue([
      { id: "test-mansion", title: "저택 살인사건", theme: { id: "mansion", label: "저택" }, summary: "", players: { min: 5, max: 5 }, test: true },
    ]);
    const room = new FakeRoom({ code: "MYST", kind: "mystery", story: "저택 살인사건", seats: [seat("h1", "민지")] });
    const create = vi.spyOn(net, "createRoom").mockResolvedValue(room as never);
    const user = userEvent.setup();
    seedProfile();
    renderApp("/create/mystery/test-mansion");
    await screen.findByRole("group", { name: "인원" });
    await user.click(screen.getByRole("button", { name: "방 만들기" }));
    await waitFor(() => expect(create).toHaveBeenCalled());
    expect(create.mock.calls[0]![0]).toEqual({
      kind: "mystery", name: "저택 살인사건", visibility: "public", scenarioId: "test-mansion", capacity: 5, talkMode: "text",
    });
    await waitFor(() => expect(loc()).toBe("/r/MYST"));
  });

  // 머피아(범인 쪽 살인)는 없앴다 (사용자 2026-11-17 "범인이 유저를 죽이지는 못하게 하자")
  // 인원은 이야기가 정한 5명 고정 — 고르는 칸 없이 "5명"만 보인다 (사용자 2026-11-26 "무조건 5명이서 할 수 있게")
  it("there is no 머피아 choice; the story's fixed count shows as 5명 with nothing to pick", async () => {
    vi.spyOn(scenarios, "fetchScenarios").mockResolvedValue([
      { id: "test-mansion", title: "저택 살인사건", theme: { id: "mansion", label: "저택" }, summary: "", players: { min: 5, max: 5 }, test: true },
    ]);
    seedProfile();
    renderApp("/create/mystery/test-mansion");
    const cap = await screen.findByRole("group", { name: "인원" });
    expect(screen.queryByRole("group", { name: "머피아" })).toBeNull();
    expect(within(cap).getByText("5명")).toBeInTheDocument();
    expect(within(cap).queryAllByRole("radio")).toEqual([]);
  });
});
