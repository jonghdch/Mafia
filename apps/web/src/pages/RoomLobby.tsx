import { Crown, Info, Link2, Pencil } from "lucide-react";
import { TALK_MODE_LABEL } from "../lib/talkMode";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { AiBadge } from "../components/AiBadge";
import { AiPersonaDialog } from "../components/AiPersonaDialog";
import { Avatar } from "../components/Avatar";
import { Dialog } from "../components/Dialog";
import { ErrorLine } from "../components/ErrorLine";
import { FillSeatDialog } from "../components/FillSeatDialog";
import { PageShell } from "../components/PageShell";
import { PlayerCardDialog } from "../components/PlayerCardDialog";
import { RoomEditPanel } from "./RoomEdit";
import { useToast } from "../components/Toast";
import ui from "../components/ui.module.css";
import { durationLabel } from "../lib/gameText";
import { useRoom } from "../lib/RoomContext";
import type { Seat } from "../lib/roomSession";
import { modeLabel } from "../lib/rooms";
import styles from "./RoomLobby.module.css";

const CHAT_MAX = 200;
/** 서버 limits.spectatorMax 와 같다 */
const SPECTATOR_MAX = 2;

/** ROOM_LOBBY_01 대기실. */
export function RoomLobby() {
  const { state, actions } = useRoom();
  const navigate = useNavigate();
  const isHost = state.mySeatId !== null && state.mySeatId === state.hostId;
  const total = state.seats.length;
  const syncedAi = state.seats.filter((s) => s.isAI).length;
  // 서버 응답을 기다리는 동안 빠르게 눌러도 이어서 늘고 줄도록, 원하는 수를 따로 들고 있는다
  const [wantAi, setWantAi] = useState<number | null>(null);
  const aiCount = wantAi ?? syncedAi;
  useEffect(() => {
    if (wantAi !== null && wantAi === syncedAi) setWantAi(null);
  }, [wantAi, syncedAi]);
  useEffect(() => setWantAi(null), [state.lastError]);
  const setAi = (n: number) => {
    setWantAi(n);
    actions.setAiSeats(n);
  };
  const mystery = state.kind === "mystery";
  // 시작 최소 인원은 서버가 알려 준다 (마피아 5, 머더 미스터리 = 이야기 최소 인원)
  const canStart = isHost && total >= state.minPlayers && total <= state.capacity;
  // 저장한 판을 불러온 방: 원래 멤버가 모두 들어와야 방장이 [재개] (사용자 2026-12-08)
  const resuming = state.resumeId > 0;
  const waitingFor = state.seats.filter((s) => !s.isAI && !s.connected).map((s) => s.personaName || s.nickname);
  const empty = Math.max(0, state.capacity - total);

  const [cardOf, setCardOf] = useState<Seat | null>(null);
  // 빈자리 채우기 창 ([코드 추가] / [AI 넣기]) (사용자 2026-10-28)
  const [filling, setFilling] = useState(false);
  const [removing, setRemoving] = useState<Seat | null>(null);
  const [editing, setEditing] = useState(false);
  const closeEditing = useCallback(() => setEditing(false), []);
  const clickTimer = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => () => clearTimeout(clickTimer.current), []);
  const [copy, setCopy] = useState<"idle" | "waiting" | "failed">("idle");
  const [copiedUrl, setCopiedUrl] = useState("");
  const [codeCopy, setCodeCopy] = useState<"idle" | "failed">("idle");
  const toast = useToast();

  const linkFor = (token: string) => `${window.location.origin}/r/${state.code}?invite=${token}`;

  // 헤더의 #코드를 누르면 코드만 복사 (사용자 2026-10-19)
  const copyCode = async () => {
    setCopy("idle");
    try {
      await navigator.clipboard.writeText(state.code ?? "");
      setCodeCopy("idle");
      toast.show("방 코드를 복사했어요");
    } catch {
      setCodeCopy("failed");
    }
  };

  const copyLink = () => {
    setCodeCopy("idle");
    if (state.inviteToken) {
      void doCopy(linkFor(state.inviteToken));
    } else {
      setCopy("waiting");
      actions.requestInviteToken();
    }
  };
  const doCopy = async (url: string) => {
    setCopiedUrl(url);
    try {
      await navigator.clipboard.writeText(url);
      setCopy("idle");
      toast.show("초대 링크를 복사했어요");
    } catch {
      setCopy("failed");
    }
  };
  useEffect(() => {
    if (copy === "waiting" && state.inviteToken) void doCopy(linkFor(state.inviteToken));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.inviteToken, copy]);

  const leave = () => {
    void actions.leave();
    navigate("/");
  };

  return (
    <PageShell
      title={`#${state.code}`}
      heading={
        <span className={styles.headCode}>
          {/* 링크 복사는 #코드 왼쪽 아이콘 (사용자 2026-10-19) */}
          {/* 관전자는 초대 링크를 받을 수 없다 */}
          {!state.spectator && (
            <button type="button" className={styles.linkBtn} onClick={copyLink} aria-label="초대 링크 복사" title="초대 링크 복사">
              <Link2 size={18} aria-hidden="true" />
            </button>
          )}
          <button type="button" className={styles.code} onClick={() => void copyCode()} aria-label={`방 코드 ${state.code} 복사`} title="코드 복사">
            #{state.code}
          </button>
        </span>
      }
      width="wide"
      action={
        <div className={styles.headActions}>
          <button type="button" className={ui.button} onClick={leave}>나가기</button>
        </div>
      }
    >
      {/* 제목·설정 줄을 한 묶음으로, 같은 줄 오른쪽에 방장만 [수정] (사용자 2026-10-21) */}
      <div className={styles.titleRow}>
        <div className={styles.titleBlock}>
          <h2 className={styles.roomName}>{state.name}</h2>
          <p className={styles.meta}>
            {mystery ? (
              // 머더 미스터리: 이야기 (시간은 이야기 단계별로 정해져 있다)
              // 방 목록과 같이 "스토리" (사용자 2026-10-22)
              <>스토리 · {state.story} · 인원 {state.capacity} · {TALK_MODE_LABEL[state.talkMode]}</>
            ) : (
              <>{/* 테마는 잠겨 있어 줄에서 뺀다 (사용자 2026-10-21) */}{modeLabel(state.mode)} · 인원 {state.capacity} · 밤 {durationLabel(state.nightSec)} · 낮 {durationLabel(state.daySec)}</>
            )}
          </p>
        </div>
        {isHost && !resuming && (
          // 글자 대신 연필 아이콘 (사용자 2026-10-21 "수정 버튼 말고 수정 아이콘을 넣자")
          // 누르면 아래에 방 수정 양식, 다시 누르면 닫힌다 (사용자 2026-10-21)
          <button type="button" className={styles.iconBtn} aria-label="방 수정" aria-pressed={editing} title="방 수정" onClick={() => setEditing((e) => !e)}>
            <Pencil size={18} aria-hidden="true" />
          </button>
        )}
      </div>
      {/* 방장이 연필을 누르면 제목·설정 줄은 그대로 두고 아래에 방 수정 양식 (사용자 2026-10-21) */}
      {editing ? (
        <RoomEditPanel onDone={closeEditing} />
      ) : (
        <>
        {/* "관전 중이에요 …" 안내는 없앴다 (사용자 2026-10-21 "그 문구 삭제해") */}
        {toast.node}
        {codeCopy === "failed" && (
          <p className={styles.copied}>
            복사하지 못했어요. 직접 복사해 주세요: <span className={styles.link}>{state.code}</span>
          </p>
        )}
        {copy === "failed" && (
          <p className={styles.copied}>
            복사하지 못했어요. 직접 복사해 주세요: <span className={styles.link}>{copiedUrl}</span>
          </p>
        )}

        <section aria-labelledby="seats-title" className={styles.section}>
          <div className={styles.seatsHead}>
            <h2 id="seats-title" className={styles.h2}>참가자 {total} / {state.capacity}</h2>
            <SeatsInfo host={isHost} />
          </div>
          <ul className={styles.seats} aria-labelledby="seats-title">
            {state.seats.map((s) => {
              const mine = s.id === state.mySeatId;
              return (
                <li
                  key={s.id}
                  className={`${styles.seat} ${s.connected ? "" : styles.offline}`}
                  data-host={s.id === state.hostId || undefined}
                >
                  {/* 카드 전체를 덮는 버튼 하나 (사용자 2026-10-21): 한 번 누르면 요원증(방장이 누른 클론은 페르소나 창),
                      방장이 남의 카드·클론을 두 번 누르면 내보내기·삭제 재확인. 첫 클릭에 창을 바로 띄우면 두 번째 클릭이
                      창에 막히므로 그때만 두 번째 클릭을 잠깐 기다린다. 키보드 Enter = 첫 클릭, Delete = 재확인.
                      내 카드는 프로필만 (페르소나는 보이지 않는다) */}
                  <button
                    type="button"
                    className={styles.seatHit}
                    aria-label={isHost && s.isAI ? `${s.nickname} 클론 설정` : `${s.nickname} 프로필 카드`}
                    aria-keyshortcuts={isHost && !mine ? "Delete" : undefined}
                    onClick={(e) => {
                      if (!isHost || mine || e.detail === 0) return setCardOf(s);
                      clearTimeout(clickTimer.current);
                      if (e.detail === 1) clickTimer.current = setTimeout(() => setCardOf(s), DOUBLE_CLICK_MS);
                      else setRemoving(s);
                    }}
                    onKeyDown={(e) => {
                      if (isHost && !mine && (e.key === "Delete" || e.key === "Backspace")) {
                        e.preventDefault();
                        setRemoving(s);
                      }
                    }}
                  />
                  <Avatar photo={s.photo || null} name={s.nickname} size={36} />
                  <span className={styles.seatName}>
                    {/* AI 표시는 지어 준 이름 왼쪽 (사용자 2026-10-20) */}
                    {s.isAI && <><AiBadge />{" "}</>}
                    <span>{s.nickname}</span>
                    {mine && <span className={styles.tag}> (나)</span>}
                  </span>
                  {s.id === state.hostId && (
                    <span className={styles.host}>
                      <Crown size={14} aria-hidden="true" />
                      방장
                    </span>
                  )}
                  {!s.connected && <span className={styles.tag}>{resuming ? "기다리는 중" : "연결 끊김"}</span>}
                </li>
              );
            })}
            {/* 빈칸은 칸 위치를 key 로 쓴다. 누른 칸은 그 자리에서 "AI 부르는 중"으로 바뀌고 옆 칸은 움직이지 않는다.
                (위치가 아닌 순번 key 를 쓰면 누른 버튼이 옆 칸으로 밀려나 호버 상태를 들고 가고,
                바로 지우면 칸 수가 줄었다 늘어 줄이 깜빡인다 — 사용자 2026-10-20) */}
            {Array.from({ length: empty }, (_, i) => {
              const key = `slot-${total + i}`;
              if (i < aiCount - syncedAi) {
                return (
                  <li key={key} className={`${styles.seat} ${styles.emptySeat} ${styles.pendingSeat}`}>
                    AI 부르는 중
                  </li>
                );
              }
              // 관전자는 빈자리를 눌러 참가자로 들어간다 (사용자 2026-10-21)
              if (state.spectator) {
                return (
                  <li key={key}>
                    <button type="button" className={`${styles.seat} ${styles.emptySeat} ${styles.emptyBtn}`} aria-label="빈자리로 참가하기" onClick={() => actions.takeSeat()}>
                      <span className={styles.emptyText}>빈자리</span>
                      <span className={styles.emptyAdd} aria-hidden="true">참가하기</span>
                    </button>
                  </li>
                );
              }
              return isHost ? (
                <li key={key}>
                  {/* 방장이 빈자리를 누르면 [코드 추가] / [AI 넣기]를 고르는 창 (사용자 2026-10-28 "빈자리 + AI 눌렀을 때 ai 플레이어 넣는게 아니라 코드 추가를 할지 ai플레이어를 넣을지 버튼을 선택하는 팝업") */}
                  <button type="button" className={`${styles.seat} ${styles.emptySeat} ${styles.emptyBtn}`} aria-label="빈자리 채우기" aria-haspopup="dialog" onClick={() => setFilling(true)}>
                    <span className={styles.emptyText}>빈자리</span>
                    <span className={styles.emptyAdd} aria-hidden="true">+ AI</span>
                  </button>
                </li>
              ) : (
                <li key={key} className={`${styles.seat} ${styles.emptySeat}`}>빈자리</li>
              );
            })}
          </ul>

          {/* 참가자 아래 관전자 목록 (사용자 2026-10-20). 이어 하는 방은 관전이 없다 (사용자 2026-12-08) */}
          {!resuming && (
            <div className={styles.spectators}>
              <h3 id="spectators-title" className={styles.h2}>관전자 {state.spectators.length} / {SPECTATOR_MAX}</h3>
              {/* 참가자 칸과 같은 카드, 관전 자리는 2개 고정. 빈 관전 칸을 참가자가 누르면 관전으로 옮긴다. 방장은 관전할 수 없다 (사용자 2026-10-21) */}
              <ul className={styles.seats} aria-labelledby="spectators-title">
                {state.spectators.map((x) => (
                  <li key={x.id} className={styles.seat}>
                    <Avatar photo={null} name={x.nickname} size={36} />
                    <span className={styles.seatName}>{x.nickname}</span>
                  </li>
                ))}
                {Array.from({ length: Math.max(0, SPECTATOR_MAX - state.spectators.length) }, (_, i) =>
                  state.mySeatId !== null && !isHost ? (
                    <li key={`spectate-slot-${state.spectators.length + i}`}>
                      <button type="button" className={`${styles.seat} ${styles.emptySeat} ${styles.emptyBtn}`} aria-label="관전으로 옮기기" onClick={() => actions.spectate()}>
                        <span className={styles.emptyText}>빈자리</span>
                        <span className={styles.emptyAdd} aria-hidden="true">관전하기</span>
                      </button>
                    </li>
                  ) : (
                    <li key={`spectate-slot-${state.spectators.length + i}`} className={`${styles.seat} ${styles.emptySeat}`}>빈자리</li>
                  ),
                )}
              </ul>
            </div>
          )}

          {/* 시간 설정 칸이 방 설정 창으로 옮겨 간 자리 (사용자 2026-10-21 "없어진 자리에 구분선 넣어줘") */}
          <hr className={styles.divider} />


        </section>

        <LobbyChat />

        <ErrorLine error={state.lastError} />
        <FillSeatDialog
          open={filling}
          onClose={() => setFilling(false)}
          onAddAi={() => setAi(aiCount + 1)}
          allowAi={state.aiAllowed}
          onInvite={actions.invite}
          invitesSent={state.invitesSent}
          lastError={state.lastError}
        />

        <div className={styles.startRow}>
          {resuming ? (
            <>
              <span className={ui.hint} role="status">
                {waitingFor.length > 0
                  ? `저장한 판을 이어 해요. ${waitingFor.join(", ")} 님이 들어오면 ${isHost ? "재개할 수 있어요" : "방장이 재개해요"}.`
                  : isHost ? "모두 모였어요. [재개]를 누르면 멈췄던 곳부터 이어 가요." : "모두 모였어요. 방장이 재개하길 기다리는 중이에요…"}
              </span>
              {isHost && (
                <button type="button" className={`${ui.button} ${ui.primary}`} disabled={waitingFor.length > 0} onClick={actions.start}>
                  재개
                </button>
              )}
            </>
          ) : isHost ? (
            <>
              {!canStart && <span className={ui.hint}>{`${state.minPlayers}명 이상 모여야 시작할 수 있어요 (지금 ${total}명)`}</span>}
              <button type="button" className={`${ui.button} ${ui.primary}`} disabled={!canStart} onClick={actions.start}>
                게임 시작
              </button>
            </>
          ) : (
            <span className={ui.hint}>방장이 게임을 시작하길 기다리는 중이에요…</span>
          )}
        </div>
        </>
      )}

      {/* 방장이 AI 카드를 열면 내 페르소나를 입히는 넘기기 (v1.49) */}
      <AiPersonaDialog seatId={isHost && cardOf?.isAI ? cardOf.id : null} onClose={() => setCardOf(null)} />
      <PlayerCardDialog
        target={cardOf && !(isHost && cardOf.isAI) ? { id: cardOf.id, name: cardOf.nickname, photo: cardOf.photo || null, isAI: cardOf.isAI, mine: cardOf.id === state.mySeatId } : null}
        onClose={() => setCardOf(null)}
      />
      <RemoveDialog
        seat={removing}
        onClose={() => setRemoving(null)}
        onConfirm={(seat) => {
          if (seat.isAI) {
            // 넣기 응답을 기다리는 중에 빼면 원하는 수와 실제 수가 다시는 같아지지 않는다 → 기다림을 푼다
            setWantAi(null);
            actions.removeAi(seat.id);
          } else {
            actions.kick(seat.id);
          }
          setRemoving(null);
        }}
      />
    </PageShell>
  );
}

