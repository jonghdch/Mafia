import { OPENING_LINES, SEARCH_TEXT_MAX, SEARCH_TRIES, type MysteryPhase, type MysteryView } from "@mafia/engine";
import { Check } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { AiBadge } from "../components/AiBadge";
import { Dialog } from "../components/Dialog";
import { ErrorLine } from "../components/ErrorLine";
import { LeaveButton } from "../components/LeaveButton";
import { MansionMap } from "../components/MansionMap";
import { MysteryRules } from "../components/MysteryRules";
import { RoleHelp } from "../components/RoleHelp";
import { PlayerCardDialog, type CardTarget } from "../components/PlayerCardDialog";
import { SpectatorLeave } from "../components/SpectatorLeave";
import ui from "../components/ui.module.css";
import { formatTime } from "../lib/gameText";
import { useRoom } from "../lib/RoomContext";
import type { Seat } from "../lib/roomSession";
import { MysteryRole } from "./MysteryRole";
import { useCountdown } from "../lib/useCountdown";
import styles from "./MysteryPlay.module.css";

const CHAT_MAX = 500;

export function phaseTitle(phase: MysteryPhase, round: number): string {
  switch (phase) {
    case "reading": return "대본 읽기";
    case "opening": return "오프닝";
    case "investigate": return `${round}라운드 조사`;
    case "discuss": return `${round}라운드 토론`;
    case "accuse": return "범인 지목";
    case "revote": return "재투표";
    case "ended": return "엔딩";
  }
}

/** MM_PLAY_01 머더 미스터리 게임. 서버가 내게 준 보기(mview)만 그린다 */
export function MysteryPlay() {
  const { state } = useRoom();
  const raw = state.mystery;
  const remaining = useCountdown(state.deadline, state.clockOffset);
  const [sheet, setSheet] = useState<"story" | "map" | "rules" | null>(null);
  const [cardOf, setCardOf] = useState<CardTarget | null>(null);
  if (!raw) {
    return (
      <div className={styles.page}>
        <p role="status" className={styles.loading}>게임 정보를 받는 중이에요…</p>
      </div>
    );
  }
  // 페르소나를 고른 사람은 페르소나 이름으로 부른다 (닉네임은 참가자 줄에 작게)
  const named = withPersonaNames(raw, state.seats);
  const v = named;
  const spectator = state.spectator || !v.you;
  if (v.phase === "reading") return <MysteryRole v={v} spectator={spectator} />;
  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <h1 className={styles.title} aria-live="polite">
          {v.story.title} · {phaseTitle(v.phase, v.round)}
        </h1>
        {spectator && <span className={styles.tag}>관전 중</span>}
        <span className={styles.timer} aria-label="남은 시간">
          {remaining === null || v.phase === "ended" ? "" : formatTime(remaining)}
        </span>
        <div className={styles.headRight}>
          {/* 언제든 다시 보기: 처음 이야기, 지도 (사용자 2026-10-20) */}
          <button type="button" className={`${ui.button} ${ui.ghost}`} onClick={() => setSheet("story")}>사건 개요</button>
          <button type="button" className={`${ui.button} ${ui.ghost}`} onClick={() => setSheet("map")}>지도</button>
          <button type="button" className={`${ui.button} ${ui.ghost}`} onClick={() => setSheet("rules")}>규칙</button>
          {spectator || v.phase === "ended" ? <SpectatorLeave /> : <LeaveButton />}
        </div>
      </header>
      <Players v={named} onOpen={setCardOf} />
      {/* 읽기만 하는 창이라 바깥을 눌러도, [닫기]로도 닫힌다. 전에는 Esc 뿐이었다 (사용자 2026-10-22 "팝업 안꺼지는데") */}
      <Dialog dismissible open={sheet === "story"} onClose={() => setSheet(null)} title="사건 개요">
        <p className={styles.intro}>{v.story.intro}</p>
        <SheetClose onClose={() => setSheet(null)} />
      </Dialog>
      <Dialog dismissible wide open={sheet === "map"} onClose={() => setSheet(null)} title="지도">
        <div className={styles.mapSheet}>
          <MansionMap image={v.story.map.image} locations={v.story.map.locations} selected={lastPlace(v)} locked />
          <p className={ui.hint}>{lastPlace(v) ? `강조된 곳이 내가 마지막으로 간 장소예요.` : "아직 간 곳이 없어요."}</p>
        </div>
        <SheetClose onClose={() => setSheet(null)} />
      </Dialog>
      <Dialog dismissible open={sheet === "rules"} onClose={() => setSheet(null)} title="게임 규칙">
        <MysteryRules />
        <SheetClose onClose={() => setSheet(null)} />
      </Dialog>
      <FoundClues v={v} />
      <PlayerCardDialog target={cardOf} roomCode={state.code ?? undefined} onClose={() => setCardOf(null)} />
      <div className={styles.body}>
        <main className={styles.main}>
          {v.phase === "ended" ? <Ending v={v} /> : <Stage v={v} spectator={spectator} />}
          <ErrorLine error={state.lastError} />
        </main>
        <aside className={styles.side}>
          {v.you && <MyRole v={v} />}
          {v.you && <MyClues v={v} />}
          <Revealed v={v} />
        </aside>
      </div>
    </div>
  );
}

