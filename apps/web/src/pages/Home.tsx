import { ChevronRight } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Avatar } from "../components/Avatar";
import { useDocTitle } from "../components/PageShell";
import { useProfile } from "../lib/ProfileContext";
import styles from "./Home.module.css";

const MENU = [
  { to: "/create", ko: "방 만들기", en: "NEW ROOM" },
  { to: "/rooms", ko: "방 들어가기", en: "JOIN ROOM" },
  { to: "/replays", ko: "사건 일지", en: "CASE FILES" },
  { to: "/profile", ko: "프로필", en: "PROFILE" },
] as const;

export function Home() {
  useDocTitle("머피아");
  const navigate = useNavigate();
  const { profile } = useProfile();
  const [active, setActive] = useState(0);
  const itemRefs = useRef<Array<HTMLAnchorElement | null>>([]);
  const activeRef = useRef(active);
  activeRef.current = active;
  // 프로필이 없으면 게스트 프로필이 이미 있으므로 방 만들기·들어가기도 바로 간다 (사용자 2026-10-23 "게스트 상태에서 … 바로 넘어가도록")
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // 팝업이 떠 있거나 입력란에서 누른 키는 팝업·입력란의 것이다
      if (document.querySelector('[aria-modal="true"]')) return;
      const el = e.target as HTMLElement | null;
      if (el && (el.isContentEditable || el.closest("input, textarea, select"))) return;
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const step = e.key === "ArrowDown" ? 1 : -1;
        const next = (activeRef.current + step + MENU.length) % MENU.length;
        setActive(next);
        itemRefs.current[next]?.focus();
      } else if (e.key === "Enter") {
        // 링크·버튼에 포커스가 있으면 브라우저가 직접 처리한다
        const t = e.target as HTMLElement | null;
        if (t && (t.closest("a") || t.closest("button"))) return;
        navigateRef.current(MENU[activeRef.current]!.to);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div className={styles.page}>
      <header className={styles.top}>
        <Link
          to="/profile"
          className={styles.profileCard}
          aria-label={`프로필: ${profile.nickname}`}
        >
          <Avatar photo={profile.photo} name={profile.nickname} size={28} />
          <span className={styles.nick}>{profile.nickname}</span>
        </Link>
      </header>

      <main className={styles.main}>
        <h1 className={styles.title}>머<span className={styles.dash}>-</span>피아</h1>
        <nav aria-label="메인 메뉴">
          <ul className={styles.menu}>
            {MENU.map((m, i) => (
              <li key={m.to}>
                <Link
                  to={m.to}
                  ref={(el) => {
                    itemRefs.current[i] = el;
                  }}
                  className={styles.item}
                  data-active={i === active}
                  onMouseEnter={() => setActive(i)}
                  onFocus={() => setActive(i)}
                >
                  <ChevronRight className={styles.marker} size={20} aria-hidden="true" />
                  <span className={styles.ko}>{m.ko}</span>
                  <span className={styles.en}>{m.en}</span>
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <p className={styles.hint} aria-hidden="true">
          ↑↓ 이동 · Enter 선택
        </p>
      </main>

      <footer className={styles.footer}>
        <p>AI 플레이어의 발언과 사회자의 내레이션은 AI가 생성합니다.</p>
        <div className={styles.legal}>
          <span>
            <Link to="/terms" className={styles.footLink}>이용약관</Link>
            {" · "}
            <Link to="/privacy" className={styles.footLink}>개인정보처리방침</Link>
          </span>
          <span>© 2026 Jeong Hong Cho</span>
        </div>
      </footer>
    </div>
  );
}
