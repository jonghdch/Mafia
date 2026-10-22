import { Lock, Plus } from "lucide-react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Avatar } from "../components/Avatar";
import { IdCard } from "../components/IdCard";
import { getExp } from "../lib/exp";
import { PageShell } from "../components/PageShell";
import ui from "../components/ui.module.css";
import { useProfile } from "../lib/ProfileContext";
import { userCode } from "../lib/auth";
import { safeNext } from "../lib/nav";
import { DEFAULT_TITLE, LIMITS, hasValidProfile, idNumber } from "../lib/profile";
import styles from "./Profile.module.css";

export function Profile() {
  const { profile, account, signOut } = useProfile();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const next = safeNext(params.get("next"));
  const valid = hasValidProfile(profile);
  const characters = profile.characters;
  // 게스트는 페르소나를 만들거나 고칠 수 없다 (사용자 2026-10-23 "로그인 버튼을 넣어 로그인 유도")
  const guest = profile.guest;

  // 예전 /profile?next= 링크로 왔으면 수정 페이지까지 그대로 넘긴다
  const editPath = next ? `/profile/edit?next=${encodeURIComponent(next)}` : "/profile/edit";

  return (
    <PageShell title="프로필" back={{ to: "/", label: "뒤로" }}>
      <div className={styles.page}>
        <section className={styles.cardWrap} aria-label="내 프로필">
          <IdCard
            agent={valid ? { id: profile.id, name: profile.nickname, photo: profile.photo, title: DEFAULT_TITLE } : null}
            code={userCode(profile)}
            exp={getExp()}
          />
          {/* 두 버튼을 합친 폭 = 카드 폭. 카드처럼 고정 */}
          <div className={styles.cardButtons}>
            <button type="button" className={ui.button} onClick={() => navigate(editPath)}>
              {valid ? "수정" : "만들기"}
            </button>
            {/* 공유(이미지 저장·복사·공유창)는 다음 작업에서 붙인다 */}
            <button type="button" className={ui.button} disabled title="준비 중이에요">
              프로필 공유
            </button>
          </div>
          {account && (
            <div className={styles.account}>
              <span className={styles.accountId}>{account.loginId}</span>
              <button type="button" className={`${ui.button} ${ui.ghost}`} onClick={signOut}>
                로그아웃
              </button>
            </div>
          )}
        </section>

        <section className={styles.chars} aria-labelledby="chars-h">
          <h2 id="chars-h" className={styles.h2}>내 페르소나</h2>
          {guest && (
            <div className={styles.locked}>
              <Lock size={16} aria-hidden="true" className={styles.lockIcon} />
              <p>게스트는 페르소나를 만들거나 고칠 수 없어요. 로그인하면 쓸 수 있어요.</p>
              <Link to="/login" className={`${ui.button} ${ui.primary}`}>
                로그인
              </Link>
            </div>
          )}
          <ul className={styles.folders} aria-labelledby="chars-h">
            {characters.map((c) => (
              <li key={c.id}>
                {/* 페르소나 하나 = 이름이 적힌 서류철. 누르면 페르소나 페이지 */}
                <button
                  type="button"
                  className={styles.folder}
                  aria-label={guest ? c.name : `${c.name} 편집`}
                  disabled={guest}
                  onClick={() => navigate(`/persona/${encodeURIComponent(c.id)}`)}
                >
                  {/* 탭에 페르소나 번호 (페르소나 페이지 문서 번호와 같은 값) */}
                  <span className={styles.folderNo} aria-hidden="true">
                    No.{idNumber(c.id)}
                  </span>
                  <span className={styles.folderName}>{c.name}</span>
                  {c.intro && <span className={styles.folderIntro}>{c.intro}</span>}
                  <span className={styles.folderPhoto} aria-hidden="true">
                    {/* 페르소나는 사진이 없으면 이름 첫 글자 대신 ? (사용자 2026-10-19) */}
                    <Avatar photo={c.photo} name="" size={42} shape="id" />
                  </span>
                </button>
              </li>
            ))}
            {/* 추가 버튼 = 점선 서류철. 상한에 닿으면 숨긴다 */}
            {!guest && characters.length < LIMITS.maxCharacters && (
              <li className={styles.addSlot}>
                <button
                  type="button"
                  className={styles.addFolder}
                  aria-label="페르소나 추가"
                  onClick={() => navigate("/persona/new")}
                >
                  <Plus size={28} aria-hidden="true" />
                </button>
              </li>
            )}
          </ul>
        </section>
      </div>
    </PageShell>
  );
}
