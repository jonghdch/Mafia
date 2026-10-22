import type { MysteryView } from "@mafia/engine";
import { useState, type FormEvent } from "react";
import ui from "../../components/ui.module.css";
import { useRoom } from "../../lib/RoomContext";
import styles from "../MysteryPlay.module.css";
import { nameOf } from "./mysteryHelpers";

export function Accuse({ v }: { v: MysteryView }) {
  const { actions } = useRoom();
  const key = `${v.phase}|${v.round}`;
  const [pick, setPick] = useState<{ key: string; target: string; evidence: string; method: string }>({ key, target: "", evidence: "", method: "" });
  const cur = pick.key === key ? pick : { key, target: "", evidence: "", method: "" };
  const pool = (v.accuse.candidates ?? v.players.filter((p) => p.alive).map((p) => p.id)).filter((id) => id !== v.viewerId);
  const opts = v.accuse.options;
  const ready = !!cur.target && (!opts || (!!cur.evidence && !!cur.method));
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!ready) return;
    actions.accuse(cur.target, opts ? { evidence: cur.evidence, method: cur.method } : undefined);
  };
  const mine = v.you?.vote;
  return (
    <form className={styles.card} onSubmit={submit}>
      <fieldset className={styles.fieldset}>
        <legend className={styles.h2}>범인 지목</legend>
        <p className={ui.hint}>
          {v.phase === "revote" ? "표가 같아 동률인 사람끼리 한 번 더 지목해요." : v.match === "team" ? "가장 많이 지목된 사람이 범인으로 지목돼요." : "각자 범인을 적어 내요. 맞힌 사람만 이겨요."}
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
      {opts && (
        <div className={styles.answers}>
          <div className={ui.field}>
            <label className={ui.label} htmlFor="mm-evidence">결정적 증거</label>
            <select id="mm-evidence" className={ui.input} value={cur.evidence} onChange={(e) => setPick({ ...cur, evidence: e.target.value })}>
              <option value="">고르세요</option>
              {opts.evidence.map((o) => <option key={o} value={o}>{o}</option>)}
            </select>
          </div>
          <div className={ui.field}>
            <label className={ui.label} htmlFor="mm-method">수법</label>
            <select id="mm-method" className={ui.input} value={cur.method} onChange={(e) => setPick({ ...cur, method: e.target.value })}>
              <option value="">고르세요</option>
              {opts.method.map((o) => <option key={o} value={o}>{o}</option>)}
            </select>
          </div>
        </div>
      )}
      <div className={styles.readyRow}>
        {mine && <span className={ui.hint}>{nameOf(v, mine.targetId)} 님을 지목했어요. 다른 사람을 기다리는 중이에요.</span>}
        <button type="submit" className={`${ui.button} ${ui.primary}`} disabled={!ready}>지목하기</button>
      </div>
    </form>
  );
}
