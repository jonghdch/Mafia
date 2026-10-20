import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderApp, seedProfile } from "../test/utils";

// 프로젝트(사이트) 이름 = 머피아 (사용자 2026-10-20). 게임 모드 이름 "마피아"는 그대로
describe("brand", () => {
  it("home heading and the browser tab say 머피아", () => {
    seedProfile();
    renderApp("/");
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("머피아");
    expect(document.title).toBe("머피아");
  });

  it("other pages end the tab title with 머피아", () => {
    seedProfile();
    renderApp("/create");
    expect(document.title).toBe("방 만들기 · 머피아");
    // 모드 카드의 "마피아"는 게임 모드라 바꾸지 않는다
    expect(screen.getByRole("link", { name: "마피아" })).toBeInTheDocument();
  });
});
