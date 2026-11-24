import { createContext, useContext, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import { useRoom } from "../lib/RoomContext";
import { SendQueue, SpeechInput, speechSupported, type RecognitionLike, type SpeechStatus } from "../lib/speechInput";
import { browserVoiceEnv, EMPTY_VOICE, VoiceMesh, type VoiceEnv, type VoiceSnapshot } from "../lib/voice";

// 머더 미스터리 대화 방식 ①·② 의 연결을 게임 화면 바깥(RoomScreen)에서 쥐고 있는다.
// 단계가 바뀌어 대화 칸이 다시 그려져도 음성 연결·받아쓰기·보낼 줄이 끊기지 않게 하려는 것이다.

/** 테스트가 가짜 WebRTC·음성 인식으로 바꿔 끼운다 */
export const voiceDeps: { env: () => VoiceEnv; recognition: (() => RecognitionLike | null) | null; supported: () => boolean } = {
  env: browserVoiceEnv,
  recognition: null,
  supported: speechSupported,
};

/** 말할 수 있는 단계. 그 밖의 단계(대본 읽기·소개·엔딩)에서는 받아쓰기를 끈다 */
const TALK_PHASES = new Set(["opening", "investigate", "discuss", "accuse"]);

export interface VoiceChatSnapshot {
  supported: boolean;
  status: SpeechStatus;
  /** 말하는 중인 문장 (중간 결과) */
  interim: string;
}

/** ② 음성 채팅: 받아쓰기 + 보낼 줄 */
export class VoiceChat {
  private snap: VoiceChatSnapshot;
  private listeners = new Set<() => void>();
  private readonly queue: SendQueue;
  private readonly speech: SpeechInput;

  constructor(speak: (text: string) => void, supported: boolean, recognition: (() => RecognitionLike | null) | null) {
    this.snap = { supported, status: "off", interim: "" };
    this.queue = new SendQueue(speak);
    const handlers = {
      onInterim: (interim: string) => this.update({ interim }),
      onFinal: (text: string) => this.queue.push(text),
      onStatus: (status: SpeechStatus) => this.update({ status }),
    };
    this.speech = recognition ? new SpeechInput(handlers, recognition) : new SpeechInput(handlers);
  }

  subscribe = (l: () => void) => {
    this.listeners.add(l);
    return () => {
      this.listeners.delete(l);
    };
  };
  getSnapshot = () => this.snap;
  private update(patch: Partial<VoiceChatSnapshot>) {
    this.snap = { ...this.snap, ...patch };
    for (const l of this.listeners) l();
  }

  /** 타자로 친 줄도 같은 줄을 탄다 (말로 한 줄과 1초 안에 겹쳐 거절되지 않게) */
  send(text: string) {
    this.queue.push(text);
  }
  start() {
    if (this.snap.supported) this.speech.start();
  }
  stop() {
    this.speech.stop();
  }
  close() {
    this.speech.stop();
    this.queue.clear();
  }
}

interface VoiceValue {
  mesh: VoiceMesh | null;
  chat: VoiceChat | null;
}

const VoiceContext = createContext<VoiceValue>({ mesh: null, chat: null });

export function useVoice(): VoiceValue {
  return useContext(VoiceContext);
}

const EMPTY_MESH: VoiceSnapshot = EMPTY_VOICE;
const noop = () => () => {};
export function useMeshSnapshot(mesh: VoiceMesh | null): VoiceSnapshot {
  return useSyncExternalStore(mesh ? mesh.subscribe : noop, mesh ? mesh.getSnapshot : () => EMPTY_MESH);
}
const EMPTY_CHAT: VoiceChatSnapshot = { supported: false, status: "off", interim: "" };
export function useVoiceChatSnapshot(chat: VoiceChat | null): VoiceChatSnapshot {
  return useSyncExternalStore(chat ? chat.subscribe : noop, chat ? chat.getSnapshot : () => EMPTY_CHAT);
}

/** 머더 미스터리 게임 동안 대화 방식에 맞는 연결을 연다. 관전자는 듣지도 말하지도 않는다 (Claude 판단) */
export function VoiceLink({ children }: { children: ReactNode }) {
  const { state, session, actions } = useRoom();
  const seatId = !state.spectator ? state.mySeatId : null;
  const inGame = state.kind === "mystery" && state.phase !== "" && !!seatId;
  const voiceOn = inGame && state.talkMode === "voice";
  const chatOn = inGame && state.talkMode === "voiceChat";
  const [mesh, setMesh] = useState<VoiceMesh | null>(null);
  const [chat, setChat] = useState<VoiceChat | null>(null);

  useEffect(() => {
    if (!voiceOn || !seatId) return;
    const m = new VoiceMesh({ myId: seatId, send: session.sendSignal }, voiceDeps.env());
    setMesh(m);
    const off = session.onSignal((s) => m.handleSignal(s));
    return () => {
      off();
      m.close();
      setMesh(null);
    };
  }, [voiceOn, seatId, session]);

  useEffect(() => {
    mesh?.setPeers(state.voicePeers);
  }, [mesh, state.voicePeers]);

  useEffect(() => {
    if (!chatOn) return;
    const c = new VoiceChat(actions.speak, voiceDeps.supported(), voiceDeps.recognition);
    setChat(c);
    return () => {
      c.close();
      setChat(null);
    };
  }, [chatOn, actions]);

  // 말할 수 없는 단계로 넘어가면 받아쓰기와 음성 마이크를 끈다. 그 단계엔 마이크 버튼이 없어 켜진 채 남으면 끌 수 없다
  const talkPhase = TALK_PHASES.has(state.phase);
  useEffect(() => {
    if (talkPhase) return;
    chat?.stop();
    void mesh?.setMic(false);
  }, [talkPhase, chat, mesh]);

  // 누르고 말하기: Space 를 누르는 동안만 내 소리 (피그마 음성 켜기 창 350:1194). 글 입력 중·사진 찍는 중(Space = 셔터)에는 쓰지 않는다
  useEffect(() => {
    if (!mesh) return;
    const busy = () => {
      const el = document.activeElement as HTMLElement | null;
      const tag = el?.tagName;
      // 버튼에 포커스가 있어도 누르고 말하기는 된다 (keyup 기본 동작을 막아 버튼이 눌리지 않게)
      return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || !!el?.isContentEditable || !!document.querySelector("[data-camera]");
    };
    const down = (e: globalThis.KeyboardEvent) => {
      if ((e.key !== " " && e.code !== "Space") || e.repeat || !mesh.getSnapshot().pushToTalk || busy()) return;
      e.preventDefault();
      mesh.setHolding(true);
    };
    const up = (e: globalThis.KeyboardEvent) => {
      if ((e.key !== " " && e.code !== "Space") || !mesh.getSnapshot().holding) return;
      e.preventDefault();
      mesh.setHolding(false);
    };
    const blur = () => mesh.setHolding(false);
    document.addEventListener("keydown", down);
    document.addEventListener("keyup", up);
    window.addEventListener("blur", blur);
    return () => {
      document.removeEventListener("keydown", down);
      document.removeEventListener("keyup", up);
      window.removeEventListener("blur", blur);
    };
  }, [mesh]);

  const value = useMemo(() => ({ mesh, chat }), [mesh, chat]);
  return <VoiceContext.Provider value={value}>{children}</VoiceContext.Provider>;
}
