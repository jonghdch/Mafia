import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useRoom } from "../lib/RoomContext";
import { Dialog } from "./Dialog";
import ui from "./ui.module.css";
import styles from "./LeaveButton.module.css";

/** 게임 중 나가기. 공통 정책에 따라 확인 창을 거친다. */
export function LeaveButton() {
  const { actions } = useRoom();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={`${ui.button} ${ui.ghost}`} onClick={() => setOpen(true)}>
        나가기
      </button>
      <Dialog open={open} onClose={() => setOpen(false)} title="게임에서 나갈까요?">
        <p className={styles.text}>나가도 자리는 유지되고, 차례는 시간 초과로 처리됩니다.</p>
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
