import { Link } from "react-router-dom";
import { PageShell } from "../components/PageShell";
import styles from "./RoomCreateKind.module.css";

/** 방 만들기 1단계: 마피아 / 머더 미스터리를 그림 카드로 고른다 (사용자 2026-10-20) */
const KINDS = [
  { to: "/create/mafia", label: "마피아", tone: "mafia" },
  { to: "/create/mystery", label: "머더 미스터리", tone: "mystery" },
] as const;

export function RoomCreateKind() {
  return (
    <PageShell title="방 만들기" back={{ to: "/", label: "홈" }}>
      <ul className={styles.cards} aria-label="모드 고르기">
        {KINDS.map((k) => (
          <li key={k.to}>
            <Link to={k.to} className={styles.card} data-tone={k.tone}>
              <span className={styles.label}>{k.label}</span>
            </Link>
          </li>
        ))}
      </ul>
    </PageShell>
  );
}
