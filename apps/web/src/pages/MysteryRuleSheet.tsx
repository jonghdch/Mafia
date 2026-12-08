import { Info } from "lucide-react";
import { useState } from "react";
import notice from "../components/DataNotice.module.css";
import { LeaveButton } from "../components/LeaveButton";
import { MysteryRules } from "../components/MysteryRules";
import { PageShell } from "../components/PageShell";
import ui from "../components/ui.module.css";
import { formatTime } from "../lib/gameText";
import { useProfile } from "../lib/ProfileContext";
import { useRoom } from "../lib/RoomContext";
import { useCountdown } from "../lib/useCountdown";
import roleStyles from "./GameRole.module.css";
import styles from "./RoomJoin.module.css";

const key = (code: string) => `mafia.rulesRead.${code.toUpperCase()}`;

/** 이 방에서 룰지를 읽었는지. 새로고침해도 다시 띄우지 않게 탭 저장소에 둔다 */
export function rulesRead(code: string | null): boolean {
  if (!code) return false;
  try {
    return window.sessionStorage.getItem(key(code)) === "1";
  } catch {
    return false;
  }
}

/**
 * MM_ROLE_01 룰지 (v2.81, 사용자 2026-12-03 "머더미스터리 배역 선택 전에 룰지 화면 한 번 떠야해. ROOM_JOIN_01 / 기본 디자인 가져와서 하자").
 * 배역 고르기 앞에 한 번 뜬다. [규칙을 읽었어요]에 체크하고 [배역 고르러 가기]를 누르면 배역 고르기로.
 * 배역 고르기 시간은 이 화면에서도 흐르므로 머리줄에 남은 시간을 보인다. 관전자는 건너뛴다 (사용자 2026-12-08 추천안 승인 "추천대로 ㄱㄱ").
 */
export function MysteryRuleSheet({ title, onDone }: { title: string; onDone: () => void }) {
  const { state } = useRoom();
  const { profile } = useProfile();
  const remaining = useCountdown(state.deadline, state.clockOffset);
  const [agreed, setAgreed] = useState(false);
  const done = () => {
    try {
      if (state.code) window.sessionStorage.setItem(key(state.code), "1");
    } catch {
      // 저장이 막혀도 이번 화면에서는 넘어간다
    }
    onDone();
  };
  return (
    <PageShell
      title={`게임 준비 · ${title}`}
      center={
        <span className={roleStyles.timer} aria-label="배역 고르기 남은 시간">
          {remaining === null ? "" : formatTime(remaining)}
        </span>
      }
      action={<LeaveButton />}
    >
      <form
        className={styles.form}
        onSubmit={(e) => {
          e.preventDefault();
          if (agreed) done();
        }}
      >
        <p className={styles.who}>
          <strong>{profile.nickname}</strong> 님, 배역을 고르기 전에 규칙을 읽어 주세요.
        </p>
        <section aria-labelledby="rules-title">
          <h2 id="rules-title" className={styles.guideTitle}>머더 미스터리는 이렇게 해요</h2>
          <MysteryRules />
        </section>
        <div className={notice.box}>
          <p className={notice.notice}>
            <Info size={16} aria-hidden="true" />
            <span>규칙은 게임 중에도 머리줄 [규칙]에서 다시 볼 수 있어요.</span>
          </p>
          <label className={ui.check}>
            <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
            규칙을 읽었어요
          </label>
        </div>
        <div className={styles.submit}>
          <button type="submit" className={`${ui.button} ${ui.primary}`} disabled={!agreed}>
            배역 고르러 가기
          </button>
        </div>
      </form>
    </PageShell>
  );
}
