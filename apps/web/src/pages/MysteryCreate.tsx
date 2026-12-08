import { useState, type FormEvent } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { PageShell } from "../components/PageShell";
import { Segmented } from "../components/Segmented";
import { TalkModeField } from "../components/TalkModeField";
import ui from "../components/ui.module.css";
import { NET_ERROR_TEXT } from "../lib/gameText";
import { createRoom, toNetError, type NetErrorCode } from "../lib/net";
import { useProfile } from "../lib/ProfileContext";
import { useRoom } from "../lib/RoomContext";
import { type Visibility } from "../lib/rooms";
import type { ScenarioCard } from "../lib/scenarios";
import { useScenarios } from "../lib/useScenarios";
import { DEFAULT_TALK_MODE, type TalkMode } from "../lib/talkMode";
import styles from "./RoomCreate.module.css";

const NAME_MAX = 20;

// 뒤로 링크·오류 문구 = 스토리 (사용자 2026-10-23 "이야기 고르기 … 말고 스토리 고르기로")
const back = { to: "/create/mystery", label: "스토리 고르기" };

/** 방 만들기 3단계(머더 미스터리): 고른 이야기로 방 설정 (사용자 2026-10-20). 이야기 목록은 서버에서 받는다 */
export function MysteryCreate() {
  const { id } = useParams();
  const scenarios = useScenarios();
  if (scenarios.status !== "ok") {
    return (
      <PageShell title="방 만들기" back={back}>
        {scenarios.status === "loading" ? (
          <p className={ui.hint} role="status">불러오는 중…</p>
        ) : (
          <p className={ui.error} role="alert">스토리를 불러오지 못했어요</p>
        )}
      </PageShell>
    );
  }
  const story = scenarios.list.find((s) => s.id === id);
  if (!story) {
    return (
      <PageShell title="방 만들기" back={back}>
        <p className={ui.hint}>없는 이야기예요</p>
      </PageShell>
    );
  }
  return <MysteryForm story={story} />;
}

function MysteryForm({ story }: { story: ScenarioCard }) {
  const navigate = useNavigate();
  const { profile } = useProfile();
  const { session } = useRoom();
  const [name, setName] = useState(story.title);
  const [visibility, setVisibility] = useState<Visibility>("public");
  const [password, setPassword] = useState("");
  const [capacity, setCapacity] = useState(story.players.max);
  const [talkMode, setTalkMode] = useState<TalkMode>(DEFAULT_TALK_MODE);
  const [busy, setBusy] = useState(false);
  const [touched, setTouched] = useState(false);
  const [failure, setFailure] = useState<NetErrorCode | null>(null);

  const nameLen = [...name.trim()].length;
  const nameError = nameLen < 1 || nameLen > NAME_MAX ? `방 이름은 1~${NAME_MAX}자로 입력해 주세요.` : null;
  const pwError = visibility === "private" && !/^\d{4}$/.test(password) ? "비밀번호는 숫자 4자리로 입력해 주세요." : null;
  const counts = Array.from({ length: story.players.max - story.players.min + 1 }, (_, i) => story.players.min + i);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setTouched(true);
    if (nameError || pwError || busy || !profile) return;
    setBusy(true);
    setFailure(null);
    try {
      const room = await createRoom(
        {
          kind: "mystery",
          name: name.trim(),
          visibility,
          ...(visibility === "private" ? { password } : {}),
          scenarioId: story.id,
          capacity,
          talkMode,
        },
        { id: profile.id, nickname: profile.nickname, photo: profile.photo },
      );
      await session.adopt(room);
      navigate(`/r/${session.getState().code}`);
    } catch (err) {
      setFailure(toNetError(err).code);
      setBusy(false);
    }
  };

  return (
    <PageShell title="방 만들기" back={back}>
      <form className={styles.form} noValidate onSubmit={submit}>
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
            <p className={touched && pwError ? ui.error : ui.hint} role="status">{touched && pwError ? pwError : "숫자 4자리"}</p>
          </div>
        )}

        <Segmented<string>
          name="capacity"
          legend="인원"
          value={String(capacity)}
          onChange={(v) => setCapacity(Number(v))}
          options={counts.map((c) => ({ value: String(c), label: `${c}명` }))}
        />

        <TalkModeField value={talkMode} onChange={setTalkMode} />

        <div className={styles.submit}>
          <p className={ui.error} role="alert">{failure ? NET_ERROR_TEXT[failure] : ""}</p>
          <button type="submit" className={`${ui.button} ${ui.primary}`} disabled={busy}>
            {busy ? "만드는 중…" : "방 만들기"}
          </button>
        </div>
      </form>
    </PageShell>
  );
}
