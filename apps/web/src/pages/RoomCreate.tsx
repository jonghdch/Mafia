import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { PageShell } from "../components/PageShell";
import { NET_ERROR_TEXT } from "../lib/gameText";
import { createRoom, toNetError, type NetErrorCode } from "../lib/net";
import { useProfile } from "../lib/ProfileContext";
import { useRoom } from "../lib/RoomContext";
import { CAPACITIES, DEFAULT_ROOM_NAMES, THEMES, type Capacity } from "../lib/rooms";
import { DEFAULT_TIMES } from "@mafia/engine";
import { MafiaRoomForm, type MafiaRoomValues } from "./MafiaRoomForm";

/** ROOM_CREATE_01 방 만들기 (마피아). 양식은 대기실의 방 수정과 같이 쓴다 */
export function RoomCreate() {
  const navigate = useNavigate();
  const { profile } = useProfile();
  const { session } = useRoom();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<NetErrorCode | null>(null);
  // 처음 그릴 때 한 번만 고른다
  const [initial] = useState(() => ({
    name: DEFAULT_ROOM_NAMES[Math.floor(Math.random() * DEFAULT_ROOM_NAMES.length)] ?? "마피아는 이 안에 있다",
    visibility: "public" as const,
    mode: "classic" as const,
    capacity: 8,
    nightSec: DEFAULT_TIMES.classic.nightSec,
    daySec: DEFAULT_TIMES.classic.daySec,
    roles: null,
  }));

  const submit = async (v: MafiaRoomValues) => {
    if (busy || !profile) return;
    setBusy(true);
    setFailure(null);
    try {
      const room = await createRoom(
        {
          name: v.name,
          visibility: v.visibility,
          ...(v.visibility === "private" ? { password: v.password } : {}),
          mode: v.mode,
          theme: THEMES[0].id,
          capacity: v.capacity as Capacity,
          nightSec: v.nightSec,
          daySec: v.daySec,
          ...(v.roles ? { roles: v.roles } : {}),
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
      <MafiaRoomForm
        initial={initial}
        capacities={CAPACITIES}
        submitLabel={busy ? "만드는 중…" : "방 만들기"}
        busy={busy}
        failure={failure ? NET_ERROR_TEXT[failure] : null}
        onSubmit={(v) => void submit(v)}
      />
    </PageShell>
  );
}
