import { ANSWER_TEXT_MAX, type MysteryAnswer, type MysteryView } from "@mafia/engine";
import { useState, type FormEvent } from "react";
import ui from "../../components/ui.module.css";
import { useRoom } from "../../lib/RoomContext";
import styles from "../MysteryPlay.module.css";
import { nameOf } from "./mysteryHelpers";

/** 지목 답 칸 (사용자 2026-11-17 "범인 지목에서 동기, 수단, 수법에 대해 적어서 맞추도록"). 문구는 Claude 판단 */
const FIELDS: { key: keyof MysteryAnswer; label: string; placeholder: string }[] = [
  { key: "motive", label: "동기", placeholder: "왜 그랬을까요?" },
  { key: "means", label: "수단", placeholder: "무엇으로?" },
  { key: "method", label: "수법", placeholder: "어떻게?" },
];
const EMPTY: MysteryAnswer = { motive: "", means: "", method: "" };

export function Accuse({ v }: { v: MysteryView }) {
  const { actions } = useRoom();
  const key = `${v.phase}|${v.round}`;
  // 이미 낸 답이 있으면 채워 두고 고쳐 낼 수 있다
  const fresh = () => ({ key, target: v.you?.vote?.targetId ?? "", answer: v.you?.answer ? { motive: v.you.answer.motive, means: v.you.answer.means, method: v.you.answer.method } : EMPTY });
  const [pick, setPick] = useState(fresh);
  const cur = pick.key === key ? pick : fresh();
  const pool = v.players.map((p) => p.id).filter((id) => id !== v.viewerId);
  // 범인 쪽은 답을 적지 않는다
  const writes = !!v.you && !v.you.culprit && !v.you.accomplice;
  const filled = FIELDS.every((f) => cur.answer[f.key].trim().length > 0);
  const ready = !!cur.target && (!writes || filled);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!ready) return;
    actions.accuse(cur.target, writes ? cur.answer : undefined);
  };
  const mine = v.you?.vote;
  return (
    <form className={styles.card} onSubmit={submit}>
      <fieldset className={styles.fieldset}>
        <legend className={styles.h2}>범인 지목</legend>
        <p className={ui.hint}>
          각자 범인을 적어 내요. 맞힌 사람만 이겨요.
        </p>
        <div className={styles.suspects}>
          {pool.map((id) => {
            const p = v.players.find((x) => x.id === id)!;
            return (
              <label key={id} className={styles.suspect}>
                <input type="radio" name="suspect" value={id} checked={cur.target === id} onChange={() => setPick({ ...cur, target: id })} />
                {p.name} · {p.role.name}
              </label>
            );
          })}
        </div>
      </fieldset>
      {writes && (
        <fieldset className={styles.fieldset}>
          <legend className={styles.h2}>어떻게 된 일일까요</legend>
          <p className={ui.hint}>범인의 동기·수단·수법을 적어요. 엔딩에서 진상과 맞춰 보고, 맞힌 만큼 점수를 더 받아요.</p>
          <div className={styles.answers}>
            {FIELDS.map((f) => (
              <div key={f.key} className={ui.field}>
                <label className={ui.label} htmlFor={`mm-${f.key}`}>{f.label}</label>
                <input
                  id={`mm-${f.key}`}
                  className={ui.input}
                  value={cur.answer[f.key]}
                  maxLength={ANSWER_TEXT_MAX}
                  placeholder={f.placeholder}
                  onChange={(e) => setPick({ ...cur, answer: { ...cur.answer, [f.key]: e.target.value } })}
                />
              </div>
            ))}
          </div>
        </fieldset>
      )}
      <div className={styles.readyRow}>
        {mine && <span className={ui.hint}>{nameOf(v, mine.targetId)} 님을 지목했어요. 다른 사람을 기다리는 중이에요.</span>}
        <button type="submit" className={`${ui.button} ${ui.primary}`} disabled={!ready}>지목하기</button>
      </div>
    </form>
  );
}
