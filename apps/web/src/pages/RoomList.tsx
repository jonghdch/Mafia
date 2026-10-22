import { Lock } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Dialog } from "../components/Dialog";
import { PageShell } from "../components/PageShell";
import { Segmented } from "../components/Segmented";
import ui from "../components/ui.module.css";
import { NET_ERROR_TEXT } from "../lib/gameText";
import { joinByCode, listRooms, spectatorsFull, toNetError, type NetErrorCode } from "../lib/net";
import { useProfile } from "../lib/ProfileContext";
import { CODE_PATTERN, MODES, MODE_LABEL, STATUS_LABEL, modeLabel, type RoomListing } from "../lib/rooms";
import { useRoom } from "../lib/RoomContext";
import styles from "./RoomList.module.css";

type Tab = "all" | "public" | "private";
type Load = { kind: "loading" } | { kind: "error" } | { kind: "ready"; rooms: RoomListing[] };
const ALL = "all";
const POLL_MS = 3000;

/** 목록을 3초마다 다시 받는다. 탭이 가려져 있는 동안은 멈춘다. 한 번 받은 뒤의 일시 오류는 이전 목록을 그대로 둔다. */
function useRoomList() {
  const [load, setLoad] = useState<Load>({ kind: "loading" });
  const loaded = useRef(false);

  const fetchOnce = useCallback(async (signal?: AbortSignal) => {
    try {
      const rooms = await listRooms(signal);
      loaded.current = true;
      setLoad({ kind: "ready", rooms });
    } catch (e) {
      if ((e as { name?: string }).name === "AbortError") return;
      if (!loaded.current) setLoad({ kind: "error" });
    }
  }, []);

  useEffect(() => {
    const ctl = new AbortController();
    let timer: ReturnType<typeof setInterval> | undefined;
    const start = () => {
      void fetchOnce(ctl.signal);
      timer = setInterval(() => void fetchOnce(ctl.signal), POLL_MS);
    };
    const stop = () => {
      clearInterval(timer);
      timer = undefined;
    };
    const onVisibility = () => {
      if (document.hidden) stop();
      else if (!timer) start();
    };
    if (!document.hidden) start();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      ctl.abort();
      stop();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [fetchOnce]);

  const retry = useCallback(() => {
    loaded.current = false;
    setLoad({ kind: "loading" });
    void fetchOnce();
  }, [fetchOnce]);

  return { load, retry };
}

/** 모드 칸: 일반(마피아) 방은 "일반 · 클래식", 스토리(머더 미스터리) 방은 "스토리 · 이야기 제목" (사용자 2026-10-22 "일반·스토리로") */
function modeCell(r: RoomListing): string {
  if (r.kind === "mystery" || r.mode === "mystery") return r.story ? `스토리 · ${r.story}` : "스토리";
  return `일반 · ${modeLabel(r.mode)}`;
}

export function RoomList() {
  const navigate = useNavigate();
  const [tab, setTab] = useState<Tab>("all");
  const [mode, setMode] = useState(ALL);
  const [onlyWaiting, setOnlyWaiting] = useState(false);
  const [code, setCode] = useState("");
  const [target, setTarget] = useState<{ open: boolean; room: RoomListing | null; spectate: boolean }>({
    open: false,
    room: null,
    spectate: false,
  });
  const { load, retry } = useRoomList();

  const rooms = (load.kind === "ready" ? load.rooms : []).filter(
    (r) =>
      (tab === "all" || r.visibility === tab) &&
      (mode === ALL || r.mode === mode) &&
      (!onlyWaiting || r.status === "waiting"),
  );

  /** 정원이 찬 대기실은 관전으로 들어간다 (사용자 2026-10-23 "참가자 꽉차도 플레이 시작 안하면 관전자로 사람 들어갈 수 있게 해") */
  const join = (r: RoomListing) => {
    const spectate = r.status === "full";
    if (r.visibility === "private") setTarget({ open: true, room: r, spectate });
    else navigate(spectate ? `/r/${r.code}?spectate=1` : `/r/${r.code}`);
  };

  const submitCode = (e: FormEvent) => {
    e.preventDefault();
    if (CODE_PATTERN.test(code)) navigate(`/r/${code}`);
  };

  return (
    <PageShell
      title="방 들어가기"
      back={{ to: "/", label: "홈" }}
      width="wide"
      action={
        <Link to="/create" className={`${ui.button} ${styles.createBtn}`}>
          방 만들기
        </Link>
      }
    >
      <div className={styles.filters}>
        <Segmented<Tab>
          name="tab"
          legend="공개 범위"
          hideLegend
          value={tab}
          onChange={setTab}
          options={[
            { value: "all", label: "전체" },
            { value: "public", label: "공개" },
            { value: "private", label: "비공개" },
          ]}
        />
        <div className={styles.inline}>
          <label className={ui.label} htmlFor="f-mode">모드</label>
          <select id="f-mode" className={`${ui.input} ${styles.select}`} value={mode} onChange={(e) => setMode(e.target.value)}>
            <option value={ALL}>전체</option>
            {MODES.map((m) => <option key={m} value={m}>{MODE_LABEL[m]}</option>)}
            <option value="mystery">스토리</option>
          </select>
        </div>
        <label className={ui.check}>
          <input type="checkbox" checked={onlyWaiting} onChange={(e) => setOnlyWaiting(e.target.checked)} />
          대기 중인 방만
        </label>
      </div>

      <form className={styles.codeForm} onSubmit={submitCode}>
        <label className={ui.label} htmlFor="code">초대 코드</label>
        <input
          id="code"
          className={`${ui.input} ${styles.code}`}
          value={code}
          maxLength={4}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          placeholder="ABCD"
          onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z]/g, "").slice(0, 4))}
        />
        <button type="submit" className={ui.button} disabled={!CODE_PATTERN.test(code)}>
          참가
        </button>
      </form>

      <p className="sr-only" role="status" aria-live="polite">{load.kind === "ready" ? `방 ${rooms.length}개` : ""}</p>

      {load.kind === "loading" ? (
        <p className={styles.empty} role="status">방 목록을 불러오는 중이에요…</p>
      ) : load.kind === "error" ? (
        <div className={styles.empty} role="alert">
          <p>방 목록을 불러오지 못했어요. 서버에 연결되지 않았을 수 있어요.</p>
          <button type="button" className={`${ui.button} ${ui.primary}`} onClick={retry}>다시 시도</button>
        </div>
      ) : rooms.length === 0 ? (
        <div className={styles.empty}>
          <p>지금 열린 방이 없어요. 직접 방을 만들어 보세요.</p>
          <Link to="/create" className={`${ui.button} ${ui.primary}`}>방 만들기</Link>
        </div>
      ) : (
        <table className={styles.table}>
          <thead>
            <tr>
              <th scope="col">방 이름</th>
              <th scope="col">모드</th>
              <th scope="col">인원</th>
              <th scope="col">상태</th>
              <th scope="col">방장</th>
              <th scope="col"><span className="sr-only">입장</span></th>
            </tr>
          </thead>
          <tbody>
            {rooms.map((r) => {
              const watch = r.status === "full";
              const noSeat = watch && spectatorsFull(r);
              const blocked = r.status === "playing" || noSeat;
              // 버튼: 대기 중 = [들어가기], 정원 참 = [관전하기] (관전 자리도 차면 [관전 마감] 비활성), 게임 중 = [들어가기] 비활성
              const label = !watch ? "들어가기" : noSeat ? "관전 마감" : "관전하기";
              return (
                <tr key={r.code}>
                  <th scope="row" className={styles.name}>
                    {r.visibility === "private" && (
                      <>
                        <Lock size={14} aria-hidden="true" className={styles.lock} />
                        <span className="sr-only">비공개 </span>
                      </>
                    )}
                    {r.name}
                  </th>
                  {/* 테마 칸은 없앴다(테마 잠김). 모드 = "일반 · 클래식" / "스토리 · 이야기 제목" (사용자 2026-10-21, 이름 2026-10-22) */}
                  <td>{modeCell(r)}</td>
                  <td className={styles.num}>
                    {r.players} / {r.capacity}
                    {(r.spectators ?? 0) > 0 && <span className={styles.spectators}>관전 {r.spectators}</span>}
                  </td>
                  <td data-status={r.status}>{STATUS_LABEL[r.status]}</td>
                  <td className={styles.host}>{r.host ?? ""}</td>
                  <td className={styles.actionCell}>
                    <button
                      type="button"
                      className={ui.button}
                      disabled={blocked}
                      aria-label={`${r.name} ${label}`}
                      title={noSeat ? "참가 자리와 관전 자리가 모두 찼어요" : undefined}
                      onClick={() => join(r)}
                    >
                      {label}
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}

      <PasswordDialog
        open={target.open}
        room={target.room}
        spectate={target.spectate}
        onClose={() => setTarget((t) => ({ ...t, open: false }))}
        onSuccess={(r) => navigate(`/r/${r.code}`)}
      />
    </PageShell>
  );
}

function PasswordDialog({
  open,
  room,
  spectate,
  onClose,
  onSuccess,
}: {
  open: boolean;
  room: RoomListing | null;
  spectate: boolean;
  onClose: () => void;
  onSuccess: (r: RoomListing) => void;
}) {
  return (
    // 비밀번호 칸 하나라 좁은 창 (사용자 2026-10-21 "팝업카드 크기 줄여")
    <Dialog
      narrow
      open={open}
      onClose={onClose}
      title={
        <>
          <Lock size={18} aria-hidden="true" />
          {room?.name}
          {spectate && " 관전"}
        </>
      }
    >
      {room && <PasswordForm room={room} spectate={spectate} onClose={onClose} onSuccess={onSuccess} />}
    </Dialog>
  );
}

/** 비밀번호는 서버가 확인한다. 맞으면 이 자리에서 바로 방에 들어간다. 데이터 고지는 이 창에서 뺐다 (사용자 2026-10-21)
 *  spectate = 정원이 찬 방이라 관전으로 들어간다 (사용자 2026-10-23) */
function PasswordForm({
  room,
  spectate,
  onClose,
  onSuccess,
}: {
  room: RoomListing;
  spectate: boolean;
  onClose: () => void;
  onSuccess: (r: RoomListing) => void;
}) {
  const { profile } = useProfile();
  const { session } = useRoom();
  const [pw, setPw] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<NetErrorCode | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!profile || busy) return;
    setBusy(true);
    setError(null);
    try {
      const joined = await joinByCode(room.code, { id: profile.id, nickname: profile.nickname, photo: profile.photo }, {
        password: pw,
        ...(spectate ? { spectate: true } : {}),
      });
      await session.adopt(joined);
      onSuccess(room);
    } catch (err) {
      setError(toNetError(err).code);
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className={styles.pwForm} noValidate>
      <div className={`${ui.field} ${styles.pwField}`}>
        <label className={ui.label} htmlFor="join-pw">비밀번호</label>
        <input
          id="join-pw"
          className={`${ui.input} ${styles.pwInput}`}
          type="password"
          inputMode="numeric"
          autoComplete="off"
          maxLength={4}
          value={pw}
          data-autofocus
          aria-describedby="join-pw-msg"
          aria-invalid={error ? true : undefined}
          onChange={(e) => {
            setPw(e.target.value.replace(/\D/g, "").slice(0, 4));
            setError(null);
          }}
        />
        <p id="join-pw-msg" className={ui.error} role="alert" aria-live="assertive">
          {error ? NET_ERROR_TEXT[error] : ""}
        </p>
      </div>
      {spectate && <p className={styles.pwNote}>참가 자리는 찼어요. 관전으로 들어가요.</p>}
      {/* [입장] [취소] 가운데 (사용자 2026-10-21) */}
      <div className={styles.pwFooter}>
        <button type="submit" className={`${ui.button} ${ui.primary}`} disabled={busy || pw.length !== 4}>
          {spectate ? "관전하기" : "입장"}
        </button>
        <button type="button" className={ui.button} onClick={onClose}>취소</button>
      </div>
    </form>
  );
}
