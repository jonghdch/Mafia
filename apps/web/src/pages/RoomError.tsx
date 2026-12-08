import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { PageShell } from "../components/PageShell";
import ui from "../components/ui.module.css";
import { NET_ERROR_TEXT } from "../lib/gameText";
import type { NetErrorCode } from "../lib/net";
import styles from "./Placeholder.module.css";

interface Props {
  /** host_left = 방장이 나가 방이 닫힘 */
  code: NetErrorCode | "lost" | "host_left" | "saved";
  /** 있으면 [다시 시도] 를 보인다 */
  onRetry?: () => void;
  /** 문구 아래에 덧붙일 안내 */
  children?: ReactNode;
}

/** ROOM_ERROR_01. 없는 방 · 정원 초과 · 이미 시작 · 내보내짐, 그리고 연결이 끊긴 경우. */
export function RoomError({ code, onRetry, children }: Props) {
  const text =
    code === "lost"
      ? "연결이 끊겼어요. 게임 중이었다면 같은 링크로 다시 들어오세요."
      : code === "host_left"
        ? "방장이 나가서 방이 닫혔어요. 다른 방을 찾거나 새 방을 만들어 주세요."
        : code === "saved"
          ? "방장이 게임을 저장하고 방을 닫았어요. 멤버가 다시 모이면 방 만들기 > 스토리 > 이어하기에서 이어 할 수 있어요."
          : NET_ERROR_TEXT[code];
  const title = code === "lost" ? "연결이 끊겼어요" : code === "host_left" ? "방이 닫혔어요" : code === "saved" ? "게임을 저장했어요" : "이 방에 들어갈 수 없어요";
  return (
    <PageShell title={title}>
      <div className={styles.body} role="alert">
        <p>{text}</p>
        {children}
        <div style={{ display: "flex", gap: "var(--space-2)", flexWrap: "wrap" }}>
          {onRetry && (
            <button type="button" className={`${ui.button} ${ui.primary}`} onClick={onRetry}>
              다시 시도
            </button>
          )}
          <Link to="/rooms" className={ui.button}>다른 방 찾기</Link>
          <Link to="/" className={ui.button}>홈으로</Link>
        </div>
      </div>
    </PageShell>
  );
}
