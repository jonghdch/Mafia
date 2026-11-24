import type { CastingView } from "@mafia/engine";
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
 * 이야기의 배역(이름·공개 설정)을 보고 하나를 누르면 바로 내 배역이 된다. 먼저 누른 사람이 가져가고, 다른 배역을 누르면 바뀐다.
 * 모두 고르면 대본 읽기로, 시간이 다 되면 안 고른 사람은 남은 배역에 무작위. 범인은 배역이 다 정해진 뒤 정해진다.
 */
export function MysteryCasting({ v, spectator }: { v: CastingView; spectator: boolean }) {
  const { state, actions } = useRoom();
  const remaining = useCountdown(state.deadline, state.clockOffset);
  const nameOf = (id: string) => v.players.find((p) => p.id === id)?.name ?? "";
  const mine = v.viewerId === null ? null : (v.players.find((p) => p.id === v.viewerId)?.roleId ?? null);
  const humans = v.players.filter((p) => !p.isAI).length;
  const ais = v.players.length - humans;
  const picked = v.players.filter((p) => p.roleId !== null).length;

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
      <div className={styles.page}>
        <div className={styles.head}>
          <h2 className={styles.h2}>배역 고르기</h2>
          <p className={ui.hint}>
            {spectator ? "참가자들이 배역을 고르는 중이에요." : "이번 사건에서 맡을 사람을 골라요. 먼저 고른 사람이 가져가요."}
          </p>
        </div>

        <ul className={styles.grid} aria-label="배역 목록">
          {v.roles.map((r) => {
            const isMine = mine === r.id;
            const taker = r.takenBy && !isMine ? nameOf(r.takenBy) : null;
            const status = isMine ? "내 배역" : taker ? `${taker} 님이 골랐어요` : !spectator && !r.open ? "이번 인원에서는 고를 수 없어요" : null;
            const body = (
              <>
                <span className={styles.name}>{r.name}</span>
                <span className={styles.profile}>{r.profile}</span>
                {status && <span className={`${styles.status} ${isMine ? styles.statusMine : ""}`}>{status}</span>}
              </>
            );
            return (
              <li key={r.id}>
                {spectator ? (
                  <div className={`${styles.card} ${r.takenBy ? styles.taken : ""}`}>{body}</div>
                ) : (
                  <button
                    type="button"
                    className={`${styles.card} ${isMine ? styles.mine : ""} ${!r.open ? styles.taken : ""}`}
                    aria-pressed={isMine}
                    disabled={!r.open}
                    onClick={() => !isMine && actions.pickRole(r.id)}
                  >
                    {body}
                  </button>
                )}
              </li>
            );
          })}
        </ul>

        <div className={styles.foot}>
          <p className={ui.hint}>
            사람 {humans}명{ais > 0 ? ` · AI ${ais}명` : ""} · 배역 {v.roles.length}개 중 {v.seats}개를 맡아요. 시간이 다 되면 남은 배역에서 무작위로 정해요.
            {mine ? ` 지금 ${picked}/${v.seats}명이 골랐어요. 모두 고르면 대본 읽기가 시작돼요.` : ""}
          </p>
          {!spectator && mine && (
            <button type="button" className={`${ui.button} ${ui.ghost}`} onClick={() => actions.pickRole(null)}>
              다시 고르기
            </button>
          )}
        </div>
        <ErrorLine error={state.lastError} />
      </div>
    </PageShell>
  );
}
