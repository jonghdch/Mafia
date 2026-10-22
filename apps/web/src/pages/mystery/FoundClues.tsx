import type { MysteryView } from "@mafia/engine";
import { useEffect, useRef, useState } from "react";
import { Dialog } from "../../components/Dialog";
import ui from "../../components/ui.module.css";
import styles from "../MysteryPlay.module.css";
import { nameOf, placeOf } from "./mysteryHelpers";

/**
 * 조사 결과: 조사에서 토론으로 넘어가는 순간, 이번 라운드에 찾은 단서를 카드처럼 한 장씩 보여 준다
 * (사용자 2026-10-20 "단서 발견 연출"). 다시 접속해 토론 중에 들어온 경우엔 띄우지 않는다.
 */
export function FoundClues({ v }: { v: MysteryView }) {
  const prevPhase = useRef(v.phase);
  const [shown, setShown] = useState<{ round: number; i: number } | null>(null);
  useEffect(() => {
    if (prevPhase.current === "investigate" && v.phase === "discuss" && v.you) setShown({ round: v.round, i: 0 });
    prevPhase.current = v.phase;
  }, [v.phase, v.round, v.you]);
  if (!shown || !v.you) return null;
  const clues = v.you.clues.filter((c) => c.round === shown.round);
  const seen = v.you.seen.find((s) => s.round === shown.round);
  const clue = clues[shown.i];
  const close = () => setShown(null);
  return (
    <Dialog open onClose={close} title={`${shown.round}라운드 조사 결과`}>
      <div className={styles.found}>
        {seen && (
          <p className={ui.hint}>
            {/* 이름 뒤 조사(을/를)를 피하려고 "마주친 사람:" 꼴로 쓴다 */}
            {placeOf(v, seen.locationId)} · {seen.with.length ? `마주친 사람: ${seen.with.map((id) => nameOf(v, id)).join(", ")}` : "아무도 마주치지 않았어요."}
          </p>
        )}
        {clue ? (
          <>
            {/* key 를 바꿔 카드가 넘어갈 때마다 뒤집히는 움직임을 다시 튼다 */}
            <div key={clue.id} className={styles.clueCard}>
              <p className={styles.clueLabel}>단서 {shown.i + 1} / {clues.length}</p>
              <p className={styles.clueText}>{clue.text}</p>
            </div>
            <div className={styles.readyRow}>
              {shown.i + 1 < clues.length ? (
                <button type="button" className={`${ui.button} ${ui.primary}`} onClick={() => setShown({ ...shown, i: shown.i + 1 })}>다음 단서</button>
              ) : (
                <button type="button" className={`${ui.button} ${ui.primary}`} onClick={close}>닫기</button>
              )}
            </div>
          </>
        ) : (
          <>
            <p className={styles.clueText}>아무것도 찾지 못했어요.</p>
            <div className={styles.readyRow}>
              <button type="button" className={`${ui.button} ${ui.primary}`} onClick={close}>닫기</button>
            </div>
          </>
        )}
      </div>
    </Dialog>
  );
}
