import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Segmented } from "../components/Segmented";
import { compositionFor } from "../lib/rooms";
import { ROLE_TABLES } from "@mafia/engine";
import { renderApp, seedProfile } from "../test/utils";

afterEach(() => vi.restoreAllMocks());

const loc = () => screen.getByTestId("loc").textContent;
const SAVE_FAILED = "저장하지 못했어요. 브라우저 저장 공간을 확인해 주세요.";
const failStorage = () =>
  vi.spyOn(window.localStorage, "setItem").mockImplementation(() => {
    throw new Error("quota");
  });

describe("home keys while the setup dialog is open", () => {
  it("ArrowDown does not steal focus from the dialog input", async () => {
    const user = userEvent.setup();
    renderApp("/");
    await user.click(screen.getByRole("link", { name: /방 만들기/ }));
    const input = screen.getByLabelText("닉네임");
    expect(input).toHaveFocus();
    await user.keyboard("{ArrowDown}");
    expect(input).toHaveFocus();
  });
});

describe("storage failure", () => {
  it("setup dialog shows an error and stays open", async () => {
    const user = userEvent.setup();
    renderApp("/");
    await user.click(screen.getByRole("link", { name: /방 만들기/ }));
    await user.type(screen.getByLabelText("닉네임"), "민지");
    failStorage();
    await user.click(screen.getByRole("button", { name: "저장하고 계속" }));
    expect(screen.getByText(SAVE_FAILED)).toBeInTheDocument();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(loc()).toBe("/");
  });

  it("profile page shows an error and does not navigate", async () => {
    const user = userEvent.setup();
    seedProfile();
    renderApp("/profile?next=/rooms");
    await user.click(screen.getByRole("button", { name: "수정" }));
    expect(loc()).toBe("/profile/edit?next=%2Frooms");
    failStorage();
    await user.click(screen.getByRole("button", { name: "저장" }));
    expect(screen.getByText(SAVE_FAILED)).toBeInTheDocument();
    expect(loc()).toBe("/profile/edit?next=%2Frooms");
  });

});

describe("compositionFor", () => {
  it("returns the engine's table entry", () => {
    expect(compositionFor("classic", 6)).toBe(ROLE_TABLES.classic[6]);
    expect(compositionFor("basic", 8)).toBe(ROLE_TABLES.basic[8]);
  });
});

describe("Segmented locked option", () => {
  function Harness({ onLocked }: { onLocked: () => void }) {
    const [v, setV] = useState("a");
    return (
      <Segmented
        name="m"
        legend="모드"
        value={v}
        onChange={setV}
        onLockedClick={onLocked}
        options={[
          { value: "a", label: "A" },
          { value: "b", label: "B" },
          { value: "s", label: "스토리", locked: true },
        ]}
      />
    );
  }

  it("is focusable, aria-disabled, never selected, and reports clicks", async () => {
    const user = userEvent.setup();
    const onLocked = vi.fn();
    render(<Harness onLocked={onLocked} />);
    const locked = screen.getByRole("radio", { name: /스토리/ });
    expect(locked).toHaveAttribute("aria-disabled", "true");
    expect(locked).not.toBeDisabled();
    await user.click(locked);
    expect(onLocked).toHaveBeenCalledTimes(1);
    expect(locked).not.toBeChecked();
    expect(screen.getByRole("radio", { name: "A" })).toBeChecked();
  });

  it("arrow navigation landing on it and Enter both report", async () => {
    const user = userEvent.setup();
    const onLocked = vi.fn();
    render(<Harness onLocked={onLocked} />);
    screen.getByRole("radio", { name: "B" }).focus();
    await user.click(screen.getByRole("radio", { name: "B" }));
    onLocked.mockClear();
    await user.keyboard("{ArrowRight}");
    expect(onLocked).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("radio", { name: /스토리/ })).toHaveFocus();
    expect(screen.getByRole("radio", { name: "B" })).toBeChecked();
    await user.keyboard("{Enter}");
    expect(onLocked).toHaveBeenCalledTimes(2);
  });
});
