import { vi } from "vitest";
import type { PlayerView } from "@mafia/engine";
import type { RoomLike, Seat } from "../lib/roomSession";

type Handler = (payload: any) => void;

/** 서버 없이 화면을 돌려 보기 위한 가짜 방. 서버가 보낼 메시지는 `emit` 으로 밀어 넣고, 화면이 보낸 것은 `sent` 에 쌓인다. */
export class FakeRoom implements RoomLike {
  reconnectionToken = "tok";
  sent: { type: string; payload: unknown }[] = [];
  private data: Record<string, unknown>;
  private handlers = new Map<string, Handler[]>();
  private stateHandlers: (() => void)[] = [];
  private leaveHandlers: ((code: number) => void)[] = [];
  leave = vi.fn(async () => undefined);

  constructor(init: Record<string, unknown> = {}) {
    this.data = {
      code: "ABCD",
      name: "오늘 밤의 마을",
      visibility: "public",
      mode: "classic",
      theme: "fog-village",
      capacity: 6,
      status: "waiting",
      hostId: "h1",
      seats: [],
      chat: [],
      phase: "",
      day: 0,
      deadline: 0,
      gameResult: "",
      ...init,
    };
  }

  state = { toJSON: () => this.data };

  send(type: string, payload?: unknown) {
    this.sent.push({ type, payload });
  }
  sentOf(type: string) {
    return this.sent.filter((s) => s.type === type);
  }

  onMessage(type: string, cb: Handler) {
    this.handlers.set(type, [...(this.handlers.get(type) ?? []), cb]);
  }
  onStateChange(cb: () => void) {
    this.stateHandlers.push(cb);
  }
  onLeave(cb: (code: number) => void) {
    this.leaveHandlers.push(cb);
  }
  onDrop() {}
  onReconnect() {}

  emit(type: string, payload?: unknown) {
    for (const h of this.handlers.get(type) ?? []) h(payload);
  }
  setState(patch: Record<string, unknown>) {
    this.data = { ...this.data, ...patch };
    for (const h of this.stateHandlers) h();
  }
  drop(code = 1006) {
    for (const h of this.leaveHandlers) h(code);
  }
}

export const seat = (id: string, nickname: string, over: Partial<Seat> = {}): Seat => ({
  id,
  nickname,
  photo: "",
  isAI: false,
  connected: true,
  ...over,
});

export function makeView(over: Partial<PlayerView> = {}): PlayerView {
  return {
    viewerId: "h1",
    you: { role: "citizen" },
    players: [
      { id: "h1", name: "민지", isAI: false, alive: true },
      { id: "ai1", name: "안개", isAI: true, alive: true },
      { id: "ai2", name: "이끼", isAI: true, alive: true },
      { id: "ai3", name: "등불", isAI: true, alive: true },
      { id: "ai4", name: "여울", isAI: true, alive: true },
    ],
    mode: "classic",
    phase: "night",
    day: 1,
    messages: [],
    suspicion: {},
    mySuspect: null,
    nominee: null,
    lastNightResult: null,
    lastVoteResult: null,
    lastFinalVote: null,
    result: null,
    ...over,
  };
}
