import { Mic } from "lucide-react";
import { useEffect, useState } from "react";
import { Dialog } from "../../components/Dialog";
import ui from "../../components/ui.module.css";
import { useMeshSnapshot, useVoice, voiceDeps } from "../../components/VoiceLink";
import { useRoom } from "../../lib/RoomContext";
import styles from "./VoiceJoin.module.css";

/** 이 방에서 이미 답했는지 (탭을 닫으면 다시 묻는다) */
const askedKey = (code: string) => `mm-voice-join:${code}`;
function asked(code: string): boolean {
  try {
    return sessionStorage.getItem(askedKey(code)) === "1";
  } catch {
    return false;
  }
}
function markAsked(code: string) {
  try {
    sessionStorage.setItem(askedKey(code), "1");
  } catch {
    // 못 적어도 이번 화면에서는 닫힌다
  }
}

type Device = { id: string; label: string };

/** 고른 마이크의 소리 크기(0~1). 창이 열린 동안만 그 마이크를 잠깐 열어 잰다 */
function useMicLevel(on: boolean, deviceId: string): number {
  const [level, setLevel] = useState(0);
  useEffect(() => {
    if (!on) return;
    const env = voiceDeps.env();
    let stream: MediaStream | null = null;
    let meter: { level(): number; stop(): void } | null = null;
    let timer: ReturnType<typeof setInterval> | null = null;
    let gone = false;
    env
      .getMic(deviceId || undefined)
      .then((s) => {
        if (gone) {
          for (const t of s.getTracks()) t.stop();
          return;
        }
        stream = s;
        meter = env.meter(s);
        if (meter) timer = setInterval(() => setLevel(Math.min(1, (meter?.level() ?? 0) * 8)), 100);
      })
      .catch(() => setLevel(0));
    return () => {
      gone = true;
      if (timer) clearInterval(timer);
      meter?.stop();
      for (const t of stream?.getTracks() ?? []) t.stop();
      setLevel(0);
    };
  }, [on, deviceId]);
  return level;
}

/**
 * 음성 켜기 창 (피그마 350:1194 "조사 · 장소 고르기 (음성 켜기 창)", 사용자 2026-11-25 "이 프레임들도 이어서 맞춰야지").
 * 음성 방식 판에서 조사 장소를 처음 고를 때 한 번 묻는다: 마이크 고르기 · 소리 막대 · 말하는 방식(누르고 말하기/늘 켜 두기)
 * → [글로만 할게요](마이크·듣기 끔) [듣기만 할게요](마이크 끔) [마이크 켜기]. 나중에 바꾸는 곳은 위쪽 음성 줄
 */
export function VoiceJoin() {
  const { state } = useRoom();
  const { mesh } = useVoice();
  const snap = useMeshSnapshot(mesh);
  const code = state.code ?? "";
  const [open, setOpen] = useState(() => !!mesh && !asked(code));
  useEffect(() => {
    if (mesh && !snap.micOn && !asked(code)) setOpen(true);
    // 마이크를 켜거나 답을 한 뒤에는 다시 열지 않는다
  }, [mesh, code]); // eslint-disable-line react-hooks/exhaustive-deps
  const [devices, setDevices] = useState<Device[]>([]);
  const [device, setDevice] = useState("");
  const [ptt, setPtt] = useState(true);
  useEffect(() => {
    if (!open) return;
    const md = typeof navigator !== "undefined" ? navigator.mediaDevices : undefined;
    if (!md?.enumerateDevices) return;
    void md
      .enumerateDevices()
      .then((all) =>
        setDevices(
          all
            .filter((d) => d.kind === "audioinput")
            .map((d, i) => ({ id: d.deviceId, label: d.label || (i === 0 ? "기본 마이크" : `마이크 ${i + 1}`) })),
        ),
      )
      .catch(() => {});
  }, [open]);
  const level = useMicLevel(open && !!mesh, device);
  if (!mesh) return null;
  const close = () => {
    markAsked(code);
    setOpen(false);
  };
  const textOnly = () => {
    void mesh.setMic(false);
    mesh.setListening(false);
    close();
  };
  const listenOnly = () => {
    void mesh.setMic(false);
    mesh.setListening(true);
    close();
  };
  const micOn = () => {
    mesh.setMicDevice(device || undefined);
    mesh.setPushToTalk(ptt);
    mesh.setListening(true);
    void mesh.setMic(true);
    close();
  };
  return (
    <Dialog bare open={open} onClose={listenOnly} title="목소리로 같이 할까요?">
      <div className={styles.modal}>
        <p className={styles.head} aria-hidden="true">
          <Mic size={20} />
          목소리로 같이 할까요?
        </p>
        <p className={styles.lead}>
          이 판은 음성 대화를 쓸 수 있어요. 조사 중에는 같은 장소에 있는 사람에게만, 토론 때는 모두에게 들려요. 말한 내용은 글로 받아써 대화 칸에 남고, AI 참가자도 그 글을 읽고 목소리로 답해요.
        </p>
        <div className={styles.group}>
          <label className={styles.label} htmlFor="voice-join-mic">
            마이크
          </label>
          <select id="voice-join-mic" className={styles.select} value={device} onChange={(e) => setDevice(e.target.value)}>
            {devices.length === 0 ? (
              <option value="">기본 마이크</option>
            ) : (
              devices.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.label}
                </option>
              ))
            )}
          </select>
          <div className={styles.meterRow}>
            <span className={styles.meter} role="meter" aria-label="마이크 소리 크기" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(level * 100)}>
              <span className={styles.meterBar} style={{ width: `${level * 100}%` }} />
            </span>
            <span className={styles.meterNote}>말해 보세요. 막대가 움직이면 잘 들려요</span>
          </div>
        </div>
        <div className={styles.group} role="radiogroup" aria-label="말하는 방식">
          <span className={styles.label} aria-hidden="true">
            말하는 방식
          </span>
          <div className={styles.modes}>
            <button type="button" role="radio" aria-checked={ptt} className={styles.mode} onClick={() => setPtt(true)}>
              <span className={styles.modeName}>누르고 말하기</span>
              <span className={styles.modeNote}>Space를 누르는 동안만 켜져요</span>
            </button>
            <button type="button" role="radio" aria-checked={!ptt} className={styles.mode} onClick={() => setPtt(false)}>
              <span className={styles.modeName}>늘 켜 두기</span>
              <span className={styles.modeNote}>소리가 나면 바로 들려요</span>
            </button>
          </div>
        </div>
        <div className={styles.buttons}>
          <button type="button" className={`${ui.button} ${ui.ghost} ${styles.btn}`} onClick={textOnly}>
            글로만 할게요
          </button>
          <span className={styles.spacer} />
          <button type="button" className={`${ui.button} ${styles.btn}`} onClick={listenOnly}>
            듣기만 할게요
          </button>
          <button type="button" className={`${ui.button} ${ui.primary} ${styles.btn}`} data-autofocus="" onClick={micOn}>
            마이크 켜기
          </button>
        </div>
        <p className={styles.foot}>언제든 위쪽 음성 줄에서 마이크를 끄거나 듣기를 끌 수 있어요. 목소리는 저장하지 않고, 받아쓴 글만 이 판 기록에 남아요.</p>
      </div>
    </Dialog>
  );
}
