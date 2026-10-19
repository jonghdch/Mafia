import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { RECORD_KEY } from "../lib/personaRecord";
import { renderApp, seedProfile } from "../test/utils";

describe("game screen preview (dev only)", () => {
  it("opens the in-game screens without a server and switches phase and role", async () => {
    const user = userEvent.setup();
    seedProfile({ characters: [{ id: "c1", name: "한서린", intro: "", personality: "", photo: null }] });
    renderApp("/dev/game");
    const bar = await screen.findByRole("region", { name: "미리보기 설정" });

    // 처음은 직업 확인. 준비 완료를 누르면 첫 밤으로 넘어간다
    await user.click(await screen.findByRole("button", { name: "준비 완료" }));
    // 넘어가기 전에는 준비 취소가 보인다
    expect(screen.getByRole("button", { name: "준비 취소" })).toBeInTheDocument();
    expect(await screen.findByText(/1일째 · 밤/, {}, { timeout: 4000 })).toBeInTheDocument();
    expect(within(bar).getByLabelText("단계")).toHaveValue("night");

    await user.selectOptions(within(bar).getByLabelText("단계"), "night");
    await user.selectOptions(within(bar).getByLabelText("내 직업"), "mafia");
    expect(await screen.findByLabelText("마피아 제안")).toBeInTheDocument();

    await user.selectOptions(within(bar).getByLabelText("단계"), "ended");
    expect(await screen.findByRole("table")).toBeInTheDocument();
    // 미리보기는 전적을 남기지 않는다
    expect(window.localStorage.getItem(RECORD_KEY)).toBeNull();
  }, 10_000);

  it("관전자로 보기 renders the public read-only view", async () => {
    const user = userEvent.setup();
    seedProfile();
    renderApp("/dev/game");
    const bar = await screen.findByRole("region", { name: "미리보기 설정" });
    await user.selectOptions(within(bar).getByLabelText("단계"), "discussion");
    expect(await screen.findByRole("textbox", { name: "발언" })).toBeInTheDocument();
    await user.click(within(bar).getByLabelText("관전자로 보기"));
    expect(await screen.findByText("관전 중")).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    await user.selectOptions(within(bar).getByLabelText("단계"), "role_reveal");
    expect(await screen.findByText("참가자들이 직업을 확인하는 중이에요")).toBeInTheDocument();
  });

  it("has a mode select and the new phases, and counts down from the real length of the chosen phase", async () => {
    const user = userEvent.setup();
    seedProfile();
    renderApp("/dev/game");
    const bar = await screen.findByRole("region", { name: "미리보기 설정" });
    const phase = within(bar).getByLabelText("단계");
    const mode = within(bar).getByLabelText("모드");
    const timer = () => screen.getByLabelText("남은 시간");
    const phaseOptions = () => within(phase).getAllByRole("option").map((o) => o.getAttribute("value"));

    // 기본은 클래식: 새 단계가 모두 있다
    expect(mode).toHaveValue("classic");
    expect(phaseOptions()).toEqual(["role_reveal", "night", "morning", "free_talk", "discussion", "vote", "last_words", "final_vote", "ended"]);
    // 클래식 기본: 밤 1분 · 자유발언 1:54 · 토론 1:16 · 투표 0:30 · 최후의 발언 1:00 · 찬반 0:20
    for (const [value, text] of [
      ["night", "1:00"], ["free_talk", "1:54"], ["discussion", "1:16"], ["vote", "0:30"], ["last_words", "1:00"], ["final_vote", "0:20"],
    ] as const) {
      await user.selectOptions(phase, value);
      expect(await screen.findByLabelText("남은 시간")).toHaveTextContent(`남은 시간 ${text}`);
    }
    await user.selectOptions(phase, "last_words");
    expect(await screen.findByText("솔님의 최후의 발언 중이에요")).toBeInTheDocument();
    await user.selectOptions(phase, "final_vote");
    expect(await screen.findByRole("group", { name: "찬반 투표" })).toBeInTheDocument();
    await user.selectOptions(phase, "discussion");
    expect(await screen.findByRole("group", { name: "의심 표시" })).toBeInTheDocument();

    // 베이직: 클래식 전용 단계가 사라지고 길이도 베이직 기본값
    await user.selectOptions(mode, "basic");
    expect(phaseOptions()).toEqual(["role_reveal", "night", "morning", "discussion", "vote", "ended"]);
    expect(phase).toHaveValue("discussion");
    expect(screen.queryByRole("group", { name: "의심 표시" })).not.toBeInTheDocument();
    expect(timer()).toHaveTextContent("남은 시간 2:30");
    await user.selectOptions(phase, "night");
    expect(await screen.findByLabelText("남은 시간")).toHaveTextContent("남은 시간 0:30");
    await user.selectOptions(phase, "vote");
    expect(await screen.findByLabelText("남은 시간")).toHaveTextContent("남은 시간 0:30");
  }, 15_000);

  it("falls back from a classic-only phase when switching to basic", async () => {
    const user = userEvent.setup();
    seedProfile();
    renderApp("/dev/game");
    const bar = await screen.findByRole("region", { name: "미리보기 설정" });
    await user.selectOptions(within(bar).getByLabelText("단계"), "final_vote");
    await user.selectOptions(within(bar).getByLabelText("모드"), "basic");
    expect(within(bar).getByLabelText("단계")).toHaveValue("discussion");
  });
});
