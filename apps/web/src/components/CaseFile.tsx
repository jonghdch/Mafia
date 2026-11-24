import type { MysteryView } from "@mafia/engine";
import { Check, ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Avatar } from "./Avatar";
import { Dialog } from "./Dialog";
import { MansionMap } from "./MansionMap";
import { RoleHelp } from "./RoleHelp";
import ui from "./ui.module.css";
import styles from "./CaseFile.module.css";

/** 사건 파일은 페르소나 이름·사진을 입힌 보기를 받는다 (MysteryPlay withPersonaNames). 사진이 없으면 이름 첫 글자 */
type FileView = Omit<MysteryView, "players"> & { players: (MysteryView["players"][number] & { photo?: string })[] };
type Zoom = "map" | "badge" | null;

/**
 * 내 배역 장 오른쪽 위의 사원증 (사용자 2026-10-23 "사건 파일의 내 배역 오른쪽 위에 사원증 넣어 사원증도 클릭하면 팝업으로 확대해서 볼 수 있어. 그리고 사건 파일 아래에 쪽수 표시 없애").
 * 있는 값만 쓴다: 이야기 제목(발급처) · 증명사진 · 이름(페르소나) · 배역. 사번·부서 같은 새 값은 만들지 않는다.
 * 모양(목걸이 구멍, 흰 카드, 그림자, 살짝 기울임)은 사건 개요의 지도 사진과 맞춤 (Claude 판단)
 */
function RoleBadge({ v, large = false }: { v: FileView; large?: boolean }) {
  const me = v.players.find((p) => p.id === v.viewerId);
  return (
    <div className={`${styles.badge} ${large ? styles.badgeLarge : ""}`}>
      <span className={styles.badgeSlot} aria-hidden="true" />
      <span className={styles.badgeIssuer}>{v.story.title}</span>
      <Avatar photo={me?.photo || null} name={me?.name ?? ""} size={large ? 132 : 56} shape="id" />
      <span className={styles.badgeName}>{me?.name}</span>
      <span className={styles.badgeRole}>{me?.role.name}</span>
    </div>
  );
}

interface Page {
  id: string;
  title: string;
  /** 종이 위에 비스듬히 찍는 도장 글자 */
  stamp?: string;
  body: ReactNode;
}

/**
 * 사건 파일 탭을 한 장씩: 사건 개요(+ 지도) · 내 배역(+ 비밀) · 개인 목표 · 연기 도우미 · (범인 쪽) 이번 사건. 빈 장은 뺀다.
 * 내 단서는 따로 "단서" 탭 (사용자 2026-10-23 "사건 파일 옆에 단서 넣고 거기에 자신이 찾은 단서를 넣는거고")
 */
