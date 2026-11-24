import type { MysteryView } from "@mafia/engine";
import { Check } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Dialog } from "./Dialog";
import { MansionMap } from "./MansionMap";
import ui from "./ui.module.css";
import styles from "./CaseFile.module.css";

/** 사건 파일은 페르소나 이름·사진을 입힌 보기를 받는다 (MysteryPlay withPersonaNames). 사진이 없으면 이름 첫 글자 */
type FileView = Omit<MysteryView, "players"> & { players: (MysteryView["players"][number] & { photo?: string })[] };
type Zoom = "map" | "card" | null;
type Tab = "story" | "log" | "char";

/** 피그마 파일철 컴포넌트(383:650, 펼침)의 크기. 화면이 작으면 통째로 줄인다 */
const BOOK_W = 826;
const BOOK_H = 600;
/** 좁은 화면은 두 면을 위아래로 쌓는다: 오른쪽 면 폭 × (두 면 + 사이) */
const HALF_W = 426;
const STACK_GAP = 12;
const STACK_H = BOOK_H * 2 + STACK_GAP;
/** 이보다 좁으면 쌓는다 (펼친 채 줄이면 글이 너무 작아진다, Claude 판단) */
const STACK_BELOW = 640;
/** 이보다 넓으면 피그마처럼 화면 오른쪽에 붙인다 (오른쪽 여백 24px) */
const RIGHT_FROM = 1100;

const TABS: { id: Tab; label: string }[] = [
  { id: "story", label: "사건 개요" },
  { id: "log", label: "조사 기록" },
  { id: "char", label: "캐릭터 정보" },
];

/** 조사 장면 위에 펼칠 때 위에서 이만큼 (피그마 609:6481 "조사 · 파일철 펼침" 파일철 y 180) */
const SCENE_TOP = 180;