/** 참가자 이름 = 페르소나 이름(있으면). 원래 닉네임은 `nick` 에 */
type Named = Omit<MysteryView, "players"> & { players: (MysteryView["players"][number] & { nick: string; photo: string })[] };
export function withPersonaNames(v: MysteryView, seats: Seat[]): Named {
  return {
    ...v,
    players: v.players.map((p) => {
      const seat = seats.find((s) => s.id === p.id);
      return { ...p, name: seat?.personaName || p.name, nick: p.name, photo: seat?.personaPhoto || seat?.photo || "" };
    }),
  };
}

const nameOf = (v: MysteryView, id: string | null) => v.players.find((p) => p.id === id)?.name ?? "";
const placeOf = (v: MysteryView, id: string | null) => v.story.map.locations.find((l) => l.id === id)?.name ?? "";
/** "서재로" / "정원으로": 받침이 있으면(ㄹ 받침 빼고) 으로 */
function toPlace(name: string): string {
  const code = name.charCodeAt(name.length - 1) - 0xac00;
  const jong = code >= 0 && code < 11172 ? code % 28 : 0;
  return `${name}${jong === 0 || jong === 8 ? "로" : "으로"}`;
}

/** 머피아: 내가 쓰러졌나 */
const iAmDead = (v: MysteryView) => !!v.you && v.players.find((p) => p.id === v.viewerId)?.alive === false;
const DEAD_NOTE = "쓰러진 사람은 이동·대화·지목을 할 수 없어요. 끝까지 지켜봐 주세요.";

/** 이번 단계에 할 일을 마쳤나 (준비·이동·지목) */
function doneIds(v: MysteryView): string[] {
  if (v.phase === "investigate") return v.moved;
  if (v.phase === "accuse" || v.phase === "revote") return v.voted;
  return v.ready;
}

/** 이번 판에 내가 마지막으로 간 곳 (조사 중이면 지금 고른 곳) */
function lastPlace(v: MysteryView): string | null {
  return v.you?.move ?? v.you?.seen.at(-1)?.locationId ?? null;
}

/** 참가자 칩을 누르면 그 사람의 페르소나 카드 (사용자 2026-10-20) */
function Players({ v, onOpen }: { v: Named; onOpen(t: CardTarget): void }) {
  const done = new Set(doneIds(v));
  return (
    <ul className={styles.players} aria-label="참가자">
      {v.players.map((p) => (
        <li key={p.id}>
          <button
            type="button"
            className={styles.player}
            data-me={p.id === v.viewerId || undefined}
            data-dead={!p.alive || undefined}
            aria-label={`${p.name} 프로필 카드`}
            onClick={() => onOpen({ id: p.id, name: p.name, photo: p.photo || null, isAI: p.isAI, mine: p.id === v.viewerId })}
          >
            {p.isAI && <AiBadge />}
            {/* 배역 · 이름 순서 (사용자 2026-10-20 "이름이랑 직업 위치 바꿔") */}
            <span className={styles.pRole}>{p.role.name}</span>
            <span className={styles.pName}>{p.name}</span>
            {p.name !== p.nick && <span className={styles.pNick}>({p.nick})</span>}
            {!p.alive && <span className={styles.deadTag}>사망</span>}
            {done.has(p.id) && (
              <span className={styles.done}>
                <Check size={14} aria-hidden="true" />
                <span className="sr-only">완료</span>
              </span>
            )}
          </button>
        </li>
      ))}
    </ul>
  );
}

