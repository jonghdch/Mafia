import { Crown, Minus, Plus } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { AiBadge } from "../components/AiBadge";
import { Avatar } from "../components/Avatar";
import { Dialog } from "../components/Dialog";
import { ErrorLine } from "../components/ErrorLine";
import { PageShell } from "../components/PageShell";
import ui from "../components/ui.module.css";
import { themeLabel } from "../lib/gameText";
import { useRoom } from "../lib/RoomContext";
import type { Seat } from "../lib/roomSession";
import { MODE_LABEL } from "../lib/rooms";
import type { GameMode } from "@mafia/engine";
import styles from "./RoomLobby.module.css";

const MIN_PLAYERS = 5;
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
  const canStart = isHost && total >= MIN_PLAYERS && total <= state.capacity;
  const empty = Math.max(0, state.capacity - total);

  const [target, setTarget] = useState<Seat | null>(null);
  const [copy, setCopy] = useState<"idle" | "waiting" | "done" | "failed">("idle");
  const [copiedUrl, setCopiedUrl] = useState("");

  const linkFor = (token: string) => `${window.location.origin}/r/${state.code}?invite=${token}`;

  const copyLink = () => {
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
      setCopy("done");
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
      title={`방 ${state.code}`}
      width="wide"
      action={
        <div className={styles.headActions}>
          <button type="button" className={ui.button} onClick={copyLink}>링크 복사</button>
          <button type="button" className={`${ui.button} ${ui.ghost}`} onClick={leave}>나가기</button>
        </div>
      }
    >
      <p className={styles.meta}>
        {state.name} · {MODE_LABEL[state.mode as GameMode] ?? state.mode} · {themeLabel(state.theme)} · 정원 {state.capacity}
      </p>
      <p className="sr-only" role="status" aria-live="polite">
        {copy === "done" ? "초대 링크를 복사했어요" : ""}
      </p>
      {copy === "done" && <p className={styles.copied}>초대 링크를 복사했어요.</p>}
      {copy === "failed" && (
        <p className={styles.copied}>
          복사하지 못했어요. 직접 복사해 주세요: <span className={styles.link}>{copiedUrl}</span>
        </p>
      )}

      <section aria-labelledby="seats-title" className={styles.section}>
        <h2 id="seats-title" className={styles.h2}>참가자 {total} / {state.capacity}</h2>
        <ul className={styles.seats}>
          {state.seats.map((s) => {
            const mine = s.id === state.mySeatId;
            return (
              <li key={s.id} className={`${styles.seat} ${s.connected ? "" : styles.offline}`}>
                <Avatar photo={s.photo || null} name={s.nickname} size={36} />
                <span className={styles.seatName}>
                  {s.nickname}
                  {s.isAI && <> <AiBadge /></>}
                  {mine && <span className={styles.tag}> (나)</span>}
                </span>
                {s.id === state.hostId && (
                  <span className={styles.host}>
                    <Crown size={14} aria-hidden="true" />
                    방장
                  </span>
                )}
                {!s.connected && <span className={styles.tag}>연결 끊김</span>}
                {isHost && !s.isAI && !mine && (
                  <button type="button" className={`${ui.button} ${ui.ghost}`} aria-label={`${s.nickname} 메뉴`} onClick={() => setTarget(s)}>
                    ⋯
                  </button>
                )}
              </li>
            );
          })}
          {Array.from({ length: empty }, (_, i) => (
            <li key={`empty-${i}`} className={`${styles.seat} ${styles.emptySeat}`}>빈자리</li>
          ))}
        </ul>

        {isHost && (
          <div className={styles.ai} role="group" aria-label="AI 자리">
            <span className={ui.label}>AI 자리</span>
            <button
              type="button"
              className={ui.button}
              aria-label="AI 자리 빼기"
              disabled={aiCount === 0}
              onClick={() => setAi(aiCount - 1)}
            >
              <Minus size={16} aria-hidden="true" />
            </button>
            <output className={styles.aiCount} aria-live="polite">{aiCount}</output>
            <button
              type="button"
              className={ui.button}
              aria-label="AI 자리 넣기"
              disabled={total - syncedAi + aiCount >= state.capacity}
              onClick={() => setAi(aiCount + 1)}
            >
              <Plus size={16} aria-hidden="true" />
            </button>
            <span className={ui.hint}>빈자리만큼 넣을 수 있어요</span>
          </div>
        )}
      </section>

      <LobbyChat />

      <ErrorLine error={state.lastError} />

      <div className={styles.startRow}>
        {isHost ? (
          <>
            {!canStart && <span className={ui.hint}>{`5명 이상 모여야 시작할 수 있어요 (지금 ${total}명)`}</span>}
            <button type="button" className={`${ui.button} ${ui.primary}`} disabled={!canStart} onClick={actions.start}>
              게임 시작
            </button>
          </>
        ) : (
          <span className={ui.hint}>방장이 게임을 시작하길 기다리는 중이에요…</span>
        )}
      </div>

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
