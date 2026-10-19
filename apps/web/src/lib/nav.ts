/** ?next= 로 받은 주소는 같은 사이트 안의 경로만 허용한다. */
export function safeNext(raw: string | null): string | null {
  if (raw && raw.startsWith("/") && !raw.startsWith("//") && !raw.includes("\\")) return raw;
  return null;
}
