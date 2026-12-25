// 새 문서·새 폴더의 이름과 위치, SQL 가져오기의 형식을 받는 칸.
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import type { DocKind, ImportedFile } from "../api";
import { SQL_SOURCES, type SqlSource } from "../erd/exportErd";
import { joinPath, nameProblem } from "./fileOps";

export const KIND_LABEL: Record<DocKind, string> = { erd: "ERD", board: "화이트보드", drawio: "draw.io" };
export const KINDS = ["erd", "board", "drawio"] as const;

/** 한글을 조합하는 중에 누른 키. WebKit은 조합을 끝낸 키를 isComposing 없이 keyCode 229로 보낸다. */
export const isTyping = (e: KeyboardEvent) => e.nativeEvent.isComposing || e.keyCode === 229;

/** folder는 처음에 골라 둘 위치다. */
export type NewItem = { folder: string } & ({ kind: DocKind | "folder" } | { kind: "sql"; file: ImportedFile });

interface Props {
  item: NewItem;
  folders: string[];
  rootName: string;
  onCreate(kind: DocKind, name: string): Promise<boolean>; // name은 작업 폴더 기준 경로(확장자 제외)
  onCreateFolder(path: string): Promise<boolean>;
  onImportSql(sql: string, source: SqlSource, name: string, signal: AbortSignal): Promise<boolean>;
  onClose(canceled: boolean): void;
}

export function NewItemForm({ item, folders, rootName, onCreate, onCreateFolder, onImportSql, onClose }: Props) {
  const [name, setName] = useState(item.kind === "sql" ? item.file.name : ""); // SQL 파일 이름을 새 문서 이름의 기본값으로
  const [picked, setPicked] = useState(item.folder);
  const [source, setSource] = useState<SqlSource>("postgres");
  const [error, setError] = useState<string | null>(null);
  const submitting = useRef(false); // 변환을 기다리는 동안 Enter를 다시 눌러도 한 번만 만든다
  const [importing, setImporting] = useState<AbortController | null>(null);
  useEffect(() => () => importing?.abort(), [importing]); // 칸을 닫으면 변환도 멈춘다
  const folder = folders.includes(picked) ? picked : ""; // 그 사이 지우거나 옮긴 폴더면 맨 위로

  async function submit() {
    const trimmed = name.trim();
    const problem = nameProblem(trimmed);
    if (problem) return setError(problem);
    if (submitting.current) return;
    submitting.current = true;
    const path = joinPath(folder, trimmed);
    const abort = new AbortController();
    if (item.kind === "sql") setImporting(abort);
    try {
      const done =
        item.kind === "sql" ? await onImportSql(item.file.text, source, path, abort.signal) : item.kind === "folder" ? await onCreateFolder(path) : await onCreate(item.kind, path);
      if (done) onClose(false);
    } finally {
      submitting.current = false;
      setImporting(null);
    }
  }

  return (
    <form
      className="new-item"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
      onKeyDown={(e) => e.key === "Escape" && !isTyping(e) && onClose(true)}
    >
      <label>
        {item.kind === "sql" ? `${item.file.name}.sql을 가져올 ERD 이름` : item.kind === "folder" ? "새 폴더 이름" : `새 ${KIND_LABEL[item.kind]} 이름`}
        <input
          autoFocus
          autoComplete="off"
          value={name}
          aria-invalid={error !== null}
          aria-describedby={error ? "new-item-error" : undefined}
          onChange={(e) => {
            setName(e.target.value);
            setError(null);
          }}
        />
      </label>
      {error && (
        <p className="form-error" id="new-item-error" role="alert">
          {error}
        </p>
      )}
      <label>
        위치
        <select value={folder} onChange={(e) => setPicked(e.target.value)}>
          {folders.map((f) => (
            <option key={f} value={f}>
              {f || rootName}
            </option>
          ))}
        </select>
      </label>
      {item.kind === "sql" && (
        <label>
          SQL 형식
          <select value={source} onChange={(e) => setSource(e.target.value as SqlSource)}>
            {SQL_SOURCES.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
      )}
      {importing && <p role="status">SQL을 읽는 중입니다. 데이터(INSERT)가 많으면 1MB에 몇 초씩 걸립니다. 그동안 다른 문서를 편집해도 됩니다.</p>}
      <div className="new-item-actions">
        <button type="button" onClick={() => onClose(true)}>
          취소
        </button>
        <button type="submit" className="primary" disabled={importing !== null}>
          {item.kind === "sql" ? "가져오기" : "만들기"}
        </button>
      </div>
    </form>
  );
}