function Stage({ v, spectator }: { v: MysteryView; spectator: boolean }) {
  if (iAmDead(v) && v.phase !== "reading") {
    return (
      <>
        {v.phase === "investigate" && <Investigate v={v} spectator />}
        <Chat v={v} canSend={false} note={DEAD_NOTE} />
      </>
    );
  }
  switch (v.phase) {
    case "reading":
      return (
        <section className={styles.card} aria-labelledby="mm-intro">
          <h2 id="mm-intro" className={styles.h2}>사건 개요</h2>
          <p className={styles.intro}>{v.story.intro}</p>
          <p className={ui.hint}>오른쪽 내 배역을 읽고 준비되면 눌러 주세요. 모두 준비하면 오프닝이 시작돼요.</p>
          {!spectator && <ReadyButton v={v} label="준비 완료" />}
        </section>
      );
    case "opening":
      return (
        <>
          <Chat v={v} canSend={!spectator} />
          {!spectator && <ReadyButton v={v} label="다음으로" />}
        </>
      );
    case "investigate": {
      // 장소에 가면 거기 있는 사람끼리만 대화 (사용자 2026-10-23). 고르기 전에는 앞선 대화를 읽기만 (2026-10-20)
      const at = v.you?.move ?? null;
      return (
        <>
          <Investigate v={v} spectator={spectator} />
          <Chat
            v={v}
            canSend={!spectator && !!at}
            note={spectator ? undefined : at ? `${placeOf(v, at)}에 있는 사람에게만 보여요.` : "장소를 고르면 거기 있는 사람과 이야기할 수 있어요."}
          />
        </>
      );
    }
    case "discuss":
      return (
        <>
          <Chat v={v} canSend={!spectator} />
          {!spectator && <ReadyButton v={v} label="다음으로" />}
        </>
      );
    case "accuse":
    case "revote":
      return (
        <>
          {!spectator && <Accuse v={v} />}
          <Chat v={v} canSend={!spectator} />
        </>
      );
    default:
      return null;
  }
}

function ReadyButton({ v, label }: { v: MysteryView; label: string }) {
  const { actions } = useRoom();
  const ready = v.viewerId !== null && v.ready.includes(v.viewerId);
  return (
    <div className={styles.readyRow}>
      {ready ? (
        <>
          <span className={ui.hint}>다른 사람을 기다리는 중이에요…</span>
          <button type="button" className={ui.button} onClick={actions.unready}>준비 취소</button>
        </>
      ) : (
        <button type="button" className={`${ui.button} ${ui.primary}`} onClick={actions.ready}>{label}</button>
      )}
    </div>
  );
}

function Investigate({ v, spectator }: { v: MysteryView; spectator: boolean }) {
  const { actions } = useRoom();
  const you = v.you;
  const moved = !!you?.move;
  // 가면 라운드 끝까지 못 옮기니 한 번 더 묻는다 (사용자 2026-10-23 "그 장소가면 턴 끝나기 전까지 못옮김")
  const [picked, setPicked] = useState<string | null>(null);
  useEffect(() => setPicked(null), [v.round]);
  return (
    <>
      <p className={ui.hint} role="status">
        {spectator
          ? "참가자들이 장소를 골라 조사하는 중이에요."
          : moved
            ? `${placeOf(v, you!.move)}에 있어요. ${you!.here.length ? `함께 있는 사람: ${you!.here.map((id) => nameOf(v, id)).join(", ")}` : "아직 아무도 없어요."}`
            : "조사할 장소를 하나 고르세요. 가면 이번 라운드가 끝날 때까지 옮길 수 없어요."}
      </p>
      <MansionMap
        image={v.story.map.image}
        locations={v.story.map.locations}
        selected={you?.move ?? picked}
        locked={spectator || moved}
        onPick={setPicked}
      />
      {!spectator && !moved && picked && (
        <div className={styles.readyRow}>
          <button type="button" className={`${ui.button} ${ui.primary}`} onClick={() => actions.move(picked)}>
            {toPlace(placeOf(v, picked))} 가기
          </button>
        </div>
      )}
      {you && moved && <SearchBox v={v} />}
      {/* 범인 쪽만: 이동한 곳의 단서 하나를 숨길 수 있다 (사용자 2026-10-20 "단서 숨기기").
          머피아면 숨기기 대신 살인도 고를 수 있다 (사용자 2026-10-20 "라운드마다 가능") */}
      {you && (you.culprit || you.accomplice) && moved && !you.hideDecided && (
        <section className={styles.hide} aria-labelledby="mm-hide">
          <h2 id="mm-hide" className={styles.h2}>{v.murder ? "이번 라운드 행동" : "흔적 지우기"}</h2>
          <p className={ui.hint}>
            {v.murder ? "단서 하나를 숨기거나, 살인을 시도하거나, 아무것도 하지 않을 수 있어요. 하나만 고를 수 있어요. " : ""}
            {you.hideOptions.length > 0
              ? "이곳에서 찾을 수 있는 단서예요. 하나를 숨기면 엔딩 전까지 아무도 찾지 못해요."
              : "이곳에는 숨길 단서가 없어요."}
          </p>
          <ul className={styles.hideList}>
            {you.hideOptions.map((c) => (
              <li key={c.id}>
                <span>{c.text}</span>
                <button type="button" className={ui.button} aria-label={`${c.text} 숨기기`} onClick={() => actions.hide(c.id)}>
                  숨기기
                </button>
              </li>
            ))}
          </ul>
          {v.murder && you.canKill && (
            <div className={styles.killRow}>
              <button type="button" className={`${ui.button} ${ui.primary}`} onClick={actions.kill}>살인 시도</button>
              <span className={ui.hint}>이곳에 나 말고 딱 한 사람만 있으면 성공해요.</span>
            </div>
          )}
          <button type="button" className={`${ui.button} ${ui.ghost}`} onClick={() => actions.hide(null)}>
            {v.murder ? "아무것도 안 함" : "숨기지 않기"}
          </button>
        </section>
      )}
      {you?.killing && <p className={ui.hint} role="status">이번 라운드에 살인을 시도해요. 조사가 끝나면 결과가 나와요.</p>}
    </>
  );
}

