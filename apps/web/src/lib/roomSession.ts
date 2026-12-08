import { DEFAULT_TIMES, type CastingView, type GameMode, type MysteryAnswer, type MysteryView, type PlayerView, type SpecialRoles } from "@mafia/engine";
import { clearToken, saveToken, type RoomStatus, type Visibility } from "./net";
import { clearCharacter } from "./characterChoice";
import { addExp, addGameExp } from "./exp";
import { mysteryNarrate } from "./mysteryNarration";
import { recordGame } from "./personaRecord";
import { bufferMessages, drainMessages } from "./earlyMessages";
import { ROLE_LABEL } from "./gameText";
import { toTalkMode, type TalkMode } from "./talkMode";
import {
  DISCUSSION_LINE,
  FINAL_VOTE_LINE,
  FREE_TALK_LINE,
  NIGHT_LINE,
  NO_NOMINEE_LINE,
  VOTE_LINE,
  endLine,
  executionLine,
  finalVoteLine,
  lastWordsLine,
  morningLine,
  tallyLine,
} from "./narration";

/** 연결한 방 하나의 상태. 화면은 이 값만 그린다. 서버가 안 준 정보는 만들지 않는다. */
export interface Seat {
  id: string;
  nickname: string;
  photo: string;
  isAI: boolean;
  connected: boolean;
  /** 머더 미스터리: 이번 판 페르소나 이름·사진 (모두에게 공개). 비면 닉네임 */
  personaName?: string;
  personaPhoto?: string;
  /** AI 자리의 기본 이름. 방장이 페르소나를 입히면 nickname 만 바뀐다 */
  aiName?: string;
  aiPhoto?: string;
}
/** 방 설정 수정 창이 보내는 값. 비공개인 채로 password 를 빼면 비밀번호는 그대로 */
export interface RoomSettings {
  name?: string;
  visibility?: Visibility;
  password?: string;
  mode?: GameMode;
  capacity?: number;
  /** null = 인원표로 */
  roles?: SpecialRoles | null;
  nightSec?: number;
  daySec?: number;
  /** 머더 미스터리 대화 방식 (사용자 2026-11-24) */
  talkMode?: TalkMode;
}
/** 관전자: 닉네임만 안다 */
export interface Spectator {
  id: string;
  nickname: string;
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
  /** 받았을 때의 공개 메시지 수. 사망자 대화를 공개 대화 사이에 끼워 넣는 위치 */
  at?: number;
  /** 사회자 문장과 같은 순번. 같은 `at` 에서 먼저 생긴 것이 먼저 보인다 */
  seq?: number;
}
/** 사회자 문장. `at` 은 이 문장이 생겼을 때의 공개 메시지 수라서 채팅 사이 위치를 정한다. */
export interface Narration {
  id: number;
  at: number;
  text: string;
}

export type Connection = "idle" | "connecting" | "connected" | "reconnecting" | "closed";
/** 연결이 끝난 이유. 내보내졌는지만 따로 안다. */
/** host_left = 방장이 나가 방이 닫힘 (사용자 2026-10-21) */
export type CloseReason = "kicked" | "host_left" | "saved" | "lost" | null;

