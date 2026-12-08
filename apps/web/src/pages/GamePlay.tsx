import type { PlayerView } from "@mafia/engine";
import { ChevronDown } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { AiBadge } from "../components/AiBadge";
import { Avatar } from "../components/Avatar";
import { ErrorLine } from "../components/ErrorLine";
import { LeaveButton } from "../components/LeaveButton";
import { PlayerCardDialog, type CardTarget } from "../components/PlayerCardDialog";
import { SpectatorLeave } from "../components/SpectatorLeave";
import ui from "../components/ui.module.css";
import { loadCharacter } from "../lib/characterChoice";
import { PHASE_LABEL, ROLE_DESC, ROLE_LABEL, formatTime } from "../lib/gameText";
import { useProfile } from "../lib/ProfileContext";
import { useRoom } from "../lib/RoomContext";
import type { PrivateLine } from "../lib/roomSession";
import { useCountdown } from "../lib/useCountdown";
import styles from "./GamePlay.module.css";

const SPEAK_MAX = 500;
const CHANNEL_MAX = 200;

/** 이번 단계에서 내가 이미 고른 것. 단계가 바뀌면 비운다. */
interface Picks {
  key: string;
  mafia?: string;
  doctor?: string;
  police?: string;
  vote?: string | null;
  /** 클래식 찬반 투표: true = 찬성 */
  finalVote?: boolean;
  mafiaSent?: boolean;
}

/** 서버로 보낸 요청의 종류. 오류가 어느 요청 때문인지 가리는 데 쓴다. */
type Request = "mafia" | "doctor" | "police" | "vote" | "finalVote" | "suspect" | "mafiaChat" | "deadChat" | "speak";

/** GAME_PLAY_01 게임 진행. 서버가 내게 준 view 와 동기화 상태만 그린다. */
export function GamePlay() {
  const { state } = useRoom();
  if (state.spectator) return <SpectatorPlay />;
  return <PlayerPlay />;
}

/** 관전자: 공개 view 만 읽는다. 입력·행동 패널·내 직업 없음 (사용자 2026-10-20) */
function SpectatorPlay() {
  const { state } = useRoom();
  const view = state.view!;
  const remaining = useCountdown(state.deadline, state.clockOffset);
  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <h1 className={styles.title}>
          {view.day}일째 · {PHASE_LABEL[view.phase]}
        </h1>
        <span className={styles.tag}>관전 중</span>
        <span className={styles.timer} aria-label="남은 시간">
          {remaining === null ? "" : `남은 시간 ${formatTime(remaining)}`}
        </span>
        <div className={styles.headRight}>
          <SpectatorLeave />
        </div>
      </header>
      <div className={styles.body}>
        <PlayerList view={view} />
        <div className={styles.main}>
          <Feed view={view} narration={state.narration} />
        </div>
      </div>
    </div>
  );
}

function PlayerPlay() {
  const { state } = useRoom();
  const view = state.view!;
  const me = view.players.find((p) => p.id === view.viewerId);
  const remaining = useCountdown(state.deadline, state.clockOffset);
  const nameOf = (id: string | null) => view.players.find((p) => p.id === id)?.name ?? "";

  const stepKey = `${view.day}:${view.phase}`;
  const [picks, setPicks] = useState<Picks>({ key: stepKey });
  const cur: Picks = picks.key === stepKey ? picks : { key: stepKey };
  const update = (patch: Partial<Picks>) => setPicks({ ...cur, ...patch });

  // 서버가 거절한 행동은 "선택함" 으로 남겨 두지 않는다. 가장 최근에 보낸 요청의 선택만 되돌리고,
  // 다른 요청(채팅 등)의 오류는 건드리지 않는다.
  const lastRequest = useRef<Request | null>(null);
  const track = (r: Request) => {
    lastRequest.current = r;
  };
  const lastErrN = useRef(state.lastError?.n);
  useEffect(() => {
    if (state.lastError && state.lastError.n !== lastErrN.current) {
      lastErrN.current = state.lastError.n;
      const failed = lastRequest.current;
      lastRequest.current = null;
      if (failed === "mafia" || failed === "doctor" || failed === "police" || failed === "vote" || failed === "finalVote") {
        setPicks((p) => (p.key === stepKey ? { ...p, [failed]: undefined } : p));
      } else if (failed === "mafiaChat") {
        setPicks((p) => (p.key === stepKey ? { ...p, mafiaSent: false } : p));
      }
    }
  }, [state.lastError, stepKey]);

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <h1 className={styles.title}>
          {view.day}일째 · {PHASE_LABEL[view.phase]}
        </h1>
        <span className={styles.timer} aria-label="남은 시간">
          {remaining === null ? "" : `남은 시간 ${formatTime(remaining)}`}
        </span>
        <div className={styles.headRight}>
          <RoleMenu view={view} code={state.code ?? ""} />
          <LeaveButton />
        </div>
      </header>

      <div className={styles.body}>
        <PlayerList view={view} />
        <div className={styles.main}>
          <Feed view={view} narration={state.narration} dead={state.deadChat} />
          <section className={styles.panel} aria-label="행동">
            {me && !me.alive ? (
              <DeadPanel view={view} track={track} />
            ) : (
              <ActionPanel
                view={view}
                picks={cur}
                track={track}
                update={update}
                mafiaLines={state.mafiaChat}
                nameOf={nameOf}
              />
            )}
            <ErrorLine error={state.lastError} />
          </section>
        </div>
      </div>
    </div>
  );
}