function pagesOf(v: FileView, onZoom: (z: Exclude<Zoom, null>) => void): Page[] {
  const you = v.you!;
  const me = v.players.find((p) => p.id === v.viewerId);
  const last = you.move ?? you.seen.at(-1)?.locationId ?? null;
  const pages: Page[] = [
    {
      id: "story",
      title: "사건 개요",
      body: (
        <>
          <p className={styles.typed}>{v.story.intro}</p>
          {/* 지도는 사건 개요 아래. 눌러서 크게 볼 뿐, 지도 안에 누를 것은 없다 (사용자 2026-10-23
              "사건 개요 아래에 지도를 두고 지도를 클릭하면 팝업으로 크게 볼 수 있어", "아무런 행동도 할 수 없는 지도일 뿐이야") */}
          {/* 출력한 사진처럼: 직각 모서리 + 흰 테두리, 조금 작게, 오른쪽으로 아주 살짝 기울임 (사용자 2026-10-23 "단면도 이미지").
              아래 안내 문구("아직 간 곳이 없어요." / "지도를 누르면 크게 보여요.")는 없앴다 (사용자 "문구 지워") */}
          <button type="button" className={styles.map} aria-label="지도 크게 보기" onClick={() => onZoom("map")}>
            <MansionMap image={v.story.map.image} locations={v.story.map.locations} selected={last} locked display />
          </button>
        </>
      ),
    },
    {
      // 내 배역 + 비밀을 한 장에 (사용자 2026-10-23 "사건파일에 내 배역이랑 비밀 합쳐"). 비밀 쪽에 CONFIDENTIAL 도장
      id: "role",
      title: "내 배역",
      body: (
        <>
          <div className={styles.roleTop}>
          <dl className={styles.fields}>
            <dt>배역</dt>
            <dd className={styles.roleName}>{me?.role.name}</dd>
            <dt>기본 설정</dt>
            <dd>{me?.role.profile}</dd>
            {you.keywords.length > 0 && (
              <>
                <dt>키워드</dt>
                <dd>{you.keywords.join(" · ")}</dd>
              </>
            )}
          </dl>
          {/* 사원증: 글 옆 오른쪽 위, 누르면 크게 (지도와 같은 겹친 창) */}
          <button type="button" className={styles.badgeBtn} aria-label="사원증 크게 보기" onClick={() => onZoom("badge")}>
            <RoleBadge v={v} />
          </button>
          </div>
          {you.secret && (
            <section className={styles.secret} aria-label="비밀">
              <div className={styles.secretHead}>
                <span className={styles.secretLabel}>비밀 · 나만 보여요</span>
                <span className={styles.stamp} aria-hidden="true">
                  CONFIDENTIAL
                </span>
              </div>
              <p className={styles.typed}>{you.secret}</p>
            </section>
          )}
        </>
      ),
    },
  ];
  if (you.goals.length > 0) {
    pages.push({
      id: "goals",
      title: "개인 목표",
      body: (
        <ul className={styles.goals}>
          {you.goals.map((g) => (
            <li key={g.id} data-done={g.done || undefined}>
              <span className={styles.box} aria-hidden="true">
                {g.done && <Check size={14} strokeWidth={3} />}
              </span>
              <span>
                {g.text}
                {g.done && <span className={styles.doneTag}>달성</span>}
              </span>
            </li>
          ))}
        </ul>
      ),
    });
  }
  if (you.talk.length > 0 || you.ask.length > 0) {
    pages.push({
      id: "help",
      title: "연기 도우미",
      body: <RoleHelp talk={you.talk} ask={you.ask} />,
    });
  }
  if (you.case) {
    pages.push({
      id: "case",
      title: "이번 사건",
      stamp: you.culprit ? "범인" : "공범",
      body: (
        <>
          <p className={styles.culprit}>
            {you.culprit ? "당신이 범인이에요" : "당신은 공범이에요"}
          </p>
          <dl className={styles.fields}>
            <dt>동기</dt>
            <dd>{you.case.motive}</dd>
            {/* 동기와 수법 사이 (사용자 2026-10-23 "배역 설명에 동기랑 수법 사이에 범행도구 넣어") */}
            <dt>범행 도구</dt>
            <dd>{you.case.weapon}</dd>
            <dt>수법</dt>
            <dd>{you.case.method}</dd>
            {you.case.timeline.length > 0 && (
              <>
                <dt>그날 밤</dt>
                <dd>
                  <ol className={styles.timeline}>
                    {you.case.timeline.map((t) => (
                      <li key={t}>{t}</li>
                    ))}
                  </ol>
                </dd>
              </>
            )}
            {you.hid.length > 0 && (
              <>
                <dt>숨긴 단서</dt>
                <dd>{you.hid.map((h) => h.text).join(", ")}</dd>
              </>
            )}
          </dl>
          <RoleHelp talk={[]} ask={[]} cover={you.case.cover} />
        </>
      ),
    });
  }
  return pages;
}

/**
 * 조사 기록 탭: 라운드마다 간 곳 · 거기서 본 사람 (한 장). 사건 개요 아래에 있던 것을 따로 뺐다
 * (사용자 2026-10-23 "내가 간 곳 · 거기서 본 사람 … [단서] 오른쪽에 조사 기록으로 따로 볼 수 있게 해")
 */
function logPagesOf(v: MysteryView): Page[] {
  const you = v.you!;
  const nameOf = (id: string) => v.players.find((p) => p.id === id)?.name ?? "";
  const placeOf = (id: string) => v.story.map.locations.find((l) => l.id === id)?.name ?? "";
  return [
    {
      id: "log",
      title: "조사 기록",
      body:
        you.seen.length === 0 ? (
          <p className={styles.typed}>아직 조사 기록이 없어요.</p>
        ) : (
          <ol className={styles.log}>
            {you.seen.map((x) => (
              <li key={x.round}>
                <span className={styles.logRound}>{x.round}라운드</span>
                <span className={styles.logPlace}>{placeOf(x.locationId)}</span>
                <span>{x.with.length ? x.with.map((id) => nameOf(id)).join(", ") : "아무도 없었어요"}</span>
              </li>
            ))}
          </ol>
        ),
    },
  ];
}

