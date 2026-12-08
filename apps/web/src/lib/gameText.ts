import type { GameResult, Phase, Role } from "@mafia/engine";
import type { NetErrorCode } from "./net";

export const ROLE_LABEL: Record<Role, string> = {
  mafia: "마피아",
  doctor: "의사",
  police: "경찰",
  citizen: "시민",
};

export const ROLE_DESC: Record<Role, string> = {
  mafia: "매 밤 동료와 함께 한 명을 골라 제거합니다. 끝까지 정체를 숨기세요.",
  doctor: "매 밤 한 명을 지켜 냅니다. 마피아의 대상과 같으면 아무도 죽지 않습니다.",
  police: "매 밤 한 명을 조사해 마피아인지 알아냅니다. 결과는 다음 아침에 당신만 봅니다.",
  citizen: "특별한 능력은 없습니다. 토론과 투표로 마피아를 찾아내세요.",
};

export const PHASE_LABEL: Record<Phase, string> = {
  role_reveal: "게임 준비",
  night: "밤",
  morning: "아침",
  free_talk: "자유발언",
  discussion: "토론",
  vote: "투표",
  last_words: "최후의 발언",
  final_vote: "찬반 투표",
  ended: "게임 끝",
};

export const RESULT_LABEL: Record<GameResult, string> = {
  mafia: "마피아 승리",
  citizens: "시민 승리",
  draw: "무승부",
};

/** 입장·생성 실패 문구. 무엇이 · 왜 · 다음 행동. */
export const NET_ERROR_TEXT: Record<NetErrorCode, string> = {
  room_not_found: "없는 방이에요. 코드를 다시 확인하거나 다른 방을 찾아 주세요.",
  room_full: "정원이 찼어요. 자리가 나는 다른 방을 찾아 주세요.",
  game_started: "이미 게임이 시작됐어요. 끝난 뒤에 다시 들어오거나 다른 방을 찾아 주세요.",
  wrong_password: "비밀번호가 맞지 않아요.",
  kicked: "방장이 이 방에서 내보냈어요. 이 방에는 다시 들어올 수 없어요.",
  invalid_profile: "프로필 정보를 확인해 주세요. 같은 프로필로 이미 접속 중일 수도 있어요.",
  spectators_full: "관전 자리가 가득 찼어요. 잠시 뒤에 다시 시도하거나 다른 방을 찾아 주세요.",
  not_member: "저장한 판을 이어 하는 방이에요. 그 판에 참가했던 사람만 들어올 수 있어요.",
  invalid_options: "방 설정이 올바르지 않아요. 입력한 값을 확인해 주세요.",
  network: "서버에 연결하지 못했어요. 잠시 뒤에 다시 시도해 주세요.",
};

