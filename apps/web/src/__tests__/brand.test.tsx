import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderApp, seedProfile } from "../test/utils";

// 프로젝트(사이트) 이름 = 머피아 (사용자 2026-10-20). 게임 모드 이름 "마피아"는 그대로
describe("brand", () => {
  it("home heading says 머-피아 (사용자 2026-10-22), the browser tab 머피아", () => {
    seedProfile();
    renderApp("/");
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("머-피아");
    expect(document.title).toBe("머피아");
  });

  it("other pages end the tab title with 머피아", () => {
    seedProfile();
    renderApp("/create");
    expect(document.title).toBe("방 만들기 · 머피아");
    // 모드 카드는 일반 / 스토리 (사용자 2026-10-22)
    expect(screen.getByRole("link", { name: "일반" })).toBeInTheDocument();
  });
});
