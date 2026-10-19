import type { PlayerView } from "@mafia/engine";
import { clearToken, saveToken, type RoomStatus, type Visibility } from "./net";
import { clearCharacter } from "./characterChoice";
import { recordGame } from "./personaRecord";
import { bufferMessages, drainMessages } from "./earlyMessages";

/** 연결한 방 하나의 상태. 화면은 이 값만 그린다. 서버가 안 준 정보는 만들지 않는다. */
export interface Seat {
  id: string;
  nickname: string;
  photo: string;
  isAI: boolean;
  connected: boolean;
}
export interface LobbyLine {
  seatId: string;
  nickname: string;
  text: string;
  at: number;
}
export interface PrivateLine {
  seatId: string;
  nickname: string;
  text: string;
  day: number;
}
/** 사회자 문장. `at` 은 이 문장이 생겼을 때의 공개 메시지 수라서 채팅 사이 위치를 정한다. */
export interface Narration {
  id: number;
  at: number;
  text: string;
}

export type Connection = "idle" | "connecting" | "connected" | "reconnecting" | "closed";
/** 연결이 끝난 이유. 내보내졌는지만 따로 안다. */
export type CloseReason = "kicked" | "lost" | null;

export interface RoomState {
  connection: Connection;
  closeReason: CloseReason;
  /** 첫 상태 동기화를 받았는가 */
  synced: boolean;
  code: string | null;
  name: string;
  visibility: Visibility;
  mode: string;
  theme: string;
  capacity: number;
  status: RoomStatus;
  hostId: string;
  seats: Seat[];
  chat: LobbyLine[];
  /** 동기화 상태의 진행 정보. 빈 문자열이면 대기실. */
  phase: string;
  day: number;
  deadline: number;
  /** 서버 시계 - 이 브라우저 시계(ms). 서버가 준 마감을 내 시계로 바꿀 때 더한다. */
  clockOffset: number;
  gameResult: string;
  mySeatId: string | null;
  view: PlayerView | null;
  mafiaChat: PrivateLine[];
  deadChat: PrivateLine[];
  narration: Narration[];
  inviteToken: string | null;
  /** 마지막 서버 오류 코드. 같은 코드가 다시 와도 알아채도록 번호를 함께 둔다. */
  lastError: { code: string; n: number } | null;
}

const EMPTY: RoomState = {
  connection: "idle",
  closeReason: null,
  synced: false,
  code: null,
  name: "",
  visibility: "public",
  mode: "classic",
  theme: "",
  capacity: 0,
  status: "waiting",
  hostId: "",
  seats: [],
  chat: [],
  phase: "",
  day: 0,
  deadline: 0,
  clockOffset: 0,
  gameResult: "",
  mySeatId: null,
  view: null,
  mafiaChat: [],
  deadChat: [],
  narration: [],
  inviteToken: null,
  lastError: null,
};

/** 화면이 방에 보내는 요청. */
export interface RoomActions {
  chat(text: string): void;
  setAiSeats(count: number): void;
  kick(seatId: string): void;
  start(): void;
  backToLobby(): void;
  requestInviteToken(): void;
  ready(): void;
  mafiaTarget(targetId: string): void;
  doctorProtect(targetId: string): void;
  policeInvestigate(targetId: string): void;
  speak(text: string): void;
  castVote(targetId: string | null): void;
  mafiaChat(text: string): void;
  deadChat(text: string): void;
  leave(): Promise<void>;
}

/** SDK Room 중 쓰는 부분. 테스트에서 가짜로 바꾸기 쉽게 좁혀 둔다. */
export interface RoomLike {
  state: { toJSON(): unknown };
  reconnectionToken: string;
  send(type: string, payload?: unknown): void;
  onMessage(type: string, cb: (payload: any) => void): unknown;
  onStateChange(cb: () => void): unknown;
  onLeave(cb: (code: number, reason?: string) => void): unknown;
  onDrop(cb: () => void): unknown;
  onReconnect(cb: () => void): unknown;
  leave(consented?: boolean): Promise<unknown>;
}

type Listener = () => void;

const nameOf = (v: PlayerView, id: string | null) => v.players.find((p) => p.id === id)?.name ?? "누군가";

