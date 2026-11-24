import { ChevronLeft } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { useDocTitle } from "../components/PageShell";
import ui from "../components/ui.module.css";
import styles from "./Auth.module.css";

/**
 * 로그인·회원가입·찾기·재설정 공용 틀: 입력 묶음을 화면 가로·세로 가운데에 둔다 (사용자 2026-10-23 "가로 세로 중앙정렬").
 * 카드 바탕·테두리는 없앴다 (v2.64~v2.69, 사용자 2026-11-12 "카드 없애줄래?")
 */
export function AuthLayout({ title, back, children }: { title: string; back: { to: string; label: string }; children: ReactNode }) {
  useDocTitle(title);
  return (
    <div className={styles.page}>
      <Link to={back.to} className={styles.back}>
        <ChevronLeft size={18} aria-hidden="true" />
        {back.label}
      </Link>
      <main className={styles.center}>
        <section className={styles.card} aria-labelledby="auth-h">
          <h1 id="auth-h" className={styles.title}>
            {title}
          </h1>
          {children}
        </section>
      </main>
    </div>
  );
}

/** 라벨 + 입력칸 + 아래 한 줄(오류가 있으면 오류, 없으면 안내) */
export function AuthField({
  id,
  label,
  error,
  hint,
  children,
}: {
  id: string;
  label: string;
  error?: string | null;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div className={ui.field}>
      <label className={ui.label} htmlFor={id}>
        {label}
      </label>
      {children}
      {(error || hint) && (
        <p id={`${id}-msg`} className={error ? ui.error : ui.hint} aria-live="polite">
          {error ?? hint}
        </p>
      )}
    </div>
  );
}
