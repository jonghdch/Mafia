/**
 * 사이트 어디서나 받는 초대 알림 (사용자 2026-10-28 "빈자리 … 코드 추가"). 프로필 카드 코드 → 지금 켜 둔 탭들.
 * 로그인한 사람만 PresenceRoom 으로 붙는다. 코드·이름은 기록에 남기지 않는다.
 */
export interface PresenceTarget {
  send(type: string, message: unknown): void;
}

/** 초대 한 건. 받는 쪽은 방 이름·방장 이름·들어갈 주소만 안다 */
export interface InviteMessage {
  id: string;
  roomName: string;
  hostName: string;
  /** /r/코드 (비공개 방이면 ?invite=토큰) */
  path: string;
  expiresAt: number;
}

const online = new Map<string, Set<PresenceTarget>>();

export const presence = {
  add(code: string, t: PresenceTarget): void {
    let set = online.get(code);
    if (!set) online.set(code, (set = new Set()));
    set.add(t);
  },
  remove(code: string, t: PresenceTarget): void {
    const set = online.get(code);
    if (!set) return;
    set.delete(t);
    if (set.size === 0) online.delete(code);
  },
  /** 켜 둔 탭이 하나라도 있으면 모두에게 보내고 true */
  deliver(code: string, invite: InviteMessage): boolean {
    const set = online.get(code);
    if (!set?.size) return false;
    for (const t of set) t.send('invite', invite);
    return true;
  },
  isOnline(code: string): boolean {
    return (online.get(code)?.size ?? 0) > 0;
  },
};
