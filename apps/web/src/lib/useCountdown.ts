import { useEffect, useState } from "react";

/**
 * `deadline`(서버 시계 기준 시각, ms)까지 남은 초. 마감이 없으면 null.
 * `clockOffset` = 서버 시계 - 내 시계. 내 시계가 어긋나 있어도 서버와 같은 남은 시간을 보여 준다.
 */
export function useCountdown(deadline: number, clockOffset = 0): number | null {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!deadline) return;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, [deadline]);
  if (!deadline) return null;
  return Math.max(0, (deadline - (now + clockOffset)) / 1000);
}
