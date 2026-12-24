// ERD 탭: 왼쪽 DBML 편집기, 오른쪽 다이어그램 (DESIGN 7·8.4).
// 문서 두 개를 연다. 텍스트(.dbml)와 위치(.dbml.layout.json)는 버전과 충돌을 따로 가진다.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { convertToExcalidrawElements } from "@excalidraw/excalidraw";
import type { ExcalidrawElementSkeleton } from "@excalidraw/excalidraw/element/transform";
import { api } from "../api";
import { DocNotOpen, DocProblem } from "../app/DocStatus";
import { sameProblem, useDocument } from "../app/useDocument";
import { boardText } from "../board/boardFile";
import { DbmlEditor, goTo } from "./DbmlEditor";
import { ErdDiagram } from "./ErdDiagram";
import type { SqlDialect } from "./exportErd";
import { EMPTY_LAYOUT, layoutPathOf, parseLayout } from "./layout";
import { MigrationDialog } from "./MigrationDialog";
import { EMPTY_MODEL, type ErdModel } from "./model";
import type { DbmlDiagnostic } from "./parse";
import { parseInWorker } from "./parseClient";
import { runSql } from "./sqlClient";
import { Splitter } from "./Splitter";

const PARSE_DELAY_MS = 250;

// 열린 ERD 탭의 지금 텍스트. 보드의 "ERD에서 갱신"이 저장을 기다리지 않고 편집기의 텍스트를 쓴다 (DESIGN 26.3).
const liveTexts = new Map<string, () => string>();
export const liveErdText = (path: string) => liveTexts.get(path)?.();

