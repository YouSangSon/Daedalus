// 사이드바: 새로 만들기, 문서 찾기, 폴더와 문서 목록, 이름 바꾸기·옮기기·휴지통 (DESIGN 26.1·33).
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import { flushSync } from "react-dom";
import type { DocEntry, DocKind, FolderContents, ImportedFile, Listing, Workspace } from "../api";
import type { SqlSource } from "../erd/exportErd";
import {
  allFolders, baseName, buildTree, folderOf, matches, movedPath, nameProblem, renamedPath, sidebarRows, splitExt, withParents,
} from "./fileOps";
import { Icon } from "./icons";
import { Menu, menuAt, type MenuAt } from "./Menu";
import { McpDialog } from "./McpDialog";
import { Modal } from "./Modal";
import { isTrashKey, KEYS, onCommand } from "./shortcuts";
import { ShortcutsDialog } from "./ShortcutsDialog";
import type { AutoCheck } from "./update";
import { savedTheme, setTheme, THEMES, type Theme } from "./theme";
import { KIND_LABEL, KINDS, NewItemForm, isTyping, type NewItem } from "./NewItemForm";
import { VersionsDialog } from "./VersionsDialog";
import { savedZoom, type ZoomStep } from "./zoom";

const INDENT = 14;

interface Props {
  workspace: Workspace;
  listing: Listing;
  docs: DocEntry[]; // 최근에 연 순서. 찾은 문서를 이 순서로 보인다
  reading: boolean; // 아직 전체를 한 번도 다 읽지 못했다
  failed: boolean; // 마지막 읽기가 실패했다
  onRetry(): void;
  active: string | null;
  query: string;
  onQuery(query: string): void;
  newItem: (NewItem & { id: number }) | null; // 만드는 중인 것. 평면도에서도 시작하므로 App이 가진다
  onNewItem(item: NewItem | null): void;
  reveal: { folder: string } | null; // 평면도에서 고른 폴더. 그 안의 문서를 펼쳐 보인다. 같은 폴더를 다시 골라도 새 객체로 온다
  onShow(): void; // 접혀 있으면 펼친다
  onOpenFolder(): void;
  onCheckUpdate(): void;
  autoCheck: AutoCheck;
  onAutoCheck(on: boolean): void;
  onZoom(step: ZoomStep): void;
  onDiagnostics(): void;
  onFeedback(): void;
  onLicenses(): void;
  onLog(): void;
  onOpen(path: string): void;
  onCreate(kind: DocKind, name: string): Promise<boolean>; // name은 작업 폴더 기준 경로(확장자 제외)
  onPickSql(): Promise<ImportedFile | null>;
  onImportSql(sql: string, source: SqlSource, name: string, signal: AbortSignal): Promise<boolean>;
  onCreateFolder(path: string): Promise<boolean>;
  onMove(from: string, to: string): Promise<boolean>;
  onTrash(path: string, isFolder: boolean): Promise<boolean>;
  onCopyVersion(path: string, at: number): void;
  onRestoreVersion(path: string, at: number): void;
  onClearVersions(): void;
  onFolderContents(path: string): Promise<FolderContents | null>;
}

const MAX_FOUND = 200; // 찾은 문서를 이만큼만 그린다. 수천 줄이면 글자를 칠 때마다 느려진다

type Item = { path: string; isFolder: boolean };

