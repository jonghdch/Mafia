import { OPENING_LINES, type MysteryView } from "@mafia/engine";
import { useEffect, useRef, useState, type FormEvent } from "react";
import ui from "../../components/ui.module.css";
import { useRoom } from "../../lib/RoomContext";
import styles from "../MysteryPlay.module.css";
import { nameOf, placeOf } from "./mysteryHelpers";

const CHAT_MAX = 500;

export function Chat({ v, canSend, note }: { v: MysteryView; canSend: boolean; note?: string }) {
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
