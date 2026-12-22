import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import type { DocKind, FolderContents, ImportedFile, Listing, Workspace } from "../api";
import { SQL_SOURCES, type SqlSource } from "../erd/exportErd";
import { baseName, buildTree, folderOf, joinPath, movedPath, nameProblem, renamedPath, splitExt, type FolderNode } from "./fileOps";

const KIND_LABEL: Record<DocKind, string> = { erd: "ERD", board: "화이트보드", drawio: "draw.io" };
const INDENT = 14;

interface Props {
  workspace: Workspace;
  listing: Listing;
  reading: boolean; // 아직 전체를 한 번도 다 읽지 못했다
  active: string | null;
  onOpenFolder(): void;
  onOpen(path: string): void;
  onCreate(kind: DocKind, name: string): Promise<boolean>; // name은 작업 폴더 기준 경로(확장자 제외)
  onPickSql(): Promise<ImportedFile | null>;
  onImportSql(sql: string, source: SqlSource, name: string): Promise<boolean>;
  onCreateFolder(path: string): Promise<boolean>;
  onMove(from: string, to: string): Promise<boolean>;
  onTrash(path: string, isFolder: boolean): Promise<boolean>;
  onFolderContents(path: string): Promise<FolderContents | null>;
}

type Item = { path: string; isFolder: boolean };

