/** 머더 미스터리 대화 방식 (사용자 2026-11-24 "1번부터 음성, 음성 채팅, 일반 채팅으로 해"). 어느 방식이든 타자로도 쓸 수 있다 */
export type TalkMode = "voice" | "voiceChat" | "text";

/** 기본값 = 일반 채팅 (Claude 판단: 마이크 권한 없이 누구나 바로 쓸 수 있다). 서버 기본값과 같다 */
export const DEFAULT_TALK_MODE: TalkMode = "text";

export const TALK_MODE_LABEL: Record<TalkMode, string> = {
  voice: "음성",
  voiceChat: "음성 채팅",
  text: "일반 채팅",
};

/** 방 만들기·방 수정의 선택지 아래 한 줄 설명 (Claude 판단) */
export const TALK_MODE_HINT: Record<TalkMode, string> = {
  voice: "마이크로 서로 말해요. 조사 중에는 같은 장소 사람끼리만 들려요. 녹음하지 않아요.",
  voiceChat: "말하면 글자로 바뀌어 채팅에 올라가요. 크롬·엣지·사파리에서 쓸 수 있어요.",
  text: "글로만 대화해요.",
};

export const TALK_MODE_OPTIONS = (["voice", "voiceChat", "text"] as const).map((value) => ({ value, label: TALK_MODE_LABEL[value] }));

export function toTalkMode(raw: unknown): TalkMode {
  return raw === "voice" || raw === "voiceChat" ? raw : "text";
}
