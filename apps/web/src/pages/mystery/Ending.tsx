import type { MysteryAnswer, MysteryView } from "@mafia/engine";
import { useState } from "react";
import ui from "../../components/ui.module.css";
import { useRoom } from "../../lib/RoomContext";
import styles from "../MysteryPlay.module.css";
import { nameOf, placeOf } from "./mysteryHelpers";

/** 엔딩을 펼치는 순서 (사용자 2026-10-20 "엔딩 차례로 공개") */
/** 수단은 v2.74 (지목 답과 맞춰 보는 동기 → 수단 → 수법) */
const ENDING_STEPS = ["범인", "동기", "수단", "수법", "그날 밤", "모든 단서", "모두의 비밀", "점수"] as const;
const LAST_STEP = ENDING_STEPS.length - 1;

export function Ending({ v }: { v: MysteryView }) {
  const { state, actions } = useRoom();
  const [step, setStep] = useState(0);
  const r = v.result!;
  const roleName = (playerId: string | null) => v.players.find((p) => p.id === playerId)?.role.name ?? "";
  const culpritWon = r.winners.includes(r.culpritId);
  const iWon = v.viewerId !== null && r.winners.includes(v.viewerId);
  const isHost = state.mySeatId !== null && state.mySeatId === state.hostId;
  const scores = [...r.scores].sort((a, b) => a.rank - b.rank);
  const holders = (ids: string[]) => (ids.length ? ids.map((id) => nameOf(v, id)).join(", ") : "아무도 못 찾음");
  return (
    <div className={styles.ending}>
      <section className={`${styles.card} ${styles.reveal}`} aria-labelledby="mm-head">
        <h2 id="mm-head" className={styles.headline} data-side={culpritWon ? "culprit" : "detective"}>
          {culpritWon ? "범인이 빠져나갔어요" : "범인을 잡았어요"}
        </h2>
        {v.you && <p className={styles.lead}>{iWon ? "당신은 이겼어요." : "당신은 졌어요."}</p>}
        <p className={styles.culpritLine}>
          범인: {nameOf(v, r.culpritId)} · {roleName(r.culpritId)}
          {r.accompliceId && ` / 공범: ${nameOf(v, r.accompliceId)} · ${roleName(r.accompliceId)}`}
        </p>
        <p className={styles.small}>
          가장 많이 지목된 사람: {r.accused ? nameOf(v, r.accused) : "없음(동률)"}
        </p>
      </section>

      {step >= 1 && (
        <section className={`${styles.card} ${styles.reveal}`} aria-labelledby="mm-motive">
          <h2 id="mm-motive" className={styles.h2}>동기</h2>
          <p className={styles.endingText}>{r.motive}</p>
          <MyAnswer v={v} item="motive" />
        </section>
      )}
      {step >= 2 && (
        <section className={`${styles.card} ${styles.reveal}`} aria-labelledby="mm-means">
          <h2 id="mm-means" className={styles.h2}>수단</h2>
          <p className={styles.endingText}>{r.weapon}</p>
          <MyAnswer v={v} item="means" />
        </section>
      )}
      {step >= 3 && (
        <section className={`${styles.card} ${styles.reveal}`} aria-labelledby="mm-method">
          <h2 id="mm-method" className={styles.h2}>수법</h2>
          <p className={styles.endingText}>{r.method}</p>
          <MyAnswer v={v} item="method" />
        </section>
      )}
      {step >= 4 && (
        <section className={`${styles.card} ${styles.reveal}`} aria-labelledby="mm-night">
          <h2 id="mm-night" className={styles.h2}>그날 밤</h2>
          <ol className={styles.timeline}>
            {r.timeline.map((t) => <li key={t}>{t}</li>)}
          </ol>
          <p className={styles.endingText}>{r.ending}</p>
        </section>
      )}
      {step >= 5 && (
        <section className={`${styles.card} ${styles.reveal}`} aria-labelledby="mm-all-clues">
          <h2 id="mm-all-clues" className={styles.h2}>모든 단서</h2>
          <ul className={styles.clues}>
            {r.clues.map((c) => (
              <li key={c.id} data-hidden={c.hidden || undefined}>
                <p>{c.text}</p>
                <p className={styles.meta}>
                  {placeOf(v, c.locationId)} · {holders(c.holders)}
                  {c.hidden && <span className={styles.hiddenTag}>숨겨짐</span>}
                </p>
              </li>
            ))}
          </ul>
        </section>
      )}
      {step >= 6 && (
        <section className={`${styles.card} ${styles.reveal}`} aria-labelledby="mm-secrets">
          <h2 id="mm-secrets" className={styles.h2}>모두의 비밀</h2>
          <ul className={styles.clues}>
            {r.roles.map((x) => (
              <li key={x.playerId}>
                <p className={styles.meta}>{nameOf(v, x.playerId)} · {roleName(x.playerId)}</p>
                <p>{x.secret}</p>
              </li>
            ))}
          </ul>
        </section>
      )}
      {step >= 7 && (
        <section className={`${styles.card} ${styles.reveal}`} aria-labelledby="mm-score">
          <h2 id="mm-score" className={styles.h2}>점수와 보상</h2>
          {!r.graded && <p className={ui.hint} role="status">지목 답을 채점하는 중이에요. 점수가 바뀔 수 있어요.</p>}
          <table className={styles.table} aria-label="점수">
            <thead>
              <tr>
                <th scope="col">등수</th>
                <th scope="col">이름</th>
                <th scope="col">배역</th>
                <th scope="col">점수</th>
                <th scope="col">보상</th>
              </tr>
            </thead>
            <tbody>
              {scores.map((s) => (
                <tr key={s.id} data-me={s.id === v.viewerId || undefined}>
                  <td>{s.rank}등</td>
                  <td>
                    {nameOf(v, s.id)}
                    {s.id === v.viewerId && " (나)"}
                  </td>
                  <td>{roleName(s.id)}</td>
                  <td>
                    {s.points}
                    <span className={styles.meta}>
                      {[s.correct && "범인 맞힘", s.answers > 0 && `답 ${s.answers}/3`, s.goals.length > 0 && `목표 ${s.goals.length}`, s.escaped && "빠져나감"].filter(Boolean).join(" · ")}
                    </span>
                  </td>
                  <td>+{s.exp} EXP</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {/* 나가기는 머리줄에 있다 */}
      <div className={styles.readyRow}>
        {step < LAST_STEP ? (
          <>
            <button type="button" className={`${ui.button} ${ui.ghost}`} onClick={() => setStep(LAST_STEP)}>모두 보기</button>
            <button type="button" className={`${ui.button} ${ui.primary}`} aria-describedby="mm-next-step" onClick={() => setStep(step + 1)}>다음</button>
            <span id="mm-next-step" className={ui.hint}>다음: {ENDING_STEPS[step + 1]}</span>
          </>
        ) : (
          isHost && <button type="button" className={`${ui.button} ${ui.primary}`} onClick={actions.backToLobby}>대기실로</button>
        )}
      </div>
    </div>
  );
}

/** 진상 아래 내 지목 답과 맞음·틀림 (v2.74, 사용자 "내 답 ↔ 진상 대조"). 답을 안 낸 사람(범인 쪽·관전자)은 없음 */
function MyAnswer({ v, item }: { v: MysteryView; item: keyof MysteryAnswer }) {
  const a = v.you?.answer;
  if (!a) return null;
  const right = a.marks?.[item];
  return (
    <p className={styles.myAnswer}>
      <span className={styles.meta}>내 답</span>
      <span>{a[item]}</span>
      {a.marks ? (
        <span className={styles.mark} data-right={right || undefined}>{right ? "맞음" : "틀림"}</span>
      ) : (
        <span className={styles.meta} role="status">채점 중이에요…</span>
      )}
    </p>
  );
}
