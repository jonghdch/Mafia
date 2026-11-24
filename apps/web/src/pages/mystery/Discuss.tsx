import { ChevronLeft, ChevronRight, Volume2 } from "lucide-react";
import { useState, type FormEvent } from "react";
import type { CardTarget } from "../../components/PlayerCardDialog";
import ui from "../../components/ui.module.css";
import { useVoice, useVoiceChatSnapshot } from "../../components/VoiceLink";
import { useRoom } from "../../lib/RoomContext";
import { Accuse } from "./Accuse";
import { CHAT_MAX, Feed, feedItems } from "./Chat";
import styles from "./Discuss.module.css";
import type { Named } from "./mysteryHelpers";
// 사람 카드·이름표·말풍선·사회자 칸·아래 입력 줄·[기록] 탭은 오프닝과 같은 피그마 부품이라 오프닝 모양을 같이 쓴다
import op from "./Opening.module.css";
import { SLOTS, useBubbles } from "./Opening";
import { Level, MyFolder, SceneHud, useSpeaking } from "./SceneHud";
import { Table } from "./Table";

/**
 * MM_PLAY_01 토론 (피그마 섹션 465:7042, 사용자 2026-11-25 "피그마랑 똑같이 해달라니까 왜 자꾸 기존 ui를 고집하는거야?").
 * 1라운드 691:7332 · 추가 라운드(방장) 691:7664 · 마지막 라운드(방장) 372:2121 · 마지막 라운드(참가자) 691:7997 · 봉투 열기 680:7047.
 * 붉은 러그 장면 위에 오프닝과 같은 자리로 사람 카드·이름표·말풍선, 가운데 탁자에 공개된 자료, 위 가운데 사회자 한 줄,
 * 아래 [채팅 · 보내기] + 동작 단추, 오른쪽 가장자리 [기록], 오른쪽 아래 파일철과 그 뒤 봉투.
 * 마지막 토론은 방장이 [다음 라운드]·[결론 내리기]를 고르고, 그 전 토론은 모두 [조사하기]를 누르면 넘어간다 (사용자 2026-11-19).
 * [조사하기]를 누른 사람은 이름표 아래 "✓ 조사하기" (피그마), 다시 누르면 취소.
 * 범인 지목(피그마 458:4653 · 693:20 · 693:407)도 같은 탁자 장면에 어두운 막과 지목서 종이를 올린다. 아래는 채팅 칸만
 */
