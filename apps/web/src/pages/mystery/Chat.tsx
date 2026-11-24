import type { MysteryView } from "@mafia/engine";
import type { RefObject } from "react";
import ui from "../../components/ui.module.css";
import type { Narration } from "../../lib/roomSession";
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
