import { Fragment, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { PageShell } from "../components/PageShell";
import ui from "../components/ui.module.css";
import privacy from "../legal/privacy.md?raw";
import terms from "../legal/terms.md?raw";
import styles from "./LegalPage.module.css";

/** 문서 원본은 `src/legal/*.md`. 고칠 때는 그 파일만 고친다 (사용자 2026-12-08 "이용약관과 개인정보처리방침 문서 너가 써야해") */
const DOCS = { terms, privacy } as const;

type Block =
  | { kind: "h2"; text: string }
  | { kind: "p"; text: string }
  | { kind: "ol" | "ul"; items: string[] }
  | { kind: "table"; head: string[]; rows: string[][] };

const cells = (line: string) =>
  line
    .trim()
    .replace(/^\||\|$/g, "")
    .split("|")
    .map((c) => c.trim());

/** 이 문서들이 쓰는 마크다운만 읽는다: ## 제목, 문단, 번호·점 목록, 표. 맨 위 # 제목은 머리줄로 */
export function parseLegal(md: string): { title: string; blocks: Block[] } {
  const lines = md.split("\n");
  let title = "";
  const blocks: Block[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (!line.trim()) continue;
    if (line.startsWith("# ")) {
      title = line.slice(2).trim();
    } else if (line.startsWith("## ")) {
      blocks.push({ kind: "h2", text: line.slice(3).trim() });
    } else if (line.startsWith("|")) {
      const head = cells(line);
      const rows: string[][] = [];
      i++; // 구분 줄 |---|
      while (i + 1 < lines.length && lines[i + 1]!.startsWith("|")) rows.push(cells(lines[++i]!));
      blocks.push({ kind: "table", head, rows });
    } else if (/^\d+\. /.test(line) || line.startsWith("- ")) {
      const ordered = /^\d+\. /.test(line);
      const items = [line.replace(/^(\d+\.|-) /, "")];
      while (i + 1 < lines.length && (ordered ? /^\d+\. /.test(lines[i + 1]!) : lines[i + 1]!.startsWith("- "))) {
        items.push(lines[++i]!.replace(/^(\d+\.|-) /, ""));
      }
      blocks.push({ kind: ordered ? "ol" : "ul", items });
    } else {
      blocks.push({ kind: "p", text: line.trim() });
    }
  }
  return { title, blocks };
}

function render(b: Block, i: number): ReactNode {
  switch (b.kind) {
    case "h2":
      return <h2 key={i} className={styles.h2}>{b.text}</h2>;
    case "p":
      return <p key={i}>{b.text}</p>;
    case "ol":
      return <ol key={i} className={styles.ol}>{b.items.map((t, j) => <li key={j}>{t}</li>)}</ol>;
    case "ul":
      return <ul key={i} className={styles.ul}>{b.items.map((t, j) => <li key={j}>{t}</li>)}</ul>;
    case "table":
      return (
        <div key={i} className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>{b.head.map((h, j) => <th key={j} scope="col">{h}</th>)}</tr>
            </thead>
            <tbody>
              {b.rows.map((r, j) => (
                <tr key={j}>{r.map((c, k) => <td key={k}>{c}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>
      );
  }
}

/** 이용약관 · 개인정보처리방침 (/terms, /privacy). 회원가입 동의와 첫 화면 아래 링크가 여기로 온다 */
export function LegalPage({ doc }: { doc: keyof typeof DOCS }) {
  const { title, blocks } = parseLegal(DOCS[doc]);
  return (
    <PageShell title={title}>
      <article className={styles.doc}>
        {blocks.map((b, i) => <Fragment key={i}>{render(b, i)}</Fragment>)}
        <Link to="/" className={`${ui.button} ${styles.home}`}>
          홈으로
        </Link>
      </article>
    </PageShell>
  );
}
