import type { MysteryFrame, MysteryTableView, MysteryView } from "@mafia/engine";
import { RoomArt } from "../../components/MansionMap";
import styles from "./Evidence.module.css";
import { useImageAspect } from "./Pano";
import { placeOf } from "./mysteryHelpers";

/**
 * 봉투·탁자에 놓이는 자료 하나: 단서 또는 찍은 사진. 둘 다 하나뿐이라 한 사람만 갖고 복제되지 않는다
 * (사용자 2026-11-24 "단서나 찍은 사진은 무조건 1개여야하고 복제되지 않아야해")
 */
export type Evidence =
  | { kind: "clue"; id: string; text: string; round: number; locationId: string }
  | { kind: "photo"; id: string; round: number; locationId: string; frame: MysteryFrame };

/** 내 봉투 속 자료: 내가 찾은 단서 + 내가 찍은 사진 (찾은·찍은 순서) */
export function myEvidence(v: MysteryView): Evidence[] {
  if (!v.you) return [];
  const clues: Evidence[] = v.you.clues.map((c) => ({ kind: "clue", id: c.id, text: c.text, round: c.round, locationId: c.locationId }));
  const photos: Evidence[] = (v.you.photos ?? []).map((p) => ({ kind: "photo", id: p.id, round: p.round, locationId: p.locationId, frame: p.frame }));
  return [...clues, ...photos].sort((a, b) => a.round - b.round);
}

export function tableEvidence(t: MysteryTableView): Evidence {
  return t.kind === "photo"
    ? { kind: "photo", id: t.id, round: t.round, locationId: t.locationId, frame: t.frame }
    : { kind: "clue", id: t.id, text: t.text, round: t.round, locationId: t.locationId };
}

/** 자료 꼬리표: "1R · 서재" (피그마 단서 카드의 빨간 꼬리표) */
export function evidenceTag(v: MysteryView, e: Evidence): string {
  const place = placeOf(v, e.locationId);
  return e.round > 0 ? `${e.round}R${place ? ` · ${place}` : ""}` : place;
}

/** 화면 읽기용 이름 */
export function evidenceLabel(v: MysteryView, e: Evidence): string {
  return `${e.kind === "photo" ? "사진" : e.text} (${evidenceTag(v, e)})`;
}

/**
 * 자료 모양: 단서 = 피그마 "단서 카드"(밝은 카드 + 빨간 꼬리표 + 원문), 사진 = 피그마 "사진"(폴라로이드 + 손글씨 꼬리표).
 * 증거물 그림은 이야기 파일에 아직 없어 단서는 카드만 쓴다 (Claude 판단, 피그마 설명 "글만 있는 단서는 단서 카드").
 * 탁자 위(onTable)는 피그마 토론 프레임 크기(사진 120 → 87px)로 0.725배. "공개함" 도장은 두지 않는다 (사용자 2026-11-24)
 */
export function EvidencePiece({ v, e, small = false, onTable = false }: { v: MysteryView; e: Evidence; small?: boolean; onTable?: boolean }) {
  if (e.kind === "photo") return <PhotoPrint v={v} e={e} small={small} onTable={onTable} />;
  return (
    <div className={`${styles.slip} ${small ? styles.small : ""} ${onTable ? styles.onTable : ""}`} title={e.text}>
      <span className={styles.tag}>{evidenceTag(v, e)}</span>
      <p className={styles.slipText}>{e.text}</p>
    </div>
  );
}

/**
 * 찍은 사진: 방 그림에서 찍은 영역만 보이게 잘라 폴라로이드에 붙인다. 그림을 다시 그리는 것이라 서버는 영역만 들고 있다.
 * 방 그림 틀은 16:9 라서 사진 비율 = (w×16) : (h×9)
 */
export function PhotoPrint({ v, e, small = false, onTable = false }: { v: MysteryView; e: Extract<Evidence, { kind: "photo" }>; small?: boolean; onTable?: boolean }) {
  const loc = v.story.map.locations.find((l) => l.id === e.locationId);
  const f = e.frame;
  // 방 그림이 있는 장소의 사진은 사진 전체 기준 영역 (둘러보기, 2026-11-25). 없으면 16:9 방 그림 틀 기준
  const aspect = useImageAspect(loc?.image) ?? 3;
  const base = loc?.image ? aspect : 16 / 9;
  return (
    <div className={`${styles.polaroid} ${small ? styles.small : ""} ${onTable ? styles.onTable : ""}`}>
      <div className={styles.photoWin} style={{ aspectRatio: `${f.w * base} / ${f.h}` }}>
        {loc && (
          <div
            className={styles.photoArt}
            style={{ width: `${(100 / f.w) * 100}%`, height: `${(100 / f.h) * 100}%`, left: `${(-f.x / f.w) * 100}%`, top: `${(-f.y / f.h) * 100}%` }}
          >
            {loc.image ? <img className={styles.photoFull} src={loc.image} alt="" /> : <RoomArt mapImage={v.story.map.image} location={loc} />}
          </div>
        )}
      </div>
      <span className={styles.photoTag}>{evidenceTag(v, e)}</span>
    </div>
  );
}
