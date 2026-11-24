import type { MysteryView } from "@mafia/engine";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { useRoom } from "../../lib/RoomContext";
import { arrowMove, percentIn, startDrag } from "./drag";
import { EvidencePiece, evidenceLabel, evidenceTag, myEvidence, type Evidence } from "./Evidence";
import styles from "./Evidence.module.css";

/** 탁자 상자 표시. 봉투 패널에서 끌어 놓을 곳을 이것으로 찾는다 */
export const TABLE_ATTR = "data-mm-table";

type Spot = { x: number; y: number };

/** 피그마 조사 · 봉투 펼침(655:6765)의 자리(1440×900 위 가운데 점): 단서 카드 여섯, 사진 셋 */
const FIGMA_CLUE_SPOTS: Spot[] = [
  [165, 218.5],
  [327, 224.5],
  [489, 220.5],
  [735, 238.5],
  [675, 538.5],
  [837, 548.5],
].map(([x, y]) => ({ x: (x! / 1440) * 100, y: (y! / 900) * 100 }));
const FIGMA_PHOTO_SPOTS: Spot[] = [
  [360, 321],
  [882, 219],
  [990, 489],
].map(([x, y]) => ({ x: (x! / 1440) * 100, y: (y! / 900) * 100 }));

/** 조사 중 펼친 자료의 기본 자리(화면 %): 단서·사진 각각 피그마 자리부터, 넘치면 위쪽부터 여섯 칸씩 */
function defaultSpot(kind: Evidence["kind"], k: number, i: number): Spot {
  const figma = kind === "clue" ? FIGMA_CLUE_SPOTS[k] : FIGMA_PHOTO_SPOTS[k];
  return figma ?? { x: 10 + (i % 6) * 14, y: 16 + (Math.floor(i / 6) % 3) * 24 };
}

/** 펼친 자리는 내 브라우저에만 둔다 (나만 보는 배치). 못 읽거나 못 쓰면 기본 자리 */
function loadSpots(key: string): Record<string, Spot> {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as Record<string, Spot>) : {};
  } catch {
    return {};
  }
}
function saveSpots(key: string, spots: Record<string, Spot>) {
  try {
    localStorage.setItem(key, JSON.stringify(spots));
  } catch {
    // 저장 못 해도 이번 화면에서는 그대로 쓴다
  }
}

/**
 * 봉투 (사용자 2026-11-24): 모은 자료(단서·사진)는 늘 봉투에 있다. 화면 오른쪽 아래 각대봉투를 누르면 연다.
 * - 조사 중: 자료가 화면 위로 펼쳐지고 끌어서 마음대로 놓는다(나만 보는 배치, 내 브라우저에 기억)
 * - 토론·지목: 오른쪽에 넓은 3열 패널(어두운 반투명 유리)이 나온다. 자료를 탁자로 끌어다 놓으면 그것으로 공개가 끝난다.
 *   탁자에 놓은 자료는 패널에서 빠지고 다시 가져올 수 없다. 패널이 [결론 내리기]를 가려도 된다
 */
export function Envelope({ v }: { v: MysteryView }) {
  const [open, setOpen] = useState(false);
  const phase = v.phase;
  // 단계가 바뀌면 닫는다 (조사의 펼침과 토론의 패널은 다른 모양)
  useEffect(() => setOpen(false), [phase, v.round]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);
  if (!v.you || (phase !== "investigate" && phase !== "discuss" && phase !== "accuse")) return null;
  const onTable = new Set(v.table.map((t) => t.id));
  const items = myEvidence(v).filter((e) => !onTable.has(e.id));
  const me = v.players.find((p) => p.id === v.viewerId);
  const mode = phase === "investigate" ? "spread" : "panel";
  return (
    <>
      {open && mode === "spread" && <Spread v={v} items={items} />}
      {open && mode === "panel" && <Panel v={v} items={items} />}
      <button
        type="button"
        className={styles.envelope}
        data-open={open || undefined}
        aria-expanded={open}
        aria-label={open ? "봉투 닫기" : `봉투 열기, 자료 ${items.length}개`}
        onClick={() => setOpen((o) => !o)}
      >
        <EnvelopeArt open={open} name={me?.name ?? ""} />
      </button>
    </>
  );
}

