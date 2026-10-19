import { idCode, idNumber } from "../lib/profile";
import { Avatar } from "./Avatar";
import styles from "./IdCard.module.css";

/** 코드번호로 그리는 꾸밈용 바코드. 실제로 읽히는 규격은 아니다. */
function Barcode({ code }: { code: string }) {
  const bars: { x: number; w: number }[] = [];
  let x = 0;
  for (const ch of code) {
    const v = ch.charCodeAt(0);
    for (const w of [(v % 3) + 1, (Math.floor(v / 3) % 2) + 1, (Math.floor(v / 7) % 3) + 1]) {
      bars.push({ x, w });
      x += w + 1 + (v % 2);
    }
  }
  return (
    <svg className={styles.barcode} data-barcode viewBox={`0 0 ${x} 10`} preserveAspectRatio="none" aria-hidden="true">
      {bars.map((b) => (
        <rect key={b.x} x={b.x} width={b.w} height={10} />
      ))}
    </svg>
  );
}

/** 유저 코드가 없을 때(로그인 전) 코드 자리 */
export const NO_CODE = "-".repeat(14);

interface Props {
  /** 없으면 게스트 카드: 이름 자리에 "게스트", 칭호·경험치·번호는 숨긴다 */
  agent: { id: string; name: string; photo: string | null; title: string } | null;
  /** 페르소나 카드 뒷면: 사진을 빼고 경험치 자리에 스탯 막대를 넣는다 */
  stats?: { label: string; value: number }[];
  /** 코드번호에 찍을 유저 코드. null 이면 대시(로그인 전). 바코드는 꾸밈이라 그대로 그린다 */
  code: string | null;
  /** 경험치 합계. 내 카드만 안다(다른 사람 것은 서버가 아직 모른다) */
  exp?: number;
}

/** 막대는 다음 1000 까지 얼마나 찼는지 (레벨 기능이 생기기 전 임시) */
const EXP_STEP = 1000;

/** 요원증 모양 카드. 화면 폭과 상관없이 크기·배치가 고정이다 (반응형 금지, 사용자 결정 2026-10-19). */
export function IdCard({ agent, stats, code, exp = 0 }: Props) {
  const fill = Math.round(((exp % EXP_STEP) / EXP_STEP) * 100);
  return (
    <div className={styles.card}>
      <span className={styles.lanyard} aria-hidden="true" />
      <div className={styles.cardTop}>
        <span className={styles.cardCorner}>OPS.</span>
        <p className={styles.cardLabel}>FIELD AGENT ID</p>
        <span className={styles.cardCorner}>{agent ? idNumber(agent.id) : ""}</span>
      </div>
      <span className={styles.cardSpacer} aria-hidden="true" />
      {!stats && <Avatar photo={agent?.photo ?? null} name={agent?.name ?? ""} size={96} />}
      <p className={styles.cardName}>{agent ? agent.name : "게스트"}</p>
      {agent && (
        <>
          {/* 칭호·경험치는 업적 기능이 생기기 전까지 기본값 */}
          <p className={styles.cardTitle}>{agent.title}</p>
          {stats ? (
            <div className={styles.stats}>
              {stats.map((st) => (
                <div key={st.label} className={styles.stat}>
                  <span className={styles.statLabel}>{st.label}</span>
                  <div
                    className={styles.expBar}
                    role="meter"
                    aria-label={st.label}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={st.value}
                  >
                    <span className={styles.expFill} style={{ width: `${st.value}%` }} />
                  </div>
                  <span className={styles.statValue}>{st.value}</span>
                </div>
              ))}
            </div>
          ) : (
            <div className={styles.exp}>
              <span className={styles.expLabel}>EXP</span>
              <div
                className={styles.expBar}
                role="meter"
                aria-label="경험치"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={fill}
              >
                <span className={styles.expFill} style={{ width: `${fill}%` }} />
              </div>
              <span className={styles.expValue}>{exp}</span>
            </div>
          )}
          <p className={styles.cardCode}>{code ?? NO_CODE}</p>
          <Barcode code={code ?? idCode(agent.id)} />
        </>
      )}
      {/* 남는 높이를 위아래 spacer가 나눠 가져 띠-사진, 바코드-선 간격을 같게 한다 */}
      <span className={styles.cardSpacer} aria-hidden="true" />
      <span className={styles.cardRule} aria-hidden="true" />
      <p className={styles.cardBrand}>MAFIA</p>
    </div>
  );
}
