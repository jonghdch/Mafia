import { useState, type ReactNode } from "react";
import { CardCarousel, type CarouselItem } from "./CardCarousel";
import { IdCard } from "./IdCard";
import { PersonaCard } from "./PersonaCard";
import ui from "./ui.module.css";
import { userCode } from "../lib/auth";
import type { Choice } from "../lib/characterChoice";
import { getExp } from "../lib/exp";
import { getRecord } from "../lib/personaRecord";
import { DEFAULT_TITLE, SAVE_FAILED_MESSAGE, type Character } from "../lib/profile";
import { useProfile } from "../lib/ProfileContext";
import { CharacterDialog } from "../pages/CharacterDialog";
import styles from "../pages/GameRole.module.css";

/** "none" = 페르소나 없이 내 프로필 그대로 (사용자 2026-10-19) */
export const NONE = "none";

/** 가운데 프로필 기준으로 페르소나를 양옆에 번갈아 놓는다: 오른쪽 1·3·5번째, 왼쪽 2·4번째 */
function sideBySide<T>(list: T[]): { left: T[]; right: T[] } {
  return { left: list.filter((_, i) => i % 2 === 1).reverse(), right: list.filter((_, i) => i % 2 === 0) };
}

interface Props {
  /** 제목 옆 안내 (마피아 "나만 보임" / 머더 미스터리 "모두에게 보임") */
  note: ReactNode;
  choice: Exclude<Choice, null>;
  onPick(choice: Exclude<Choice, null>): void;
  /** 준비한 뒤에는 바꾸지 못한다 */
  disabled: boolean;
}

/**
 * 이번 판 페르소나 고르기: 가운데 = 내 프로필(기본), 양옆 = 페르소나 앞면. 넘겨서 가운데 온 카드로 정한다 (사용자 2026-10-19).
 * 마피아 게임 준비(GAME_ROLE_01)와 머더 미스터리 배역 확인(MM_ROLE_01)이 같이 쓴다.
 */
export function PersonaPicker({ note, choice, onPick, disabled }: Props) {
  const { profile, save } = useProfile();
  const characters = profile?.characters ?? [];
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

  const commit = (list: Character[]) => {
    if (!profile) return;
    if (!save({ nickname: profile.nickname, photo: profile.photo, characters: list })) {
      setDialogFailed(true);
      return;
    }
    setDialogFailed(false);
    setDialog((d) => ({ ...d, open: false }));
    if (choice !== NONE && !list.some((c) => c.id === choice)) onPick(NONE);
  };
  const upsert = (c: Character) =>
    commit(characters.some((x) => x.id === c.id) ? characters.map((x) => (x.id === c.id ? c : x)) : [...characters, c]);
  const remove = (id: string) => commit(characters.filter((x) => x.id !== id));

  return (
    <section aria-labelledby="char-title" className={styles.charSection}>
      <div className={styles.charHead}>
        <h2 id="char-title" className={styles.h2}>이번 판 페르소나 <span className={ui.hint}>{note}</span></h2>
        <button
          type="button"
          className={ui.button}
          disabled={disabled}
          onClick={() => {
            setDialogFailed(false);
            setDialog({ open: true, character: null });
          }}
        >
          + 새 페르소나
        </button>
      </div>
      <CardCarousel label="페르소나" items={items} value={choice} onChange={(k) => !disabled && onPick(k)} disabled={disabled} />
      <div className={styles.pickRow}>
        <span className={styles.pickName}>{picked ? picked.name : "내 프로필"}</span>
        {/* 이름과 [수정] 사이 빨간 세로선 (사용자 2026-10-20) */}
        {picked && <span className={styles.pickDivider} aria-hidden="true" />}
        {picked && (
          <button
            type="button"
            className={`${ui.button} ${ui.ghost}`}
            aria-label={`${picked.name} 수정`}
            disabled={disabled}
            onClick={() => {
              setDialogFailed(false);
              setDialog({ open: true, character: picked });
            }}
          >
            수정
          </button>
        )}
      </div>
      <CharacterDialog
        open={dialog.open}
        character={dialog.character}
        onSave={upsert}
        onDelete={remove}
        onClose={() => setDialog((d) => ({ ...d, open: false }))}
        error={dialogFailed ? SAVE_FAILED_MESSAGE : null}
      />
    </section>
  );
}