export interface RoomState {
  connection: Connection;
  closeReason: CloseReason;
  /** 첫 상태 동기화를 받았는가 */
  synced: boolean;
  code: string | null;
  name: string;
  visibility: Visibility;
  mode: string;
  /** 방 종류: 마피아 / 머더 미스터리 */
  kind: "mafia" | "mystery";
  /** 머더 미스터리: 이야기 제목 */
  story: string;
  /** 방장이 정한 직업 구성(마피아·의사·경찰). null = 인원표 */
  roles: SpecialRoles | null;
  theme: string;
  capacity: number;
  /** 시작할 수 있는 최소 인원 */
  minPlayers: number;
  /** 정원 최대 (방 설정 수정의 정원 선택지) */
  maxPlayers: number;
  /** 방 설정: 밤·낮 길이(초). 서버가 안 주면 모드 기본값 */
  nightSec: number;
  daySec: number;
  status: RoomStatus;
  hostId: string;
  seats: Seat[];
  spectators: Spectator[];
  chat: LobbyLine[];
  /** 동기화 상태의 진행 정보. 빈 문자열이면 대기실. */
  phase: string;
  day: number;
  deadline: number;
  /** 서버 시계 - 이 브라우저 시계(ms). 서버가 준 마감을 내 시계로 바꿀 때 더한다. */
  clockOffset: number;
  gameResult: string;
  /** 머더 미스터리: 사람이 나가 판이 멈춰 있다 (사용자 2026-12-08) */
  paused: boolean;
  /** 저장한 판을 불러온 방이면 그 저장 번호 (사용자 2026-12-08). 재개하면 0 */
  resumeId: number;
  mySeatId: string | null;
  /** 내가 관전자인가. 자리가 없고 공개 view 만 받는다 */
  spectator: boolean;
  view: PlayerView | null;
  /** 머더 미스터리 판의 내 보기 (마피아는 `view`) */
  mystery: MysteryView | null;
  /** 머더 미스터리 배역 고르기 보기 (대본 읽기 전, 서버 'mcast'). 판 보기(mview)가 오면 비운다 */
  casting: CastingView | null;
  mafiaChat: PrivateLine[];
  deadChat: PrivateLine[];
  narration: Narration[];
  /** 이번 판이 사건 일지로 저장된 번호. 서버가 판이 끝나면 알려 준다 */
  replayId: number | null;
  inviteToken: string | null;
  /** 코드 초대를 서버가 보냈다고 알려 온 횟수 (보낼 때마다 1씩, 화면이 "보냈어요"를 띄운다) */
  invitesSent: number;
  /** 마지막 서버 오류 코드. 같은 코드가 다시 와도 알아채도록 번호를 함께 둔다. */
  lastError: { code: string; n: number } | null;
  /** 머더 미스터리 대화 방식: 음성 / 음성 채팅 / 일반 채팅 (사용자 2026-11-24) */
  talkMode: TalkMode;
  /** 이 방에 AI 자리를 넣을 수 있나 (머더 미스터리는 사람만, 사용자 2026-12-08) */
  aiAllowed: boolean;
  /** 음성 방식: 서버가 정한 지금 연결할 상대 자리 id (조사 중엔 같은 장소 사람만) */
  voicePeers: string[];
}

/** 음성 방식의 연결 신호. 서버가 보낸 사람(from)을 붙여 중계한다 */
export interface RtcSignal {
  from: string;
  kind: "offer" | "answer" | "ice";
  data: unknown;
}

const EMPTY: RoomState = {
  connection: "idle",
  closeReason: null,
  synced: false,
  code: null,
  name: "",
  visibility: "public",
  mode: "classic",
  kind: "mafia",
  story: "",
  roles: null,
  theme: "",
  capacity: 0,
  minPlayers: 5,
  maxPlayers: 8,
  nightSec: DEFAULT_TIMES.classic.nightSec,
  daySec: DEFAULT_TIMES.classic.daySec,
  status: "waiting",
  hostId: "",
  seats: [],
  spectators: [],
  chat: [],
  phase: "",
  day: 0,
  deadline: 0,
  clockOffset: 0,
  gameResult: "",
  paused: false,
  resumeId: 0,
  mySeatId: null,
  spectator: false,
  view: null,
  mystery: null,
  casting: null,
  mafiaChat: [],
  deadChat: [],
  narration: [],
  replayId: null,
  inviteToken: null,
  invitesSent: 0,
  lastError: null,
  talkMode: "text",
  aiAllowed: true,
  voicePeers: [],
};

