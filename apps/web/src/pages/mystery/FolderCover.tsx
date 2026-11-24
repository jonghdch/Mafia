import styles from "./FolderCover.module.css";

/**
 * 닫힌 파일철 표지 (피그마 파일철 383:650 닫힘): 맨 위 큰 이름·작은 줄, 사건명, 옆탭, 캐릭터 카드 앞면, CONFIDENTIAL 도장, MUR-PIA.
 * 배역 고르기(MM_ROLE_01)의 배역 카드와 오프닝·토론 오른쪽 아래 내 파일철에 같이 쓴다. 꾸밈이라 스크린 리더에는 부르는 쪽 이름만
 */
export function FolderCover({ title, sub, story, cardName, cardRole }: {
  /** 맨 위 큰 글자 (배역 이름, 사용자 2026-11-24 "배역 이름 크게") */
  title: string;
  /** 그 아래 작은 줄 */
  sub: string;
  story: string;
  /** 캐릭터 카드 앞면 이름·배역 */
  cardName: string;
  cardRole: string;
}) {
  return (
    <span className={styles.cover} aria-hidden="true">
      <span className={styles.roleName}>{title}</span>
      <span className={styles.taker}>{sub || " "}</span>
      <span className={styles.caseLabel}>사건명</span>
      <span className={styles.caseName}>{story}</span>
      <span className={styles.caseLine} />
      <span className={styles.sideTab}>
        <span>{story}</span>
      </span>
      <span className={styles.idCard}>
        <span className={styles.idShade} />
        <span className={styles.idLanyard} />
        <span className={styles.idInitial}>{cardName.slice(0, 1)}</span>
        <span className={styles.idCaption}>
          <span className={styles.idName}>{cardName}</span>
          <span className={styles.idRole}>{cardRole}</span>
        </span>
        <span className={styles.idTexture} />
      </span>
      <img className={styles.stamp} src="/mystery/stamp-confidential.webp" alt="" />
      <span className={styles.company}>
        <span className={styles.companyLine} />
        <span className={styles.companyName}>MUR-PIA Corporation</span>
        <span className={styles.companySub}>PROJECT LUMEN CORE</span>
      </span>
    </span>
  );
}
