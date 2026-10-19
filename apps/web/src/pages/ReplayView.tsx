import { ChevronDown } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { AiBadge } from "../components/AiBadge";
import { PageShell } from "../components/PageShell";
import ui from "../components/ui.module.css";
import { teamOf } from "@mafia/engine";
import { RESULT_LABEL, ROLE_LABEL, themeLabel } from "../lib/gameText";
import {
  DISCUSSION_LINE,
  FINAL_VOTE_LINE,
  FREE_TALK_LINE,
  NIGHT_LINE,
  NO_NOMINEE_LINE,
  VOTE_LINE,
  endLine,
  executionLine,
  finalVoteLine,
  lastWordsLine,
  morningLine,
} from "../lib/narration";
import { useProfile } from "../lib/ProfileContext";
import { hasValidProfile } from "../lib/profile";
import {
  OUTCOME_LABEL,
  caseNo,
  fetchReplay,
  shortDate,
  teamResultLabel,
  type Replay,
  type ReplayPlayer,
} from "../lib/replays";
import styles from "./ReplayView.module.css";

type Load = { kind: "loading" } | { kind: "error" } | { kind: "missing" } | { kind: "ready"; replay: Replay };

type LineKind = "heading" | "mod" | "night" | "chat" | "mafia" | "dead" | "vote" | "ballots";
interface Item {
  key: string;
  kind: LineKind;
  day: number;
  text: string;
  /** chat·mafia·dead 의 말한 사람 */
  from?: string;
  /** 이 줄에 얽힌 사람들. 이름을 눌러 강조할 때 쓴다 */
  who: string[];
  /** 그날의 첫 제목이면 날짜 이동이 여기로 온다 */
  anchor?: boolean;
}

const mod = (key: string, day: number, text: string): Item => ({ key, kind: "mod", day, text, who: [] });

