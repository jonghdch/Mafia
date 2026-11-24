import type { MysteryView } from "@mafia/engine";
import ui from "../../components/ui.module.css";
import { useRoom } from "../../lib/RoomContext";
import styles from "../MysteryPlay.module.css";
import { Accuse } from "./Accuse";
import { Chat } from "./Chat";
import { Table } from "./Table";

/** 장면이 아닌 단계(대본 읽기·토론·지목)의 본문. 오프닝·조사는 Opening.tsx·Investigate.tsx 장면이 그린다 */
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
      // 마지막 토론은 방장이 [다음 라운드]·[결론 내리기]를 고르고, 그 전 토론은 모두 [조사하기]를 누르면 넘어간다 (사용자 2026-11-19).
      // 탁자에는 봉투에서 끌어다 놓은 자료가 놓인다 (사용자 2026-11-24)
      return (
        <>
          <Table v={v} canMove={!spectator} />
          <Chat v={v} canSend={!spectator} />
          {!spectator && (v.lastRound ? <HostChoice v={v} /> : <ReadyButton v={v} label="조사하기" />)}
        </>
      );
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

function HostChoice({ v }: { v: MysteryView }) {
  const { state, actions } = useRoom();
  const isHost = state.mySeatId !== null && state.mySeatId === state.hostId;
  if (!isHost) {
    return (
      <div className={styles.readyRow}>
        <span className={ui.hint} role="status">방장이 다음 라운드로 갈지, 결론을 낼지 정해요.</span>
      </div>
    );
  }
  return (
    <div className={styles.readyRow}>
      {v.canAddRound && (
        <button type="button" className={ui.button} onClick={actions.addRound}>다음 라운드</button>
      )}
      <button type="button" className={`${ui.button} ${ui.primary}`} onClick={actions.conclude}>결론 내리기</button>
    </div>
  );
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
