import { HeadphoneOff, Headset, Mic, MicOff, Volume2, VolumeOff } from "lucide-react";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { InfoButton } from "../../components/InfoTip";
import { LeaveButton } from "../../components/LeaveButton";
import { SpectatorLeave } from "../../components/SpectatorLeave";
import { useMeshSnapshot, useVoice, useVoiceChatSnapshot } from "../../components/VoiceLink";
import { formatTime } from "../../lib/gameText";
import { useRoom } from "../../lib/RoomContext";
import { useCountdown } from "../../lib/useCountdown";
import { FolderCover } from "./FolderCover";
import type { Named } from "./mysteryHelpers";
import styles from "./SceneHud.module.css";

/** 지금 말하는 사람 id (내 자리는 "me" 로 오므로 내 id 로 바꾼다). 음성 방식이 아니면 빈 집합 */
export function useSpeaking(v: Named): Set<string> {
  const { mesh } = useVoice();
  const s = useMeshSnapshot(mesh);
  return new Set(s.speaking.map((id) => (id === "me" ? (v.viewerId ?? id) : id)));
}

/**
 * 장면 머리 (피그마 오프닝 462:7624 · 조사 350:1702 공통): 왼쪽 위 "제목 · 단계 (i)" + 남은 시간,
 * 가운데 위 음성 막대(음성·음성 채팅 방식일 때) 와 옆에 붙일 것(조사 중 카메라 바), 오른쪽 위 나가기
 */
export function SceneHud({ v, phaseLabel, spectator, onRules, voiceLabel, heard, beside, voiceOff = false, leaveRight, voiceIdle }: {
  v: Named;
  phaseLabel: string;
  spectator: boolean;
  onRules(): void;
  /** 음성 막대 이름, 예: "오프닝 · 모두", "서재 · 2명" */
  voiceLabel: string;
  /** 음성 막대에 동그라미로 보일 사람 (기본: 모두) */
  heard?: Named["players"];
  /** 음성 막대 오른쪽에 붙일 것 */
  beside?: ReactNode;
  /** 음성 입력(받아쓰기)을 더 못 쓰는 때 (오프닝 소개를 다 했을 때) */
  voiceOff?: boolean;
  /** 나가기를 아이콘 버튼으로, 화면 오른쪽 끝에서 이만큼 (조사 프레임은 174px). 없으면 글자 버튼, 오른쪽 28px */
  leaveRight?: number;
  /** 아직 아무와도 이어지지 않은 때(조사 장소 고르기)의 안내. 음성 방식이면 막대가 "음성 꺼짐" 모양이 된다 (피그마 350:1194 voice-bar) */
  voiceIdle?: string;
}) {
  const { state } = useRoom();
  const remaining = useCountdown(state.deadline, state.clockOffset);
  return (
    <>
      <div className={styles.hud}>
        <h1 className={styles.title} aria-live="polite">
          {v.story.title} <span className={styles.dot}>·</span> <span className={styles.phase}>{phaseLabel}</span>
        </h1>
        <InfoButton label="규칙 보기" onClick={onRules} />
        {spectator && <span className={styles.tag}>관전 중</span>}
        <span className={styles.timer} aria-label="남은 시간">
          <span className={styles.timerDot} aria-hidden="true" />
          {remaining === null ? "" : formatTime(remaining)}
        </span>
      </div>
      <div className={styles.center}>
        {!spectator && <VoiceBar v={v} label={voiceLabel} heard={heard ?? v.players} off={voiceOff} idle={voiceIdle} />}
        {beside}
      </div>
      <div className={styles.leave} style={leaveRight !== undefined ? { right: leaveRight, top: 14 } : undefined}>
        {spectator ? <SpectatorLeave /> : <LeaveButton icon />}
      </div>
    </>
  );
}

