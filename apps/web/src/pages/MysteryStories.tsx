import { Link } from "react-router-dom";
import { PageShell } from "../components/PageShell";
import { groupByTheme } from "../lib/scenarios";
import { useScenarios } from "../lib/useScenarios";
import styles from "./MysteryStories.module.css";

/** 방 만들기 2단계(머더 미스터리): 테마별로 묶인 이야기 카드에서 하나를 고른다 (사용자 2026-10-20) */
export function MysteryStories() {
  const scenarios = useScenarios();
  const groups = scenarios.status === "ok" ? groupByTheme(scenarios.list) : [];
  // 제목·오류 문구 = 스토리 (사용자 2026-10-23 "이야기 고르기 … 말고 스토리 고르기로")
  return (
    <PageShell title="스토리 고르기" back={{ to: "/create", label: "모드 고르기" }}>
      {scenarios.status === "loading" ? (
        <p className={styles.empty} role="status">불러오는 중…</p>
      ) : scenarios.status === "error" ? (
        <p className={styles.empty} role="alert">스토리를 불러오지 못했어요</p>
      ) : groups.length === 0 ? (
        <p className={styles.empty}>아직 열린 이야기가 없어요</p>
      ) : (
        groups.map((g) => (
          <section key={g.id} className={styles.theme} aria-labelledby={`theme-${g.id}`}>
            <h2 id={`theme-${g.id}`} className={styles.h2}>{g.label}</h2>
            <ul className={styles.cards}>
              {g.items.map((s) => (
                <li key={s.id}>
                  <Link
                    to={`/create/mystery/${s.id}`}
                    className={styles.card}
                    style={s.image ? ({ "--card-image": `url("${s.image}")` } as React.CSSProperties) : undefined}
                  >
                    {s.test && <span className={styles.testTag}>테스트</span>}
                    <span className={styles.title}>{s.title}</span>
                    <span className={styles.meta}>
                      {s.players.min === s.players.max ? `${s.players.min}명` : `${s.players.min}~${s.players.max}명`} · {s.summary}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))
      )}
    </PageShell>
  );
}
