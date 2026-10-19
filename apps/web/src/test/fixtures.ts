import type { RoomListing } from "../lib/net";

const base = { theme: "fog-village", spectators: 0 } as const;

/** 방 목록 API 가 돌려주는 모양의 예시 8개. */
export const ROOMS: RoomListing[] = [
  { ...base, code: "ABCD", name: "오늘 밤의 마을", visibility: "public", mode: "classic", players: 3, capacity: 8, status: "waiting" },
  { ...base, code: "KLMN", name: "우리끼리 한 판", visibility: "private", mode: "classic", players: 5, capacity: 6, status: "waiting" },
  { ...base, code: "QRST", name: "안개 낀 항구", visibility: "public", mode: "classic", players: 7, capacity: 7, status: "full" },
  { ...base, code: "WXYZ", name: "동아리 모임", visibility: "private", mode: "classic", players: 8, capacity: 8, status: "playing" },
  { ...base, code: "HJKP", name: "퇴근 후 한 판", visibility: "public", mode: "classic", players: 4, capacity: 6, status: "playing" },
  { ...base, code: "BSCA", name: "처음 해보는 마피아", visibility: "public", mode: "basic", players: 2, capacity: 6, status: "waiting" },
  { ...base, code: "BSCB", name: "조용한 베이직", visibility: "private", mode: "basic", players: 4, capacity: 8, status: "waiting" },
  { ...base, code: "EFGH", name: "새벽의 광장", visibility: "private", mode: "classic", players: 2, capacity: 5, status: "waiting" },
];
