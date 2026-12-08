import { Lock, Minus, Plus } from "lucide-react";
import { useState, type FormEvent, type KeyboardEvent } from "react";
import { Segmented } from "../components/Segmented";
import { TimeWheel } from "../components/TimeWheel";
import ui from "../components/ui.module.css";
import { durationLabel } from "../lib/gameText";
import { MODES, MODE_LABEL, THEMES, compositionFor, type Capacity, type Visibility } from "../lib/rooms";
import { DAY_SEC_OPTIONS, DEFAULT_TIMES, NIGHT_SEC_OPTIONS, rolesFit, type GameMode, type SpecialRoles } from "@mafia/engine";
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

export interface MafiaRoomValues {
  name: string;
  visibility: Visibility;
  /** 비공개일 때. 빈 문자열 = (수정에서) 지금 비밀번호 그대로 */
  password: string;
  mode: GameMode;
  capacity: number;
  nightSec: number;
  daySec: number;
  /** 직접 정한 직업 구성. null = 인원표(기본값) */
  roles: SpecialRoles | null;
}

interface Props {
  initial: Omit<MafiaRoomValues, "password">;
  /** 고를 수 있는 정원 */
  capacities: readonly number[];
  /** 이미 비공개인 방을 고칠 때: 비밀번호를 비워 두면 그대로 */
  keepPassword?: boolean;
  submitLabel: string;
  busy?: boolean;
  /** 아래 오류 줄 */
  failure?: string | null;
  onSubmit(values: MafiaRoomValues): void;
  /** 있으면 [취소] 버튼 (방 수정) */
  onCancel?: () => void;
}

/** 인원표의 마피아·의사·경찰 */
function defaultRoles(mode: GameMode, capacity: number): SpecialRoles {
  const c = compositionFor(mode, capacity as Capacity);
  return { mafia: c.mafia, doctor: c.doctor, police: c.police };
}
const sameRoles = (a: SpecialRoles, b: SpecialRoles) => a.mafia === b.mafia && a.doctor === b.doctor && a.police === b.police;

const ROLE_ROWS = [
  { key: "mafia", label: "마피아" },
  { key: "doctor", label: "의사" },
  { key: "police", label: "경찰" },
] as const;

/**
 * 직업 구성: 인원표가 기본값이고 방장이 고친다 (사용자 2026-10-21 "미리보기 말고 기본 값을 저렇게 제공하고 방장이 수정할 수 있게 해").
 * 마피아·의사·경찰만 [−]/[+], 시민은 나머지. 한 번 누른 결과가 rolesFit 을 깨면 그 버튼은 꺼진다.
 */
function RoleMix({ mode, capacity, roles, onChange }: { mode: GameMode; capacity: number; roles: SpecialRoles; onChange: (r: SpecialRoles) => void }) {
  const base = defaultRoles(mode, capacity);
  const citizen = capacity - roles.mafia - roles.doctor - roles.police;
  const rows = mode === "classic" ? ROLE_ROWS : ROLE_ROWS.slice(0, 1);
  const step = (key: keyof SpecialRoles, d: number) => ({ ...roles, [key]: roles[key] + d });
  return (
    // 상자 없이 다른 항목처럼 (사용자 2026-10-21 "컨테이너 박스 안에 직업 구성 넣지 마")
    <div role="group" aria-labelledby="role-mix-label">
      <div className={styles.mixHead}>
        <span id="role-mix-label" className={ui.label}>직업 구성</span>
        {!sameRoles(roles, base) && (
          <button type="button" className={`${ui.button} ${ui.ghost} ${styles.mixReset}`} onClick={() => onChange(base)}>
            기본값으로
          </button>
        )}
      </div>
      <div className={styles.mix} data-testid="composition">
        {rows.map(({ key, label }) => {
          const down = step(key, -1);
          const up = step(key, 1);
          return (
            <span key={key} className={styles.mixItem} data-role={label} data-count={roles[key]}>
              <span>{label}</span>
              <button type="button" className={styles.mixBtn} aria-label={`${label} 줄이기`} disabled={!rolesFit(mode, down, capacity)} onClick={() => onChange(down)}>
                <Minus size={14} aria-hidden="true" />
              </button>
              <span className={styles.mixCount} aria-live="polite">{roles[key]}</span>
              <button type="button" className={styles.mixBtn} aria-label={`${label} 늘리기`} disabled={!rolesFit(mode, up, capacity)} onClick={() => onChange(up)}>
                <Plus size={14} aria-hidden="true" />
              </button>
            </span>
          );
        })}
        <span className={styles.mixItem} data-role="시민" data-count={citizen}>
          <span>시민</span>
          <span className={styles.mixCount}>{citizen}</span>
        </span>
      </div>
      <p className={ui.hint}>설정한 정원보다 적은 인원으로 시작하면 시민 배역 수가 줄어들어요.</p>
    </div>
  );
}

function LockedTag() {
  return (
    <span className={styles.lockedTag}>
      <Lock size={14} aria-hidden="true" />
      준비 중
    </span>
  );
}

