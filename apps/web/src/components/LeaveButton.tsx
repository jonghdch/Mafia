import { LogOut } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useRoom } from "../lib/RoomContext";
import { Dialog } from "./Dialog";
import tip from "./InfoTip.module.css";
import ui from "./ui.module.css";
import styles from "./LeaveButton.module.css";

/**
 * 게임 중 나가기. 공통 정책에 따라 확인 창을 거친다. 방장이 나가면 방이 닫힌다 (사용자 2026-10-21).
 * icon = 머더 미스터리 장면 머리의 아이콘 단추 (피그마 "IconButton · 나가기", icon/LogOut 설명대로 툴팁·aria-label)
 */
export function LeaveButton({ icon = false }: { icon?: boolean } = {}) {
  const { state, actions } = useRoom();
  const isHost = state.mySeatId !== null && state.mySeatId === state.hostId;
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  return (
    <>
      {icon ? (
        <button type="button" className={tip.iconBtn} aria-label="나가기" title="나가기" onClick={() => setOpen(true)}>
          <LogOut size={22} aria-hidden="true" />
        </button>
      ) : (
        <button type="button" className={`${ui.button} ${ui.ghost}`} onClick={() => setOpen(true)}>
          나가기
        </button>
      )}
      <Dialog open={open} onClose={() => setOpen(false)} title="게임에서 나갈까요?">
        <p className={styles.text}>
          {isHost ? "방장이 나가면 방이 닫히고 모두 게임에서 나가게 돼요." : "나가도 자리는 유지되고, 차례는 시간 초과로 처리됩니다."}
        </p>
        <div className={styles.footer}>
          <button type="button" className={ui.button} onClick={() => setOpen(false)}>취소</button>
          <button
            type="button"
            className={`${ui.button} ${ui.primary}`}
            onClick={() => {
              void actions.leave();
              navigate("/");
            }}
          >
            나가기
          </button>
        </div>
      </Dialog>
    </>
  );
}
