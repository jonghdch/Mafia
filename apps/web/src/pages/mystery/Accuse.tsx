import { ANSWER_TEXT_MAX, type MysteryAnswer, type MysteryView } from "@mafia/engine";
import { useState, type FormEvent } from "react";
import ui from "../../components/ui.module.css";
import { useRoom } from "../../lib/RoomContext";
import styles from "./Accuse.module.css";
import { nameOf } from "./mysteryHelpers";

/** 지목 답 칸 (사용자 2026-11-17 "범인 지목에서 동기, 수단, 수법에 대해 적어서 맞추도록"). 문구는 Claude 판단 */
const FIELDS: { key: keyof MysteryAnswer; label: string; placeholder: string }[] = [
  { key: "motive", label: "동기", placeholder: "왜 그랬을까요?" },
  { key: "means", label: "수단", placeholder: "무엇으로?" },
  { key: "method", label: "수법", placeholder: "어떻게?" },
];
const EMPTY: MysteryAnswer = { motive: "", means: "", method: "" };

/**
 * 범인 지목서 (피그마 458:4653 · 범인 쪽 693:20 · 낸 뒤 693:407, 사용자 2026-11-25 "범인 지목 팝업도 안떠 지금").
 * 탁자 장면 위 어두운 막 + 가운데 종이 한 장: 검은 띠 "ACCUSATION · No.", 제목, 나를 뺀 용의자 캐릭터 카드(고르면 붉은 손그림
 * 동그라미와 "지목" 도장), "어떻게 된 일일까요" 동기·수단·수법 밑줄 손글씨 칸(n/100), 아래 상태 문구와 [지목하기], 위에 클립.
 * 범인 쪽은 답을 적지 않는다. 낸 뒤에는 칸이 잠기고 [고치기]로 다시 고쳐 낼 수 있다 (피그마 693:407)
 */
export function Accuse({ v }: { v: MysteryView }) {
  const { actions } = useRoom();
  const key = `${v.phase}|${v.round}`;
  // 이미 낸 답이 있으면 채워 두고 고쳐 낼 수 있다
  const fresh = () => ({ key, target: v.you?.vote?.targetId ?? "", answer: v.you?.answer ? { motive: v.you.answer.motive, means: v.you.answer.means, method: v.you.answer.method } : EMPTY });
  const [pick, setPick] = useState(fresh);
  const [editing, setEditing] = useState(false);
  const cur = pick.key === key ? pick : fresh();
  const pool = v.players.filter((p) => p.id !== v.viewerId);
  // 범인 쪽은 답을 적지 않는다
  const writes = !!v.you && !v.you.culprit && !v.you.accomplice;
  const filled = FIELDS.every((f) => cur.answer[f.key].trim().length > 0);
  const ready = !!cur.target && (!writes || filled);
  const mine = v.you?.vote;
  // 낸 뒤에는 [고치기]를 누르기 전까지 잠근다
  const locked = !!mine && !editing;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (locked) {
      setEditing(true);
      return;
    }
    if (!ready) return;
    actions.accuse(cur.target, writes ? cur.answer : undefined);
    setEditing(false);
  };
  // 문서 번호: 이야기·라운드로 정한 꾸밈 번호 (피그마 "No. C-00060")
  const docNo = `No. C-${String(v.round * 30).padStart(5, "0")}`;
  return (
    <>
      <div className={styles.scrim} aria-hidden="true" />
      <form className={styles.paper} data-short={!writes || undefined} onSubmit={submit} aria-labelledby="mm-accuse-title">
        <img className={styles.clip} src="/mystery/paperclip-silver.svg" alt="" aria-hidden="true" />
        <p className={styles.bar} aria-hidden="true">
          <span>ACCUSATION</span>
          <span className={styles.no}>{docNo}</span>
        </p>
        <div className={styles.titleBox}>
          <h2 id="mm-accuse-title" className={styles.title}>범인 지목</h2>
          <p className={styles.note}>각자 범인을 적어 내요. 맞힌 사람만 이겨요.</p>
        </div>
        <fieldset className={styles.suspects} disabled={locked}>
          <legend className="sr-only">범인 지목</legend>
          {pool.map((p) => {
            const on = cur.target === p.id;
            return (
              <label key={p.id} className={styles.suspect} data-on={on || undefined}>
                <input className="sr-only" type="radio" name="suspect" value={p.id} checked={on} onChange={() => setPick({ ...cur, target: p.id })} />
                <span className={styles.card} aria-hidden="true">
                  <span className={styles.cShade} />
                  <span className={styles.cLanyard} />
                  <span className={styles.cInitial}>{p.name.slice(0, 1)}</span>
                  <span className={styles.cCaption}>
                    <span className={styles.cName}>{p.name}</span>
                    <span className={styles.cRole}>{p.role.name}</span>
                  </span>
                  <span className={styles.cTexture} />
                </span>
                <span className={styles.suspectName}>{p.name} · {p.role.name}</span>
                {on && (
                  <>
                    <img className={styles.circle} src="/mystery/red-pen-circle.svg" alt="" aria-hidden="true" />
                    <span className={styles.stamp} aria-hidden="true">지목</span>
                  </>
                )}
              </label>
            );
          })}
        </fieldset>
        {writes && (
          <>
            <div className={styles.heading}>
              <h3 className={styles.h3}>어떻게 된 일일까요</h3>
              <span className={styles.rule} aria-hidden="true" />
            </div>
            <p className={styles.note}>범인의 동기·수단·수법을 적어요. 엔딩에서 진상과 맞춰 보고, 맞힌 만큼 점수를 더 받아요.</p>
            <div className={styles.fields}>
              {FIELDS.map((f) => (
                <div key={f.key} className={styles.field}>
                  <label className={styles.label} htmlFor={`mm-${f.key}`}>{f.label}</label>
                  <span className={styles.line}>
                    <input
                      id={`mm-${f.key}`}
                      className={styles.input}
                      value={cur.answer[f.key]}
                      maxLength={ANSWER_TEXT_MAX}
                      placeholder={f.placeholder}
                      readOnly={locked}
                      autoComplete="off"
                      onChange={(e) => setPick({ ...cur, answer: { ...cur.answer, [f.key]: e.target.value } })}
                    />
                    <span className={styles.count}>{cur.answer[f.key].length}/{ANSWER_TEXT_MAX}</span>
                  </span>
                </div>
              ))}
            </div>
          </>
        )}
        <div className={styles.footer}>
          <span className={styles.status} role="status">
            {mine ? `${nameOf(v, mine.targetId)} 님을 지목했어요. 다른 사람을 기다리는 중이에요.` : ""}
          </span>
          {locked ? (
            <button type="submit" className={`${ui.button} ${styles.btn} ${styles.edit}`}>고치기</button>
          ) : (
            <button type="submit" className={`${ui.button} ${ui.primary} ${styles.btn}`} disabled={!ready}>지목하기</button>
          )}
        </div>
      </form>
    </>
  );
}
