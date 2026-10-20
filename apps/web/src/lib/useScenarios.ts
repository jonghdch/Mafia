import { useEffect, useState } from "react";
import { fetchScenarios, type ScenarioCard } from "./scenarios";

export type ScenariosState = { status: "loading" } | { status: "error" } | { status: "ok"; list: ScenarioCard[] };

/** 이야기 카드 목록을 서버에서 한 번 받아 온다 */
export function useScenarios(): ScenariosState {
  const [state, setState] = useState<ScenariosState>({ status: "loading" });
  useEffect(() => {
    const ctl = new AbortController();
    fetchScenarios(ctl.signal)
      .then((list) => setState({ status: "ok", list }))
      .catch((e) => {
        if ((e as { name?: string }).name !== "AbortError") setState({ status: "error" });
      });
    return () => ctl.abort();
  }, []);
  return state;
}
