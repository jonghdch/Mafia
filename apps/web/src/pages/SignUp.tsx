import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import ui from "../components/ui.module.css";
import {
  AUTH_ERROR_TEXT,
  AUTH_LIMITS,
  AuthFailure,
  signUp,
  validateConfirm,
  validateEmail,
  validateLoginId,
  validatePassword,
} from "../lib/auth";
import { useProfile } from "../lib/ProfileContext";
import { AuthField, AuthLayout } from "./AuthLayout";
import styles from "./Auth.module.css";

/** SIGNUP_01. 아이디·비밀번호·비밀번호 확인·이메일 (사용자 2026-10-23) */
export function SignUp() {
  const { signIn } = useProfile();
  const navigate = useNavigate();
  const [loginId, setLoginId] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [email, setEmail] = useState("");
  // 약관 동의는 화면만 둔다. 필수가 아니고 서버로 보내지도 않는다 (사용자 "ui만 넣어두고 나중에") — 연결은 다음 작업
  const [terms, setTerms] = useState({ service: false, privacy: false });
  const [idTaken, setIdTaken] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const errors = {
    loginId: idTaken === loginId ? AUTH_ERROR_TEXT.login_id_taken : validateLoginId(loginId),
    password: validatePassword(password),
    confirm: validateConfirm(password, confirm),
    email: validateEmail(email),
  };
  const valid = !errors.loginId && !errors.password && !errors.confirm && !errors.email;
  // 비어 있는 칸은 아직 오류로 보이지 않는다
  const shown = (v: string, e: string | null) => (v.length > 0 ? e : null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || !valid) return;
    setBusy(true);
    setError(null);
    try {
      signIn(await signUp({ loginId, password, email: email.trim() }));
      navigate("/profile", { replace: true });
    } catch (err) {
      const code = (err as AuthFailure).code ?? "network";
      if (code === "login_id_taken") setIdTaken(loginId);
      else setError(AUTH_ERROR_TEXT[code]);
      setBusy(false);
    }
  };

  return (
    <AuthLayout title="회원가입" back={{ to: "/login", label: "로그인" }}>
      <form className={styles.form} onSubmit={submit} noValidate>
        <AuthField id="su-id" label="아이디" error={shown(loginId, errors.loginId)} hint="영문 소문자·숫자·밑줄(_) 4~20자">
          <input
            id="su-id"
            className={ui.input}
            value={loginId}
            onChange={(e) => setLoginId(e.target.value)}
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            maxLength={AUTH_LIMITS.loginIdMax}
            aria-invalid={shown(loginId, errors.loginId) ? true : undefined}
            aria-describedby="su-id-msg"
          />
        </AuthField>
        <AuthField id="su-email" label="이메일" error={shown(email, errors.email)}>
          <input
            id="su-email"
            type="email"
            className={ui.input}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="email"
            maxLength={AUTH_LIMITS.emailMax}
            aria-invalid={shown(email, errors.email) ? true : undefined}
            aria-describedby={shown(email, errors.email) ? "su-email-msg" : undefined}
          />
        </AuthField>
        <AuthField id="su-pw" label="비밀번호" error={shown(password, errors.password)} hint="8~64자">
          <input
            id="su-pw"
            type="password"
            className={ui.input}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="new-password"
            maxLength={AUTH_LIMITS.passwordMax}
            aria-invalid={shown(password, errors.password) ? true : undefined}
            aria-describedby="su-pw-msg"
          />
        </AuthField>
        <AuthField id="su-pw2" label="비밀번호 확인" error={shown(confirm, errors.confirm)}>
          <input
            id="su-pw2"
            type="password"
            className={ui.input}
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            autoComplete="new-password"
            maxLength={AUTH_LIMITS.passwordMax}
            aria-invalid={shown(confirm, errors.confirm) ? true : undefined}
            aria-describedby={shown(confirm, errors.confirm) ? "su-pw2-msg" : undefined}
          />
        </AuthField>
        <div className={styles.terms} role="group" aria-label="약관 동의">
          <div className={styles.termRow}>
            <label className={ui.check}>
              <input type="checkbox" checked={terms.service} onChange={(e) => setTerms({ ...terms, service: e.target.checked })} />
              이용약관 동의
            </label>
            <Link to="/terms" className={ui.link}>
              보기
            </Link>
          </div>
          <div className={styles.termRow}>
            <label className={ui.check}>
              <input type="checkbox" checked={terms.privacy} onChange={(e) => setTerms({ ...terms, privacy: e.target.checked })} />
              개인정보처리방침 동의
            </label>
            <Link to="/privacy" className={ui.link}>
              보기
            </Link>
          </div>
        </div>
        <p className={ui.error} role="alert">
          {error ?? ""}
        </p>
        <button type="submit" className={`${ui.button} ${ui.primary} ${styles.submit}`} disabled={busy || !valid}>
          {busy ? "가입하는 중…" : "가입하기"}
        </button>
      </form>
    </AuthLayout>
  );
}
