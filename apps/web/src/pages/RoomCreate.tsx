import { Lock } from "lucide-react";
import { useState, type FormEvent, type KeyboardEvent } from "react";
import { useNavigate } from "react-router-dom";
import { PageShell } from "../components/PageShell";
import { Segmented } from "../components/Segmented";
import ui from "../components/ui.module.css";
import { NET_ERROR_TEXT, durationLabel } from "../lib/gameText";
import { createRoom, toNetError, type NetErrorCode } from "../lib/net";
import { useProfile } from "../lib/ProfileContext";
import { useRoom } from "../lib/RoomContext";
import {
  CAPACITIES,
  DEFAULT_ROOM_NAMES,
  MODES,
  MODE_LABEL,
  THEMES,
  compositionFor,
  type Capacity,
  type Visibility,
} from "../lib/rooms";
import { DAY_SEC_OPTIONS, DEFAULT_TIMES, NIGHT_SEC_OPTIONS, type GameMode } from "@mafia/engine";
import styles from "./RoomCreate.module.css";

const NAME_MAX = 20;

type ModeChoice = GameMode | "story";

// 설정 탭 3개 (사용자 2026-10-20)
const TABS = [
  { id: "general", label: "일반" },
  { id: "detail", label: "상세" },
  { id: "time", label: "시간" },
] as const;
type TabId = (typeof TABS)[number]["id"];

function LockedTag() {
  return (
    <span className={styles.lockedTag}>
      <Lock size={14} aria-hidden="true" />
      준비 중
    </span>
  );
}

