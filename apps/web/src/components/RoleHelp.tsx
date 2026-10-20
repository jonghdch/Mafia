import styles from "./RoleHelp.module.css";

/** 연기 도우미 (사용자 2026-10-20): 예시 대사·물어볼 것, 범인 쪽은 둘러댈 말 */
export function RoleHelp({ talk, ask, cover }: { talk: string[]; ask: string[]; cover?: string[] }) {
  if (talk.length === 0 && ask.length === 0 && !cover?.length) return null;
  return (
    <div className={styles.help}>
      {talk.length > 0 && (
        <>
          <p className={styles.label}>이렇게 말해 보세요</p>
          <ul className={styles.lines}>{talk.map((t) => <li key={t}>{t}</li>)}</ul>
        </>
      )}
      {ask.length > 0 && (
        <>
          <p className={styles.label}>물어볼 것</p>
          <ul className={styles.lines}>{ask.map((t) => <li key={t}>{t}</li>)}</ul>
        </>
      )}
      {cover && cover.length > 0 && (
        <>
          <p className={`${styles.label} ${styles.cover}`}>의심받으면 이렇게 둘러대요</p>
          <ul className={styles.lines}>{cover.map((t) => <li key={t}>{t}</li>)}</ul>
        </>
      )}
    </div>
  );
}
