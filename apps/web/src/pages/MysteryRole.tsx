import type { MysteryView } from "@mafia/engine";
import { useEffect, useRef, useState } from "react";
import { ErrorLine } from "../components/ErrorLine";
import { MysteryRules } from "../components/MysteryRules";
import { RoleHelp } from "../components/RoleHelp";
import { LeaveButton } from "../components/LeaveButton";
import { PageShell } from "../components/PageShell";
import { NONE, PersonaPicker } from "../components/PersonaPicker";
import { SpectatorLeave } from "../components/SpectatorLeave";
import ui from "../components/ui.module.css";
import { loadCharacter, saveCharacter, type Choice } from "../lib/characterChoice";
import { formatTime } from "../lib/gameText";
import { useProfile } from "../lib/ProfileContext";
import { useRoom } from "../lib/RoomContext";
import { useCountdown } from "../lib/useCountdown";
import roleStyles from "./GameRole.module.css";
import styles from "./MysteryRole.module.css";

/**
 * MM_ROLE_01 배역 확인·페르소나 선택 (대본 읽기 단계). 마피아 GAME_ROLE_01 과 같은 틀
 * (사용자 2026-10-20 "게임 시작하면 배역 설정 보여주고 페르소나 결정할 수 있게").
 * 마피아와 달리 고른 페르소나의 이름·사진은 [준비 완료] 때 서버로 보내 모두에게 보인다.
 * 두 단계로 나눈다: 1 배역 확인 → [다음] → 2 페르소나 선택 (사용자 2026-10-23
 * "배역 선택하고 오른쪽 아래에 다음 버튼 누르면 페르소나 선택할 수 있게 단계를 나누고").
 */
export function MysteryRole({ v, spectator }: { v: MysteryView; spectator: boolean }) {
  const { state } = useRoom();
  const remaining = useCountdown(state.deadline, state.clockOffset);
  return (
    <PageShell
      title={`게임 준비 · ${v.story.title}`}
      action={
        <div className={roleStyles.head}>
          <span className={roleStyles.timer} aria-label="남은 시간">
            {remaining === null ? "" : `남은 시간 ${formatTime(remaining)}`}
          </span>
          {spectator ? <SpectatorLeave /> : <LeaveButton />}
        </div>
      }
    >
      {spectator ? <p className={ui.hint} role="status">참가자들이 배역을 확인하는 중이에요</p> : <PlayerRole v={v} />}
    </PageShell>
  );
}

const STEPS = ["배역 확인", "페르소나 선택"] as const;

