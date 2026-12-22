// 마이그레이션 SQL 창 (DESIGN 26.4). 기준(Git 커밋이나 다른 .dbml) → 지금 편집기 내용의 SQL을 보여 준다.
import { useEffect, useState } from "react";
import { api, type GitLog } from "../api";
import { docList } from "../app/docList";
import { describeError, SQL_DIALECTS, type SqlDialect } from "./exportErd";
import { buildMigration } from "./migrate";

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
  const [base, setBase] = useState<Base | null>(null);
  const [dialect, setDialect] = useState<SqlDialect>("postgres");
  const [result, setResult] = useState<Result | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    api.gitLog(path).then(setLog, (e) => setLog({ status: "error", text: describeError(e) }));
    const { complete, listing } = docList.getState();
    (complete ? Promise.resolve(listing) : docList.full()).then(
      (l) => setOthers(l.docs.filter((d) => d.kind === "erd" && d.path !== path).map((d) => d.path)),
      () => setOthers([]),
    );
  }, [path]);

  // 기본 기준은 마지막 커밋이다. Git을 쓸 수 없으면 첫 번째 다른 .dbml을 고른다.
  useEffect(() => {
    if (base || !log) return;
    if (log.status === "ok" && log.commits.length > 0) setBase({ kind: "git", hash: log.commits[0].hash, label: commitLabel(log.commits[0]) });
    else if (others?.length) setBase({ kind: "file", path: others[0] });
  }, [base, log, others]);

  useEffect(() => {
    if (!base) return;
    let live = true;
    setResult(null);
    setNote(null);
    (async () => {
      const baseText = base.kind === "git" ? await api.gitFile(base.hash, path) : await readOther(base.path);
      const header = { source: path, base: base.kind === "git" ? `Git 커밋 ${base.label}` : base.path, createdAt: new Date().toISOString() };
      return buildMigration(baseText, current, dialect, header);
    })().then(
      (sql) => live && setResult({ ok: true, sql }),
      (e) => live && setResult({ ok: false, text: describeError(e) }),
    );
    return () => {
      live = false;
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
    <div className="modal-backdrop" onKeyDown={(e) => e.key === "Escape" && onClose()}>
      <div className="modal migration" role="dialog" aria-labelledby="migration-title">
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
              <legend>다른 .dbml{others?.length === 0 && <span className="migration-off"> · 작업 폴더에 다른 ERD가 없습니다</span>}</legend>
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
              <pre className="migration-sql" aria-label="마이그레이션 SQL">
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
      </div>
    </div>
  );
}
