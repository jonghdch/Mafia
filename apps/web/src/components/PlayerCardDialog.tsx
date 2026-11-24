import { useEffect, useState } from "react";
import { loadCharacter } from "../lib/characterChoice";
import { getExp } from "../lib/exp";
import { getRecord } from "../lib/personaRecord";
import { DEFAULT_TITLE } from "../lib/profile";
import { useProfile } from "../lib/ProfileContext";
import { userCode } from "../lib/auth";
import { AiCard } from "./AiCard";
import { Dialog } from "./Dialog";
import { IdCard } from "./IdCard";
import { PersonaCard } from "./PersonaCard";

export interface CardTarget {
  id: string;
  name: string;
  photo: string | null;
  isAI: boolean;
  /** 내 자리면 내 프로필(게임 중이면 고른 페르소나)로 그린다 */
  mine: boolean;
}

/**
 * 참가자의 프로필 카드만 틀 없이 띄운다. 닫기 버튼 없이 바깥을 누르거나 Esc (사용자 2026-10-20).
 * 다른 사람은 서버가 닉네임·사진만 알려 주므로 칭호는 기본값, 코드는 대시. AI 는 "AI 플레이어" — AI를 숨기지 않는다.
 * `roomCode` 가 있으면 내 카드는 이 방에서 고른 페르소나를 보여 준다 (페르소나는 내 브라우저에만 있다).
 */
export function PlayerCardDialog({ target, roomCode, onClose }: { target: CardTarget | null; roomCode?: string; onClose: () => void }) {
  const { profile } = useProfile();
  // 닫히는 동안에도 카드가 보이도록 마지막 대상을 들고 있는다
  const [shown, setShown] = useState<CardTarget | null>(target);
  useEffect(() => {
    if (target) setShown(target);
  }, [target]);

  let card = null;
  if (shown?.mine && profile) {
    card = <MyCard roomCode={roomCode} />;
  } else if (shown?.isAI) {
    card = <AiCard id={shown.id} name={shown.name} photo={shown.photo} />;
  } else if (shown) {
    card = <IdCard agent={{ id: shown.id, name: shown.name, photo: shown.photo, title: DEFAULT_TITLE }} code={null} />;
  }

  return (
    <Dialog bare open={target !== null} onClose={onClose} title={shown ? `${shown.name} 프로필 카드` : ""}>
      {card}
    </Dialog>
  );
}

/** 내 카드: 이 방에서 고른 페르소나가 있으면 페르소나 카드, 없으면 내 프로필 요원증. 게임 중 팝업·결과 화면 공용 */
export function MyCard({ roomCode }: { roomCode?: string }) {
  const { profile } = useProfile();
  if (!profile) return null;
  const code = userCode(profile);
  const saved = roomCode ? loadCharacter(roomCode) : null;
  const persona = saved && saved !== "none" ? profile.characters.find((c) => c.id === saved) : undefined;
  if (persona) {
    return <PersonaCard id={persona.id} name={persona.name} photo={persona.photo} title={DEFAULT_TITLE} intro={persona.intro} userCode={code} record={getRecord(persona.id)} />;
  }
  return <IdCard agent={{ id: profile.id, name: profile.nickname, photo: profile.photo, title: DEFAULT_TITLE }} code={code} exp={getExp()} />;
}
