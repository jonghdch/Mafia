import type { MapLocation } from "@mafia/engine";
import type { ReactNode } from "react";
import styles from "./MansionMap.module.css";

interface Props {
  /** 이야기 파일의 지도 그림 id. 아는 그림이 없으면 무늬 없는 바탕에 단추만 */
  image?: string;
  locations: MapLocation[];
  /** 이번 라운드에 내가 간 곳 */
  selected: string | null;
  /** 이동을 못 하는 때(이미 이동했거나 조사 단계가 아님) */
  locked: boolean;
  onPick?(locationId: string): void;
  /** 보기만 하는 지도(사건 파일): 장소는 버튼이 아닌 이름표, 누를 것이 없다 (사용자 2026-10-23 "아무런 행동도 할 수 없는 지도일 뿐") */
  display?: boolean;
}

/**
 * 머더 미스터리 지도. 그림은 장식이고, 장소는 이야기 파일의 x·y(%) 위치에 놓인 실제 버튼이다.
 * 그림 안에는 글자를 넣지 않는다 — 장소 이름은 버튼이 단다 (MM_PLAY_01).
 */
export function MansionMap({ image, locations, selected, locked, onPick, display = false }: Props) {
  return (
    <div className={styles.map} role="group" aria-label="저택 지도">
      {image === "test-mansion" ? <MansionPlan /> : <div className={styles.plain} aria-hidden="true" />}
      {locations.map((l) => {
        const mine = selected === l.id;
        if (display) {
          return (
            <span key={l.id} className={`${styles.pin} ${styles.label}`} style={{ left: `${l.x}%`, top: `${l.y}%` }} data-here={mine || undefined}>
              {l.name}
              {mine && <span className="sr-only"> (내가 마지막으로 간 곳)</span>}
            </span>
          );
        }
        return (
          <button
            key={l.id}
            type="button"
            className={styles.pin}
            style={{ left: `${l.x}%`, top: `${l.y}%` }}
            aria-pressed={mine}
            disabled={locked && !mine}
            onClick={() => {
              if (!locked) onPick?.(l.id);
            }}
          >
            {l.name}
          </button>
        );
      })}
    </div>
  );
}

/**
 * 저택 살인사건 평면도 그림 (피그마 "저택 평면도" 477:7043, 사용자 2026-11-24 "도면 이미지도 안넣었고").
 * 그림 위에 필름 그레인(곱하기 40%)과 가장자리 어둡게. 장소 이름표는 위에 따로 단다
 */
function MansionPlan() {
  return (
    <div className={styles.planArt} aria-hidden="true">
      <img src="/mystery/mansion-plan.webp" alt="" />
    </div>
  );
}

/**
 * 장소에 간 뒤 지도 대신 보여 주는 그 방 그림 (사용자 2026-10-23 "지도 사라지고 그 장소 이미지").
 * 이야기 파일에 방 그림(image)이 있으면 그것을, 없으면 평면도에서 그 방만 잘라 보여 준다. 방 이름표를 단다.
 */
export function RoomView({
  mapImage,
  location,
  hideName = false,
  children,
}: {
  mapImage?: string;
  location: MapLocation;
  /** 카메라를 켜면 장소 이름표를 숨긴다 (사용자 2026-11-24) */
  hideName?: boolean;
  /** 그림 위에 겹칠 것 (카메라 찍을 영역) */
  children?: ReactNode;
}) {
  return (
    <figure className={styles.room} aria-label={`${location.name} 모습`}>
      <RoomArt mapImage={mapImage} location={location} />
      {!hideName && <figcaption className={styles.roomName}>{location.name}</figcaption>}
      {children}
    </figure>
  );
}

/** 방 그림만 (틀 없이, 부모를 꽉 채움). 방 그림 틀과 찍은 사진이 같이 쓴다 */
export function RoomArt({ mapImage, location }: { mapImage?: string; location: MapLocation }) {
  const crop = mapImage === "test-mansion" ? TEST_MANSION_ROOMS[location.id] : undefined;
  return location.image ? (
    <img className={styles.roomImg} src={location.image} alt="" />
  ) : crop ? (
    <TestMansionPlan viewBox={crop} slice />
  ) : (
    <div className={styles.plain} aria-hidden="true" />
  );
}

/**
 * 저택 살인사건 평면도에서 방마다 잘라 낼 영역(viewBox, 벽 두께만큼 여유). 장소 id 기준.
 * 평면도가 이 코드 안 그림이라 자를 영역도 여기 둔다 (Claude 판단: 이야기 파일에는 그림 주소만)
 */
const TEST_MANSION_ROOMS: Record<string, string> = {
  study: "30 30 320 220",
  parlor: "330 30 340 280",
  bedroom: "650 30 320 220",
  kitchen: "30 230 320 240",
  cellar: "650 230 320 240",
  garden: "20 470 960 220",
};

/**
 * 저택 살인사건 평면도 (Claude 가 임의로 그림, 사용자 2026-10-20 "지도도 임의로 디자인해서").
 * 1000×700 기준: 위층 없는 단층 — 서재·응접실·침실 / 주방·현관·창고 / 아래 정원.
 * viewBox 를 주면 그 영역만 보인다(방 그림). slice = 틀을 꽉 채우고 넘치는 쪽을 자른다.
 */
