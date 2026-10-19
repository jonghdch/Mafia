import { useState } from "react";
import { useParams } from "react-router-dom";
import { PageShell } from "../components/PageShell";
import { Segmented } from "../components/Segmented";
import ui from "../components/ui.module.css";
import { type Visibility } from "../lib/rooms";
import { listScenarios } from "../lib/scenarios";
import styles from "./RoomCreate.module.css";

const NAME_MAX = 20;

/** 방장이 고른다 (사용자 2026-10-20): 팀전 = 다 같이 한 명 지목(중국식), 개인전 = 각자 적어 냄(서양식) */
type Match = "team" | "solo";
/** 어려움 = 범인 지목 뒤 결정적 증거·수법까지 맞혀야 이긴다(디셉션 규칙) */
type Difficulty = "normal" | "hard";

/**
 * 방 만들기 3단계(머더 미스터리): 고른 이야기로 방 설정 (사용자 2026-10-20).
 * 서버가 아직 머더 미스터리 방을 못 만들어서 [방 만들기]는 잠가 둔다.
 */
export function MysteryCreate() {
  const { id } = useParams();
  const story = listScenarios().find((s) => s.id === id);
  const [name, setName] = useState(() => story?.title ?? "");
  const [visibility, setVisibility] = useState<Visibility>("public");
  const [password, setPassword] = useState("");
  const [capacity, setCapacity] = useState(() => story?.players.max ?? 0);
  const [match, setMatch] = useState<Match>("team");
  const [difficulty, setDifficulty] = useState<Difficulty>("normal");
  const back = { to: "/create/mystery", label: "이야기 고르기" };

  if (!story) {
    return (
      <PageShell title="방 만들기" back={back}>
        <p className={ui.hint}>없는 이야기예요</p>
      </PageShell>
    );
  }

  const nameLen = [...name.trim()].length;
  const nameError = nameLen < 1 || nameLen > NAME_MAX ? `방 이름은 1~${NAME_MAX}자로 입력해 주세요.` : null;
  const counts = Array.from({ length: story.players.max - story.players.min + 1 }, (_, i) => story.players.min + i);

  return (
    <PageShell title="방 만들기" back={back}>
      <form className={styles.form} noValidate onSubmit={(e) => e.preventDefault()}>
        <div className={styles.preview}>
          <p className={styles.previewLabel}>이야기 · {story.theme.label}</p>
          <p>{story.title}</p>
        </div>

        <div className={ui.field}>
          <label className={ui.label} htmlFor="room-name">방 이름</label>
          <input id="room-name" className={ui.input} value={name} autoComplete="off" onChange={(e) => setName(e.target.value)} />
          <p className={ui.error} role="status" aria-live="polite">{nameError ?? ""}</p>
        </div>

        <Segmented<Visibility>
          name="visibility"
          legend="공개 설정"
          value={visibility}
          onChange={setVisibility}
          options={[
            { value: "public", label: "공개" },
            { value: "private", label: "비공개" },
          ]}
        />

        {visibility === "private" && (
          <div className={ui.field}>
            <label className={ui.label} htmlFor="room-pw">비밀번호</label>
            <input
              id="room-pw"
              className={`${ui.input} ${styles.pw}`}
              value={password}
              type="password"
              inputMode="numeric"
              autoComplete="off"
              maxLength={4}
              onChange={(e) => setPassword(e.target.value.replace(/\D/g, "").slice(0, 4))}
            />
            <p className={ui.hint}>숫자 4자리</p>
          </div>
        )}

        <Segmented<Match>
          name="match"
          legend="대결 방식"
          value={match}
          onChange={setMatch}
          options={[
            { value: "team", label: "팀전" },
            { value: "solo", label: "개인전" },
          ]}
        />
        <p className={ui.hint}>
          {match === "team" ? "다 같이 범인 한 명을 지목해요. 맞히면 범인 쪽을 뺀 모두가 이겨요." : "각자 범인을 적어 내요. 맞힌 사람만 이겨요."}
        </p>

        <Segmented<Difficulty>
          name="difficulty"
          legend="난이도"
          value={difficulty}
          onChange={setDifficulty}
          options={[
            { value: "normal", label: "보통" },
            { value: "hard", label: "어려움", locked: !story.hard },
          ]}
        />
        <p className={ui.hint}>
          {difficulty === "hard"
            ? "범인과 함께 결정적 증거·수법까지 맞혀야 이겨요."
            : story.hard
              ? "범인만 맞히면 돼요."
              : "범인만 맞히면 돼요. 이 이야기는 어려움을 지원하지 않아요."}
        </p>

        <Segmented<string>
          name="capacity"
          legend="정원"
          value={String(capacity)}
          onChange={(v) => setCapacity(Number(v))}
          options={counts.map((c) => ({ value: String(c), label: `${c}명` }))}
        />

        <div className={styles.submit}>
          <p className={ui.hint} role="status">곧 열려요</p>
          <button type="submit" className={`${ui.button} ${ui.primary}`} disabled>
            방 만들기
          </button>
        </div>
      </form>
    </PageShell>
  );
}
