import { TALK_MODE_HINT, TALK_MODE_OPTIONS, type TalkMode } from "../lib/talkMode";
import createStyles from "../pages/RoomCreate.module.css";
import { Segmented } from "./Segmented";
import ui from "./ui.module.css";

/** 머더 미스터리 방 만들기·방 수정의 "대화 방식" (사용자 2026-11-24). 고른 방식의 설명 한 줄을 아래에 둔다 (Claude 판단) */
export function TalkModeField({ value, onChange }: { value: TalkMode; onChange: (v: TalkMode) => void }) {
  return (
    <div className={createStyles.modeBlock}>
      <Segmented<TalkMode> name="talkMode" legend="대화 방식" value={value} onChange={onChange} options={TALK_MODE_OPTIONS} />
      <p className={ui.hint}>{TALK_MODE_HINT[value]} 어느 방식이든 타자로도 쓸 수 있어요.</p>
    </div>
  );
}
