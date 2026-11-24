import { OPENING_LINES } from "@mafia/engine";
import { ChevronLeft, ChevronRight, Mic, MicOff, Volume2 } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { InfoButton } from "../../components/InfoTip";
import { LeaveButton } from "../../components/LeaveButton";
import type { CardTarget } from "../../components/PlayerCardDialog";
import { SpectatorLeave } from "../../components/SpectatorLeave";
import ui from "../../components/ui.module.css";
import { useMeshSnapshot, useVoice, useVoiceChatSnapshot } from "../../components/VoiceLink";
import { formatTime } from "../../lib/gameText";
import { useRoom } from "../../lib/RoomContext";
import { useCountdown } from "../../lib/useCountdown";
import { CHAT_MAX, Feed, feedItems } from "./Chat";
import { FolderCover } from "./FolderCover";
import type { Named } from "./mysteryHelpers";
import styles from "./Opening.module.css";

/** 인물 자리 (피그마 462:7624 기준 1440×900, 화면 가운데에서 잰 거리). 내 자리는 늘 오른쪽 아래(피그마 "조카 · 나") */
const SLOTS = ["tl", "tr", "bl", "me", "ml"] as const;
/** 말풍선은 말한 뒤 7초만 (사용자 2026-11-25 "채팅 친 이후 7초 뒤에는 채팅 박스가 닫혔으면") */
export const BUBBLE_MS = 7000;

/**
 * MM_PLAY_01 오프닝 (피그마 "MM_PLAY_01 / 오프닝" 462:7624, 사용자 2026-11-24 "오프닝 화면도 피그마랑 다르고").
 * 붉은 러그 장면 위에 사람마다 캐릭터 카드와 이름표, 마지막으로 한 말을 말풍선으로. 가운데 사건 개요 종이(밀랍 도장),
 * 위 가운데 사회자 한 줄, 아래 [채팅 입력 · 보내기 · 다음으로], 오른쪽 가장자리 [기록](전체 대화), 오른쪽 아래 내 파일철.
 * 음성 방식이면 위 가운데 음성 막대(누가 말하는지·마이크). 소개는 한 사람당 두 줄 (사용자 2026-10-20)
 */
