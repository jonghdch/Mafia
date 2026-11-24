import type { MysteryView } from "@mafia/engine";
import { useEffect, useRef, useState } from "react";
import { RoomArt } from "../../components/MansionMap";
import ui from "../../components/ui.module.css";
import styles from "./FoundClues.module.css";
import { nameOf, placeOf } from "./mysteryHelpers";

/**
 * 라운드 조사 결과 창 (피그마 536:6515 · 찾은 것 없는 장소 536:6656, 사용자 2026-11-25 "피그마랑 똑같이").
 * 조사에서 토론으로 넘어가는 순간 토론 장면 위에 어둡게 깔고, 이번 라운드에 간 장소를 다닌 순서대로 한 곳씩 보여 준다:
 * 왼쪽 장소 사진(폴라로이드)과 마주친 사람 카드, 오른쪽 그곳에서 찾은 단서 카드(클립), 아래 유리 띠에 다닌 장소와 찾은 수,
 * [다음 장소]로 넘기고 마지막 장소에서 [닫기]. 다시 접속해 토론 중에 들어온 경우엔 띄우지 않는다 (사용자 2026-10-20 "단서 발견 연출").
 * 피그마의 증거물 그림(서류·사진)과 단서 카드 꼬리표(찾은 자리, 예: 책상 서랍)는 보기(mview)에 없어 단서 카드만 그린다
 */
export function FoundClues({ v }: { v: MysteryView }) {
  const prevPhase = useRef(v.phase);
  const [shown, setShown] = useState<{ round: number; i: number } | null>(null);
  useEffect(() => {
    if (prevPhase.current === "investigate" && v.phase === "discuss" && v.you) setShown({ round: v.round, i: 0 });
    prevPhase.current = v.phase;
  }, [v.phase, v.round, v.you]);
  const close = () => setShown(null);
  const box = useRef<HTMLElement>(null);
  // 창이 뜰 때 한 번만 (장소를 넘길 때마다 포커스를 빼앗지 않게)
  const openRound = shown?.round ?? null;
  useEffect(() => {
    if (openRound === null) return;
    // 창으로 포커스를 옮겨 Tab 이 창 안부터 돈다 (단추에 바로 두면 테두리가 떠서 창에 둔다)
    box.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setShown(null);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [openRound]);
  if (!shown || !v.you) return null;
  const places = v.you.seen.filter((s) => s.round === shown.round);
  const at = places[shown.i];
  const loc = at ? v.story.map.locations.find((l) => l.id === at.locationId) : undefined;
  const clues = v.you.clues.filter((c) => c.round === shown.round);
  const here = at ? clues.filter((c) => c.locationId === at.locationId) : [];
  const last = shown.i + 1 >= places.length;
  const title = `${shown.round}라운드 조사 결과`;
  return (
    <div className={styles.overlay}>
      <div className={styles.scrim} aria-hidden="true" />
      <section ref={box} tabIndex={-1} className={styles.result} role="dialog" aria-modal="true" aria-labelledby="mm-found-title">
        <header className={styles.header}>
          <h2 id="mm-found-title" className={styles.title}>{title}</h2>
          <p className={styles.sub}>
            {/* 이름 뒤 조사(을/를)를 피하려고 "마주친 사람:" 꼴로 쓴다 */}
            {at
              ? `${placeOf(v, at.locationId)} · ${at.with.length ? `마주친 사람: ${at.with.map((id) => nameOf(v, id)).join(", ")}` : "아무도 마주치지 않았어요."}`
              : "이번 라운드에는 아무 곳에도 가지 않았어요."}
          </p>
        </header>

        {loc && (
          <figure className={styles.photo} aria-label={`${loc.name} 사진`}>
            <div className={styles.photoWin}>
              {loc.image ? <img src={loc.image} alt="" /> : <RoomArt mapImage={v.story.map.image} location={loc} />}
            </div>
            <figcaption className={styles.photoCap}>{shown.round}라운드 · {loc.name}</figcaption>
          </figure>
        )}

        {at && at.with.length > 0 && (
          <ul className={styles.met} aria-label="마주친 사람">
            {at.with.map((id, i) => {
              const p = v.players.find((x) => x.id === id);
              if (!p) return null;
              return (
                <li key={id} className={styles.metCard} style={{ left: i * 22, ["--tilt" as string]: `${6 - i * 4}deg` }}>
                  <span className={styles.pShade} />
                  <span className={styles.pLanyard} />
                  <span className={styles.pInitial}>{p.name.slice(0, 1)}</span>
                  <span className={styles.pCaption}>
                    <span className={styles.pName}>{p.name}</span>
                    <span className={styles.pRole}>{p.role.name}</span>
                  </span>
                  <span className={styles.pTexture} />
                </li>
              );
            })}
          </ul>
        )}

        {here.length > 0 ? (
          <ul className={styles.clues} aria-label="찾은 단서">
            {here.map((c, i) => (
              <li key={c.id} className={styles.clue} style={{ ["--tilt" as string]: i % 2 ? "1.5deg" : "-1deg" }}>
                <img className={styles.clip} src="/mystery/paperclip-silver.svg" alt="" aria-hidden="true" />
                <div className={styles.card}>
                  {/* 꼬리표 = 피그마 단서 카드 설명의 "EVIDENCE n" (찾은 자리 이름은 보기에 없다) */}
                  <span className={styles.tag}>EVIDENCE {clues.indexOf(c) + 1}</span>
                  <p className={styles.clueText}>{c.text}</p>
                  <p className={styles.clueMeta}>{shown.round}라운드 · {placeOf(v, c.locationId)}</p>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className={styles.empty}>아무것도 찾지 못했어요.</p>
        )}

        <div className={styles.strip}>
          <ol className={styles.visited} aria-label="다닌 순서" data-many={places.length > 4 || undefined}>
            {places.map((s, i) => {
              const l = v.story.map.locations.find((x) => x.id === s.locationId);
              const n = clues.filter((c) => c.locationId === s.locationId).length;
              const on = i === shown.i;
              return (
                <li key={s.locationId} className={styles.stop}>
                  <button
                    type="button"
                    className={styles.stopBtn}
                    data-on={on || undefined}
                    aria-current={on || undefined}
                    aria-label={`${l?.name ?? ""}, 찾은 단서 ${n}개`}
                    onClick={() => setShown({ ...shown, i })}
                  >
                    <span className={styles.mini}>
                      <span className={styles.miniWin}>{l?.image ? <img src={l.image} alt="" /> : l && <RoomArt mapImage={v.story.map.image} location={l} />}</span>
                    </span>
                    <span className={styles.count} data-zero={n === 0 || undefined}>{n}</span>
                    <span className={styles.stopName}>{l?.name}</span>
                  </button>
                </li>
              );
            })}
          </ol>
          <button
            type="button"
            className={`${ui.button} ${ui.primary} ${styles.next}`}
            onClick={last ? close : () => setShown({ ...shown, i: shown.i + 1 })}
          >
            {last ? "닫기" : "다음 장소"}
          </button>
        </div>
      </section>
    </div>
  );
}
