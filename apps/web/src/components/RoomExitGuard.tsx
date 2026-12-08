import { useEffect, useRef } from "react";
import { LEAVE_GUEST_TEXT, LEAVE_HOST_TEXT } from "../lib/gameText";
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
  // 방장 여부는 재접속 직후 늦게 정해지므로 ref 로 읽어 기록을 다시 쌓지 않게 한다
  const hostRef = useRef(isHost);
  hostRef.current = isHost;
  // 같은 주소의 기록은 방마다 한 번만 쌓는다 (재접속·단계 변화로 효과가 다시 돌아도 겹치지 않게)
  const guarded = useRef<string | null>(null);
  useEffect(() => {
    if (!inGame) return;
    if (guarded.current !== state.code) {
      guarded.current = state.code;
      window.history.pushState(window.history.state, "", window.location.href);
    }
    const onUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    let leaving = false;
    const onPop = () => {
      if (leaving) return;
      if (window.confirm(`${hostRef.current ? LEAVE_HOST_TEXT : LEAVE_GUEST_TEXT} 나갈까요?`)) {
        leaving = true;
        // 사이트 밖으로 나가는 뒤로 가기에서 브라우저 확인 창이 한 번 더 뜨지 않게
        window.removeEventListener("beforeunload", onUnload);
        window.history.back();
      } else {
        window.history.pushState(window.history.state, "", window.location.href);
      }
    };
    window.addEventListener("popstate", onPop);
    window.addEventListener("beforeunload", onUnload);
    return () => {
      window.removeEventListener("popstate", onPop);
      window.removeEventListener("beforeunload", onUnload);
    };
  }, [inGame, state.code]);

  return null;
}