/** 이 장소에서 할 행동을 글로 쓰고 [실행하기] → AI 판정. 결과는 장면 묘사 + 찾은 단서 원문 (사용자 2026-10-23) */
function SearchBox({ v }: { v: MysteryView }) {
  const { actions } = useRoom();
  const you = v.you!;
  const [text, setText] = useState("");
  const total = SEARCH_TRIES[v.difficulty];
  const done = you.searches.filter((x) => x.round === v.round);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const t = text.trim();
    if (!t || you.searching !== null) return;
    actions.search(t);
    setText("");
  };
  return (
    <section className={styles.search} aria-labelledby="mm-search">
      <div className={styles.searchHead}>
        <h2 id="mm-search" className={styles.h2}>조사 행동</h2>
        <span className={ui.hint}>남은 행동 {you.triesLeft}/{total}</span>
      </div>
      {done.length > 0 && (
        <ol className={styles.results} aria-label="이번 라운드 행동">
          {done.map((x, i) => (
            <li key={i}>
              <p className={styles.act}>{x.text}</p>
              {x.narration && <p className={styles.scene}>{x.narration}</p>}
              {x.clue && (
                <div className={styles.foundCard}>
                  <p className={styles.clueLabel}>단서 발견</p>
                  <p>{x.clue.text}</p>
                </div>
              )}
            </li>
          ))}
        </ol>
      )}
      {you.searching !== null && (
        <p className={ui.hint} role="status">
          살펴보는 중… <span className={styles.act}>{you.searching}</span>
        </p>
      )}
      {you.triesLeft === 0 && you.searching === null ? (
        <p className={ui.hint}>이번 라운드 행동을 다 썼어요. 같은 장소 사람과 이야기하며 기다려요.</p>
      ) : (
        you.triesLeft > 0 && (
          <form className={styles.chatForm} onSubmit={submit}>
            <input
              className={ui.input}
              aria-label="무엇을 할까요?"
              value={text}
              maxLength={SEARCH_TEXT_MAX}
              autoComplete="off"
              placeholder="무엇을 할까요? 예: 책상 서랍을 열어 본다"
              onChange={(e) => setText(e.target.value)}
            />
            <button type="submit" className={`${ui.button} ${ui.primary}`} disabled={!text.trim() || you.searching !== null}>
              실행하기
            </button>
          </form>
        )
      )}
    </section>
  );
}

/**
 * 조사 결과: 조사에서 토론으로 넘어가는 순간, 이번 라운드에 찾은 단서를 카드처럼 한 장씩 보여 준다
 * (사용자 2026-10-20 "단서 발견 연출"). 다시 접속해 토론 중에 들어온 경우엔 띄우지 않는다.
 */