function LobbyChat() {
  const { state, actions } = useRoom();
  const [text, setText] = useState("");
  const listRef = useRef<HTMLUListElement>(null);
  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [state.chat.length]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const t = text.trim();
    if (!t) return;
    actions.chat(t);
    setText("");
  };

  return (
    <section aria-labelledby="chat-title" className={styles.section}>
      <h2 id="chat-title" className={styles.h2}>대기실 채팅</h2>
      <ul ref={listRef} className={styles.chat} aria-live="polite">
        {state.chat.length === 0 && <li className={ui.hint}>아직 대화가 없어요.</li>}
        {state.chat.map((l, i) => (
          <li key={`${l.at}-${i}`}>
            <strong>{l.nickname}</strong>: {l.text}
          </li>
        ))}
      </ul>
      {/* 관전자도 대기실에서는 채팅한다 (사용자 2026-10-21) */}
      <form className={styles.chatForm} onSubmit={submit}>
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
    </section>
  );
}

/** 참가자 메뉴. 내보내기는 한 번 더 확인한다. */
/** "참가자" 옆 (i): 누르면 바로 아래 작은 안내 카드. 바깥 클릭·Esc·다시 누르면 닫힌다 (사용자 2026-10-21) */
function SeatsInfo({ host }: { host: boolean }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  return (
    <span ref={ref} className={styles.info}>
      <button
        type="button"
        className={styles.iconBtn}
        aria-label="참가자 카드 사용법"
        aria-expanded={open}
        aria-controls="seats-info"
        onClick={() => setOpen((o) => !o)}
      >
        <Info size={16} aria-hidden="true" />
      </button>
      {open && (
        <span id="seats-info" role="note" className={styles.infoCard}>
          카드를 한 번 누르면 요원증을 볼 수 있어요.
          {host && <><br />두 번 누르면 내보낼 수 있어요.</>}
        </span>
      )}
    </span>
  );
}

