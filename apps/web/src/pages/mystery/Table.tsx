import type { MysteryTableView, MysteryView } from "@mafia/engine";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { useRoom } from "../../lib/RoomContext";
import { arrowMove, percentIn, startDrag } from "./drag";
import { TABLE_ATTR } from "./Envelope";
import { EvidencePiece, evidenceLabel, tableEvidence } from "./Evidence";
import styles from "./Evidence.module.css";
import { nameOf } from "./mysteryHelpers";

/** 자료마다 조금씩 비스듬히 (피그마 토론 프레임의 탁자 자료처럼). id 로 정해서 모두 같은 각도로 본다 (Claude 판단) */
export function tiltOf(id: string): number {
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) | 0;
  return ((Math.abs(h) % 9) - 4) * 0.75;
}

/**
 * 토론 탁자 (사용자 2026-11-24): 봉투에서 끌어다 놓은 자료가 놓인다. 라운드 열·장소 필터 탭 없이 끌어서 자유 배치.
 * 자리는 서버에 두어 모두 같은 탁자를 본다. 놓인 자료는 참가자 누구나 옮길 수 있다 (Claude 판단: 함께 정리하는 탁자).
 * 관전자는 옮기지 못하고 보기만.
 * 바탕은 피그마 "토론 배경 · 붉은 러그"를 화면 전체에 깐다 (사용자 2026-11-24 "탁자도 피그마랑 똑같이 해").
 * 자료를 누르면(Enter·Space 도) 그 자리에서 1.2배로 커진다. 다시 누르기·바깥 누르기·Esc 면 원래 크기 (사용자 2026-11-24).
 * 확대는 내 화면에서만 (서버로 보내지 않음, Claude 판단). 조금이라도 끌면(drag.ts DRAG_START) 끌기로 보고 확대하지 않는다
 */
export function Table({ v, canMove, className }: { v: MysteryView; canMove: boolean; /** 장면 안 자리 (토론 장면이 탁자 칸을 피그마 자리에 둔다) */ className?: string }) {
  const { actions } = useRoom();
  const box = useRef<HTMLDivElement>(null);
  // 끄는 동안·보낸 뒤 서버 보기가 오기 전까지 내 화면에서 먼저 옮겨 둔다
  const [local, setLocal] = useState<Record<string, { x: number; y: number; from: string }>>({});
  const [zoomed, setZoomed] = useState<string | null>(null);
  const at = (t: MysteryTableView) => {
    const l = local[t.id];
    // 서버 자리가 바뀌었으면(내가 보낸 게 반영됐거나 남이 옮김) 서버 자리를 따른다
    return l && l.from === `${t.x},${t.y}` ? l : { x: t.x, y: t.y };
  };
  const move = (t: MysteryTableView, p: { x: number; y: number }) => setLocal((cur) => ({ ...cur, [t.id]: { ...p, from: `${t.x},${t.y}` } }));
  const toggle = (id: string) => setZoomed((z) => (z === id ? null : id));

  // 확대한 동안: 바깥을 누르거나 Esc 면 원래 크기. Esc 는 봉투 닫기보다 먼저 받는다(capture)
  useEffect(() => {
    if (!zoomed) return;
    const onDown = (e: PointerEvent) => {
      const li = (e.target as Element | null)?.closest?.("[data-piece]");
      if (li?.getAttribute("data-piece") !== zoomed) setZoomed(null);
    };
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      setZoomed(null);
    };
    document.addEventListener("pointerdown", onDown, true);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("pointerdown", onDown, true);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [zoomed]);
  // 확대한 자료가 탁자에서 사라지면 잊는다
  if (zoomed && !v.table.some((t) => t.id === zoomed)) setZoomed(null);

  return (
    <section className={`${styles.table} ${className ?? ""}`} aria-labelledby="mm-table">
      {/* 화면 전체 카펫 (피그마 토론 배경). 본문 뒤에 깔린다 (MysteryPlay .page[data-scene="table"]) */}
      <div className={styles.tableBackdrop} aria-hidden="true" />
      <h2 id="mm-table" className="sr-only">
        탁자
      </h2>
      <div ref={box} className={styles.tableTop} {...{ [TABLE_ATTR]: "" }}>
        {v.table.length === 0 && (
          <p className={styles.tableEmpty}>
            {v.you ? "아직 탁자에 놓인 자료가 없어요. 봉투를 열어 자료를 끌어다 놓아 보세요." : "아직 탁자에 놓인 자료가 없어요."}
          </p>
        )}
        <ul className={styles.tableList} aria-label="탁자에 놓인 자료">
          {v.table.map((t) => {
            const p = at(t);
            const e = tableEvidence(t);
            const big = zoomed === t.id;
            const label = `${evidenceLabel(v, e)}, ${nameOf(v, t.by)} 공개`;
            const onKey = (ev: KeyboardEvent) => {
              if (ev.key === "Enter" || ev.key === " ") {
                ev.preventDefault();
                if (!ev.repeat) toggle(t.id);
                return;
              }
              if (!canMove) return;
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
                style={{ left: `${p.x}%`, top: `${p.y}%`, ["--tilt" as string]: `${tiltOf(t.id)}deg` }}
                data-piece={t.id}
                data-zoomed={big || undefined}
                data-movable={canMove || undefined}
              >
                {/* 누르기 = 크게 보기 (누구나), 끌기·화살표 = 옮기기 (참가자만) */}
                <div
                  className={styles.tableHit}
                  role="button"
                  tabIndex={0}
                  aria-pressed={big}
                  aria-label={label}
                  onKeyDown={onKey}
                  onPointerDown={(ev) => {
                    // 탁자 밖으로 끌고 나가면 마지막으로 탁자 안에 있던 자리에 놓는다
                    let last: { x: number; y: number } | null = null;
                    startDrag(ev, {
                      onMove: (x, y) => {
                        if (!canMove) return;
                        const q = percentIn(box.current, x, y);
                        if (!q) return;
                        last = q;
                        move(t, q);
                      },
                      onEnd: (_x, _y, moved) => {
                        // 조금이라도 끌었으면 끌기: 확대하지 않고(확대 중이었으면 원래대로) 놓는다
                        if (!moved) {
                          toggle(t.id);
                          return;
                        }
                        if (big) setZoomed(null);
                        if (canMove && last) actions.place(t.id, last.x, last.y);
                      },
                    });
                  }}
                >
                  <EvidencePiece v={v} e={e} onTable />
                </div>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