function PlayerRole({ v }: { v: MysteryView }) {
  const { state, actions } = useRoom();
  const { profile } = useProfile();
  const code = state.code ?? "";
  const characters = profile?.characters ?? [];
  const [choice, setChoice] = useState<Exclude<Choice, null>>(() => {
    const saved = loadCharacter(code);
    return saved && (saved === NONE || characters.some((c) => c.id === saved)) ? saved : NONE;
  });
  const you = v.you!;
  const me = v.players.find((p) => p.id === v.viewerId);
  const ready = v.viewerId !== null && v.ready.includes(v.viewerId);
  const humans = v.players.filter((p) => !p.isAI).length;
  const ais = v.players.length - humans;

  const pick = (c: Exclude<Choice, null>) => {
    setChoice(c);
    saveCharacter(code, c);
  };
  const confirmReady = () => {
    const persona = characters.find((c) => c.id === choice);
    // 이름·사진만 보낸다. 소개·성격은 나만 안다 (design.md "페르소나 공개")
    actions.persona(persona ? { name: persona.name, photo: persona.photo } : null);
    actions.ready();
  };

  // 이미 준비했으면(재접속 등) 준비 취소가 있는 2단계로 바로 연다
  const [step, setStep] = useState<1 | 2>(ready ? 2 : 1);
  const headRef = useRef<HTMLHeadingElement>(null);
  const moved = useRef(false);
  useEffect(() => {
    // 단계를 바꾼 뒤에만 단계 제목으로 포커스를 옮긴다(화면도 거기로 올라간다). 처음 열 때는 그대로
    if (!moved.current) return;
    headRef.current?.focus();
  }, [step]);
  const go = (n: 1 | 2) => {
    moved.current = true;
    setStep(n);
  };

  return (
    <div className={roleStyles.page}>
      {/* 단계 표시(① 배역 확인 —— ② 페르소나 선택)는 없앴다 (사용자 2026-10-23 "배역확인 페르소나 선택 지워"). 화면 읽기용 단계 제목만 */}
      <h2 ref={headRef} tabIndex={-1} className="sr-only">{`${step}단계 ${STEPS[step - 1]}`}</h2>

      {step === 1 ? (
        <>
          <section className={styles.intro} aria-labelledby="mm-intro">
            <h2 id="mm-intro" className={roleStyles.cardLabel}>사건 개요</h2>
            <p>{v.story.intro}</p>
            {/* 처음 하는 사람을 위한 규칙 (사용자 2026-10-20 "규칙 안내 넣기") */}
            <details className={styles.rules}>
              <summary>머더 미스터리는 이렇게 해요</summary>
              <div className={styles.rulesBox}>
                <MysteryRules />
              </div>
            </details>
          </section>

          <section className={`${roleStyles.card} ${styles.roleCard}`} aria-labelledby="mm-role-title">
            <p id="mm-role-title" className={roleStyles.cardLabel}>당신의 배역</p>
            <p className={roleStyles.role} data-testid="role-name">{me?.role.name}</p>
            <p className={roleStyles.desc}>{me?.role.profile}</p>
            {you.keywords.length > 0 && <p className={styles.keywords}>{you.keywords.join(" · ")}</p>}
            <dl className={styles.facts}>
              <dt>비밀 · 나만 보여요</dt>
              <dd>{you.secret}</dd>
              {you.goals.length > 0 && (
                <>
                  <dt>개인 목표</dt>
                  <dd>
                    <ul>
                      {you.goals.map((g) => <li key={g.id}>{g.text}</li>)}
                    </ul>
                  </dd>
                </>
              )}
            </dl>
            <RoleHelp talk={you.talk} ask={you.ask} />
            {you.case && (
              <div className={styles.culprit}>
                <p className={styles.culpritTitle}>{you.culprit ? "당신이 범인이에요" : "당신은 공범이에요"}</p>
                <dl className={styles.facts}>
                  <dt>동기</dt>
                  <dd>{you.case.motive}</dd>
                  {/* 동기와 수법 사이 (사용자 2026-10-23 "배역 설명에 동기랑 수법 사이에 범행도구 넣어") */}
                  <dt>범행 도구</dt>
                  <dd>{you.case.weapon}</dd>
                  <dt>수법</dt>
                  <dd>{you.case.method}</dd>
                  <dt>그날 밤</dt>
                  <dd>
                    <ol>
                      {you.case.timeline.map((t) => <li key={t}>{t}</li>)}
                    </ol>
                  </dd>
                </dl>
                <RoleHelp talk={[]} ask={[]} cover={you.case.cover} />
              </div>
            )}
          </section>

          <div className={styles.stepNav}>
            <button type="button" className={`${ui.button} ${ui.primary} ${styles.next}`} onClick={() => go(2)}>
              다음
            </button>
          </div>
        </>
      ) : (
        <>
          <PersonaPicker note="(이름·사진은 모두에게 보임)" choice={choice} onPick={pick} disabled={ready} />

          <div className={roleStyles.readyRow}>
            <ErrorLine error={state.lastError} />
            {ready ? (
              <button type="button" className={`${ui.button} ${roleStyles.readyBtn}`} onClick={actions.unready}>
                준비 취소
              </button>
            ) : (
              <button type="button" className={`${ui.button} ${ui.primary} ${roleStyles.readyBtn}`} onClick={confirmReady}>
                준비 완료
              </button>
            )}
            <p className={ui.hint}>
              {ready ? "다른 사람들을 기다리는 중이에요. 모두 준비하기 전까지는 취소할 수 있어요. " : ""}
              {ais > 0 ? `AI ${ais}명은 곧 준비해요. ` : ""}사람 {humans}명이 모두 준비하면 오프닝이 시작돼요.
            </p>
          </div>

          {/* 준비한 뒤에도 배역은 다시 읽을 수 있다 */}
          <div className={styles.stepNav} data-start>
            {/* [다음]과 같은 크기 (사용자 2026-10-23) */}
            <button type="button" className={`${ui.button} ${styles.next}`} onClick={() => go(1)}>
              이전
            </button>
          </div>
        </>
      )}
    </div>
  );
}
