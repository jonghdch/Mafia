import type { MysteryView } from "@mafia/engine";
import ui from "../../components/ui.module.css";
import { useRoom } from "../../lib/RoomContext";
import styles from "../MysteryPlay.module.css";
import { Accuse } from "./Accuse";
import { Chat } from "./Chat";
import { Investigate } from "./Investigate";
import { DEAD_NOTE, iAmDead, inRoom, placeOf } from "./mysteryHelpers";

export function Stage({ v, spectator }: { v: MysteryView; spectator: boolean }) {
  if (iAmDead(v) && v.phase !== "reading") {
    return (
      <>
        {v.phase === "investigate" && <Investigate v={v} spectator />}
        <Chat v={v} canSend={false} note={DEAD_NOTE} />
      </>
    );
  }
  switch (v.phase) {
    case "reading":
      return (
        <section className={styles.card} aria-labelledby="mm-intro">
          <h2 id="mm-intro" className={styles.h2}>사건 개요</h2>
          <p className={styles.intro}>{v.story.intro}</p>
          <p className={ui.hint}>오른쪽 내 배역을 읽고 준비되면 눌러 주세요. 모두 준비하면 오프닝이 시작돼요.</p>
          {!spectator && <ReadyButton v={v} label="준비 완료" />}
        </section>
      );
    case "opening":
      return (
        <>
          <Chat v={v} canSend={!spectator} />
          {!spectator && <ReadyButton v={v} label="다음으로" />}
        </>
      );
    case "investigate": {
      // 장소에 가면 거기 있는 사람끼리만 대화 (사용자 2026-10-23). 고르기 전에는 앞선 대화를 읽기만 (2026-10-20)
      const at = v.you?.move ?? null;
      const chat = (
        <Chat
          v={v}
          canSend={!spectator && !!at}
          note={spectator ? undefined : at ? `${placeOf(v, at)}에 있는 사람에게만 보여요.` : "장소를 고르면 거기 있는 사람과 이야기할 수 있어요."}
        />
      );
      // 간 뒤에는 넓은 화면에서 두 칸: 왼쪽 = 방 그림·행동·범인 칸, 오른쪽 = 장소 대화. 840px 이하는 위아래로 (사용자 2026-10-23).
      // 고르기 전에는 지도가 폭을 다 써야 눌러 보기 편해서 한 줄 그대로 (Claude 판단)
      if (inRoom(v)) {
        return (
          <div className={styles.roomCols}>
            <div className={styles.roomCol}>
              <Investigate v={v} spectator={spectator} />
            </div>
            <div className={styles.roomCol}>{chat}</div>
          </div>
        );
      }
      return (
        <>
          <Investigate v={v} spectator={spectator} />
          {chat}
        </>
      );
    }
    case "discuss":
      return (
        <>
          <Chat v={v} canSend={!spectator} />
          {!spectator && <ReadyButton v={v} label="다음으로" />}
        </>
      );
    case "accuse":
    case "revote":
      return (
        <>
          {!spectator && <Accuse v={v} />}
          <Chat v={v} canSend={!spectator} />
        </>
      );
    default:
      return null;
  }
}

function ReadyButton({ v, label }: { v: MysteryView; label: string }) {
  const { actions } = useRoom();
  const ready = v.viewerId !== null && v.ready.includes(v.viewerId);
  return (
    <div className={styles.readyRow}>
      {ready ? (
        <>
          <span className={ui.hint}>다른 사람을 기다리는 중이에요…</span>
          <button type="button" className={ui.button} onClick={actions.unready}>준비 취소</button>
        </>
      ) : (
        <button type="button" className={`${ui.button} ${ui.primary}`} onClick={actions.ready}>{label}</button>
      )}
    </div>
  );
}