/** 직전 view 와 이번 view 를 비교해 사회자 문장을 만든다. 진짜 LLM 내레이션이 오기 전까지 쓰는 자리 채움이다. */
export function narrate(prev: PlayerView | null, next: PlayerView): string[] {
  if (!prev || prev.phase === next.phase) return [];
  const out: string[] = [];
  if (prev.phase === "vote" && next.lastVoteResult) {
    const r = next.lastVoteResult;
    const tally = Object.entries(r.tally)
      .sort((a, b) => b[1] - a[1])
      .map(([id, n]) => `${nameOf(next, id)} ${n}표`)
      .join(", ");
    out.push(tally ? `투표 결과: ${tally}` : "투표 결과: 득표가 없었습니다");
    out.push(r.executed ? `${nameOf(next, r.executed)}님이 처형되었습니다` : "아무도 처형되지 않았습니다");
  }
  switch (next.phase) {
    case "night":
      out.push("밤이 찾아왔습니다");
      break;
    case "morning":
      out.push(
        next.lastNightResult?.killed
          ? `아침, ${nameOf(next, next.lastNightResult.killed)}님이 보이지 않습니다`
          : "조용한 밤이었습니다",
      );
      break;
    case "discussion":
      out.push("낮 토론이 시작됩니다");
      break;
    case "vote":
      out.push("투표 시간입니다");
      break;
    case "ended":
      out.push(
        next.result === "mafia"
          ? "마피아가 마을을 차지했습니다"
          : next.result === "citizens"
            ? "마을에서 마피아가 모두 사라졌습니다"
            : "결판이 나지 않은 채 날이 저물었습니다",
      );
      break;
  }
  return out;
}

export class RoomSession {
  private state: RoomState = EMPTY;
  private room: RoomLike | null = null;
  private listeners = new Set<Listener>();
  private errorN = 0;
  private narrationId = 0;
  private seenServerNow = 0;
  readonly actions: RoomActions;

  constructor() {
    const send = (type: string) => (payload?: unknown) => this.room?.send(type, payload);
    this.actions = {
      chat: (text) => send("chat")({ text }),
      setAiSeats: (count) => send("setAiSeats")({ count }),
      kick: (seatId) => send("kick")({ seatId }),
      start: () => send("start")(),
      backToLobby: () => send("backToLobby")(),
      requestInviteToken: () => send("getInviteToken")(),
      ready: () => send("ready")(),
      mafiaTarget: (targetId) => send("mafiaTarget")({ targetId }),
      doctorProtect: (targetId) => send("doctorProtect")({ targetId }),
      policeInvestigate: (targetId) => send("policeInvestigate")({ targetId }),
      speak: (text) => send("speak")({ text }),
      castVote: (targetId) => send("castVote")({ targetId }),
      mafiaChat: (text) => send("mafiaChat")({ text }),
      deadChat: (text) => send("deadChat")({ text }),
      leave: () => this.leave(),
    };
  }

