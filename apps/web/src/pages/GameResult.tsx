import { Link, useNavigate } from "react-router-dom";
import { expReward, teamOf } from "@mafia/engine";
import { AiBadge } from "../components/AiBadge";
import { ErrorLine } from "../components/ErrorLine";
import ui from "../components/ui.module.css";
import { RESULT_LABEL, ROLE_LABEL } from "../lib/gameText";
import { useRoom } from "../lib/RoomContext";
import styles from "./GameResult.module.css";

/** GAME_RESULT_01. 게임이 끝난 뒤의 view 에만 모든 직업이 들어 있다. */
export function GameResult() {
  const { state, actions } = useRoom();
  const navigate = useNavigate();
  const view = state.view!;
  const isHost = state.mySeatId !== null && state.mySeatId === state.hostId;
  const closing = [...state.narration].reverse().find((n) => n.text);

  const leave = () => {
    void actions.leave();
    navigate("/");
  };

  return (
    <div className={styles.page}>
      <header className={styles.head}>
        {/* 마피아 승리는 빨강, 시민 승리는 파랑 (사용자 2026-10-20) */}
        <h1 className={styles.title} data-result={view.result ?? undefined}>
          {view.result ? RESULT_LABEL[view.result] : "게임 끝"} ({view.day}일째)
        </h1>
        {closing && (
          <p className={styles.narr}>
            <span className={styles.tag}>사회자</span> {closing.text}
          </p>
        )}
      </header>

      <table className={styles.table}>
        <thead>
          <tr>
            <th scope="col">이름</th>
            <th scope="col">직업</th>
            <th scope="col">상태</th>
            <th scope="col">보상</th>
          </tr>
        </thead>
        <tbody>
          {view.players.map((p) => {
            const reward = expReward(view, p.id);
            return (
            // 마피아였던 사람은 빨간 글씨 (사용자 2026-10-20)
            <tr key={p.id} data-team={p.role ? teamOf(p.role) : undefined}>
              <th scope="row">
                {p.isAI && <><AiBadge />{" "}</>}
                {p.name}
                {p.id === view.viewerId && <span className={styles.me}> (나)</span>}
              </th>
              <td>{p.role ? ROLE_LABEL[p.role] : ""}</td>
              <td>{p.alive ? "생존" : "사망"}</td>
              <td className={styles.reward}>
                {reward && (
                  <>
                    +{reward.total} EXP
                    {reward.chat > 0 && <span className={styles.rewardChat}> 대화 +{reward.chat}</span>}
                  </>
                )}
              </td>
            </tr>
            );
          })}
        </tbody>
      </table>

      <ErrorLine error={state.lastError} />
      <div className={styles.actions}>
        {state.spectator ? null : isHost ? (
          <button type="button" className={`${ui.button} ${ui.primary}`} onClick={actions.backToLobby}>
            다시 하기
          </button>
        ) : (
          <span className={ui.hint}>방장이 다시 하기를 누르길 기다리는 중이에요…</span>
        )}
        {state.replayId !== null && (
          <Link to={`/replays/${state.replayId}`} className={ui.button}>사건 일지로 보기</Link>
        )}
        <button type="button" className={ui.button} onClick={leave}>나가기</button>
      </div>
    </div>
  );
}
