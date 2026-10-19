import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as scenarios from "../lib/scenarios";
import { renderApp, seedProfile } from "../test/utils";

// 방 만들기를 단계로 나눈다 (사용자 2026-10-20):
// 1) 마피아 / 머더 미스터리 카드 → 2) 마피아 = 지금의 방 만들기, 머더 미스터리 = 테마별 이야기 카드 → 3) 이야기를 고르면 방 만들기
const loc = () => screen.getByTestId("loc").textContent;

afterEach(() => {
  vi.restoreAllMocks();
});

describe("room create: step 1 picks the kind", () => {
  it("shows two picture cards, 마피아 and 머더 미스터리", async () => {
    seedProfile();
    renderApp("/create");
    const cards = screen.getByRole("list", { name: "모드 고르기" });
    const links = within(cards).getAllByRole("link");
    expect(links.map((l) => l.textContent)).toEqual(["마피아", "머더 미스터리"]);
    expect(links[0]).toHaveAttribute("href", "/create/mafia");
    expect(links[1]).toHaveAttribute("href", "/create/mystery");
  });

  it("마피아 goes to the room form", async () => {
    const user = userEvent.setup();
    seedProfile();
    renderApp("/create");
    await user.click(screen.getByRole("link", { name: "마피아" }));
    expect(loc()).toBe("/create/mafia");
    expect(screen.getByRole("group", { name: "마피아 방식" })).toBeInTheDocument();
  });
});

describe("room create: murder mystery stories", () => {
  it("with no stories yet, says so", async () => {
    vi.spyOn(scenarios, "listScenarios").mockReturnValue([]);
    seedProfile();
    renderApp("/create/mystery");
    expect(screen.getByText("아직 열린 이야기가 없어요")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /뒤로|모드 고르기/ })).toHaveAttribute("href", "/create");
  });

  it("groups story cards by theme; picking one opens the room form for that story", async () => {
    vi.spyOn(scenarios, "listScenarios").mockReturnValue([
      { id: "s1", title: "등대지기의 마지막 밤", theme: { id: "harbor", label: "항구" }, summary: "폭풍이 몰아친 밤", players: { min: 5, max: 7 }, hard: true },
      { id: "s2", title: "저택의 초대장", theme: { id: "mansion", label: "저택" }, summary: "초대받은 여섯 명", players: { min: 6, max: 6 }, hard: false },
    ]);
    const user = userEvent.setup();
    seedProfile();
    renderApp("/create/mystery");
    const harbor = screen.getByRole("region", { name: "항구" });
    expect(within(harbor).getByRole("link", { name: /등대지기의 마지막 밤/ })).toHaveAttribute("href", "/create/mystery/s1");
    expect(screen.getByRole("region", { name: "저택" })).toBeInTheDocument();
    await user.click(within(harbor).getByRole("link", { name: /등대지기의 마지막 밤/ }));
    expect(loc()).toBe("/create/mystery/s1");
    expect(screen.getByText("등대지기의 마지막 밤")).toBeInTheDocument();
    expect(screen.getByLabelText("방 이름")).toBeInTheDocument();
    // 정원은 이야기의 인원 범위만
    const cap = screen.getByRole("group", { name: "정원" });
    expect(within(cap).getAllByRole("radio").map((r) => r.getAttribute("value"))).toEqual(["5", "6", "7"]);
    // 서버가 아직 머더 미스터리 방을 못 만든다
    expect(screen.getByRole("button", { name: "방 만들기" })).toBeDisabled();
    expect(screen.getByText("곧 열려요")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /뒤로|이야기 고르기/ })).toHaveAttribute("href", "/create/mystery");
  });

  it("the host picks team/solo and difficulty; 어려움 only when the story has evidence choices (사용자 2026-10-20)", async () => {
    vi.spyOn(scenarios, "listScenarios").mockReturnValue([
      { id: "s1", title: "등대지기의 마지막 밤", theme: { id: "harbor", label: "항구" }, summary: "", players: { min: 5, max: 7 }, hard: true },
      { id: "s2", title: "저택의 초대장", theme: { id: "mansion", label: "저택" }, summary: "", players: { min: 6, max: 6 }, hard: false },
    ]);
    const user = userEvent.setup();
    seedProfile();
    renderApp("/create/mystery/s1");
    const match = screen.getByRole("group", { name: "대결 방식" });
    expect(within(match).getByRole("radio", { name: "팀전" })).toBeChecked();
    await user.click(within(match).getByLabelText("개인전"));
    expect(within(match).getByRole("radio", { name: "개인전" })).toBeChecked();
    const diff = screen.getByRole("group", { name: "난이도" });
    expect(within(diff).getByRole("radio", { name: "보통" })).toBeChecked();
    await user.click(within(diff).getByLabelText("어려움"));
    expect(within(diff).getByRole("radio", { name: "어려움" })).toBeChecked();
  });

  it("어려움 is locked for a story without evidence choices", async () => {
    vi.spyOn(scenarios, "listScenarios").mockReturnValue([
      { id: "s2", title: "저택의 초대장", theme: { id: "mansion", label: "저택" }, summary: "", players: { min: 6, max: 6 }, hard: false },
    ]);
    seedProfile();
    renderApp("/create/mystery/s2");
    const diff = screen.getByRole("group", { name: "난이도" });
    expect(within(diff).getByRole("radio", { name: /어려움/ })).toHaveAttribute("aria-disabled", "true");
  });

  it("an unknown story id shows a not-found message with a way back", async () => {
    vi.spyOn(scenarios, "listScenarios").mockReturnValue([]);
    seedProfile();
    renderApp("/create/mystery/nope");
    expect(screen.getByText("없는 이야기예요")).toBeInTheDocument();
  });
});
