import type { MysteryView } from "@mafia/engine";
import styles from "./Evidence.module.css";
import { placeOf } from "./mysteryHelpers";

/**
 * 봉투·탁자에 놓이는 자료 하나. 단서는 하나뿐이라 한 사람만 갖고 복제되지 않는다
 * (사용자 2026-11-24 "단서나 찍은 사진은 무조건 1개여야하고 복제되지 않아야해")
 */
export interface Evidence {
  kind: "clue";
  id: string;
  text: string;
  round: number;
  locationId: string;
}

/** 내 봉투 속 자료: 내가 찾은 단서 */
export function myEvidence(v: MysteryView): Evidence[] {
  if (!v.you) return [];
  return v.you.clues.map((c) => ({ kind: "clue", id: c.id, text: c.text, round: c.round, locationId: c.locationId }));
}

/** 자료 꼬리표: "1R · 서재" (피그마 단서 카드의 빨간 꼬리표) */
export function evidenceTag(v: MysteryView, e: Evidence): string {
  const place = placeOf(v, e.locationId);
  return e.round > 0 ? `${e.round}R${place ? ` · ${place}` : ""}` : place;
}

/** 화면 읽기용 이름 */
export function evidenceLabel(v: MysteryView, e: Evidence): string {
  return `${e.text} (${evidenceTag(v, e)})`;
}

/**
 * 자료 모양: 단서 = 종이 쪽지(꼬리표 + 원문). 증거물 그림은 이야기 파일에 아직 없어 종이만 쓴다 (Claude 판단).
 * "공개함" 도장은 두지 않는다 (사용자 2026-11-24)
 */
export function EvidencePiece({ v, e, small = false }: { v: MysteryView; e: Evidence; small?: boolean }) {
  return (
    <div className={`${styles.slip} ${small ? styles.small : ""}`} title={e.text}>
      <span className={styles.tag}>{evidenceTag(v, e)}</span>
      <p className={styles.slipText}>{e.text}</p>
    </div>
  );
}
