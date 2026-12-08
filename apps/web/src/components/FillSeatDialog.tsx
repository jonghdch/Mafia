import { useEffect, useRef, useState, type FormEvent } from "react";
import { gameErrorText } from "../lib/gameText";
import { Dialog } from "./Dialog";
import ui from "./ui.module.css";
import styles from "./FillSeatDialog.module.css";

/** 코드 초대에 대한 서버 오류만 이 창 안에 보여 준다 */
const INVITE_ERRORS = new Set(["invite_bad_code", "invite_unavailable", "invite_self", "invite_here", "rate_limited", "game_started", "not_host"]);

/**
 * 방장이 빈자리를 누르면 뜨는 창: [코드 추가] / [AI 넣기] 카드 두 장 (사용자 2026-10-28 "빈자리 + AI 눌렀을 때 ai 플레이어 넣는게 아니라
 * 코드 추가를 할지 ai플레이어를 넣을지 버튼을 선택하는 팝업이 정중앙에 뜨고 팝업 컨테이너 밖을 누르면 팝업이 꺼져야해. 방 만들기 페이지처럼 카드 두개가 있는거야").
 * [코드 추가] → 코드 입력 + [추가하기]. 바깥 누르기·Esc 로 닫힌다.
 */
export function FillSeatDialog({
  open,
  onClose,
  onAddAi,
  allowAi = true,
  onInvite,
  invitesSent,
  lastError,
}: {
  open: boolean;
  onClose(): void;
  onAddAi(): void;
  /** false 면 [AI 넣기] 를 숨긴다 (머더 미스터리는 사람만) */
  allowAi?: boolean;
  onInvite(code: string): void;
  /** 서버가 초대를 보냈다고 알려 온 횟수 */
  invitesSent: number;
  lastError: { code: string; n: number } | null;
}) {
  const [step, setStep] = useState<"pick" | "code">("pick");
  const [code, setCode] = useState("");
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  // 이 창에서 보낸 뒤에 온 응답만 쓴다
  const waiting = useRef<{ sent: number; error: number } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setStep("pick");
    setCode("");
    setResult(null);
    waiting.current = null;
  }, [open]);
  useEffect(() => {
    if (step === "code") inputRef.current?.focus();
  }, [step]);
  useEffect(() => {
    const w = waiting.current;
    if (!w) return;
    if (invitesSent > w.sent) {
      waiting.current = null;
      setResult({ ok: true, text: "초대를 보냈어요. 상대가 수락하면 이 방으로 들어와요." });
      setCode("");
    } else if (lastError && lastError.n > w.error && INVITE_ERRORS.has(lastError.code)) {
      waiting.current = null;
      setResult({ ok: false, text: gameErrorText(lastError.code) });
    }
  }, [invitesSent, lastError]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const c = code.replace(/\s+/g, "").toUpperCase();
    if (!c) return;
    waiting.current = { sent: invitesSent, error: lastError?.n ?? 0 };
    setResult(null);
    onInvite(c);
  };

  return (
    <Dialog dismissible open={open} onClose={onClose} title={step === "pick" ? "빈자리 채우기" : "코드 추가"}>
      {step === "pick" ? (
        <ul className={styles.cards} aria-label="빈자리 채우기">
          <li>
            <button type="button" className={styles.card} data-tone="code" onClick={() => setStep("code")}>
              <span className={styles.label}>코드 추가</span>
              <span className={styles.sub}>프로필 카드의 코드로 사람을 초대해요</span>
            </button>
          </li>
          {allowAi && (
            <li>
              <button
                type="button"
                className={styles.card}
                data-tone="ai"
                onClick={() => {
                  onAddAi();
                  onClose();
                }}
              >
                <span className={styles.label}>AI 넣기</span>
                <span className={styles.sub}>빈자리에 AI 플레이어를 추가해요</span>
              </button>
            </li>
          )}
        </ul>
      ) : (
        <form className={styles.form} onSubmit={submit}>
          <label className={ui.label} htmlFor="invite-code">
            초대할 사람의 코드
          </label>
          <p className={ui.hint}>상대 프로필 카드의 [ ] 안에 표시된 14자리 코드예요. 로그인해서 지금 사이트에 접속 중인 플레이어만 초대를 받을 수 있어요.</p>
          <div className={styles.row}>
            <input
              ref={inputRef}
              id="invite-code"
              className={`${ui.input} ${styles.input}`}
              value={code}
              maxLength={24}
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              placeholder="예: S60WBIJR6YYGQJ"
              onChange={(e) => setCode(e.target.value)}
            />
            <button type="submit" className={`${ui.button} ${ui.primary}`} disabled={!code.trim()}>
              추가하기
            </button>
          </div>
          <p className={result?.ok ? styles.ok : ui.error} role="status">
            {result?.text ?? ""}
          </p>
          <div className={styles.back}>
            <button type="button" className={`${ui.button} ${ui.ghost}`} onClick={() => setStep("pick")}>
              이전
            </button>
          </div>
        </form>
      )}
    </Dialog>
  );
}
