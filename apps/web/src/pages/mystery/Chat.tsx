import { OPENING_LINES, type MysteryView } from "@mafia/engine";
import { useEffect, useRef, useState, type FormEvent, type RefObject } from "react";
import ui from "../../components/ui.module.css";
import { VoiceControls } from "../../components/VoiceControls";
import { useVoice, useVoiceChatSnapshot } from "../../components/VoiceLink";
import type { Narration } from "../../lib/roomSession";
import { useRoom } from "../../lib/RoomContext";
import styles from "../MysteryPlay.module.css";
import { nameOf, placeOf } from "./mysteryHelpers";

export const CHAT_MAX = 500;

export type FeedItem = { key: string; narr: boolean; who?: string; text: string; place?: string };

/** 대화 줄 + 사회자 줄(진행 멘트)을 생긴 순서대로 섞는다. 오프닝의 [기록] 칸도 같이 쓴다 */
export function feedItems(v: MysteryView, narration: Narration[]): FeedItem[] {
  const items: FeedItem[] = [];
  const narr = [...narration].sort((a, b) => a.at - b.at || a.id - b.id);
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
  return items;
}

export function Feed({ items, listRef }: { items: FeedItem[]; listRef?: RefObject<HTMLUListElement> }) {
  return (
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
  );
}

export function Chat({ v, canSend, note }: { v: MysteryView; canSend: boolean; note?: string }) {
  const { state, actions } = useRoom();
  const [text, setText] = useState("");
  const listRef = useRef<HTMLUListElement>(null);
  // 대화 방식 ② 음성 채팅: 말하는 중인 문장이 입력 칸에 보이고, 보낼 줄은 1초 간격으로 줄을 선다 (사용자 2026-11-24)
  const { chat } = useVoice();
  const speech = useVoiceChatSnapshot(chat);
  // 오프닝 자기소개는 한 사람당 두 줄 (사용자 2026-10-20)
  const intro = v.phase === "opening" && v.you !== null;
  const items = feedItems(v, state.narration);
  const introDone = intro && v.you!.introLeft === 0;
  // 소개를 다 했으면 받아쓰기를 끈다 (더 올릴 수 없다)
  useEffect(() => {
    if (introDone) chat?.stop();
  }, [introDone, chat]);
  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [items.length]);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const t = text.trim();
    if (!t) return;
    if (chat) chat.send(t);
    else actions.speak(t);
    setText("");
  };
  return (
    <section className={styles.chat} aria-label="대화">
      <Feed items={items} listRef={listRef} />
      {note && <p className={ui.hint}>{note}</p>}
      {canSend && <VoiceControls v={v} allowSpeech={!introDone} />}
      {canSend && intro && v.you!.introLeft === 0 ? (
        <p className={ui.hint} role="status">소개를 다 했어요. 다른 사람을 기다려요.</p>
      ) : canSend && (
        <form className={styles.chatForm} onSubmit={submit}>
          {intro && <span className={styles.introCount}>소개 {OPENING_LINES - v.you!.introLeft}/{OPENING_LINES}</span>}
          <input
            className={ui.input}
            aria-label="메시지"
            value={speech.interim || text}
            readOnly={!!speech.interim}
            maxLength={CHAT_MAX}
            autoComplete="off"
            placeholder={speech.status === "listening" ? "말하거나 입력하세요" : "메시지를 입력하세요"}
            onChange={(e) => setText(e.target.value)}
          />
          <button type="submit" className={ui.button} disabled={!text.trim()}>보내기</button>
        </form>
      )}
    </section>
  );
}