export function Discuss({ v, spectator, onRules, onCase, onCard }: {
  v: Named;
  spectator: boolean;
  onRules(): void;
  onCase(): void;
  onCard(t: CardTarget): void;
}) {
  const { state, actions } = useRoom();
  const { chat } = useVoice();
  const speech = useVoiceChatSnapshot(chat);
  const [log, setLog] = useState(false);
  const [text, setText] = useState("");
  const items = feedItems(v, state.narration);
  // 사회자 칸 = 마지막 멘트 전체 (피그마 토론 프레임은 두 문장을 다 보인다)
  const lastNarr = [...state.narration].sort((a, b) => a.at - b.at || a.id - b.id).at(-1)?.text ?? "";
  const speaking = useSpeaking(v);
  const bubbles = useBubbles(v.messages);
  const isHost = state.mySeatId !== null && state.mySeatId === state.hostId;
  const ready = v.viewerId !== null && v.ready.includes(v.viewerId);
  const accuse = v.phase === "accuse";

  // 자리는 오프닝과 같다: 나는 오른쪽 아래, 나머지는 순서대로
  const me = v.players.find((p) => p.id === v.viewerId);
  const free = SLOTS.filter((s) => s !== "me" || !me);
  const seated: { p: Named["players"][number]; slot: (typeof SLOTS)[number] }[] = [];
  v.players.filter((p) => p.id !== v.viewerId).forEach((p, i) => free[i] && seated.push({ p, slot: free[i]! }));
  if (me) seated.push({ p: me, slot: "me" });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const t = text.trim();
    if (!t) return;
    if (chat) chat.send(t);
    else actions.speak(t);
    setText("");
  };

  return (
    <div className={`${op.scene} ${styles.scene}`}>
      <div className={op.backdrop} aria-hidden="true" />

      <SceneHud
        v={v}
        phaseLabel={accuse ? "범인 지목" : `${v.round}라운드 토론`}
        spectator={spectator}
        onRules={onRules}
        voiceLabel={accuse ? "지목 · 모두" : "토론 · 모두"}
      />

      {lastNarr && (
        <p className={`${op.narrator} ${styles.narrator}`} title={lastNarr}>
          <span className={op.narratorTag}>사회자</span>
          <span className={styles.narrText}>{lastNarr}</span>
        </p>
      )}

      {/* 탁자: 봉투에서 끌어다 놓은 자료 (끌어 옮기기·누르면 1.2배는 Table 이 한다) */}
      <Table v={v} canMove={!spectator} className={styles.table} />

      <ul className={`${op.people} ${styles.people}`} aria-label="참가자">
        {seated.map(({ p, slot }) => {
          const mine = p.id === v.viewerId;
          const talking = speaking.has(p.id);
          const interim = mine && speech.interim ? speech.interim : null;
          const line = interim ?? bubbles[p.id] ?? null;
          return (
            <li key={p.id} className={op.person} data-slot={slot}>
              <button
                type="button"
                className={op.pcard}
                data-on={talking || undefined}
                aria-label={`${p.name} 프로필 카드`}
                onClick={() => onCard({ id: p.id, name: p.name, photo: p.photo || null, isAI: p.isAI, mine })}
              >
                <span className={op.pShade} />
                <span className={op.pLanyard} />
                <span className={op.pInitial}>{p.name.slice(0, 1)}</span>
                <span className={op.pCaption}>
                  <span className={op.pName}>{p.name}</span>
                  <span className={op.pRole}>{p.role.name}</span>
                </span>
                <span className={op.pTexture} />
              </button>
              <span className={op.nameTag}>
                {p.role.name}
                {mine ? " · 나" : ""}
                {talking && <Level />}
              </span>
              {!accuse && !v.lastRound && v.ready.includes(p.id) && <span className={styles.readyMark}>✓ 조사하기</span>}
              {line && (
                // 위 두 사람 말풍선은 카드 옆 8px 아래 (피그마 토론 말풍선 330,112 ↔ 집사 카드 218,104)
                <div className={op.bubble} data-me={mine || undefined} style={slot === "tl" || slot === "ml" ? { top: 8 } : undefined}>
                  <p className={op.bubbleMeta}>
                    <span className={op.bubbleWho}>{p.name} · {mine ? "나" : p.role.name}</span>
                    {interim && <Level />}
                    {chat && <span className={op.bubbleState}>{interim ? "받아쓰는 중" : "받아씀"}</span>}
                  </p>
                  <p className={op.bubbleText}>{line}</p>
                </div>
              )}
            </li>
          );
        })}
      </ul>

      {!spectator && (
        <div className={`${op.bottom} ${styles.bottom}`}>
          <div className={op.inputRow}>
            <form className={op.chatForm} onSubmit={submit}>
              <input
                className={op.chatInput}
                aria-label="메시지"
                value={speech.interim || text}
                readOnly={!!speech.interim}
                maxLength={CHAT_MAX}
                autoComplete="off"
                placeholder={speech.status === "listening" ? "말하거나 입력해 보세요" : "채팅을 입력해보세요"}
                onChange={(e) => setText(e.target.value)}
              />
              <button type="submit" className={`${ui.button} ${op.send}`} disabled={!text.trim()}>보내기</button>
            </form>
            {accuse ? null : !v.lastRound ? (
              // 누른 뒤에도 이름은 그대로 [조사하기] (피그마: 내 이름표 아래 ✓ 조사하기). 다시 누르면 취소
              <button
                type="button"
                className={`${ui.button} ${ui.primary} ${op.next}`}
                aria-pressed={ready}
                title={ready ? "다시 누르면 취소돼요" : undefined}
                onClick={ready ? actions.unready : actions.ready}
              >
                조사하기
              </button>
            ) : isHost ? (
              <>
                {v.canAddRound && (
                  <button type="button" className={`${ui.button} ${op.next}`} onClick={actions.addRound}>다음 라운드</button>
                )}
                <button type="button" className={`${ui.button} ${ui.primary} ${op.next}`} onClick={actions.conclude}>결론 내리기</button>
              </>
            ) : (
              <span className={styles.hostNote} role="status">방장이 결론을 내리면 범인 지목으로 넘어가요.</span>
            )}
          </div>
        </div>
      )}

      {accuse && !spectator && <Accuse v={v} />}

      <button type="button" className={op.logTab} aria-expanded={log} aria-controls="mm-discuss-log" onClick={() => setLog((o) => !o)}>
        <span className={op.logChevron}>{log ? <ChevronRight size={14} aria-hidden="true" /> : <ChevronLeft size={14} aria-hidden="true" />}</span>
        <Volume2 size={16} aria-hidden="true" />
        <span className={op.logLabel}>기록</span>
        <span className={op.logCount} aria-label={`${items.length}줄`}>{items.length}</span>
      </button>
      <section id="mm-discuss-log" className={op.log} aria-label="대화" hidden={!log}>
        <Feed items={items} />
      </section>

      <MyFolder v={v} onCase={onCase} />
    </div>
  );
}
