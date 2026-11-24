import { useEffect, useState, type ReactNode } from "react";
import { personaStats } from "../lib/profile";
import type { PersonaRecord } from "../lib/personaRecord";
import { IdCard, NO_CODE } from "./IdCard";
import styles from "./PersonaCard.module.css";

interface Props {
  id: string;
  name: string;
  photo: string | null;
  /** 업적 칭호 */
  title: string;
  /** 뒷면 칭호 자리에 들어가는 한 줄 소개 */
  intro: string;
  /** 페르소나 주인의 유저 코드. 앞·뒷면 모두 이 값 (사용자 2026-10-19). null 이면 대시 */
  userCode: string | null;
  /** 이 페르소나로 한 판수·이긴 횟수. 앞면 칭호 아래 (사용자 2026-10-19). 없으면 줄을 그리지 않는다 (AI) */
  record?: PersonaRecord;
  /** false 면 앞면만 (뒤집기 없음). 게임 준비의 페르소나 고르기처럼 카드를 누르는 동작이 따로 있을 때 */
  flippable?: boolean;
  /** 뒷면을 바꿀 때 (AI 는 스탯이 없다). 없으면 소개·스탯 요원증 */
  back?: ReactNode;
  /** 사진이 없거나 못 불러올 때 앞면 가운데 글자 */
  fallback?: string;
}

/**
 * 페르소나 요원증. 앞면 = 카드 전체가 사진(종이 질감은 그대로) + 이름·칭호,
 * 뒷면 = 프로필 요원증에서 사진을 빼고 경험치 대신 스탯 (사용자 결정 2026-10-19).
 */
export function PersonaCard({ id, name, photo, title, intro, userCode, record, flippable = true, back: backCard, fallback = "?" }: Props) {
  const [back, setBack] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [photo]);
  return (
    <div className={styles.wrap}>
      {/* 카드 어디를 눌러도 뒤집힌다: 돌아가는 카드 밖에서 카드 전체를 덮는 투명 버튼 */}
      {flippable && (
        <button
          type="button"
          className={styles.flipHit}
          aria-label="카드 뒤집기"
          aria-pressed={back}
          onClick={() => setBack((b) => !b)}
        />
      )}
      <div className={styles.flipper} data-back={back}>
        <div className={styles.face} role="group" aria-label="카드 앞면" aria-hidden={back || undefined}>
          <div className={styles.front}>
            {photo && !failed ? (
              <img className={styles.photo} src={photo} alt="" aria-hidden="true" onError={() => setFailed(true)} />
            ) : (
              <span className={styles.noPhoto} aria-hidden="true">
                {fallback}
              </span>
            )}
            <span className={styles.lanyard} aria-hidden="true" />
            {/* 코드번호는 카드 맨 위, 목걸이 구멍 아래 (사용자 2026-10-19) */}
            <p className={styles.code}>{userCode ?? NO_CODE}</p>
            <div className={styles.caption}>
              <p className={styles.name}>{name}</p>
              <p className={styles.title}>{title}</p>
              {record && (
                <p className={styles.record}>
                  {record.played}판 · {record.won}승
                </p>
              )}
            </div>
          </div>
        </div>
        {flippable && (
          <div className={`${styles.face} ${styles.backFace}`} role="group" aria-label="카드 뒷면" aria-hidden={!back || undefined}>
            {backCard ?? <IdCard agent={{ id, name, photo: null, title: intro }} stats={personaStats(id)} code={userCode} />}
          </div>
        )}
      </div>
    </div>
  );
}
