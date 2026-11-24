import { useEffect, useState } from "react";
import styles from "./LoadingScreen.module.css";

/** 빨리 끝나는 로딩은 아무것도 보이지 않게, 이만큼 지나야 화면을 띄운다 */
export const LOADING_DELAY_MS = 300;

const prefersReducedMotion = () => {
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
};

/**
 * LOADING_01. 페이지 이동·방 접속을 기다리는 동안 화면 전체를 덮는다 (사용자 2026-10-23 "페이지 이동 중 로딩 시간동안 뜨는 화면").
 * 가운데 "머-피아" + 얇게 흐르는 막대 + 그 아래 상황 문구(v2.63). 움직임 줄이기 설정이면 막대가 멈춰 있다.
 */
export function LoadingScreen({ label = "불러오는 중이에요" }: { label?: string }) {
  const [shown, setShown] = useState(false);
  const [still] = useState(prefersReducedMotion);

  useEffect(() => {
    const t = setTimeout(() => setShown(true), LOADING_DELAY_MS);
    return () => clearTimeout(t);
  }, []);

  if (!shown) return null;
  return (
    <div className={styles.screen} role="status" aria-live="polite" data-reduced-motion={still ? "true" : undefined}>
      <p className={styles.title} aria-hidden="true">
        머<span className={styles.dash}>-</span>피아
      </p>
      <span className={styles.track} aria-hidden="true">
        <span className={styles.bar} />
      </span>
      <p className={styles.label}>{label}</p>
    </div>
  );
}
