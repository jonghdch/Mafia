import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useSearchParams } from "react-router-dom";
import { DataNotice } from "../components/DataNotice";
import { PageShell } from "../components/PageShell";
import ui from "../components/ui.module.css";
import { NET_ERROR_TEXT } from "../lib/gameText";
import { findRoom, joinByCode, spectatorsFull, toNetError, type NetErrorCode } from "../lib/net";
import { useProfile } from "../lib/ProfileContext";
import { useRoom } from "../lib/RoomContext";
import { RoomError } from "./RoomError";
import styles from "./RoomJoin.module.css";

/** 밤이 오기 전에 알아 둘 것. 문구는 초안이다. */
const GUIDE = [
  "직업은 당신만 압니다. 끝까지 들키지 마세요.",
  "밤이 오면 마을은 잠들고, 누군가는 깨어납니다.",
  "죽은 자는 말이 없는 법이에요. 쓰러진 뒤에는 광장에서 입을 열 수 없어요.",
  "아무도 믿지 마세요. 가장 억울해 보이는 사람이 범인일지도.",
];

type Check =
  | { kind: "loading" }
  | { kind: "ok"; private: boolean; full: boolean; spectatorsFull: boolean; resume: boolean }
  | { kind: "blocked"; code: NetErrorCode };

/** 정원이 찬 대기실 안내. 오류가 아니라 관전으로 들어갈 수 있다는 말 (사용자 2026-10-23) */
const FULL_NOTE = "참가 자리는 찼어요. 관전으로 들어갈 수 있어요.";