function FoundClues({ v }: { v: MysteryView }) {
  const prevPhase = useRef(v.phase);
  const [shown, setShown] = useState<{ round: number; i: number } | null>(null);
  useEffect(() => {
    if (prevPhase.current === "investigate" && v.phase === "discuss" && v.you) setShown({ round: v.round, i: 0 });
    prevPhase.current = v.phase;
  }, [v.phase, v.round, v.you]);
  if (!shown || !v.you) return null;
  const clues = v.you.clues.filter((c) => c.round === shown.round);
  const seen = v.you.seen.find((s) => s.round === shown.round);
  const clue = clues[shown.i];
  const close = () => setShown(null);
  return (
    <Dialog open onClose={close} title={`${shown.round}라운드 조사 결과`}>
      <div className={styles.found}>
        {seen && (
          <p className={ui.hint}>
            {/* 이름 뒤 조사(을/를)를 피하려고 "마주친 사람:" 꼴로 쓴다 */}
            {placeOf(v, seen.locationId)} · {seen.with.length ? `마주친 사람: ${seen.with.map((id) => nameOf(v, id)).join(", ")}` : "아무도 마주치지 않았어요."}
          </p>
        )}
        {clue ? (
          <>
            {/* key 를 바꿔 카드가 넘어갈 때마다 뒤집히는 움직임을 다시 튼다 */}
            <div key={clue.id} className={styles.clueCard}>
              <p className={styles.clueLabel}>단서 {shown.i + 1} / {clues.length}</p>
              <p className={styles.clueText}>{clue.text}</p>
            </div>
            <div className={styles.readyRow}>
              {shown.i + 1 < clues.length ? (
                <button type="button" className={`${ui.button} ${ui.primary}`} onClick={() => setShown({ ...shown, i: shown.i + 1 })}>다음 단서</button>
              ) : (
                <button type="button" className={`${ui.button} ${ui.primary}`} onClick={close}>닫기</button>
              )}
            </div>
          </>
        ) : (
          <>
            <p className={styles.clueText}>아무것도 찾지 못했어요.</p>
            <div className={styles.readyRow}>
              <button type="button" className={`${ui.button} ${ui.primary}`} onClick={close}>닫기</button>
            </div>
          </>
        )}
      </div>
    </Dialog>
  );
}

function Chat({ v, canSend, note }: { v: MysteryView; canSend: boolean; note?: string }) {
  const { state, actions } = useRoom();
  const [text, setText] = useState("");
  const listRef = useRef<HTMLUListElement>(null);
  // 오프닝 자기소개는 한 사람당 두 줄 (사용자 2026-10-20)
  const intro = v.phase === "opening" && v.you !== null;
  // 사회자 줄(진행 멘트)을 생긴 순서대로 대화 사이에 넣는다
  const items: { key: string; narr: boolean; who?: string; text: string; place?: string }[] = [];
  const narr = [...state.narration].sort((a, b) => a.at - b.at || a.id - b.id);
  const flush = (upTo: number) => {
    while (narr.length && narr[0]!.at <= upTo) {
      const n = narr.shift()!;
      items.push({ key: `n${n.id}`, narr: true, text: n.text });
    }
  };
  v.messages.forEach((m, i) => {
    flush(i);
    items.push({ key: `m${i}`, narr: false, who: nameOf(v, m.playerId), text: m.text, ...(m.locationId ? { place: placeOf(v, m.locationId) } : {}) });
  });
  flush(Infinity);
  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [items.length]);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const t = text.trim();
    if (!t) return;
    actions.speak(t);
    setText("");
  };
  return (
    <section className={styles.chat} aria-label="대화">
      <ul ref={listRef} className={styles.feed} aria-live="polite">
        {items.length === 0 && <li className={ui.hint}>아직 대화가 없어요.</li>}
        {items.map((it) =>
          it.narr ? (
            <li key={it.key} className={styles.narr}>
              <span className={styles.narrTag}>사회자</span> {it.text}
            </li>
          ) : (
            <li key={it.key}>
              {/* 조사 중 장소 대화는 어디서 한 말인지 붙인다 */}
              {it.place && <span className={styles.placeTag}>{it.place}</span>}
              <strong>{it.who}</strong> {it.text}
            </li>
          ),
        )}
      </ul>
      {note && <p className={ui.hint}>{note}</p>}
      {canSend && intro && v.you!.introLeft === 0 ? (
        <p className={ui.hint} role="status">소개를 다 했어요. 다른 사람을 기다려요.</p>
      ) : canSend && (
        <form className={styles.chatForm} onSubmit={submit}>
          {intro && <span className={styles.introCount}>소개 {OPENING_LINES - v.you!.introLeft}/{OPENING_LINES}</span>}
          <input
            className={ui.input}
            aria-label="메시지"
            value={text}
            maxLength={CHAT_MAX}
            autoComplete="off"
            placeholder="메시지를 입력하세요"
            onChange={(e) => setText(e.target.value)}
          />
          <button type="submit" className={ui.button} disabled={!text.trim()}>보내기</button>
        </form>
      )}
    </section>
  );
}