/** 방이 보낸 `error` 메시지 코드를 짧은 한국어로. 모르는 코드는 일반 문구. */
const GAME_ERROR_TEXT: Record<string, string> = {
  not_member: "이 방의 참가자가 아니에요.",
  game_started: "이미 게임이 시작됐어요.",
  invalid_text: "내용을 확인해 주세요. 1자 이상 입력해야 해요.",
  rate_limited: "너무 빨리 보냈어요. 잠시 뒤에 다시 보내 주세요.",
  not_host: "방장만 할 수 있어요.",
  // 코드 추가 (사용자 2026-10-28). 없는 코드·접속 안 함·게임 중은 같은 문장 — 누가 접속했는지 캐 볼 수 없게 (Claude 판단)
  invite_bad_code: "코드는 영문·숫자 14자예요. 프로필 카드에 있는 코드를 넣어 주세요.",
  invite_unavailable: "초대할 수 없는 코드예요. 코드를 확인하거나 잠시 뒤에 다시 해 보세요.",
  invite_self: "내 코드예요. 초대할 사람의 코드를 넣어 주세요.",
  invite_here: "이미 이 방에 있는 사람이에요.",
  host_cannot_spectate: "방장은 관전할 수 없어요.",
  spectators_full: "관전 자리가 가득 찼어요.",
  room_full: "빈자리가 없어요.",
  not_spectator: "관전 중일 때만 할 수 있어요.",
  invalid_count: "AI 자리 수가 맞지 않아요.",
  not_ai: "AI 자리에만 할 수 있어요.",
  name_taken: "이미 이 방에서 쓰는 이름이에요.",
  roles_not_fit: "지금 모인 인원으로는 이 직업 구성을 쓸 수 없어요. 직업 구성을 바꾸거나 사람을 더 모아 주세요.",
  capacity_too_small: "지금 모인 인원보다 정원을 줄일 수 없어요.",
  invalid_target: "고를 수 없는 대상이에요.",
  not_enough_players: "인원이 모자라 시작할 수 없어요.",
  invalid_config: "게임을 시작하지 못했어요. 설정을 확인해 주세요.",
  game_not_ended: "게임이 아직 끝나지 않았어요.",
  grading: "답을 채점하고 있어요. 끝나면 대기실로 돌아갈 수 있어요.",
  not_in_game: "지금은 게임 중이 아니에요.",
  invalid_payload: "요청이 올바르지 않아요.",
  wrong_phase: "지금은 할 수 없는 행동이에요.",
  paused: "나간 사람이 돌아올 때까지 게임이 멈춰 있어요.",
  not_all_back: "원래 멤버가 모두 들어와야 이어 할 수 있어요.",
  resume_locked: "이어 하는 방은 자리와 설정을 바꿀 수 없어요.",
  humans_only: "머더 미스터리는 사람끼리만 해요. 코드로 사람을 초대해 주세요.",
  save_failed: "저장하지 못했어요. 잠시 뒤에 다시 해 주세요.",
  dead_actor: "쓰러진 사람은 할 수 없어요.",
  wrong_role: "당신의 직업으로는 할 수 없어요.",
  not_nominee: "지목된 사람만 말할 수 있어요.",
  is_nominee: "지목된 사람은 투표할 수 없어요.",
  invalid_times: "시간 설정이 올바르지 않아요.",
  already_sent: "이번 밤에는 이미 보냈어요.",
  not_dead: "쓰러진 사람만 쓸 수 있어요.",
  unknown_player: "알 수 없는 플레이어예요.",
  spectator: "관전 중에는 할 수 없어요.",
  // 머더 미스터리
  ai_not_allowed: "머더 미스터리는 사람만 참여할 수 있어요.",
  wrong_mode: "이 방에서는 할 수 없는 행동이에요.",
  not_moved: "먼저 조사할 장소로 이동해 주세요.",
  busy: "앞선 행동을 살펴보는 중이에요.",
  search_failed: "조사가 잘 되지 않았어요. 다시 해 보세요.",
  not_last_round: "마지막 라운드 토론에서만 할 수 있어요.",
  max_rounds: "라운드를 더 늘릴 수 없어요.",
  invalid_answer: "동기·수단·수법을 모두 적어 주세요.",
  // 머더 미스터리 배역 고르기 (2026-11-24)
  role_taken: "다른 사람이 먼저 고른 배역이에요.",
  role_closed: "이번 인원에서는 이 배역을 고를 수 없어요.",
};
export function gameErrorText(code: string): string {
  return GAME_ERROR_TEXT[code] ?? "처리하지 못했어요. 잠시 뒤에 다시 시도해 주세요.";
}

export const THEME_LABEL: Record<string, string> = { "fog-village": "안개 마을" };
export const themeLabel = (t: string) => THEME_LABEL[t] ?? t;

export function formatTime(totalSeconds: number): string {
  const s = Math.max(0, Math.ceil(totalSeconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** 방 설정의 밤·낮 길이(초)를 "30초", "1분", "2분 30초" 로. */
export function durationLabel(sec: number): string {
  const m = Math.floor(sec / 60);
  const r = sec % 60;
  if (m === 0) return `${r}초`;
  return r === 0 ? `${m}분` : `${m}분 ${r}초`;
}

/** 게임 중 나가기 확인 문구. [나가기] 버튼과 뒤로 가기 확인 창이 같이 쓴다 */
export const LEAVE_HOST_TEXT = "방장이 나가면 방이 닫히고 모든 참가자가 퇴장 처리돼요.";
export const LEAVE_GUEST_TEXT = "게임을 나가도 자리는 유지되며, 내 차례는 시간 초과로 넘어가요.";