export function Opening({ v, spectator, onRules, onCase, onCard }: {
  v: Named;
  spectator: boolean;
  onRules(): void;
  onCase(): void;
  onCard(t: CardTarget): void;
}) {
  const { state, actions } = useRoom();
  const remaining = useCountdown(state.deadline, state.clockOffset);
  const { mesh, chat } = useVoice();
  const meshSnap = useMeshSnapshot(mesh);
  const speech = useVoiceChatSnapshot(chat);
  const [log, setLog] = useState(false);
  const [text, setText] = useState("");
  const items = feedItems(v, state.narration);
  const lastNarr = [...state.narration].sort((a, b) => a.at - b.at || a.id - b.id).at(-1)?.text ?? "";
  // 사회자 칸에는 첫 문장만 (전체는 [기록]에)
  const narrShort = lastNarr.split(/(?<=[.?!])\s/)[0] ?? "";
  const introDone = v.you !== null && v.you.introLeft === 0;
  useEffect(() => {
    if (introDone) chat?.stop();
  }, [introDone, chat]);
  const ready = v.viewerId !== null && v.ready.includes(v.viewerId);
  const speaking = new Set(meshSnap.speaking.map((id) => (id === "me" ? v.viewerId : id)));

  // 나를 오른쪽 아래에, 나머지는 순서대로
  const others = v.players.filter((p) => p.id !== v.viewerId);
  const me = v.players.find((p) => p.id === v.viewerId);
  const seated: { p: (typeof v.players)[number]; slot: (typeof SLOTS)[number] }[] = [];
  const free = SLOTS.filter((s) => s !== "me" || !me);
  others.forEach((p, i) => free[i] && seated.push({ p, slot: free[i]! }));
  if (me) seated.push({ p: me, slot: "me" });
  const bubbles = useBubbles(v.messages);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const t = text.trim();
    if (!t) return;
    if (chat) chat.send(t);
    else actions.speak(t);
    setText("");
  };

  return (
    <div className={styles.scene}>
      <div className={styles.backdrop} aria-hidden="true" />

      <div className={styles.hud}>
        <h1 className={styles.title} aria-live="polite">
          {v.story.title} <span className={styles.dot}>·</span> <span className={styles.phase}>오프닝</span>
        </h1>
        <InfoButton label="규칙 보기" onClick={onRules} />
        {spectator && <span className={styles.tag}>관전 중</span>}
        <span className={styles.timer} aria-label="남은 시간">
          <span className={styles.timerDot} aria-hidden="true" />
          {remaining === null ? "" : formatTime(remaining)}
        </span>
      </div>

      {(mesh || chat) && !spectator && (
        <div className={styles.voiceBar}>
          <Volume2 size={14} aria-hidden="true" />
          <span className={styles.voiceLabel}>오프닝 · 모두</span>
          {mesh ? (
            <>
              <ul className={styles.heard} aria-label="함께 듣는 사람">
                {v.players.map((p) => (
                  <li key={p.id} className={styles.heardDot} data-me={p.id === v.viewerId || undefined} data-on={speaking.has(p.id) || undefined} title={p.name}>
                    {p.name.slice(0, 1)}
                  </li>
                ))}
              </ul>
              {speaking.size > 0 && (
                <>
                  <Level />
                  <span className={styles.voiceWho} role="status">{v.players.filter((p) => speaking.has(p.id)).map((p) => p.name).join(", ")}</span>
                </>
              )}
              <span className={styles.voiceRule} aria-hidden="true" />
              <button
                type="button"
                className={styles.voiceBtn}
                data-on={meshSnap.micOn || undefined}
                aria-pressed={meshSnap.micOn}
                aria-label={meshSnap.micOn ? "마이크 끄기" : "마이크 켜기"}
                disabled={meshSnap.micPending}
                onClick={() => void mesh.setMic(!meshSnap.micOn)}
              >
                {meshSnap.micOn ? <Mic size={16} aria-hidden="true" /> : <MicOff size={16} aria-hidden="true" />}
              </button>
            </>
          ) : (
            <>
              <span className={styles.voiceWho} role="status">
                {!speech.supported ? "이 브라우저는 음성 입력을 지원하지 않아요" : speech.status === "listening" ? "듣는 중" : "음성 입력 꺼짐"}
              </span>
              <span className={styles.voiceRule} aria-hidden="true" />
              <button
                type="button"
                className={styles.voiceBtn}
                data-on={speech.status === "listening" || undefined}
                aria-pressed={speech.status === "listening"}
                aria-label={speech.status === "listening" ? "음성 입력 끄기" : "음성 입력 켜기"}
                disabled={!speech.supported || introDone}
                onClick={() => (speech.status === "listening" ? chat?.stop() : chat?.start())}
              >
                {speech.status === "listening" ? <Mic size={16} aria-hidden="true" /> : <MicOff size={16} aria-hidden="true" />}
              </button>
            </>
          )}
        </div>
      )}

      <div className={styles.leave}>{spectator ? <SpectatorLeave /> : <LeaveButton />}</div>

      {narrShort && (
        <p className={styles.narrator} title={lastNarr}>
          <span className={styles.narratorTag}>사회자</span>
          <span>{narrShort}</span>
        </p>
      )}

      <ul className={styles.people} aria-label="참가자">
        {seated.map(({ p, slot }) => {
          const mine = p.id === v.viewerId;
          const talking = speaking.has(p.id);
          const interim = mine && speech.interim ? speech.interim : null;
          const line = interim ?? bubbles[p.id] ?? null;
          return (
            <li key={p.id} className={styles.person} data-slot={slot}>
              <button
                type="button"
                className={styles.pcard}
                data-on={talking || undefined}
                aria-label={`${p.name} 프로필 카드`}
                onClick={() => onCard({ id: p.id, name: p.name, photo: p.photo || null, isAI: p.isAI, mine })}
              >
                <span className={styles.pShade} />
                <span className={styles.pLanyard} />
                <span className={styles.pInitial}>{p.name.slice(0, 1)}</span>
                <span className={styles.pCaption}>
                  <span className={styles.pName}>{p.name}</span>
                  <span className={styles.pRole}>{p.role.name}</span>
                </span>
                <span className={styles.pTexture} />
              </button>
              <span className={styles.nameTag}>
                {p.role.name}
                {mine ? " · 나" : ""}
                {talking && <Level />}
              </span>
              {line && (
                <div className={styles.bubble} data-me={mine || undefined}>
                  <p className={styles.bubbleMeta}>
                    <span className={styles.bubbleWho}>{p.name} · {mine ? "나" : p.role.name}</span>
                    {interim && <Level />}
                    {chat && <span className={styles.bubbleState}>{interim ? "받아쓰는 중" : "받아씀"}</span>}
                  </p>
                  <p className={styles.bubbleText}>{line}</p>
                </div>
              )}
            </li>
          );
        })}
      </ul>

      <section className={styles.paper} aria-labelledby="mm-opening-intro">
        <img className={styles.seal} src="/mystery/wax-seal.webp" alt="" aria-hidden="true" />
        <h2 id="mm-opening-intro" className={styles.paperTitle}>사건 개요</h2>
        <p className={styles.paperText}>{v.story.intro}</p>
      </section>

      {!spectator && (
        <div className={styles.bottom}>
          {v.you && !introDone && <span className={styles.introCount}>소개 {OPENING_LINES - v.you.introLeft}/{OPENING_LINES}</span>}
          <div className={styles.inputRow}>
            {introDone ? (
              <p className={styles.doneNote} role="status">소개를 다 했어요. 다른 사람을 기다려요.</p>
            ) : (
              <form className={styles.chatForm} onSubmit={submit}>
                <input
                  className={styles.chatInput}
                  aria-label="메시지"
                  value={speech.interim || text}
                  readOnly={!!speech.interim}
                  maxLength={CHAT_MAX}
                  autoComplete="off"
                  placeholder={speech.status === "listening" ? "말하거나 입력해 보세요" : "채팅을 입력해보세요"}
                  onChange={(e) => setText(e.target.value)}
                />
                <button type="submit" className={`${ui.button} ${styles.send}`} disabled={!text.trim()}>보내기</button>
              </form>
            )}
            {ready ? (
              <>
                <span className={styles.waiting}>다른 사람을 기다리는 중이에요…</span>
                <button type="button" className={`${ui.button} ${styles.next}`} onClick={actions.unready}>준비 취소</button>
              </>
            ) : (
              <button type="button" className={`${ui.button} ${ui.primary} ${styles.next}`} onClick={actions.ready}>다음으로</button>
            )}
          </div>
        </div>
      )}

      <button type="button" className={styles.logTab} aria-expanded={log} aria-controls="mm-opening-log" onClick={() => setLog((o) => !o)}>
        <span className={styles.logChevron}>{log ? <ChevronRight size={14} aria-hidden="true" /> : <ChevronLeft size={14} aria-hidden="true" />}</span>
        <Volume2 size={16} aria-hidden="true" />
        <span className={styles.logLabel}>기록</span>
        <span className={styles.logCount} aria-label={`${items.length}줄`}>{items.length}</span>
      </button>
      <section id="mm-opening-log" className={styles.log} aria-label="대화" hidden={!log}>
        <Feed items={items} />
      </section>

      {v.you && (
        <button type="button" className={styles.folder} aria-label="사건 파일 열기" onClick={onCase}>
          <span className={styles.folderTilt}>
            <FolderCover title={me?.role.name ?? ""} sub={me?.name ?? ""} story={v.story.title} cardName={me?.name ?? ""} cardRole={me?.role.name ?? ""} />
          </span>
        </button>
      )}
    </div>
  );
}