/** ROOM_JOIN_01. 들어가기 전에 방이 있는지 · 가득 찼는지 · 시작했는지를 먼저 본다. */
export function RoomJoin({ code }: { code: string }) {
  const { profile } = useProfile();
  const { session } = useRoom();
  const [params] = useSearchParams();
  const invite = params.get("invite");
  const [check, setCheck] = useState<Check>({ kind: "loading" });
  const [password, setPassword] = useState("");
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [inlineError, setInlineError] = useState<NetErrorCode | null>(null);
  const [inviteFailed, setInviteFailed] = useState(false);
  const [fatal, setFatal] = useState<NetErrorCode | null>(null);

  const load = useCallback(async () => {
    setCheck({ kind: "loading" });
    try {
      const info = await findRoom(code);
      if (!info) setCheck({ kind: "blocked", code: "room_not_found" });
      else if (info.status === "playing") setCheck({ kind: "blocked", code: "game_started" });
      else {
        // 저장한 판을 이어 하는 방: 비밀번호 없이 원래 멤버만, 관전 없음 (사용자 2026-12-08)
        const resume = !!info.resume;
        setCheck({ kind: "ok", private: info.visibility === "private" && !resume, full: info.status === "full" && !resume, spectatorsFull: spectatorsFull(info), resume });
      }
    } catch (e) {
      setCheck({ kind: "blocked", code: toNetError(e).code });
    }
  }, [code]);
  useEffect(() => {
    void load();
  }, [load]);

  if (fatal) return <RoomError code={fatal} />;
  if (check.kind === "blocked") {
    return (
      <RoomError code={check.code} onRetry={check.code === "network" ? () => void load() : undefined}>
        {/* 게임이 시작된 방은 관전도 못 한다 (사용자 2026-10-20) */}
        {check.code === "game_started" && (
          <>
            <p className={styles.who}>게임 중에는 관전할 수 없어요</p>
            <button type="button" className={ui.button} disabled>관전하기</button>
          </>
        )}
      </RoomError>
    );
  }
  if (check.kind === "loading" || !profile) {
    return (
      <PageShell title={`방 ${code}`}>
        <p role="status">방을 확인하는 중이에요…</p>
      </PageShell>
    );
  }

  const needsPassword = check.private && (!invite || inviteFailed);
  const passwordOk = !needsPassword || /^\d{4}$/.test(password);
  // 정원이 찼거나 방 목록에서 [관전하기] 로 왔으면 관전이 기본 버튼 (사용자 2026-10-23)
  const watchFirst = check.full || (params.get("spectate") === "1" && !check.spectatorsFull);
  const canEnter = agreed && passwordOk && !busy;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (watchFirst) {
      if (!check.spectatorsFull) void enter(true);
    } else void enter(false);
  };

  /** spectate = 자리 없이 구경만 (대기실에서만, 정원이 차도 가능) */
  const enter = async (spectate: boolean) => {
    if (busy || !agreed || !passwordOk) return;
    setBusy(true);
    setInlineError(null);
    const usingInvite = !!invite && !inviteFailed;
    try {
      const room = await joinByCode(
        code,
        { id: profile.id, nickname: profile.nickname, photo: profile.photo },
        { ...(usingInvite ? { inviteToken: invite } : needsPassword ? { password } : {}), ...(spectate ? { spectate: true } : {}) },
      );
      await session.adopt(room); // 이 뒤로는 게이트가 대기실을 보여 준다
    } catch (err) {
      const c = toNetError(err).code;
      setBusy(false);
      if (c === "wrong_password" && usingInvite) {
        setInviteFailed(true);
        setInlineError(c);
      } else if (c === "wrong_password" || c === "network") {
        setInlineError(c);
      } else {
        setFatal(c);
      }
    }
  };

  return (
    <PageShell title={`방 ${code} 에 입장`}>
      <form className={styles.form} onSubmit={submit} noValidate>
        <p className={styles.who}>
          <strong>{profile.nickname}</strong> 님으로 입장합니다.
        </p>
        <section aria-labelledby="guide-title">
          <h2 id="guide-title" className={styles.guideTitle}>밤이 오기 전에 알아 둘 것</h2>
          <ul className={styles.guide}>
            {GUIDE.map((g) => <li key={g}>{g}</li>)}
          </ul>
        </section>

        {needsPassword && (
          <div className={ui.field}>
            <label className={ui.label} htmlFor="join-room-pw">비밀번호</label>
            <input
              id="join-room-pw"
              className={`${ui.input} ${styles.pw}`}
              type="password"
              inputMode="numeric"
              autoComplete="off"
              maxLength={4}
              value={password}
              aria-describedby="join-room-pw-msg"
              aria-invalid={inlineError === "wrong_password" ? true : undefined}
              onChange={(e) => {
                setPassword(e.target.value.replace(/\D/g, "").slice(0, 4));
                setInlineError(null);
              }}
            />
          </div>
        )}

        <DataNotice checked={agreed} onChange={setAgreed} />

        <p id="join-room-pw-msg" className={ui.error} role="alert">
          {inviteFailed && inlineError === "wrong_password"
            ? "초대 링크가 맞지 않아요. 비밀번호를 입력해 주세요."
            : inlineError
              ? NET_ERROR_TEXT[inlineError]
              : check.full && check.spectatorsFull
                ? NET_ERROR_TEXT.spectators_full
                : ""}
        </p>
        {check.resume && (
          <p className={styles.note} role="status">
            저장한 판을 이어 하는 방이에요. 그 판에 참가했던 사람만 들어올 수 있어요.
          </p>
        )}
        {check.full && !check.spectatorsFull && (
          <p className={styles.note} role="status">
            {FULL_NOTE}
          </p>
        )}

        {/* 기본 버튼(Enter)은 하나: 정원이 차면 [관전하기], 아니면 [마을로 들어가기] */}
        <div className={styles.submit}>
          {!check.resume && (
            <button
              type={watchFirst ? "submit" : "button"}
              className={watchFirst ? `${ui.button} ${ui.primary}` : ui.button}
              disabled={!canEnter || check.spectatorsFull}
              title={check.spectatorsFull ? "관전 자리가 가득 찼어요" : undefined}
              onClick={watchFirst ? undefined : () => void enter(true)}
            >
              {busy && watchFirst ? "들어가는 중…" : "관전하기"}
            </button>
          )}
          <button
            type={watchFirst ? "button" : "submit"}
            className={watchFirst ? ui.button : `${ui.button} ${ui.primary}`}
            disabled={!canEnter || check.full}
            onClick={watchFirst ? () => void enter(false) : undefined}
          >
            {busy && !watchFirst ? "들어가는 중…" : "마을로 들어가기"}
          </button>
        </div>
      </form>
    </PageShell>
  );
}
