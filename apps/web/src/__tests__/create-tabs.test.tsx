import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as net from "../lib/net";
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

const panelOf = (tab: string) => {
  const t = screen.getByRole("tab", { name: tab });
  return document.getElementById(t.getAttribute("aria-controls")!)!;
};

describe("room create tabs (사용자 2026-10-20)", () => {
  it("has 일반 / 상세 / 시간 in order, 일반 selected", () => {
    seedProfile();
    renderApp("/create/mafia");
    const list = screen.getByRole("tablist", { name: "방 설정" });
    const tabs = within(list).getAllByRole("tab");
    expect(tabs.map((t) => t.textContent)).toEqual(["일반", "상세", "시간"]);
    expect(tabs.map((t) => t.getAttribute("aria-selected"))).toEqual(["true", "false", "false"]);
    expect(tabs.map((t) => t.tabIndex)).toEqual([0, -1, -1]);
  });

  it("puts each control in its own panel", async () => {
    const user = userEvent.setup();
    seedProfile();
    renderApp("/create/mafia");
    const general = within(panelOf("일반"));
    expect(general.getByRole("group", { name: "공개 설정" })).toBeInTheDocument();
    expect(general.getByRole("group", { name: "마피아 모드" })).toBeInTheDocument();
    expect(general.getByRole("group", { name: "인원" })).toBeInTheDocument();
    expect(general.getByTestId("composition")).toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: "상세" }));
    const detail = within(panelOf("상세"));
    expect(detail.getByRole("group", { name: "특수 규칙" })).toBeInTheDocument();
    expect(detail.getByRole("switch", { name: "맵 사용" })).toBeDisabled();
    expect(detail.getByText("테마")).toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: "시간" }));
    const time = within(panelOf("시간"));
    expect(time.getByRole("listbox", { name: "밤 시간" })).toBeInTheDocument();
    expect(time.getByRole("listbox", { name: "낮 시간" })).toBeInTheDocument();
    expect(panelOf("일반")).toHaveAttribute("hidden");
  });

  it("moves with arrow keys, Home and End", async () => {
    const user = userEvent.setup();
    seedProfile();
    renderApp("/create/mafia");
    screen.getByRole("tab", { name: "일반" }).focus();
    await user.keyboard("{ArrowRight}");
    expect(screen.getByRole("tab", { name: "상세" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tab", { name: "상세" })).toHaveFocus();
    await user.keyboard("{End}");
    expect(screen.getByRole("tab", { name: "시간" })).toHaveAttribute("aria-selected", "true");
    await user.keyboard("{ArrowRight}");
    expect(screen.getByRole("tab", { name: "일반" })).toHaveAttribute("aria-selected", "true");
    await user.keyboard("{ArrowLeft}");
    expect(screen.getByRole("tab", { name: "시간" })).toHaveAttribute("aria-selected", "true");
    await user.keyboard("{Home}");
    expect(screen.getByRole("tab", { name: "일반" })).toHaveFocus();
  });

  it("keeps values when switching tabs", async () => {
    const user = userEvent.setup();
    seedProfile();
    renderApp("/create/mafia");
    await user.clear(screen.getByLabelText("방 이름"));
    await user.type(screen.getByLabelText("방 이름"), "내 방");
    await user.click(screen.getByRole("tab", { name: "시간" }));
    await user.click(within(screen.getByRole("listbox", { name: "밤 시간" })).getByRole("option", { name: "1분 30초" }));
    await user.click(screen.getByRole("tab", { name: "일반" }));
    expect(screen.getByLabelText("방 이름")).toHaveValue("내 방");
    await user.click(screen.getByRole("tab", { name: "시간" }));
    expect(within(screen.getByRole("listbox", { name: "밤 시간" })).getByRole("option", { selected: true })).toHaveTextContent("1분 30초");
  });

  it("returns to 일반 and shows the name error when submitting from another tab", async () => {
    const user = userEvent.setup();
    seedProfile();
    renderApp("/create/mafia");
    await user.clear(screen.getByLabelText("방 이름"));
    await user.click(screen.getByRole("tab", { name: "시간" }));
    await user.click(screen.getByRole("button", { name: "방 만들기" }));
    expect(screen.getByRole("tab", { name: "일반" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText(/방 이름은 1~20자/)).toBeVisible();
    expect(net.createRoom).not.toHaveBeenCalled();
  });
});