/** 기록(log)을 화면에 그릴 줄로 바꾼다. 사회자 문장은 게임 중 내레이션과 같은 문장을 쓴다. */
function buildItems(r: Replay): Item[] {
  const name = (id: string | null) => r.players.find((p) => p.id === id)?.name ?? "누군가";
  const items: Item[] = [];
  const seenDay = new Set<number>();
  let lastKilled: string | null = null;
  let lastNominee: string | null = null;
  r.log.forEach((e, i) => {
    const k = `${i}`;
    switch (e.kind) {
      case "phase": {
        const label =
          e.phase === "night" ? `${e.day}일째 밤`
          : e.phase === "morning" ? `${e.day}일째 아침`
          : e.phase === "free_talk" ? `${e.day}일째 자유발언`
          : e.phase === "discussion" ? `${e.day}일째 낮 토론`
          : e.phase === "vote" ? `${e.day}일째 투표`
          : e.phase === "last_words" ? `${e.day}일째 최후의 발언`
          : e.phase === "final_vote" ? `${e.day}일째 찬반 투표`
          : e.phase === "ended" ? `${e.day}일째 · ${teamResultLabel(r.result)}`
          : null;
        if (!label) break;
        items.push({ key: `${k}h`, kind: "heading", day: e.day, text: label, who: [], anchor: !seenDay.has(e.day) });
        seenDay.add(e.day);
        const line =
          e.phase === "night" ? NIGHT_LINE
          : e.phase === "morning" ? morningLine(lastKilled ? name(lastKilled) : null)
          : e.phase === "free_talk" ? FREE_TALK_LINE
          : e.phase === "discussion" ? DISCUSSION_LINE
          : e.phase === "vote" ? VOTE_LINE
          : e.phase === "last_words" ? (lastNominee ? lastWordsLine(name(lastNominee)) : null)
          : e.phase === "final_vote" ? FINAL_VOTE_LINE
          : e.phase === "ended" ? endLine(r.result)
          : null;
        if (line) items.push(mod(`${k}m`, e.day, line));
        break;
      }
      case "night": {
        lastKilled = e.killed;
        const parts = [
          e.mafia && `마피아 → ${name(e.mafia)}`,
          e.doctor && `의사 → ${name(e.doctor)}`,
          e.police && `경찰 → ${name(e.police)}`,
        ].filter(Boolean);
        const actors = r.players
          .filter((p) => (p.role === "mafia" && e.mafia) || (p.role === "doctor" && e.doctor) || (p.role === "police" && e.police))
          .map((p) => p.id);
        const who = [...actors, e.mafia, e.doctor, e.police, e.killed].filter((x): x is string => !!x);
        items.push({ key: k, kind: "night", day: e.day, text: parts.length ? parts.join(" · ") : "아무도 움직이지 않았습니다", who });
        break;
      }
      case "chat":
      case "mafia":
      case "dead":
        items.push({ key: k, kind: e.kind, day: e.day, text: e.text, from: e.from, who: [e.from] });
        break;
      case "vote": {
        const tally: Record<string, number> = {};
        for (const t of Object.values(e.votes)) if (t) tally[t] = (tally[t] ?? 0) + 1;
        const ranked = Object.entries(tally).sort((a, b) => b[1] - a[1]);
        // 클래식(nominee 있음)은 지목, 베이직과 옛 기록은 바로 처형
        const nominating = e.nominee !== undefined;
        const picked = nominating ? e.nominee : e.executed;
        const shown = picked ? ranked.filter(([id]) => id === picked) : ranked;
        const verdict = nominating ? (picked ? "지목" : "지목 없음") : picked ? "처형" : "무효";
        const text = shown.length
          ? `${shown.map(([id, n]) => `${name(id)} ${n}표`).join(", ")} → ${verdict}`
          : `득표 없음 → ${nominating ? "지목 없음" : "무효"}`;
        const who = [...Object.keys(e.votes), ...Object.values(e.votes), picked].filter((x): x is string => !!x);
        const ballots = Object.entries(e.votes).map(([voter, t]) => `${name(voter)} → ${t ? name(t) : "기권"}`);
        items.push({ key: k, kind: "vote", day: e.day, text, who });
        if (ballots.length) items.push({ key: `${k}b`, kind: "ballots", day: e.day, text: ballots.join(" · "), who });
        lastNominee = nominating ? (e.nominee ?? null) : null;
        if (!nominating) {
          // 베이직은 처형된 사람의 직업을 바로 밝힌다
          const role = r.mode === "basic" && e.executed ? r.players.find((p) => p.id === e.executed)?.role : undefined;
          items.push(mod(`${k}m`, e.day, executionLine(e.executed ? name(e.executed) : null, role ? ROLE_LABEL[role] : undefined)));
        } else if (!e.nominee) {
          items.push(mod(`${k}m`, e.day, NO_NOMINEE_LINE));
        }
        break;
      }
      case "final_vote": {
        const text = `찬성 ${e.approve} · 반대 ${e.reject} → ${e.executed ? "처형" : "살림"}`;
        const who = [...Object.keys(e.votes), e.nominee].filter((x): x is string => !!x);
        const ballots = Object.entries(e.votes).map(([voter, yes]) => `${name(voter)} → ${yes ? "찬성" : "반대"}`);
        items.push({ key: k, kind: "vote", day: e.day, text, who });
        if (ballots.length) items.push({ key: `${k}b`, kind: "ballots", day: e.day, text: ballots.join(" · "), who });
        items.push(mod(`${k}m`, e.day, finalVoteLine(e.approve, e.reject, name(e.nominee), e.executed ? name(e.executed) : null)));
        break;
      }
      case "end":
        break;
    }
  });
  return items;
}

const TAG: Partial<Record<LineKind, string>> = { mod: "사회자", night: "밤", mafia: "마피아", dead: "죽은 사람", vote: "투표", ballots: "표" };

function deathText(p: ReplayPlayer): string | null {
  if (p.diedDay === null || !p.death) return null;
  return `${p.death === "executed" ? "처형" : "사망"} ${p.diedDay}일`;
}

