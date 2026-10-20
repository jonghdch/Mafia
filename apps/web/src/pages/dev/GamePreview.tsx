import { DEFAULT_TIMES, phaseSeconds, type GameMode, type GameResult, type Phase, type PlayerView, type Role } from "@mafia/engine";
import { useEffect, useMemo, useRef, useState } from "react";
import ui from "../../components/ui.module.css";
import { clearCharacter } from "../../lib/characterChoice";
import { clearToken } from "../../lib/net";
import { useProfile } from "../../lib/ProfileContext";
import { RoomProvider } from "../../lib/RoomContext";
import { RoomSession, type RoomLike } from "../../lib/roomSession";
import { RoomScreen } from "../RoomGate";
import styles from "./GamePreview.module.css";

/**
 * 게임 화면 미리보기 (개발 서버 전용, 임시 — 사용자 2026-10-19).
 * 서버 없이 가짜 방에 view 를 밀어 넣어 실제 게임 화면을 그린다. 버튼을 눌러도 아무 데도 보내지 않는다.
 * 남은 시간은 고른 모드·단계의 실제 길이(모드 기본 시간 기준)로 보인다.
 */
const CODE = "DEMO";
/** 미리보기에서 준비 완료 뒤 첫 밤까지 */
export const PREVIEW_READY_MS = 2000;
const ME = "h1";

/** 설정과 무관한 단계의 실제 길이(초): 서버 config 의 roleRevealMs · morningMs */
const FIXED_PHASE_SEC: Partial<Record<Phase, number>> = { role_reveal: 30, morning: 6 };

const MODES: { value: GameMode; label: string }[] = [
  { value: "basic", label: "베이직" },
  { value: "classic", label: "클래식" },
];
/** 클래식에만 있는 낮 단계 */
const CLASSIC_ONLY: Phase[] = ["free_talk", "last_words", "final_vote"];
const PHASES: { value: Phase; label: string }[] = [
  { value: "role_reveal", label: "직업 확인" },
  { value: "night", label: "밤" },
  { value: "morning", label: "아침" },
  { value: "free_talk", label: "자유발언" },
  { value: "discussion", label: "토론" },
  { value: "vote", label: "투표" },
  { value: "last_words", label: "최후의 발언" },
  { value: "final_vote", label: "찬반 투표" },
  { value: "ended", label: "결과" },
];
const phasesFor = (mode: GameMode) => PHASES.filter((p) => mode === "classic" || !CLASSIC_ONLY.includes(p.value));

/** 이 모드 기본 시간으로 본 단계의 실제 길이(초) */
const secondsFor = (mode: GameMode, phase: Phase) =>
  FIXED_PHASE_SEC[phase] ?? phaseSeconds(mode, phase, DEFAULT_TIMES[mode]);
const ROLES: { value: Role; label: string }[] = [
  { value: "citizen", label: "시민" },
  { value: "mafia", label: "마피아" },
  { value: "doctor", label: "의사" },
  { value: "police", label: "경찰" },
];
const RESULTS: { value: GameResult; label: string }[] = [
  { value: "citizens", label: "시민 승" },
  { value: "mafia", label: "마피아 승" },
  { value: "draw", label: "무승부" },
];

interface Scenario {
  mode: GameMode;
  phase: Phase;
  role: Role;
  alive: boolean;
  result: GameResult;
  /** 관전자로 본다: 공개 view (viewerId·you 없음) */
  spectator: boolean;
}

/** 나(h1) + 사람 2 + AI 5. 내 직업을 고르면 나머지 직업은 남는 자리에 채운다 */
function cast(me: string, myRole: Role, mode: GameMode) {
  // 베이직엔 의사·경찰이 없다
  const others: Role[] =
    mode === "classic"
      ? ["mafia", "mafia", "doctor", "police", "citizen", "citizen", "citizen", "citizen"]
      : ["mafia", "mafia", "citizen", "citizen", "citizen", "citizen", "citizen", "citizen"];
  others.splice(others.indexOf(myRole), 1);
  const base = [
    { id: ME, name: me, isAI: false },
    { id: "h2", name: "솔", isAI: false },
    { id: "h3", name: "강", isAI: false },
    { id: "ai1", name: "안개", isAI: true },
    { id: "ai2", name: "이끼", isAI: true },
    { id: "ai3", name: "등불", isAI: true },
    { id: "ai4", name: "여울", isAI: true },
    { id: "ai5", name: "까마귀", isAI: true },
  ];
  return base.map((p, i) => ({ ...p, role: i === 0 ? myRole : others[i - 1]! }));
}

