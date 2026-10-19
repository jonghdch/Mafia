import { ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useRef, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import styles from "./CardCarousel.module.css";

export interface CarouselItem {
  key: string;
  /** 화면 읽기 프로그램이 읽는 이름 */
  label: string;
  card: ReactNode;
}

interface Props {
  label: string;
  items: CarouselItem[];
  value: string;
  onChange: (key: string) => void;
  disabled?: boolean;
}

/** 이만큼 끌면 옆 카드로 넘긴다 */
const SWIPE_PX = 40;

/**
 * 가운데 카드가 고른 카드인 가로 넘기기. 양옆 카드는 작고 흐리게 보인다.
 * ‹ › 버튼, ←→ 키, 끌어 넘기기, 옆 카드 누르기로 고른다. 끝에서 계속 넘기면 반대쪽 끝으로 이어진다 (사용자 2026-10-19).
 */

/** 고른 카드에서 i번째 카드까지 원형으로 가장 가까운 거리 (왼쪽 음수, 오른쪽 양수) */
function offsetOf(i: number, index: number, n: number): number {
  let d = (((i - index) % n) + n) % n;
  if (d > n / 2) d -= n;
  // 둘뿐이면 옆 카드는 오른쪽에만
  if (n === 2 && d === -1) d = 1;
  return d;
}
export function CardCarousel({ label, items, value, onChange, disabled = false }: Props) {
  const index = Math.max(0, items.findIndex((it) => it.key === value));
  const down = useRef<number | null>(null);
  const track = useRef<HTMLDivElement>(null);
  const keyMoved = useRef(false);

  // 키로 옮겼으면 초점도 새로 고른 카드로 (roving tabindex)
  useEffect(() => {
    if (!keyMoved.current) return;
    keyMoved.current = false;
    track.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus();
  }, [index]);

  const n = items.length;
  const go = (i: number) => {
    if (disabled || n < 2) return;
    const to = ((i % n) + n) % n;
    if (to !== index) onChange(items[to]!.key);
  };
  // 반대쪽으로 건너뛰는 카드는 가운데를 가로질러 움직이지 않게 그 순간만 움직임을 끈다
  const prevOffsets = useRef<number[]>([]);
  const offsets = items.map((_, i) => offsetOf(i, index, n));
  const jumped = offsets.map((d, i) => prevOffsets.current[i] !== undefined && Math.abs(d - prevOffsets.current[i]!) > 1);
  useEffect(() => {
    prevOffsets.current = offsets;
  });
  const onKeyDown = (e: KeyboardEvent) => {
    const step = e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : 0;
    if (!step) return;
    e.preventDefault();
    keyMoved.current = true;
    go(index + step);
  };
  const onPointerDown = (e: PointerEvent) => {
    down.current = e.clientX;
  };
  const onPointerUp = (e: PointerEvent) => {
    if (down.current === null) return;
    const dx = e.clientX - down.current;
    down.current = null;
    if (dx <= -SWIPE_PX) go(index + 1);
    else if (dx >= SWIPE_PX) go(index - 1);
  };

  return (
    <div className={styles.wrap} data-disabled={disabled || undefined}>
      <button type="button" className={styles.arrow} aria-label={`이전 ${label}`} disabled={disabled || n < 2} onClick={() => go(index - 1)}>
        <ChevronLeft size={22} aria-hidden="true" />
      </button>
      <div className={styles.viewport} onPointerDown={onPointerDown} onPointerUp={onPointerUp}>
        <div
          ref={track}
          className={styles.track}
          role="radiogroup"
          aria-label={`이번 판 ${label}`}
          aria-disabled={disabled || undefined}
          onKeyDown={onKeyDown}
        >
          {items.map((it, i) => (
            <div
              key={it.key}
              role="radio"
              aria-label={it.label}
              aria-checked={i === index}
              tabIndex={i === index ? 0 : -1}
              className={styles.slot}
              style={{ "--d": offsets[i] } as React.CSSProperties}
              data-side={offsets[i]! < 0 ? "left" : offsets[i]! > 0 ? "right" : undefined}
              data-far={Math.abs(offsets[i]!) > 1 || undefined}
              data-jump={jumped[i] || undefined}
              onClick={() => go(i)}
            >
              {it.card}
            </div>
          ))}
        </div>
      </div>
      <button type="button" className={styles.arrow} aria-label={`다음 ${label}`} disabled={disabled || n < 2} onClick={() => go(index + 1)}>
        <ChevronRight size={22} aria-hidden="true" />
      </button>
    </div>
  );
}
