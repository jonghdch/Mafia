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
      { id: "s1", title: "등대지기의 마지막 밤", theme: { id: "harbor", label: "항구" }, summary: "폭풍이 몰아친 밤", players: { min: 5, max: 7 }, hard: true },
      { id: "s2", title: "저택의 초대장", theme: { id: "mansion", label: "저택" }, summary: "초대받은 여섯 명", players: { min: 6, max: 6 }, hard: false },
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
    expect(screen.getByRole("link", { name: /뒤로|이야기 고르기/ })).toHaveAttribute("href", "/create/mystery");
  });

  it("the host picks team/solo and difficulty; 어려움 only when the story has evidence choices (사용자 2026-10-20)", async () => {
    vi.spyOn(scenarios, "fetchScenarios").mockResolvedValue([
      { id: "s1", title: "등대지기의 마지막 밤", theme: { id: "harbor", label: "항구" }, summary: "", players: { min: 5, max: 7 }, hard: true },
      { id: "s2", title: "저택의 초대장", theme: { id: "mansion", label: "저택" }, summary: "", players: { min: 6, max: 6 }, hard: false },
    ]);
    const user = userEvent.setup();
    seedProfile();
    renderApp("/create/mystery/s1");
    const match = await screen.findByRole("group", { name: "대결 방식" });
    expect(within(match).getByRole("radio", { name: "팀전" })).toBeChecked();
    await user.click(within(match).getByLabelText("개인전"));
    expect(within(match).getByRole("radio", { name: "개인전" })).toBeChecked();
    const diff = screen.getByRole("group", { name: "난이도" });
    expect(within(diff).getByRole("radio", { name: "보통" })).toBeChecked();
    await user.click(within(diff).getByLabelText("어려움"));
    expect(within(diff).getByRole("radio", { name: "어려움" })).toBeChecked();
  });

  it("어려움 is locked for a story without evidence choices", async () => {
    vi.spyOn(scenarios, "fetchScenarios").mockResolvedValue([
      { id: "s2", title: "저택의 초대장", theme: { id: "mansion", label: "저택" }, summary: "", players: { min: 6, max: 6 }, hard: false },
    ]);
    seedProfile();
    renderApp("/create/mystery/s2");
    const diff = await screen.findByRole("group", { name: "난이도" });
    expect(within(diff).getByRole("radio", { name: /어려움/ })).toHaveAttribute("aria-disabled", "true");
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
    expect(await screen.findByText("이야기를 불러오지 못했어요")).toBeInTheDocument();
  });

  it("a test story is marked 테스트 on its card", async () => {
    vi.spyOn(scenarios, "fetchScenarios").mockResolvedValue([
      { id: "test-mansion", title: "테스트 저택", theme: { id: "mansion", label: "저택" }, summary: "", players: { min: 4, max: 6 }, hard: true, test: true },
    ]);
    seedProfile();
    renderApp("/create/mystery");
    const link = await screen.findByRole("link", { name: /테스트 저택/ });
    expect(within(link).getByText("테스트")).toBeInTheDocument();
  });

  it("[방 만들기] creates a mystery room with the story, match type and difficulty, then opens it", async () => {
    vi.spyOn(scenarios, "fetchScenarios").mockResolvedValue([
      { id: "test-mansion", title: "테스트 저택", theme: { id: "mansion", label: "저택" }, summary: "", players: { min: 4, max: 6 }, hard: true, test: true },
    ]);
    const room = new FakeRoom({ code: "MYST", kind: "mystery", story: "테스트 저택", seats: [seat("h1", "민지")] });
    const create = vi.spyOn(net, "createRoom").mockResolvedValue(room as never);
    const user = userEvent.setup();
    seedProfile();
    renderApp("/create/mystery/test-mansion");
    await user.click(within(await screen.findByRole("group", { name: "대결 방식" })).getByLabelText("개인전"));
    await user.click(within(screen.getByRole("group", { name: "인원" })).getByLabelText("4명"));
    await user.click(screen.getByRole("button", { name: "방 만들기" }));
    await waitFor(() => expect(create).toHaveBeenCalled());
    expect(create.mock.calls[0]![0]).toEqual({
      kind: "mystery", name: "테스트 저택", visibility: "public", scenarioId: "test-mansion", match: "solo", difficulty: "normal", capacity: 4, murder: false,
    });
    await waitFor(() => expect(loc()).toBe("/r/MYST"));
  });

  // 머피아 켜고 끄기 (사용자 2026-10-20 "모드 중 머피아라는 모드를 키고 끌 수 있게 해")
  it("머피아 on: only 6+ capacities, and it is sent with the room", async () => {
    vi.spyOn(scenarios, "fetchScenarios").mockResolvedValue([
      { id: "test-mansion", title: "테스트 저택", theme: { id: "mansion", label: "저택" }, summary: "", players: { min: 4, max: 6 }, hard: true, test: true },
    ]);
    const room = new FakeRoom({ code: "MYST", kind: "mystery", story: "테스트 저택", seats: [seat("h1", "민지")] });
    const create = vi.spyOn(net, "createRoom").mockResolvedValue(room as never);
    const user = userEvent.setup();
    seedProfile();
    renderApp("/create/mystery/test-mansion");
    const murder = await screen.findByRole("group", { name: "머피아" });
    expect(within(murder).getByRole("radio", { name: "끔" })).toBeChecked();
    await user.click(within(screen.getByRole("group", { name: "인원" })).getByLabelText("4명"));
    await user.click(within(murder).getByLabelText("켬"));
    const cap = screen.getByRole("group", { name: "인원" });
    // 이 이야기는 최대 6명이라 남는 선택지가 하나뿐 → 글자로만 보인다
    expect(within(cap).queryByRole("radio", { name: "4명" })).toBeNull();
    expect(cap).toHaveTextContent("6명");
    await user.click(screen.getByRole("button", { name: "방 만들기" }));
    await waitFor(() => expect(create).toHaveBeenCalled());
    expect(create.mock.calls[0]![0]).toMatchObject({ murder: true, capacity: 6 });
  });

  it("머피아 is locked when the story cannot seat 6", async () => {
    vi.spyOn(scenarios, "fetchScenarios").mockResolvedValue([
      { id: "small", title: "작은 집", theme: { id: "mansion", label: "저택" }, summary: "", players: { min: 4, max: 5 }, hard: false },
    ]);
    seedProfile();
    renderApp("/create/mystery/small");
    const murder = await screen.findByRole("group", { name: "머피아" });
    expect(within(murder).getByRole("radio", { name: /켬/ })).toHaveAttribute("aria-disabled", "true");
  });
});
