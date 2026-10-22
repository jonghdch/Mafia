import { useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import ui from "../components/ui.module.css";
import { AUTH_ERROR_TEXT, AUTH_LIMITS, AuthFailure, resetPassword, validateConfirm, validatePassword } from "../lib/auth";
import { useProfile } from "../lib/ProfileContext";
import { AuthField, AuthLayout } from "./AuthLayout";
import styles from "./Auth.module.css";

/** RESET_01. 재설정 링크(/reset?token=)로 들어와 새 비밀번호를 정한다. 링크는 30분 동안 한 번만 쓸 수 있다 */
export function ResetPassword() {
  const [params] = useSearchParams();
  const token = params.get("token") ?? "";
  const { account, signOut } = useProfile();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const pwError = validatePassword(password);
  const confirmError = validateConfirm(password, confirm);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || pwError || confirmError) return;
    setBusy(true);
    setError(null);
    try {
      await resetPassword(token, password);
      // 서버가 이 계정의 모든 세션을 끊었다. 이 브라우저도 로그아웃
      if (account) signOut();
      setDone(true);
    } catch (err) {
      setError(AUTH_ERROR_TEXT[(err as AuthFailure).code ?? "network"]);
    } finally {
      setBusy(false);
    }
  };

  if (!token) {
    return (
      <AuthLayout title="비밀번호 재설정" back={{ to: "/login", label: "로그인" }}>
        <p className={styles.result}>링크가 올바르지 않아요. 비밀번호 재설정을 다시 요청해 주세요.</p>
        <Link to="/find?tab=password" className={`${ui.button} ${ui.primary} ${styles.submit}`}>
          다시 요청하기
        </Link>
      </AuthLayout>
    );
  }

  if (done) {
    return (
      <AuthLayout title="비밀번호 재설정" back={{ to: "/login", label: "로그인" }}>
        <p className={styles.result} role="status">
          비밀번호를 바꿨어요. 새 비밀번호로 로그인해 주세요.
        </p>
        <Link to="/login" className={`${ui.button} ${ui.primary} ${styles.submit}`}>
          로그인
        </Link>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout title="비밀번호 재설정" back={{ to: "/login", label: "로그인" }}>
      <form className={styles.form} onSubmit={submit} noValidate>
        <AuthField id="rs-pw" label="새 비밀번호" error={password ? pwError : null} hint="8~64자">
          <input
            id="rs-pw"
            type="password"
            className={ui.input}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="new-password"
            maxLength={AUTH_LIMITS.passwordMax}
          />
        </AuthField>
        <AuthField id="rs-pw2" label="새 비밀번호 확인" error={confirm ? confirmError : null}>
          <input
            id="rs-pw2"
            type="password"
            className={ui.input}
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            autoComplete="new-password"
            maxLength={AUTH_LIMITS.passwordMax}
          />
        </AuthField>
        <p className={ui.error} role="alert">
          {error ?? ""}
        </p>
        <button type="submit" className={`${ui.button} ${ui.primary} ${styles.submit}`} disabled={busy || !!pwError || !!confirmError}>
          비밀번호 바꾸기
        </button>
      </form>
    </AuthLayout>
  );
}