export function Sidebar(props: Props) {
  const { workspace, listing, active, onOpenFolder, onOpen, onCreate, onPickSql, onImportSql } = props;
  const [creating, setCreating] = useState<DocKind | "folder" | null>(null);
  const [importing, setImporting] = useState<ImportedFile | null>(null); // 고른 SQL 파일. 형식과 새 문서 이름을 받는 중
  const [source, setSource] = useState<SqlSource>("postgres");
  const [name, setName] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [selected, setSelected] = useState(""); // 새 문서·새 폴더가 들어갈 폴더 ("": 맨 위)
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set()); // 메모리에만 둔다
  const [renaming, setRenaming] = useState<string | null>(null);
  const [menu, setMenu] = useState<(Item & { x: number; y: number }) | null>(null);
  const [confirm, setConfirm] = useState<(Item & { detail: string }) | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const [dragged, setDragged] = useState<string | null>(null);
  const drag = useRef<{ path: string; x: number; y: number; moved: boolean } | null>(null);

  const folder = listing.folders.includes(selected) ? selected : ""; // 지우거나 옮긴 폴더면 맨 위로
  const tree = buildTree(listing);

  function close() {
    setCreating(null);
    setImporting(null);
    setName("");
    setFormError(null);
  }

  function startCreate(kind: DocKind | "folder") {
    close();
    setCreating(kind);
  }

  async function startImport() {
    const file = await onPickSql();
    if (!file) return;
    close();
    setImporting(file);
    setName(file.name); // SQL 파일 이름을 새 문서 이름의 기본값으로
  }

  const submitting = useRef(false); // 변환(@dbml/core 첫 로드)을 기다리는 동안 Enter를 다시 눌러도 한 번만 만든다
  async function submit() {
    const trimmed = name.trim();
    const problem = nameProblem(trimmed);
    if (problem) return setFormError(problem);
    if (submitting.current) return;
    submitting.current = true;
    const path = joinPath(folder, trimmed);
    try {
      let done = false;
      if (importing) done = await onImportSql(importing.text, source, path);
      else if (creating === "folder") {
        done = await props.onCreateFolder(path);
        if (done) setSelected(path); // 바로 그 안에 새 문서를 만들 수 있게
      } else if (creating) done = await onCreate(creating, path);
      if (done) close();
    } finally {
      submitting.current = false;
    }
  }

  async function submitRename(path: string, value: string) {
    const stem = value.trim();
    if (stem === splitExt(baseName(path))[0]) return setRenaming(null);
    const problem = nameProblem(stem);
    if (problem) return setFormError(problem);
    if (await props.onMove(path, renamedPath(path, stem))) setRenaming(null);
  }

  function openMenu(e: MouseEvent, item: Item) {
    e.preventDefault();
    e.stopPropagation();
    setSelected(item.isFolder ? item.path : folderOf(item.path));
    setMenu({ ...item, x: e.clientX, y: e.clientY });
  }

  async function askTrash(item: Item) {
    setMenu(null);
    let detail = "Finder의 휴지통에서 되돌릴 수 있습니다.";
    if (item.isFolder) {
      const count = await props.onFolderContents(item.path);
      if (!count) return;
      detail = `문서 ${count.docs}개와 다른 파일 ${count.others}개${count.capped ? " 이상" : ""}가 들어 있습니다. ${detail}`;
    } else if (item.path.endsWith(".dbml")) {
      detail = `위치 파일(.dbml.layout.json)도 함께 보냅니다. ${detail}`;
    }
    setConfirm({ ...item, detail });
  }

  // 끌어 놓기는 포인터 이벤트로 직접 한다. HTML 끌어 놓기는 백그라운드 화면 제어의 끌기에 반응하지 않았다(DESIGN 27).
  // 놓을 곳은 data-drop을 단 가장 가까운 요소다. 폴더 줄은 그 폴더, 문서 줄은 그 문서가 있는 폴더, 빈 곳은 맨 위("")다.
  const { onMove } = props;
  useEffect(() => {
    const targetAt = (x: number, y: number) => document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-drop]")?.dataset.drop ?? null;
    function cancel() {
      drag.current = null;
      setDragged(null);
      setDropTarget(null);
    }
    function onPointerMove(e: PointerEvent) {
      const d = drag.current;
      if (!d || (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 5)) return; // 클릭과 구별한다
      d.moved = true;
      setDragged(d.path);
      setDropTarget(targetAt(e.clientX, e.clientY));
    }
    function onPointerUp(e: PointerEvent) {
      const d = drag.current;
      cancel();
      if (!d?.moved) return;
      const target = targetAt(e.clientX, e.clientY);
      if (target !== null && folderOf(d.path) !== target) void onMove(d.path, movedPath(d.path, target));
    }
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", cancel);
    // 놓는 이벤트를 놓쳤어도 남은 끌기가 다음 클릭을 옮기기로 만들지 않게, 누를 때마다 먼저 지운다.
    // 창의 캡처 단계라 문서 줄의 onPointerDown보다 먼저 돈다. e.buttons는 백그라운드 화면 제어의 끌기에서 0으로 와 쓰지 않는다.
    window.addEventListener("pointerdown", cancel, true);
    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("pointerdown", cancel, true);
    };
  }, [onMove]);

  function renderFolder(node: FolderNode, depth: number): ReactNode {
    const open = !collapsed.has(node.path);
    const item = { path: node.path, isFolder: true };
    return (
      <li key={`folder:${node.path}`}>
        <div
          className={`row folder${node.path === folder ? " selected" : ""}${dropTarget === node.path ? " drop" : ""}`}
          onContextMenu={(e) => openMenu(e, item)}
          data-drop={node.path}
        >
          <button
            className="row-main"
            style={{ paddingLeft: 6 + depth * INDENT }}
            aria-expanded={open}
            onClick={() => {
              setSelected(node.path);
              setCollapsed((s) => {
                const next = new Set(s);
                if (open) next.add(node.path);
                else next.delete(node.path);
                return next;
              });
            }}
          >
            <span className="twisty">{open ? "▾" : "▸"}</span>
            {node.name}
          </button>
          <button className="more" aria-label={`${node.name} 메뉴`} onClick={(e) => openMenu(e, item)}>
            ⋯
          </button>
        </div>
        {open && <ul>{renderChildren(node, depth + 1)}</ul>}
      </li>
    );
  }

  function renderChildren(node: FolderNode, depth: number): ReactNode[] {
    return [
      ...node.folders.map((f) => renderFolder(f, depth)),
      ...node.docs.map((doc) => {
        const item = { path: doc.path, isFolder: false };
        const indent = { paddingLeft: 6 + depth * INDENT };
        return (
          <li key={doc.path}>
            <div
              className={`row${doc.path === active ? " active" : ""}${doc.path === dragged ? " dragging" : ""}`}
              onContextMenu={(e) => openMenu(e, item)}
              data-drop={folderOf(doc.path)}
            >
              {renaming === doc.path ? (
                <form
                  className="rename"
                  style={indent}
                  onSubmit={(e) => {
                    e.preventDefault();
                    void submitRename(doc.path, new FormData(e.currentTarget).get("name") as string);
                  }}
                >
                  <input
                    name="name"
                    autoFocus
                    aria-label="새 이름"
                    defaultValue={splitExt(baseName(doc.path))[0]}
                    onFocus={(e) => e.currentTarget.select()}
                    onKeyDown={(e) => e.key === "Escape" && setRenaming(null)}
                    onBlur={() => setRenaming(null)}
                  />
                  <span className="hint">{splitExt(doc.path)[1]}</span>
                </form>
              ) : (
                <button
                  className="row-main"
                  style={indent}
                  onPointerDown={(e) => {
                    if (e.button === 0) drag.current = { path: doc.path, x: e.clientX, y: e.clientY, moved: false };
                  }}
                  onClick={() => {
                    setSelected(folderOf(doc.path));
                    onOpen(doc.path);
                  }}
                >
                  <span className={`kind ${doc.kind}`}>{KIND_LABEL[doc.kind]}</span>
                  {baseName(doc.path)}
                </button>
              )}
              <button className="more" aria-label={`${baseName(doc.path)} 메뉴`} onClick={(e) => openMenu(e, item)}>
                ⋯
              </button>
            </div>
          </li>
        );
      }),
    ];
  }

  const where = folder ? `${folder}/ 안에 만듭니다` : null;

  return (
    <aside className="sidebar">
      <header className="sidebar-header">
        <strong title={workspace.root}>{workspace.name}</strong>
        <button onClick={onOpenFolder}>폴더 열기</button>
      </header>
      <div className="sidebar-actions">
        <button onClick={() => startCreate("erd")}>새 ERD</button>
        <button onClick={() => startCreate("board")}>새 화이트보드</button>
        <button onClick={() => startCreate("drawio")}>새 draw.io</button>
        <button onClick={() => void startImport()}>SQL 가져오기</button>
        <button onClick={() => startCreate("folder")}>새 폴더</button>
      </div>
      {(creating || importing) && (
        <form
          className="new-doc"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          {importing && (
            <>
              <span className="hint">{importing.name}.sql을 새 ERD로 가져옵니다</span>
              <select value={source} onChange={(e) => setSource(e.target.value as SqlSource)} aria-label="SQL 형식">
                {SQL_SOURCES.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
            </>
          )}
          {where && <span className="hint">{where}</span>}
          <input
            autoFocus
            placeholder={creating === "folder" ? "새 폴더 이름" : `새 ${KIND_LABEL[creating ?? "erd"]} 이름`}
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setFormError(null);
            }}
            onKeyDown={(e) => e.key === "Escape" && close()}
          />
          {importing && <button type="submit">가져오기</button>}
        </form>
      )}
      {formError && <p className="form-error" role="alert">{formError}</p>}
      <ul className={`doc-list${dropTarget === "" ? " drop" : ""}`} data-drop="">
        {renderChildren(tree, 0)}
        {props.reading ? (
          <li className="empty">폴더를 읽는 중…</li>
        ) : (
          listing.docs.length === 0 && listing.folders.length === 0 && <li className="empty">.dbml·.excalidraw·.drawio 파일이 없습니다</li>
        )}
      </ul>

      {menu && (
        <div
          className="menu-backdrop"
          onClick={() => setMenu(null)}
          onContextMenu={(e) => {
            e.preventDefault();
            setMenu(null);
          }}
        >
          <div className="menu" role="menu" style={{ left: menu.x, top: menu.y }} onClick={(e) => e.stopPropagation()}>
            {menu.isFolder ? (
              <>
                {(["erd", "board", "drawio"] as const).map((kind) => (
                  <button key={kind} role="menuitem" onClick={() => (setMenu(null), startCreate(kind))}>
                    새 {KIND_LABEL[kind]}
                  </button>
                ))}
                <button role="menuitem" onClick={() => (setMenu(null), startCreate("folder"))}>
                  새 폴더
                </button>
              </>
            ) : (
              <button role="menuitem" onClick={() => (setMenu(null), setFormError(null), setRenaming(menu.path))}>
                이름 바꾸기
              </button>
            )}
            <button role="menuitem" className="danger" onClick={() => void askTrash(menu)}>
              휴지통으로 보내기
            </button>
          </div>
        </div>
      )}

      {confirm && (
        <div className="modal-backdrop" onKeyDown={(e) => e.key === "Escape" && setConfirm(null)}>
          <div className="modal" role="alertdialog" aria-labelledby="trash-title">
            <h2 id="trash-title">휴지통으로 보낼까요?</h2>
            <p className="modal-path">{confirm.path}</p>
            <p>{confirm.detail}</p>
            <div className="modal-actions">
              <button autoFocus onClick={() => setConfirm(null)}>
                취소
              </button>
              <button
                className="danger"
                onClick={() => {
                  setConfirm(null);
                  void props.onTrash(confirm.path, confirm.isFolder);
                }}
              >
                휴지통으로 보내기
              </button>
            </div>
          </div>
        </div>
      )}
    </aside>
  );
}
