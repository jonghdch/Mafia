import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { normalizeUserCode } from "@mafia/engine";
import { checkSession, loadAuth, logOut, saveAuth, type AuthSession } from "./auth";
import { guestProfile, hasValidProfile, loadProfile, saveProfile, type Character, type Profile } from "./profile";

interface ProfileValue {
  /** 늘 있다: 프로필이 없으면 게스트 프로필을 만들어 둔다 (사용자 2026-10-23 "게스트 상태에서 … 바로 넘어가도록") */
  profile: Profile;
  /** 닉네임·사진·캐릭터를 저장한다. 저장소 쓰기에 성공하면 true. */
  save: (data: { nickname: string; photo: string | null; characters: Character[] }) => boolean;
  /** 로그인한 계정. 게스트면 null */
  account: AuthSession | null;
  signIn: (session: AuthSession) => void;
  signOut: () => void;
}

const Ctx = createContext<ProfileValue | null>(null);

/** 저장된 프로필을 읽고, 없으면 게스트 프로필을 만든다. 게스트 표시는 로그인 세션이 있는지에 맞춘다 */
function initial(account: AuthSession | null): Profile {
  const stored = loadProfile();
  const base = hasValidProfile(stored) ? stored : guestProfile(stored);
  const next = { ...base, guest: account === null };
  saveProfile(next);
  return next;
}

// 페르소나는 지금처럼 이 브라우저(localStorage)에만 둔다. 계정과 맞추는 동기화는 이번 범위 밖이다
export function ProfileProvider({ children }: { children: ReactNode }) {
  const [account, setAccount] = useState<AuthSession | null>(() => loadAuth());
  const [profile, setProfile] = useState<Profile>(() => initial(account));

  const setGuest = useCallback((guest: boolean) => {
    setProfile((p) => {
      const next = { ...p, guest };
      saveProfile(next);
      return next;
    });
  }, []);

  const signIn = useCallback<ProfileValue["signIn"]>(
    (session) => {
      saveAuth(session);
      setAccount(session);
      setGuest(false);
    },
    [setGuest],
  );

  const signOut = useCallback(() => {
    const token = account?.token;
    saveAuth(null);
    setAccount(null);
    setGuest(true);
    // 서버 세션 지우기는 실패해도 화면은 이미 로그아웃 상태
    if (token) logOut(token).catch(() => {});
  }, [account, setGuest]);

  // 저장된 세션이 서버에서 끝났으면(만료·비밀번호 재설정) 게스트로 돌린다. 연결이 안 되면 그대로 둔다
  const token = account?.token;
  useEffect(() => {
    if (!token) return;
    let live = true;
    checkSession(token).then((me) => {
      if (!live) return;
      if (me === false) {
        saveAuth(null);
        setAccount(null);
        setGuest(true);
        return;
      }
      // 카드에 찍을 계정 코드를 서버 값으로 맞춘다 (예전에 저장된 세션은 코드가 없다, 사용자 2026-10-28 "계정에 묶어야지")
      const cur = loadAuth();
      const code = me ? normalizeUserCode(me.code) : null;
      if (code && cur?.token === token && cur.code !== code) {
        const next = { ...cur, code };
        saveAuth(next);
        setAccount(next);
      }
    });
    return () => {
      live = false;
    };
  }, [token, setGuest]);

  const save = useCallback<ProfileValue["save"]>(
    (data) => {
      const next: Profile = {
        ...profile,
        nickname: data.nickname.trim(),
        photo: data.photo,
        characters: data.characters,
      };
      // 저장에 성공했을 때만 메모리도 바꾼다. 실패하면 부르는 화면이 오류를 보이고 그대로 머문다
      // (전엔 먼저 바꿔서, 삭제가 실패하면 페르소나가 사라져 "찾을 수 없음" 화면이 됐다)
      const ok = saveProfile(next);
      if (ok) setProfile(next);
      return ok;
    },
    [profile],
  );

  const value = useMemo(() => ({ profile, save, account, signIn, signOut }), [profile, save, account, signIn, signOut]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useProfile(): ProfileValue {
  const v = useContext(Ctx);
  if (!v) throw new Error("ProfileProvider 안에서만 쓸 수 있어요.");
  return v;
}