  subscribe = (l: Listener) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };
  getState = () => this.state;

  private set(patch: Partial<RoomState>) {
    this.state = { ...this.state, ...patch };
    for (const l of this.listeners) l();
  }

  /** 재접속을 시도하는 동안 화면이 "불러오는 중"을 보이게 한다. */
  markConnecting(code: string) {
    this.set({ ...EMPTY, connection: "connecting", code: code.toUpperCase() });
  }
  /** 연결 시도가 실패해 처음 상태로 돌아간다. */
  reset() {
    this.room = null;
    this.set({ ...EMPTY });
  }

  /** 새 방에 들어간다. 다른 방에 붙어 있었다면 먼저 나온다. */
  async adopt(room: RoomLike) {
    bufferMessages(room); // 이전 방을 나오는 await 동안 새 방의 첫 메시지가 버려지지 않게
    if (this.room) await this.leave();
    this.attach(room);
  }

  attach(room: RoomLike) {
    bufferMessages(room);
    this.room = room;
    this.seenServerNow = 0;
    const code = ((room.state.toJSON() as { code?: string }).code ?? "").toUpperCase();
    this.set({ ...EMPTY, connection: "connected", code });
    saveToken(code, room.reconnectionToken);

    room.onStateChange(() => {
      if (this.room !== room) return;
      this.readState(room);
    });
    drainMessages(room, (type, payload) => {
      if (this.room === room) this.onRoomMessage(type, payload);
    });
    room.onDrop(() => {
      if (this.room === room) this.set({ connection: "reconnecting" });
    });
    room.onReconnect(() => {
      if (this.room !== room) return;
      saveToken(this.state.code ?? code, room.reconnectionToken);
      this.set({ connection: "connected" });
    });
    room.onLeave(() => {
      if (this.room !== room) return;
      this.room = null;
      if (this.state.code) clearToken(this.state.code);
      this.set({ connection: "closed", closeReason: this.state.closeReason ?? "lost" });
    });
    this.readState(room);
  }

  private onRoomMessage(type: string, p: any) {
    switch (type) {
      case "you":
        return this.set({ mySeatId: (p as { seatId: string }).seatId });
      case "view":
        return this.onView(p as PlayerView);
      case "error":
        return this.set({ lastError: { code: (p as { code: string }).code, n: ++this.errorN } });
      case "kicked":
        return this.set({ closeReason: "kicked" });
      case "inviteToken":
        return this.set({ inviteToken: (p as { token: string }).token });
      case "mafiaChat":
        return this.set({ mafiaChat: [...this.state.mafiaChat, p as PrivateLine] });
      case "deadChat":
        return this.set({ deadChat: [...this.state.deadChat, p as PrivateLine] });
      case "privateChats":
        return this.set({ mafiaChat: p.mafia, deadChat: p.dead });
    }
  }

  private readState(room: RoomLike) {
    const s = room.state.toJSON() as Record<string, any>;
    const phase = String(s.phase ?? "");
    const inLobby = phase === "";
    // 서버 시계는 마감이 정해질 때(그리고 입장·재접속 때) 새로 온다. 받은 순간에만 차이를 다시 잰다.
    const serverNow = Number(s.serverNow ?? 0);
    let clockOffset = this.state.clockOffset;
    if (serverNow && serverNow !== this.seenServerNow) {
      this.seenServerNow = serverNow;
      clockOffset = serverNow - Date.now();
    }
    if (inLobby && this.state.view && this.state.code) clearCharacter(this.state.code);
    this.set({
      synced: true,
      name: s.name ?? "",
      visibility: s.visibility ?? "public",
      mode: s.mode ?? "classic",
      theme: s.theme ?? "",
      capacity: s.capacity ?? 0,
      status: s.status ?? "waiting",
      hostId: s.hostId ?? "",
      seats: (s.seats ?? []) as Seat[],
      chat: (s.chat ?? []) as LobbyLine[],
      phase,
      day: s.day ?? 0,
      deadline: s.deadline ?? 0,
      clockOffset,
      gameResult: s.gameResult ?? "",
      // 대기실로 돌아오면 지난 판의 개인 정보를 비운다
      ...(inLobby ? { view: null, mafiaChat: [], deadChat: [], narration: [] } : {}),
    });
  }

  private onView(v: PlayerView) {
    // 끝나는 순간을 직접 본 판만 센다. 끝난 뒤 다시 들어온 경우(이전 view 없음)는 이미 셌거나 못 본 판이다
    const prev = this.state.view;
    if (prev && !prev.result && v.result && this.state.code) recordGame(this.state.code, v);
    const lines = narrate(this.state.view, v);
    const narration = lines.length
      ? [...this.state.narration, ...lines.map((text) => ({ id: ++this.narrationId, at: v.messages.length, text }))]
      : this.state.narration;
    // 서버가 내 자리를 알려 주기 전이라도 view 에는 내 id 가 들어 있다
    this.set({ view: v, narration, mySeatId: this.state.mySeatId ?? v.viewerId });
  }

  async leave() {
    const room = this.room;
    const code = this.state.code;
    this.room = null;
    if (code) {
      clearToken(code);
      clearCharacter(code);
    }
    this.set({ ...EMPTY });
    try {
      await room?.leave(true);
    } catch {
      /* 이미 끊긴 연결 */
    }
  }
}
