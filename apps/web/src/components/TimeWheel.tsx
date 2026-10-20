import { useEffect, useRef, type KeyboardEvent, type PointerEvent } from "react";
import styles from "./TimeWheel.module.css";
import ui from "./ui.module.css";

/** 한 줄 높이(px). CSS 의 --row 와 같게 */
const ROW = 36;
/** 휠·트랙패드를 이만큼 굴리면 한 칸 (마우스 휠 한 눈금 ≈ 100) */
const WHEEL_STEP = 100;

interface Props {
  id: string;
  label: string;
  options: readonly number[];
  value: number;
  onChange(v: number): void;
  format(v: number): string;
}

/**
 * 위아래로 굴리는 시간 고르기 (사용자 2026-10-21 "박스 안의 시간이 위 아래로 스크롤 또는 잡아 올리고 내리는 형식으로").
 * 가운데가 고른 값, 위·아래는 이전·다음 값이 흐리게. 아래로 갈수록 긴 시간이라 끌어 올리거나 휠을 내리면 다음 값.
 * 화면 읽기 프로그램에는 목록상자(listbox)로: ↑/↓ 가 보이는 방향 그대로 움직인다.
 */
export function TimeWheel({ id, label, options, value, onChange, format }: Props) {
  const index = Math.max(0, options.indexOf(value));
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<{ y: number; from: number; moved: boolean } | null>(null);
  const wheelAcc = useRef(0);
  // 휠 핸들러가 늘 지금 값을 보게
  const latest = useRef({ index, options, onChange });
  latest.current = { index, options, onChange };

  const go = (j: number) => {
    const { options: opts, index: at, onChange: change } = latest.current;
    const to = Math.min(opts.length - 1, Math.max(0, j));
    if (to === at) return;
    // 다시 그리기 전에 또 굴려도 이어서 움직이게 바로 반영해 둔다
    latest.current.index = to;
    change(opts[to]!);
  };

  // 페이지가 같이 스크롤되지 않게 passive 가 아닌 휠 리스너
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      wheelAcc.current += e.deltaY;
      while (Math.abs(wheelAcc.current) >= WHEEL_STEP) {
        const dir = Math.sign(wheelAcc.current);
        wheelAcc.current -= dir * WHEEL_STEP;
        go(latest.current.index + dir);
      }
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    drag.current = { y: e.clientY, from: index, moved: false };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    const dy = d.y - e.clientY; // 올리면 +
    if (!Number.isFinite(dy)) return;
    if (Math.abs(dy) > 4) d.moved = true;
    go(d.from + Math.round(dy / ROW));
  };
  const onPointerUp = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    drag.current = null;
    if (d?.moved) return;
    // 끌지 않고 눌렀으면: 누른 줄로
    const opt = (e.target as HTMLElement).closest<HTMLElement>("[data-index]");
    if (opt) go(Number(opt.dataset.index));
  };
  const onKeyDown = (e: KeyboardEvent) => {
    const to =
      e.key === "ArrowDown" ? index + 1
      : e.key === "ArrowUp" ? index - 1
      : e.key === "PageDown" ? index + 3
      : e.key === "PageUp" ? index - 3
      : e.key === "Home" ? 0
      : e.key === "End" ? options.length - 1
      : null;
    if (to === null) return;
    e.preventDefault();
    go(to);
  };

  return (
    <div className={styles.field}>
      <span id={`${id}-label`} className={ui.label}>{label}</span>
      <div
        ref={box}
        id={id}
        role="listbox"
        tabIndex={0}
        aria-labelledby={`${id}-label`}
        aria-activedescendant={`${id}-opt-${index}`}
        className={styles.box}
        onKeyDown={onKeyDown}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => (drag.current = null)}
      >
        <ul className={styles.track} style={{ transform: `translateY(${(1 - index) * ROW}px)` }} role="presentation">
          {options.map((v, i) => (
            <li
              key={v}
              id={`${id}-opt-${i}`}
              role="option"
              aria-selected={i === index}
              data-index={i}
              data-near={Math.abs(i - index) === 1 || undefined}
              className={styles.item}
            >
              {format(v)}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