/** 베이직에서 처형된 사람은 직업이 함께 온다. 밤에 죽은 사람은 직업이 없다. */
function statusOf(view: PlayerView, p: PlayerView["players"][number]): string {
  if (!p.alive) return p.role ? `✕ 사망 · ${ROLE_LABEL[p.role]}` : "✕ 사망";
  if (p.id === view.nominee) return view.phase === "last_words" ? "최후의 발언 중" : "지목됨";
  return "생존";
}

/**
 * 이번 판에 고른 내 페르소나 (사용자 2026-10-21 "페르소나를 선택했는데 여기에는 기본 프로필로 보여").
 * 2026-10-24 부터 서버에도 보내 모두에게 보이고 보기의 이름도 바뀐다(사용자 2026-10-24 "공개로 바꿈"). 내 자리는 서버 반영 전에도 바로 보이게 이것을 먼저 쓴다
 */
function useMyPersona(): { name: string; photo: string | null } | null {
  const { state } = useRoom();
  const { profile } = useProfile();
  const saved = state.code ? loadCharacter(state.code) : null;
  const c = saved && saved !== "none" ? profile?.characters.find((x) => x.id === saved) : undefined;
  return c ? { name: c.name, photo: c.photo } : null;
}

function PlayerList({ view }: { view: PlayerView }) {
  const { state } = useRoom();
  const persona = useMyPersona();
  const mine = (id: string) => id === view.viewerId && persona !== null;
  const nameOf = (p: PlayerView["players"][number]) => (mine(p.id) ? persona!.name : p.name);
  // 다른 사람도 고른 페르소나 사진 (사용자 2026-10-24 "공개로 바꿈")
  const seatOf = (id: string) => state.seats.find((s) => s.id === id);
  const photoOf = (id: string) => (mine(id) ? persona!.photo : null) || seatOf(id)?.personaPhoto || seatOf(id)?.photo || null;
  const [card, setCard] = useState<CardTarget | null>(null);
  return (
    <>
      <ul className={styles.players} aria-label="플레이어">
        {view.players.map((p) => (
          <li key={p.id} className={`${styles.player} ${p.alive ? "" : styles.dead}`}>
            {/* 참가자를 누르면 프로필/페르소나 카드가 뜬다 (사용자 2026-10-20) */}
            <button
              type="button"
              className={styles.playerBtn}
              aria-label={`${nameOf(p)} 프로필 카드`}
              onClick={() => setCard({ id: p.id, name: nameOf(p), photo: photoOf(p.id), isAI: p.isAI, mine: p.id === view.viewerId })}
            >
              <Avatar photo={photoOf(p.id)} name={nameOf(p)} size={28} />
              <span className={styles.pname}>
                {p.isAI && <><AiBadge />{" "}</>}
                {nameOf(p)}
                {p.id === view.viewerId && <span className={styles.tag}> (나)</span>}
              </span>
            </button>
            {(view.suspicion[p.id] ?? 0) > 0 && <span className={styles.suspect}>의심 {view.suspicion[p.id]}</span>}
            <span className={styles.status}>{statusOf(view, p)}</span>
          </li>
        ))}
      </ul>
      <PlayerCardDialog target={card} roomCode={state.code ?? undefined} onClose={() => setCard(null)} />
    </>
  );
}

