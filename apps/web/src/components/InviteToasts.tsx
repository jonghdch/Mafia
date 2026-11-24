import type { Room } from "@colyseus/sdk";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { joinPresence, type InviteMessage } from "../lib/net";
import { useProfile } from "../lib/ProfileContext";
import { useRoom } from "../lib/RoomContext";
import ui from "./ui.module.css";
import styles from "./InviteToasts.module.css";

/** 연결이 끊기면 이만큼 뒤에 다시 붙는다 */
const RETRY_MS = 15_000;

/**
 * 코드 초대 알림 (사용자 2026-10-28 "플레이 중이 아니라면 우측에 방 이름, 방장 이름, 수락 거절 팝업이 뜨게 해줘").
 * 사이트 어느 화면에서든 오른쪽에 쌓인다. 게임 중(참가·관전)에는 서버가 보내지 않고, 미리 와 있던 것도 감춘다.
 * [수락] = 그 방 입장 화면으로만 이동(자리를 잡아 두지 않음, 사용자 "방으로만 이동"). [거절]·시간이 지나면 사라진다(60초, Claude 판단).
 * 로그인한 사람만 받는다(게스트는 카드에 코드가 없다, 사용자 2026-10-28 "게스트는 ㄴㄴ"). 받는 코드는 계정 코드("계정에 묶어야지").
 */
export function InviteToasts() {
  const { profile, account } = useProfile();
  const { state } = useRoom();
  const navigate = useNavigate();
  const [invites, setInvites] = useState<InviteMessage[]>([]);
  // 게스트는 받지 않는다 (사용자 2026-10-28 "게스트는 ㄴㄴ"). 서버가 토큰으로 계정 코드를 정한다
  const token = !profile.guest ? account?.token ?? null : null;

  useEffect(() => {
    if (!token) return;
    let room: Room | null = null;
    let stopped = false;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const connect = async () => {
      try {
        const r = await joinPresence(token);
        if (stopped) return void r.leave();
        room = r;
        r.onMessage("invite", (m: InviteMessage) => setInvites((cur) => (cur.some((x) => x.id === m.id) ? cur : [...cur, m])));
        r.onLeave(() => {
          room = null;
          if (!stopped) retry = setTimeout(connect, RETRY_MS);
        });
      } catch {
        if (!stopped) retry = setTimeout(connect, RETRY_MS);
      }
    };
    void connect();
    return () => {
      stopped = true;
      clearTimeout(retry);
      void room?.leave();
    };
  }, [token]);

  // 시간이 지난 초대는 지운다
  useEffect(() => {
    if (invites.length === 0) return;
    const next = Math.min(...invites.map((i) => i.expiresAt));
    const t = setTimeout(() => setInvites((cur) => cur.filter((i) => i.expiresAt > Date.now())), Math.max(0, next - Date.now()) + 50);
    return () => clearTimeout(t);
  }, [invites]);

  const playing = !!state.code && state.status === "playing";
  if (playing || invites.length === 0) return null;
  const drop = (id: string) => setInvites((cur) => cur.filter((i) => i.id !== id));
  return (
    <section className={styles.stack} aria-label="초대 알림">
      {invites.map((inv) => (
        <article key={inv.id} className={styles.toast} aria-label={`${inv.hostName}님의 초대`}>
          <p className={styles.title}>방 초대가 왔어요</p>
          <dl className={styles.meta}>
            <dt>방 이름</dt>
            <dd>{inv.roomName}</dd>
            <dt>방장</dt>
            <dd>{inv.hostName}</dd>
          </dl>
          <div className={styles.actions}>
            <button type="button" className={`${ui.button} ${ui.ghost}`} onClick={() => drop(inv.id)}>
              거절
            </button>
            <button
              type="button"
              className={`${ui.button} ${ui.primary}`}
              onClick={() => {
                drop(inv.id);
                // 방이 이미 시작했거나 닫혔으면 입장 화면이 그렇게 알려 준다
                navigate(inv.path);
              }}
            >
              수락
            </button>
          </div>
        </article>
      ))}
    </section>
  );
}
