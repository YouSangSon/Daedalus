// 다이어그램: 위치 파일의 주인. 드래그·화면 이동·자동 정렬·메모 크기를 위치 파일로 저장한다 (DESIGN 4.3·8.4·26.2).
// 내보내기(SQL·PNG·SVG) 도구막대와 보기(DiagramView) 선택도 여기 있다. 이미지는 지금 그려진 노드로 만든다 (DESIGN 9).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Background, ConnectionMode, Controls, Panel, ReactFlow, ReactFlowProvider,
  useNodesInitialized, useNodesState, useReactFlow, type NodeChangeset, type Viewport,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import type { ExcalidrawElementSkeleton } from "@excalidraw/excalidraw/element/transform";
import { api } from "../api";
import { Icon } from "../app/icons";
import { Menu, menuAt, type MenuAt } from "../app/Menu";
import { erdCommandOf, KEYS } from "../app/shortcuts";
import { boxOf, erdToBoard } from "../bridge/erdToBoard";
import { layoutInWorker } from "./elkWorker";
import { renderErdImage, SQL_DIALECTS, type SqlDialect } from "./exportErd";
import { FindDialog } from "./FindDialog";
import type { ErdHit } from "./findInErd";
import {
  groupNodes, keepUnchanged, noteNodeId, positionUpdates, sameEdge, sameNode, toFlow,
  type ErdFlowNode, type PlacedFlowNode, type RefFlowEdge, type TableFlowNode,
} from "./flow";
import { GroupNode } from "./GroupNode";
import { autoLayout, carryRenamed, estimateSize, own, placeNewNotes, placeNewTables, renamedTable, serializeLayout, type LayoutFile, type Rect } from "./layout";
import { NO_HISTORY, record, renameTable, travel, type History } from "./layoutHistory";
import type { ErdModel, TableId } from "./model";
import { NOTE_MIN, NoteNode, NoteResizeEnd } from "./NoteNode";
import { RefEdge } from "./RefEdge";
import { TableNode } from "./TableNode";

const nodeTypes = { table: TableNode, stickyNote: NoteNode, tableGroup: GroupNode };
const edgeTypes = { ref: RefEdge };
// React Flow 13은 숫자 padding을 픽셀로 읽는다(0.15는 0px). 단위를 붙여 쓴다.
const FIT = { padding: "40px" as const, maxZoom: 1.25 }; // 테이블이 한두 개일 때 지나치게 커지지 않게

const DIRECTIONS = { up: "위로", down: "아래로", left: "왼쪽으로", right: "오른쪽으로" };
const ARIA = {
  "node.a11yDescription.default": "Enter로 고르고, 고른 뒤 방향키로 옮깁니다. Esc를 누르면 고르기를 취소합니다.",
  "node.a11yDescription.keyboardDisabled": "Enter로 고릅니다. Esc를 누르면 고르기를 취소합니다.",
  "node.a11yDescription.ariaLiveMessage": ({ direction, x, y }: { direction: string; x: number; y: number }) =>
    `${DIRECTIONS[direction as keyof typeof DIRECTIONS] ?? direction} 옮겼습니다. 가로 ${Math.round(x)}, 세로 ${Math.round(y)}`,
  "edge.a11yDescription.default": "Enter로 고릅니다. Esc를 누르면 고르기를 취소합니다.",
  "controls.ariaLabel": "그림 보기",
  "controls.zoomIn.ariaLabel": "확대",
  "controls.zoomOut.ariaLabel": "축소",
  "controls.fitView.ariaLabel": "전체 보기",
};
const STEP = 20; // 단추를 한 번 누를 때 옮기는 거리. ⇧+방향키와 같다
const MOVES = [["left", -STEP, 0], ["up", 0, -STEP], ["down", 0, STEP], ["right", STEP, 0]] as const;
const SIZES = [["메모 좁게", "가로 −", -STEP, 0], ["메모 넓게", "가로 +", STEP, 0], ["메모 낮게", "세로 −", 0, -STEP], ["메모 높게", "세로 +", 0, STEP]] as const;

