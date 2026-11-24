import type { MysteryView } from "@mafia/engine";
import ui from "../../components/ui.module.css";
import { useRoom } from "../../lib/RoomContext";
import styles from "../MysteryPlay.module.css";
import { Accuse } from "./Accuse";
import { Chat } from "./Chat";
import { Table } from "./Table";

/** 장면이 아닌 단계(대본 읽기·지목)의 본문. 오프닝·조사·토론은 Opening.tsx·Investigate.tsx·Discuss.tsx 장면이 그린다 */
export function Stage({ v, spectator }: { v: MysteryView; spectator: boolean }) {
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
      // 오프닝은 Opening.tsx 장면이 그린다
      return null;
    case "investigate":
      // 조사는 Investigate.tsx 장면이 그린다
      return null;
    case "discuss":
      // 토론은 Discuss.tsx 장면이 그린다
      return null;
    case "accuse":
      return (
        <>
          {!spectator && <Accuse v={v} />}
          {/* 지목 중에도 탁자를 보며 고르고, 봉투에서 더 낼 수 있다 (엔진은 지목 때도 공개를 받는다) */}
          <Table v={v} canMove={!spectator} />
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
