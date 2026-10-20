import { useNavigate } from "react-router-dom";
import { expReward, teamOf } from "@mafia/engine";
import { AiBadge } from "../components/AiBadge";
import { ErrorLine } from "../components/ErrorLine";
import { MyCard } from "../components/PlayerCardDialog";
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
  const myRole = view.players.find((p) => p.id === view.viewerId)?.role;
  const outcome = !view.result || !myRole ? null : view.result === "draw" ? "draw" : view.result === teamOf(myRole) ? "win" : "lose";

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
        {/* 이번 판에 쓴 카드. 지면 흑백, 이기면 이펙트(아직 없음) (사용자 2026-10-21) */}
        {!state.spectator && outcome && (
          <div className={styles.card} role="group" aria-label="내 카드" data-outcome={outcome}>
            <MyCard roomCode={state.code ?? undefined} />
          </div>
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
              {/* 결과만: 경험치를 어떻게 셌는지(대화 +10 등)는 보이지 않는다 (사용자 2026-10-21) */}
              <td className={styles.reward}>{reward && `+${reward.total} EXP`}</td>
            </tr>
            );
          })}
        </tbody>
      </table>

      <ErrorLine error={state.lastError} />
      <div className={styles.actions}>
        {/* [나가기] [다시 하기]. 방장을 기다린다는 안내·[사건 일지 보기]는 없앴다 (사용자 2026-10-21) */}
        <button type="button" className={ui.button} onClick={leave}>나가기</button>
        {/* [다시 하기]는 맨 오른쪽 (사용자 2026-10-21) */}
        {!state.spectator && isHost && (
          <button type="button" className={`${ui.button} ${ui.primary}`} onClick={actions.backToLobby}>
            다시 하기
          </button>
        )}
      </div>
    </div>
  );
}
