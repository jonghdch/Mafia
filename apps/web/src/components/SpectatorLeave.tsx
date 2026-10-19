import { useNavigate } from "react-router-dom";
import { useRoom } from "../lib/RoomContext";
import ui from "./ui.module.css";

/** 관전자 나가기. 지킬 자리가 없으니 확인 창 없이 바로 나간다. */
export function SpectatorLeave() {
  const { actions } = useRoom();
  const navigate = useNavigate();
  return (
    <button
      type="button"
      className={`${ui.button} ${ui.ghost}`}
      onClick={() => {
        void actions.leave();
        navigate("/");
      }}
    >
      나가기
    </button>
  );
}
