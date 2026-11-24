import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { AiCard } from "../components/AiCard";

// AI 카드 앞면도 사진이 카드 전체인 페르소나 카드 (사용자 2026-11-04 "ai도 앞면 만들어서 PersonaCard / front로 캐릭터 사진 볼 수 있게")
describe("AiCard", () => {
  it("shows the character photo on a persona front, labeled as AI, without a play record", () => {
    render(<AiCard id="ai1" name="여울" photo="/ai/yeoul.jpg" />);
    const front = screen.getByRole("group", { name: "카드 앞면" });
    expect(front.querySelector("img")).toHaveAttribute("src", "/ai/yeoul.jpg");
    expect(within(front).getByText("여울")).toBeInTheDocument();
    expect(within(front).getByText("AI 플레이어")).toBeInTheDocument();
    expect(front).not.toHaveTextContent("판 ·");
  });

  it("flips to the ID card with the same name and AI title", async () => {
    const user = userEvent.setup();
    render(<AiCard id="ai1" name="여울" photo="/ai/yeoul.jpg" />);
    await user.click(screen.getByRole("button", { name: "카드 뒤집기" }));
    const back = screen.getByRole("group", { name: "카드 뒷면" });
    expect(back).toHaveTextContent("FIELD AGENT ID");
    expect(back).toHaveTextContent("AI 플레이어");
  });

  it("shows the first letter when there is no photo or the file fails to load", () => {
    const { rerender } = render(<AiCard id="ai1" name="안개" photo={null} flippable={false} />);
    expect(screen.getByRole("group", { name: "카드 앞면" })).toHaveTextContent("안");
    rerender(<AiCard id="ai1" name="여울" photo="/ai/none.jpg" flippable={false} />);
    const front = screen.getByRole("group", { name: "카드 앞면" });
    fireEvent.error(front.querySelector("img")!);
    expect(front.querySelector("img")).toBeNull();
    expect(front).toHaveTextContent("여");
  });

  it("can be front only", () => {
    render(<AiCard id="ai1" name="여울" photo={null} flippable={false} />);
    expect(screen.queryByRole("button", { name: "카드 뒤집기" })).not.toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "카드 뒷면" })).not.toBeInTheDocument();
  });
});
