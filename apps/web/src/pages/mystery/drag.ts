import type { PointerEvent as ReactPointerEvent } from "react";

/** 누른 채 이만큼(px) 움직여야 끌기로 본다. 그보다 적으면 그냥 누른 것 */
const DRAG_START = 4;

export interface DragHandlers {
  /** 끌기가 시작된 뒤 포인터가 움직일 때 (화면 좌표) */
  onMove?(x: number, y: number): void;
  /** 손을 뗐을 때. moved = 실제로 끌었나 */
  onEnd(x: number, y: number, moved: boolean): void;
}

/**
 * 봉투·탁자 자료 끌기. 마우스 왼쪽 버튼·손가락·펜 모두 포인터 이벤트로 받는다.
 * 창 전체에서 듣기 때문에 자료 밖으로 빨리 움직여도 놓치지 않는다
 */
export function startDrag(e: ReactPointerEvent, h: DragHandlers): void {
  if (e.button !== 0) return;
  e.preventDefault();
  const sx = e.clientX;
  const sy = e.clientY;
  let moved = false;
  const move = (ev: PointerEvent) => {
    if (!moved && Math.hypot(ev.clientX - sx, ev.clientY - sy) < DRAG_START) return;
    moved = true;
    h.onMove?.(ev.clientX, ev.clientY);
  };
  const up = (ev: PointerEvent) => {
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
    window.removeEventListener("pointercancel", up);
    h.onEnd(ev.clientX, ev.clientY, moved);
  };
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
  window.addEventListener("pointercancel", up);
}

/** 화면 좌표 → 이 상자 안 자리(%). 상자 밖이면 null */
export function percentIn(el: Element | null, x: number, y: number): { x: number; y: number } | null {
  if (!el) return null;
  const r = el.getBoundingClientRect();
  if (r.width <= 0 || r.height <= 0) return null;
  if (x < r.left || x > r.right || y < r.top || y > r.bottom) return null;
  return { x: ((x - r.left) / r.width) * 100, y: ((y - r.top) / r.height) * 100 };
}

/** 키보드로 옮기기: 화살표 한 번에 이만큼(%) */
export const KEY_STEP = 3;
const clamp = (n: number) => Math.min(100, Math.max(0, n));

/** 화살표 키면 옮긴 자리, 아니면 null */
export function arrowMove(key: string, at: { x: number; y: number }): { x: number; y: number } | null {
  switch (key) {
    case "ArrowLeft": return { x: clamp(at.x - KEY_STEP), y: at.y };
    case "ArrowRight": return { x: clamp(at.x + KEY_STEP), y: at.y };
    case "ArrowUp": return { x: at.x, y: clamp(at.y - KEY_STEP) };
    case "ArrowDown": return { x: at.x, y: clamp(at.y + KEY_STEP) };
    default: return null;
  }
}
