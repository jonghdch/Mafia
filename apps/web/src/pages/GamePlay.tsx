import type { PlayerView } from "@mafia/engine";
import { ChevronDown } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { AiBadge } from "../components/AiBadge";
import { Avatar } from "../components/Avatar";
import { ErrorLine } from "../components/ErrorLine";
import { LeaveButton } from "../components/LeaveButton";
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
  mafiaSent?: boolean;
}

/** 서버로 보낸 요청의 종류. 오류가 어느 요청 때문인지 가리는 데 쓴다. */
type Request = "mafia" | "doctor" | "police" | "vote" | "mafiaChat" | "deadChat" | "speak";

/** GAME_PLAY_01 게임 진행. 서버가 내게 준 view 와 동기화 상태만 그린다. */
export function GamePlay() {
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
      if (failed === "mafia" || failed === "doctor" || failed === "police" || failed === "vote") {
        setPicks((p) => (p.key === stepKey ? { ...p, [failed]: undefined } : p));
      } else if (failed === "mafiaChat") {
        setPicks((p) => (p.key === stepKey ? { ...p, mafiaSent: false } : p));
      }
    }
  }, [state.lastError, stepKey]);

  const speakerName = nameOf(view.currentSpeaker);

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
          <Feed view={view} narration={state.narration} />
          <section className={styles.panel} aria-label="행동">
            {me && !me.alive ? (
              <DeadPanel view={view} lines={state.deadChat} track={track} />
            ) : (
              <ActionPanel
                view={view}
                speakerName={speakerName}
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

function PlayerList({ view }: { view: PlayerView }) {
  const { state } = useRoom();
  const photoOf = (id: string) => state.seats.find((s) => s.id === id)?.photo || null;
  return (
    <ul className={styles.players} aria-label="플레이어">
      {view.players.map((p) => (
        <li key={p.id} className={`${styles.player} ${p.alive ? "" : styles.dead}`}>
          <Avatar photo={photoOf(p.id)} name={p.name} size={28} />
          <span className={styles.pname}>
            {p.name}
            {p.isAI && <> <AiBadge /></>}
            {p.id === view.viewerId && <span className={styles.tag}> (나)</span>}
          </span>
          <span className={styles.status}>
            {!p.alive ? "✕ 사망" : p.id === view.currentSpeaker ? "말하는 중" : "생존"}
          </span>
        </li>
      ))}
    </ul>
  );
}

function Feed({ view, narration }: { view: PlayerView; narration: { id: number; at: number; text: string }[] }) {
  const items = useMemo(() => {
    const out: { key: string; narr: boolean; who?: string; text: string }[] = [];
    const lines = [...narration];
    const flush = (upTo: number) => {
      while (lines.length && lines[0]!.at <= upTo) {
        const l = lines.shift()!;
        out.push({ key: `n${l.id}`, narr: true, text: l.text });
      }
    };
    view.messages.forEach((m, i) => {
      flush(i);
      out.push({
        key: `m${i}`,
        narr: false,
        who: view.players.find((p) => p.id === m.playerId)?.name ?? "",
        text: m.text,
      });
    });
    flush(Infinity);
    return out;
  }, [view.messages, view.players, narration]);

  const ref = useRef<HTMLUListElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [items.length]);

  return (
    <ul ref={ref} className={styles.feed} aria-label="대화" aria-live="polite">
      {items.length === 0 && <li className={ui.hint}>아직 아무 일도 없어요.</li>}
      {items.map((it) =>
        it.narr ? (
          <li key={it.key} className={styles.narr}>
            <span className={styles.narrTag}>사회자</span> {it.text}
          </li>
        ) : (
          <li key={it.key}>
            <strong>{it.who}</strong>: {it.text}
          </li>
        ),
      )}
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
          <p className={styles.popChar}>캐릭터: {character ? character.name : "캐릭터 없이"}</p>
        </div>
      )}
    </div>
  );
}

const investigationText = (name: string, isMafia: boolean, day: number) =>
  `${day}일째 조사: ${name} = ${isMafia ? "마피아" : "마피아 아님"}`;

interface PanelProps {
  view: PlayerView;
  speakerName: string;
  picks: Picks;
  update: (p: Partial<Picks>) => void;
  track: (r: Request) => void;
  mafiaLines: PrivateLine[];
  nameOf: (id: string | null) => string;
}

/** 단계와 내 직업에 맞는 컨트롤만 그린다. 다른 직업의 컨트롤은 아예 만들지 않는다. */
function ActionPanel({ view, speakerName, picks, update, track, mafiaLines, nameOf }: PanelProps) {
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
        <p className={styles.note}>아침입니다. 곧 토론이 시작됩니다.</p>
        {role === "police" && <Investigations view={view} />}
      </>
    );
  }

  if (view.phase === "discussion") {
    if (view.currentSpeaker === me?.id) return <SpeakForm onSend={(t) => { actions.speak(t); track("speak"); }} />;
    return (
      <>
        <p className={styles.note}>{speakerName ? `${speakerName} 님이 말하는 중…` : "곧 투표가 시작됩니다."}</p>
        {role === "police" && <Investigations view={view} />}
      </>
    );
  }

  if (view.phase === "vote") {
    const selectedName = picks.vote === undefined ? "" : picks.vote === null ? "기권" : nameOf(picks.vote);
    return (
      <Picker
        label="처형할 사람"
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

function SpeakForm({ onSend }: { onSend: (t: string) => void }) {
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
        placeholder="내 차례예요. 발언을 입력하세요"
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

function DeadPanel({ view, lines, track }: { view: PlayerView; lines: PrivateLine[]; track: (r: Request) => void }) {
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
      <p className={styles.note}>당신은 쓰러졌어요. 공개 대화는 읽기만 할 수 있어요.</p>
      {view.phase !== "ended" && (
        <>
          <p className={styles.pickLabel}>사망자 채널 (사망자끼리만 보임)</p>
          <ChannelLines lines={lines} label="사망자 채널" />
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
