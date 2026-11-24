import { fireEvent, render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Avatar } from "../components/Avatar";

describe("Avatar", () => {
  it("falls back to the initial when the photo file cannot load", () => {
    // AI 캐릭터 사진은 저장소에 없어 서버에 파일이 없을 수 있다 (사용자 2026-11-04)
    const { container, rerender } = render(<Avatar photo="/ai/none.jpg" name="여울" />);
    fireEvent.error(container.querySelector("img")!);
    expect(container.querySelector("img")).toBeNull();
    expect(container.textContent).toBe("여");
    // 다른 사진으로 바뀌면 다시 시도한다
    rerender(<Avatar photo="/ai/other.jpg" name="여울" />);
    expect(container.querySelector("img")).not.toBeNull();
  });
});
