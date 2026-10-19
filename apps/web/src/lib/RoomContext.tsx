import { createContext, useContext, useMemo, useSyncExternalStore, type ReactNode } from "react";
import { RoomSession, type RoomActions, type RoomState } from "./roomSession";

interface RoomValue {
  state: RoomState;
  actions: RoomActions;
  session: RoomSession;
}

export const RoomContext = createContext<RoomValue | null>(null);

/** 연결한 방을 라우트 위에서 쥐고 있어서, 화면을 옮겨 다녀도 연결이 끊기지 않는다. */
export function RoomProvider({ children, session }: { children: ReactNode; session?: RoomSession }) {
  const s = useMemo(() => session ?? new RoomSession(), [session]);
  const state = useSyncExternalStore(s.subscribe, s.getState);
  const value = useMemo(() => ({ state, actions: s.actions, session: s }), [state, s]);
  return <RoomContext.Provider value={value}>{children}</RoomContext.Provider>;
}

export function useRoom(): RoomValue {
  const v = useContext(RoomContext);
  if (!v) throw new Error("RoomProvider 안에서만 쓸 수 있어요.");
  return v;
}