/**
 * 대화: 말풍선 (v2.82, 사용자 2026-12-03 "마피아 플레이 화면에 채팅 ui만 넣어놔").
 * 다른 사람 = 아바타 · 이름(AI 배지) · 말풍선, 내 말 = 오른쪽 붉은 말풍선, 사회자 = 폭 전체 줄.
 * 같은 사람이 이어서 한 말은 아바타·이름을 한 번만 보인다(대화가 몰릴 때 한 화면에 더 보이게).
 */
function Feed({ view, narration, dead = [] }: { view: PlayerView; narration: { id: number; at: number; text: string }[]; dead?: PrivateLine[] }) {
  const { state } = useRoom();
  const persona = useMyPersona();
  const myName = persona?.name ?? null;
  const items = useMemo(() => {
    type Item = { key: string; narr: boolean; dead?: boolean; who?: string; id?: string; text: string };
    const out: Item[] = [];
    // 사회자 문장과 사망자 대화(따로 상자 없이, 사용자 2026-10-20 — 서버는 사망자에게만 보낸다)를
    // 생긴 순서대로 공개 대화 사이에 넣는다: (at, seq) 순
    const lines = [
      ...narration.map((n) => ({ at: n.at, seq: n.id, item: { key: `n${n.id}`, narr: true, text: n.text } as Item })),
      ...dead.map((l, i) => ({
        at: l.at ?? 0,
        seq: l.seq ?? 0,
        item: { key: `d${i}`, narr: false, dead: true, who: l.nickname, id: l.seatId, text: l.text } as Item,
      })),
    ].sort((a, b) => a.at - b.at || a.seq - b.seq);
    const flush = (upTo: number) => {
      while (lines.length && lines[0]!.at <= upTo) out.push(lines.shift()!.item);
    };
    view.messages.forEach((m, i) => {
      flush(i);
      out.push({
        key: `m${i}`,
        narr: false,
        who: (m.playerId === view.viewerId && myName) || (view.players.find((p) => p.id === m.playerId)?.name ?? ""),
        id: m.playerId,
        text: m.text,
      });
    });
    flush(Infinity);
    return out;
  }, [view.messages, view.players, view.viewerId, myName, narration, dead]);
  const seats = useMemo(() => new Map(state.seats.map((s) => [s.id, s])), [state.seats]);
  const players = useMemo(() => new Map(view.players.map((p) => [p.id, p])), [view.players]);
  const seatOf = (id: string | undefined) => (id ? seats.get(id) : undefined);
  const photoOf = (id: string | undefined) =>
    (id === view.viewerId ? persona?.photo : null) || seatOf(id)?.personaPhoto || seatOf(id)?.photo || null;
  const isAI = (id: string | undefined) => (id ? players.get(id)?.isAI : undefined) ?? seatOf(id)?.isAI ?? false;

  const ref = useRef<HTMLUListElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [items.length]);

  return (
    <ul ref={ref} className={styles.feed} aria-label="대화" aria-live="polite">
      {items.length === 0 && <li className={ui.hint}>아직 아무 일도 없어요.</li>}
      {items.map((it, i) => {
        if (it.narr) {
          return (
            <li key={it.key} className={styles.narr}>
              <span className={styles.narrTag}>사회자</span> {it.text}
            </li>
          );
        }
        const prev = items[i - 1];
        const mine = !!it.id && it.id === view.viewerId;
        // 바로 앞 줄과 같은 사람(사망자 대화끼리 / 공개 대화끼리)이면 이어 붙인다
        const cont = !!prev && !prev.narr && (prev.id ?? prev.who) === (it.id ?? it.who) && !!prev.dead === !!it.dead;
        const cls = [styles.msg, mine ? styles.msgMine : "", it.dead ? styles.deadLine : "", cont ? styles.msgCont : ""].join(" ");
        return (
          <li key={it.key} className={cls} data-dead={it.dead || undefined} data-mine={mine || undefined}>
            {!mine && (
              <span className={styles.msgAvatar} aria-hidden="true">
                {!cont && <Avatar photo={photoOf(it.id)} name={it.who ?? ""} size={28} />}
              </span>
            )}
            <span className={styles.msgBody}>
              {!mine && !cont ? (
                <span className={styles.msgName}>
                  {isAI(it.id) && <AiBadge />}
                  <strong>{it.who}</strong>
                </span>
              ) : (
                <span className="sr-only">{it.who}</span>
              )}
              <span className="sr-only">: </span>
              <span className={styles.bubble}>{it.text}</span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function RoleMenu({ view, code }: { view: PlayerView; code: string }) {
  const { profile } = useProfile();
  const [open, setOpen] = useState(false);
  const you = view.you;
  if (!you) return null;
  const saved = loadCharacter(code);
  const character = saved && saved !== "none" ? profile?.characters.find((c) => c.id === saved) : undefined;
  const nameOf = (id: string) => view.players.find((p) => p.id === id)?.name ?? id;
  return (
    <div className={styles.roleMenu}>
      <button type="button" className={ui.button} aria-expanded={open} aria-controls="role-popover" onClick={() => setOpen((o) => !o)}>
        내 직업 <ChevronDown size={14} aria-hidden="true" />
      </button>
      {open && (
        <div id="role-popover" className={styles.popover}>
          <p className={styles.popRole}>{ROLE_LABEL[you.role]}</p>
          <p className={styles.popDesc}>{ROLE_DESC[you.role]}</p>
          {you.teammates && you.teammates.length > 0 && (
            <p>동료 마피아: {you.teammates.map(nameOf).join(", ")}</p>
          )}
          {you.investigations && you.investigations.length > 0 && (
            <ul>
              {you.investigations.map((i) => (
                <li key={`${i.day}-${i.targetId}`}>{investigationText(nameOf(i.targetId), i.isMafia, i.day)}</li>
              ))}
            </ul>
          )}
          <p className={styles.popChar}>페르소나: {character ? character.name : "내 프로필"}</p>
        </div>
      )}
    </div>
  );
}

const investigationText = (name: string, isMafia: boolean, day: number) =>
  `${day}일째 조사: ${name} = ${isMafia ? "마피아" : "마피아 아님"}`;

interface PanelProps {
  view: PlayerView;
  picks: Picks;
  update: (p: Partial<Picks>) => void;
  track: (r: Request) => void;
  mafiaLines: PrivateLine[];
  nameOf: (id: string | null) => string;
}

/** 단계와 내 직업에 맞는 컨트롤만 그린다. 다른 직업의 컨트롤은 아예 만들지 않는다. */
function ActionPanel({ view, picks, update, track, mafiaLines, nameOf }: PanelProps) {
  const { actions } = useRoom();
  const me = view.players.find((p) => p.id === view.viewerId);
  const role = view.you?.role;
  const alive = view.players.filter((p) => p.alive);
  const mates = new Set(view.you?.teammates ?? []);

  if (view.phase === "night" && role) {
    if (role === "mafia") {
      const targets = alive.filter((p) => p.id !== me?.id && !mates.has(p.id));
      return (
        <>
          <MafiaChannel lines={mafiaLines} sent={!!picks.mafiaSent} onSend={(t) => { actions.mafiaChat(t); track("mafiaChat"); update({ mafiaSent: true }); }} />
          <Picker
            label="제거할 대상"
            options={targets}
            selected={picks.mafia}
            selectedName={picks.mafia ? nameOf(picks.mafia) : ""}
            onPick={(id) => { actions.mafiaTarget(id); track("mafia"); update({ mafia: id }); }}
          />
        </>
      );
    }
    if (role === "doctor") {
      return (
        <Picker
          label="보호할 사람"
          options={alive}
          selected={picks.doctor}
          selectedName={picks.doctor ? nameOf(picks.doctor) : ""}
          onPick={(id) => { actions.doctorProtect(id); track("doctor"); update({ doctor: id }); }}
        />
      );
    }
    if (role === "police") {
      return (
        <>
          <Picker
            label="조사할 사람"
            options={alive.filter((p) => p.id !== me?.id)}
            selected={picks.police}
            selectedName={picks.police ? nameOf(picks.police) : ""}
            onPick={(id) => { actions.policeInvestigate(id); track("police"); update({ police: id }); }}
          />
          <Investigations view={view} />
        </>
      );
    }
    return <p className={styles.note}>밤입니다. 아침을 기다리세요.</p>;
  }

  if (view.phase === "morning") {
    return (
      <>
        <p className={styles.note}>아침입니다. 곧 낮이 시작됩니다.</p>
        {/* 아침에도 바로 말할 수 있다 (사용자 2026-10-20) */}
        {me?.alive && <SpeakForm placeholder="자유롭게 말해 보세요" onSend={(t) => { actions.speak(t); track("speak"); }} />}
        {role === "police" && <Investigations view={view} />}
      </>
    );
  }

  if (view.phase === "free_talk" || view.phase === "discussion") {
    const marking = view.mode === "classic" && view.phase === "discussion";
    return (
      <>
        {marking && (
          <Picker
            label="의심 표시"
            options={alive.filter((p) => p.id !== me?.id)}
            selected={view.mySuspect ?? undefined}
            selectedName={view.mySuspect ? nameOf(view.mySuspect) : ""}
            onPick={(id) => {
              // 고른 사람을 한 번 더 누르면 표시 취소 ([표시 지우기] 없앰, 사용자 2026-10-21)
              actions.suspect(id === view.mySuspect ? null : id);
              track("suspect");
            }}
          />
        )}
        <SpeakForm placeholder="자유롭게 말해 보세요" onSend={(t) => { actions.speak(t); track("speak"); }} />
        {role === "police" && <Investigations view={view} />}
      </>
    );
  }

  if (view.phase === "vote") {
    const selectedName = picks.vote === undefined ? "" : picks.vote === null ? "기권" : nameOf(picks.vote);
    return (
      <Picker
        label={view.mode === "classic" ? "지목 투표" : "처형할 사람"}
        options={alive.filter((p) => p.id !== me?.id)}
        selected={picks.vote === null ? "abstain" : picks.vote}
        selectedName={selectedName}
        extra={{ id: "abstain", label: "기권" }}
        onPick={(id) => {
          const target = id === "abstain" ? null : id;
          actions.castVote(target);
          track("vote");
          update({ vote: target });
        }}
      />
    );
  }

  if (view.phase === "last_words") {
    if (view.nominee === me?.id) {
      return <SpeakForm placeholder="최후의 발언을 남겨 주세요" onSend={(t) => { actions.speak(t); track("speak"); }} />;
    }
    return <p className={styles.note}>{nameOf(view.nominee)}님의 최후 변론 시간이에요</p>;
  }

  if (view.phase === "final_vote") {
    if (view.nominee === me?.id) return <p className={styles.note}>투표를 기다리는 중</p>;
    const choose = (approve: boolean) => {
      actions.finalVote(approve);
      track("finalVote");
      update({ finalVote: approve });
    };
    return (
      <div className={styles.picker} role="group" aria-label="찬반 투표">
        <p className={styles.pickLabel}>{nameOf(view.nominee)}님을 처형할까요?</p>
        <div className={styles.chips}>
          <button type="button" className={styles.chip} aria-pressed={picks.finalVote === true} onClick={() => choose(true)}>찬성</button>
          <button type="button" className={styles.chip} aria-pressed={picks.finalVote === false} onClick={() => choose(false)}>반대</button>
        </div>
        <p className={styles.chosen} role="status">
          {picks.finalVote === undefined ? "" : `선택함: ${picks.finalVote ? "찬성" : "반대"}`}
        </p>
      </div>
    );
  }

  return null;
}

function Investigations({ view }: { view: PlayerView }) {
  const list = view.you?.investigations ?? [];
  if (list.length === 0) return null;
  const nameOf = (id: string) => view.players.find((p) => p.id === id)?.name ?? id;
  return (
    <ul className={styles.results} aria-label="조사 결과">
      {list.map((i) => (
        <li key={`${i.day}-${i.targetId}`}>{investigationText(nameOf(i.targetId), i.isMafia, i.day)}</li>
      ))}
    </ul>
  );
}

interface PickerProps {
  label: string;
  options: { id: string; name: string }[];
  selected: string | null | undefined;
  selectedName: string;
  extra?: { id: string; label: string };
  onPick: (id: string) => void;
}

function Picker({ label, options, selected, selectedName, extra, onPick }: PickerProps) {
  return (
    <div className={styles.picker} role="group" aria-label={label}>
      <p className={styles.pickLabel}>{label}</p>
      <div className={styles.chips}>
        {options.map((o) => (
          <button key={o.id} type="button" className={styles.chip} aria-pressed={selected === o.id} onClick={() => onPick(o.id)}>
            {o.name}
          </button>
        ))}
        {extra && (
          <button type="button" className={styles.chip} aria-pressed={selected === extra.id} onClick={() => onPick(extra.id)}>
            {extra.label}
          </button>
        )}
      </div>
      <p className={styles.chosen} role="status">{selectedName ? `선택함: ${selectedName}` : ""}</p>
    </div>
  );
}

function SpeakForm({ onSend, placeholder }: { onSend: (t: string) => void; placeholder: string }) {
  const [text, setText] = useState("");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const t = text.trim();
    if (!t || t.length > SPEAK_MAX) return;
    onSend(t);
    setText("");
  };
  return (
    <form className={styles.form} onSubmit={submit}>
      <input
        className={ui.input}
        aria-label="발언"
        value={text}
        maxLength={SPEAK_MAX}
        autoComplete="off"
        placeholder={placeholder}
        onChange={(e) => setText(e.target.value)}
      />
      <button type="submit" className={`${ui.button} ${ui.primary}`} disabled={!text.trim()}>보내기</button>
    </form>
  );
}

function ChannelLines({ lines, label }: { lines: PrivateLine[]; label: string }) {
  return (
    <ul className={styles.channel} aria-label={label}>
      {lines.length === 0 && <li className={ui.hint}>아직 대화가 없어요.</li>}
      {lines.map((l, i) => (
        <li key={i}>
          <strong>{l.nickname}</strong>: {l.text}
        </li>
      ))}
    </ul>
  );
}

function MafiaChannel({ lines, sent, onSend }: { lines: PrivateLine[]; sent: boolean; onSend: (t: string) => void }) {
  const [text, setText] = useState("");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const t = text.trim();
    if (!t || sent) return;
    onSend(t);
    setText("");
  };
  return (
    <div className={styles.channelBox}>
      <p className={styles.pickLabel}>마피아 채널 (마피아끼리만 보임)</p>
      <ChannelLines lines={lines} label="마피아 채널" />
      <form className={styles.form} onSubmit={submit}>
        <input
          className={ui.input}
          aria-label="마피아 제안"
          value={text}
          maxLength={CHANNEL_MAX}
          disabled={sent}
          autoComplete="off"
          placeholder={sent ? "이번 밤 제안은 보냈어요" : "제안은 한 번만 보낼 수 있어요"}
          onChange={(e) => setText(e.target.value)}
        />
        <button type="submit" className={ui.button} disabled={sent || !text.trim()}>제안</button>
      </form>
    </div>
  );
}

function DeadPanel({ view, track }: { view: PlayerView; track: (r: Request) => void }) {
  const { actions } = useRoom();
  const [text, setText] = useState("");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const t = text.trim();
    if (!t) return;
    actions.deadChat(t);
    track("deadChat");
    setText("");
  };
  return (
    <div className={styles.channelBox}>
      <p className={styles.note}>당신은 쓰러졌어요. 공개 대화에는 쓸 수 없고, 여기서 쓴 말은 사망자끼리만 보여요.</p>
      {view.phase !== "ended" && (
        <>
          <form className={styles.form} onSubmit={submit}>
            <input
              className={ui.input}
              aria-label="사망자 채널 메시지"
              value={text}
              maxLength={CHANNEL_MAX}
              autoComplete="off"
              placeholder="사망자끼리 이야기해요"
              onChange={(e) => setText(e.target.value)}
            />
            <button type="submit" className={ui.button} disabled={!text.trim()}>보내기</button>
          </form>
        </>
      )}
    </div>
  );
}
