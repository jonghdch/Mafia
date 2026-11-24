import { Info } from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import styles from "./InfoTip.module.css";

/** (i) 아이콘만 같은 모양으로, 누르면 창을 여는 쪽 (머더 미스터리 머리줄 규칙, 사용자 2026-10-23) */
export function InfoButton({ label, onClick }: { label: string; onClick(): void }) {
  return (
    <button type="button" className={styles.iconBtn} aria-label={label} onClick={onClick}>
      <Info size={16} aria-hidden="true" />
    </button>
  );
}

/**
 * (i) 아이콘: 누르면 바로 오른쪽에 작은 안내 카드. 바깥 클릭·Esc·다시 누르면 닫힌다.
 * 대기실 "참가자 n / n" 옆 안내(v1.59·v1.60)와 같은 모양 (사용자 2026-10-23 "(i)로 하고 클릭하면 오른쪽에 내용 보이게").
 */
export function InfoTip({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  const id = useId();
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  return (
    <span ref={ref} className={styles.info}>
      <button type="button" className={styles.iconBtn} aria-label={label} aria-expanded={open} aria-controls={id} onClick={() => setOpen((o) => !o)}>
        <Info size={16} aria-hidden="true" />
      </button>
      {open && (
        <span id={id} role="note" className={styles.infoCard}>
          {children}
        </span>
      )}
    </span>
  );
}
