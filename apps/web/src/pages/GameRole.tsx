import { Check } from "lucide-react";
import { useState } from "react";
import { Avatar } from "../components/Avatar";
import { ErrorLine } from "../components/ErrorLine";
import { LeaveButton } from "../components/LeaveButton";
import { PageShell } from "../components/PageShell";
import ui from "../components/ui.module.css";
import { loadCharacter, saveCharacter, type Choice } from "../lib/characterChoice";
import { ROLE_DESC, ROLE_LABEL, formatTime } from "../lib/gameText";
import { SAVE_FAILED_MESSAGE, type Character } from "../lib/profile";
import { useProfile } from "../lib/ProfileContext";
import { useRoom } from "../lib/RoomContext";
import { useCountdown } from "../lib/useCountdown";
import { CharacterDialog } from "./CharacterDialog";
import styles from "./GameRole.module.css";

const NONE = "none";

/** GAME_ROLE_01 직업 확인·캐릭터 선택. 고른 캐릭터는 이 브라우저에만 남고 서버로 가지 않는다. */
export function GameRole() {
  const { state, actions } = useRoom();
  const { profile, save } = useProfile();
  const view = state.view!;
  const code = state.code ?? "";
  const remaining = useCountdown(state.deadline, state.clockOffset);
  const characters = profile?.characters ?? [];

  const [choice, setChoice] = useState<Exclude<Choice, null>>(() => {
    const saved = loadCharacter(code);
    return saved && (saved === NONE || characters.some((c) => c.id === saved)) ? saved : NONE;
  });
  const [ready, setReady] = useState(false);
  const [dialog, setDialog] = useState<{ open: boolean; character: Character | null }>({ open: false, character: null });
  const [dialogFailed, setDialogFailed] = useState(false);

  const role = view.you?.role;
  const teammates = (view.you?.teammates ?? []).map((id) => view.players.find((p) => p.id === id)?.name ?? id);
  const humans = view.players.filter((p) => !p.isAI).length;
  const ais = view.players.length - humans;

  const pick = (c: Exclude<Choice, null>) => {
    if (ready) return;
    setChoice(c);
    saveCharacter(code, c);
  };

  const confirmReady = () => {
    saveCharacter(code, choice);
    setReady(true);
    actions.ready();
  };

  const commit = (list: Character[]) => {
    if (!profile) return;
    if (!save({ nickname: profile.nickname, photo: profile.photo, characters: list })) {
      setDialogFailed(true);
      return;
    }
    setDialogFailed(false);
    setDialog((d) => ({ ...d, open: false }));
    if (choice !== NONE && !list.some((c) => c.id === choice)) pick(NONE);
  };
  const upsert = (c: Character) =>
    commit(characters.some((x) => x.id === c.id) ? characters.map((x) => (x.id === c.id ? c : x)) : [...characters, c]);
  const remove = (id: string) => commit(characters.filter((x) => x.id !== id));

  return (
    <PageShell
      title="게임 준비"
      action={
        <div className={styles.head}>
          <span className={styles.timer} aria-label="남은 시간">
            {remaining === null ? "" : `남은 시간 ${formatTime(remaining)}`}
          </span>
          <LeaveButton />
        </div>
      }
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

        <section aria-labelledby="char-title">
          <div className={styles.charHead}>
            <h2 id="char-title" className={styles.h2}>이번 판 캐릭터 <span className={ui.hint}>(나만 보임)</span></h2>
            <button
              type="button"
              className={ui.button}
              disabled={ready}
              onClick={() => {
                setDialogFailed(false);
                setDialog({ open: true, character: null });
              }}
            >
              + 새 캐릭터
            </button>
          </div>
          <ul className={styles.chars}>
            {characters.map((c) => (
              <li key={c.id} className={styles.char}>
                <button
                  type="button"
                  className={styles.charPick}
                  aria-pressed={choice === c.id}
                  disabled={ready}
                  onClick={() => pick(c.id)}
                >
                  <Avatar photo={c.photo} name={c.name} size={48} />
                  <span>{c.name}{choice === c.id && <Check size={14} aria-label="선택됨" />}</span>
                </button>
                <button
                  type="button"
                  className={`${ui.button} ${ui.ghost}`}
                  aria-label={`${c.name} 편집`}
                  disabled={ready}
                  onClick={() => {
                    setDialogFailed(false);
                    setDialog({ open: true, character: c });
                  }}
                >
                  편집
                </button>
              </li>
            ))}
            <li className={styles.char}>
              <button
                type="button"
                className={styles.charPick}
                aria-pressed={choice === NONE}
                disabled={ready}
                onClick={() => pick(NONE)}
              >
                <span>캐릭터 없이{choice === NONE && <Check size={14} aria-label="선택됨" />}</span>
              </button>
            </li>
          </ul>
        </section>

        <div className={styles.readyRow}>
          <ErrorLine error={state.lastError} />
          <button type="button" className={`${ui.button} ${ui.primary}`} disabled={ready} onClick={confirmReady}>
            {ready ? "준비 완료됨" : "준비 완료"}
          </button>
          <p className={ui.hint} data-testid="ready-note">
            {ready ? "다른 사람들을 기다리는 중이에요. " : ""}
            AI {ais}명은 이미 준비했어요. 사람 {humans}명이 모두 준비하면 첫 밤이 시작돼요.
          </p>
        </div>
      </div>

      <CharacterDialog
        open={dialog.open}
        character={dialog.character}
        onSave={upsert}
        onDelete={remove}
        onClose={() => setDialog((d) => ({ ...d, open: false }))}
        error={dialogFailed ? SAVE_FAILED_MESSAGE : null}
      />
    </PageShell>
  );
}
