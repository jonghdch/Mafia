import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useSearchParams } from "react-router-dom";
import { DataNotice } from "../components/DataNotice";
import { PageShell } from "../components/PageShell";
import ui from "../components/ui.module.css";
import { NET_ERROR_TEXT } from "../lib/gameText";
import { findRoom, joinByCode, toNetError, type NetErrorCode } from "../lib/net";
import { useProfile } from "../lib/ProfileContext";
import { useRoom } from "../lib/RoomContext";
import { RoomError } from "./RoomError";
import styles from "./RoomJoin.module.css";

/** 밤이 오기 전에 알아 둘 것. 문구는 초안이다. */
const GUIDE = [
  "직업은 당신만 압니다. 끝까지 들키지 마세요.",
  "밤이 오면 마을은 잠들고, 누군가는 깨어납니다.",
  "죽은 자는 말이 없습니다. 쓰러지면 광장에서는 입을 열 수 없어요.",
  "아무도 믿지 마세요. 가장 억울해 보이는 사람이 범인일지도.",
];

type Check = { kind: "loading" } | { kind: "ok"; private: boolean; full: boolean } | { kind: "blocked"; code: NetErrorCode };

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
      else setCheck({ kind: "ok", private: info.visibility === "private", full: info.status === "full" });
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

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!check.full) void enter(false);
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
          <strong>{profile.nickname}</strong> 님으로 입장합니다. 닉네임은 프로필에서 바꿀 수 있어요.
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
              : check.full
                ? NET_ERROR_TEXT.room_full
                : ""}
        </p>

        <div className={styles.submit}>
          <button type="button" className={ui.button} disabled={!agreed || !passwordOk || busy} onClick={() => void enter(true)}>
            관전하기
          </button>
          <button type="submit" className={`${ui.button} ${ui.primary}`} disabled={!agreed || !passwordOk || busy || check.full}>
            {busy ? "들어가는 중…" : "마을로 들어가기"}
          </button>
        </div>
      </form>
    </PageShell>
  );
}