export function Sidebar(props: Props) {
  const { workspace, listing, docs, active, query, onQuery, newItem, onNewItem, reveal, onOpen } = props;
  const [selected, setSelected] = useState(""); // 새 문서·새 폴더가 들어갈 폴더 ("": 맨 위)
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set()); // 펼친 폴더. 메모리에만 둔다
  const [current, setCurrent] = useState<string | null>(null); // 방향키가 있는 줄. 목록에서 이 줄만 Tab 순서에 든다
  const [renaming, setRenaming] = useState<string | null>(null);
  const moving = useRef<string | null>(null); // 이름을 바꾸는 중인 문서
  const [renameError, setRenameError] = useState<string | null>(null);
  const [topMenu, setTopMenu] = useState<{ kind: "workspace" | "new"; at: MenuAt } | null>(null);
  const [menu, setMenu] = useState<(Item & { at: MenuAt; moving: boolean }) | null>(null);
  const [confirm, setConfirm] = useState<(Item & { detail: string }) | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const [dragged, setDragged] = useState<string | null>(null);
  const drag = useRef<{ path: string; x: number; y: number; moved: boolean } | null>(null);
  const list = useRef<HTMLUListElement>(null);
  const createButton = useRef<HTMLButtonElement>(null);
  const searchBox = useRef<HTMLInputElement>(null);
  const workspaceButton = useRef<HTMLButtonElement>(null);
  const [showKeys, setShowKeys] = useState(false);
  const [showMcp, setShowMcp] = useState(false);
  const [clearing, setClearing] = useState(false); // 모든 이전 버전을 지울지 묻는 중
  const [versionsOf, setVersionsOf] = useState<string | null>(null); // 이전 버전을 고르는 중인 문서
  const focusNext = useRef<string | null>(null); // 다시 그린 뒤 초점을 줄 줄

  const tree = useMemo(() => buildTree(listing), [listing]);
  const folders = useMemo(() => allFolders(tree), [tree]);
  const folder = folders.includes(selected) ? selected : ""; // 지우거나 옮긴 폴더면 맨 위로
  const searching = query.trim() !== "";
  const found = useMemo(() => (searching ? docs.filter((d) => matches(d.path, query)) : []), [searching, docs, query]);
  const rows = useMemo(
    () => (searching ? found.slice(0, MAX_FOUND).map((doc) => ({ type: "doc" as const, doc, depth: 0 })) : sidebarRows(tree, open)),
    [searching, found, tree, open],
  );
  const keys = rows.map((r) => (r.type === "folder" ? r.path : r.doc.path));
  const tabStop = [current, active].find((key) => key !== null && keys.includes(key)) ?? keys[0];

  const openFolders = (paths: string[]) => setOpen((s) => new Set([...s, ...paths]));

  // 연 문서가 목록에 보이게 폴더를 펼치고, 새 문서도 그 폴더에 만들게 한다
  useEffect(() => {
    if (active === null) return;
    setSelected(folderOf(active));
    openFolders(withParents(folderOf(active)));
  }, [active]);

  const revealed = useRef(reveal);
  useEffect(() => {
    if (reveal === null || revealed.current === reveal) return;
    revealed.current = reveal;
    const inside = docs.filter((d) => (reveal.folder === "" ? !d.path.includes("/") : d.path.startsWith(`${reveal.folder}/`)));
    openFolders(inside.flatMap((d) => withParents(folderOf(d.path))));
    focusNext.current = inside[0]?.path ?? null;
  }, [reveal, docs]);

  useLayoutEffect(() => {
    if (focusNext.current === null) return;
    const row = rowButton(focusNext.current);
    focusNext.current = null; // 줄이 없어도 비운다. 남겨 두면 나중에 그 줄이 보일 때 입력 중인 칸의 초점을 빼앗는다
    row?.focus();
  });

  const rowButton = (key: string) => [...(list.current?.querySelectorAll<HTMLElement>("[data-key]") ?? [])].find((e) => e.dataset.key === key);

  function toggle(path: string) {
    setSelected(path);
    setOpen((s) => {
      const next = new Set(s);
      if (!next.delete(path)) next.add(path);
      return next;
    });
  }

  async function startImport() {
    const file = await props.onPickSql();
    if (file) onNewItem({ kind: "sql", file, folder });
  }

  async function submitRename(path: string, value: string) {
    const stem = value.trim();
    if (moving.current === path) return; // Enter로 옮기는 중에 다른 곳을 눌렀다
    if (stem === splitExt(baseName(path))[0]) return endRename(path);
    const problem = nameProblem(stem);
    if (problem) return setRenameError(problem);
    moving.current = path;
    const moved = await onMove(path, renamedPath(path, stem));
    moving.current = null;
    if (moved) endRename(path, renamedPath(path, stem));
  }

  /** 이름 칸을 닫고 그 줄로 초점을 돌려준다. 그 사이 다른 곳을 눌렀으면 그대로 둔다. */
  function endRename(path: string, to = path) {
    const now = document.activeElement;
    if (now === document.body || list.current?.contains(now)) focusNext.current = to;
    setRenaming((now) => (now === path ? null : now)); // 옮기는 사이 다른 줄의 이름을 바꾸기 시작했으면 그 칸은 둔다
    openFolders([]); // 이름 칸이 먼저 닫혔어도 다시 그려 초점을 옮긴다
  }

  async function moveTo(path: string, target: string) {
    if (!(await onMove(path, movedPath(path, target)))) return;
    openFolders(withParents(target));
    focusNext.current = movedPath(path, target);
  }

  function openMenu(e: MouseEvent<HTMLElement>, item: Item, point?: MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    setSelected(item.isFolder ? item.path : folderOf(item.path));
    setMenu({ ...item, at: menuAt(e.currentTarget.closest(".row")!.querySelector<HTMLElement>(".more") ?? e.currentTarget, point), moving: false });
  }

  async function askTrash(item: Item) {
    let detail = "휴지통에서 되돌릴 수 있습니다.";
    if (item.isFolder) {
      const count = await props.onFolderContents(item.path);
      if (!count) return;
      detail = `문서 ${count.docs}개와 다른 파일 ${count.others}개${count.capped ? " 이상" : ""}가 들어 있습니다. ${detail}`;
    } else if (item.path.endsWith(".dbml")) {
      detail = `위치 파일(.dbml.layout.json)도 함께 보냅니다. ${detail}`;
    }
    setConfirm({ path: item.path, isFolder: item.isFolder, detail });
  }

  useEffect(
    () =>
      onCommand((command) => {
        if (command === "new" || command === "find") props.onShow();
        if (command === "new") createButton.current?.click();
        if (command === "find") {
          searchBox.current?.focus();
          searchBox.current?.select();
        }
      }),
    [],
  );

  function cancelTrash() {
    focusNext.current = confirm?.path ?? null; // 방향키로 보던 줄로 돌아간다
    setConfirm(null);
  }

  function closeClearing() {
    flushSync(() => setClearing(false));
    workspaceButton.current?.focus();
  }

  function closeVersions() {
    focusNext.current = versionsOf; // 방향키로 보던 줄로 돌아간다
    setVersionsOf(null);
  }

  async function trash(item: Item) {
    const at = keys.indexOf(item.path);
    const kept = (key: string) => key !== item.path && !key.startsWith(`${item.path}/`);
    const next = keys.slice(at + 1).find(kept) ?? keys.slice(0, Math.max(at, 0)).reverse().find(kept);
    if (!(await props.onTrash(item.path, item.isFolder)) || document.activeElement !== document.body) return;
    if (next === undefined) return searchBox.current?.focus();
    focusNext.current = next;
    openFolders([]); // 다시 그려 초점을 옮긴다
  }

  function startRename(path: string) {
    setRenameError(null);
    setRenaming(path);
  }

  function onListKey(e: KeyboardEvent<HTMLElement>) {
    const key = (e.target as HTMLElement).dataset.key;
    const at = key === undefined ? -1 : keys.indexOf(key);
    if (at < 0) return;
    const row = rows[at];
    const go = (to: string | undefined) => to !== undefined && rowButton(to)?.focus();
    if (isTrashKey(e)) void askTrash({ path: keys[at], isFolder: row.type === "folder" });
    else if (e.key === "F2" && row.type === "doc") startRename(row.doc.path);
    else if (e.key === "ArrowDown") go(keys[at + 1]);
    else if (e.key === "ArrowUp") go(keys[at - 1]);
    else if (e.key === "Home") go(keys[0]);
    else if (e.key === "End") go(keys[keys.length - 1]);
    else if (e.key === "ArrowRight" && row.type === "folder") row.open ? go(keys[at + 1]) : toggle(row.path);
    else if (e.key === "ArrowLeft") {
      if (row.type === "folder" && row.open) toggle(row.path);
      else go(keys.slice(0, at).filter((k, i) => rows[i].type === "folder" && key!.startsWith(`${k}/`)).pop());
    } else return;
    e.preventDefault();
  }

  function onSearchKey(e: KeyboardEvent<HTMLInputElement>) {
    if (isTyping(e)) return;
    if (e.key === "Escape") onQuery("");
    else if (e.key === "ArrowDown" && keys.length > 0) rowButton(keys[0])?.focus();
    else if (e.key === "Enter" && searching && rows[0]?.type === "doc") onOpen(rows[0].doc.path);
    else return;
    e.preventDefault();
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

  const more = (item: Item, name: string, tabIndex: number) => (
    <button
      className="more"
      tabIndex={tabIndex}
      aria-label={`${name} 메뉴`}
      aria-haspopup="menu"
      aria-expanded={menu?.path === item.path}
      onClick={(e) => openMenu(e, item)}
    >
      <Icon name="dots" />
    </button>
  );

  function renderDoc(doc: DocEntry, depth: number) {
    const item = { path: doc.path, isFolder: false };
    const name = baseName(doc.path);
    const tabIndex = doc.path === tabStop ? 0 : -1;
    const indent = { paddingLeft: 8 + depth * INDENT + (searching ? 0 : 20) };
    return (
      <li
        key={doc.path}
        className={`row${doc.path === active ? " active" : ""}${doc.path === dragged ? " dragging" : ""}`}
        onContextMenu={(e) => openMenu(e, item, e)}
        onFocus={() => setCurrent(doc.path)}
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
              defaultValue={splitExt(name)[0]}
              onFocus={(e) => e.currentTarget.select()}
              onKeyDown={(e) => e.key === "Escape" && !isTyping(e) && endRename(doc.path)}
              // 다른 곳을 누르면 Finder·탐색기처럼 적용한다. 다른 앱으로 옮긴 것이면 입력 칸을 그대로 둔다
              onBlur={(e) => document.hasFocus() && void submitRename(doc.path, e.currentTarget.value)}
            />
            <span className="hint">{splitExt(name)[1]}</span>
          </form>
        ) : (
          <button
            className="row-main"
            style={indent}
            title={doc.path}
            data-key={doc.path}
            tabIndex={tabIndex}
            aria-current={doc.path === active || undefined}
            onPointerDown={(e) => {
              if (e.button === 0) drag.current = { path: doc.path, x: e.clientX, y: e.clientY, moved: false };
            }}
            onClick={(e) => (e.currentTarget.focus(), onOpen(doc.path))} // WebKit은 단추를 눌러도 초점을 주지 않아 방향키가 듣지 않는다
          >
            <Icon name={doc.kind} className={`kind-${doc.kind}`} />
            <span>{name}</span>
            {searching && <small>{folderOf(doc.path)}</small>}
          </button>
        )}
        {more(item, name, tabIndex)}
      </li>
    );
  }

  return (
    <aside className="sidebar">
      <header className="sidebar-header">
        <button
          className="workspace"
          ref={workspaceButton}
          title={workspace.root}
          aria-haspopup="menu"
          aria-expanded={topMenu?.kind === "workspace"}
          onClick={(e) => setTopMenu({ kind: "workspace", at: menuAt(e.currentTarget) })}
        >
          <span>{workspace.name}</span>
          <Icon name="down" />
        </button>
        <button
          className="primary create"
          title={`새로 만들기 (${KEYS.new})`}
          ref={createButton}
          aria-haspopup="menu"
          aria-expanded={topMenu?.kind === "new"}
          onClick={(e) => setTopMenu({ kind: "new", at: menuAt(e.currentTarget) })}
        >
          <Icon name="plus" />
          새로 만들기
        </button>
      </header>
      {newItem && (
        <NewItemForm
          key={newItem.id}
          item={newItem}
          folders={folders}
          rootName={workspace.name}
          onCreate={props.onCreate}
          onCreateFolder={async (path) => {
            const done = await props.onCreateFolder(path);
            if (done) {
              setSelected(path); // 바로 그 안에 새 문서를 만들 수 있게
              focusNext.current = path;
              openFolders(withParents(folderOf(path)));
            }
            return done;
          }}
          onImportSql={props.onImportSql}
          onClose={(canceled) => {
            onNewItem(null);
            if (canceled) createButton.current?.focus();
          }}
        />
      )}
      <label className="search">
        <Icon name="find" />
        <input ref={searchBox} type="text" placeholder="문서 찾기" aria-label="문서 찾기" value={query} onChange={(e) => onQuery(e.target.value)} onKeyDown={onSearchKey} />
        {!query && <kbd aria-hidden="true">{KEYS.find}</kbd>}
      </label>
      {renaming && renameError && (
        <p className="form-error" role="alert">
          {renameError}
        </p>
      )}
      <ul className={`doc-list${dropTarget === "" ? " drop" : ""}`} data-drop="" ref={list} onKeyDown={onListKey}>
        {rows.map((row) => {
          if (row.type === "doc") return renderDoc(row.doc, row.depth);
          const item = { path: row.path, isFolder: true };
          const tabIndex = row.path === tabStop ? 0 : -1;
          return (
            <li
              key={`folder:${row.path}`}
              className={`row${row.path === folder ? " selected" : ""}${dropTarget === row.path ? " drop" : ""}`}
              onContextMenu={(e) => openMenu(e, item, e)}
              onFocus={() => setCurrent(row.path)}
              data-drop={row.path}
            >
              <button
                className="row-main"
                style={{ paddingLeft: 4 + row.depth * INDENT }}
                title={row.path}
                data-key={row.path}
                tabIndex={tabIndex}
                aria-expanded={row.open}
                onClick={(e) => (e.currentTarget.focus(), toggle(row.path))}
              >
                <Icon name="chevron" className={row.open ? "twisty open" : "twisty"} />
                <span>{row.label}</span>
              </button>
              {row.count > 0 && <span className="count">{row.count}</span>}
              {more(item, row.label, tabIndex)}
            </li>
          );
        })}
        {found.length > MAX_FOUND && <li className="empty">외 {found.length - MAX_FOUND}개. 더 자세히 적으면 좁혀집니다.</li>}
        {props.reading ? (
          <li className="empty">폴더를 읽는 중…</li>
        ) : (
          rows.length === 0 && !(props.failed && !searching) && <li className="empty">{searching ? `"${query.trim()}"에 맞는 문서가 없습니다.` : "아직 문서가 없습니다."}</li>
        )}
        {props.failed && (
          <li className="empty">
            폴더를 끝까지 읽지 못했습니다. <button onClick={props.onRetry}>다시 읽기</button>
          </li>
        )}
        {listing.skipped.length > 0 && (
          <li className="empty" title={listing.skipped.join("\n")}>
            읽을 수 없는 폴더 {listing.skipped.length}개는 뺐습니다: {listing.skipped.slice(0, 3).join(", ")}
            {listing.skipped.length > 3 && " …"}
          </li>
        )}
      </ul>

      {topMenu && (
        <Menu at={topMenu.at} label={topMenu.kind === "new" ? "새로 만들기" : "작업 폴더"} onClose={() => setTopMenu(null)}>
          {topMenu.kind === "workspace" ? (
            <>
              <button role="menuitem" onClick={() => (setTopMenu(null), props.onOpenFolder())}>
                <Icon name="folder" />
                다른 폴더 열기
              </button>
              <button role="menuitem" onClick={() => (setTopMenu(null), setShowKeys(true))}>
                <Icon name="keys" />
                단축키 보기
              </button>
              <button role="menuitem" onClick={() => (setTopMenu(null), setShowMcp(true))}>
                <Icon name="agent" />
                코딩 에이전트 연결
              </button>
              <button role="menuitem" onClick={() => (setTopMenu(null), props.onCheckUpdate())}>
                <Icon name="update" />
                업데이트 확인
              </button>
              <button
                role="menuitemcheckbox"
                aria-checked={props.autoCheck === "on"}
                disabled={props.autoCheck === "managed"}
                onClick={() => (setTopMenu(null), props.onAutoCheck(props.autoCheck === "off"))}
              >
                <Icon name="check" />
                새 버전 자동 확인{props.autoCheck === "managed" && " (관리자가 껐습니다)"}
              </button>
              <button role="menuitem" onClick={() => (setTopMenu(null), props.onFeedback())}>
                <Icon name="feedback" />
                의견 보내기
              </button>
              <button role="menuitem" onClick={() => (setTopMenu(null), props.onLog())}>
                <Icon name="paper" />
                오류 기록 열기
              </button>
              <button role="menuitem" onClick={() => (setTopMenu(null), props.onDiagnostics())}>
                <Icon name="paper" />
                진단 정보
              </button>
              <button role="menuitem" onClick={() => (setTopMenu(null), props.onLicenses())}>
                <Icon name="paper" />
                오픈소스 라이선스
              </button>
              <button role="menuitem" onClick={() => (setTopMenu(null), setClearing(true))}>
                <Icon name="close" />
                이전 버전 모두 지우기
              </button>
              <hr />
              <p className="menu-title">화면 밝기</p>
              {(Object.keys(THEMES) as Theme[]).map((theme) => (
                <button key={theme} role="menuitemradio" aria-checked={theme === savedTheme()} onClick={() => (setTopMenu(null), setTheme(theme))}>
                  <Icon name="check" />
                  {THEMES[theme]}
                </button>
              ))}
              <hr />
              <p className="menu-title">화면 크기 {Math.round(savedZoom() * 100)}%</p>
              <div className="menu-zoom">
                <button role="menuitem" onClick={() => props.onZoom("zoomOut")}>
                  작게
                </button>
                <button role="menuitem" onClick={() => props.onZoom("zoomReset")}>
                  원래대로
                </button>
                <button role="menuitem" onClick={() => props.onZoom("zoomIn")}>
                  크게
                </button>
              </div>
            </>
          ) : (
            <>
              {KINDS.map((kind) => (
                <button key={kind} role="menuitem" onClick={() => (setTopMenu(null), onNewItem({ kind, folder }))}>
                  <Icon name={kind} className={`kind-${kind}`} />
                  {KIND_LABEL[kind]}
                </button>
              ))}
              <button role="menuitem" onClick={() => (setTopMenu(null), onNewItem({ kind: "folder", folder }))}>
                <Icon name="folder" />
                폴더
              </button>
              <hr />
              <button role="menuitem" onClick={() => (setTopMenu(null), void startImport())}>
                <Icon name="sql" />
                SQL 파일 가져오기
              </button>
            </>
          )}
        </Menu>
      )}

      {menu && (
        <Menu key={menu.moving ? "move" : "row"} at={menu.at} label={`${baseName(menu.path)} 메뉴`} onClose={() => setMenu(null)}>
          {menu.moving ? (
            <>
              <p className="menu-title">{baseName(menu.path)} 옮길 폴더</p>
              {folders
                .filter((f) => f !== folderOf(menu.path))
                .map((f) => (
                  <button key={f} role="menuitem" title={f || workspace.name} onClick={() => (setMenu(null), void moveTo(menu.path, f))}>
                    <Icon name="folder" />
                    <span>{f || workspace.name}</span>
                  </button>
                ))}
            </>
          ) : (
            <>
              {menu.isFolder ? (
                [...KINDS, "folder" as const].map((kind) => (
                  <button key={kind} role="menuitem" onClick={() => (setMenu(null), onNewItem({ kind, folder: menu.path }))}>
                    <Icon name={kind} className={`kind-${kind}`} />
                    {kind === "folder" ? "폴더" : KIND_LABEL[kind]} 만들기
                  </button>
                ))
              ) : (
                <>
                  <button role="menuitem" onClick={() => (setMenu(null), startRename(menu.path))}>
                    이름 바꾸기
                    <kbd>{KEYS.rename}</kbd>
                  </button>
                  {folders.length > 1 && (
                    <button role="menuitem" onClick={() => setMenu({ ...menu, moving: true })}>
                      다른 폴더로 옮기기
                    </button>
                  )}
                  <button role="menuitem" onClick={() => (setMenu(null), setVersionsOf(menu.path))}>
                    이전 버전
                  </button>
                </>
              )}
              <hr />
              <button role="menuitem" className="danger" onClick={() => (setMenu(null), void askTrash(menu))}>
                휴지통으로 보내기
                <kbd>{KEYS.trash}</kbd>
              </button>
            </>
          )}
        </Menu>
      )}

      {showKeys && <ShortcutsDialog onClose={() => (flushSync(() => setShowKeys(false)), workspaceButton.current?.focus())} />}
      {showMcp && <McpDialog onClose={() => (flushSync(() => setShowMcp(false)), workspaceButton.current?.focus())} />}

      {clearing && (
        <Modal role="alertdialog" labelledBy="clear-title" onClose={closeClearing}>
          <h2 id="clear-title">이전 버전을 모두 지울까요?</h2>
          <p>모든 작업 폴더에서 남긴 이전 버전을 지웁니다. 문서는 그대로입니다. 되돌릴 수 없습니다.</p>
          <div className="modal-actions">
            <button autoFocus onClick={closeClearing}>
              취소
            </button>
            <button className="danger" onClick={() => (closeClearing(), props.onClearVersions())}>
              모두 지우기
            </button>
          </div>
        </Modal>
      )}

      {versionsOf !== null && (
        <VersionsDialog
          path={versionsOf}
          onCopy={(at) => (setVersionsOf(null), props.onCopyVersion(versionsOf, at))}
          onRestore={(at) => (closeVersions(), props.onRestoreVersion(versionsOf, at))}
          onClose={closeVersions}
        />
      )}

      {confirm && (
        <Modal role="alertdialog" labelledBy="trash-title" onClose={cancelTrash}>
          <h2 id="trash-title">휴지통으로 보낼까요?</h2>
          <p className="modal-path">{confirm.path}</p>
          <p>{confirm.detail}</p>
          <div className="modal-actions">
            <button autoFocus onClick={cancelTrash}>
              취소
            </button>
            <button
              className="danger"
              onClick={() => {
                setConfirm(null);
                void trash(confirm);
              }}
            >
              휴지통으로 보내기
            </button>
          </div>
        </Modal>
      )}
    </aside>
  );
}
