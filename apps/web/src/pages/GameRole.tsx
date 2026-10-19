import { useState } from "react";
import { CardCarousel, type CarouselItem } from "../components/CardCarousel";
import { IdCard } from "../components/IdCard";
import { getExp } from "../lib/exp";
import { PersonaCard } from "../components/PersonaCard";
import { ErrorLine } from "../components/ErrorLine";
import { LeaveButton } from "../components/LeaveButton";
import { PageShell } from "../components/PageShell";
import { SpectatorLeave } from "../components/SpectatorLeave";
import ui from "../components/ui.module.css";
import { userCode } from "../lib/auth";
import { loadCharacter, saveCharacter, type Choice } from "../lib/characterChoice";
import { getRecord } from "../lib/personaRecord";
import { ROLE_DESC, ROLE_LABEL, formatTime } from "../lib/gameText";
import { DEFAULT_TITLE, SAVE_FAILED_MESSAGE, type Character } from "../lib/profile";
import { useProfile } from "../lib/ProfileContext";
import { useRoom } from "../lib/RoomContext";
import { useCountdown } from "../lib/useCountdown";
import { CharacterDialog } from "./CharacterDialog";
import styles from "./GameRole.module.css";

/** "none" = 페르소나 없이 내 프로필 그대로 (사용자 2026-10-19) */
const NONE = "none";

/** 가운데 프로필 기준으로 페르소나를 양옆에 번갈아 놓는다: 오른쪽 1·3·5번째, 왼쪽 2·4번째 */
function sideBySide<T>(list: T[]): { left: T[]; right: T[] } {
  return { left: list.filter((_, i) => i % 2 === 1).reverse(), right: list.filter((_, i) => i % 2 === 0) };
}

/** GAME_ROLE_01 직업 확인·페르소나 선택. 고른 페르소나는 이 브라우저에만 남고 서버로 가지 않는다. */
export function GameRole() {
  const { state } = useRoom();
  return state.spectator ? <SpectatorRole /> : <PlayerRole />;
}

/** 관전자는 직업·페르소나·준비 없이 기다리기만 한다 (사용자 2026-10-20) */
function SpectatorRole() {
  const { state } = useRoom();
  const remaining = useCountdown(state.deadline, state.clockOffset);
  return (
    <PageShell
      title="게임 준비"
      action={
        <div className={styles.head}>
          <span className={styles.timer} aria-label="남은 시간">
            {remaining === null ? "" : `남은 시간 ${formatTime(remaining)}`}
          </span>
          <SpectatorLeave />
        </div>
      }
    >
      <p className={ui.hint} role="status">참가자들이 직업을 확인하는 중이에요</p>
    </PageShell>
  );
}

function PlayerRole() {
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

  const code14 = userCode(profile);
  const personaItem = (c: Character): CarouselItem => ({
    key: c.id,
    label: c.name,
    card: (
      <PersonaCard id={c.id} name={c.name} photo={c.photo} title={DEFAULT_TITLE} intro={c.intro} userCode={code14} record={getRecord(c.id)} flippable={false} />
    ),
  });
  const profileItem: CarouselItem = {
    key: NONE,
    label: "내 프로필",
    card: (
      <IdCard
        agent={profile ? { id: profile.id, name: profile.nickname, photo: profile.photo, title: DEFAULT_TITLE } : null}
        code={code14}
        exp={getExp()}
      />
    ),
  };
  const { left, right } = sideBySide(characters);
  const items = [...left.map(personaItem), profileItem, ...right.map(personaItem)];
  const picked = characters.find((c) => c.id === choice) ?? null;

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
  // 모두 준비해 첫 밤이 시작되기 전까지는 취소할 수 있다 (사용자 2026-10-19)
  const cancelReady = () => {
    setReady(false);
    actions.unready();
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

        <section aria-labelledby="char-title" className={styles.charSection}>
          <div className={styles.charHead}>
            <h2 id="char-title" className={styles.h2}>이번 판 페르소나 <span className={ui.hint}>(나만 보임)</span></h2>
            <button
              type="button"
              className={ui.button}
              disabled={ready}
              onClick={() => {
                setDialogFailed(false);
                setDialog({ open: true, character: null });
              }}
            >
              + 새 페르소나
            </button>
          </div>
          {/* 가운데 = 내 프로필(기본), 양옆 = 페르소나 앞면. 넘겨서 가운데 온 카드로 정한다 (사용자 2026-10-19) */}
          <CardCarousel label="페르소나" items={items} value={choice} onChange={(k) => pick(k)} disabled={ready} />
          <div className={styles.pickRow}>
            <span className={styles.pickName}>{picked ? picked.name : "내 프로필"}</span>
            {/* 이름과 [수정] 사이 빨간 세로선 (사용자 2026-10-20) */}
            {picked && <span className={styles.pickDivider} aria-hidden="true" />}
            {picked && (
              <button
                type="button"
                className={`${ui.button} ${ui.ghost}`}
                aria-label={`${picked.name} 수정`}
                disabled={ready}
                onClick={() => {
                  setDialogFailed(false);
                  setDialog({ open: true, character: picked });
                }}
              >
                수정
              </button>
            )}
          </div>
        </section>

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
