import { useEffect, useRef } from "react";
import { useLocation } from "react-router-dom";
import { useRoom } from "../lib/RoomContext";

/**
 * 붙어 있는 방의 화면(`/r/:code`)을 떠나면 방에서도 나간다 (사용자 2026-10-21).
 * 전에는 연결이 라우트 위에 남아, 방장이 사건 일지·홈으로 가도 방이 그대로 열려 있었다.
 * 방 화면으로 "들어오는" 이동(방 만들기 → /r/:code)은 건드리지 않는다.
 */
export function RoomExitGuard() {
  const { pathname } = useLocation();
  const { state, actions } = useRoom();
  const prev = useRef(pathname);

  useEffect(() => {
    const from = prev.current;
    prev.current = pathname;
    if (!state.code) return;
    const roomPath = `/r/${state.code}`.toUpperCase();
    if (from.toUpperCase() === roomPath && pathname.toUpperCase() !== roomPath) void actions.leave();
  }, [pathname, state.code, actions]);

  return null;
}
