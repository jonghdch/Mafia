import { Crown, Link2, RectangleVertical } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { AiBadge } from "../components/AiBadge";
import { Avatar } from "../components/Avatar";
import { Dialog } from "../components/Dialog";
import { ErrorLine } from "../components/ErrorLine";
import { PageShell } from "../components/PageShell";
import { PlayerCardDialog } from "../components/PlayerCardDialog";
import { useToast } from "../components/Toast";
import ui from "../components/ui.module.css";
import { durationLabel, themeLabel } from "../lib/gameText";
import { useRoom } from "../lib/RoomContext";
import type { Seat } from "../lib/roomSession";
import { modeLabel } from "../lib/rooms";
import { DAY_SEC_OPTIONS, NIGHT_SEC_OPTIONS } from "@mafia/engine";
import styles from "./RoomLobby.module.css";

const CHAT_MAX = 200;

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
  const empty = Math.max(0, state.capacity - total);

  const [target, setTarget] = useState<Seat | null>(null);
  const [cardOf, setCardOf] = useState<Seat | null>(null);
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
      <h2 className={styles.roomName}>{state.name}</h2>
      <p className={styles.meta}>
        {mystery ? (
          // 머더 미스터리: 이야기 · 대결 방식 · 난이도 (시간은 이야기 단계별로 정해져 있다)
          <>머더 미스터리 · {state.story} · {state.match === "solo" ? "개인전" : "팀전"} · {state.difficulty === "hard" ? "어려움" : "보통"}{state.murder ? " · 머피아" : ""} · 정원 {state.capacity}</>
        ) : (
          <>
            {modeLabel(state.mode)} · {themeLabel(state.theme)} · 정원 {state.capacity}
            {/* 방장은 아래 밤·낮 선택 칸에서 보므로 줄에는 다른 사람에게만 시간을 붙인다 */}
            {!isHost && ` · 밤 ${durationLabel(state.nightSec)} · 낮 ${durationLabel(state.daySec)}`}
          </>
        )}
      </p>
      {state.spectator && (
        <p className={styles.banner} role="status">관전 중이에요 · 대기실과 게임을 볼 수만 있어요</p>
      )}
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
        <h2 id="seats-title" className={styles.h2}>참가자 {total} / {state.capacity}</h2>
        <ul className={styles.seats} aria-labelledby="seats-title">
          {state.seats.map((s) => {
            const mine = s.id === state.mySeatId;
            return (
              <li
                key={s.id}
                className={`${styles.seat} ${s.connected ? "" : styles.offline}`}
                data-host={s.id === state.hostId || undefined}
              >
                {/* 방장은 AI 카드를 눌러 그 AI를 뺀다 (사용자 2026-10-20). 카드 전체를 덮는 버튼 */}
                {isHost && s.isAI && (
                  <button type="button" className={styles.seatHit} aria-label={`${s.nickname} 빼기`} onClick={() => {
                      // 넣기 응답을 기다리는 중에 빼면 원하는 수와 실제 수가 다시는 같아지지 않는다 → 기다림을 푼다
                      setWantAi(null);
                      actions.removeAi(s.id);
                    }}
                  />
                )}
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
                {!s.connected && <span className={styles.tag}>연결 끊김</span>}
                {/* 사람·AI 모두 카드 아이콘으로 프로필 카드를 본다 (사용자 2026-10-20). AI 빼기 버튼보다 위에 둔다 */}
                <button type="button" className={styles.cardBtn} aria-label={`${s.nickname} 프로필 카드`} onClick={() => setCardOf(s)}>
                  {/* 세로 직사각형만 (사용자 2026-10-20) */}
                  <RectangleVertical size={18} aria-hidden="true" />
                </button>
                {isHost && !s.isAI && !mine && (
                  <button type="button" className={`${ui.button} ${ui.ghost}`} aria-label={`${s.nickname} 메뉴`} onClick={() => setTarget(s)}>
                    ⋯
                  </button>
                )}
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
            return isHost ? (
              <li key={key}>
                {/* 방장은 빈자리를 눌러 AI를 넣는다 */}
                <button type="button" className={`${styles.seat} ${styles.emptySeat} ${styles.emptyBtn}`} aria-label="빈자리에 AI 넣기" onClick={() => setAi(aiCount + 1)}>
                  <span className={styles.emptyText}>빈자리</span>
                  <span className={styles.emptyAdd} aria-hidden="true">+ AI</span>
                </button>
              </li>
            ) : (
              <li key={key} className={`${styles.seat} ${styles.emptySeat}`}>빈자리</li>
            );
          })}
        </ul>

        {/* 참가자 아래 관전자 목록 (사용자 2026-10-20) */}
        <div className={styles.spectators}>
          <h3 id="spectators-title" className={styles.h2}>관전자 {state.spectators.length}</h3>
          {state.spectators.length > 0 ? (
            <ul className={styles.spectatorList} aria-labelledby="spectators-title">
              {state.spectators.map((x) => (
                <li key={x.id} className={styles.spectator}>{x.nickname}</li>
              ))}
            </ul>
          ) : (
            <p className={styles.spectatorEmpty}>관전하는 사람이 없어요</p>
          )}
        </div>

        {isHost && !mystery && (
          <div className={styles.times} role="group" aria-label="시간 설정">
            <div className={ui.field}>
              <label className={ui.label} htmlFor="lobby-night">밤 길이</label>
              <select
                id="lobby-night"
                className={ui.input}
                value={state.nightSec}
                onChange={(e) => actions.setTimes({ nightSec: Number(e.target.value) })}
              >
                {NIGHT_SEC_OPTIONS.map((v) => (
                  <option key={v} value={v}>밤 {durationLabel(v)}</option>
                ))}
              </select>
            </div>
            <div className={ui.field}>
              <label className={ui.label} htmlFor="lobby-day">낮 길이</label>
              <select
                id="lobby-day"
                className={ui.input}
                value={state.daySec}
                onChange={(e) => actions.setTimes({ daySec: Number(e.target.value) })}
              >
                {DAY_SEC_OPTIONS.map((v) => (
                  <option key={v} value={v}>낮 {durationLabel(v)}</option>
                ))}
              </select>
            </div>
          </div>
        )}

      </section>

      <LobbyChat />

      <ErrorLine error={state.lastError} />

      <div className={styles.startRow}>
        {isHost ? (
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

      <PlayerCardDialog
        target={cardOf && { id: cardOf.id, name: cardOf.nickname, photo: cardOf.photo || null, isAI: cardOf.isAI, mine: cardOf.id === state.mySeatId }}
        onClose={() => setCardOf(null)}
      />
      <KickDialog seat={target} onClose={() => setTarget(null)} onKick={(id) => { actions.kick(id); setTarget(null); }} />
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
      {!state.spectator && (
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
      )}
    </section>
  );
}

/** 참가자 메뉴. 내보내기는 한 번 더 확인한다. */
function KickDialog({ seat, onClose, onKick }: { seat: Seat | null; onClose: () => void; onKick: (id: string) => void }) {
  const [confirm, setConfirm] = useState(false);
  useEffect(() => setConfirm(false), [seat]);
  return (
    <Dialog open={seat !== null} onClose={onClose} title={seat?.nickname ?? ""}>
      {seat && !confirm && (
        <div className={styles.menu}>
          <button type="button" className={`${ui.button} ${ui.danger}`} onClick={() => setConfirm(true)}>내보내기</button>
          <button type="button" className={ui.button} onClick={onClose}>닫기</button>
        </div>
      )}
      {seat && confirm && (
        <>
          <p className={styles.confirmText}>{seat.nickname} 님을 내보낼까요? 이 방에 다시 들어올 수 없습니다.</p>
          <div className={styles.menu}>
            <button type="button" className={ui.button} onClick={onClose}>취소</button>
            <button type="button" className={`${ui.button} ${ui.primary}`} onClick={() => onKick(seat.id)}>내보내기</button>
          </div>
        </>
      )}
    </Dialog>
  );
}