function buildView(s: Scenario, me: string): PlayerView {
  const players = cast(me, s.role, s.mode);
  const day = s.phase === "role_reveal" || s.phase === "night" ? 1 : 2;
  const ended = s.phase === "ended";
  const dead = new Set(["ai5", ...(s.alive ? [] : [ME])]);
  // 베이직: 낮에 처형된 사람은 직업이 보인다 (ai4)
  const executedShown = s.mode === "basic" && day >= 2 && !ended ? "ai4" : null;
  if (executedShown) dead.add(executedShown);
  const nominee = s.phase === "last_words" || s.phase === "final_vote" ? "h2" : null;
  // 결과 화면은 결과와 맞게: 시민 승이면 마피아가 모두 죽고, 마피아 승이면 시민이 더 죽는다
  if (ended && s.result === "citizens") players.filter((p) => p.role === "mafia").forEach((p) => dead.add(p.id));
  if (ended && s.result === "mafia") players.filter((p) => p.role !== "mafia" && p.id !== ME).slice(0, 3).forEach((p) => dead.add(p.id));
  const teammates = s.role === "mafia" ? players.filter((p) => p.role === "mafia" && p.id !== ME).map((p) => p.id) : undefined;
  return {
    viewerId: s.spectator ? null : ME,
    you: s.spectator
      ? null
      : {
          role: s.role,
          ...(teammates ? { teammates } : {}),
          ...(s.role === "police" ? { investigations: [{ day: 1, targetId: "ai1", isMafia: players.find((p) => p.id === "ai1")!.role === "mafia" }] } : {}),
        },
    players: players.map((p) => ({
      id: p.id,
      name: p.name,
      isAI: p.isAI,
      alive: s.phase === "role_reveal" || s.phase === "night" ? p.id !== ME || s.alive : !dead.has(p.id),
      ...(ended || p.id === executedShown ? { role: p.role } : {}),
    })),
    mode: s.mode,
    phase: s.phase,
    day,
    messages:
      day >= 2 && s.phase !== "morning"
        ? [
            { day: 2, playerId: "ai1", text: "어젯밤에 까마귀가 사라졌네요. 다들 뭐 했어요?" },
            { day: 2, playerId: ME, text: "나는 아무것도 못 봤어." },
            { day: 2, playerId: "h3", text: "솔이 너무 조용한데?" },
          ]
        : [],
    suspicion: s.mode === "classic" && s.phase === "discussion" ? { ai1: 2, h2: 1 } : {},
    mySuspect: !s.spectator && s.mode === "classic" && s.phase === "discussion" ? "ai1" : null,
    nominee,
    lastNightResult: day >= 2 ? { killed: "ai5" } : null,
    lastVoteResult: ended ? { executed: "h2", nominee: "h2", tally: { h2: 4, ai1: 2 } } : null,
    lastFinalVote: null,
    result: ended ? s.result : null,
  };
}

/** RoomLike 를 흉내 내는 가짜 방. 보낸 요청은 onSend 로만 넘기고 서버로는 보내지 않는다 */
class PreviewRoom implements RoomLike {
  reconnectionToken = "preview";
  onSend: (type: string) => void = () => {};
  private handlers = new Map<string, (p: unknown) => void>();
  constructor(private data: Record<string, unknown>) {}
  state = { toJSON: () => this.data };
  send(type: string) {
    this.onSend(type);
  }
  onMessage(type: string, cb: (p: unknown) => void) {
    this.handlers.set(type, cb);
  }
  onStateChange() {}
  onLeave() {}
  onDrop() {}
  onReconnect() {}
  async leave() {}
  emit(type: string, p: unknown) {
    this.handlers.get(type)?.(p);
  }
}

