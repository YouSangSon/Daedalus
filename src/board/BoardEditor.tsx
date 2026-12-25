// 화이트보드 탭: Excalidraw 편집기와 자동 저장, PNG·SVG 내보내기, 라이브러리 (DESIGN 10).
import "@excalidraw/excalidraw/index.css";
import {
  CaptureUpdateAction,
  Excalidraw,
  MainMenu,
  exportScene,
  hashElementsVersion,
  isElementLink,
  isInvisiblySmallElement,
  restoreAppState,
  restoreElements,
  serializeAsJSON,
  useHandleLibrary,
} from "@excalidraw/excalidraw";
import type { LibraryPersistenceAdapter } from "@excalidraw/excalidraw/data/library";
import type { ImportedDataState } from "@excalidraw/excalidraw/data/types";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { AppState, BinaryFiles, ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, type Listing } from "../api";
import { docList } from "../app/docList";
import { REMOTE_IMAGES_REMOVED, withoutRemoteImages } from "../app/exportSvg";
import { DocNotOpen, DocProblem } from "../app/DocStatus";
import { Icon } from "../app/icons";
import { Menu, menuAt, type MenuAt } from "../app/Menu";
import { useDark } from "../app/useDark";
import { keepNow, useDocument, type DocController } from "../app/useDocument";
import { linkOf } from "../bridge/boardSync";
import { parseBoard, savedState } from "./boardFile";
import { planBoardSync, repointScene } from "./syncBoard";

type Scene = Pick<ImportedDataState, "elements" | "appState" | "files" | "scrollToContent">;

type Props = { path: string; active: boolean; onCreateBoard: (name: string, text: string) => Promise<boolean> };

export function BoardEditor({ path, active, onCreateBoard }: Props) {
  const { state, doc } = useDocument(path);
  const text = state.status === "open" ? state.initial : undefined;
  const loaded = useMemo(() => (text === undefined ? null : loadBoard(text)), [text]);
  // Excalidraw는 여러 개가 떠 있으면 확인 대화상자·키 입력을 함께 받아 보이지 않는 보드까지 바꾼다.
  // 그래서 보이는 탭에서만 띄우고, 탭을 떠날 때의 장면과 화면 위치를 여기 두었다가 돌아오면 넘긴다.
  const last = useRef<{ revision: number; scene: Scene } | null>(null);
  if (state.status !== "open") return <DocNotOpen state={state} doc={doc} />;
  const { revision } = state;
  return (
    <div className="pane">
      <DocProblem state={state} doc={doc} />
      {typeof loaded === "string" ? (
        // 보드는 다시 만들 수 없으니 읽지 못한 파일은 덮어쓰지 않는다. 앱 밖에서 고치고 돌아오면 다시 읽는다.
        <p className="pane-message error">{loaded}</p>
      ) : loaded && loaded.lost.length > 0 ? (
        <p className="pane-message error">
          이 앱이 읽지 못하는 요소가 {loaded.lost.length}개 있습니다({[...new Set(loaded.lost)].join(", ")}). 저장하면 그 요소가 사라지므로 원본은 열지 않습니다.{" "}
          <button onClick={() => void onCreateBoard(`${path.replace(/\.excalidraw$/, "")} 사본`, serializeAsJSON(loaded.scene.elements!, loaded.scene.appState!, loaded.scene.files!, "local"))}>
            그 요소를 빼고 사본으로 열기
          </button>
        </p>
      ) : (
        active && (
          <Board
            key={revision}
            initial={last.current?.revision === revision ? last.current.scene : { ...loaded?.scene, scrollToContent: true }}
            onScene={(scene) => (last.current = { revision, scene })}
            doc={doc}
            name={path.split("/").pop()!.replace(/\.excalidraw$/, "")}
          />
        )
      )}
    </div>
  );
}