export function RoomCreate() {
  const navigate = useNavigate();
  const { profile } = useProfile();
  const { session } = useRoom();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<NetErrorCode | null>(null);
  const [name, setName] = useState(
    () => DEFAULT_ROOM_NAMES[Math.floor(Math.random() * DEFAULT_ROOM_NAMES.length)] ?? "마피아는 이 안에 있다",
  );
  const [visibility, setVisibility] = useState<Visibility>("public");
  const [password, setPassword] = useState("");
  const [capacity, setCapacity] = useState<Capacity>(8);
  const [mode, setMode] = useState<GameMode>("classic");
  // 밤·낮 길이(초): 모드를 바꾸면 그 모드의 기본값으로 되돌린다
  const [nightSec, setNightSec] = useState<number>(DEFAULT_TIMES.classic.nightSec);
  const [daySec, setDaySec] = useState<number>(DEFAULT_TIMES.classic.daySec);
  const [soon, setSoon] = useState(false);
  const [touched, setTouched] = useState(false);
  const [tab, setTab] = useState<TabId>("general");

  const nameLen = [...name.trim()].length;
  const nameError = nameLen < 1 || nameLen > NAME_MAX ? `방 이름은 1~${NAME_MAX}자로 입력해 주세요.` : null;
  const pwError = visibility === "private" && !/^\d{4}$/.test(password) ? "비밀번호는 숫자 4자리예요." : null;
  const comp = compositionFor(mode, capacity);

  const onTabKey = (e: KeyboardEvent) => {
    const i = TABS.findIndex((t) => t.id === tab);
    const next =
      e.key === "ArrowRight" ? (i + 1) % TABS.length
      : e.key === "ArrowLeft" ? (i + TABS.length - 1) % TABS.length
      : e.key === "Home" ? 0
      : e.key === "End" ? TABS.length - 1
      : -1;
    if (next < 0) return;
    e.preventDefault();
    const id = TABS[next]!.id;
    setTab(id);
    document.getElementById(`create-tab-${id}`)?.focus();
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setTouched(true);
    // 이름·비밀번호는 일반 탭에 있다: 틀리면 그리로 돌아가 오류가 보이게 한다 (사용자 2026-10-20)
    if (nameError || pwError) setTab("general");
    if (nameError || pwError || busy || !profile) return;
    setBusy(true);
    setFailure(null);
    try {
      const room = await createRoom(
        {
          name: name.trim(),
          visibility,
          ...(visibility === "private" ? { password } : {}),
          mode,
          theme: THEMES[0].id,
          capacity,
          nightSec,
          daySec,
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
    <PageShell title="방 만들기" back={{ to: "/create", label: "모드 고르기" }}>
      <form onSubmit={submit} className={styles.form} noValidate>
        <div className={styles.tabs} role="tablist" aria-label="방 설정" onKeyDown={onTabKey}>
          {TABS.map((t) => (
            <button
              key={t.id}
              id={`create-tab-${t.id}`}
              type="button"
              role="tab"
              className={styles.tab}
              aria-selected={tab === t.id}
              aria-controls={`create-panel-${t.id}`}
              tabIndex={tab === t.id ? 0 : -1}
              onClick={() => setTab(t.id)}
            >
              <span>{t.label}</span>
            </button>
          ))}
        </div>

        <div id="create-panel-general" role="tabpanel" aria-labelledby="create-tab-general" hidden={tab !== "general"} className={styles.panel}>
          <div className={ui.field}>
            <label className={ui.label} htmlFor="room-name">방 이름</label>
            <input
              id="room-name"
              className={ui.input}
              value={name}
              autoComplete="off"
              aria-describedby="room-name-msg"
              aria-invalid={touched && nameError ? true : undefined}
              onChange={(e) => setName(e.target.value)}
            />
            <p id="room-name-msg" className={ui.error} role="status" aria-live="polite">
              {touched || name.length === 0 ? nameError ?? "" : ""}
            </p>
          </div>

          <div className={styles.pair}>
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

            <div className={styles.modeBlock}>
              {/* 마피아 / 머더 미스터리는 앞 단계 카드에서 고른다 (사용자 2026-10-20) */}
              <Segmented<ModeChoice>
                  name="mode"
                  legend="마피아 방식"
                  value={mode}
                  onChange={(m) => {
                    if (m === "story") return;
                    setMode(m);
                    setNightSec(DEFAULT_TIMES[m].nightSec);
                    setDaySec(DEFAULT_TIMES[m].daySec);
                    setSoon(false);
                  }}
                  onLockedClick={() => setSoon(true)}
                  options={[
                    ...MODES.map((m) => ({ value: m, label: MODE_LABEL[m] })),
                    { value: "story", label: "스토리", locked: true },
                  ]}
                />
              <p className={styles.soonNote} role="status" aria-live="polite">{soon ? "곧 열려요" : ""}</p>
            </div>

          </div>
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
                aria-describedby="room-pw-msg"
                aria-invalid={touched && pwError ? true : undefined}
                onChange={(e) => setPassword(e.target.value.replace(/\D/g, "").slice(0, 4))}
              />
              <p id="room-pw-msg" className={touched && pwError ? ui.error : ui.hint} role="status" aria-live="polite">
                {touched && pwError ? pwError : "숫자 4자리"}
              </p>
            </div>
          )}

          <Segmented<string>
            name="capacity"
            legend="정원"
            value={String(capacity)}
            onChange={(v) => setCapacity(Number(v) as Capacity)}
            options={CAPACITIES.map((c) => ({ value: String(c), label: `${c}명` }))}
          />

          <div className={styles.preview} aria-live="polite">
            <p className={styles.previewLabel}>직업 구성 미리보기 ({capacity}인)</p>
            <p data-testid="composition">
              마피아 {comp.mafia}
              {mode === "classic" && ` · 의사 ${comp.doctor} · 경찰 ${comp.police}`} · 시민 {comp.citizen}
            </p>
          </div>

        </div>
        <div id="create-panel-detail" role="tabpanel" aria-labelledby="create-tab-detail" hidden={tab !== "detail"} className={styles.panel}>
          {mode === "classic" && (
            <div className={styles.lockedRow} role="group" aria-labelledby="map-label">
              <span id="map-label" className={ui.label}>맵</span>
              <span className={styles.lockedBody}>
                <input type="checkbox" role="switch" className={styles.switch} disabled aria-label="맵 사용" />
                <span>끔</span>
                <LockedTag />
              </span>
            </div>
          )}

          <div className={styles.lockedRow} role="group" aria-labelledby="special-label">
            <span id="special-label" className={ui.label}>특수 규칙</span>
            <span className={styles.lockedBody}>
              <LockedTag />
              <span>암전 · 침묵 · 랜덤 버프/디버프</span>
            </span>
          </div>

          <Segmented<string>
            name="theme"
            legend="테마"
            value={THEMES[0].id}
            onChange={() => undefined}
            options={THEMES.map((t) => ({ value: t.id, label: t.label }))}
          />
        </div>
        <div id="create-panel-time" role="tabpanel" aria-labelledby="create-tab-time" hidden={tab !== "time"} className={styles.panel}>
          <div className={styles.times}>
            <div className={ui.field}>
              <label className={ui.label} htmlFor="room-night">밤 길이</label>
              <select id="room-night" className={ui.input} value={nightSec} onChange={(e) => setNightSec(Number(e.target.value))}>
                {NIGHT_SEC_OPTIONS.map((v) => (
                  <option key={v} value={v}>밤 {durationLabel(v)}</option>
                ))}
              </select>
            </div>
            <div className={ui.field}>
              <label className={ui.label} htmlFor="room-day">낮 길이</label>
              <select id="room-day" className={ui.input} value={daySec} onChange={(e) => setDaySec(Number(e.target.value))}>
                {DAY_SEC_OPTIONS.map((v) => (
                  <option key={v} value={v}>낮 {durationLabel(v)}</option>
                ))}
              </select>
            </div>
          </div>

        </div>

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
