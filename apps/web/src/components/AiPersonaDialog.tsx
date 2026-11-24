import { useEffect, useRef, useState } from "react";
import { userCode } from "../lib/auth";
import { getRecord } from "../lib/personaRecord";
import type { Character } from "../lib/profile";
import { useProfile } from "../lib/ProfileContext";
import { useRoom } from "../lib/RoomContext";
import { AiCard, AI_TITLE } from "./AiCard";
import styles from "./AiPersonaDialog.module.css";
import { CardCarousel, type CarouselItem } from "./CardCarousel";
import { Dialog } from "./Dialog";
import { PersonaCard } from "./PersonaCard";
import ui from "./ui.module.css";

/** 기본 카드(원래 AI) 자리의 key */
const BASE = "base";

/** 지금 입은 페르소나: 이름·사진이 같은 내 페르소나 (서버는 페르소나 id 를 모른다) */
const wornBy = (characters: Character[], name: string, photo: string) =>
  characters.find((c) => c.name === name && (c.photo ?? "") === photo) ?? null;

/**
 * 방장이 대기실에서 AI 자리에 내 페르소나를 입힌다 (ROOM_LOBBY_01 v1.49, 사용자 2026-10-21
 * "그 프로필 카드 명함을 맨 앞에 두고 … 제작한 페르소나들만 넘기면서 변경할 수 있어").
 * 맨 앞 = 그 AI의 기본 카드, 뒤 = 내 페르소나 앞면. 내 프로필은 없다.
 * 넘겨서 고르고 [선택하기]로 입힌다. 가운데 페르소나 카드는 눌러서 뒤집어 볼 수 있다 (v1.50, 사용자 2026-10-21).
 */
export function AiPersonaDialog({ seatId, onClose }: { seatId: string | null; onClose: () => void }) {
  const { state, actions } = useRoom();
  const { profile } = useProfile();
  // 닫히는 동안에도 카드가 보이도록 마지막 자리를 들고 있는다
  const [shown, setShown] = useState(seatId);
  // 넘겨 보는 중인 카드. null = 지금 입은 카드. 창을 열 때마다 처음부터
  const [browse, setBrowse] = useState<string | null>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (seatId) setShown(seatId);
    setBrowse(null);
  }, [seatId]);
  const seat = state.seats.find((s) => s.id === shown && s.isAI) ?? null;
  const characters = profile?.characters ?? [];
  if (!seat) return null;

  const base = seat.aiName || seat.nickname;
  const worn = seat.nickname === base ? null : wornBy(characters, seat.nickname, seat.photo);
  const code = userCode(profile);
  const current = worn?.id ?? BASE;
  const value = browse ?? current;
  // 페르소나 카드처럼 가운데 있을 때만 뒤집히고, 옆으로 가면 앞면으로 돌아온다
  const baseCard = (
    <AiCard
      key={`${BASE}-${value === BASE}`}
      id={seat.id}
      name={base}
      photo={(worn ? seat.aiPhoto : seat.photo) || null}
      flippable={value === BASE}
    />
  );
  const items: CarouselItem[] = [
    { key: BASE, label: `${base} (기본)`, card: baseCard },
    ...characters.map((c) => ({
      key: c.id,
      label: c.name,
      // 가운데 카드만 뒤집힌다. 옆으로 가면 새로 그려 앞면으로 돌아온다
      card: (
        <PersonaCard
          key={`${c.id}-${c.id === value}`}
          id={c.id}
          name={c.name}
          photo={c.photo}
          // 클론에게 입히는 카드라 칭호는 "AI 플레이어" (사용자 2026-10-21)
          title={AI_TITLE}
          intro={c.intro}
          userCode={code}
          record={getRecord(c.id)}
          flippable={c.id === value}
        />
      ),
    })),
  ];
  const picked = characters.find((x) => x.id === value) ?? null;
  const select = () => {
    actions.aiPersona(
      seat.id,
      picked
        ? { name: picked.name, photo: picked.photo ?? "", intro: picked.intro, personality: picked.personality }
        : null,
    );
    // 고르면 버튼이 사라진다. 초점이 창 밖으로 빠지면 Esc 가 안 먹으니 가운데 카드로 옮긴다
    bodyRef.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus();
  };

  return (
    <Dialog bare open={seatId !== null && seatId === seat.id} onClose={onClose} title={`${seat.nickname}에 페르소나 입히기`}>
      <div ref={bodyRef} className={styles.body}>
        {characters.length > 0 ? (
          <>
            <CardCarousel label="페르소나" items={items} value={value} onChange={setBrowse} />
            {/* 지금 입은 카드(기본 클론 포함)면 버튼이 없다 (사용자 2026-10-21). 자리는 남겨 창 높이가 흔들리지 않게 */}
            <div className={styles.selectRow}>
              {value !== current && (
                <button type="button" className={`${ui.button} ${ui.primary}`} onClick={select}>
                  선택하기
                </button>
              )}
            </div>
          </>
        ) : (
          <>
            {baseCard}
            <p className={ui.hint}>페르소나를 만들면 클론에게 입힐 수 있어요.</p>
          </>
        )}
      </div>
    </Dialog>
  );
}
