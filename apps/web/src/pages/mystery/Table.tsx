import type { MysteryTableView, MysteryView } from "@mafia/engine";
import { useRef, useState, type KeyboardEvent } from "react";
import { useRoom } from "../../lib/RoomContext";
import { arrowMove, percentIn, startDrag } from "./drag";
import { TABLE_ATTR } from "./Envelope";
import { EvidencePiece, evidenceLabel, type Evidence } from "./Evidence";
import styles from "./Evidence.module.css";
import { nameOf } from "./mysteryHelpers";

const asEvidence = (t: MysteryTableView): Evidence => ({ kind: "clue", id: t.id, text: t.text, round: t.round, locationId: t.locationId });

/**
 * 토론 탁자 (사용자 2026-11-24): 봉투에서 끌어다 놓은 자료가 놓인다. 라운드 열·장소 필터 탭 없이 끌어서 자유 배치.
 * 자리는 서버에 두어 모두 같은 탁자를 본다. 놓인 자료는 참가자 누구나 옮길 수 있다 (Claude 판단: 함께 정리하는 탁자).
 * 관전자는 보기만
 */
export function Table({ v, canMove }: { v: MysteryView; canMove: boolean }) {
  const { actions } = useRoom();
  const box = useRef<HTMLDivElement>(null);
  // 끄는 동안·보낸 뒤 서버 보기가 오기 전까지 내 화면에서 먼저 옮겨 둔다
  const [local, setLocal] = useState<Record<string, { x: number; y: number; from: string }>>({});
  const at = (t: MysteryTableView) => {
    const l = local[t.id];
    // 서버 자리가 바뀌었으면(내가 보낸 게 반영됐거나 남이 옮김) 서버 자리를 따른다
    return l && l.from === `${t.x},${t.y}` ? l : { x: t.x, y: t.y };
  };
  const move = (t: MysteryTableView, p: { x: number; y: number }) => setLocal((cur) => ({ ...cur, [t.id]: { ...p, from: `${t.x},${t.y}` } }));
  return (
    <section className={styles.table} aria-labelledby="mm-table">
      <h2 id="mm-table" className="sr-only">
        탁자
      </h2>
      <div ref={box} className={styles.tableTop} {...{ [TABLE_ATTR]: "" }}>
        {v.table.length === 0 && (
          <p className={styles.tableEmpty}>
            {v.you ? "아직 탁자에 놓인 자료가 없어요. 봉투를 열어 자료를 끌어다 놓으세요." : "아직 탁자에 놓인 자료가 없어요."}
          </p>
        )}
        <ul className={styles.tableList} aria-label="탁자에 놓인 자료">
          {v.table.map((t) => {
            const p = at(t);
            const e = asEvidence(t);
            const label = `${evidenceLabel(v, e)}, ${nameOf(v, t.by)} 공개`;
            const onKey = (ev: KeyboardEvent) => {
              const next = arrowMove(ev.key, p);
              if (!next) return;
              ev.preventDefault();
              move(t, next);
              actions.place(t.id, next.x, next.y);
            };
            return (
              <li
                key={t.id}
                className={styles.tableItem}
                style={{ left: `${p.x}%`, top: `${p.y}%` }}
                aria-label={label}
                {...(canMove
                  ? {
                      tabIndex: 0,
                      onKeyDown: onKey,
                      onPointerDown: (ev) => {
                        // 탁자 밖으로 끌고 나가면 마지막으로 탁자 안에 있던 자리에 놓는다
                        let last: { x: number; y: number } | null = null;
                        startDrag(ev, {
                          onMove: (x, y) => {
                            const q = percentIn(box.current, x, y);
                            if (!q) return;
                            last = q;
                            move(t, q);
                          },
                          onEnd: (_x, _y, moved) => {
                            if (moved && last) actions.place(t.id, last.x, last.y);
                          },
                        });
                      },
                    }
                  : {})}
              >
                <EvidencePiece v={v} e={e} />
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
