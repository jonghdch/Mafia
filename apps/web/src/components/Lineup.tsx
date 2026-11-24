import type { GameMode } from "@mafia/engine";
import { formatTime } from "../lib/gameText";
import { DEFAULT_TITLE } from "../lib/profile";
import { LINEUP_DEFAULT, LINEUP_LINE } from "../lib/rooms";
import { useProfile } from "../lib/ProfileContext";
import { useRoom } from "../lib/RoomContext";
import { useCountdown } from "../lib/useCountdown";
import { useDocTitle } from "./PageShell";
import { IdCard } from "./IdCard";
import { LeaveButton } from "./LeaveButton";
import { AiCard } from "./AiCard";
import { MyCard } from "./PlayerCardDialog";
import { SpectatorLeave } from "./SpectatorLeave";
import type { CSSProperties } from "react";
import styles from "./Lineup.module.css";

/** 카드 위 한 줄: 머더 미스터리는 스토리 문구, 마피아는 모드 문구, 없으면 기본 문구 */
export function lineupLine(mystery: boolean, mode: string, storyLine?: string): string {
  return (mystery ? storyLine : LINEUP_LINE[mode as GameMode]) || LINEUP_DEFAULT;
}

/** 한 줄에 놓을 카드 수: 최대 5장, 6장부터는 줄마다 고르게 (6 → 3·3, 7 → 4·3, 8 → 4·4, 9 → 5·4) (사용자 2026-10-23) */
export function lineupColumns(n: number): number {
  if (n <= 5) return Math.max(n, 1);
  return Math.ceil(n / Math.ceil(n / 5));
}

/**
 * GAME_LINEUP_01 참가자 소개. 직업 확인(머더 미스터리는 대본 읽기)이 끝나면 서버가 첫 밤(오프닝) 전에
 * 잠깐 멈추고(방 상태 phase = "lineup"), 그동안 참가자 전원의 프로필 카드를 한 줄에 5장씩 보여 준다
 * (사용자 2026-10-23 "유저들이 모두 준비 완료를 누르면 … 게임 참여자들 전체가 보이게 프로필 카드를 나열하고 5개씩 1줄로").
 * 직업·팀은 어느 카드에도 없다. 머더 미스터리는 모두에게 공개된 페르소나 이름·사진, 마피아는 페르소나가
 * 나만 보는 것이라 다른 사람은 공개 프로필(닉네임·사진), 내 카드만 내가 고른 페르소나.
 */
export function Lineup() {
  const { state } = useRoom();
  const { profile } = useProfile();
  const remaining = useCountdown(state.deadline, state.clockOffset);
  const mystery = state.kind === "mystery";
  useDocTitle("이번 판 참가자");
  const cols = lineupColumns(state.seats.length);
  const line = lineupLine(mystery, state.mode, state.mystery?.story.lineup);
  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <h1 className={styles.title}>이번 판 참가자</h1>
        <span className={styles.timer} aria-label="남은 시간">
          {remaining === null ? "" : formatTime(remaining)}
        </span>
        <div className={styles.headRight}>{state.spectator ? <SpectatorLeave /> : <LeaveButton />}</div>
      </header>
      {/* 안내 문구는 없앴다 (사용자 2026-10-23 "문구 삭제하고 프로필 카드들 세로 중앙정렬해"). 머리줄 아래 남은 높이 한가운데에 카드 */}
      <div className={styles.body}>
        {/* 카드 위 한 줄 + 카드 묶음을 통째로 세로 가운데 (사용자 2026-10-23 "카드 위에 문구 넣는걸로 하자") */}
        <div className={styles.block}>
          <p className={styles.line}>{line}</p>
          <ul className={styles.grid} aria-label="참가자 카드" data-cols={cols} style={{ "--cols": cols } as CSSProperties}>
            {state.seats.map((s) => {
              const mine = s.id === state.mySeatId && !state.spectator && profile !== null;
              // 마피아도 고른 페르소나 이름·사진 (사용자 2026-10-24 "공개로 바꿈")
              const name = s.personaName || s.nickname;
              const photo = s.personaPhoto || s.photo || null;
              return (
                <li key={s.id} className={styles.cell} aria-label={mine ? `${name} (나)` : name}>
                  <div className={styles.card}>
                    {mine ? (
                      <MyCard roomCode={state.code ?? undefined} />
                    ) : s.isAI ? (
                      <AiCard id={s.id} name={name} photo={photo} flippable={false} />
                    ) : (
                      <IdCard agent={{ id: s.id, name, photo, title: DEFAULT_TITLE }} code={null} />
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      </div>
    </div>
  );
}
