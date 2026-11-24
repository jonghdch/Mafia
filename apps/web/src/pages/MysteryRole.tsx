import type { MysteryView } from "@mafia/engine";
import { ErrorLine } from "../components/ErrorLine";
import { MysteryRules } from "../components/MysteryRules";
import { RoleHelp } from "../components/RoleHelp";
import { LeaveButton } from "../components/LeaveButton";
import { PageShell } from "../components/PageShell";
import { SpectatorLeave } from "../components/SpectatorLeave";
import ui from "../components/ui.module.css";
import { formatTime } from "../lib/gameText";
import { useRoom } from "../lib/RoomContext";
import { useCountdown } from "../lib/useCountdown";
import roleStyles from "./GameRole.module.css";
import styles from "./MysteryRole.module.css";

/**
 * MM_ROLE_01 배역 확인 (대본 읽기 단계). 마피아 GAME_ROLE_01 과 같은 틀
 * (사용자 2026-10-20 "게임 시작하면 배역 설정 보여주고 페르소나 결정할 수 있게").
 * 페르소나 선택 단계는 없앴다 (사용자 2026-11-17 "머더미스터리 파이프라인에 페르소나 선택 없애자").
 * 페르소나를 보내지 않으므로 서버가 판 시작 때 비운 그대로 모두 닉네임·프로필 사진으로 보인다.
 */
export function MysteryRole({ v, spectator }: { v: MysteryView; spectator: boolean }) {
  const { state } = useRoom();
  const remaining = useCountdown(state.deadline, state.clockOffset);
  return (
    <PageShell
      title={`게임 준비 · ${v.story.title}`}
      center={
        <span className={roleStyles.timer} aria-label="남은 시간">
          {remaining === null ? "" : `남은 시간 ${formatTime(remaining)}`}
        </span>
      }
      action={spectator ? <SpectatorLeave /> : <LeaveButton />}
    >
      {spectator ? <p className={ui.hint} role="status">참가자들이 배역을 확인하는 중이에요</p> : <PlayerRole v={v} />}
    </PageShell>
  );
}

function PlayerRole({ v }: { v: MysteryView }) {
  const { state, actions } = useRoom();
  const you = v.you!;
  const me = v.players.find((p) => p.id === v.viewerId);
  const ready = v.viewerId !== null && v.ready.includes(v.viewerId);
  const humans = v.players.filter((p) => !p.isAI).length;
  const ais = v.players.length - humans;

  return (
    <div className={roleStyles.page}>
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

      <div className={styles.readyRow}>
        <ErrorLine error={state.lastError} />
        {ready ? (
          <button type="button" className={`${ui.button} ${styles.readyBtn}`} onClick={actions.unready}>
            준비 취소
          </button>
        ) : (
          <button type="button" className={`${ui.button} ${ui.primary} ${styles.readyBtn}`} onClick={actions.ready}>
            준비 완료
          </button>
        )}
        <p className={ui.hint}>
          {ready ? "다른 사람들을 기다리는 중이에요. 모두 준비하기 전까지는 취소할 수 있어요. " : ""}
          {ais > 0 ? `AI ${ais}명은 곧 준비해요. ` : ""}사람 {humans}명이 모두 준비하면 오프닝이 시작돼요.
        </p>
      </div>
    </div>
  );
}
