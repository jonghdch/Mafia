import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { PageShell } from "../components/PageShell";
import ui from "../components/ui.module.css";
import { ROLE_LABEL, themeLabel } from "../lib/gameText";
import { useProfile } from "../lib/ProfileContext";
import { hasValidProfile } from "../lib/profile";
import { caseNo, fetchReplays, longDate, resultLine, shortDate, type ReplaySummary } from "../lib/replays";
import styles from "./ReplayList.module.css";

/** 전체 / 일반(마피아) / 스토리(머더 미스터리 등). 승리·패배 거르기는 없앴다 (사용자 2026-10-22) */
type Filter = "all" | "mafia" | "story";
const FILTERS: { id: Filter; label: string }[] = [
  { id: "all", label: "전체" },
  { id: "mafia", label: "일반" },
  { id: "story", label: "스토리" },
];
const FILTER_KEY = "mafia.replayFilter";

/** 사건 일지를 보고 돌아와도 거르기를 유지한다. 저장소를 못 쓰면 전체로 시작. */
function loadFilter(): Filter {
  try {
    const v = window.sessionStorage.getItem(FILTER_KEY);
    return v === "mafia" || v === "story" ? v : "all";
  } catch {
    return "all";
  }
}

type Load = { kind: "loading" } | { kind: "error" } | { kind: "ready"; items: ReplaySummary[]; more: boolean };

/** REPLAY_LIST_01. 이 브라우저의 프로필로 참여한 게임만 사건 파일로 보인다. */
export function ReplayList() {
  const { profile } = useProfile();
  const valid = hasValidProfile(profile);
  const profileId = valid ? profile.id : null;
  const [filter, setFilter] = useState<Filter>(loadFilter);
  const [load, setLoad] = useState<Load>({ kind: "loading" });
  const [moreBusy, setMoreBusy] = useState(false);
  const [moreFailed, setMoreFailed] = useState(false);
  const req = useRef(0); // 늦게 온 응답이 새 거르기를 덮지 않게

  const fetchFirst = useCallback(() => {
    if (!profileId) return;
    const n = ++req.current;
    setLoad({ kind: "loading" });
    fetchReplays(profileId, { kind: filter === "all" ? undefined : filter })
      .then((r) => n === req.current && setLoad({ kind: "ready", ...r }))
      .catch(() => n === req.current && setLoad({ kind: "error" }));
  }, [profileId, filter]);

  useEffect(() => {
    fetchFirst();
    return () => {
      req.current++;
    };
  }, [fetchFirst]);

  const pick = (f: Filter) => {
    setFilter(f);
    setMoreFailed(false);
    try {
      window.sessionStorage.setItem(FILTER_KEY, f);
    } catch {
      /* 거르기를 기억하지 못할 뿐이다 */
    }
  };

  const loadMore = () => {
    if (load.kind !== "ready" || !profileId || moreBusy) return;
    const n = req.current;
    const last = load.items[load.items.length - 1];
    setMoreBusy(true);
    setMoreFailed(false);
    fetchReplays(profileId, { kind: filter === "all" ? undefined : filter, before: last?.id })
      .then((r) => {
        if (n !== req.current) return;
        setLoad({ kind: "ready", items: [...load.items, ...r.items], more: r.more });
      })
      .catch(() => n === req.current && setMoreFailed(true))
      .finally(() => setMoreBusy(false));
  };

  return (
    <PageShell title="사건 일지" back={{ to: "/", label: "홈" }} width="wide">
      {!valid ? (
        <div className={styles.state}>
          <p>프로필을 만들면 내가 한 게임이 여기 쌓여요.</p>
          <Link to="/profile" className={`${ui.button} ${ui.primary}`}>프로필 만들기</Link>
        </div>
      ) : (
        <div className={styles.page}>
          <div className={styles.bar}>
            <h2 className={styles.heading}>CASE FILES</h2>
            <div className={styles.filters} role="group" aria-label="결과 거르기">
              {FILTERS.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  className={`${ui.button} ${styles.filter}`}
                  aria-pressed={filter === f.id}
                  onClick={() => pick(f.id)}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          {load.kind === "loading" && (
            <ul className={styles.list} aria-busy="true" aria-label="불러오는 중">
              {[0, 1, 2].map((i) => (
                <li key={i}><div className={`${styles.sheet} ${styles.skeleton}`} aria-hidden="true" /></li>
              ))}
            </ul>
          )}

          {load.kind === "error" && (
            <div className={styles.state} role="alert">
              <p>사건 일지를 불러오지 못했어요. 잠시 뒤 다시 시도해 주세요.</p>
              <button type="button" className={ui.button} onClick={fetchFirst}>다시 시도</button>
            </div>
          )}

          {load.kind === "ready" && load.items.length === 0 && (
            <div className={styles.state}>
              {filter === "all" ? (
                <>
                  <p>아직 기록된 사건이 없어요.</p>
                  <Link to="/create" className={`${ui.button} ${ui.primary}`}>방 만들기</Link>
                </>
              ) : (
                <p>{filter === "mafia" ? "일반 사건이 없어요." : "스토리 사건이 없어요."}</p>
              )}
            </div>
          )}

          {load.kind === "ready" && load.items.length > 0 && (
            <>
              <ul className={styles.list}>
                {load.items.map((r) => (
                  <li key={r.id}>
                    <Link
                      to={`/replays/${r.id}`}
                      className={styles.sheet}
                      data-outcome={r.myOutcome}
                      aria-label={`CASE ${caseNo(r)}, ${longDate(r.endedAt)}, ${themeLabel(r.theme)}, ${resultLine(r.result, r.myOutcome).replace(" · ", ", ")}`}
                    >
                      <span className={styles.tab} aria-hidden="true">CASE No.{caseNo(r)}</span>
                      {/* 왼쪽 = 결과(크게) 아래 내 직업, 오른쪽 = 날짜·마을 줄을 세로 가운데 (사용자 2026-10-20, 결과·직업 자리와 크기 바꿈 2026-10-22) */}
                      <span className={styles.row} aria-hidden="true">
                        <span className={styles.left}>
                          <span className={styles.outcome} data-outcome={r.myOutcome}>
                            {resultLine(r.result, r.myOutcome).replace(" · ", " - ")}
                          </span>
                          <span className={styles.role}>{ROLE_LABEL[r.myRole]}</span>
                        </span>
                        {/* 마을 · 인원 · 일수 | 날짜 시각 (사용자 2026-10-20) */}
                        <span className={styles.meta}>
                          {themeLabel(r.theme)} · {r.players}명 · {r.days}일째
                          <span className={styles.metaDivider} />
                          {shortDate(r.endedAt)}
                        </span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
              {moreFailed && <p className={ui.error} role="alert">더 불러오지 못했어요. 잠시 뒤 다시 눌러 주세요.</p>}
              {load.more && (
                <button type="button" className={`${ui.button} ${styles.more}`} onClick={loadMore} disabled={moreBusy}>
                  {moreBusy ? "불러오는 중…" : "더 보기"}
                </button>
              )}
            </>
          )}
        </div>
      )}
    </PageShell>
  );
}