interface Props {
  model: ErdModel; // 마지막으로 파싱에 성공한 모델
  ready: boolean; // 텍스트를 한 번은 파싱했다
  outdated: boolean; // 디스크에서 텍스트를 다시 읽었고 model은 그 전 것이다. 이때 자리를 정하면 새 위치 파일에 옛 테이블이 들어간다
  stale: boolean; // 텍스트에 오류가 있어 model이 텍스트보다 오래됐다
  initialLayout: LayoutFile; // 마운트할 때만 읽는다. 위치 파일을 다시 읽으면 부모가 key를 바꾼다
  onLayoutChange: (text: string) => void;
  name: string; // 내보낼 파일 이름의 기본값(확장자 제외)
  source: string; // 이 ERD의 작업 폴더 기준 경로. 화이트보드로 복사한 요소의 연결 표시에 쓴다
  exportSql: (dialect: SqlDialect) => Promise<string | null>; // 저장한 경로, 취소하면 null
  onMigrate: (() => void) | null; // null: 본문을 아직 디스크에서 읽지 못했다. 빈 텍스트를 '지금'으로 쓰면 모든 표를 지우는 SQL이 나온다
  copyToBoard: (skeleton: ExcalidrawElementSkeleton[]) => Promise<null>;
  view: string | null; // 고른 보기 이름. 탭 메모리에만 둔다(위치 파일을 다시 읽어 새로 마운트돼도 남게 부모가 가진다)
  onViewChange: (name: string | null) => void;
}

export function ErdDiagram(props: Props) {
  return (
    <ReactFlowProvider>
      <Diagram {...props} />
    </ReactFlowProvider>
  );
}

