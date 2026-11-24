import { render } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { AppRoutes } from "../App";
import { ProfileProvider } from "../lib/ProfileContext";
import { RoomProvider } from "../lib/RoomContext";
import type { RoomSession } from "../lib/roomSession";
import { AUTH_KEY } from "../lib/auth";
import { PROFILE_KEY, type Profile } from "../lib/profile";

export function Loc() {
  const l = useLocation();
  return <output data-testid="loc">{l.pathname + l.search}</output>;
}

/** 저장된 프로필. 기본은 게스트. `guest: false` 면 로그인 세션도 같이 넣는다 */
export function seedProfile(over: Partial<Profile> = {}) {
  const p: Profile = { id: "test-id", nickname: "민지", photo: null, characters: [], guest: true, ...over };
  window.localStorage.setItem(PROFILE_KEY, JSON.stringify(p));
  if (!p.guest) seedLogin();
  return p;
}

/** 계정 코드는 서버가 정한다 (2026-10-28 "계정에 묶어야지"). 테스트 계정의 코드 */
export const TEST_ACCOUNT_CODE = "ACCT0000000001";

export function seedLogin(loginId = "minji_01", code: string | null = TEST_ACCOUNT_CODE) {
  window.localStorage.setItem(AUTH_KEY, JSON.stringify({ token: "test-token", loginId, ...(code ? { code } : {}) }));
}

export function renderApp(path: string, session?: RoomSession) {
  return render(
    <ProfileProvider>
      <RoomProvider session={session}>
        <MemoryRouter initialEntries={[path]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
          <AppRoutes />
          <Loc />
        </MemoryRouter>
      </RoomProvider>
    </ProfileProvider>,
  );
}