/** 화면 크기에 맞춘 배율·배치. 테스트 환경(jsdom)은 창 크기가 1024×768 이라 펼친 모양이 된다 */
function useFit(open: boolean, scene: boolean) {
  const read = () => {
    const w = typeof window === "undefined" ? 1440 : window.innerWidth;
    const h = typeof window === "undefined" ? 900 : window.innerHeight;
    const stack = w < STACK_BELOW;
    const s = stack ? Math.min(1, (w - 32) / HALF_W) : Math.min(1, (w - 32) / BOOK_W, (h - 32) / BOOK_H);
    // 가운데 정렬 창 안에서 왼쪽 여백을 두 배로 주면 판이 오른쪽으로 그만큼 옮겨진다 (스크롤 상자 안이라 transform 은 쓰지 않는다)
    const right = !stack && w >= RIGHT_FROM ? Math.max(0, w / 2 - 24 - (BOOK_W * s) / 2) : 0;
    // 장면 위: 가운데 정렬 창에서 위 여백을 두 배로 주면 판이 그만큼 내려간다. 아래 16px 은 남긴다
    const top = Math.min(SCENE_TOP, h - BOOK_H * s - 16);
    const down = scene && !stack ? Math.max(0, top - (h - BOOK_H * s) / 2) : 0;
    return { stack, s: Math.max(0.3, s), right, down };
  };
  const [fit, setFit] = useState(read);
  useEffect(() => {
    if (!open) return;
    const on = () => setFit(read());
    on();
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, [open, scene]);
  return fit;
}

/**
 * 피그마 "캐릭터 카드 (앞면 · 작게)": 짙은 카드에 사진(없으면 이름 첫 글자), 위 목걸이 구멍, 아래 이름·배역, 카드 질감.
 * 크게 볼 때는 같은 카드를 CSS zoom 으로 키운다
 */
function MiniCard({ v }: { v: FileView }) {
  const me = v.players.find((p) => p.id === v.viewerId);
  return (
    <span className={styles.card}>
      {me?.photo ? <img className={styles.cardPhoto} src={me.photo} alt="" /> : <span className={styles.cardInitial}>{me?.name.slice(0, 1)}</span>}
      <span className={styles.cardCodeShade} aria-hidden="true" />
      <span className={styles.cardCaptionShade} aria-hidden="true" />
      <span className={styles.cardLanyard} aria-hidden="true" />
      <span className={styles.cardCaption}>
        <span className={styles.cardName}>{me?.name}</span>
        <span className={styles.cardRole}>{me?.role.name}</span>
      </span>
      <span className={styles.cardTexture} aria-hidden="true" />
    </span>
  );
}

/** 종이 머리띠: 검은 띠에 왼쪽 영문 제목, 오른쪽 빨간 글자 (피그마 CHARACTER/PROFILE, CASE FILE/No. 01) */
function Band({ left, right, small = false }: { left: string; right: string; small?: boolean }) {
  return (
    <div className={`${styles.band} ${small ? styles.bandSmall : ""}`} aria-hidden="true">
      <span>{left}</span>
      <span className={styles.bandRed}>{right}</span>
    </div>
  );
}

function Section({ title, red = false, children }: { title: string; red?: boolean; children: ReactNode }) {
  return (
    <section className={styles.section} aria-label={title}>
      <h4 className={`${styles.sectionHead} ${red ? styles.sectionRed : ""}`}>{title}</h4>
      {children}
    </section>
  );
}

/**
 * 왼쪽 면: 늘 같은 캐릭터 정보 (피그마 "sheet · 캐릭터 정보 (왼쪽 · 고정)").
 * 캐릭터 카드 · 배역 · 이름 · 소개 · 키워드 · 목표. "나의 이야기"는 이야기 파일에 칸이 없어 아직 뺀다
 */
function LeftSheet({ v, onZoom }: { v: FileView; onZoom: (z: Exclude<Zoom, null>) => void }) {
  const you = v.you!;
  const me = v.players.find((p) => p.id === v.viewerId);
  return (
    <article className={`${styles.sheet} ${styles.leftSheet}`} aria-labelledby="casefile-left">
      <Band left="CHARACTER" right="PROFILE" />
      <h3 id="casefile-left" className={styles.title}>
        캐릭터 정보
      </h3>
      <div className={styles.identity}>
        {/* 카드를 누르면 크게 본다 (전 사원증 확대와 같은 겹친 창, 사용자 2026-10-23) */}
        <button type="button" className={styles.cardBtn} aria-label="캐릭터 카드 크게 보기" onClick={() => onZoom("card")}>
          <MiniCard v={v} />
        </button>
        <dl className={styles.fields}>
          <div>
            <dt>배역</dt>
            <dd>{me?.role.name}</dd>
          </div>
          <div>
            <dt>이름</dt>
            <dd>{me?.name}</dd>
          </div>
          <div>
            <dt>소개</dt>
            <dd>{me?.role.profile}</dd>
          </div>
          {you.keywords.length > 0 && (
            <div>
              <dt>키워드</dt>
              <dd>{you.keywords.join(" · ")}</dd>
            </div>
          )}
        </dl>
      </div>
      {you.goals.length > 0 && (
        <Section title="목표">
          <ul className={styles.goals}>
            {you.goals.map((g) => (
              <li key={g.id} data-done={g.done || undefined}>
                <span className={styles.box} aria-hidden="true">
                  {g.done && <Check size={10} strokeWidth={3} />}
                </span>
                <span>
                  {g.text}
                  {g.done && <span className={styles.doneTag}>달성</span>}
                </span>
              </li>
            ))}
          </ul>
        </Section>
      )}
    </article>
  );
}

/** 오른쪽 면 · 사건 개요: 뒤에 겹친 서류 세 장 + 개요 서류 + 클립으로 꽂은 저택 지도 사진 */
function StorySheet({ v, onZoom }: { v: FileView; onZoom: (z: Exclude<Zoom, null>) => void }) {
  const last = v.you?.move ?? v.you?.seen.at(-1)?.locationId ?? null;
  const lastName = v.story.map.locations.find((l) => l.id === last)?.name;
  const plan = v.story.map.image === "test-mansion";
  return (
    <div className={styles.storyStack}>
      <span className={`${styles.behind} ${styles.behindCream}`} aria-hidden="true" />
      <span className={`${styles.behind} ${styles.behindRed}`} aria-hidden="true" />
      <span className={`${styles.behind} ${styles.behindBlack}`} aria-hidden="true" />
      <article className={`${styles.sheet} ${styles.storySheet}`} aria-labelledby="casefile-page">
        <Band left="CASE FILE" right="No. 01" />
        <h3 id="casefile-page" className={styles.title}>
          사건 개요
        </h3>
        <p className={styles.intro}>{v.story.intro}</p>
      </article>
      {/* 지도는 눌러서 크게 볼 뿐, 지도 안에 누를 것은 없다 (사용자 2026-10-23). 피그마 "photo · 저택 지도" */}
      <button type="button" className={styles.photo} aria-label="지도 크게 보기" onClick={() => onZoom("map")}>
        <span className={styles.photoWin}>
          {plan ? (
            <img src="/mystery/folder-map.webp" alt="" />
          ) : (
            <MansionMap image={v.story.map.image} locations={v.story.map.locations} selected={last} locked display />
          )}
        </span>
        <span className={styles.photoCaption}>{lastName ? `저택 지도 · ${lastName}` : "저택 지도"}</span>
      </button>
      <img className={styles.clip} src="/mystery/paperclip.svg" alt="" aria-hidden="true" />
    </div>
  );
}

/** 오른쪽 면 · 조사 기록: 라운드마다 간 곳 · 함께 있던 사람 · 내 조사 행동과 결과 (피그마 "sheet · 조사 기록", 줄 공책) */
function LogSheet({ v }: { v: FileView }) {
  const you = v.you!;
  const who = (id: string) => {
    const p = v.players.find((x) => x.id === id);
    return p ? `${p.name}(${p.role.name})` : "";
  };
  const placeOf = (id: string) => v.story.map.locations.find((l) => l.id === id)?.name ?? "";
  return (
    <article className={`${styles.sheet} ${styles.logSheet}`} aria-labelledby="casefile-page">
      <Band left="LOG" right="No. 01" small />
      <h3 id="casefile-page" className={`${styles.title} ${styles.logTitle}`}>
        조사 기록
      </h3>
      {you.seen.length === 0 ? (
        <p className={styles.logEmpty}>아직 조사 기록이 없어요.</p>
      ) : (
        <ol className={styles.log}>
          {you.seen.map((x) => (
            <li key={x.round}>
              <div className={styles.logHead}>
                <span className={styles.logRound}>{x.round}라운드</span>
                <span className={styles.logPlace}>{placeOf(x.locationId)}</span>
                <span className={styles.logWith}>{x.with.length ? `${x.with.map(who).join(", ")}와 함께` : "아무도 없었어요"}</span>
              </div>
              {you.searches
                .filter((s) => s.round === x.round)
                .map((s, i) => (
                  <div key={i} className={styles.logAction}>
                    <span className={styles.logDid}>› {s.text}</span>
                    {s.narration && <span className={styles.logSaw}>{s.narration}</span>}
                    {s.clue && <span className={styles.logFound}>단서 발견 · {s.clue.text}</span>}
                  </div>
                ))}
            </li>
          ))}
        </ol>
      )}
    </article>
  );
}

/** "21:30 서재에서 …" 같은 줄을 시각과 나머지로 나눈다. 시각이 없으면 글만 */
function splitTime(line: string): { time: string; text: string } {
  const m = /^(\d{1,2}:\d{2})\s*(.*)$/.exec(line);
  return m ? { time: m[1]!, text: m[2]! } : { time: "", text: line };
}

/**
 * 오른쪽 면 · 캐릭터 정보 (피그마 "sheet · 캐릭터 정보 (알리바이 · 비밀)"):
 * 알리바이(예시 대사) · 그날 밤 타임라인(범인 쪽만 이야기 파일에 있다) · 비밀 · 물어볼 것.
 * 범인 쪽은 이번 사건(동기 · 범행 도구 · 수법 · 둘러댈 말)을 비밀 아래에 붙인다 (Claude 판단: 피그마에 범인 장이 없어 같은 종이에)
 */
function CharSheet({ v }: { v: FileView }) {
  const you = v.you!;
  return (
    <article className={`${styles.sheet} ${styles.charSheet}`} aria-label="알리바이와 비밀">
      <Band left="CHARACTER" right="ALIBI" />
      {you.talk.length > 0 && (
        <Section title="알리바이 · 남에게 하는 말">
          {you.talk.map((t) => (
            <p key={t} className={styles.body}>
              “{t}”
            </p>
          ))}
        </Section>
      )}
      {you.case && you.case.timeline.length > 0 && (
        <Section title="그날 밤 · 내 타임라인">
          <ol className={styles.timeline}>
            {you.case.timeline.map((line) => {
              const { time, text } = splitTime(line);
              return (
                <li key={line}>
                  <span className={styles.tlTime}>{time}</span>
                  <img className={styles.tlDot} src="/mystery/dot.svg" alt="" aria-hidden="true" />
                  <span>{text}</span>
                </li>
              );
            })}
          </ol>
        </Section>
      )}
      {you.secret && (
        <Section title="비밀 · 들키면 안 된다" red>
          <p className={styles.secretBox}>{you.secret}</p>
        </Section>
      )}
      {you.case && (
        <Section title={you.culprit ? "이번 사건 · 당신이 범인이에요" : "이번 사건 · 당신은 공범이에요"} red>
          <dl className={styles.caseFields}>
            <div>
              <dt>동기</dt>
              <dd>{you.case.motive}</dd>
            </div>
            {/* 동기와 수법 사이 (사용자 2026-10-23 "배역 설명에 동기랑 수법 사이에 범행도구 넣어") */}
            <div>
              <dt>범행 도구</dt>
              <dd>{you.case.weapon}</dd>
            </div>
            <div>
              <dt>수법</dt>
              <dd>{you.case.method}</dd>
            </div>
          </dl>
          {you.case.cover.map((c) => (
            <p key={c} className={styles.body}>
              · {c}
            </p>
          ))}
        </Section>
      )}
      {you.ask.length > 0 && (
        <Section title="물어볼 것">
          {you.ask.map((q) => (
            <p key={q} className={styles.body}>
              · {q}
            </p>
          ))}
        </Section>
      )}
    </article>
  );
}

/**
 * 사건 파일 = 피그마 파일철(383:650) 펼침 (사용자 2026-11-24 "파일철 피그마랑 똑같이 만들어줘").
 * 왼쪽 면은 늘 캐릭터 정보, 오른쪽 면은 오른쪽 세로 탭(사건 개요 · 조사 기록 · 캐릭터 정보)으로 바꾼다.
 * 파일철 바탕·탭·접합부는 피그마에서 내보낸 그림을 쓴다 (public/mystery/folder-*). 장 넘기기는 없다 — 글이 길면 종이 안에서 스크롤.
 * 지도·캐릭터 카드를 누르면 크게 띄운다. 그 창 밖을 누르면 확대만 닫히고, 한 번 더 누르면 사건 파일이 닫힌다.
 */
export function CaseFile({ v, open, onClose, scene = false }: {
  v: FileView;
  open: boolean;
  onClose: () => void;
  /** 조사 장면 위: 바탕을 어둡게 하지 않고 오른쪽 위(y 180)에 펼친다 (피그마 609:6481, 사용자 2026-11-25 "이 프레임들도 이어서 맞춰야지") */
  scene?: boolean;
}) {
  const [tab, setTab] = useState<Tab>("story");
  const [zoom, setZoom] = useState<Zoom>(null);
  const tabRefs = useRef<Record<Tab, HTMLButtonElement | null>>({ story: null, log: null, char: null });
  const fit = useFit(open, scene);
  if (!v.you) return null;
  const last = v.you.move ?? v.you.seen.at(-1)?.locationId ?? null;
  const pick = (t: Tab) => {
    setTab(t);
    tabRefs.current[t]?.focus();
  };
  // 세로 탭: ↑/↓ (그리고 ←/→) 로 옮긴다
  const onTabKey = (e: KeyboardEvent) => {
    const d = e.key === "ArrowUp" || e.key === "ArrowLeft" ? -1 : e.key === "ArrowDown" || e.key === "ArrowRight" ? 1 : 0;
    if (!d) return;
    e.preventDefault();
    const k = TABS.findIndex((t) => t.id === tab) + d;
    if (k >= 0 && k < TABS.length) pick(TABS[k]!.id);
  };
  const w = (fit.stack ? HALF_W : BOOK_W) * fit.s;
  const h = (fit.stack ? STACK_H : BOOK_H) * fit.s;
  return (
    <Dialog bare clear={scene} open={open} onClose={onClose} title="사건 파일">
      <div className={styles.fit} style={{ width: w, height: h, marginLeft: fit.right * 2, marginTop: fit.down * 2 }}>
        <div className={styles.book} data-layout={fit.stack ? "stack" : "spread"} style={{ transform: `scale(${fit.s})` }}>
          <div className={styles.leftHalf}>
            <img className={styles.leftBoard} src="/mystery/folder-left.webp" alt="" aria-hidden="true" />
            <LeftSheet v={v} onZoom={setZoom} />
          </div>
          <div className={styles.rightHalf}>
            {/*
              고르지 않은 탭은 따로 그린 탭 그림, 고른 탭은 뒤판 그림에 붙어 있다 (피그마 "right · 뒤판 + 탭 (한 장)").
              탭은 뒤판보다 먼저 그려 뒤판 가장자리·그림자가 탭 왼쪽을 덮게 한다 = 피그마처럼 뒤에서 끼운 모양 (사용자 2026-11-25 "사이드 탭 부자연스러운거 고쳐줘")
            */}
            <div className={styles.tabs} role="tablist" aria-label="사건 파일 탭" aria-orientation="vertical" onKeyDown={onTabKey}>
              {TABS.map((t, i) => (
                <button
                  key={t.id}
                  ref={(el) => {
                    tabRefs.current[t.id] = el;
                  }}
                  type="button"
                  role="tab"
                  id={`casefile-tab-${t.id}`}
                  aria-selected={tab === t.id}
                  aria-controls="casefile-panel"
                  tabIndex={tab === t.id ? 0 : -1}
                  className={styles.tab}
                  style={{ top: 24 + i * 106 }}
                  data-autofocus={tab === t.id ? "" : undefined}
                  onClick={() => pick(t.id)}
                >
                  <span className={styles.tabLabel}>{t.label}</span>
                </button>
              ))}
            </div>
            <img className={styles.rightBoard} src={`/mystery/folder-right-${tab}.webp`} alt="" aria-hidden="true" />
            <div id="casefile-panel" role="tabpanel" aria-labelledby={`casefile-tab-${tab}`} className={styles.panel}>
              {tab === "story" ? <StorySheet v={v} onZoom={setZoom} /> : tab === "log" ? <LogSheet v={v} /> : <CharSheet v={v} />}
            </div>
          </div>
          {/* 가운데 접합부: 펼쳤을 때만 */}
          <img className={styles.seam} src="/mystery/folder-seam.webp" alt="" aria-hidden="true" />
          <span className={styles.fold} aria-hidden="true" />
          <span className={styles.crease} aria-hidden="true" />
        </div>
      </div>
      {/* 크게 본 지도도 보기만. 바깥·Esc 는 이 창만 닫는다 (Dialog: 바깥 누르기는 자기 바탕일 때만, Esc 는 전파를 막는다) */}
      <Dialog dismissible wide open={zoom === "map"} onClose={() => setZoom(null)} title="지도">
        <MansionMap image={v.story.map.image} locations={v.story.map.locations} selected={last} locked display />
        <div className={styles.zoomClose}>
          <button type="button" className={`${ui.button} ${ui.primary}`} onClick={() => setZoom(null)}>
            닫기
          </button>
        </div>
      </Dialog>
      <Dialog dismissible open={zoom === "card"} onClose={() => setZoom(null)} title="캐릭터 카드">
        <div className={styles.cardZoom}>
          <MiniCard v={v} />
        </div>
        <div className={styles.zoomClose}>
          <button type="button" className={`${ui.button} ${ui.primary}`} onClick={() => setZoom(null)}>
            닫기
          </button>
        </div>
      </Dialog>
    </Dialog>
  );
}
