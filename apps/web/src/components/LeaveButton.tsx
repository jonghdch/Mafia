import { LogOut } from "lucide-react";
import { LEAVE_GUEST_TEXT, LEAVE_HOST_TEXT } from "../lib/gameText";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useRoom } from "../lib/RoomContext";
import { Dialog } from "./Dialog";
import ui from "./ui.module.css";
import styles from "./LeaveButton.module.css";

/**
 * 게임 중 나가기. 공통 정책에 따라 확인 창을 거친다. 방장이 나가면 방이 닫힌다 (사용자 2026-10-21).
 * icon = 피그마 장면의 "IconButton · 나가기" (28px 동그라미 + LogOut 아이콘, 이름은 aria-label)
 */
export function LeaveButton({ icon = false }: { icon?: boolean } = {}) {
  const { state, actions } = useRoom();
  const isHost = state.mySeatId !== null && state.mySeatId === state.hostId;
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  return (
    <>
      {icon ? (
        <button type="button" className={styles.icon} aria-label="나가기" title="나가기" onClick={() => setOpen(true)}>
          <LogOut size={15.75} aria-hidden="true" />
        </button>
      ) : (
        <button type="button" className={`${ui.button} ${ui.ghost}`} onClick={() => setOpen(true)}>
          나가기
        </button>
      )}
      <Dialog open={open} onClose={() => setOpen(false)} title="게임에서 나갈까요?">
        <p className={styles.text}>
          {isHost ? LEAVE_HOST_TEXT : LEAVE_GUEST_TEXT}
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
