import { IdCard } from "./IdCard";
import { PersonaCard } from "./PersonaCard";

export const AI_TITLE = "AI 플레이어";

/**
 * AI 카드. 앞면 = 사진이 카드 전체인 페르소나 앞면, 뒷면 = 요원증 (사용자 2026-11-04).
 * 칭호 "AI 플레이어"로 AI를 숨기지 않는다. 전적·코드는 없다.
 */
export function AiCard({ id, name, photo, flippable = true }: { id: string; name: string; photo: string | null; flippable?: boolean }) {
  return (
    <PersonaCard
      id={id}
      name={name}
      photo={photo}
      title={AI_TITLE}
      intro=""
      userCode={null}
      flippable={flippable}
      back={<IdCard agent={{ id, name, photo, title: AI_TITLE }} code={null} />}
      fallback={[...name.trim()][0] ?? "?"}
    />
  );
}