function Accuse({ v }: { v: MysteryView }) {
  const { actions } = useRoom();
  const key = `${v.phase}|${v.round}`;
  const [pick, setPick] = useState<{ key: string; target: string; evidence: string; method: string }>({ key, target: "", evidence: "", method: "" });
  const cur = pick.key === key ? pick : { key, target: "", evidence: "", method: "" };
  const pool = (v.accuse.candidates ?? v.players.filter((p) => p.alive).map((p) => p.id)).filter((id) => id !== v.viewerId);
  const opts = v.accuse.options;
  const ready = !!cur.target && (!opts || (!!cur.evidence && !!cur.method));
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!ready) return;
    actions.accuse(cur.target, opts ? { evidence: cur.evidence, method: cur.method } : undefined);
  };
  const mine = v.you?.vote;
  return (
    <form className={styles.card} onSubmit={submit}>
      <fieldset className={styles.fieldset}>
        <legend className={styles.h2}>범인 지목</legend>
        <p className={ui.hint}>
          {v.phase === "revote" ? "표가 같아 동률인 사람끼리 한 번 더 지목해요." : v.match === "team" ? "가장 많이 지목된 사람이 범인으로 지목돼요." : "각자 범인을 적어 내요. 맞힌 사람만 이겨요."}
        </p>
        <div className={styles.suspects}>
          {pool.map((id) => {
            const p = v.players.find((x) => x.id === id)!;
            return (
              <label key={id} className={styles.suspect}>
                <input type="radio" name="suspect" value={id} checked={cur.target === id} onChange={() => setPick({ ...cur, target: id })} />
                {p.name} · {p.role.name}
              </label>
            );
          })}
        </div>
      </fieldset>
      {opts && (
        <div className={styles.answers}>
          <div className={ui.field}>
            <label className={ui.label} htmlFor="mm-evidence">결정적 증거</label>
            <select id="mm-evidence" className={ui.input} value={cur.evidence} onChange={(e) => setPick({ ...cur, evidence: e.target.value })}>
              <option value="">고르세요</option>
              {opts.evidence.map((o) => <option key={o} value={o}>{o}</option>)}
            </select>
          </div>
          <div className={ui.field}>
            <label className={ui.label} htmlFor="mm-method">수법</label>
            <select id="mm-method" className={ui.input} value={cur.method} onChange={(e) => setPick({ ...cur, method: e.target.value })}>
              <option value="">고르세요</option>
              {opts.method.map((o) => <option key={o} value={o}>{o}</option>)}
            </select>
          </div>
        </div>
      )}
      <div className={styles.readyRow}>
        {mine && <span className={ui.hint}>{nameOf(v, mine.targetId)} 님을 지목했어요. 다른 사람을 기다리는 중이에요.</span>}
        <button type="submit" className={`${ui.button} ${ui.primary}`} disabled={!ready}>지목하기</button>
      </div>
    </form>
  );
}

function MyRole({ v }: { v: MysteryView }) {
  const you = v.you!;
  const me = v.players.find((p) => p.id === v.viewerId);
  return (
    <section className={styles.panel} aria-labelledby="mm-role">
      <h2 id="mm-role" className={styles.panelTitle}>내 배역</h2>
      <p className={styles.roleName}>{me?.role.name}</p>
      <p className={styles.small}>{me?.role.profile}</p>
      {you.keywords.length > 0 && <p className={styles.keywords}>{you.keywords.join(" · ")}</p>}
      <p className={styles.label}>비밀 · 나만 보여요</p>
      <p className={styles.secret}>{you.secret}</p>
      {you.goals.length > 0 && (
        <>
          <p className={styles.label}>개인 목표</p>
          <ul className={styles.goals}>
            {you.goals.map((g) => (
              <li key={g.id} data-done={g.done || undefined}>
                {g.done ? "달성 · " : ""}
                {g.text}
              </li>
            ))}
          </ul>
        </>
      )}
      <RoleHelp talk={you.talk} ask={you.ask} />
      {you.case && (
        <div className={styles.culprit}>
          <p className={styles.culpritTitle}>{you.culprit ? "당신이 범인이에요" : "당신은 공범이에요"}</p>
          <p className={styles.label}>동기</p>
          <p className={styles.small}>{you.case.motive}</p>
          <p className={styles.label}>수법</p>
          <p className={styles.small}>{you.case.method}</p>
          <p className={styles.label}>그날 밤</p>
          <ol className={styles.timeline}>
            {you.case.timeline.map((t) => <li key={t}>{t}</li>)}
          </ol>
          <RoleHelp talk={[]} ask={[]} cover={you.case.cover} />
          {you.hid.length > 0 && <p className={styles.small}>숨긴 단서: {you.hid.map((h) => h.text).join(", ")}</p>}
        </div>
      )}
    </section>
  );
}