function Diagram({ model, ready, outdated, stale, initialLayout, onLayoutChange, name, source, exportSql, onMigrate, copyToBoard, view: viewName, onViewChange }: Props) {
  const flowApi = useReactFlow<ErdFlowNode, RefFlowEdge>();
  const view = model.views.find((v) => v.name === viewName) ?? null; // DBML에서 사라진 보기는 "전체"로 돌아간다
  const [layout, setLayout] = useState(initialLayout);
  const latest = useRef(layout); // 비동기 정렬이 끝났을 때 최신 배치 위에 더하기 위해 둔다
  const lastText = useRef(serializeLayout(initialLayout));
  // 배치 되돌리기 기록. 위치 파일을 앱 밖에서 바꿔 다시 읽으면 새로 마운트돼 비워진다. 옛 배치로 되돌리면 밖에서 바꾼 것을 덮는다.
  const [history, setHistory] = useState(NO_HISTORY);
  const latestHistory = useRef(history);
  const keepHistory = useCallback((next: History) => {
    latestHistory.current = next;
    setHistory(next);
  }, []);
  // 위치 파일을 다시 읽어 새로 마운트된 뒤에는 옛 인스턴스가 저장하지 않는다(늦게 끝난 정렬, 화면 이동 끝 이벤트).
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => void (alive.current = false);
  }, []);

  const update = useCallback(
    (next: LayoutFile) => {
      if (!alive.current) return;
      latest.current = next;
      setLayout(next);
      const text = serializeLayout(next);
      if (text === lastText.current) return; // 같은 내용을 다시 쓰지 않는다
      lastText.current = text;
      onLayoutChange(text);
    },
    [onLayoutChange],
  );
  /** 사용자가 옮긴 것. 되돌릴 수 있게 기억한다. 앱이 스스로 자리를 준 것은 update로 저장만 한다. */
  const commit = useCallback(
    (next: LayoutFile) => {
      keepHistory(record(latestHistory.current, latest.current, next, Date.now()));
      update(next);
    },
    [keepHistory, update],
  );

  // 그려진 노드는 실제 크기를, 아직 안 그려진 노드는 추정 크기를 쓴다.
  const sizesOf = useCallback(
    (m: ErdModel) =>
      Object.fromEntries(
        m.tables.map((t) => {
          const measured = flowApi.getNode(t.id)?.measured;
          return [t.id, measured?.width && measured.height ? { width: measured.width, height: measured.height } : estimateSize(t)];
        }),
      ),
    [flowApi],
  );

  // 위치가 없는 테이블·메모에 자리를 준다. 테이블이 하나도 놓이지 않았으면 전체를 정렬하고, 일부만 없으면 아래에 줄지어 놓는다.
  const lastModel = useRef(model);
  useEffect(() => {
    if (outdated) return;
    const prev = lastModel.current;
    lastModel.current = model;
    const carried = carryRenamed(prev, model, latest.current.tables);
    if (carried !== latest.current.tables) {
      const { from, to } = renamedTable(prev, model)!;
      keepHistory(renameTable(latestHistory.current, from, to));
      update({ ...latest.current, tables: carried });
    }
    const current = latest.current;
    if (model.tables.length > 0 && !model.tables.some((t) => current.tables[t.id])) {
      let cancelled = false; // 메모는 정렬이 끝나 이 효과가 다시 돌 때 놓는다
      const place = (positions: LayoutFile["tables"]) => !cancelled && update({ ...latest.current, tables: { ...latest.current.tables, ...positions } });
      // 정렬하지 못해도 그림은 보여야 한다. 그때는 줄지어 놓는다
      autoLayout(model, sizesOf(model), layoutInWorker).then(place, () => place(placeNewTables(model, {}, sizesOf(model), [])));
      return () => void (cancelled = true);
    }
    const sizes = sizesOf(model);
    const noteRects = model.notes.flatMap((n) => own(current.notes, n.name) ?? []);
    const tables = placeNewTables(model, current.tables, sizes, noteRects);
    const notes = placeNewNotes(model, current.notes, model.tables.flatMap((t) => (tables[t.id] ? [{ ...tables[t.id], ...sizes[t.id] }] : [])));
    if (tables !== current.tables || notes !== current.notes) update({ ...current, tables, notes });
  }, [model, outdated, layout.tables, layout.notes, sizesOf, update, keepHistory]); // 되돌리기로 위치가 빠진 테이블도 다시 놓는다

  const flow = useMemo(() => toFlow(model, { tables: layout.tables, notes: layout.notes }, view), [model, layout.tables, layout.notes, view]);
  const [nodes, setNodes, onNodesChange] = useNodesState<PlacedFlowNode>([]);
  const [edges, setEdges] = useState<RefFlowEdge[]>([]);
  useEffect(() => {
    // 바뀐 노드만 새 객체로 넘긴다. 바뀐 노드도 선택과 잰 크기는 유지한다. 드래그를 끝낸 노드가 바로 선택 해제되지 않게,
    // 그룹 상자가 표를 다시 잴 때까지 추정 크기로 줄었다 늘지 않게.
    setNodes((prev) => {
      const old = new Map(prev.map((n) => [n.id, n]));
      return keepUnchanged(prev, flow.nodes, sameNode).map((n) => {
        const p = old.get(n.id);
        return p && p !== n ? ({ ...n, selected: p.selected, measured: p.measured } as PlacedFlowNode) : n;
      });
    });
    setEdges((prev) => keepUnchanged(prev, flow.edges, sameEdge));
  }, [flow, setNodes]);

  // 그룹 상자는 지금 그려진 표(끄는 중인 위치 포함)에서 매번 계산한다.
  const tableNodes = useMemo(() => nodes.filter((n): n is TableFlowNode => n.type === "table"), [nodes]);
  const groups = useMemo(() => groupNodes(model.groups, tableNodes), [model.groups, tableNodes]);
  const allNodes = useMemo<ErdFlowNode[]>(() => [...groups, ...nodes], [groups, nodes]);

  // 마우스를 올린 표의 관계선을 진하게 그린다. 선택으로 하면 내보낸 그림에도 남는다
  const [hovered, setHovered] = useState<string | null>(null);
  const shownEdges = useMemo(
    () => (hovered === null ? edges : edges.map((e) => (e.source === hovered || e.target === hovered ? { ...e, className: "near" } : e))),
    [edges, hovered],
  );

  // 저장된 화면 위치가 없으면, 노드를 처음 다 그렸을 때 전체가 보이게 맞춘다.
  const initialized = useNodesInitialized();
  const fitted = useRef(Boolean(layout.viewport));
  useEffect(() => {
    if (outdated || !initialized || fitted.current) return;
    fitted.current = true;
    void flowApi.fitView(FIT);
  }, [outdated, initialized, flowApi]);

  // 위치 변경을 노드 종류로 나눠 저장한다(positionUpdates). 메모 크기는 크기 조정이 끝날 때 한 번에 저장한다(saveNoteBox).
  const onChange = useCallback(
    (changes: NodeChangeset<ErdFlowNode>) => {
      onNodesChange(changes as unknown as NodeChangeset<PlacedFlowNode>); // 그룹 상자의 변경은 상태에 없는 노드라 무시된다
      const saved = latest.current;
      const { live, tables, notes } = positionUpdates(changes.getByType("position"), model, saved, tableNodes);
      if (live) setNodes((prev) => prev.map((n) => (live[n.id] ? { ...n, position: live[n.id] } : n)));
      if (tables || notes) commit({ ...saved, tables: tables ?? saved.tables, notes: notes ?? saved.notes });
    },
    [onNodesChange, setNodes, model, tableNodes, commit],
  );
  const saveNoteBox = useCallback((note: string, box: Rect) => commit({ ...latest.current, notes: { ...latest.current.notes, [note]: box } }), [commit]);
  const root = useRef<HTMLDivElement>(null);
  const showZoom = (zoom: number) => root.current?.style.setProperty("--zoom", String(zoom)); // 작게 보아도 고른 표시가 같은 굵기로 보이게
  useEffect(() => showZoom(flowApi.getZoom()), [flowApi]);
  const jumping = useRef(false); // 찾아서 옮긴 화면은 저장하지 않는다. 보기만 했는데 위치 파일이 바뀌면 Git에 남는다
  const onMoveEnd = useCallback(
    (_: unknown, viewport: Viewport) => {
      showZoom(viewport.zoom);
      if (!jumping.current) update({ ...latest.current, viewport });
    },
    [update],
  );

  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [arranging, setArranging] = useState(false);
  async function arrange() {
    setArranging(true);
    setNote(null);
    try {
      const positions = await autoLayout(model, sizesOf(model), layoutInWorker);
      commit({ ...latest.current, tables: positions }); // 텍스트에서 사라진 테이블의 위치는 이때 정리된다
      requestAnimationFrame(() => void flowApi.fitView({ ...FIT, duration: 200 }));
    } catch (e) {
      setNote({ ok: false, text: `정렬하지 못했습니다. 테이블은 그대로 있습니다. 다시 눌러 보세요. (${e instanceof Error ? e.message : String(e)})` });
    } finally {
      setArranging(false);
    }
  }

  const select = useCallback((ids: string[]) => {
    const wanted = new Set(ids);
    setNodes((prev) => prev.map((n) => (Boolean(n.selected) === wanted.has(n.id) ? n : { ...n, selected: wanted.has(n.id) })));
  }, [setNodes]);
  const [finding, setFinding] = useState(false);
  function goTo(hit: ErdHit) {
    setFinding(false);
    const ids = hit.tables.filter((id) => flowApi.getNode(id));
    if (ids.length === 0) return setNote({ ok: true, text: `${hit.label}은(는) 지금 보기에 없습니다. 보기를 "전체"로 바꾸면 보입니다.` });
    setNote(null);
    select(ids);
    jumping.current = true;
    void flowApi.fitView({ padding: "40px", maxZoom: 1, nodes: ids.map((id) => ({ id })), duration: 200 }).finally(() => {
      setTimeout(() => (jumping.current = false)); // 화면 이동 끝 이벤트는 이 약속보다 한 박자 늦게 온다
      root.current?.querySelector<HTMLElement>(`.react-flow__node[data-id="${CSS.escape(ids[0])}"]`)?.focus({ preventScroll: true }); // 이어서 방향키로 옮길 수 있게
    });
  }

  // 끌지 않고 옮기는 단추. 고른 것이 있을 때만 나온다 (WCAG 2.2 2.5.7)
  const chosen = nodes.filter((n) => n.selected);
  const chosenNote = chosen.length === 1 && chosen[0].type === "stickyNote" ? chosen[0].data.note.name : null;
  function moveChosen(dx: number, dy: number) {
    const { tables, notes } = latest.current;
    const movedTables = { ...tables };
    const movedNotes = { ...notes };
    for (const n of chosen) {
      const box = n.type === "stickyNote" ? own(notes, n.data.note.name) : undefined;
      if (n.type === "stickyNote") box && (movedNotes[n.data.note.name] = { ...box, x: box.x + dx, y: box.y + dy });
      else if (tables[n.id]) movedTables[n.id] = { x: tables[n.id].x + dx, y: tables[n.id].y + dy };
    }
    commit({ ...latest.current, tables: movedTables, notes: movedNotes });
  }
  function resizeNote(name: string, dw: number, dh: number) {
    const box = own(latest.current.notes, name);
    if (box) saveNoteBox(name, { ...box, width: Math.max(NOTE_MIN.width, box.width + dw), height: Math.max(NOTE_MIN.height, box.height + dh) });
  }

  const goBack = useCallback(
    (way: "undo" | "redo") => {
      const done = travel(latestHistory.current, way, latest.current);
      if (!done) return;
      keepHistory(done.history);
      update({ ...latest.current, ...done.places });
      // 바뀐 것이 보이지 않으면 되돌아간 줄 모른다. 화면 밖이면 그쪽을 보여 주고, 지금 보기에 없으면 글로 알린다
      const moved = [...done.tables, ...done.notes.map(noteNodeId)].filter((id) => flowApi.getNode(id));
      setNote(moved.length > 0 ? null : { ok: true, text: `지금 그림에 없는 테이블의 배치를 ${way === "undo" ? "되돌렸습니다" : "다시 바꿨습니다"}.` });
      requestAnimationFrame(() => {
        const screen = root.current?.querySelector(".react-flow")?.getBoundingClientRect();
        if (!screen || moved.length === 0) return;
        const { x, y, zoom } = flowApi.getViewport();
        const seen = { x: -x / zoom, y: -y / zoom, width: screen.width / zoom, height: screen.height / zoom };
        if (!moved.some((id) => flowApi.isNodeIntersecting({ id }, seen))) void flowApi.fitView({ ...FIT, nodes: moved.map((id) => ({ id })), duration: 200 });
      });
    },
    [keepHistory, update, flowApi],
  );
  // 글 편집기와 입력 칸은 자기 글을 되돌린다. 그 밖에는 보이는 ERD의 배치를 되돌린다. 왼쪽 목록에서는 파일 작업을 되돌리려는 것일 수 있어 두고 본다.
  useEffect(() => {
    const listening = () =>
      !root.current!.closest("[hidden]") &&
      !document.querySelector(".modal-backdrop, .menu-backdrop") &&
      !document.activeElement?.closest(".cm-editor, input, .sidebar");
    const onKeyDown = (e: KeyboardEvent) => {
      const command = erdCommandOf(e);
      if (!command || e.defaultPrevented || !listening()) return;
      e.preventDefault(); // 두면 웹 화면이 마지막으로 고친 글을 되돌린다
      if (command === "findTable") setFinding(true);
      else goBack(command);
    };
    // Mac의 편집 메뉴를 마우스로 고르면 키 없이 이 이벤트만, 마지막으로 고친 편집기로 온다
    const onBeforeInput = (e: InputEvent) => {
      if (!e.inputType.startsWith("history") || !listening()) return;
      e.preventDefault();
      e.stopPropagation();
      goBack(e.inputType === "historyUndo" ? "undo" : "redo");
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("beforeinput", onBeforeInput, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("beforeinput", onBeforeInput, true);
    };
  }, [goBack]);

  const [dialect, setDialect] = useState<SqlDialect>("postgres");
  const [exporting, setExporting] = useState(false);
  const [exportMenu, setExportMenu] = useState<MenuAt | null>(null);

  async function runExport(task: () => Promise<string | null>, failure = "내보내지 못했습니다") {
    setExporting(true);
    setNote(null);
    try {
      const saved = await task();
      if (saved) setNote({ ok: true, text: `저장했습니다: ${saved}` });
    } catch (e) {
      setNote({ ok: false, text: `${failure}: ${e instanceof Error ? e.message : String(e)}` });
    } finally {
      setExporting(false);
    }
  }

  async function exportImage(kind: "png" | "svg") {
    // 탭마다 다이어그램이 있으므로 이 다이어그램 안에서 찾는다.
    const viewport = root.current?.querySelector<HTMLElement>(".react-flow__viewport");
    if (!viewport) throw new Error("다이어그램이 아직 그려지지 않았습니다");
    const bytes = await renderErdImage(viewport, flowApi.getNodesBounds(flowApi.getNodes()), kind);
    return api.exportFile(bytes, `${name}.${kind}`);
  }

  // 화면에 그려진 위치와 크기 그대로 옮긴다. 보기를 골랐으면 보이는 표·메모만 옮기고, 갱신도 그 보기로 한다(erdToBoard가 거른다).
  function boardSkeleton() {
    const sizes = sizesOf(model);
    const { tables, notes } = latest.current;
    const boxes = Object.fromEntries(model.tables.filter((t) => tables[t.id]).map((t) => [t.id, boxOf({ ...tables[t.id], ...sizes[t.id] })]));
    return erdToBoard(model, boxes, notes, { source, ...(view && { view: view.name }) });
  }

  function chooseView(name: string | null) {
    onViewChange(name);
    requestAnimationFrame(() => void flowApi.fitView({ ...FIT, duration: 200 })); // 고른 보기의 표가 화면 밖에 있을 수 있다
  }

  return (
    <div className="erd-diagram" ref={root} role="region" aria-label="ERD 그림. 같은 내용이 왼쪽 DBML 편집기에 글로 있습니다">
      <div className="erd-toolbar">
        <button className="tool" title="자동 정렬" aria-label="자동 정렬" onClick={() => void arrange()} disabled={arranging || outdated || model.tables.length === 0}>
          <Icon name="tidy" />
          <span>{arranging ? "정렬 중…" : "자동 정렬"}</span>
        </button>
        <button className="tool" title={`배치 되돌리기 (${KEYS.undo})`} aria-label="배치 되돌리기" onClick={() => goBack("undo")} disabled={history.past.length === 0}>
          <Icon name="undo" />
        </button>
        <button className="tool" title={`배치 다시 하기 (${KEYS.redo})`} aria-label="배치 다시 하기" onClick={() => goBack("redo")} disabled={history.future.length === 0}>
          <Icon name="undo" className="mirrored" />
        </button>
        <button className="tool" title={`테이블 찾기 (${KEYS.findTable})`} aria-label="테이블 찾기" onClick={() => setFinding(true)} disabled={model.tables.length === 0}>
          <Icon name="find" />
        </button>
        {model.views.length > 0 && (
          <select value={view?.name ?? ""} onChange={(e) => chooseView(e.target.value || null)} aria-label="보기">
            <option value="">전체</option>
            {model.views.map((v) => (
              <option key={v.name} value={v.name}>
                {v.name}
              </option>
            ))}
          </select>
        )}
        {stale ? (
          <span className="erd-stale" title={model.tables.length > 0 ? "오류가 있어 마지막으로 성공한 그림을 보여 줍니다" : undefined}>
            {model.tables.length > 0 ? "오류 전 그림" : "DBML 오류"}
          </span>
        ) : (
          <span className="erd-stats">
            테이블 {model.tables.length}개, 관계 {model.refs.length}개
          </span>
        )}
        <button
          className="tool"
          title="화이트보드로 복사"
          aria-label="화이트보드로 복사"
          onClick={() => void runExport(() => copyToBoard(boardSkeleton()), "화이트보드로 복사하지 못했습니다")}
          disabled={exporting || tableNodes.length === 0} // 보이는 테이블이 없으면 빈 보드만 생긴다
        >
          <Icon name="board" />
          <span>화이트보드로 복사</span>
        </button>
        <button
          className="tool"
          aria-label="마이그레이션"
          onClick={onMigrate ?? undefined}
          disabled={stale || !onMigrate}
          title={stale ? "DBML 오류를 고친 뒤 만들 수 있습니다" : !onMigrate ? "DBML 파일을 읽은 뒤 만들 수 있습니다" : "마이그레이션"}
        >
          <Icon name="migrate" />
          <span>마이그레이션</span>
        </button>
        <button className="tool export" aria-haspopup="dialog" aria-expanded={exportMenu !== null} onClick={(e) => setExportMenu(menuAt(e.currentTarget))}>
          <Icon name="export" />
          내보내기
          <Icon name="down" />
        </button>
      </div>
      {exportMenu && (
        <Menu at={exportMenu} align="right" role="dialog" label="내보내기" onClose={() => setExportMenu(null)}>
          <button
            onClick={() => (setExportMenu(null), void runExport(() => exportSql(dialect)))}
            disabled={exporting || stale || model.tables.length === 0}
            title={stale ? "DBML 오류를 고친 뒤 내보낼 수 있습니다" : undefined}
          >
            <Icon name="sql" />
            SQL 파일
          </button>
          <label>
            SQL 방언
            <select value={dialect} onChange={(e) => setDialect(e.target.value as SqlDialect)}>
              {SQL_DIALECTS.map((d) => (
                <option key={d.value} value={d.value}>
                  {d.label}
                </option>
              ))}
            </select>
          </label>
          <hr />
          {(["png", "svg"] as const).map((kind) => (
            <button key={kind} onClick={() => (setExportMenu(null), void runExport(() => exportImage(kind)))} disabled={exporting || flow.nodes.length === 0}>
              <Icon name="image" />
              {kind.toUpperCase()} 그림
            </button>
          ))}
        </Menu>
      )}
      {finding && <FindDialog model={model} shown={(id: TableId) => flowApi.getNode(id) !== undefined} onPick={goTo} onClose={() => setFinding(false)} />}
      {/* 알림 자리는 늘 있어야 화면 읽기 프로그램이 새 글을 읽는다 */}
      <div role="status">{note && <p className={note.ok ? "erd-note" : "erd-note error"}>{note.text}</p>}</div>
      <NoteResizeEnd value={saveNoteBox}>
      <ReactFlow
        nodes={allNodes}
        edges={shownEdges}
        ariaLabelConfig={ARIA}
        onNodeClick={(_, node) => node.type === "tableGroup" && select(node.data.group.tables)}
        onNodeMouseEnter={(_, node) => setHovered(node.id)}
        onNodeMouseLeave={() => setHovered(null)}
        onNodesChange={onChange}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onMoveEnd={onMoveEnd}
        defaultViewport={layout.viewport}
        connectionMode={ConnectionMode.Loose}
        nodesConnectable={false}
        deleteKeyCode={null}
        minZoom={0.05}
        proOptions={{ hideAttribution: true }}
      >
        <Background color="var(--dot)" />
        <Controls showInteractive={false} />
        {chosen.length > 0 && (
          <Panel position="bottom-center" className="erd-move">
            <div role="group" aria-label="고른 것 옮기기">
              {MOVES.map(([way, dx, dy]) => (
                <button key={way} aria-label={`${DIRECTIONS[way]} 옮기기`} title={`${DIRECTIONS[way]} 옮기기`} onClick={() => moveChosen(dx, dy)}>
                  <Icon name="chevron" className={way} />
                </button>
              ))}
              {chosenNote !== null &&
                SIZES.map(([label, text, dw, dh]) => (
                  <button key={label} aria-label={label} title={label} onClick={() => resizeNote(chosenNote, dw, dh)}>
                    {text}
                  </button>
                ))}
            </div>
          </Panel>
        )}
        {ready && model.tables.length === 0 && model.notes.length === 0 && (
          <Panel position="top-center" className="erd-empty">
            {stale ? "DBML 오류를 고치면 여기에 그림이 나타납니다." : "왼쪽에 테이블을 쓰면 여기에 그림이 나타납니다."}
          </Panel>
        )}
      </ReactFlow>
      </NoteResizeEnd>
    </div>
  );
}