function TestMansionPlan({ viewBox = "0 0 1000 700", slice = false }: { viewBox?: string; slice?: boolean }) {
  return (
    <svg
      className={styles.plan}
      viewBox={viewBox}
      preserveAspectRatio={slice ? "xMidYMid slice" : undefined}
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <pattern id="mm-floor" width="24" height="24" patternUnits="userSpaceOnUse">
          <rect width="24" height="24" className={styles.floor} />
          <path d="M0 12h24" className={styles.board} />
        </pattern>
        <pattern id="mm-tile" width="40" height="40" patternUnits="userSpaceOnUse">
          <rect width="40" height="40" className={styles.tileA} />
          <rect width="20" height="20" className={styles.tileB} />
          <rect x="20" y="20" width="20" height="20" className={styles.tileB} />
        </pattern>
      </defs>

      {/* 정원 */}
      <rect x="0" y="0" width="1000" height="700" className={styles.grounds} />
      <rect x="40" y="500" width="920" height="170" rx="18" className={styles.lawn} />
      <path d="M500 460 V560 M500 640 V670" className={styles.path} />
      <rect x="60" y="515" width="300" height="22" rx="11" className={styles.hedge} />
      <rect x="640" y="515" width="300" height="22" rx="11" className={styles.hedge} />
      <rect x="60" y="635" width="300" height="22" rx="11" className={styles.hedge} />
      <rect x="640" y="635" width="300" height="22" rx="11" className={styles.hedge} />
      {[150, 190, 230, 270].map((x) => (
        <circle key={x} cx={x} cy="586" r="13" className={styles.rose} />
      ))}
      {[730, 770, 810, 850].map((x) => (
        <circle key={x} cx={x} cy="586" r="13" className={styles.rose} />
      ))}
      <circle cx="500" cy="600" r="46" className={styles.fountain} />
      <circle cx="500" cy="600" r="30" className={styles.water} />
      <circle cx="500" cy="600" r="8" className={styles.fountain} />

      {/* 바닥 */}
      <rect x="40" y="40" width="920" height="420" fill="url(#mm-floor)" />
      <rect x="340" y="300" width="320" height="160" fill="url(#mm-tile)" />
      <rect x="40" y="240" width="300" height="220" fill="url(#mm-tile)" />

      {/* 서재: 책장, 책상, 의자, 벽난로 */}
      <rect x="60" y="56" width="250" height="18" className={styles.furniture} />
      {[80, 110, 140, 170, 200, 230, 260, 290].map((x) => (
        <path key={x} d={`M${x} 56 V74`} className={styles.detail} />
      ))}
      <rect x="120" y="120" width="120" height="56" rx="4" className={styles.furniture} />
      <circle cx="180" cy="196" r="14" className={styles.furniture} />
      <rect x="300" y="110" width="28" height="70" className={styles.hearth} />
      <path d="M44 100 V170 M50 100 V170" className={styles.window} />

      {/* 응접실: 벽난로, 깔개, 소파, 안락의자 */}
      <rect x="455" y="44" width="90" height="22" className={styles.hearth} />
      <ellipse cx="500" cy="170" rx="120" ry="66" className={styles.rug} />
      <rect x="425" y="200" width="150" height="34" rx="10" className={styles.furniture} />
      <rect x="380" y="120" width="40" height="40" rx="8" className={styles.furniture} />
      <rect x="580" y="120" width="40" height="40" rx="8" className={styles.furniture} />
      <circle cx="500" cy="150" r="20" className={styles.furniture} />

      {/* 침실: 침대, 베개, 옷장, 협탁 */}
      <rect x="770" y="66" width="130" height="100" rx="6" className={styles.furniture} />
      <rect x="782" y="74" width="48" height="22" rx="6" className={styles.detailFill} />
      <rect x="840" y="74" width="48" height="22" rx="6" className={styles.detailFill} />
      <rect x="682" y="60" width="30" height="110" className={styles.furniture} />
      <rect x="912" y="70" width="28" height="28" className={styles.furniture} />

      {/* 주방: ㄱ자 조리대, 화구, 식탁 */}
      <rect x="56" y="256" width="26" height="188" className={styles.furniture} />
      <rect x="56" y="418" width="268" height="26" className={styles.furniture} />
      <circle cx="69" cy="290" r="8" className={styles.detail} />
      <circle cx="69" cy="320" r="8" className={styles.detail} />
      <rect x="160" y="310" width="100" height="62" rx="4" className={styles.furniture} />

      {/* 현관: 계단 */}
      <rect x="580" y="320" width="64" height="120" className={styles.furniture} />
      {[340, 360, 380, 400, 420].map((y) => (
        <path key={y} d={`M580 ${y} H644`} className={styles.detail} />
      ))}

      {/* 창고: 상자, 술통 */}
      <rect x="690" y="272" width="56" height="56" className={styles.crate} />
      <rect x="752" y="272" width="56" height="56" className={styles.crate} />
      <rect x="690" y="334" width="56" height="56" className={styles.crate} />
      <circle cx="900" cy="300" r="24" className={styles.crate} />
      <circle cx="900" cy="410" r="24" className={styles.crate} />

      {/* 벽: 바깥벽 + 칸막이, 문틈은 바닥색으로 덮는다 */}
      <rect x="40" y="40" width="920" height="420" className={styles.wall} />
      <path d="M340 40 V460 M660 40 V460 M40 240 H340 M660 240 H960 M340 300 H660" className={styles.inner} />
      <g className={styles.door}>
        <rect x="334" y="150" width="12" height="44" />
        <rect x="654" y="150" width="12" height="44" />
        <rect x="334" y="368" width="12" height="44" />
        <rect x="654" y="368" width="12" height="44" />
        <rect x="474" y="294" width="52" height="12" />
        <rect x="168" y="234" width="44" height="12" />
        <rect x="474" y="454" width="52" height="12" />
      </g>
    </svg>
  );
}