// 파일 내용 → 편집기 장면과 거기서 빠진 요소의 종류. 읽을 수 없는 파일이면 안내 문구를 돌려준다.
function loadBoard(text: string | null): { scene: Scene; lost: string[] } | string {
  const data = parseBoard(text);
  const retry = "파일을 고치고 앱으로 돌아오면 다시 읽습니다.";
  if (data === null) return `화이트보드 파일을 읽을 수 없습니다(JSON 오류이거나, Excalidraw 파일이 아니거나, 이 앱보다 새 형식). ${retry}`;
  // 다른 도구가 만든 파일에는 id나 선의 점이 빠져 있기도 하다. Excalidraw도 id를 새로 주고 너비·높이로 점을 채우지만,
  // 점이 모자란 선은 채운 뒤에 지운다. 잃지 않게 먼저 채운다
  const elements = (data.elements ?? []).map((e) => {
    if (!e) return e;
    const line = e as { type: string; points?: unknown; width?: number; height?: number };
    const short = (line.type === "arrow" || line.type === "line") && !(Array.isArray(line.points) && line.points.length > 1);
    return { ...e, id: e.id || crypto.randomUUID(), ...(short && { points: [[0, 0], [line.width ?? 0, line.height ?? 0]] }) } as typeof e;
  });
  let scene: Scene;
  let restored: readonly ExcalidrawElement[];
  try {
    // 보이지 않는 요소(빈 글자, 크기 0인 도형 등)는 편집기처럼 삭제 표시하고, 삭제된 요소는 편집기에 넘기지 않는다.
    // 편집기는 띄울 때마다 크기 0인 요소의 버전을 올리므로, 넘기면 열기만 해도 저장된다.
    restored = restoreElements(elements, null, { repairBindings: true, deleteInvisibleElements: true });
    scene = { elements: restored.filter((e) => !e.isDeleted), appState: restoreAppState(savedState(data.appState), null), files: data.files ?? {} };
  } catch (e) {
    return `화이트보드 파일의 요소를 읽을 수 없습니다(${e instanceof Error ? e.message : String(e)}). ${retry}`;
  }
  // restoreElements는 이 버전이 모르는 요소를 버리고, 75,000px 넘는 선처럼 다루지 못하는 요소는 삭제 표시한다.
  // 그대로 열면 다음 저장에서 사라지므로 열지 않는다. 빈 글자와 크기 0인 요소, 저장된 선택 영역은
  // Excalidraw가 원래 지우는 것이라 세지 않는다.
  // shortcut: id가 겹치는 요소 중 뒤의 것이 버려지면 놓친다. 그런 파일을 만나면 id별 개수로 비교한다.
  const byId = new Map(restored.map((e) => [e.id, e]));
  const lost = elements.filter((e) => {
    if (!e || e.isDeleted) return false;
    const r = byId.get(e.id);
    if (!r) return e.type as string !== "selection";
    return r.isDeleted && (r.type === "text" ? r.text !== "" : !isInvisiblySmallElement(r));
  });
  return { scene, lost: lost.map((e) => String(e?.type)) };
}

// 파일에 저장되는 것만 본다. 선택·확대·스크롤만 바뀐 onChange는 저장하지 않는다.
// 저장되는 appState는 serializeAsJSON("local")이 남기는 배경색, 격자 설정, 다중 선택 잠금뿐이다.
// 다중 선택 잠금은 요소의 locked·groupIds도 함께 바꾸므로 요소 해시로 잡힌다.
const sceneKey = (elements: readonly ExcalidrawElement[], appState: Partial<AppState>, files: BinaryFiles) =>
  [hashElementsVersion(elements), appState.viewBackgroundColor, appState.gridSize, appState.gridStep, appState.gridModeEnabled, Object.keys(files).length].join("|");