/** 화면이 방에 보내는 요청. */
export interface RoomActions {
  chat(text: string): void;
  setAiSeats(count: number): void;
  /** 대기실에서 고른 AI 한 자리를 뺀다 */
  removeAi(seatId: string): void;
  /** 방장이 AI 자리에 내 페르소나를 입힌다. 소개·성격은 동기화하지 않고 해당 클론의 LLM 프롬프트에만 쓴다. */
  aiPersona(seatId: string, persona: { name: string; photo: string; intro: string; personality: string } | null): void;
  /** 방장이 대기실에서 방 설정을 고친다. 보낸 값만 바뀐다 */
  setRoom(settings: RoomSettings): void;
  /** 방장이 대기실에서 밤·낮 길이(초)를 바꾼다. 보낸 쪽만 바뀐다 */
  setTimes(times: { nightSec?: number; daySec?: number }): void;
  kick(seatId: string): void;
  /** 대기실에서 내 자리를 내놓고 관전자로 옮긴다 (방장은 안 됨) */
  spectate(): void;
  /** 대기실에서 관전자가 빈자리로 들어간다 */
  takeSeat(): void;
  start(): void;
  backToLobby(): void;
  /** 머더 미스터리: 멈춘 판을 저장하고 방을 닫는다 (방장, 사용자 2026-12-08) */
  saveGame(): void;
  requestInviteToken(): void;
  /** 방장이 빈자리에 프로필 카드 코드로 사람을 부른다 (사용자 2026-10-28 "코드 추가") */
  invite(code: string): void;
  ready(): void;
  /** 다른 사람이 다 준비하기 전에 준비를 되돌린다 */
  unready(): void;
  mafiaTarget(targetId: string): void;
  doctorProtect(targetId: string): void;
  policeInvestigate(targetId: string): void;
  speak(text: string): void;
  /** 클래식 토론의 의심 표시. null 이면 지운다 (표가 아니다) */
  suspect(targetId: string | null): void;
  castVote(targetId: string | null): void;
  /** 클래식 찬반 투표 */
  finalVote(approve: boolean): void;
  mafiaChat(text: string): void;
  deadChat(text: string): void;
  /** 머더 미스터리 대본 읽기: 이번 판 페르소나(이름·사진만). null = 내 프로필 */
  persona(p: { name: string; photo: string | null } | null): void;
  /** 머더 미스터리: 조사 장소로 이동 (조사 중 자유롭게, 사용자 2026-11-19) */
  move(locationId: string): void;
  /** 머더 미스터리: 이동한 곳에서 할 행동을 글로 (서버의 AI 가 판정) */
  search(text: string): void;
  /** 머더 미스터리 방장, 마지막 토론: [다음 라운드] (사용자 2026-11-19) */
  addRound(): void;
  /** 머더 미스터리 방장, 마지막 토론: [결론 내리기] → 범인 지목 */
  conclude(): void;
  /** 머더 미스터리: 내 자료를 탁자에 놓아 모두에게 공개. at = 놓은 자리(탁자 위 %, 없으면 서버가 정함) (2026-11-24) */
  reveal(clueId: string, at?: { x: number; y: number }): void;
  /** 머더 미스터리: 범인 지목. 범인 쪽이 아니면 동기·수단·수법 답을 함께 (v2.74) */
  accuse(targetId: string, answer?: MysteryAnswer): void;
  /** 머더 미스터리 배역 고르기: 이 배역을 맡는다. null = [다시 고르기] (2026-11-24) */
  pickRole(roleId: string | null): void;
  leave(): Promise<void>;
  /** 머더 미스터리: 탁자 위 자료 옮기기 (탁자 위 %, 2026-11-24) */
  place(itemId: string, x: number, y: number): void;
  /** 머더 미스터리: 조사 중 사진 찍기. frame = 방 그림 위 영역(%) (2026-11-24) */
  photo(frame: { x: number; y: number; w: number; h: number }): void;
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
      .map(([id, n]) => ({ name: nameOf(next, id), n }));
    out.push(tallyLine(tally));
    if (next.mode === "basic") {
      // 베이직은 처형된 사람의 직업을 바로 밝힌다
      const role = r.executed ? next.players.find((p) => p.id === r.executed)?.role : undefined;
      out.push(executionLine(r.executed ? nameOf(next, r.executed) : null, role ? ROLE_LABEL[role] : undefined));
    } else if (!r.nominee) {
      out.push(NO_NOMINEE_LINE);
    }
    // 클래식에서 지목된 사람이 있으면 아래 last_words 문장이 이어서 알린다
  }
  if (prev.phase === "final_vote" && next.lastFinalVote) {
    const r = next.lastFinalVote;
    out.push(finalVoteLine(r.approve, r.reject, nameOf(next, r.nominee), r.executed ? nameOf(next, r.executed) : null));
  }
  switch (next.phase) {
    case "night":
      out.push(NIGHT_LINE);
      break;
    case "morning":
      out.push(morningLine(next.lastNightResult?.killed ? nameOf(next, next.lastNightResult.killed) : null));
      break;
    case "free_talk":
      out.push(FREE_TALK_LINE);
      break;
    case "discussion":
      out.push(DISCUSSION_LINE);
      break;
    case "vote":
      out.push(VOTE_LINE);
      break;
    case "last_words":
      out.push(lastWordsLine(nameOf(next, next.nominee)));
      break;
    case "final_vote":
      out.push(FINAL_VOTE_LINE);
      break;
    case "ended":
      out.push(endLine(next.result));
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
  private signalListeners = new Set<(s: RtcSignal) => void>();
  private earlySignals: RtcSignal[] = [];
  readonly actions: RoomActions;

  constructor() {
    const send = (type: string) => (payload?: unknown) => this.room?.send(type, payload);
    this.actions = {
      chat: (text) => send("chat")({ text }),
      setAiSeats: (count) => send("setAiSeats")({ count }),
      removeAi: (seatId) => send("removeAi")({ seatId }),
      aiPersona: (seatId, persona) => send("aiPersona")({ seatId, persona }),
      setRoom: (settings) => send("setRoom")(settings),
      setTimes: (times) => send("setTimes")(times),
      kick: (seatId) => send("kick")({ seatId }),
      spectate: () => send("spectate")(),
      takeSeat: () => send("takeSeat")(),
      invite: (code) => send("invite")({ code }),
      start: () => send("start")(),
      saveGame: () => send("saveGame")(),
      backToLobby: () => send("backToLobby")(),
      requestInviteToken: () => send("getInviteToken")(),
      ready: () => send("ready")(),
      unready: () => send("unready")(),
      mafiaTarget: (targetId) => send("mafiaTarget")({ targetId }),
      doctorProtect: (targetId) => send("doctorProtect")({ targetId }),
      policeInvestigate: (targetId) => send("policeInvestigate")({ targetId }),
      speak: (text) => send("speak")({ text }),
      suspect: (targetId) => send("suspect")({ targetId }),
      castVote: (targetId) => send("castVote")({ targetId }),
      finalVote: (approve) => send("finalVote")({ approve }),
      mafiaChat: (text) => send("mafiaChat")({ text }),
      deadChat: (text) => send("deadChat")({ text }),
      persona: (p) => send("persona")(p),
      move: (locationId) => send("move")({ locationId }),
      search: (text) => send("search")({ text }),
      addRound: () => send("addRound")({}),
      conclude: () => send("conclude")({}),
      reveal: (clueId, at) => send("reveal")({ clueId, ...(at ?? {}) }),
      accuse: (targetId, answer) => send("accuse")({ targetId, ...(answer ? { answer } : {}) }),
      pickRole: (roleId) => send("pickRole")({ roleId }),
      leave: () => this.leave(),
      place: (itemId, x, y) => send("place")({ itemId, x, y }),
      photo: (frame) => send("photo")({ frame }),
    };
  }

  subscribe = (l: Listener) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };
  getState = () => this.state;

  /** 음성 방식: 받은 연결 신호를 듣는다. 돌려준 함수로 그만 듣는다 */
  onSignal = (l: (s: RtcSignal) => void) => {
    this.signalListeners.add(l);
    // 듣는 쪽이 붙기 전에 온 신호(화면이 바뀌는 사이)를 넘긴다
    for (const s of this.earlySignals.splice(0)) l(s);
    return () => {
      this.signalListeners.delete(l);
    };
  };
  /** 음성 방식: 연결 신호를 서버에 보낸다. 서버가 지금 연결 상대일 때만 넘긴다 */
  sendSignal = (to: string, kind: RtcSignal["kind"], data: unknown) => {
    this.room?.send("rtcSignal", { to, kind, data });
  };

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
    this.earlySignals = [];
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
        // 관전자는 자리 없이 { spectator: true } 만 받는다
        if ((p as { spectator?: boolean }).spectator) return this.set({ spectator: true, mySeatId: null });
        return this.set({ spectator: false, mySeatId: (p as { seatId: string }).seatId });
      case "view":
        return this.onView(p as PlayerView);
      case "mview":
        return this.onMysteryView(p as MysteryView);
      case "mcast":
        return this.set({ casting: p as CastingView, mySeatId: this.state.mySeatId ?? (p as CastingView).viewerId });
      case "error":
        return this.set({ lastError: { code: (p as { code: string }).code, n: ++this.errorN } });
      case "kicked":
        return this.set({ closeReason: "kicked" });
      case "closed":
        return this.set({ closeReason: (p as { reason?: string } | null)?.reason === "saved" ? "saved" : "host_left" });
      case "inviteToken":
        return this.set({ inviteToken: (p as { token: string }).token });
      case "inviteSent":
        return this.set({ invitesSent: this.state.invitesSent + 1 });
      case "mafiaChat":
        return this.set({ mafiaChat: [...this.state.mafiaChat, p as PrivateLine] });
      case "deadChat":
        return this.set({
          deadChat: [...this.state.deadChat, { ...(p as PrivateLine), at: this.state.view?.messages.length ?? 0, seq: ++this.narrationId }],
        });
      case "replay":
        return typeof p?.id === "number" ? this.set({ replayId: p.id }) : undefined;
      case "voicePeers":
        return this.set({ voicePeers: Array.isArray(p?.peers) ? (p.peers as string[]) : [] });
      case "rtcSignal":
        if (this.signalListeners.size === 0) {
          this.earlySignals.push(p as RtcSignal);
          if (this.earlySignals.length > 50) this.earlySignals.shift();
        }
        for (const l of this.signalListeners) l(p as RtcSignal);
        return;
      case "privateChats":
        // 다시 들어와 받은 지난 대화는 위치를 모르니 지금까지의 공개 대화 뒤에 둔다
        return this.set({
          mafiaChat: p.mafia,
          deadChat: (p.dead as PrivateLine[]).map((l) => ({ ...l, at: this.state.view?.messages.length ?? 0, seq: ++this.narrationId })),
        });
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
    const mode: GameMode = s.mode === "basic" ? "basic" : "classic";
    const kind = s.kind === "mystery" ? "mystery" : "mafia";
    this.set({
      synced: true,
      name: s.name ?? "",
      visibility: s.visibility ?? "public",
      mode,
      kind,
      story: s.story ?? "",
      roles: s.customRoles === true ? { mafia: s.roleMafia ?? 0, doctor: s.roleDoctor ?? 0, police: s.rolePolice ?? 0 } : null,
      minPlayers: s.minPlayers || 5,
      maxPlayers: s.maxPlayers || 8,
      nightSec: s.nightSec || DEFAULT_TIMES[mode].nightSec,
      daySec: s.daySec || DEFAULT_TIMES[mode].daySec,
      theme: s.theme ?? "",
      capacity: s.capacity ?? 0,
      status: s.status ?? "waiting",
      hostId: s.hostId ?? "",
      seats: (s.seats ?? []) as Seat[],
      spectators: (s.spectators ?? []) as Spectator[],
      chat: (s.chat ?? []) as LobbyLine[],
      phase,
      day: s.day ?? 0,
      deadline: s.deadline ?? 0,
      clockOffset,
      gameResult: s.gameResult ?? "",
      paused: !!s.paused,
      resumeId: Number(s.resumeId ?? 0),
      talkMode: toTalkMode(s.talkMode),
      // 예전 서버는 값을 안 준다: 마피아면 허용
      aiAllowed: s.aiAllowed ?? s.kind !== "mystery",
      // 대기실로 돌아오면 지난 판의 개인 정보를 비운다
      ...(inLobby ? { view: null, mystery: null, casting: null, mafiaChat: [], deadChat: [], narration: [], replayId: null } : {}),
    });
  }

  private onView(v: PlayerView) {
    // 끝나는 순간을 직접 본 판만 센다. 끝난 뒤 다시 들어온 경우(이전 view 없음)는 이미 셌거나 못 본 판이다
    const prev = this.state.view;
    if (!this.state.spectator && prev && !prev.result && v.result && this.state.code) {
      recordGame(this.state.code, v);
      addGameExp(v);
    }
    const lines = narrate(this.state.view, v);
    const narration = lines.length
      ? [...this.state.narration, ...lines.map((text) => ({ id: ++this.narrationId, at: v.messages.length, text }))]
      : this.state.narration;
    // 서버가 내 자리를 알려 주기 전이라도 view 에는 내 id 가 들어 있다
    this.set({ view: v, narration, mySeatId: this.state.mySeatId ?? v.viewerId });
  }

  private onMysteryView(v: MysteryView) {
    // 끝나는 순간을 본 판만 내 EXP 에 더한다 (다시 들어와 본 끝난 판은 이미 셌거나 못 본 판).
    // 지목 답 채점이 끝나야 점수가 정해지므로 채점된 결과가 처음 올 때 더한다 (v2.74)
    const prev = this.state.mystery;
    if (!this.state.spectator && prev && !prev.result?.graded && v.result?.graded && v.viewerId) {
      const mine = v.result.scores.find((x) => x.id === v.viewerId);
      if (mine) addExp(mine.exp);
    }
    // 진행 멘트는 사회자 줄로 대화 사이에 넣는다 (마피아 narration 과 같은 칸)
    const lines = mysteryNarrate(prev, v);
    const narration = lines.length
      ? [...this.state.narration, ...lines.map((text) => ({ id: ++this.narrationId, at: v.messages.length, text }))]
      : this.state.narration;
    this.set({ mystery: v, casting: null, narration, mySeatId: this.state.mySeatId ?? v.viewerId });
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
