import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import ui from "./ui.module.css";
import { NET_ERROR_TEXT } from "../lib/gameText";
import { createRoom, listSaved, ResumeOpenError, toNetError, type NetErrorCode, type SavedGameSummary } from "../lib/net";
import { useProfile } from "../lib/ProfileContext";
import { useRoom } from "../lib/RoomContext";
import styles from "./SavedGames.module.css";

const STEP: Record<string, string> = {
  casting: "배역 고르기",
  reading: "대본 읽기",
  opening: "오프닝",
  investigate: "조사",
  discuss: "토론",
  accuse: "범인 지목",
};

/** 저장한 때의 단계. 라운드가 있는 단계만 라운드를 붙인다 */
export function savedStep(g: Pick<SavedGameSummary, "phase" | "round">): string {
  const label = STEP[g.phase] ?? "진행 중";
  return (g.phase === "investigate" || g.phase === "discuss") && g.round > 0 ? `${g.round}라운드 ${label}` : label;
}

const when = (t: number) =>
  new Date(t).toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "numeric", minute: "2-digit" });

/**
 * 이어하기 (사용자 2026-12-08 "데이터로 남기고 불러오기로 멤버 다시 모이면 재개", 위치 = 방 만들기 > 스토리).
 * 내가 참가했던 저장된 판만 보인다. 고르면 원래 자리 그대로 새 방이 열리고, 원래 멤버가 모두 들어오면 방장이 [재개]
 */
export function SavedGames() {
  const navigate = useNavigate();
  const { profile } = useProfile();
  const { session } = useRoom();
  const [list, setList] = useState<SavedGameSummary[]>([]);
  const [busy, setBusy] = useState<number | null>(null);
  const [failure, setFailure] = useState<NetErrorCode | null>(null);

  const profileId = profile.id;
  useEffect(() => {
    const ctl = new AbortController();
    listSaved(profileId, ctl.signal).then(setList, () => setList([]));
    return () => ctl.abort();
  }, [profileId]);

  if (list.length === 0) return null;

  const resume = async (g: SavedGameSummary) => {
    if (busy !== null) return;
    setBusy(g.id);
    setFailure(null);
    try {
      const room = await createRoom(
        { kind: "mystery", name: `${g.story} 이어하기`.slice(0, 30), visibility: "private", scenarioId: g.scenarioId, capacity: g.players.length, resumeId: g.id },
        { id: profile.id, nickname: profile.nickname, photo: profile.photo },
      );
      await session.adopt(room);
      navigate(`/r/${session.getState().code}`);
    } catch (err) {
      // 다른 멤버가 이미 이 판을 열었으면 그 방으로 간다
      if (err instanceof ResumeOpenError) return navigate(`/r/${err.code}`);
      setFailure(toNetError(err).code);
      setBusy(null);
    }
  };

  return (
    <section className={styles.box} aria-labelledby="saved-title">
      <h2 id="saved-title" className={styles.h2}>이어하기</h2>
      <p className={ui.hint}>멈춘 채 저장한 판이에요. 고르면 새 방이 열리고, 원래 멤버가 모두 들어오면 방장이 [재개]를 눌러 이어 가요.</p>
      <ul className={styles.list}>
        {list.map((g) => (
          <li key={g.id} className={styles.item}>
            <div className={styles.text}>
              <p className={styles.title}>{g.story} · {savedStep(g)}</p>
              <p className={styles.meta}>
                {when(g.savedAt)} 저장 · {g.players.filter((p) => !p.isAI).map((p) => p.nickname).join(", ")}
              </p>
            </div>
            <button type="button" className={`${ui.button} ${ui.primary}`} disabled={busy !== null} onClick={() => void resume(g)}>
              {busy === g.id ? "여는 중…" : "이어하기"}
            </button>
          </li>
        ))}
      </ul>
      {failure && <p className={ui.error} role="alert">{NET_ERROR_TEXT[failure]}</p>}
    </section>
  );
}
