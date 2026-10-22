import { useState, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import ui from "../components/ui.module.css";
import { AUTH_ERROR_TEXT, AuthFailure, logIn } from "../lib/auth";
import { safeNext } from "../lib/nav";
import { useProfile } from "../lib/ProfileContext";
import { AuthField, AuthLayout } from "./AuthLayout";
import styles from "./Auth.module.css";

/** LOGIN_01. 아이디·비밀번호만 받는다. 다른 로그인 수단은 없다 (사용자 2026-10-23) */
export function Login() {
  const { signIn } = useProfile();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const next = safeNext(params.get("next")) ?? "/profile";
  const [loginId, setLoginId] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || !loginId || !password) return;
    setBusy(true);
    setError(null);
    try {
      signIn(await logIn({ loginId: loginId.trim(), password }));
      navigate(next, { replace: true });
    } catch (err) {
      setError(AUTH_ERROR_TEXT[(err as AuthFailure).code ?? "network"]);
      setBusy(false);
    }
  };

  return (
    <AuthLayout title="로그인" back={{ to: "/profile", label: "프로필" }}>
      <form className={styles.form} onSubmit={submit} noValidate>
        <AuthField id="login-id" label="아이디">
          <input
            id="login-id"
            className={ui.input}
            value={loginId}
            onChange={(e) => setLoginId(e.target.value)}
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            maxLength={20}
          />
        </AuthField>
        <AuthField id="login-pw" label="비밀번호">
          <input
            id="login-pw"
            type="password"
            className={ui.input}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
            maxLength={64}
          />
        </AuthField>
        <p className={ui.error} role="alert">
          {error ?? ""}
        </p>
        <button type="submit" className={`${ui.button} ${ui.primary} ${styles.submit}`} disabled={busy || !loginId || !password}>
          {busy ? "로그인 중…" : "로그인"}
        </button>
      </form>
      <nav className={styles.links} aria-label="계정">
        <Link to="/signup">회원가입</Link>
        <span aria-hidden="true">·</span>
        <Link to="/find">아이디/비밀번호 찾기</Link>
      </nav>
    </AuthLayout>
  );
}
