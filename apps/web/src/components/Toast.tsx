import { useCallback, useEffect, useState } from "react";
import styles from "./Toast.module.css";

/** 짧게 떴다가 사라지는 알림 시간 */
export const TOAST_MS = 1800;

/**
 * 화면 아래쪽 짧은 알림. 알림 영역(role=status)은 늘 그려 두고 글자만 바꿔야 화면 읽기 프로그램이 읽는다.
 * `show(text)` 를 부르면 TOAST_MS 뒤 비워진다.
 */
export function useToast() {
  const [toast, setToast] = useState<{ text: string; n: number } | null>(null);
  const show = useCallback((text: string) => setToast((t) => ({ text, n: (t?.n ?? 0) + 1 })), []);

  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(null), TOAST_MS);
    return () => window.clearTimeout(id);
  }, [toast]);

  const node = (
    <div className={styles.region} role="status" aria-live="polite" aria-label="알림">
      {toast && (
        <span key={toast.n} className={styles.toast}>
          {toast.text}
        </span>
      )}
    </div>
  );
  return { show, node };
}
