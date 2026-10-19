import styles from "./AiBadge.module.css";

/** AI 플레이어 표시. 공통 정책에 따라 이름 옆에 항상 붙인다. */
export function AiBadge() {
  return <span className={styles.badge}>AI</span>;
}
