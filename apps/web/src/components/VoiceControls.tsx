import type { MysteryView } from "@mafia/engine";
import { Mic, MicOff } from "lucide-react";
import ui from "./ui.module.css";
import styles from "./VoiceControls.module.css";
import { useMeshSnapshot, useVoice, useVoiceChatSnapshot } from "./VoiceLink";

const nameOf = (v: MysteryView, id: string) => (id === "me" ? "나" : v.players.find((p) => p.id === id)?.name ?? "");

/**
 * 대화 칸 위 한 줄 (MM_PLAY_01, 사용자 2026-11-24). 방식에 따라:
 * ① 음성 = [마이크 켜기/끄기] + 말하는 사람, ② 음성 채팅 = [음성 입력 켜기/끄기] + 상태. ③ 일반 채팅은 아무것도 없다.
 * 문구·위치는 Claude 판단.
 */
export function VoiceControls({ v, allowSpeech = true }: { v: MysteryView; allowSpeech?: boolean }) {
  const { mesh, chat } = useVoice();
  if (mesh) return <MeshBar v={v} />;
  if (chat) return allowSpeech ? <SpeechBar /> : null;
  return null;
}

function MeshBar({ v }: { v: MysteryView }) {
  const { mesh } = useVoice();
  const s = useMeshSnapshot(mesh);
  const talking = s.speaking.map((id) => nameOf(v, id)).filter(Boolean);
  let note: string;
  if (s.micError === "denied") note = "마이크를 쓸 수 없어요. 브라우저 설정에서 마이크를 허용해 주세요.";
  else if (s.micError === "unavailable") note = "마이크를 찾지 못했어요. 연결을 확인해 주세요.";
  else if (s.micPending) note = "마이크를 켜는 중…";
  else if (talking.length) note = `말하는 중: ${talking.join(", ")}`;
  else if (s.peers.length === 0) note = v.phase === "investigate" ? "이 장소에서 들리는 사람이 없어요." : "들리는 사람이 없어요.";
  else note = s.micOn ? "마이크가 켜져 있어요." : "마이크가 꺼져 있어요. 듣기만 해요.";
  return (
    <div className={styles.bar}>
      <button
        type="button"
        className={`${ui.button} ${s.micOn ? ui.primary : ""}`}
        aria-pressed={s.micOn}
        disabled={s.micPending}
        onClick={() => void mesh?.setMic(!s.micOn)}
      >
        {s.micOn ? <Mic size={16} aria-hidden="true" /> : <MicOff size={16} aria-hidden="true" />}
        {s.micOn ? "마이크 끄기" : "마이크 켜기"}
      </button>
      <p className={s.micError ? ui.error : ui.hint} role="status" aria-live="polite">{note}</p>
    </div>
  );
}

function SpeechBar() {
  const { chat } = useVoice();
  const s = useVoiceChatSnapshot(chat);
  if (!s.supported) {
    return <p className={ui.hint}>이 브라우저는 음성 인식을 지원하지 않아요. 타자로 입력해 주세요. (크롬·엣지·사파리에서 쓸 수 있어요)</p>;
  }
  const on = s.status === "listening";
  const note =
    s.status === "listening" ? "듣는 중… 말을 마치면 채팅에 올라가요."
    : s.status === "unavailable" ? "음성 인식을 쓸 수 없어요."
    : s.status === "denied" ? "마이크를 쓸 수 없어요. 브라우저 설정에서 마이크를 허용해 주세요."
    : "음성 입력이 꺼져 있어요.";
  return (
    <div className={styles.bar}>
      <button type="button" className={`${ui.button} ${on ? ui.primary : ""}`} aria-pressed={on} onClick={() => (on ? chat?.stop() : chat?.start())}>
        {on ? <Mic size={16} aria-hidden="true" /> : <MicOff size={16} aria-hidden="true" />}
        {on ? "음성 입력 끄기" : "음성 입력 켜기"}
      </button>
      <p className={s.status === "unavailable" || s.status === "denied" ? ui.error : ui.hint} role="status" aria-live="polite">{note}</p>
    </div>
  );
}
