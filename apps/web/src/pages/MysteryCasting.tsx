import type { CastingView } from "@mafia/engine";
import { useEffect, useState } from "react";
import { ErrorLine } from "../components/ErrorLine";
import { LeaveButton } from "../components/LeaveButton";
import { PageShell } from "../components/PageShell";
import { SpectatorLeave } from "../components/SpectatorLeave";
import ui from "../components/ui.module.css";
import { formatTime } from "../lib/gameText";
import { useRoom } from "../lib/RoomContext";
import { useCountdown } from "../lib/useCountdown";
import roleStyles from "./GameRole.module.css";
import styles from "./MysteryCasting.module.css";

/**
 * MM_ROLE_01 배역 고르기 (대본 읽기 전, 2026-11-24 "배역은 스스로 정하도록"). 피그마 "MM_ROLE_01 / 배역 선택" (468:7056).
 * 배역마다 닫힌 파일철 표지(피그마 파일철 컴포넌트 383:650). 표지 맨 위는 배역 이름을 크게 (사용자 2026-11-24 "배역 이름 크게 하는게 더 나을듯").
 * 파일철을 눌러 고르고 [이 배역으로 준비 완료]로 맡는다. 먼저 맡은 사람이 가져가고 [다시 고르기]로 내려놓는다.
 * 모두 맡으면 대본 읽기로, 시간이 다 되면 안 고른 사람은 남은 배역에 무작위. 범인은 배역이 다 정해진 뒤 정해진다.
 */
export function MysteryCasting({ v, spectator }: { v: CastingView; spectator: boolean }) {
  const { state, actions } = useRoom();
  const remaining = useCountdown(state.deadline, state.clockOffset);
  const nameOf = (id: string) => v.players.find((p) => p.id === id)?.name ?? "";
  const mine = v.viewerId === null ? null : (v.players.find((p) => p.id === v.viewerId)?.roleId ?? null);
  const humans = v.players.filter((p) => !p.isAI).length;
  const ais = v.players.length - humans;
  // 누른 파일철 (아직 맡지 않음). 맡은 배역이 바뀌면 그쪽으로 맞춘다
  const [choice, setChoice] = useState<string | null>(mine);
  useEffect(() => setChoice(mine), [mine]);
  const chosen = v.roles.find((r) => r.id === choice);
  const canConfirm = !!chosen && chosen.id !== mine && chosen.open && !chosen.takenBy;

  return (
    <PageShell
      title={`게임 준비 · ${v.story.title}`}
      center={
        <span className={roleStyles.timer} aria-label="남은 시간">
          {remaining === null ? "" : formatTime(remaining)}
        </span>
      }
      action={spectator ? <SpectatorLeave /> : <LeaveButton />}
    >
      <div className={styles.page}>
        <div className={styles.head}>
          <h2 className={styles.h2}>배역 고르기</h2>
          <p className={styles.lead}>
            {spectator ? "참가자들이 배역을 고르는 중이에요." : "이번 사건에서 맡을 사람을 골라요. 먼저 고른 사람이 가져가요."}
          </p>
        </div>

        <ul className={styles.grid} aria-label="배역 목록">
          {v.roles.map((r) => {
            const isMine = mine === r.id;
            const taker = r.takenBy ? nameOf(r.takenBy) : null;
            const blocked = !isMine && (!!r.takenBy || !r.open);
            const status = isMine ? "내 배역" : taker ? `${taker} 님이 골랐어요` : !r.open ? "이번 인원에서는 고를 수 없어요" : null;
            const cover = (
              <>
                <span className={styles.roleName}>{r.name}</span>
                <span className={styles.taker}>{taker ?? " "}</span>
                <span className={styles.caseLabel}>사건명</span>
                <span className={styles.caseName}>{v.story.title}</span>
                <span className={styles.caseLine} aria-hidden="true" />
                <span className={styles.sideTab} aria-hidden="true">
                  <span>{v.story.title}</span>
                </span>
                <span className={styles.idCard} aria-hidden="true">
                  <span className={styles.idShade} />
                  <span className={styles.idLanyard} />
                  <span className={styles.idInitial}>{(taker ?? r.name).slice(0, 1)}</span>
                  <span className={styles.idCaption}>
                    <span className={styles.idName}>{taker ?? r.name}</span>
                    <span className={styles.idRole}>{r.name}</span>
                  </span>
                  <span className={styles.idTexture} />
                </span>
                <img className={styles.stamp} src="/mystery/stamp-confidential.webp" alt="" aria-hidden="true" />
                <span className={styles.company} aria-hidden="true">
                  <span className={styles.companyLine} />
                  <span className={styles.companyName}>MUR-PIA Corporation</span>
                  <span className={styles.companySub}>PROJECT LUMEN CORE</span>
                </span>
                {status && <span className={`${styles.status} ${isMine ? styles.statusMine : ""}`}>{status}</span>}
              </>
            );
            const cls = `${styles.folder} ${choice === r.id ? styles.picked : ""} ${blocked ? styles.blocked : ""}`;
            return (
              <li key={r.id} className={styles.cell}>
                {spectator ? (
                  <div className={cls}>{cover}</div>
                ) : (
                  <button
                    type="button"
                    className={cls}
                    aria-label={`${r.name}${status ? `, ${status}` : ""}`}
                    aria-pressed={choice === r.id}
                    disabled={blocked}
                    title={r.profile}
                    onClick={() => setChoice(r.id)}
                  >
                    {cover}
                  </button>
                )}
              </li>
            );
          })}
        </ul>

        <div className={styles.foot}>
          <p className={styles.footNote}>
            사람 {humans}명{ais > 0 ? ` · AI ${ais}명` : ""} · 배역 {v.roles.length}개 중 {v.seats}개를 맡아요. 시간이 다 되면 남은 배역에서 무작위로 정해요.
          </p>
          {!spectator && (
            <div className={styles.footButtons}>
              <button
                type="button"
                className={`${ui.button} ${ui.ghost}`}
                disabled={!mine && choice === null}
                onClick={() => {
                  setChoice(null);
                  if (mine) actions.pickRole(null);
                }}
              >
                다시 고르기
              </button>
              <button
                type="button"
                className={`${ui.button} ${ui.primary}`}
                disabled={!canConfirm}
                onClick={() => chosen && actions.pickRole(chosen.id)}
              >
                이 배역으로 준비 완료
              </button>
            </div>
          )}
        </div>
        <ErrorLine error={state.lastError} />
      </div>
    </PageShell>
  );
}