/**
 * 피그마 각대봉투(628:290) 닫힘 380×528 / 열림 380×678 을 피그마 좌표 그대로 그리고 0.6배로 줄인다 (토론 화면의 봉투 크기).
 * 크라프트지·덮개·실은 피그마에서 내보낸 그림 (public/mystery/envelope-*). 겉면 글은 "증거물"과 내 이름만
 */
function EnvelopeArt({ open, name }: { open: boolean; name: string }) {
  return (
    <span className={styles.envArt} aria-hidden="true">
      {open ? (
        <>
          <img className={styles.envFlapOpen} src="/mystery/envelope-flap-open.webp" alt="" />
          <img className={styles.envBack} src="/mystery/envelope-back.webp" alt="" />
          <span className={styles.envMouth} />
          <span className={`${styles.envBody} ${styles.envBodyOpen}`} />
          <span className={styles.envEdge} />
        </>
      ) : (
        <span className={styles.envBody} />
      )}
      <span className={styles.envTitle}>증거물</span>
      <span className={styles.envName}>{name}</span>
      <span className={styles.envLine} />
      {!open && <img className={styles.envFlap} src="/mystery/envelope-flap-closed.webp" alt="" />}
      <img className={`${styles.envButton} ${styles.envButtonTop}`} src="/mystery/envelope-button.svg" alt="" />
      <img className={`${styles.envRivet} ${styles.envRivetTop}`} src="/mystery/envelope-rivet.svg" alt="" />
      <img className={`${styles.envButton} ${styles.envButtonBody}`} src="/mystery/envelope-button.svg" alt="" />
      <img className={`${styles.envRivet} ${styles.envRivetBody}`} src="/mystery/envelope-rivet.svg" alt="" />
      {open ? (
        <img className={styles.envStringOpen} src="/mystery/envelope-string-open.svg" alt="" />
      ) : (
        <img className={styles.envString} src="/mystery/envelope-string.webp" alt="" />
      )}
    </span>
  );
}

