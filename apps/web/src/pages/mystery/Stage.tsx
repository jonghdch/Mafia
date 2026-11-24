import type { MysteryView } from "@mafia/engine";
import ui from "../../components/ui.module.css";
import { useRoom } from "../../lib/RoomContext";
import styles from "../MysteryPlay.module.css";

/** 장면이 아닌 단계(대본 읽기)의 본문. 오프닝·조사·토론·지목은 Opening.tsx·Investigate.tsx·Discuss.tsx 장면이 그린다 */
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
      // 지목은 Discuss.tsx 탁자 장면 위 지목서(Accuse.tsx)가 그린다
      return null;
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
