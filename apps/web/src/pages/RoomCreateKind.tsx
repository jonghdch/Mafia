import { Link } from "react-router-dom";
import { PageShell } from "../components/PageShell";
import styles from "./RoomCreateKind.module.css";

/** 방 만들기 1단계: 마피아 / 머더 미스터리를 그림 카드로 고른다 (사용자 2026-10-20) */
// 카드 이름은 일반(안에 마피아) / 스토리(안에 머더 미스터리와 다른 추리) (사용자 2026-10-22)
const KINDS = [
  { to: "/create/mafia", label: "일반", tone: "mafia" },
  { to: "/create/mystery", label: "스토리", tone: "mystery" },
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
