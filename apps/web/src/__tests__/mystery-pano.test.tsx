import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PANO_ZOOM, usePano } from "../pages/mystery/Pano";

// 방 그림 둘러보기 (사용자 2026-11-25 "배경을 클릭한 채로 왼쪽 오른쪽 시점을 옮길 수 있어야… 더블클릭하면 80% 정도로 확대")
// 틀 1000×500, 그림 3:1 → 1500×500 으로 깔리고 처음에는 가운데(-250)
function setup() {
  const el = document.createElement("figure");
  Object.defineProperty(el, "clientWidth", { value: 1000 });
  Object.defineProperty(el, "clientHeight", { value: 500 });
  el.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1000, height: 500, right: 1000, bottom: 500, x: 0, y: 0, toJSON: () => ({}) });
  const ref = { current: el };
  return renderHook(() => usePano(ref, 3, "study"));
}
const pointer = (x: number, y: number) => ({ clientX: x, clientY: y, button: 0, preventDefault() {}, target: document.body }) as never;

// jsdom 에는 PointerEvent 가 없어 MouseEvent 로 같은 이름을 보낸다
const move = (type: string, x: number) => new MouseEvent(type, { clientX: x, clientY: 250 });

afterEach(() => vi.restoreAllMocks());

describe("room picture panning (usePano)", () => {
  it("starts centred; dragging moves it sideways but never past the picture's edge", () => {
    const { result } = setup();
    expect(result.current.view).toEqual({ x: -250, y: 0, w: 1500, h: 500 });
    act(() => result.current.onPointerDown(pointer(500, 250)));
    act(() => window.dispatchEvent(move("pointermove", 600)));
    expect(result.current.view!.x).toBe(-150);
    act(() => window.dispatchEvent(move("pointermove", 2000)));
    expect(result.current.view!.x).toBe(0);
    act(() => window.dispatchEvent(move("pointerup", 2000)));
    expect(result.current.dragging).toBe(false);
  });

  it("double click zooms around the clicked point, again goes back", () => {
    const { result } = setup();
    act(() => result.current.onDoubleClick({ clientX: 500, clientY: 250, target: document.body } as never));
    expect(result.current.zoomed).toBe(true);
    const s = result.current.view!;
    expect(s.w).toBeCloseTo(1500 * PANO_ZOOM);
    // 가운데를 눌렀으니 가운데가 그대로
    expect(500 - s.x).toBeCloseTo(s.w / 2);
    expect(250 - s.y).toBeCloseTo(s.h / 2);
    act(() => result.current.onDoubleClick({ clientX: 500, clientY: 250, target: document.body } as never));
    expect(result.current.view).toEqual({ x: -250, y: 0, w: 1500, h: 500 });
  });

  // 그림은 배율 1 크기로 깔고 transform 으로 옮기고 키운다: 화면에 보이는 자리·크기 = view
  it("the picture moves by transform: base size, translate to the view's corner, scale by the zoom", () => {
    const { result } = setup();
    expect(result.current.imgStyle).toEqual({ width: 1500, height: 500, transform: "translate3d(-250px, 0px, 0) scale(1)" });
    act(() => result.current.onDoubleClick({ clientX: 500, clientY: 250, target: document.body } as never));
    const v = result.current.view!;
    expect(result.current.imgStyle).toEqual({ width: 1500, height: 500, transform: `translate3d(${v.x}px, ${v.y}px, 0) scale(${PANO_ZOOM})` });
  });

  // 더블클릭 확대·축소만 부드럽게, 끌기 시작하면 바로 손을 따라간다 (사용자 2026-11-25 "더블클릭해서 확대되는거 부드럽게")
  it("glides only after a double click and stops gliding as soon as a drag starts", () => {
    const { result } = setup();
    expect(result.current.glide).toBe(false);
    act(() => result.current.onDoubleClick({ clientX: 500, clientY: 250, target: document.body } as never));
    expect(result.current.glide).toBe(true);
    act(() => result.current.onPointerDown(pointer(500, 250)));
    expect(result.current.glide).toBe(false);
    act(() => window.dispatchEvent(move("pointerup", 500)));
    expect(result.current.glide).toBe(false);
  });

  it("a camera frame on screen becomes a frame on the whole picture", () => {
    const { result } = setup();
    // 틀 가운데 20%×40% → 그림(1500×500, 왼쪽 -250) 위에서는 x (400+250)/1500
    expect(result.current.toImage({ x: 40, y: 30, w: 20, h: 40 })).toEqual({ x: 43.3, y: 30, w: 13.3, h: 40 });
    // 확대해도 화면에 보이는 그림 기준: 가운데를 확대하면 가운데 영역은 더 좁은 곳을 찍는다
    act(() => result.current.onDoubleClick({ clientX: 500, clientY: 250, target: document.body } as never));
    const z = result.current.toImage({ x: 40, y: 30, w: 20, h: 40 });
    expect(z.w).toBeCloseTo(13.3 / PANO_ZOOM, 0);
    expect(z.x + z.w / 2).toBeCloseTo(50, 0);
  });
});