/** 단서 탭: 내가 찾은 단서 한 장에 하나. 없으면 "아직 찾은 단서가 없어요." 한 장 */
function cluePagesOf(v: MysteryView, onReveal: (clueId: string) => void): Page[] {
  const you = v.you!;
  const placeOf = (id: string) => v.story.map.locations.find((l) => l.id === id)?.name ?? "";
  // 공개는 지금처럼 토론·지목 때만
  const canReveal = v.phase === "discuss" || v.phase === "accuse";
  const pages: Page[] = [];
  if (you.clues.length === 0) {
    pages.push({
      id: "clue-none",
      title: "단서",
      body: <p className={styles.typed}>아직 찾은 단서가 없어요.</p>,
    });
  }
  you.clues.forEach((c, i) => {
    pages.push({
      id: `clue-${c.id}`,
      title: `단서 ${i + 1}`,
      ...(c.revealed ? { stamp: "공개됨" } : {}),
      body: (
        <>
          <p className={styles.note}>
            {c.round}라운드 · {placeOf(c.locationId)}
          </p>
          <p className={`${styles.typed} ${styles.clue}`}>{c.text}</p>
          {!c.revealed && canReveal && (
            <div className={styles.revealRow}>
              <button
                type="button"
                className={`${ui.button} ${styles.reveal}`}
                aria-label={`${c.text} 공개`}
                onClick={() => onReveal(c.id)}
              >
                공개
              </button>
              <span className={styles.note}>
                모두가 볼 수 있게 공개된 단서에 올려요.
              </span>
            </div>
          )}
        </>
      ),
    });
  });
  return pages;
}

type Tab = "file" | "clues" | "log";
const TABS: { id: Tab; label: string }[] = [
  { id: "file", label: "사건 파일" },
  { id: "clues", label: "단서" },
  { id: "log", label: "조사 기록" },
];

/**
 * 사건 파일: 게임 화면 오른쪽 "내 배역"·"내 단서" 칸을 빼서, 참가자 줄 오른쪽 작은 버튼으로 여는 서류철로 옮겼다.
 * 서류철 위 탭 두 개(사건 파일 / 단서), 탭마다 보던 장을 따로 기억한다. 장은 서류철 양옆 ‹ › 나 ←/→ 로 넘긴다
 * (사용자 2026-10-23 "사건 파일 옆에 단서 넣고", "종이 넘김 버튼은 밖에 왼쪽 오른쪽 있게 해").
 * 사건 개요 장의 지도를 누르면 지도만 크게 띄운다. 그 창 밖을 누르면 확대만 닫히고, 한 번 더 누르면 사건 파일이 닫힌다.
 */
