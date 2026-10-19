import { ROLE_TABLES, type GameMode, type RoleCounts } from "@mafia/engine";

import type { RoomListing, RoomStatus, Visibility } from "./net";

export type { RoomListing, RoomStatus, Visibility };

export const STATUS_LABEL: Record<RoomStatus, string> = {
  waiting: "대기 중",
  full: "정원 참",
  playing: "게임 중",
};

/** 지금 만들 수 있는 모드. 스토리는 방 만들기 화면에서 잠긴 자리로만 있다. */
export const MODES = ["basic", "classic"] as const satisfies readonly GameMode[];
export const MODE_LABEL: Record<GameMode, string> = { classic: "클래식", basic: "베이직" };
/** 서버가 아는 테마 id 와 화면에 보이는 이름. */
export const THEMES = [{ id: "fog-village", label: "안개 마을" }] as const;
export const CAPACITIES = [5, 6, 7, 8] as const;
export type Capacity = (typeof CAPACITIES)[number];

/** 직업 구성표는 엔진의 것을 그대로 쓴다. */
export type Composition = RoleCounts;

export function compositionFor(mode: GameMode, capacity: Capacity): Composition {
  return ROLE_TABLES[mode][capacity]!;
}

export const DEFAULT_ROOM_NAMES = ["오늘 밤의 마을", "안개 낀 광장", "자정의 식탁", "등불 아래서", "마지막 열차"];

export const CODE_PATTERN = /^[A-Z]{4}$/;