/** 클론 카드: 한 번 누르기를 이만큼 기다려 두 번 누르기(삭제)와 가른다 */
const DOUBLE_CLICK_MS = 250;

/** 받침이 있으면 "을", 없으면 "를". 한글로 끝나지 않으면 "을(를)" */
function objectParticle(name: string): string {
  const code = name.charCodeAt(name.length - 1) - 0xac00;
  if (code < 0 || code > 11171) return "을(를)";
  return code % 28 === 0 ? "를" : "을";
}

/** 더블 클릭 재확인: 클론 삭제 / 사람 강퇴 (ROOM_LOBBY_01 v1.51) */
function RemoveDialog({ seat, onClose, onConfirm }: { seat: Seat | null; onClose: () => void; onConfirm: (seat: Seat) => void }) {
  const [shown, setShown] = useState(seat);
  useEffect(() => {
    if (seat) setShown(seat);
  }, [seat]);
  const ai = shown?.isAI ?? false;
  return (
    <Dialog dismissible open={seat !== null} onClose={onClose} title={ai ? "클론 삭제" : "강퇴"}>
      {shown && (
        <>
          <p className={styles.confirmText}>
            {ai ? "클론을 삭제하시겠습니까?" : `${shown.nickname}${objectParticle(shown.nickname)} 강퇴하시겠습니까? 이 방에 다시 들어올 수 없어요.`}
          </p>
          <div className={styles.menu}>
            <button type="button" className={ui.button} onClick={onClose}>취소</button>
            <button type="button" className={`${ui.button} ${ui.primary}`} onClick={() => onConfirm(shown)}>
              {ai ? "삭제" : "강퇴"}
            </button>
          </div>
        </>
      )}
    </Dialog>
  );
}

