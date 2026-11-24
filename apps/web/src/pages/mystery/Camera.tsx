import type { MysteryFrame, MysteryView } from "@mafia/engine";
import { useEffect, useRef, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { arrowMove, startDrag } from "./drag";
import { PhotoPrint } from "./Evidence";
import styles from "./Evidence.module.css";

/**
 * 찍을 영역 기본값(방 그림 위 %). 피그마 "사진 찍기"(596:14842) capture-area 320×320 · (560, 250) 를
 * 방 그림 틀 1440×811 기준 %로 옮긴 값 (사진 비율 1:1)
 */
export const DEFAULT_FRAME: MysteryFrame = { x: 38.9, y: 30.8, w: 22.2, h: 39.5 };

/** 글을 쓰는 중이거나 버튼에 포커스가 있으면 스페이스 바를 가로채지 않는다 */
function typing(el: Element | null): boolean {
  if (!el) return false;
  const tag = el.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || tag === "BUTTON" || (el as HTMLElement).isContentEditable;
}

/** 카메라가 켜져 있고 글 입력 중이 아닐 때만 스페이스 바 = 찍기 (사용자 2026-11-24) */
export function useSpaceShutter(on: boolean, shoot: () => void) {
  const ref = useRef(shoot);
  ref.current = shoot;
  useEffect(() => {
    if (!on) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== " " && e.code !== "Space") return;
      if (e.repeat || typing(document.activeElement)) return;
      e.preventDefault();
      ref.current();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [on]);
}

/**
 * 카메라 바 (피그마 컴포넌트 camera-bar: 꺼짐/켜짐). 왼쪽 = 카메라 켜고 끄기, 오른쪽 = 셔터.
 * 아이콘·셔터는 피그마에서 내보낸 SVG (public/mystery/icon-scan.svg · shutter-on/off.svg).
 * 셔터 버튼은 스페이스 바를 못 쓰는 사람(마우스·터치)을 위한 같은 동작
 */
export function CameraBar({ on, onToggle, onShoot }: { on: boolean; onToggle: () => void; onShoot: () => void }) {
  return (
    <div className={styles.cameraBar} role="group" aria-label="카메라" data-on={on || undefined}>
      <button type="button" className={styles.camBtn} aria-pressed={on} aria-label="카메라" onClick={onToggle}>
        <img src="/mystery/icon-scan.svg" width={16} height={16} alt="" aria-hidden="true" />
      </button>
      <button type="button" className={styles.shutter} aria-label="사진 찍기" disabled={!on} onClick={onShoot}>
        <img src={on ? "/mystery/shutter-on.svg" : "/mystery/shutter-off.svg"} width={30} height={30} alt="" aria-hidden="true" />
      </button>
    </div>
  );
}

/**
 * 찍을 영역: 방 그림 위 네모. 끌어서 옮긴다(모서리 손잡이 없음 — 크기는 고정, 사용자 2026-11-24).
 * 키보드로는 포커스한 뒤 화살표 키
 */
export function CameraFrame({ frame, onChange }: { frame: MysteryFrame; onChange: (f: MysteryFrame) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  // 켜자마자 영역에 포커스: 카메라 버튼에 포커스가 남으면 스페이스 바가 카메라를 꺼 버린다. 화살표로 바로 옮길 수도 있다
  useEffect(() => ref.current?.focus({ preventScroll: true }), []);
  const clampTo = (x: number, y: number): MysteryFrame => ({
    ...frame,
    x: Math.round(Math.min(100 - frame.w, Math.max(0, x)) * 10) / 10,
    y: Math.round(Math.min(100 - frame.h, Math.max(0, y)) * 10) / 10,
  });
  const onKey = (e: KeyboardEvent) => {
    const next = arrowMove(e.key, { x: frame.x, y: frame.y });
    if (!next) return;
    e.preventDefault();
    onChange(clampTo(next.x, next.y));
  };
  return (
    <div
      ref={ref}
      className={styles.camFrame}
      style={{ left: `${frame.x}%`, top: `${frame.y}%`, width: `${frame.w}%`, height: `${frame.h}%` }}
      tabIndex={0}
      role="img"
      aria-label="찍을 영역 (끌거나 화살표 키로 옮겨요)"
      onKeyDown={onKey}
      onPointerDown={(e) => {
        const box = ref.current?.parentElement?.getBoundingClientRect();
        if (!box || box.width <= 0) return;
        const sx = e.clientX;
        const sy = e.clientY;
        const from = { x: frame.x, y: frame.y };
        startDrag(e, {
          onMove: (x, y) => onChange(clampTo(from.x + ((x - sx) / box.width) * 100, from.y + ((y - sy) / box.height) * 100)),
          onEnd: () => {},
        });
      }}
    />
  );
}

/**
 * 찍은 직후 (피그마 607:6494 "사진 찍은 직후"): 방 그림이 한 번 번쩍이고, 찍은 사진(폴라로이드 132px)이 찍을 영역에서 줄어들며
 * 오른쪽 아래로 날아가 봉투와 파일철 사이에 꽂힌 뒤(피그마 x 1181 · y 700) 봉투 속으로 내려간다. 카메라는 켜진 채 (사용자 2026-11-24).
 * 봉투(z 40)와 파일철(z 42) 사이에 끼우려고 body 로 꺼낸다. 움직임 줄이기 설정이면 날아가는 것은 보이지 않는다(CSS)
 */
export function ShotFly({ v, frame, locationId, round, onDone }: { v: MysteryView; frame: MysteryFrame; locationId: string; round: number; onDone: () => void }) {
  useEffect(() => {
    const t = setTimeout(onDone, 1300);
    return () => clearTimeout(t);
  }, [onDone]);
  return createPortal(
    <div className={styles.fly} aria-hidden="true">
      <PhotoPrint v={v} e={{ kind: "photo", id: "shot", round, locationId, frame }} />
    </div>,
    document.body,
  );
}