function MyClues({ v }: { v: MysteryView }) {
  const { actions } = useRoom();
  const you = v.you!;
  const canReveal = v.phase === "discuss" || v.phase === "accuse" || v.phase === "revote";
  return (
    <section className={styles.panel} aria-labelledby="mm-clues">
      <h2 id="mm-clues" className={styles.panelTitle}>내 단서</h2>
      {you.clues.length === 0 ? (
        <p className={styles.small}>아직 찾은 단서가 없어요.</p>
      ) : (
        <ul className={styles.clues}>
          {you.clues.map((c) => (
            <li key={c.id}>
              <p>{c.text}</p>
              <p className={styles.meta}>
                {c.round}라운드 · {placeOf(v, c.locationId)}
                {c.revealed && " · 공개함"}
              </p>
              {!c.revealed && canReveal && (
                <button type="button" className={`${ui.button} ${styles.small}`} aria-label={`${c.text} 공개`} onClick={() => actions.reveal(c.id)}>
                  공개
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {you.seen.length > 0 && (
        <>
          <p className={styles.label}>내가 간 곳 · 거기서 본 사람</p>
          <ul className={styles.seen}>
            {you.seen.map((s) => (
              <li key={s.round}>
                {s.round}라운드 {placeOf(v, s.locationId)} · {s.with.length ? s.with.map((id) => nameOf(v, id)).join(", ") : "아무도 없었어요"}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function Revealed({ v }: { v: MysteryView }) {
  return (
    <section className={styles.panel} aria-labelledby="mm-public">
      <h2 id="mm-public" className={styles.panelTitle}>공개된 단서</h2>
      {v.revealed.length === 0 ? (
        <p className={styles.small}>아직 공개된 단서가 없어요.</p>
      ) : (
        <ul className={styles.clues}>
          {v.revealed.map((r) => (
            <li key={r.id}>
              <p>{r.text}</p>
              <p className={styles.meta}>
                {v.deaths.some((d) => d.playerId === r.by) ? `${nameOf(v, r.by)} (시신에서)` : `${nameOf(v, r.by)} 공개`}
              </p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** 엔딩을 펼치는 순서 (사용자 2026-10-20 "엔딩 차례로 공개") */
const ENDING_STEPS = ["범인", "동기", "수법", "그날 밤", "모든 단서", "모두의 비밀", "점수"] as const;
const LAST_STEP = ENDING_STEPS.length - 1;

function Ending({ v }: { v: MysteryView }) {
  const { state, actions } = useRoom();
  const [step, setStep] = useState(0);
  const r = v.result!;
  const roleName = (playerId: string | null) => v.players.find((p) => p.id === playerId)?.role.name ?? "";
  const culpritWon = r.winners.includes(r.culpritId);
  const iWon = v.viewerId !== null && r.winners.includes(v.viewerId);
  const isHost = state.mySeatId !== null && state.mySeatId === state.hostId;
  const scores = [...r.scores].sort((a, b) => a.rank - b.rank);
  const holders = (ids: string[]) => (ids.length ? ids.map((id) => nameOf(v, id)).join(", ") : "아무도 못 찾음");
  return (
    <div className={styles.ending}>
      <section className={`${styles.card} ${styles.reveal}`} aria-labelledby="mm-head">
        <h2 id="mm-head" className={styles.headline} data-side={culpritWon ? "culprit" : "detective"}>
          {culpritWon ? "범인이 빠져나갔어요" : "범인을 잡았어요"}
        </h2>
        {v.you && <p className={styles.lead}>{iWon ? "당신은 이겼어요." : "당신은 졌어요."}</p>}
        <p className={styles.culpritLine}>
          범인: {nameOf(v, r.culpritId)} · {roleName(r.culpritId)}
          {r.accompliceId && ` / 공범: ${nameOf(v, r.accompliceId)} · ${roleName(r.accompliceId)}`}
        </p>
        {v.deaths.length > 0 && (
          <p className={styles.small}>
            쓰러진 사람: {v.deaths.map((d) => `${nameOf(v, d.playerId)} (${d.round}라운드 · ${placeOf(v, d.locationId)})`).join(", ")}
          </p>
        )}
        <p className={styles.small}>
          {v.match === "team" ? `지목된 사람: ${r.accused ? nameOf(v, r.accused) : "없음(동률)"}` : `가장 많이 지목된 사람: ${r.accused ? nameOf(v, r.accused) : "없음(동률)"}`}
        </p>
      </section>

      {step >= 1 && (
        <section className={`${styles.card} ${styles.reveal}`} aria-labelledby="mm-motive">
          <h2 id="mm-motive" className={styles.h2}>동기</h2>
          <p className={styles.endingText}>{r.motive}</p>
        </section>
      )}
      {step >= 2 && (
        <section className={`${styles.card} ${styles.reveal}`} aria-labelledby="mm-method">
          <h2 id="mm-method" className={styles.h2}>수법</h2>
          <p className={styles.endingText}>{r.method}</p>
          {r.hard && <p className={styles.small}>결정적 증거: {r.hard.evidence}</p>}
        </section>
      )}
      {step >= 3 && (
        <section className={`${styles.card} ${styles.reveal}`} aria-labelledby="mm-night">
          <h2 id="mm-night" className={styles.h2}>그날 밤</h2>
          <ol className={styles.timeline}>
            {r.timeline.map((t) => <li key={t}>{t}</li>)}
          </ol>
          <p className={styles.endingText}>{r.ending}</p>
        </section>
      )}
      {step >= 4 && (
        <section className={`${styles.card} ${styles.reveal}`} aria-labelledby="mm-all-clues">
          <h2 id="mm-all-clues" className={styles.h2}>모든 단서</h2>
          <ul className={styles.clues}>
            {r.clues.map((c) => (
              <li key={c.id} data-hidden={c.hidden || undefined}>
                <p>{c.text}</p>
                <p className={styles.meta}>
                  {placeOf(v, c.locationId)} · {holders(c.holders)}
                  {c.hidden && <span className={styles.hiddenTag}>숨겨짐</span>}
                </p>
              </li>
            ))}
          </ul>
        </section>
      )}
      {step >= 5 && (
        <section className={`${styles.card} ${styles.reveal}`} aria-labelledby="mm-secrets">
          <h2 id="mm-secrets" className={styles.h2}>모두의 비밀</h2>
          <ul className={styles.clues}>
            {r.roles.map((x) => (
              <li key={x.playerId}>
                <p className={styles.meta}>{nameOf(v, x.playerId)} · {roleName(x.playerId)}</p>
                <p>{x.secret}</p>
              </li>
            ))}
          </ul>
        </section>
      )}
      {step >= 6 && (
        <section className={`${styles.card} ${styles.reveal}`} aria-labelledby="mm-score">
          <h2 id="mm-score" className={styles.h2}>점수와 보상</h2>
          <table className={styles.table} aria-label="점수">
            <thead>
              <tr>
                <th scope="col">등수</th>
                <th scope="col">이름</th>
                <th scope="col">배역</th>
                <th scope="col">점수</th>
                <th scope="col">보상</th>
              </tr>
            </thead>
            <tbody>
              {scores.map((s) => (
                <tr key={s.id} data-me={s.id === v.viewerId || undefined}>
                  <td>{s.rank}등</td>
                  <td>
                    {nameOf(v, s.id)}
                    {s.id === v.viewerId && " (나)"}
                  </td>
                  <td>{roleName(s.id)}</td>
                  <td>
                    {s.points}
                    <span className={styles.meta}>
                      {[s.correct && "범인 맞힘", s.hardCorrect && "증거·수법", s.goals.length > 0 && `목표 ${s.goals.length}`, s.escaped && "빠져나감"].filter(Boolean).join(" · ")}
                    </span>
                  </td>
                  <td>+{s.exp} EXP</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {/* 나가기는 머리줄에 있다 */}
      <div className={styles.readyRow}>
        {step < LAST_STEP ? (
          <>
            <button type="button" className={`${ui.button} ${ui.ghost}`} onClick={() => setStep(LAST_STEP)}>모두 보기</button>
            <button type="button" className={`${ui.button} ${ui.primary}`} aria-describedby="mm-next-step" onClick={() => setStep(step + 1)}>다음</button>
            <span id="mm-next-step" className={ui.hint}>다음: {ENDING_STEPS[step + 1]}</span>
          </>
        ) : (
          isHost && <button type="button" className={`${ui.button} ${ui.primary}`} onClick={actions.backToLobby}>대기실로</button>
        )}
      </div>
    </div>
  );
}

function SheetClose({ onClose }: { onClose: () => void }) {
  return (
    <div className={styles.sheetClose}>
      <button type="button" className={`${ui.button} ${ui.primary}`} onClick={onClose}>닫기</button>
    </div>
  );
}