/** REPLAY_VIEW_01. 끝난 판을 읽기 전용으로 다시 본다. 모든 직업과 비공개 채널이 열려 있다. */
export function ReplayView() {
  const { id: idParam } = useParams();
  const { profile } = useProfile();
  const profileId = hasValidProfile(profile) ? profile.id : null;
  const id = /^[1-9]\d{0,14}$/.test(idParam ?? "") ? Number(idParam) : null;
  const [load, setLoad] = useState<Load>({ kind: "loading" });
  const [focus, setFocus] = useState<string | null>(null);
  const [show, setShow] = useState({ night: true, mafia: true, dead: true });
  const [rosterOpen, setRosterOpen] = useState(false);
  const [day, setDay] = useState(1);
  // 첫 탭 = 사건 번호(누가 이겼는지·참여자), 둘째 탭 = 사건 기록 (사용자 2026-10-20)
  const [tab, setTab] = useState<"summary" | "log">("summary");
  const req = useRef(0);

  const fetchIt = useCallback(() => {
    if (id === null || !profileId) {
      setLoad({ kind: "missing" });
      return;
    }
    const n = ++req.current;
    setLoad({ kind: "loading" });
    fetchReplay(id, profileId)
      .then((replay) => n === req.current && setLoad(replay ? { kind: "ready", replay } : { kind: "missing" }))
      .catch(() => n === req.current && setLoad({ kind: "error" }));
  }, [id, profileId]);

  useEffect(() => {
    fetchIt();
    return () => {
      req.current++;
    };
  }, [fetchIt]);

  const replay = load.kind === "ready" ? load.replay : null;
  const items = useMemo(() => (replay ? buildItems(replay) : []), [replay]);

  // 날짜는 이어서 보지 않고 하루씩 따로 본다 (사용자 2026-10-20)
  const goDay = (d: number) => setDay(d);

  return (
    <PageShell title="사건 일지" back={{ to: "/replays", label: "사건 일지" }} width="wide">
      {load.kind === "loading" && <p className={styles.state} role="status">사건 일지를 펼치는 중…</p>}
      {load.kind === "error" && (
        <div className={styles.state} role="alert">
          <p>사건 일지를 불러오지 못했어요. 잠시 뒤 다시 시도해 주세요.</p>
          <div className={styles.stateActions}>
            <button type="button" className={ui.button} onClick={fetchIt}>다시 시도</button>
            <Link to="/replays" className={ui.button}>목록으로</Link>
          </div>
        </div>
      )}
      {load.kind === "missing" && (
        <div className={styles.state}>
          <p>볼 수 없는 사건이에요.</p>
          <div className={styles.stateActions}>
            <Link to="/replays" className={ui.button}>목록으로</Link>
          </div>
        </div>
      )}
      {replay && (
        <section className={styles.sheet} aria-label={`CASE ${caseNo(replay)}`}>
          <div
            className={styles.tabs}
            role="tablist"
            aria-label="사건 일지 보기"
            onKeyDown={(e) => {
              if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
              e.preventDefault();
              const next = tab === "summary" ? "log" : "summary";
              setTab(next);
              document.getElementById(`replay-tab-${next}`)?.focus();
            }}
          >
            {([["summary", `CASE No.${caseNo(replay)}`], ["log", "사건 기록"]] as const).map(([k, label]) => (
              <button
                key={k}
                id={`replay-tab-${k}`}
                type="button"
                role="tab"
                className={styles.tab}
                aria-selected={tab === k}
                aria-controls="replay-panel"
                tabIndex={tab === k ? 0 : -1}
                onClick={() => setTab(k)}
              >
                {label}
              </button>
            ))}
          </div>
          <p className={styles.summary}>
            {shortDate(replay.endedAt)} · {themeLabel(replay.theme)} · {replay.players.length}명 · {replay.days}일째 ·{" "}
            {teamResultLabel(replay.result)} · 나: {OUTCOME_LABEL[replay.myOutcome]}
          </p>

          <div id="replay-panel" role="tabpanel" aria-labelledby={`replay-tab-${tab}`}>
          {tab === "summary" ? (
            <div className={`${styles.paper} ${styles.overview}`}>
              <h2 className={styles.result} data-result={replay.result}>{RESULT_LABEL[replay.result]}</h2>
              <table className={styles.people}>
                <thead>
                  <tr>
                    <th scope="col">이름</th>
                    <th scope="col">직업</th>
                    <th scope="col">상태</th>
                  </tr>
                </thead>
                <tbody>
                  {replay.players.map((p) => (
                    <tr key={p.id} data-team={teamOf(p.role)}>
                      <th scope="row">
                        {p.isAI && <><AiBadge />{" "}</>}
                        {p.name}
                        {p.id === replay.me && <span className={styles.me}> (나)</span>}
                      </th>
                      <td>{ROLE_LABEL[p.role]}</td>
                      <td>{deathText(p) ?? "생존"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
          <div className={`${styles.paper} ${styles.body}`}>
            <button
              type="button"
              className={`${ui.button} ${styles.rosterToggle}`}
              aria-expanded={rosterOpen}
              aria-controls="replay-side"
              onClick={() => setRosterOpen((o) => !o)}
            >
              관련 인물 {replay.players.length}명 <ChevronDown size={16} aria-hidden="true" />
            </button>

            <aside id="replay-side" className={`${styles.side} ${rosterOpen ? styles.sideOpen : ""}`}>
              <h2 className={styles.h2}>관련 인물</h2>
              <ul className={styles.roster}>
                {replay.players.map((p) => {
                  const death = deathText(p);
                  return (
                    <li key={p.id} className={styles.person}>
                      {p.isAI && <AiBadge />}
                      <button
                        type="button"
                        className={styles.nameBtn}
                        aria-pressed={focus === p.id}
                        onClick={() => setFocus(focus === p.id ? null : p.id)}
                      >
                        {p.name}
                      </button>
                      {p.id === replay.me && <span className={styles.me}>(나)</span>}
                      <span className={styles.role}>{ROLE_LABEL[p.role]}</span>
                      {death && <span className={styles.death}>{death}</span>}
                    </li>
                  );
                })}
              </ul>

              <fieldset className={styles.options}>
                <legend className={styles.h2}>보기</legend>
                {([["night", "밤 행동"], ["mafia", "마피아 채널"], ["dead", "죽은 사람 채널"]] as const).map(([k, label]) => (
                  <label key={k} className={ui.check}>
                    <input type="checkbox" checked={show[k]} onChange={(e) => setShow({ ...show, [k]: e.target.checked })} />
                    {label}
                  </label>
                ))}
              </fieldset>
            </aside>

            <div className={styles.main}>
              <nav className={styles.days} aria-label="날짜 이동">
                {Array.from({ length: replay.days }, (_, i) => i + 1).map((d) => (
                  <button
                    key={d}
                    type="button"
                    className={`${ui.button} ${styles.day}`}
                    aria-current={day === d ? "true" : undefined}
                    onClick={() => goDay(d)}
                  >
                    {d}일
                  </button>
                ))}
              </nav>

              <div className={styles.log}>
                {items.filter((it) => it.day === day).map((it) => {
                  if (it.kind === "night" && !show.night) return null;
                  if (it.kind === "mafia" && !show.mafia) return null;
                  if (it.kind === "dead" && !show.dead) return null;
                  if (it.kind === "heading") {
                    return (
                      <h3 key={it.key} className={styles.heading} data-day-anchor={it.anchor ? it.day : undefined}>
                        {it.text}
                      </h3>
                    );
                  }
                  const dim = focus !== null && !it.who.includes(focus);
                  const speaker = it.from ? replay.players.find((p) => p.id === it.from) : undefined;
                  return (
                    <p key={it.key} className={`${styles.line} ${styles[it.kind]}`} data-dim={dim || undefined}>
                      {TAG[it.kind] && <span className={styles.tag}>{TAG[it.kind]}</span>}
                      {speaker && (
                        <>
                          {speaker.isAI && <><AiBadge />{" "}</>}
                          <strong>{speaker.name}</strong>
                          {": "}
                        </>
                      )}
                      <span>{it.text}</span>
                    </p>
                  );
                })}
              </div>
            </div>
          </div>
          )}
          </div>
        </section>
      )}
    </PageShell>
  );
}
