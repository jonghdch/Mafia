import { useEffect, useState } from "react";
import { ErrorLine } from "../components/ErrorLine";
import { LeaveButton } from "../components/LeaveButton";
import { Lineup } from "../components/Lineup";
import { PageShell } from "../components/PageShell";
import { SpectatorLeave } from "../components/SpectatorLeave";
import ui from "../components/ui.module.css";
import { loadCharacter, saveCharacter, type Choice } from "../lib/characterChoice";
import { ROLE_DESC, ROLE_LABEL, formatTime } from "../lib/gameText";
import { useProfile } from "../lib/ProfileContext";
import { useRoom } from "../lib/RoomContext";
import { useCountdown } from "../lib/useCountdown";
import { NONE, PersonaPicker } from "../components/PersonaPicker";
import styles from "./GameRole.module.css";

/** GAME_ROLE_01 직업 확인·페르소나 선택. 고른 페르소나는 이 브라우저에만 남고 서버로 가지 않는다. */
export function GameRole() {
  const { state } = useRoom();
  // 모두 준비했거나 시간이 다 되면 첫 밤 전에 참가자 소개 (사용자 2026-10-23). 서버는 그동안 직업 확인 단계에 머문다
  if (state.phase === "lineup") return <Lineup />;
  return state.spectator ? <SpectatorRole /> : <PlayerRole />;
}

/** 관전자는 직업·페르소나·준비 없이 기다리기만 한다 (사용자 2026-10-20) */
function SpectatorRole() {
  const { state } = useRoom();
  const remaining = useCountdown(state.deadline, state.clockOffset);
  return (
    <PageShell
      title="게임 준비"
      center={
        <span className={styles.timer} aria-label="남은 시간">
          {remaining === null ? "" : `남은 시간 ${formatTime(remaining)}`}
        </span>
      }
      action={<SpectatorLeave />}
    >
      <p className={ui.hint} role="status">참가자들이 직업을 확인하는 중이에요</p>
    </PageShell>
  );
}

function PlayerRole() {
  const { state, actions } = useRoom();
  const { profile } = useProfile();
  const view = state.view!;
  const code = state.code ?? "";
  const remaining = useCountdown(state.deadline, state.clockOffset);
  const characters = profile?.characters ?? [];

  const [choice, setChoice] = useState<Exclude<Choice, null>>(() => {
    const saved = loadCharacter(code);
    return saved && (saved === NONE || characters.some((c) => c.id === saved)) ? saved : NONE;
  });
  const [ready, setReady] = useState(false);

  const role = view.you?.role;
  const teammates = (view.you?.teammates ?? []).map((id) => view.players.find((p) => p.id === id)?.name ?? id);
  const humans = view.players.filter((p) => !p.isAI).length;
  const ais = view.players.length - humans;

  const pick = (c: Exclude<Choice, null>) => {
    if (ready) return;
    setChoice(c);
    saveCharacter(code, c);
  };
  // 마피아 페르소나도 이름·사진을 모두에게 (사용자 2026-10-24 "공개로 바꿈", 2026-10-19 "본인만 보는 캐릭터"를 뒤집음).
  // 고를 때(처음 열 때 저장된 것도) 바로 보낸다. 소개·성격은 보내지 않는다
  const persona = characters.find((c) => c.id === choice);
  const sentKey = persona ? `${persona.id}:${persona.name}:${persona.photo ?? ""}` : NONE;
  useEffect(() => {
    actions.persona(persona ? { name: persona.name, photo: persona.photo } : null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 고른 카드(이름·사진)가 바뀔 때만
  }, [sentKey]);

  const confirmReady = () => {
    saveCharacter(code, choice);
    setReady(true);
    actions.ready();
  };
  // 모두 준비해 첫 밤이 시작되기 전까지는 취소할 수 있다 (사용자 2026-10-19)
  const cancelReady = () => {
    setReady(false);
    actions.unready();
  };

  return (
    <PageShell
      title="게임 준비"
      center={
        <span className={styles.timer} aria-label="남은 시간">
          {remaining === null ? "" : `남은 시간 ${formatTime(remaining)}`}
        </span>
      }
      action={<LeaveButton />}
    >
      <div className={styles.page}>
        <section className={styles.card} aria-labelledby="role-title">
          <p id="role-title" className={styles.cardLabel}>당신의 직업</p>
          <p className={styles.role} data-testid="role-name">{role ? ROLE_LABEL[role] : ""}</p>
          {role && <p className={styles.desc}>{ROLE_DESC[role]}</p>}
          {role === "mafia" && (
            <p className={styles.mates}>
              {teammates.length > 0 ? `동료 마피아: ${teammates.join(", ")}` : "이번 판의 마피아는 당신 혼자예요."}
            </p>
          )}
        </section>

        <PersonaPicker note="고른 페르소나의 이름·사진은 모두에게 보여요." choice={choice} onPick={pick} disabled={ready} />

        <div className={styles.readyRow}>
          <ErrorLine error={state.lastError} />
          {ready ? (
            <button type="button" className={`${ui.button} ${styles.readyBtn}`} onClick={cancelReady}>
              준비 취소
            </button>
          ) : (
            <button type="button" className={`${ui.button} ${ui.primary} ${styles.readyBtn}`} onClick={confirmReady}>
              준비 완료
            </button>
          )}
          <p className={ui.hint} data-testid="ready-note">
            {ready ? "다른 사람들을 기다리는 중이에요. 모두 준비하기 전까지는 취소할 수 있어요. " : ""}
            AI {ais}명은 이미 준비했어요. 사람 {humans}명이 모두 준비하면 첫 밤이 시작돼요.
          </p>
        </div>
      </div>

    </PageShell>
  );
}
