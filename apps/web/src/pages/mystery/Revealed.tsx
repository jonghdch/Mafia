import type { MysteryView } from "@mafia/engine";
import styles from "../MysteryPlay.module.css";
import { nameOf } from "./mysteryHelpers";

export function Revealed({ v }: { v: MysteryView }) {
  return (
    <section aria-label="공개된 단서 목록">
      {v.revealed.length === 0 ? (
        <p className={styles.small}>아직 공개된 단서가 없어요.</p>
      ) : (
        <ul className={styles.clues}>
          {v.revealed.map((r) => (
            <li key={r.id}>
              <p>{r.text}</p>
              <p className={styles.meta}>
                {v.deaths.some((d) => d.playerId === r.by) ? `${nameOf(v, r.by)} (시신에서)` : `${nameOf(v, r.by)} 공개`}
              </p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
