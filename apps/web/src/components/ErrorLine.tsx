import { useEffect, useState } from "react";
import { gameErrorText } from "../lib/gameText";
import ui from "./ui.module.css";

/** 서버가 보낸 오류 코드를 몇 초 동안 한 줄로 보여 준다. 같은 코드가 또 와도 다시 뜬다. */
export function ErrorLine({ error }: { error: { code: string; n: number } | null }) {
  const [shown, setShown] = useState<number | null>(null);
  useEffect(() => {
    if (!error) return;
    setShown(error.n);
    const t = setTimeout(() => setShown(null), 5000);
    return () => clearTimeout(t);
  }, [error]);
  return (
    <p className={ui.error} role="alert">
      {error && shown === error.n ? gameErrorText(error.code) : ""}
    </p>
  );
}
