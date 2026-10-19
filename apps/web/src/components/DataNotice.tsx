import { Info } from "lucide-react";
import ui from "./ui.module.css";
import styles from "./DataNotice.module.css";

interface Props {
  checked: boolean;
  onChange: (v: boolean) => void;
}

/** 입장 전에 확인받는 데이터 고지. 체크해야 입장할 수 있다. */
export function DataNotice({ checked, onChange }: Props) {
  return (
    <div className={styles.box}>
      <p className={styles.notice}>
        <Info size={16} aria-hidden="true" />
        <span>채팅은 AI 플레이어·사회자를 위해 OpenAI로 전송되고, 지난 사건 일지용으로 기록됩니다.</span>
      </p>
      <label className={ui.check}>
        <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
        위 내용을 확인했습니다
      </label>
    </div>
  );
}