export function CaseFile({ v, open, onClose, onReveal }: { v: FileView; open: boolean; onClose: () => void; onReveal: (clueId: string) => void }) {
  const [tab, setTab] = useState<Tab>("file");
  const [at, setAt] = useState<Record<Tab, number>>({ file: 0, clues: 0, log: 0 });
  const [dir, setDir] = useState(0);
  const [zoom, setZoom] = useState<Zoom>(null);
  const prevRef = useRef<HTMLButtonElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);
  const tabRefs = useRef<Record<Tab, HTMLButtonElement | null>>({ file: null, clues: null, log: null });
  const pages = !v.you ? [] : tab === "file" ? pagesOf(v, setZoom) : tab === "clues" ? cluePagesOf(v, onReveal) : logPagesOf(v);
  const count = pages.length;
  const i = Math.min(at[tab], Math.max(count - 1, 0));
  const flip = (d: -1 | 1) => {
    const next = i + d;
    if (next < 0 || next >= count) return;
    setAt((cur) => ({ ...cur, [tab]: next }));
    setDir(d);
    // 끝 장에 닿아 누른 버튼이 꺼지면 반대쪽 버튼으로 포커스를 옮긴다
    if (next === 0) nextRef.current?.focus();
    if (next === count - 1) prevRef.current?.focus();
  };
  const pick = (t: Tab) => {
    setTab(t);
    setDir(0);
    tabRefs.current[t]?.focus();
  };
  // ←/→: 탭에 포커스가 있으면 탭을 바꾸고, 아니면 장을 넘긴다. 끝 장에서 버튼이 꺼지면 포커스가 창 밖으로 빠질 수 있어 문서 전체에서 듣는다.
  // 지도를 크게 본 동안은 뒤의 장을 넘기지 않는다
  useEffect(() => {
    if (!open || zoom) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      e.preventDefault();
      const d = e.key === "ArrowLeft" ? -1 : 1;
      if ((document.activeElement as HTMLElement | null)?.getAttribute("role") === "tab") {
        const k = TABS.findIndex((t) => t.id === tab) + d;
        if (k >= 0 && k < TABS.length) pick(TABS[k]!.id);
        return;
      }
      setDir(d);
      setAt((cur) => {
        const next = Math.min(cur[tab], count - 1) + d;
        return next < 0 || next >= count ? cur : { ...cur, [tab]: next };
      });
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, zoom, tab, count]);
  if (!v.you) return null;
  const page = pages[i]!;
  const last = v.you.move ?? v.you.seen.at(-1)?.locationId ?? null;
  return (
    <Dialog bare open={open} onClose={onClose} title="사건 파일">
      <div className={styles.stage}>
        <button
          ref={prevRef}
          type="button"
          className={`${ui.button} ${styles.flip} ${styles.flipPrev}`}
          aria-label="이전 장"
          disabled={i === 0}
          onClick={() => flip(-1)}
        >
          <ChevronLeft size={20} aria-hidden="true" />
        </button>
        <div className={styles.folder}>
          {/* 서류철 탭: 고른 탭은 서류철에 붙고, 다른 탭은 살짝 뒤에 */}
          <div className={styles.tabs} role="tablist" aria-label="사건 파일 탭">
            {TABS.map((t) => (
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
                onClick={() => pick(t.id)}
              >
                {t.label}
                {t.id === "clues" && <span className={styles.tabCount}>{v.you!.clues.length}</span>}
              </button>
            ))}
          </div>
          <div id="casefile-panel" role="tabpanel" aria-labelledby={`casefile-tab-${tab}`} className={styles.sheetWrap}>
            {/* 클립은 종이 밖으로 걸쳐 있어서, 안에서 스크롤되는 종이와 따로 둔다 */}
            <span className={styles.clip} aria-hidden="true" />
            {/* key 를 바꿔 장을 넘길 때마다 종이가 미끄러져 들어오는 움직임을 다시 튼다 */}
            <article key={`${tab}-${page.id}`} className={styles.sheet} data-dir={dir > 0 ? "next" : dir < 0 ? "prev" : undefined} aria-labelledby="casefile-page">
              <header className={styles.sheetHead} aria-hidden="true">
                <span>{tab === "file" ? "CASE FILE" : tab === "clues" ? "EVIDENCE" : "FIELD LOG"}</span>
                <span>No. {String(i + 1).padStart(2, "0")}</span>
              </header>
              <div className={styles.titleRow}>
                <h3 id="casefile-page" className={styles.pageTitle}>
                  {page.title}
                </h3>
                {page.stamp && (
                  <span className={styles.stamp} aria-hidden="true">
                    {page.stamp}
                  </span>
                )}
              </div>
              {page.body}
            </article>
          </div>
          {/* 아래 [닫기]는 없앴다 (사용자 2026-10-23 "사건 파일 밑에 닫기 버튼 없애"). 바깥 누르기·Esc 로 닫힌다.
              쪽수 "n / 전체"도 없앴다 (사용자 2026-10-23 "사건 파일 아래에 쪽수 표시 없애"). 넘기기 ‹ ›·탭은 그대로 */}
        </div>
        <button
          ref={nextRef}
          type="button"
          className={`${ui.button} ${styles.flip} ${styles.flipNext}`}
          aria-label="다음 장"
          disabled={i === count - 1}
          data-autofocus
          onClick={() => flip(1)}
        >
          <ChevronRight size={20} aria-hidden="true" />
        </button>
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
      {/* 크게 본 사원증: 지도와 같은 겹친 창 */}
      <Dialog dismissible open={zoom === "badge"} onClose={() => setZoom(null)} title="사원증">
        <div className={styles.badgeZoom}>
          <RoleBadge v={v} large />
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