/**
 * 사람마다 마지막 말을 처음 본 때부터 BUBBLE_MS 동안만 돌려준다. 새로 말하면 다시 7초.
 * 시각은 내 화면 기준 (서버 시각이 아니라 받은 때, Claude 판단)
 */
function useBubbles(messages: Named["messages"]): Record<string, string> {
  const [seen, setSeen] = useState<Record<string, { i: number; text: string; at: number }>>({});
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const last: Record<string, { i: number; text: string }> = {};
    messages.forEach((m, i) => (last[m.playerId] = { i, text: m.text }));
    setSeen((cur) => {
      let changed = false;
      const next = { ...cur };
      for (const [id, l] of Object.entries(last)) {
        if (cur[id]?.i === l.i) continue;
        next[id] = { ...l, at: Date.now() };
        changed = true;
      }
      return changed ? next : cur;
    });
    setNow(Date.now());
  }, [messages]);
  // 가장 먼저 닫힐 말풍선 때에 맞춰 한 번 다시 그린다
  useEffect(() => {
    const ends = Object.values(seen).map((b) => b.at + BUBBLE_MS).filter((t) => t > now);
    if (ends.length === 0) return;
    const t = setTimeout(() => setNow(Date.now()), Math.min(...ends) - now);
    return () => clearTimeout(t);
  }, [seen, now]);
  const out: Record<string, string> = {};
  for (const [id, b] of Object.entries(seen)) if (now - b.at < BUBBLE_MS) out[id] = b.text;
  return out;
}

/** 말하는 중 막대 (피그마 voice/level 342:2005) */
function Level() {
  return (
    <span className={styles.level} aria-hidden="true">
      <i style={{ height: 6 }} />
      <i style={{ height: 12 }} />
      <i style={{ height: 8 }} />
      <i style={{ height: 14 }} />
      <i style={{ height: 5 }} />
    </span>
  );
}