/** 조사 중 펼침: 화면 위 자유 배치. 끌거나, 포커스한 뒤 화살표 키로 옮긴다 */
function Spread({ v, items }: { v: MysteryView; items: Evidence[] }) {
  const key = `mm-envelope:${v.story.id}:${v.viewerId}`;
  const [spots, setSpots] = useState<Record<string, Spot>>(() => loadSpots(key));
  const layer = useRef<HTMLDivElement>(null);
  const set = (id: string, at: Spot) =>
    setSpots((cur) => {
      const next = { ...cur, [id]: at };
      saveSpots(key, next);
      return next;
    });
  const spotOf = (e: Evidence, i: number) => spots[e.id] ?? defaultSpot(e.kind, items.filter((x, j) => j < i && x.kind === e.kind).length, i);
  return (
    <div ref={layer} className={styles.spread} data-spread="">
      {items.length === 0 ? (
        <p className={styles.spreadEmpty} role="status">
          봉투가 비었어요. 조사로 찾은 단서가 여기 모여요.
        </p>
      ) : (
        <ul className={styles.spreadList} aria-label="봉투 속 자료 (끌거나 화살표 키로 옮겨요)">
          {items.map((e, i) => {
            const at = spotOf(e, i);
            const onKey = (ev: KeyboardEvent) => {
              const next = arrowMove(ev.key, at);
              if (!next) return;
              ev.preventDefault();
              set(e.id, next);
            };
            return (
              <li
                key={e.id}
                className={styles.spreadItem}
                style={{ left: `${at.x}%`, top: `${at.y}%` }}
                tabIndex={0}
                aria-label={evidenceLabel(v, e)}
                onKeyDown={onKey}
                onPointerDown={(ev) =>
                  startDrag(ev, {
                    onMove: (x, y) => {
                      const p = percentIn(layer.current, x, y);
                      if (p) set(e.id, p);
                    },
                    onEnd: () => {},
                  })
                }
              >
                <EvidencePiece v={v} e={e} />
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** 토론·지목: 3열 패널. 탁자로 끌어다 놓거나, 키보드로는 [탁자에 놓기] (접근성 대체 경로) */
function Panel({ v, items }: { v: MysteryView; items: Evidence[] }) {
  const { actions } = useRoom();
  const [drag, setDrag] = useState<{ e: Evidence; x: number; y: number } | null>(null);
  const panel = useRef<HTMLElement>(null);
  // 보낸 뒤 서버 보기가 올 때까지 패널에서 먼저 뺀다
  const [sent, setSent] = useState<string[]>([]);
  const shown = items.filter((e) => !sent.includes(e.id));
  const put = (e: Evidence, at?: Spot) => {
    setSent((s) => [...s, e.id]);
    actions.reveal(e.id, at);
  };
  return (
    <>
      <aside ref={panel} className={styles.panel} aria-label="봉투">
        {/* 제목·닫기·안내 줄은 피그마 "drawer (내 자료)"에 없어 화면에서 뺐다 (사용자 2026-11-25 "피그마랑 똑같이").
            닫기는 봉투를 다시 누르거나 Esc. 안내는 화면 읽기용으로만 남긴다 */}
        <h2 className="sr-only">봉투</h2>
        <p className="sr-only">끌어서 탁자에 놓으면 모두에게 공개돼요. 놓은 자료는 다시 가져올 수 없어요.</p>
        {shown.length === 0 ? (
          <p className={styles.panelEmpty} role="status">
            봉투에 남은 자료가 없어요.
          </p>
        ) : (
          <ul className={styles.panelGrid} aria-label="봉투 속 자료">
            {shown.map((e) => (
              <li
                key={e.id}
                className={styles.panelItem}
                data-dragging={drag?.e.id === e.id || undefined}
                onPointerDown={(ev) => {
                  if ((ev.target as HTMLElement).closest("button")) return;
                  startDrag(ev, {
                    onMove: (x, y) => setDrag({ e, x, y }),
                    onEnd: (x, y, moved) => {
                      setDrag(null);
                      // 패널 위에서 놓으면(밑에 탁자가 깔려 있어도) 취소
                      if (!moved || percentIn(panel.current, x, y)) return;
                      const at = percentIn(document.querySelector(`[${TABLE_ATTR}]`), x, y);
                      if (at) put(e, at);
                    },
                  });
                }}
              >
                {/* 피그마 tile: 그림 칸 137×96 + 이름 한 줄 */}
                <span className={styles.panelThumb} data-kind={e.kind}>
                  <EvidencePiece v={v} e={e} small />
                </span>
                {/* 단서 원문은 카드에 이미 있어 이름 줄에는 라운드·장소 (증거물 이름은 보기에 없다) */}
                <span className={styles.panelName} aria-hidden="true">{e.kind === "photo" ? `사진 · ${evidenceTag(v, e)}` : `단서 · ${evidenceTag(v, e)}`}</span>
                {/* 끌기를 못 쓰는 사람용: 포커스하면 보이는 버튼. 탁자 빈 쪽에 놓인다 */}
                <button type="button" className={styles.keyPlace} aria-label={`${evidenceLabel(v, e)} 탁자에 놓기`} onClick={() => put(e)}>
                  탁자에 놓기
                </button>
              </li>
            ))}
          </ul>
        )}
      </aside>
      {/* 끄는 동안 따라다니는 자료. 패널(backdrop-filter)이 fixed 기준이 되지 않게 패널 밖에 둔다 */}
      {drag && (
        <div className={styles.ghost} style={{ left: drag.x, top: drag.y }} aria-hidden="true">
          <EvidencePiece v={v} e={drag.e} />
        </div>
      )}
    </>
  );
}
