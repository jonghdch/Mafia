import type { MysteryPhase } from "@mafia/engine";
import { FolderOpen } from "lucide-react";
import { useEffect, useState } from "react";
import { CaseFile } from "../components/CaseFile";
import { Dialog } from "../components/Dialog";
import { ErrorLine } from "../components/ErrorLine";
import { InfoButton } from "../components/InfoTip";
import { LeaveButton } from "../components/LeaveButton";
import { Lineup } from "../components/Lineup";
import { MansionMap } from "../components/MansionMap";
import { MysteryRules } from "../components/MysteryRules";
import { PlayerCardDialog, type CardTarget } from "../components/PlayerCardDialog";
import { SpectatorLeave } from "../components/SpectatorLeave";
import ui from "../components/ui.module.css";
import { formatTime } from "../lib/gameText";
import { useRoom } from "../lib/RoomContext";
import { MysteryCasting } from "./MysteryCasting";
import { MysteryRuleSheet, rulesRead } from "./MysteryRuleSheet";
import { MysteryRole } from "./MysteryRole";
import { useCountdown } from "../lib/useCountdown";
import styles from "./MysteryPlay.module.css";
import { Discuss } from "./mystery/Discuss";
import { Ending } from "./mystery/Ending";
import { Envelope } from "./mystery/Envelope";
import { FoundClues } from "./mystery/FoundClues";
import { inRoom, lastPlace, withPersonaNames } from "./mystery/mysteryHelpers";
import { Investigate } from "./mystery/Investigate";
import { Opening } from "./mystery/Opening";
import { Players } from "./mystery/Players";
import { Stage } from "./mystery/Stage";

// 화면 조각 = ./mystery/* (참가자 줄·단계별 본문·조사·대화·지목·엔딩·조사 결과). CSS 는 이 화면의 MysteryPlay.module.css 하나를 같이 쓴다
export { withPersonaNames };

export function phaseTitle(phase: MysteryPhase, round: number): string {
  switch (phase) {
    case "reading": return "대본 읽기";
    case "opening": return "오프닝";
    case "investigate": return `${round}라운드 조사`;
    case "discuss": return `${round}라운드 토론`;
    case "accuse": return "범인 지목";
    case "ended": return "엔딩";
  }
}

/** MM_PLAY_01 머더 미스터리 게임. 서버가 내게 준 보기(mview)만 그린다 */
/**
 * 사람이 나가면 판이 멈춘다 (사용자 2026-12-08 "머더 미스터리는 한 명이 나가면 게임 진행이 멈춰야함").
 * 어느 화면에 있든 맨 위에 누구를 기다리는지 띄운다
 */
export function MysteryPlay() {
  const { state, actions } = useRoom();
  const isHost = state.mySeatId !== null && state.mySeatId === state.hostId;
  const away = state.seats.filter((s) => !s.isAI && !s.connected).map((s) => s.personaName || s.nickname);
  return (
    <>
      {state.paused && (
        <p role="status" className={styles.paused}>
          {away.length > 0 ? `${away.join(", ")} 님이 나갔어요. 돌아올 때까지 게임을 멈춰요.` : "게임을 멈췄어요."} 남은 시간은 그대로예요.
          {/* 방장은 저장하고 닫을 수 있다. 나중에 방 만들기 > 스토리 > 이어하기 (사용자 2026-12-08) */}
          {isHost && (
            <button type="button" className={styles.pausedSave} onClick={() => actions.saveGame()}>
              저장하고 나가기
            </button>
          )}
        </p>
      )}
      <MysteryPlayBody />
    </>
  );
}