export function ErdEditor({ path, onCreateBoard }: { path: string; onCreateBoard: (name: string, text: string) => Promise<boolean> }) {
  const text = useDocument(path);
  const layout = useDocument(layoutPathOf(path), path);
  const [parsed, setParsed] = useState<{ model: ErdModel; diagnostics: DbmlDiagnostic[]; ready: boolean; revision: number }>({ model: EMPTY_MODEL, diagnostics: [], ready: false, revision: -1 }); // revision: model을 읽은 텍스트의 것

  // 파싱에 실패하면 마지막으로 성공한 모델을 그대로 두고 오류만 바꾼다.
  const latestParse = useRef(0);
  const parse = useCallback((source: string, revision: number) => {
    const ticket = ++latestParse.current;
    void parseInWorker(source).then((result) => {
      if (ticket !== latestParse.current) return; // 더 새 요청이 있다
      setParsed((prev) => (result.ok ? { model: result.model, diagnostics: [], ready: true, revision } : { ...prev, diagnostics: result.diagnostics, ready: true }));
    });
  }, []);

  const parseTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const textRevision = text.state.status === "open" ? text.state.revision : -1;
  const diskText = text.state.status === "open" ? (text.state.initial ?? "") : null;
  // 처음 열 때와 디스크에서 다시 읽었을 때 그 내용으로 다시 그린다.
  const latestText = useRef(""); // SQL 내보내기는 저장을 기다리지 않고 편집기의 지금 텍스트를 쓴다
  useEffect(() => {
    if (diskText === null) return;
    latestText.current = diskText;
    clearTimeout(parseTimer.current);
    parse(diskText, textRevision);
  }, [textRevision, diskText, parse]);

  // 읽기 전이나 디스크에서 사라진 문서의 빈 텍스트를 원본으로 내주지 않는다. 보드 갱신은 디스크를 읽어 "원본 없음"을 알리고, 마이그레이션 버튼은 꺼진다
  const onDisk = text.state.status === "open" && text.state.initial !== null;
  useEffect(() => {
    if (!onDisk) return;
    liveTexts.set(path, () => latestText.current);
    return () => void liveTexts.delete(path);
  }, [path, onDisk]);

  const onTextChange = useCallback(
    (source: string) => {
      latestText.current = source;
      text.doc.schedule(source);
      clearTimeout(parseTimer.current);
      parseTimer.current = setTimeout(() => parse(source, textRevision), PARSE_DELAY_MS);
    },
    [text.doc, parse, textRevision],
  );

  const name = path.split("/").pop()!.replace(/\.dbml$/, "");
  const exportSql = useCallback(
    async (dialect: SqlDialect) => api.exportFile(new TextEncoder().encode(await runSql("dbmlToSql", [latestText.current, dialect])), `${name}.sql`),
    [name],
  );
  // 화이트보드는 .dbml과 같은 폴더에 만든다. 요소의 연결 표시로 보드에서 "ERD에서 갱신"을 한다 (DESIGN 26.3).
  const copyToBoard = useCallback(
    async (skeleton: ExcalidrawElementSkeleton[]) => {
      await onCreateBoard(path.replace(/\.dbml$/, ""), boardText(convertToExcalidrawElements(skeleton)));
      return null; // 새 탭이 열리므로 따로 알리지 않는다. 실패는 App이 알린다
    },
    [path, onCreateBoard],
  );
  // 읽을 수 없는 위치 파일(병합 충돌 표시 등)은 사용자가 고르기 전에는 새 배치로 덮어쓰지 않는다.
  const layoutRevision = layout.state.status === "open" ? layout.state.revision : -1;
  // 복구본을 열어 둔 동안의 위치는 기억만 한다. 고르기 전에 자동 배치가 디스크에 위치 파일을 만들지 않게 (DESIGN 31.2)
  const recovered = text.state.status === "open" && text.state.problem?.kind === "conflict" && text.state.problem.recoveredAt !== undefined;
  const now = useRef({ recovered, layoutRevision });
  now.current = { recovered, layoutRevision };
  const heldLayout = useRef<{ revision: number; source: string } | null>(null);
  const saveLayout = useCallback(
    (source: string) => {
      if (now.current.recovered) heldLayout.current = { revision: now.current.layoutRevision, source };
      else layout.doc.schedule(source);
    },
    [layout.doc],
  );
  useEffect(() => {
    const held = heldLayout.current;
    if (recovered || text.state.status !== "open" || held === null) return;
    heldLayout.current = null;
    // 그 사이 위치 파일을 다시 읽었으면 옛 위치로 덮지 않는다. 복구본을 버렸고 디스크에 문서도 없으면 위치도 버린다
    if (onDisk && held.revision === layoutRevision) layout.doc.schedule(held.source);
  }, [recovered, text.state.status, onDisk, layoutRevision, layout.doc]);
  const layoutText = layout.state.status === "open" ? layout.state.initial : null;
  const diskLayout = useMemo(() => parseLayout(layoutText), [layoutText]);
  const [overwriteRevision, setOverwriteRevision] = useState(-1);
  const [view, setView] = useState<string | null>(null);
  const [migrateFrom, setMigrateFrom] = useState<string | null>(null); // 창을 연 순간의 편집기 텍스트

  return (
    <div className="pane">
      {text.state.status === "open" && <DocProblem state={text.state} doc={text.doc} />}
      {layout.state.status === "open" && !sameProblem(text.doc, layout.doc) && <DocProblem state={layout.state} doc={layout.doc} label="위치 파일" />}
      <div className="erd-editor">
        <div className="erd-text">
          {text.state.status === "open" ? (
            <DbmlEditor key={text.state.revision} initial={diskText ?? ""} diagnostics={parsed.diagnostics} onChange={onTextChange} />
          ) : (
            <DocNotOpen state={text.state} doc={text.doc} />
          )}
          <DiagnosticSummary diagnostics={parsed.diagnostics} />
          <Splitter />
        </div>
        {layout.state.status !== "open" ? (
          <DocNotOpen state={layout.state} doc={layout.doc} />
        ) : diskLayout === null && overwriteRevision !== layoutRevision ? (
          <p className="pane-message error">
            위치 파일을 읽을 수 없습니다(병합 충돌 표시나 JSON 오류). 파일을 고치고 앱으로 돌아오면 다시 읽습니다.{" "}
            <button onClick={() => (layout.doc.keepNext(), setOverwriteRevision(layoutRevision))}>새로 배치해 덮어쓰기</button>
          </p>
        ) : (
          <ErdDiagram
            key={layoutRevision}
            model={parsed.model}
            ready={parsed.ready}
            outdated={parsed.revision !== textRevision}
            stale={parsed.diagnostics.length > 0}
            initialLayout={diskLayout ?? EMPTY_LAYOUT}
            onLayoutChange={saveLayout}
            name={name}
            source={path}
            exportSql={exportSql}
            onMigrate={onDisk ? () => setMigrateFrom(latestText.current) : null}
            copyToBoard={copyToBoard}
            view={view}
            onViewChange={setView}
          />
        )}
      </div>
      {migrateFrom !== null && (
        <MigrationDialog path={path} name={name} current={migrateFrom} readOther={readOtherErd} onClose={() => setMigrateFrom(null)} />
      )}
    </div>
  );
}

// 다른 ERD가 열려 있으면 저장하지 않은 편집기 텍스트를 쓴다
async function readOtherErd(path: string) {
  const text = liveErdText(path) ?? (await api.readDoc(path))?.text;
  if (text === undefined) throw new Error(`${path}를 찾지 못했습니다`);
  return text;
}

function DiagnosticSummary({ diagnostics }: { diagnostics: DbmlDiagnostic[] }) {
  if (diagnostics.length === 0) return null;
  const first = diagnostics[0];
  return (
    <div className="erd-diagnostics" role="status">
      <span>
        {first.from.line}번째 줄: {first.message}
        {diagnostics.length > 1 && ` (외 ${diagnostics.length - 1}개)`}
      </span>
      <button onClick={(e) => goTo(e.currentTarget.closest(".erd-text")!.querySelector(".cm-editor")!, first)}>그 줄로 가기</button>
    </div>
  );
}
