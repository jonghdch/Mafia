import type { MysteryFrame } from "@mafia/engine";
import { useEffect, useLayoutEffect, useState, type MouseEvent, type PointerEvent, type RefObject } from "react";
import { startDrag } from "./drag";

/** 더블클릭 확대 배율 (사용자 2026-11-25 "더블클릭하면 80% 정도로 확대") */
export const PANO_ZOOM = 1.8;

/** 그림의 가로÷세로. 불러오기 전에는 null */
export function useImageAspect(src: string | undefined): number | null {
  const [aspect, setAspect] = useState<number | null>(null);
  useEffect(() => {
    setAspect(null);
    if (!src || typeof Image === "undefined") return;
    const img = new Image();
    img.onload = () => img.naturalHeight > 0 && setAspect(img.naturalWidth / img.naturalHeight);
    img.src = src;
    return () => {
      img.onload = null;
    };
  }, [src]);
  return aspect;
}

/**
 * 방 그림 둘러보기 (사용자 2026-11-25 "배경을 클릭한 채로 왼쪽 오른쪽 시점을 옮길 수 있어야"):
 * 방 그림은 가로로 긴 사진(3:1)이라 틀 높이에 맞춰 깔고, 끌면 좌우(확대했으면 위아래도)로 옮긴다. 더블클릭하면 그 자리를 중심으로
 * PANO_ZOOM 배 확대, 다시 더블클릭하면 원래대로. 처음에는 가운데.
 * toImage = 틀 위 영역(%) → 사진 전체 위 영역(%): 찍은 사진은 사진 전체 기준으로 잘린다
 */
export function usePano(box: RefObject<HTMLElement>, aspect: number | null, key: string) {
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [zoom, setZoom] = useState(1);
  const [off, setOff] = useState<{ x: number; y: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  // 더블클릭 확대·축소만 부드럽게 옮긴다. 끌기 시작하면 바로 끈다 = 손을 그대로 따라간다 (사용자 2026-11-25 "더블클릭해서 확대되는거 부드럽게")
  const [glide, setGlide] = useState(false);
  // 장소가 바뀌면 처음 모습으로
  useEffect(() => {
    setZoom(1);
    setOff(null);
    setGlide(false);
  }, [key]);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [box]);

  const ready = aspect !== null && size.w > 0 && size.h > 0;
  const dims = (z: number) => {
    // 틀을 늘 꽉 채운다 (그림이 틀보다 좁으면 폭에 맞춘다)
    const baseH = ready ? Math.max(size.h, size.w / aspect!) : 0;
    return { w: baseH * z * (aspect ?? 0), h: baseH * z };
  };
  const clamp = (p: { x: number; y: number }, z: number) => {
    const d = dims(z);
    return { x: Math.min(0, Math.max(size.w - d.w, p.x)), y: Math.min(0, Math.max(size.h - d.h, p.y)) };
  };
  const d = dims(zoom);
  const cur = clamp(off ?? { x: (size.w - d.w) / 2, y: (size.h - d.h) / 2 }, zoom);

  const onPointerDown = (e: PointerEvent<HTMLElement>) => {
    if (!ready) return;
    // 카메라 찍을 영역은 영역 자체를 옮긴다
    if ((e.target as Element).closest('[aria-label^="찍을 영역"]')) return;
    const sx = e.clientX;
    const sy = e.clientY;
    const from = cur;
    setGlide(false);
    setDragging(true);
    startDrag(e, {
      onMove: (x, y) => setOff(clamp({ x: from.x + x - sx, y: from.y + y - sy }, zoom)),
      onEnd: () => setDragging(false),
    });
  };
  const onDoubleClick = (e: MouseEvent<HTMLElement>) => {
    if (!ready || (e.target as Element).closest('[aria-label^="찍을 영역"]')) return;
    const r = box.current!.getBoundingClientRect();
    const px = e.clientX - r.left;
    const py = e.clientY - r.top;
    const next = zoom === 1 ? PANO_ZOOM : 1;
    const nd = dims(next);
    // 누른 자리가 그대로 손가락 밑에 남게
    const u = (px - cur.x) / d.w;
    const v = (py - cur.y) / d.h;
    setGlide(true);
    setZoom(next);
    setOff(clamp({ x: px - u * nd.w, y: py - v * nd.h }, next));
  };
  const toImage = (f: MysteryFrame): MysteryFrame => {
    if (!ready) return f;
    const r1 = (n: number) => Math.round(n * 10) / 10;
    return {
      x: r1((((f.x / 100) * size.w - cur.x) / d.w) * 100),
      y: r1((((f.y / 100) * size.h - cur.y) / d.h) * 100),
      w: r1((((f.w / 100) * size.w) / d.w) * 100),
      h: r1((((f.h / 100) * size.h) / d.h) * 100),
    };
  };
  // 그림은 배율 1 크기로 깔고 transform(옮기기 + 키우기, 왼쪽 위 기준)으로만 움직인다: 레이아웃을 다시 하지 않고 GPU 로 옮긴다.
  // view = 틀 위에서 그림이 놓인 자리·크기(px). 끌기 범위·찍기 계산과 같은 값
  const base = dims(1);
  const view = ready ? { x: cur.x, y: cur.y, w: d.w, h: d.h } : undefined;
  return {
    ready,
    zoomed: zoom !== 1,
    dragging,
    glide: glide && !dragging,
    view,
    imgStyle: view
      ? { width: base.w, height: base.h, transform: `translate3d(${view.x}px, ${view.y}px, 0) scale(${zoom})` }
      : undefined,
    onPointerDown,
    onDoubleClick,
    toImage,
  };
}