function MysteryPlayBody() {
  const { state } = useRoom();
  const raw = state.mystery;
  const remaining = useCountdown(state.deadline, state.clockOffset);
  const [sheet, setSheet] = useState<"story" | "map" | "rules" | "case" | null>(null);
  const [cardOf, setCardOf] = useState<CardTarget | null>(null);
  // 조사 중 [다른 장소로]를 눌러 지도를 다시 연 상태. 지도가 폭을 다 쓰게 두 칸 배치를 끈다. 옮기거나 라운드가 바뀌면 닫는다
  const [browsing, setBrowsing] = useState(false);
  useEffect(() => setBrowsing(false), [raw?.round, raw?.you?.move]);
  // 단계·라운드가 바뀌면 맨 위로. 긴 토론 화면을 내려 [결론 내리기]를 누르면 지목 칸이 화면 위쪽 밖에 생겨 안 보였다 (사용자 2026-11-25 "범인 지목 팝업도 안떠")
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [raw?.phase, raw?.round]);
  // 배역 고르기 앞의 룰지 (v2.81, 사용자 2026-12-03). 관전자는 건너뛴다
  const [ruledNow, setRuled] = useState(false);
  const ruled = ruledNow || rulesRead(state.code);
  const castingSpectator = !!state.casting && (state.spectator || state.casting.viewerId === null);
  if (state.casting && !raw && !ruled && !castingSpectator) return <MysteryRuleSheet title={state.casting.story.title} onDone={() => setRuled(true)} />;
  // 대본 읽기 전 배역 고르기 (2026-11-24). 판 보기(mview)가 오면 casting 은 비워진다
  if (state.casting && !raw) return <MysteryCasting v={state.casting} spectator={state.spectator || state.casting.viewerId === null} />;
  if (!raw) {
    return (
      <div className={styles.page}>
        <p role="status" className={styles.loading}>게임 정보를 받는 중이에요…</p>
      </div>
    );
  }
  // 페르소나를 고른 사람은 페르소나 이름으로 부른다 (닉네임은 참가자 줄에 작게)
  const named = withPersonaNames(raw, state.seats);
  const v = named;
  const spectator = state.spectator || !v.you;
  // 대본 읽기가 끝나면 오프닝 전에 참가자 소개 (사용자 2026-10-23). 서버는 그동안 대본 읽기 단계에 머문다
  if (state.phase === "lineup") return <Lineup />;
  if (v.phase === "reading") return <MysteryRole v={v} spectator={spectator} />;
  // 오프닝은 머리줄·참가자 줄 없이 장면 하나 (피그마 462:7624, 사용자 2026-11-24)
  const opening = v.phase === "opening";
  // 조사도 장면 하나 (피그마 482:6553 · 350:1702, 사용자 2026-11-25)
  const investigate = v.phase === "investigate";
  // 토론도 장면 하나 (피그마 섹션 465:7042, 사용자 2026-11-25 "피그마랑 똑같이 해달라니까").
  // 범인 지목은 같은 탁자 장면 위 지목서 종이 (피그마 458:4653, 사용자 2026-11-25 "범인 지목 팝업도 안떠 지금")
  const discuss = v.phase === "discuss" || v.phase === "accuse";
  const scene = opening || investigate || discuss;
  return (
    <div className={styles.page}>
      {opening && <Opening v={named} spectator={spectator} onRules={() => setSheet("rules")} onCase={() => setSheet("case")} onCard={setCardOf} />}
      {investigate && (
        <Investigate
          v={named}
          spectator={spectator}
          browsing={browsing}
          setBrowsing={setBrowsing}
          onRules={() => setSheet("rules")}
          onCase={() => setSheet("case")}
          onCard={setCardOf}
          caseOpen={sheet === "case"}
        />
      )}
      {discuss && <Discuss v={named} spectator={spectator} onRules={() => setSheet("rules")} onCase={() => setSheet("case")} onCard={setCardOf} />}
      {!scene && (
        <>
      <header className={`${styles.header} ${!v.you ? styles.headerMany : ""}`}>
        {/* 머리줄 = 왼쪽 제목 + (i) 규칙 · 한가운데 남은 시간 · 오른쪽 [나가기] (사용자 2026-10-23 "헤더의 규칙을 (i)로 바꾸고 저택 살인사건 · 3라운드 토론 바로 오른쪽에 둬. 타이머는 헤더의 한 가운데에 둬야함").
            세 칸 격자(1fr auto 1fr)라 양쪽 폭과 상관없이 시간이 정가운데. 제목이 길면 말줄임 */}
        <div className={styles.headLeft}>
          <h1 className={styles.title} aria-live="polite">
            {v.story.title} · {phaseTitle(v.phase, v.round)}
          </h1>
          <InfoButton label="규칙 보기" onClick={() => setSheet("rules")} />
          {spectator && <span className={styles.tag}>관전 중</span>}
        </div>
        <span className={styles.timer} aria-label="남은 시간">
          {remaining === null || v.phase === "ended" ? "" : formatTime(remaining)}
        </span>
        <div className={styles.headRight}>
          {/* 언제든 다시 보기: 처음 이야기, 지도 (사용자 2026-10-20). 참가자는 사건 파일에 둘 다 있어서 관전자에게만 (Claude 판단, 2026-10-23) */}
          {!v.you && (
            <>
              <button type="button" className={`${ui.button} ${ui.ghost}`} onClick={() => setSheet("story")}>사건 개요</button>
              <button type="button" className={`${ui.button} ${ui.ghost}`} onClick={() => setSheet("map")}>지도</button>
            </>
          )}
          {spectator || v.phase === "ended" ? <SpectatorLeave /> : <LeaveButton />}
        </div>
      </header>
      <Players
        v={named}
        onOpen={setCardOf}
        extra={
          // 참가자 줄 오른쪽 끝에 [사건 파일] (사용자 2026-10-23 "이 줄에서 우측 정렬"). 관전자는 배역이 없어 없다.
          // [공개된 단서] 버튼과 창은 없앴다 (사용자 2026-11-24 "머리줄 [공개된 단서] 버튼 빼줘") — 공개한 자료는 토론 탁자에 놓인다
          v.you ? (
            <div className={styles.rowActions}>
              <button type="button" className={`${ui.button} ${ui.ghost} ${styles.caseBtn}`} onClick={() => setSheet("case")}>
                <FolderOpen size={16} aria-hidden="true" />
                사건 파일
              </button>
            </div>
          ) : undefined
        }
      />
        </>
      )}
      {/* 읽기만 하는 창이라 바깥을 눌러도, [닫기]로도 닫힌다. 전에는 Esc 뿐이었다 (사용자 2026-10-22 "팝업 안꺼지는데") */}
      <Dialog dismissible open={sheet === "story"} onClose={() => setSheet(null)} title="사건 개요">
        <p className={styles.intro}>{v.story.intro}</p>
        <SheetClose onClose={() => setSheet(null)} />
      </Dialog>
      <Dialog dismissible wide open={sheet === "map"} onClose={() => setSheet(null)} title="지도">
        <div className={styles.mapSheet}>
          <MansionMap image={v.story.map.image} locations={v.story.map.locations} selected={lastPlace(v)} locked />
          <p className={ui.hint}>{lastPlace(v) ? `강조된 곳이 내가 마지막으로 간 장소예요.` : "아직 간 곳이 없어요."}</p>
        </div>
        <SheetClose onClose={() => setSheet(null)} />
      </Dialog>
      <Dialog dismissible open={sheet === "rules"} onClose={() => setSheet(null)} title="게임 규칙">
        <MysteryRules />
        <SheetClose onClose={() => setSheet(null)} />
      </Dialog>
      <CaseFile v={named} open={sheet === "case"} onClose={() => setSheet(null)} scene={investigate} />
      <FoundClues v={v} />
      {/* 모은 자료는 늘 봉투에 (사용자 2026-11-24). 화면 오른쪽 아래, 참가자에게만 */}
      {/* 조사 중 사건 파일을 펼치면 오른쪽 아래 봉투·파일철은 치운다 (피그마 609:6481) */}
      {!(investigate && sheet === "case") && <Envelope v={v} />}
      {/* 머더 미스터리는 페르소나를 고르지 않으므로 roomCode 를 넘기지 않는다: 내 카드는 늘 프로필 카드 (사용자 2026-11-17) */}
      <PlayerCardDialog target={cardOf} onClose={() => setCardOf(null)} />
      {/* 오른쪽 칸(내 단서·공개된 단서)을 없애 본문이 폭을 다 쓴다 (사용자 2026-10-23) */}
      {scene ? (
        <div className={styles.sceneError}>
          <ErrorLine error={state.lastError} />
        </div>
      ) : (
      <div className={`${styles.body} ${inRoom(v) && !browsing ? styles.bodyWide : ""}`}>
        <main className={styles.main}>
          {v.phase === "ended" ? <Ending v={v} /> : <Stage v={v} spectator={spectator} />}
          <ErrorLine error={state.lastError} />
        </main>
      </div>
      )}
    </div>
  );
}

function SheetClose({ onClose }: { onClose: () => void }) {
  return (
    <div className={styles.sheetClose}>
      <button type="button" className={`${ui.button} ${ui.primary}`} onClick={onClose}>닫기</button>
    </div>
  );
}