/** 가운데 막대: 이름·함께 있는 사람은 늘. ① 음성 = 말하는 사람·마이크, ② 음성 채팅 = 받아쓰기 켜기·끄기, ③ 일반 채팅 = 버튼 없음 */
function VoiceBar({ v, label, heard, off, idle }: { v: Named; label: string; heard: Named["players"]; off: boolean; idle?: string }) {
  const { mesh, chat } = useVoice();
  const meshSnap = useMeshSnapshot(mesh);
  const speech = useVoiceChatSnapshot(chat);
  const speaking = useSpeaking(v);
  const micBtn = mesh && (
    <button
      type="button"
      className={styles.voiceBtn}
      data-on={meshSnap.micOn || undefined}
      aria-pressed={meshSnap.micOn}
      aria-label={meshSnap.micOn ? "마이크 끄기" : "마이크 켜기"}
      disabled={meshSnap.micPending}
      onClick={() => void mesh.setMic(!meshSnap.micOn)}
    >
      {meshSnap.micOn ? <Mic size={16} aria-hidden="true" /> : <MicOff size={16} aria-hidden="true" />}
    </button>
  );
  // 장소 고르는 중 = 아무와도 안 이어짐 (피그마 350:1194): 소리 꺼짐 아이콘 · "음성 꺼짐" | 마이크 · 안내
  if (mesh && idle) {
    return (
      <div className={styles.voiceBar} data-idle="">
        <VolumeOff size={14} aria-hidden="true" />
        <span className={styles.voiceOff}>음성 꺼짐</span>
        <span className={styles.voiceRule} aria-hidden="true" />
        {micBtn}
        <span className={styles.voiceIdle}>{idle}</span>
      </div>
    );
  }
  // 막대는 대화 방식과 상관없이 늘 보인다(이름·사람). 마이크·받아쓰기 버튼만 방식에 따라 (사용자 2026-11-25 "헤더 중앙에 탭 없는데… 넣어줘")
  return (
    <div className={styles.voiceBar}>
      <Volume2 size={14} aria-hidden="true" />
      <span className={styles.voiceLabel}>{label}</span>
      <ul className={styles.heard} aria-label={mesh ? "함께 듣는 사람" : "함께 있는 사람"}>
        {heard.map((p) => (
          <li key={p.id} className={styles.heardDot} data-me={p.id === v.viewerId || undefined} data-on={speaking.has(p.id) || undefined} title={p.name}>
            {p.name.slice(0, 1)}
          </li>
        ))}
      </ul>
      {mesh ? (
        <>
          {speaking.size > 0 && (
            <>
              <Level />
              <span className={styles.voiceWho} role="status">{v.players.filter((p) => speaking.has(p.id)).map((p) => p.name).join(", ")}</span>
            </>
          )}
          <span className={styles.voiceRule} aria-hidden="true" />
          {micBtn}
          {/* 듣기 켜기·끄기 (피그마 voice-btn · 듣기 (헤드셋)) */}
          <button
            type="button"
            className={styles.voiceBtn}
            aria-pressed={meshSnap.listening}
            aria-label={meshSnap.listening ? "듣기 끄기" : "듣기 켜기"}
            onClick={() => mesh.setListening(!meshSnap.listening)}
          >
            {meshSnap.listening ? <Headset size={16} aria-hidden="true" /> : <HeadphoneOff size={16} aria-hidden="true" />}
          </button>
        </>
      ) : chat ? (
        <>
          <span className={styles.voiceWho} role="status">
            {!speech.supported ? "이 브라우저는 음성 입력을 지원하지 않아요" : speech.status === "listening" ? "듣는 중" : "음성 입력 꺼짐"}
          </span>
          <span className={styles.voiceRule} aria-hidden="true" />
          <button
            type="button"
            className={styles.voiceBtn}
            data-on={speech.status === "listening" || undefined}
            aria-pressed={speech.status === "listening"}
            aria-label={speech.status === "listening" ? "음성 입력 끄기" : "음성 입력 켜기"}
            disabled={!speech.supported || off}
            onClick={() => (speech.status === "listening" ? chat?.stop() : chat?.start())}
          >
            {speech.status === "listening" ? <Mic size={16} aria-hidden="true" /> : <MicOff size={16} aria-hidden="true" />}
          </button>
        </>
      ) : null}
    </div>
  );
}

/** 오른쪽 아래 내 파일철 (닫힘, 20%만 보임, 피그마 파일철 383:650). 누르면 사건 파일 */
export function MyFolder({ v, onCase }: { v: Named; onCase(): void }) {
  const me = v.players.find((p) => p.id === v.viewerId);
  if (!v.you || !me) return null;
  // 장면 틀(position: fixed)은 따로 쌓임 맥락이라 그 안에서는 봉투(z 40)보다 앞에 못 온다. body 로 꺼내 봉투 앞에 둔다
  return createPortal(
    <button type="button" className={styles.folder} aria-label="사건 파일 열기" onClick={onCase}>
      <span className={styles.folderTilt}>
        <FolderCover title={me.role.name} sub={me.name} story={v.story.title} cardName={me.name} cardRole={me.role.name} />
      </span>
    </button>,
    document.body,
  );
}

/** 말하는 중 막대 (피그마 voice/level 342:2005) */
export function Level() {
  return (
    <span className={styles.level} aria-hidden="true">
      <i style={{ height: 6 }} />
      <i style={{ height: 12 }} />
      <i style={{ height: 8 }} />
      <i style={{ height: 14 }} />
      <i style={{ height: 5 }} />
    </span>
  );
}