/**
 * 마피아 방 설정 양식: 일반·상세·시간 탭. 방 만들기(ROOM_CREATE_01)와 대기실의 방 수정(ROOM_LOBBY_01 v1.61)이 같이 쓴다
 * (사용자 2026-10-21 "방 제목·설정 줄을 유지한 채 아래에는 방 만들기 양식이 뜨게").
 */
export function MafiaRoomForm({ initial, capacities, keepPassword = false, submitLabel, busy = false, failure, onSubmit, onCancel }: Props) {
  const [name, setName] = useState(initial.name);
  const [visibility, setVisibility] = useState<Visibility>(initial.visibility);
  const [password, setPassword] = useState("");
  const [capacity, setCapacity] = useState(initial.capacity);
  const [mode, setMode] = useState<GameMode>(initial.mode);
  // 밤·낮 길이(초): 모드를 바꾸면 그 모드의 기본값으로 되돌린다
  const [nightSec, setNightSec] = useState(initial.nightSec);
  const [daySec, setDaySec] = useState(initial.daySec);
  // 직업 구성. 인원·방식을 바꾸면 그 인원표로 돌아간다
  const [roles, setRoles] = useState<SpecialRoles>(() => initial.roles ?? defaultRoles(initial.mode, initial.capacity));
  const [soon, setSoon] = useState(false);
  const [touched, setTouched] = useState(false);
  const [tab, setTab] = useState<TabId>("general");

  const nameLen = [...name.trim()].length;
  const nameError = nameLen < 1 || nameLen > NAME_MAX ? `방 이름은 1~${NAME_MAX}자로 입력해 주세요.` : null;
  const pwBlankOk = keepPassword && password === "";
  const pwError = visibility === "private" && !pwBlankOk && !/^\d{4}$/.test(password) ? "비밀번호는 숫자 4자리로 입력해 주세요." : null;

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

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setTouched(true);
    // 이름·비밀번호는 일반 탭에 있다: 틀리면 그리로 돌아가 오류가 보이게 한다 (사용자 2026-10-20)
    if (nameError || pwError) setTab("general");
    if (nameError || pwError || busy) return;
    onSubmit({ name: name.trim(), visibility, password, mode, capacity, nightSec, daySec, roles: sameRoles(roles, defaultRoles(mode, capacity)) ? null : roles });
  };

  return (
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

      {/* 세 탭을 한 칸에 겹쳐 두어 가장 긴 탭(일반) 높이를 같이 쓴다: 탭을 바꿔도 아래 버튼이 그 자리 (사용자 2026-10-21) */}
      <div className={styles.panels}>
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
                legend="마피아 모드"
                value={mode}
                onChange={(m) => {
                  if (m === "story") return;
                  setMode(m);
                  setRoles(defaultRoles(m, capacity));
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
                {touched && pwError ? pwError : keepPassword ? "비워 두면 지금 비밀번호 그대로예요." : "숫자 4자리"}
              </p>
            </div>
          )}

          <Segmented<string>
            name="capacity"
            legend="인원"
            value={String(capacity)}
            onChange={(v) => {
              setCapacity(Number(v));
              setRoles(defaultRoles(mode, Number(v)));
            }}
            options={capacities.map((c) => ({ value: String(c), label: `${c}명` }))}
          />

          <RoleMix mode={mode} capacity={capacity} roles={roles} onChange={setRoles} />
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

          {/* 테마도 준비 중으로 잠근다. 지금은 안개 마을 하나 (사용자 2026-10-21) */}
          <div className={styles.lockedRow} role="group" aria-labelledby="theme-label">
            <span id="theme-label" className={ui.label}>테마</span>
            <span className={styles.lockedBody}>
              <span>{THEMES[0].label}</span>
              <LockedTag />
            </span>
          </div>
        </div>
        <div id="create-panel-time" role="tabpanel" aria-labelledby="create-tab-time" hidden={tab !== "time"} className={styles.panel}>
          {/* 휠로 고른다 (사용자 2026-10-21 "밤 시간 낮 시간으로 바꾸고 … 위 아래로 스크롤 또는 잡아 올리고 내리는 형식으로") */}
          <div className={styles.times}>
            <TimeWheel id="room-night" label="밤 시간" options={NIGHT_SEC_OPTIONS} value={nightSec} onChange={setNightSec} format={durationLabel} />
            <TimeWheel id="room-day" label="낮 시간" options={DAY_SEC_OPTIONS} value={daySec} onChange={setDaySec} format={durationLabel} />
          </div>
        </div>
      </div>

      <div className={styles.submit}>
        <p className={ui.error} role="alert">{failure ?? ""}</p>
        {onCancel && (
          <button type="button" className={ui.button} onClick={onCancel}>취소</button>
        )}
        <button type="submit" className={`${ui.button} ${ui.primary}`} disabled={busy}>
          {submitLabel}
        </button>
      </div>
    </form>
  );
}
