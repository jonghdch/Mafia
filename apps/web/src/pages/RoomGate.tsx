import { useEffect, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import { LoadingScreen } from "../components/LoadingScreen";
import { VoiceLink } from "../components/VoiceLink";
import { useDocTitle } from "../components/PageShell";
import { loadToken, reconnect } from "../lib/net";
import { useRoom } from "../lib/RoomContext";
import { GamePlay } from "./GamePlay";
import { GameResult } from "./GameResult";
import { GameRole } from "./GameRole";
import { MysteryPlay } from "./MysteryPlay";
import { RoomError } from "./RoomError";
import { RoomJoin } from "./RoomJoin";
import { RoomLobby } from "./RoomLobby";
import styles from "./RoomGate.module.css";

/** `/r/:code`. 이 방에 이미 붙어 있으면 지금 단계의 화면, 아니면 재접속을 먼저 해 보고 안 되면 입장 화면. */
export function RoomGate() {
  const { code: raw } = useParams();
  const code = (raw ?? "").toUpperCase();
  const { state, session } = useRoom();
  const attached = state.code === code;
  const tried = useRef<string | null>(null);
  const mounted = useRef(true);
  const target = useRef(code);
  target.current = code;
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const [resuming, setResuming] = useState(() => !attached && !!loadToken(code));

  useEffect(() => {
    if (attached || tried.current === code) return;
    tried.current = code;
    if (!loadToken(code)) {
      setResuming(false);
      return;
    }
    setResuming(true);
    session.markConnecting(code);
    // 기다리는 동안 이 화면을 떠났거나 다른 방 주소로 옮겼으면 늦게 온 연결은 붙이지 않고 닫는다
    // (안 그러면 화면은 홈인데 서버에는 방에 남는다)
    const live = () => mounted.current && target.current === code;
    void reconnect(code)
      .then(async (room) => {
        if (!live()) {
          void room?.leave();
          const s = session.getState();
          if (s.code === code && s.connection === "connecting") session.reset();
          return;
        }
        if (room) await session.adopt(room);
        else session.reset();
      })
      .finally(() => {
        if (live()) setResuming(false);
      });
  }, [attached, code, session]);

  // 접속·동기화를 기다리는 동안은 LOADING_01 (사용자 2026-10-23 "로딩 화면도 만들어줘")
  if (resuming || (attached && state.connection === "connecting")) return <RoomLoading code={code} label="다시 접속하는 중이에요" />;

  if (!attached) return <RoomJoin code={code} />;

  if (state.connection === "closed") {
    return state.closeReason === "kicked" || state.closeReason === "host_left" || state.closeReason === "saved" ? (
      <RoomError code={state.closeReason} />
    ) : (
      <RoomError code="lost" onRetry={() => session.reset()} />
    );
  }
  if (!state.synced) return <RoomLoading code={code} label="방 정보를 불러오는 중이에요" />;

  return (
    <>
      {state.connection === "reconnecting" && (
        <p className={styles.banner} role="status">연결이 끊겼어요. 다시 연결하는 중…</p>
      )}
      <RoomScreen />
    </>
  );
}

/** 동기화된 진행 단계와 내 view 로 화면을 고른다. */
export function RoomScreen() {
  const { state } = useRoom();
  if (state.phase === "") return <RoomLobby />;
  // 머더 미스터리는 한 화면이 단계를 바꿔 그린다 (MM_PLAY_01)
  // 대화 방식(음성·음성 채팅)의 연결은 단계가 바뀌어도 이어지게 게임 화면 바깥에서 쥔다 (사용자 2026-11-24)
  if (state.kind === "mystery") return <VoiceLink><MysteryPlay /></VoiceLink>;
  const view = state.view;
  if (!view) return <RoomLoading code={state.code ?? ""} label="게임 정보를 받는 중이에요" />;
  if (view.phase === "role_reveal") return <GameRole />;
  if (view.phase === "ended") return <GameResult />;
  return <GamePlay />;
}

function RoomLoading({ code, label }: { code: string; label: string }) {
  useDocTitle(`방 ${code}`);
  return <LoadingScreen label={label} />;
}
