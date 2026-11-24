import { Room, ServerError, type Client } from '@colyseus/core';
import { accountForToken } from '../auth/routes.js';
import { presence } from '../presence.js';

export const PRESENCE_ROOM = 'presence';
const PRESENCE_AUTH_ERROR = 4401;

/**
 * 초대 알림 연결 (사용자 2026-10-28). 로그인한 사람의 탭마다 하나씩 붙는다. 상태는 없고 서버가 'invite' 만 보낸다.
 * 코드는 로그인한 계정의 코드: 서버가 토큰으로 계정을 찾아 정한다. 클라이언트가 대는 코드·프로필 ID 는 받지 않는다
 * (사용자 2026-10-28 "계정에 묶어야지"). 게스트는 받지 않는다(사용자 "게스트는 ㄴㄴ", 카드에 대시).
 */
export class PresenceRoom extends Room {
  maxClients = 100_000;

  onCreate() {
    this.autoDispose = false;
  }

  onAuth(_client: Client, options: unknown): { code: string } {
    const o = (options && typeof options === 'object' ? options : {}) as Record<string, unknown>;
    const token = typeof o.token === 'string' && o.token.length <= 200 ? o.token : null;
    const account = token ? accountForToken(token) : null;
    if (!account) throw new ServerError(PRESENCE_AUTH_ERROR, 'login_required');
    return { code: account.code };
  }

  onJoin(client: Client, _options: unknown, auth?: { code: string }) {
    const code = ((client.auth ?? auth) as { code: string }).code;
    presence.add(code, client);
  }

  onLeave(client: Client) {
    const code = (client.auth as { code: string } | undefined)?.code;
    if (code) presence.remove(code, client);
  }
}
