import { useEffect, useRef, useState, type FormEvent } from "react";
import { Segmented } from "../components/Segmented";
import { TalkModeField } from "../components/TalkModeField";
import type { TalkMode } from "../lib/talkMode";
import ui from "../components/ui.module.css";
import { gameErrorText } from "../lib/gameText";
import type { Visibility } from "../lib/net";
import { useRoom } from "../lib/RoomContext";
import type { RoomSettings, RoomState } from "../lib/roomSession";
import { MafiaRoomForm, type MafiaRoomValues } from "./MafiaRoomForm";
import createStyles from "./RoomCreate.module.css";
import styles from "./RoomEdit.module.css";

/** 방 만들기와 같은 이름 길이 */
const NAME_MAX = 20;

type Values = Omit<MafiaRoomValues, "mode" | "roles"> & { mode?: MafiaRoomValues["mode"]; roles?: MafiaRoomValues["roles"]; talkMode?: TalkMode };

/** 지금 상태와 다른 값만 보낸다. 비공개인 채로 비밀번호를 비우면 그대로 */
function diff(state: RoomState, v: Values, mystery: boolean): RoomSettings {
  const out: RoomSettings = {};
  if (v.name !== state.name) out.name = v.name;
  if (v.visibility !== state.visibility) out.visibility = v.visibility;
  if (v.visibility === "private" && v.password !== "") {
    out.visibility = "private";
    out.password = v.password;
  }
  if (v.capacity !== state.capacity) out.capacity = v.capacity;
  if (!mystery) {
    if (v.mode && v.mode !== state.mode) out.mode = v.mode;
    if (v.nightSec !== state.nightSec) out.nightSec = v.nightSec;
    if (v.daySec !== state.daySec) out.daySec = v.daySec;
    if (v.roles !== undefined && JSON.stringify(v.roles) !== JSON.stringify(state.roles)) out.roles = v.roles;
  }
  if (mystery && v.talkMode && v.talkMode !== state.talkMode) out.talkMode = v.talkMode;
  return out;
}

/**
 * 대기실 안 방 수정 (ROOM_LOBBY_01 v1.61, 방장만). 방 제목·설정 줄은 그대로 두고 그 아래에 방 만들기 양식이 뜬다
 * (사용자 2026-10-21 "수정 페이지 이동이 아니라 … 유지한 채 아래에는 [방 만들기 양식]가 뜨게").
 * 마피아 = 방 만들기와 같은 양식(일반·상세·시간 탭), 머더 미스터리 = 이름·공개·비밀번호·정원.
 * 바뀐 값만 보낸다. 서버가 반영하면 `onDone`, 거절하면 양식 아래 오류.
 */
export function RoomEditPanel({ onDone }: { onDone: () => void }) {
  const { state, actions } = useRoom();
  const mystery = state.kind === "mystery";
  // 보낸 값. 서버 상태가 이 값이 되면 닫는다
  const sent = useRef<RoomSettings | null>(null);
  const errorAtSend = useRef<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const s = sent.current;
    if (!s) return;
    if (state.lastError && state.lastError.n !== errorAtSend.current) {
      sent.current = null;
      setError(gameErrorText(state.lastError.code));
      return;
    }
    const done =
      (s.name === undefined || s.name === state.name) &&
      (s.visibility === undefined || s.visibility === state.visibility) &&
      (s.mode === undefined || s.mode === state.mode) &&
      (s.capacity === undefined || s.capacity === state.capacity) &&
      (s.nightSec === undefined || s.nightSec === state.nightSec) &&
      (s.daySec === undefined || s.daySec === state.daySec) &&
      (s.roles === undefined || JSON.stringify(s.roles) === JSON.stringify(state.roles)) &&
      (s.talkMode === undefined || s.talkMode === state.talkMode);
    if (done) {
      sent.current = null;
      onDone();
    }
  }, [state, onDone]);

  // 지금 앉은 사람+클론보다 작게는 못 줄인다
  const minCap = Math.max(state.minPlayers, state.seats.length);
  const capacities = Array.from({ length: Math.max(0, state.maxPlayers - minCap + 1) }, (_, i) => minCap + i);

  const save = (v: Values) => {
    const out = diff(state, v, mystery);
    if (Object.keys(out).length === 0) return onDone();
    setError(null);
    actions.setRoom(out);
    // 비밀번호만 바꾸면 상태에 보이는 변화가 없다 → 보내고 닫는다 (거절되면 대기실 오류 줄에 뜬다)
    const visible = Object.keys(out).some((k) => k !== "password" && !(k === "visibility" && out.visibility === state.visibility));
    if (!visible) return onDone();
    sent.current = out;
    errorAtSend.current = state.lastError?.n ?? null;
  };

  if (!mystery) {
    return (
      <MafiaRoomForm
        initial={{ name: state.name, visibility: state.visibility, mode: state.mode === "basic" ? "basic" : "classic", capacity: state.capacity, nightSec: state.nightSec, daySec: state.daySec, roles: state.roles }}
        capacities={capacities}
        keepPassword={state.visibility === "private"}
        submitLabel="저장"
        failure={error}
        onSubmit={save}
        onCancel={onDone}
      />
    );
  }
  return <MysteryEditForm capacities={capacities} error={error} onSave={save} onCancel={onDone} />;
}

/** 머더 미스터리 방: 이름·공개·비밀번호·정원 (이야기는 바꾸지 않는다) */
function MysteryEditForm({ capacities, error, onSave, onCancel }: { capacities: number[]; error: string | null; onSave: (v: Values) => void; onCancel: () => void }) {
  const { state } = useRoom();
  const [name, setName] = useState(state.name);
  const [visibility, setVisibility] = useState<Visibility>(state.visibility);
  const [password, setPassword] = useState("");
  const [capacity, setCapacity] = useState(state.capacity);
  const [talkMode, setTalkMode] = useState<TalkMode>(state.talkMode);
  const [touched, setTouched] = useState(false);

  const nameLen = [...name.trim()].length;
  const nameError = nameLen < 1 || nameLen > NAME_MAX ? `방 이름은 1~${NAME_MAX}자로 입력해 주세요.` : null;
  const keepPw = state.visibility === "private" && password === "";
  const pwError = visibility === "private" && !keepPw && !/^\d{4}$/.test(password) ? "비밀번호는 숫자 4자리로 입력해 주세요." : null;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setTouched(true);
    if (nameError || pwError) return;
    onSave({ name: name.trim(), visibility, password, capacity, nightSec: state.nightSec, daySec: state.daySec, talkMode });
  };

  return (
    <form className={styles.form} onSubmit={submit} noValidate>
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
          {touched ? nameError ?? "" : ""}
        </p>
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
            className={`${ui.input} ${createStyles.pw}`}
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
            {touched && pwError ? pwError : state.visibility === "private" ? "비워 두면 지금 비밀번호 그대로예요." : "숫자 4자리"}
          </p>
        </div>
      )}
      <Segmented<string>
        name="capacity"
        legend="인원"
        value={String(capacity)}
        onChange={(v) => setCapacity(Number(v))}
        options={capacities.map((c) => ({ value: String(c), label: `${c}명` }))}
      />
      <TalkModeField value={talkMode} onChange={setTalkMode} />
      <div className={createStyles.submit}>
        <p className={ui.error} role="alert">{error ?? ""}</p>
        <button type="button" className={ui.button} onClick={onCancel}>취소</button>
        <button type="submit" className={`${ui.button} ${ui.primary}`}>저장</button>
      </div>
    </form>
  );
}
