import type { MysteryView } from "@mafia/engine";
import { useEffect, useState } from "react";
import ui from "../../components/ui.module.css";
import { useRoom } from "../../lib/RoomContext";
import styles from "../MysteryPlay.module.css";
import { Accuse } from "./Accuse";
import { Chat } from "./Chat";
import { Investigate } from "./Investigate";
import { inRoom } from "./mysteryHelpers";
import { Table } from "./Table";

export function Stage({
  v,
  spectator,
  browsing,
  setBrowsing,
}: {
  v: MysteryView;
  spectator: boolean;
  /** [다른 장소로]로 지도를 다시 연 상태: 지도가 폭을 다 쓰게 한 칸으로 */
  browsing: boolean;
  setBrowsing: (b: boolean) => void;
}) {
  // 카메라: 켜면 장소 대화를 숨긴다 (사용자 2026-11-24). 장소를 옮기거나 단계가 바뀌면 끈다
  const [camera, setCamera] = useState(false);
  useEffect(() => setCamera(false), [v.phase, v.round, v.you?.move, browsing]);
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
      // 장소에 가면 거기 있는 사람끼리만 대화 (사용자 2026-10-23).
      // 고르기 전에는 대화 칸이 없다 — 앞선 대화 읽기(2026-10-20)를 없앰 (사용자 2026-10-23 "이거 빼."). 가지 않는 관전자도 같다
      // 간 뒤에는 넓은 화면에서 두 칸: 왼쪽 = 방 그림·행동·범인 칸, 오른쪽 = 장소 대화. 840px 이하는 위아래로 (사용자 2026-10-23).
      // 고르기 전에는 지도가 폭을 다 써야 눌러 보기 편해서 한 줄 그대로 (Claude 판단)
      if (inRoom(v) && !browsing) {
        // 카메라를 켜면 장소 대화를 숨기고 방 그림이 폭을 다 쓴다 (사용자 2026-11-24). 조사 칸은 같은 자리에 두어 쓰던 글이 지워지지 않게
        return (
          <div className={`${styles.roomCols} ${camera ? styles.roomColsSolo : ""}`}>
            <div className={styles.roomCol}>
              <Investigate v={v} spectator={spectator} browsing={browsing} setBrowsing={setBrowsing} camera={camera} setCamera={setCamera} />
            </div>
            {!camera && (
              <div className={styles.roomCol}>
                {/* 대화 아래 "○○에 있는 사람에게만 보여요." 안내는 뺐다. 줄마다 장소 꼬리표는 그대로 (사용자 2026-10-23 "창고에 있는 사람에게만 보여요. 이 문구 지워") */}
                <Chat v={v} canSend />
              </div>
            )}
          </div>
        );
      }
      return <Investigate v={v} spectator={spectator} browsing={browsing} setBrowsing={setBrowsing} />;
    }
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