// 라이브러리는 문서가 아니라 앱 전체의 것이다(DESIGN 4.3). 보드를 띄울 때마다 load로 읽고, 바뀌면 save한다.
// shortcut: localStorage는 WebKit에서 출처당 약 5MB라 큰 라이브러리를 여럿 넣으면 저장이 실패한다. 그만큼 쓰게 되면 Rust 쪽 앱 데이터 파일로 옮긴다.
const LIBRARY_KEY = "daedalus.excalidraw.library";
const libraryAdapter: LibraryPersistenceAdapter = {
  load: () => {
    const raw = localStorage.getItem(LIBRARY_KEY);
    return raw === null ? null : { libraryItems: JSON.parse(raw) };
  },
  save: ({ libraryItems }) => localStorage.setItem(LIBRARY_KEY, JSON.stringify(libraryItems)),
};

type BoardProps = { initial: Scene; onScene: (scene: Scene) => void; doc: DocController; name: string };

function Board({ initial, onScene, doc, name }: BoardProps) {
  const dark = useDark();
  const [board, setBoard] = useState<ExcalidrawImperativeAPI | null>(null);
  const savedKey = useRef(sceneKey(initial.elements ?? [], initial.appState ?? {}, initial.files ?? {}));
  useHandleLibrary({ excalidrawAPI: board, adapter: libraryAdapter });
  const [linked, setLinked] = useState(false); // ERD에서 복사한 요소가 있다. 파일의 장면은 API보다 늦게 들어오므로 onChange가 정한다

  const onChange = useCallback(
    (elements: readonly ExcalidrawElement[], appState: AppState, files: BinaryFiles) => {
      const { viewBackgroundColor, gridSize, gridStep, gridModeEnabled, lockedMultiSelections, scrollX, scrollY, zoom } = appState;
      // 삭제된 요소는 탭에 돌아올 때도 넘기지 않는다(loadBoard와 같은 이유)
      const live = elements.filter((e) => !e.isDeleted);
      setLinked(live.some((e) => linkOf(e)));
      onScene({ elements: live, files, appState: { viewBackgroundColor, gridSize, gridStep, gridModeEnabled, lockedMultiSelections, scrollX, scrollY, zoom } });
      const key = sceneKey(elements, appState, files);
      if (key === savedKey.current) return;
      savedKey.current = key;
      // 그리는 동안 onChange가 계속 오므로 직렬화는 저장하는 순간에 한 번만 한다.
      // 이 Excalidraw는 삭제한 요소도 isDeleted로 파일에 남긴다. 지운 내용이 파일에 남지 않게 0.18.1처럼 뺀다
      doc.schedule(() => serializeAsJSON(live, appState, files, "local"));
    },
    [doc, onScene],
  );

  const [exporting, setExporting] = useState(false);
  const [exportMenu, setExportMenu] = useState<MenuAt | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  async function exportImage(kind: "png" | "svg") {
    if (!board) return;
    setExporting(true);
    setNote(null);
    try {
      const elements = board.getSceneElements();
      if (elements.length === 0) throw new Error("보드가 비어 있습니다");
      // 밝은 테마, 배경은 보드의 배경색이 기본값이다
      const data = { elements, appState: board.getAppState(), files: board.getFiles() };
      let bytes: Uint8Array;
      let removed = 0;
      if (kind === "png") bytes = new Uint8Array(await (await exportScene({ type: "png", data })).arrayBuffer());
      else {
        // outerHTML은 줄바꿈 없는 공백을 XML에 없는 &nbsp;로 써서 파일이 읽히지 않는다. Excalidraw의 serializeSvg와 같은 처리다
        const local = withoutRemoteImages((await exportScene({ type: "svg", data })).outerHTML.replace(/&nbsp;/g, "\u00a0"));
        removed = local.removed;
        bytes = new TextEncoder().encode(local.svg);
      }
      const saved = await api.exportFile(bytes, `${name}.${kind}`);
      if (saved) setNote({ ok: true, text: `저장했습니다: ${saved}${removed ? `. ${REMOTE_IMAGES_REMOVED}` : ""}` });
    } catch (e) {
      setNote({ ok: false, text: `내보내지 못했습니다: ${e instanceof Error ? e.message : String(e)}` });
    } finally {
      setExporting(false);
    }
  }

  // ERD에서 갱신 (DESIGN 26.3). 보드를 보여 줄 때와 창이 포커스를 받을 때 미리 계산해, 바뀔 것이 있으면 버튼에 점을 붙인다.
  const [outdated, setOutdated] = useState(false);
  const [missing, setMissing] = useState<{ source: string; choices: string[] } | null>(null); // 원본 .dbml을 찾지 못함
  const [confirmRemove, setConfirmRemove] = useState<number | null>(null); // 지울 요소 개수. 확인을 기다린다
  const [syncing, setSyncing] = useState(false);

  const showMissing = useCallback(async (source: string) => {
    const erds = (listing: Listing) => listing.docs.filter((d) => d.kind === "erd").map((d) => d.path);
    const { complete, listing } = docList.getState();
    setNote(null);
    setMissing({ source, choices: erds(listing) });
    if (complete) return;
    // 큰 폴더는 목록이 늦게 끝난다. 안내부터 보이고 고를 것은 다 읽은 뒤 채운다
    const all = await docList.full().catch(() => null);
    if (all) setMissing((now) => (now?.source === source ? { source, choices: erds(all) } : now));
  }, []);

  const check = useCallback(async () => {
    const scene = board?.getSceneElements();
    if (!scene?.some((e) => linkOf(e))) return;
    const plan = await planBoardSync(scene);
    if (plan.status === "missing") return showMissing(plan.source);
    setMissing(null);
    setOutdated(plan.status === "ready" && plan.report.added + plan.report.removed + plan.report.changed > 0);
  }, [board, showMissing]);

  useEffect(() => {
    void check();
    const focusing = getCurrentWindow().onFocusChanged(({ payload: focused }) => focused && void check());
    return () => void focusing.then((u) => u());
  }, [check, linked]);

  async function syncFromErd(confirmed: number | null) {
    if (!board) return;
    setSyncing(true);
    setNote(null);
    setConfirmRemove(null);
    try {
      const scene = board.getSceneElements();
      const before = hashElementsVersion(scene);
      const plan = await planBoardSync(scene);
      if (plan.status === "missing") return void showMissing(plan.source); // 목록이 늦어도 버튼을 붙잡지 않는다
      if (plan.status === "failed") return setNote({ ok: false, text: plan.message });
      const { added, removed, changed } = plan.report;
      setOutdated(false);
      if (added + removed + changed === 0) return setNote({ ok: true, text: "이미 ERD와 같습니다." });
      // 실행 취소 기록은 탭을 오가면 사라지므로 실행 취소만 믿지 않고 먼저 묻는다. 확인한 뒤 지울 개수가 바뀌었으면 다시 묻는다
      if (removed > 0 && removed !== confirmed) return setConfirmRemove(removed);
      await keepNow(doc); // 실행 취소 기록이 사라진 뒤에도 갱신하기 전으로 돌아갈 수 있게 한다 (DESIGN 43.2)
      // 계획하는 동안 사람이 보드를 고쳤으면 그 고침을 덮지 않는다
      if (hashElementsVersion(board.getSceneElements()) !== before) return setNote({ ok: false, text: "계산하는 동안 보드가 바뀌었습니다. 다시 눌러 주세요." });
      // 한 번에 넣어 실행 취소 한 번에 갱신 전체가 되돌아간다. 저장은 자동 저장이 한다
      board.updateScene({ elements: plan.elements, captureUpdate: CaptureUpdateAction.IMMEDIATELY });
      const placed = added > 0 ? " 새 요소는 보드 아래에 놓았습니다(그룹 바탕 크기는 다시 맞추지 않습니다)." : "";
      setNote({ ok: true, text: `ERD에서 갱신했습니다: 요소 ${added}개 추가, ${removed}개 삭제, ${changed}개 바뀜.${placed}` });
    } catch (e) {
      setNote({ ok: false, text: `갱신하지 못했습니다: ${e instanceof Error ? e.message : String(e)}` });
    } finally {
      setSyncing(false);
    }
  }

  function repoint(to: string) {
    if (!board || !missing) return;
    const next = repointScene(board.getSceneElements(), missing.source, to);
    if (next) board.updateScene({ elements: next, captureUpdate: CaptureUpdateAction.IMMEDIATELY });
    setMissing(null);
    void check();
  }

  return (
    <div className="board-editor">
      <div className="erd-toolbar">
        {linked &&
          (missing ? (
            <span className="board-sync">
              <span className="error">원본 ERD를 찾을 수 없습니다: {missing.source}</span>
              <select value="" onChange={(e) => e.target.value && repoint(e.target.value)} aria-label="원본 ERD 다시 고르기">
                <option value="">다시 고르기…</option>
                {missing.choices.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </span>
          ) : confirmRemove !== null ? (
            <span className="board-sync">
              <span>ERD에서 사라진 요소 {confirmRemove}개를 보드에서 지웁니다.</span>
              <button onClick={() => void syncFromErd(confirmRemove)} disabled={syncing}>
                지우고 갱신
              </button>
              <button onClick={() => setConfirmRemove(null)}>취소</button>
            </span>
          ) : (
            <button className="tool" onClick={() => void syncFromErd(null)} disabled={!board || syncing}>
              ERD에서 갱신
              {outdated && <span className="board-sync-dot" title="ERD가 바뀌었습니다" />}
            </button>
          ))}
        <button className="tool export" aria-haspopup="menu" aria-expanded={exportMenu !== null} onClick={(e) => setExportMenu(menuAt(e.currentTarget))}>
          <Icon name="export" />
          내보내기
          <Icon name="down" />
        </button>
      </div>
      {exportMenu && (
        <Menu at={exportMenu} align="right" label="내보내기" onClose={() => setExportMenu(null)}>
          {(["png", "svg"] as const).map((kind) => (
            <button key={kind} role="menuitem" onClick={() => (setExportMenu(null), void exportImage(kind))} disabled={!board || exporting}>
              <Icon name="image" />
              {kind.toUpperCase()} 그림
            </button>
          ))}
        </Menu>
      )}
      {note && (
        <p className={note.ok ? "erd-note" : "erd-note error"} role="status">
          {note.text}
        </p>
      )}
      <div
        className="board-canvas"
        // 끌어 놓은 보드 파일은 Excalidraw가 지금 보드를 말없이 갈아 끼운다. Shift를 누른 것처럼 넘기면 놓은 자리에 더한다
        onDropCapture={(e) => Object.defineProperty(e.nativeEvent, "shiftKey", { value: true })}
      >
        <Excalidraw
          initialData={initial}
          onExcalidrawAPI={setBoard}
          onChange={onChange}
          onLinkOpen={(element, event) => {
            // 앱 안에서 페이지를 옮기면 탭과 저장하지 않은 내용이 사라진다. 외부 사이트는 어차피 열 수 없다.
            event.preventDefault();
            if (isElementLink(element.link!)) board?.setViewport({ target: element.link! });
            else setNote({ ok: false, text: `링크는 앱 안에서 열지 않습니다: ${element.link}` });
          }}
          name={name}
          langCode="ko-KR"
          theme={dark ? "dark" : "light"}
          UIOptions={{ canvasActions: { loadScene: false, saveToActiveFile: false, export: false, saveAsImage: false } }}
        >
          {/* 기본 메뉴의 소셜 링크·협업 항목은 오프라인 앱에서 쓸 수 없어 뺀다. */}
          <MainMenu>
            <MainMenu.DefaultItems.SearchMenu />
            <MainMenu.DefaultItems.Help />
            <MainMenu.DefaultItems.ClearCanvas />
            <MainMenu.Separator />
            <MainMenu.DefaultItems.ChangeCanvasBackground />
          </MainMenu>
        </Excalidraw>
      </div>
    </div>
  );
}