function makeSession(s: Scenario, me: string, onSend: (type: string) => void): RoomSession {
  const view = buildView(s, me);
  const now = Date.now();
  const room = new PreviewRoom({
    code: CODE,
    name: "미리보기 마을",
    visibility: "public",
    mode: s.mode,
    nightSec: DEFAULT_TIMES[s.mode].nightSec,
    daySec: DEFAULT_TIMES[s.mode].daySec,
    theme: "fog-village",
    capacity: 8,
    status: "playing",
    hostId: ME,
    seats: view.players.map((p) => ({ id: p.id, nickname: p.name, photo: "", isAI: p.isAI, connected: true })),
    chat: [],
    phase: s.phase,
    day: view.day,
    deadline: s.phase === "ended" ? 0 : now + secondsFor(s.mode, s.phase) * 1000,
    serverNow: now,
    gameResult: s.phase === "ended" ? s.result : "",
  });
  room.onSend = onSend;
  const session = new RoomSession();
  session.attach(room);
  room.emit("you", s.spectator ? { spectator: true } : { seatId: ME });
  // 낮 단계면 직전 밤을 한 번 거쳐 사회자 문장이 나오게 한다 (사회자 줄 모양 확인용).
  // 결과 화면은 거치지 않는다 → 끝나는 순간으로 치지 않아 페르소나 전적을 건드리지 않는다
  if (view.phase !== "role_reveal" && view.phase !== "night" && view.phase !== "ended") {
    room.emit("view", { ...view, phase: "night", messages: [] });
  }
  room.emit("view", view);
  // 내가 죽었으면 사망자 대화도 몇 줄 (공개 대화 사이에 끼는 모양 확인용)
  if (!s.spectator && !s.alive && s.phase !== "role_reveal" && s.phase !== "night") {
    room.emit("deadChat", { seatId: "ai5", nickname: "솔잎", text: "나 시민이었는데 억울하다", day: view.day });
  }
  return session;
}

export function GamePreview() {
  const { profile } = useProfile();
  const me = profile?.nickname || "민지";
  const [s, setS] = useState<Scenario>({ mode: "classic", phase: "role_reveal", role: "citizen", alive: true, result: "citizens", spectator: false });
  // 직업 확인에서 준비 완료를 누르면, 다른 사람들이 준비하는 셈 치고 2초 뒤 첫 밤으로 넘어간다.
  // 그 사이 준비 취소를 누르면 멈춘다 (사용자 2026-10-19). 다른 요청은 무시
  const readyTimer = useRef<number | undefined>(undefined);
  const session = useMemo(
    () =>
      makeSession(s, me, (type) => {
        window.clearTimeout(readyTimer.current);
        if (type === "ready") readyTimer.current = window.setTimeout(() => setS((x) => ({ ...x, phase: "night" })), PREVIEW_READY_MS);
      }),
    [s, me],
  );
  useEffect(() => () => window.clearTimeout(readyTimer.current), []);
  // 페이지를 나가면 가짜 방이 남긴 토큰·고른 페르소나를 지운다.
  // session.leave() 는 쓰지 않는다: 개발 모드에서 effect 가 두 번 돌 때 방 상태를 비워 버린다
  useEffect(
    () => () => {
      clearCharacter(CODE);
      clearToken(CODE);
    },
    [],
  );

  const set = <K extends keyof Scenario>(k: K, v: Scenario[K]) => setS((x) => ({ ...x, [k]: v }));
  // 모드를 바꾸면 그 모드에 없는 단계·직업은 가까운 것으로 바꾼다
  const setMode = (mode: GameMode) =>
    setS((x) => ({
      ...x,
      mode,
      phase: mode === "basic" && CLASSIC_ONLY.includes(x.phase) ? "discussion" : x.phase,
      role: mode === "basic" && (x.role === "doctor" || x.role === "police") ? "citizen" : x.role,
    }));

  return (
    <>
      <section className={styles.bar} aria-label="미리보기 설정">
        <strong className={styles.badge}>게임 화면 미리보기 · 개발용</strong>
        <label className={styles.field}>
          모드
          <select className={ui.input} value={s.mode} onChange={(e) => setMode(e.target.value as GameMode)}>
            {MODES.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>
        </label>
        <label className={styles.field}>
          단계
          <select className={ui.input} value={s.phase} onChange={(e) => set("phase", e.target.value as Phase)}>
            {phasesFor(s.mode).map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>
        </label>
        <label className={styles.field}>
          내 직업
          <select className={ui.input} value={s.role} onChange={(e) => set("role", e.target.value as Role)}>
            {ROLES.filter((o) => s.mode === "classic" || o.value === "citizen" || o.value === "mafia").map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>
        </label>
        <label className={styles.field}>
          결과
          <select className={ui.input} value={s.result} onChange={(e) => set("result", e.target.value as GameResult)}>
            {RESULTS.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>
        </label>
        <label className={styles.check}>
          <input type="checkbox" checked={!s.alive} onChange={(e) => set("alive", !e.target.checked)} />
          내가 죽음
        </label>
        <label className={styles.check}>
          <input type="checkbox" checked={s.spectator} onChange={(e) => set("spectator", e.target.checked)} />
          관전자로 보기
        </label>
      </section>
      <RoomProvider key={JSON.stringify(s)} session={session}>
        <RoomScreen />
      </RoomProvider>
    </>
  );
}
