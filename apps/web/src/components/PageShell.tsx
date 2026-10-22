import { ChevronLeft } from "lucide-react";
import { useEffect, type MouseEvent, type ReactNode } from "react";
import { Link } from "react-router-dom";
import styles from "./PageShell.module.css";

interface Props {
  title: string;
  /** 제목 자리에 글자 대신 그릴 내용(버튼 등). 문서 제목은 그대로 title */
  heading?: ReactNode;
  /** onClick 에서 preventDefault 하면 이동을 막을 수 있다 (저장 안 한 변경 확인 등) */
  back?: { to: string; label: string; onClick?: (e: MouseEvent<HTMLAnchorElement>) => void };
  action?: ReactNode;
  /** 머리줄 한가운데(남은 시간 등). 주면 제목은 맨 왼쪽, action 은 맨 오른쪽, 머리줄은 화면 전체 폭 (사용자 2026-10-23) */
  center?: ReactNode;
  width?: "narrow" | "wide";
  children: ReactNode;
}

export function useDocTitle(title: string) {
  useEffect(() => {
    // 사이트 이름 = 머피아 (사용자 2026-10-20)
    document.title = title === "머피아" ? title : `${title} · 머피아`;
  }, [title]);
}

export function PageShell({ title, heading, back, action, center, width = "narrow", children }: Props) {
  useDocTitle(title);
  return (
    <div className={styles.page}>
      <header className={styles.header}>
        {center !== undefined ? (
          <div className={`${styles.bar} ${styles.full}`}>
            <h1 className={`${styles.title} ${styles.start}`}>{heading ?? title}</h1>
            <div className={styles.center}>{center}</div>
            <div className={styles.action}>{action}</div>
          </div>
        ) : (
          <div className={`${styles.bar} ${width === "wide" ? styles.wide : ""}`}>
            {back ? (
              <Link to={back.to} className={styles.back} onClick={back.onClick}>
                <ChevronLeft size={18} aria-hidden="true" />
                {back.label}
              </Link>
            ) : (
              <span />
            )}
            <h1 className={styles.title}>{heading ?? title}</h1>
            <div className={styles.action}>{action}</div>
          </div>
        )}
      </header>
      <main className={`${styles.main} ${width === "wide" ? styles.wide : ""}`}>{children}</main>
    </div>
  );
}
