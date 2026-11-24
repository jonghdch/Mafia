import { useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Segmented } from "../components/Segmented";
import ui from "../components/ui.module.css";
import { AUTH_ERROR_TEXT, AuthFailure, findLoginIds, requestReset, validateEmail } from "../lib/auth";
import { AuthField, AuthLayout } from "./AuthLayout";
import styles from "./Auth.module.css";

type Tab = "id" | "password";

/** 메일 서비스가 생기기 전까지 링크는 서버 콘솔에만 남지만, 화면은 늘 이 문구 (아이디가 있는지 드러내지 않는다) */
export const RESET_SENT = "가입한 이메일로 재설정 링크를 보냈어요.";

/** FIND_01. 아이디 찾기(가입 이메일) · 비밀번호 재설정(아이디) (사용자 2026-10-23) */
export function FindAccount() {
  const [params, setParams] = useSearchParams();
  const tab: Tab = params.get("tab") === "password" ? "password" : "id";

  return (
    <AuthLayout title="아이디/비밀번호 찾기" back={{ to: "/login", label: "로그인" }}>
      <Segmented<Tab>
        name="find-tab"
        legend="찾을 것"
        hideLegend
        options={[
          { value: "id", label: "아이디 찾기" },
          { value: "password", label: "비밀번호 재설정" },
        ]}
        value={tab}
        onChange={(v) => setParams(v === "password" ? { tab: "password" } : {}, { replace: true })}
      />
      {tab === "id" ? <FindId key="id" onFindPassword={() => setParams({ tab: "password" }, { replace: true })} /> : <ResetRequest key="password" />}
    </AuthLayout>
  );
}

function FindId({ onFindPassword }: { onFindPassword: () => void }) {
  const [email, setEmail] = useState("");
  const [ids, setIds] = useState<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const emailError = validateEmail(email);
  const found = !!ids && ids.length > 0;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || emailError) return;
    setBusy(true);
    setError(null);
    try {
      setIds((await findLoginIds(email.trim())).loginIds);
    } catch (err) {
      setIds(null);
      setError(AUTH_ERROR_TEXT[(err as AuthFailure).code ?? "network"]);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className={styles.form} onSubmit={submit} noValidate>
      <AuthField id="find-email" label="가입한 이메일" error={email ? emailError : null}>
        <input
          id="find-email"
          type="email"
          className={ui.input}
          value={email}
          onChange={(e) => {
            setEmail(e.target.value);
            setIds(null);
          }}
          autoComplete="email"
          maxLength={254}
        />
      </AuthField>
      {ids && (
        <div className={styles.result} role="status">
          {ids.length === 0 ? (
            "그 이메일로 가입한 아이디가 없어요."
          ) : (
            <>
              그 이메일로 가입한 아이디예요.
              <ul className={styles.ids}>
                {ids.map((id) => (
                  <li key={id}>{id}</li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}
      <p className={ui.error} role="alert">
        {error ?? ""}
      </p>
      {/* 아이디를 찾았으면 다음 할 일은 비밀번호 재설정 (v2.68, 사용자 2026-11-12) */}
      {found ? (
        <button type="button" className={`${ui.button} ${ui.primary} ${styles.submit}`} onClick={onFindPassword}>
          비밀번호 찾기
        </button>
      ) : (
        <button type="submit" className={`${ui.button} ${ui.primary} ${styles.submit}`} disabled={busy || !!emailError}>
          아이디 찾기
        </button>
      )}
      {found && (
        <Link to="/login" className={`${ui.button} ${styles.submit}`}>
          로그인하러 가기
        </Link>
      )}
    </form>
  );
}

function ResetRequest() {
  const [loginId, setLoginId] = useState("");
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || !loginId.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await requestReset(loginId.trim());
      setSent(true);
    } catch (err) {
      setError(AUTH_ERROR_TEXT[(err as AuthFailure).code ?? "network"]);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className={styles.form} onSubmit={submit} noValidate>
      <AuthField id="reset-id" label="아이디" hint="가입한 이메일로 비밀번호 재설정 링크를 보내요.">
        <input
          id="reset-id"
          className={ui.input}
          value={loginId}
          onChange={(e) => {
            setLoginId(e.target.value);
            setSent(false);
          }}
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          maxLength={20}
        />
      </AuthField>
      {sent && (
        <p className={styles.result} role="status">
          {RESET_SENT}
        </p>
      )}
      <p className={ui.error} role="alert">
        {error ?? ""}
      </p>
      <button type="submit" className={`${ui.button} ${ui.primary} ${styles.submit}`} disabled={busy || !loginId.trim()}>
        재설정 링크 받기
      </button>
    </form>
  );
}
