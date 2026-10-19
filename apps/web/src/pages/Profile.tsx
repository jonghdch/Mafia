import { Plus } from "lucide-react";
import { useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Avatar } from "../components/Avatar";
import { PageShell } from "../components/PageShell";
import { ProfileSetupDialog } from "../components/ProfileSetupDialog";
import ui from "../components/ui.module.css";
import { useProfile } from "../lib/ProfileContext";
import { LIMITS, SAVE_FAILED_MESSAGE, hasValidProfile, type Character } from "../lib/profile";
import { CharacterDialog } from "./CharacterDialog";
import styles from "./Profile.module.css";

/** next 는 같은 사이트 안의 경로만 허용한다. */
function safeNext(raw: string | null): string | null {
  if (raw && raw.startsWith("/") && !raw.startsWith("//") && !raw.includes("\\")) return raw;
  return null;
}

export function Profile() {
  const { profile, save } = useProfile();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const next = safeNext(params.get("next"));
  const valid = hasValidProfile(profile);

  const [editing, setEditing] = useState(false);
  const [characters, setCharacters] = useState<Character[]>(profile?.characters ?? []);
  const [dialogFailed, setDialogFailed] = useState(false);
  const [dialog, setDialog] = useState<{ open: boolean; character: Character | null }>({ open: false, character: null });

  // 사진·닉네임은 수정 창에서 저장한다. 예전 ?next= 링크로 왔으면 저장 뒤 그리로 보낸다.
  const onProfileSaved = () => {
    setEditing(false);
    if (next) navigate(next, { replace: true });
  };

  // 캐릭터는 편집 창에서 저장할 때 바로 저장한다. 닉네임·사진은 디스크에 있는 값을 그대로 둔다.
  const commitCharacters = (list: Character[]) => {
    if (!save({ nickname: profile?.nickname ?? "", photo: profile?.photo ?? null, characters: list })) {
      setDialogFailed(true);
      return;
    }
    setDialogFailed(false);
    setCharacters(list);
    setDialog((d) => ({ ...d, open: false }));
  };
  const upsert = (c: Character) =>
    commitCharacters(characters.some((x) => x.id === c.id) ? characters.map((x) => (x.id === c.id ? c : x)) : [...characters, c]);
  const remove = (id: string) => commitCharacters(characters.filter((x) => x.id !== id));
  const closeDialog = () => {
    setDialogFailed(false);
    setDialog((d) => ({ ...d, open: false }));
  };

  return (
    <PageShell title="프로필" back={{ to: "/", label: "뒤로" }}>
      <div className={styles.page}>
        <section className={styles.cardWrap} aria-label="내 프로필">
          <div className={styles.card}>
            <Avatar photo={valid ? profile.photo : null} name={valid ? profile.nickname : ""} size={112} />
            <p className={valid ? styles.cardName : styles.cardEmpty}>
              {valid ? profile.nickname : "프로필을 만들어 주세요"}
            </p>
          </div>
          <button type="button" className={ui.button} onClick={() => setEditing(true)}>
            {valid ? "수정" : "만들기"}
          </button>
        </section>

        <section className={styles.chars} aria-labelledby="chars-h">
          <div className={styles.charsHead}>
            <div>
              <h2 id="chars-h" className={styles.h2}>내 캐릭터</h2>
              <p className={ui.hint}>나만 보여요.</p>
            </div>
            <button
              type="button"
              className={ui.button}
              disabled={characters.length >= LIMITS.maxCharacters}
              onClick={() => {
                setDialogFailed(false);
                setDialog({ open: true, character: null });
              }}
            >
              <Plus size={16} aria-hidden="true" />
              추가
            </button>
          </div>
          {characters.length === 0 ? (
            <p className={styles.empty}>아직 만든 캐릭터가 없어요.</p>
          ) : (
            <ul className={styles.folders}>
              {characters.map((c) => (
                <li key={c.id}>
                  {/* 캐릭터 하나 = 이름이 적힌 서류철. 누르면 편집 창 */}
                  <button
                    type="button"
                    className={styles.folder}
                    aria-label={`${c.name} 편집`}
                    onClick={() => {
                      setDialogFailed(false);
                      setDialog({ open: true, character: c });
                    }}
                  >
                    <span className={styles.folderName}>{c.name}</span>
                    {c.intro && <span className={styles.folderIntro}>{c.intro}</span>}
                    <span className={styles.folderPhoto} aria-hidden="true">
                      <Avatar photo={c.photo} name={c.name} size={36} />
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <ProfileSetupDialog
        open={editing}
        onClose={() => setEditing(false)}
        onSaved={onProfileSaved}
        title={valid ? "프로필 수정" : "프로필 만들기"}
        submitLabel="저장"
        showCharacterHint={false}
      />

      <CharacterDialog
        open={dialog.open}
        character={dialog.character}
        onSave={upsert}
        onDelete={remove}
        onClose={closeDialog}
        error={dialogFailed ? SAVE_FAILED_MESSAGE : null}
      />
    </PageShell>
  );
}
