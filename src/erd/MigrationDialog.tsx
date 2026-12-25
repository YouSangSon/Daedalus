// 마이그레이션 SQL 창 (DESIGN 26.4). 기준(Git 커밋이나 다른 .dbml) → 지금 편집기 내용의 SQL을 보여 준다.
import { useEffect, useState } from "react";
import { api, type GitLog, type Listing } from "../api";
import { docList } from "../app/docList";
import { Modal } from "../app/Modal";
import { describeError, SQL_DIALECTS, type SqlDialect } from "./exportErd";
import { runSql } from "./sqlClient";

type Base = { kind: "git"; hash: string; label: string } | { kind: "file"; path: string };
type Result = { ok: true; sql: string } | { ok: false; text: string };

const GIT_OFF: Record<Exclude<GitLog["status"], "ok">, string> = {
  notRepo: "작업 폴더가 Git 저장소가 아닙니다",
  noGit: "git을 찾지 못했습니다",
};
const commitLabel = (c: { hash: string; date: string; subject: string }) => `${c.hash} (${c.date}) ${c.subject}`;
const day = (iso: string) => iso.slice(0, 16).replace("T", " ");

export function MigrationDialog(props: {
  path: string;
  name: string;
  current: string; // 창이 열려 있는 동안 편집기를 쓸 수 없어 연 순간의 텍스트로 충분하다
  readOther: (path: string) => Promise<string>;
  onClose: () => void;
}) {
  const { path, name, current, readOther, onClose } = props;
  const [log, setLog] = useState<GitLog | { status: "error"; text: string } | null>(null);
  const [others, setOthers] = useState<string[] | null>(null);
  const [unread, setUnread] = useState(false); // 폴더를 끝까지 읽지 못했다
  const [base, setBase] = useState<Base | null>(null);
  const [dialect, setDialect] = useState<SqlDialect>("postgres");
  const [result, setResult] = useState<Result | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    api.gitLog(path).then(setLog, (e) => setLog({ status: "error", text: describeError(e) }));
    const show = (l: Listing) => setOthers(l.docs.filter((d) => d.kind === "erd" && d.path !== path).map((d) => d.path));
    docList.full().then(show, () => (setUnread(true), show(docList.getState().listing))); // 읽은 데까지는 고를 수 있게 한다
  }, [path]);

  // 기본 기준은 마지막 커밋이다. Git을 쓰지 않는 폴더면 첫 번째 다른 .dbml을 고른다.
  // Git 기록을 읽다 실패했으면 고르지 않는다. 엉뚱한 파일과 비교한 SQL을 받게 된다
  useEffect(() => {
    if (base || !log) return;
    if (log.status === "ok" && log.commits.length > 0) setBase({ kind: "git", hash: log.commits[0].hash, label: commitLabel(log.commits[0]) });
    else if (log.status !== "error" && others?.length) setBase({ kind: "file", path: others[0] });
  }, [base, log, others]);

  useEffect(() => {
    if (!base) return;
    let live = true;
    const abort = new AbortController();
    setResult(null);
    setNote(null);
    (async () => {
      const baseText = base.kind === "git" ? await api.gitFile(base.hash, path) : await readOther(base.path);
      const header = { source: path, base: base.kind === "git" ? `Git 커밋 ${base.label}` : base.path, createdAt: new Date().toISOString() };
      return runSql("buildMigration", [baseText, current, dialect, header], abort.signal);
    })().then(
      (sql) => live && setResult({ ok: true, sql }),
      (e) => live && setResult({ ok: false, text: describeError(e) }),
    );
    return () => {
      live = false;
      abort.abort(); // 목록을 빠르게 넘겨도 Worker가 쌓이지 않게
    };
  }, [base, dialect, current, path, readOther]);

  const commits = log?.status === "ok" ? log.commits : [];
  const gitReason =
    log === null ? "불러오는 중…" : log.status === "ok" ? (commits.length === 0 ? "이 파일의 커밋이 없습니다" : null) : log.status === "error" ? log.text : GIT_OFF[log.status];
  const sql = result?.ok ? result.sql : null;

  async function run(task: () => Promise<string | null>, done: (r: string) => string) {
    setNote(null);
    try {
      const r = await task();
      if (r !== null) setNote({ ok: true, text: done(r) });
    } catch (e) {
      setNote({ ok: false, text: `하지 못했습니다: ${describeError(e)}` });
    }
  }

  return (
    <Modal className="migration" labelledBy="migration-title" onClose={onClose}>
      <h2 id="migration-title">마이그레이션 SQL</h2>
      <div className="migration-body">
        <div className="migration-bases">
          <fieldset disabled={commits.length === 0}>
            <legend>Git 커밋{gitReason && <span className="migration-off"> · {gitReason}</span>}</legend>
            <ul>
              {commits.map((c) => (
                <li key={c.hash}>
                  <label>
                    <input
                      type="radio"
                      name="migration-base"
                      checked={base?.kind === "git" && base.hash === c.hash}
                      onChange={() => setBase({ kind: "git", hash: c.hash, label: commitLabel(c) })}
                    />
                    <span className="migration-date">{day(c.date)}</span> {c.subject} <code>{c.hash.slice(0, 7)}</code>
                  </label>
                </li>
              ))}
            </ul>
          </fieldset>
          <fieldset disabled={!others?.length}>
            <legend>다른 .dbml{others?.length === 0 && !unread && <span className="migration-off"> · 작업 폴더에 다른 ERD가 없습니다</span>}{unread && <span className="migration-off"> · 폴더를 끝까지 읽지 못해 빠진 것이 있을 수 있습니다</span>}</legend>
            <ul>
              {others?.map((p) => (
                <li key={p}>
                  <label>
                    <input type="radio" name="migration-base" checked={base?.kind === "file" && base.path === p} onChange={() => setBase({ kind: "file", path: p })} />
                    {p}
                  </label>
                </li>
              ))}
            </ul>
          </fieldset>
        </div>
        <div className="migration-output">
          <select value={dialect} onChange={(e) => setDialect(e.target.value as SqlDialect)} aria-label="SQL 방언">
            {SQL_DIALECTS.map((d) => (
              <option key={d.value} value={d.value}>
                {d.label}
              </option>
            ))}
          </select>
          {result?.ok === false ? (
            <p className="erd-note error" role="status">
              {result.text}
            </p>
          ) : (
            <pre className="migration-sql" role="region" aria-label="마이그레이션 SQL" tabIndex={0}>
              {sql ?? (base ? "만드는 중…" : "기준을 고르세요")}
            </pre>
          )}
        </div>
      </div>
      {note && (
        <p className={note.ok ? "erd-note" : "erd-note error"} role="status">
          {note.text}
        </p>
      )}
      <div className="modal-actions">
        <button disabled={sql === null} onClick={() => void run(() => api.exportFile(new TextEncoder().encode(sql!), `${name}-migration.sql`), (p) => `저장했습니다: ${p}`)}>
          SQL 저장…
        </button>
        <button disabled={sql === null} onClick={() => void run(async () => (await navigator.clipboard.writeText(sql!), ""), () => "복사했습니다")}>
          복사
        </button>
        <button autoFocus onClick={onClose}>
          닫기
        </button>
      </div>
    </Modal>
  );
}
