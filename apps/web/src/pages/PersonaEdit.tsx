import { useEffect, useRef, useState, type FormEvent, type MouseEvent, type ReactNode } from "react";
import { Link, Navigate, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { Dialog } from "../components/Dialog";
import { IdCard } from "../components/IdCard";
import { getExp } from "../lib/exp";
import { ImagePicker } from "../components/ImagePicker";
import { PersonaCard } from "../components/PersonaCard";
import { PageShell } from "../components/PageShell";
import ui from "../components/ui.module.css";
import { useProfile } from "../lib/ProfileContext";
import { userCode } from "../lib/auth";
import { getRecord } from "../lib/personaRecord";
import { safeNext } from "../lib/nav";
import {
  DEFAULT_TITLE,
  LIMITS,
  SAVE_FAILED_MESSAGE,
  idNumber,
  newId,
  validateCharacter,
  validateNickname,
  type Character,
} from "../lib/profile";
import styles from "./PersonaEdit.module.css";

const len = (s: string) => [...s].length;

/** 페르소나 파일 (PERSONA_EDIT_01). 같은 틀을 페르소나 보기·수정과 프로필 수정에 함께 쓴다. */
export function PersonaEdit({ mode }: { mode: "persona" | "profile" }) {
  const { profile } = useProfile();
  const { id } = useParams();
  const characters = profile?.characters ?? [];

  if (mode === "profile") return <EditForm key="profile" mode="profile" character={null} />;
  // 게스트는 페르소나를 만들거나 고칠 수 없다 → 프로필로 (사용자 2026-10-23 "페르소나 추가 및 수정은 불가능")
  if (profile.guest) return <Navigate to="/profile" replace />;
  if (id === undefined) {
    // 새로 만들기: 상한이면 열지 않고 프로필로 돌려보낸다
    if (characters.length >= LIMITS.maxCharacters) return <Navigate to="/profile" replace />;
    return <EditForm key="new" mode="persona" character={null} />;
  }
  const found = characters.find((c) => c.id === id);
  if (!found) {
    return (
      <PageShell title="페르소나" back={{ to: "/profile", label: "프로필" }}>
        <div className={styles.missing}>
          <p>찾을 수 없는 페르소나예요.</p>
          <Link to="/profile" className={ui.button}>
            프로필로
          </Link>
        </div>
      </PageShell>
    );
  }
  return <EditForm key={found.id} mode="persona" character={found} />;
}

/** 라벨 오른쪽에 글자 수, 입력칸 아래에 오류(없으면 안내). */
function Field({
  id,
  label,
  count,
  error,
  hint,
  children,
}: {
  id: string;
  label: string;
  count: string;
  error?: string | null;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div className={ui.field}>
      <div className={styles.labelRow}>
        <label className={ui.label} htmlFor={id}>
          {label}
        </label>
        <span id={`${id}-count`} className={ui.hint}>
          {count}
        </span>
      </div>
      {children}
      <p id={`${id}-msg`} className={error ? ui.error : `${ui.hint} ${styles.below}`} role="status" aria-live="polite">
        {error ?? hint ?? ""}
      </p>
    </div>
  );
}

function EditForm({ mode, character }: { mode: "persona" | "profile"; character: Character | null }) {
  const { profile, save } = useProfile();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const next = safeNext(params.get("next"));
  const isProfile = mode === "profile";
  const hadProfile = profile !== null && validateNickname(profile.nickname) === null;

  // 처음 값. 고친 게 있는지 비교할 때 쓴다
  const [initial] = useState(() =>
    isProfile
      ? { name: profile?.nickname ?? "", intro: "", personality: "", photo: profile?.photo ?? null }
      : {
          name: character?.name ?? "",
          intro: character?.intro ?? "",
          personality: character?.personality ?? "",
          photo: character?.photo ?? null,
        },
  );
  const [personaId] = useState(() => character?.id ?? newId());
  const [name, setName] = useState(initial.name);
  const [intro, setIntro] = useState(initial.intro);
  const [personality, setPersonality] = useState(initial.personality);
  const [photo, setPhoto] = useState<string | null>(initial.photo);
  const [touched, setTouched] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const [leaveTo, setLeaveTo] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const saving = useRef(false);

  const dirty =
    name !== initial.name || intro !== initial.intro || personality !== initial.personality || photo !== initial.photo;

  // 탭을 닫거나 새로고침할 때도 한 번 묻는다
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const personaErrors = validateCharacter({ name, intro, personality });
  const nicknameError = validateNickname(name);
  const valid = isProfile ? nicknameError === null : Object.keys(personaErrors).length === 0;
  const nameError = isProfile ? nicknameError : personaErrors.name;
  const shownNameError = touched || name.length > 0 ? nameError : null;

  const doneTo = isProfile && next ? next : "/profile";
  const onBack = (e: MouseEvent<HTMLAnchorElement>) => {
    if (!dirty) return;
    e.preventDefault();
    setLeaveTo("/profile");
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setTouched(true);
    if (!valid || saving.current) return;
    let ok: boolean;
    if (isProfile) {
      ok = save({ nickname: name, photo, characters: profile?.characters ?? [] });
    } else {
      const c: Character = { id: personaId, name: name.trim(), intro: intro.trim(), personality: personality.trim(), photo };
      const list = profile?.characters ?? [];
      const nextList = list.some((x) => x.id === c.id) ? list.map((x) => (x.id === c.id ? c : x)) : [...list, c];
      ok = save({ nickname: profile?.nickname ?? "", photo: profile?.photo ?? null, characters: nextList });
    }
    if (!ok) {
      setSaveFailed(true);
      return;
    }
    saving.current = true;
    navigate(doneTo);
  };

  const remove = () => {
    if (!character) return;
    const ok = save({
      nickname: profile?.nickname ?? "",
      photo: profile?.photo ?? null,
      characters: (profile?.characters ?? []).filter((x) => x.id !== character.id),
    });
    if (!ok) {
      setConfirmDelete(false);
      setSaveFailed(true);
      return;
    }
    navigate("/profile");
  };

  const title = isProfile ? (hadProfile ? "프로필 수정" : "프로필 만들기") : "페르소나";
  // 미리보기 카드: 입력하는 대로 바뀐다. 프로필 모드에서 닉네임이 비면 게스트 카드
  const agent = isProfile
    ? name.trim()
      ? { id: profile?.id ?? personaId, name: name.trim(), photo, title: DEFAULT_TITLE }
      : null
    : { id: personaId, name: name.trim() || "이름 없음", photo, title: intro.trim() };
  const number = isProfile ? "" : `No.${idNumber(personaId)}`;

  return (
    <PageShell title={title} back={{ to: "/profile", label: "프로필", onClick: onBack }} width="wide">
      <div className={styles.layout}>
        <section className={styles.preview} aria-label="요원증 미리보기">
          {isProfile ? (
            <IdCard agent={agent} code={userCode(profile)} exp={getExp()} />
          ) : (
            <PersonaCard
              id={personaId}
              name={name.trim() || "이름 없음"}
              photo={photo}
              title={DEFAULT_TITLE}
              intro={intro.trim()}
              userCode={userCode(profile)}
              record={getRecord(personaId)}
            />
          )}
          {/* 카드 폭(280px) 그대로 저장·삭제. 폼 밖이라 form 속성으로 제출한다 (사용자 2026-10-19) */}
          <div className={styles.cardButtons}>
            <button type="submit" form="persona-form" className={`${ui.button} ${ui.primary}`} disabled={!valid}>
              저장
            </button>
            {!isProfile && character && (
              <button type="button" className={`${ui.button} ${ui.danger} ${styles.delete}`} onClick={() => setConfirmDelete(true)}>
                삭제
              </button>
            )}
          </div>
          <p className={`${ui.error} ${styles.below}`} role="status" aria-live="polite">
            {saveFailed ? SAVE_FAILED_MESSAGE : ""}
          </p>
        </section>

        <form id="persona-form" className={styles.form} onSubmit={submit} noValidate>
          {/* 서류철을 펼친 문서. 탭에 종류, 오른쪽 위에 문서 번호 */}
          <div className={styles.sheet}>
            {/* 탭: 왼쪽 문서 번호(페르소나만), 오른쪽 끝에 종류 */}
            <span className={styles.tab}>
              {!isProfile && (
                <span className={styles.docNo} aria-hidden="true">
                  {number}
                </span>
              )}
              <span className={styles.tabLabel}>{isProfile ? "AGENT" : "PERSONA"}</span>
            </span>

            <div className={styles.head}>
              <ImagePicker photo={photo} name={isProfile ? name : ""} onChange={setPhoto} />
              <Field
                id="persona-name"
                label={isProfile ? "닉네임" : "이름"}
                count={
                  isProfile
                    ? `${LIMITS.nicknameMin}~${LIMITS.nicknameMax}자`
                    : `${LIMITS.charNameMin}~${LIMITS.charNameMax}자`
                }
                error={shownNameError}
              >
                <input
                  id="persona-name"
                  className={ui.input}
                  value={name}
                  autoComplete="off"
                  aria-describedby="persona-name-count persona-name-msg"
                  aria-invalid={shownNameError ? true : undefined}
                  onChange={(e) => setName(e.target.value)}
                  onBlur={() => setTouched(true)}
                />
              </Field>
            </div>

            {!isProfile && (
              <>
                <Field id="persona-intro" label="한 줄 소개" count={`${len(intro)} / ${LIMITS.introMax}`} error={personaErrors.intro}>
                  <input
                    id="persona-intro"
                    className={ui.input}
                    value={intro}
                    autoComplete="off"
                    aria-describedby="persona-intro-count persona-intro-msg"
                    aria-invalid={personaErrors.intro ? true : undefined}
                    onChange={(e) => setIntro(e.target.value)}
                  />
                </Field>

                <hr className={styles.rule} />

                <Field
                  id="persona-personality"
                  label="성격·말투"
                  count={`${len(personality)} / ${LIMITS.personalityMax}`}
                  error={personaErrors.personality}
                  hint="게임에서 이 페르소나로 말할 때 참고해요. 나만 볼 수 있어요."
                >
                  <textarea
                    id="persona-personality"
                    className={ui.input}
                    value={personality}
                    rows={5}
                    aria-describedby="persona-personality-count persona-personality-msg"
                    aria-invalid={personaErrors.personality ? true : undefined}
                    onChange={(e) => setPersonality(e.target.value)}
                  />
                </Field>
              </>
            )}
          </div>
        </form>
      </div>

      <Dialog open={leaveTo !== null} onClose={() => setLeaveTo(null)} title="저장하지 않고 나갈까요?">
        <p className={styles.dialogText}>고친 내용은 사라져요.</p>
        <div className={styles.footerRight}>
          <button type="button" className={ui.button} onClick={() => setLeaveTo(null)} data-autofocus>
            계속 고치기
          </button>
          <button
            type="button"
            className={`${ui.button} ${ui.danger}`}
            onClick={() => {
              const to = leaveTo ?? "/profile";
              setLeaveTo(null);
              navigate(to);
            }}
          >
            나가기
          </button>
        </div>
      </Dialog>

      <Dialog open={confirmDelete} onClose={() => setConfirmDelete(false)} title="페르소나 삭제">
        <p className={styles.dialogText}>이 페르소나를 삭제할까요? 되돌릴 수 없어요.</p>
        <div className={styles.footerRight}>
          <button type="button" className={ui.button} onClick={() => setConfirmDelete(false)} data-autofocus>
            취소
          </button>
          <button type="button" className={`${ui.button} ${ui.danger}`} onClick={remove}>
            삭제
          </button>
        </div>
      </Dialog>
    </PageShell>
  );
}
