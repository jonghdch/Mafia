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

  // 게임 중 뒤로 가기·탭 닫기는 한 번 묻는다. 방장이 실수로 뒤로 가면 판 전체가 닫혔다 (점검 2026-12-08).
  // [나가기] 버튼과 같은 문구. 관전자·대기실·끝난 판은 묻지 않는다
  const onRoomPage = !!state.code && pathname.toUpperCase() === `/r/${state.code}`.toUpperCase();
  const inGame = onRoomPage && !state.spectator && state.phase !== "" && state.phase !== "ended";
  const isHost = state.mySeatId !== null && state.mySeatId === state.hostId;
  useEffect(() => {
    if (!inGame) return;
    const ask = isHost ? "방장이 나가면 방이 닫히고 모든 참가자가 퇴장 처리돼요. 나갈까요?" : "게임을 나가도 자리는 유지되며, 내 차례는 시간 초과로 넘어가요. 나갈까요?";
    // 같은 주소의 기록을 하나 더 쌓아 두고, 뒤로 가기로 그 기록이 빠지면 묻는다
    window.history.pushState(window.history.state, "", window.location.href);
    let leaving = false;
    const onPop = () => {
      if (leaving) return;
      if (window.confirm(ask)) {
        leaving = true;
        window.history.back();
      } else {
        window.history.pushState(window.history.state, "", window.location.href);
      }
    };
    const onUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("popstate", onPop);
    window.addEventListener("beforeunload", onUnload);
    return () => {
      window.removeEventListener("popstate", onPop);
      window.removeEventListener("beforeunload", onUnload);
    };
  }, [inGame, isHost]);

  return null;
}
