import { Check } from "lucide-react";
import type { ReactNode } from "react";
import { AiBadge } from "../../components/AiBadge";
import type { CardTarget } from "../../components/PlayerCardDialog";
import styles from "../MysteryPlay.module.css";
import { doneIds, type Named } from "./mysteryHelpers";

/** 참가자 칩을 누르면 그 사람의 페르소나 카드 (사용자 2026-10-20) */
export function Players({ v, onOpen, extra }: { v: Named; onOpen(t: CardTarget): void; extra?: ReactNode }) {
  const done = new Set(doneIds(v));
  return (
    <div className={styles.playersRow}>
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
      {extra}
    </div>
  );
}
