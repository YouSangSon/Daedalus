// ErdModel + 위치 → React Flow 노드·선 (DESIGN 8.4·9·26.2). 순수 함수다.
import type { Edge, Node } from "@xyflow/react";
import type { ErdGroup, ErdModel, ErdNote, ErdRef, ErdRefEnd, ErdTable, ErdView, TableId } from "./model";
import { estimateSize, groupRect, own, type LayoutFile, type Rect, type Size, type XY } from "./layout";

export type TableFlowNode = Node<{ table: ErdTable }, "table">;
export type NoteFlowNode = Node<{ note: ErdNote }, "stickyNote">;
export type GroupFlowNode = Node<{ group: ErdGroup }, "tableGroup">;
/** 위치를 가진 노드. 그룹 상자는 이 노드들에서 매번 계산한다(groupNodes). */
export type PlacedFlowNode = TableFlowNode | NoteFlowNode;
export type ErdFlowNode = PlacedFlowNode | GroupFlowNode;
export type RefFlowEdge = Edge<{ sourceLabel: string; targetLabel: string; color?: string; tooltip?: string }, "ref">;

// DBML은 테이블·그룹·메모가 같은 이름을 쓰는 것을 허용한다. 테이블 id("스키마.이름")와 겹치지 않게 종류를 붙인다.
export const groupNodeId = (name: string) => `group:${name}`;
export const noteNodeId = (name: string) => `note:${name}`;

export type Side = "l" | "r";
/** 열마다 왼쪽·오른쪽에 연결점이 있다. 관계선은 테이블이 아니라 열과 열을 잇는다. */
export const handleId = (side: Side, column: string) => `${side}:${column}`;

/** 선에 마우스를 올리면 보일 설명. 선 위에 늘 쓰면 표가 많을 때 글자가 선과 표를 덮는다. */
export function refTooltip(r: ErdRef): string | undefined {
  const lines = [r.name, r.onDelete && `ON DELETE ${r.onDelete.toUpperCase()}`, r.onUpdate && `ON UPDATE ${r.onUpdate.toUpperCase()}`, r.note];
  return lines.filter(Boolean).join("\n") || undefined;
}

const endLabel = (e: ErdRefEnd) => `${e.table}.${e.columns.join("+")}`;

/** view가 있으면 그 보기의 표와 메모만, 양 끝이 모두 보이는 관계만 낸다. 숨은 표의 위치는 그대로 둔다. */
export function toFlow(model: ErdModel, layout: Pick<LayoutFile, "tables" | "notes">, view: ErdView | null) {
  const positions = layout.tables;
  const shownTables = view && new Set(view.tables);
  const shownNotes = view && new Set(view.notes);
  // 위치가 정해지기 전의 테이블은 그리지 않는다. 원점에 잠깐 겹쳐 보이지 않게 한다.
  const tables = model.tables.filter((t) => positions[t.id] && (!shownTables || shownTables.has(t.id)));
  const visible = new Set(tables.map((t) => t.id));

  const near = new Map<TableId, Set<TableId>>();
  for (const { ends: [a, b] } of model.refs) {
    if (a.table === b.table) continue;
    near.set(a.table, (near.get(a.table) ?? new Set()).add(b.table));
    near.set(b.table, (near.get(b.table) ?? new Set()).add(a.table));
  }
  // 화면 읽기 프로그램이 읽을 이름
  const tableLabel = (t: ErdTable) => `테이블 ${t.id}, 열 ${t.columns.length}개, ${near.has(t.id) ? `이어진 테이블 ${[...near.get(t.id)!].join(", ")}` : "이어진 테이블 없음"}`;

  const nodes: PlacedFlowNode[] = [
    ...tables.map((t): TableFlowNode => ({ id: t.id, type: "table", position: positions[t.id], ariaLabel: tableLabel(t), data: { table: t } })),
    ...model.notes
      .filter((n) => own(layout.notes, n.name) && (!shownNotes || shownNotes.has(n.name)))
      .map((n): NoteFlowNode => {
        const { x, y, width, height } = own(layout.notes, n.name)!;
        return { id: noteNodeId(n.name), type: "stickyNote", position: { x, y }, width, height, ariaLabel: `메모 ${n.name}`, data: { note: n } };
      }),
  ];

  const edges: RefFlowEdge[] = model.refs
    .filter((r) => visible.has(r.ends[0].table) && visible.has(r.ends[1].table))
    .map((r) => {
      const [a, b] = r.ends;
      // 가까운 쪽 연결점을 고른다. 자기 자신을 가리키면 오른쪽끼리 잇는다.
      const self = a.table === b.table;
      const aIsLeft = positions[a.table].x <= positions[b.table].x;
      const sourceSide: Side = self || aIsLeft ? "r" : "l";
      const targetSide: Side = self || !aIsLeft ? "r" : "l";
      const tooltip = refTooltip(r);
      return {
        id: r.id,
        type: "ref",
        ariaLabel: `관계 ${endLabel(a)} (${a.cardinality}), ${endLabel(b)} (${b.cardinality})`,
        source: a.table,
        target: b.table,
        sourceHandle: handleId(sourceSide, a.columns[0]),
        targetHandle: handleId(targetSide, b.columns[0]),
        data: { sourceLabel: a.cardinality, targetLabel: b.cardinality, ...(r.color && { color: r.color }), ...(tooltip && { tooltip }) },
      };
    });

  return { nodes, edges };
}

/** 그려진 노드는 잰 크기를, 아직 재지 못한 노드는 추정 크기를 쓴다. */
export const tableSize = (node: TableFlowNode): Size =>
  node.measured?.width && node.measured.height ? { width: node.measured.width, height: node.measured.height } : estimateSize(node.data.table);

/**
 * 그룹 상자: 보이는 표가 하나라도 있는 그룹만, 보이는 표만 감싸서 그린다. 위치와 크기는 저장하지 않는다.
 * 표보다 뒤에 두고, 선택할 수 없게 한다. 선택되면 React Flow가 노드를 앞으로 올려 표를 덮고, 표와 함께 끌면 표가 두 번 움직인다.
 * 끌기 손잡이는 이름표뿐이다(바탕 위에서 화면을 옮기려다 그룹이 움직이지 않게).
 */
export function groupNodes(groups: ErdGroup[], tables: TableFlowNode[]): GroupFlowNode[] {
  const byId = new Map(tables.map((t) => [t.id, t]));
  return groups.flatMap((group) => {
    const members = group.tables.flatMap((id) => {
      const node = byId.get(id);
      return node ? [{ ...node.position, ...tableSize(node) }] : [];
    });
    const rect = groupRect(members);
    if (!rect) return [];
    return [{
      id: groupNodeId(group.name),
      type: "tableGroup",
      position: { x: rect.x, y: rect.y },
      width: rect.width,
      height: rect.height,
      measured: { width: rect.width, height: rect.height }, // 끄는 동안 매 프레임 새로 만들므로, 크기를 알려 다시 재지 않게 한다
      data: { group },
      ariaLabel: `그룹 ${group.name}, 테이블 ${members.length}개`,
      selectable: false,
      focusable: false, // 고르는 것은 이름표를 누르거나 테이블 찾기로 한다
      dragHandle: ".erd-group-label",
      zIndex: -1,
    }];
  });
}

/**
 * 그룹 상자를 끈 위치(to)만큼 속한 표 전부(보기에서 숨은 표 포함)를 옮긴 위치. 상자 자신의 위치는 버린다.
 * 거리는 끌기 전 위치(saved)로 그린 상자에서 잰다. 끄는 동안 saved는 바뀌지 않으므로 이벤트가 몰려도 거리가 쌓이지 않는다.
 */
function movedByGroup(group: ErdGroup, to: XY, saved: Record<TableId, XY>, visible: TableFlowNode[]): Record<TableId, XY> {
  const start = groupRect(visible.filter((n) => group.tables.includes(n.id) && saved[n.id]).map((n) => ({ ...saved[n.id], ...tableSize(n) })));
  if (!start) return {};
  const dx = to.x - start.x;
  const dy = to.y - start.y;
  return Object.fromEntries(group.tables.filter((id) => saved[id]).map((id) => [id, { x: saved[id].x + dx, y: saved[id].y + dy }]));
}

export interface PositionChange { id: string; position?: XY; dragging?: boolean }

/**
 * React Flow의 위치 변경을 노드 종류로 나눈다. 모두 테이블 위치로 저장하면 그룹·메모 위치가 테이블 자리에 섞인다.
 * - 끌기가 끝나거나 화살표 키로 옮기면 dragging이 false로 온다. 그때만 저장할 위치에 넣는다.
 *   메모 크기를 바꾸는 동안의 위치 변경에는 dragging이 없어 건너뛴다. 크기 조정은 끝날 때 따로 저장한다.
 * - 그룹 상자는 끄는 동안 속한 표의 위치를 live로 내고, 끝나면 그 위치를 저장한다. 상자 자신의 위치는 버린다.
 * - 끄는 동안 텍스트에서 사라진 그룹·메모·표처럼 지금 배치에 없는 id는 버린다.
 * 바뀐 것이 없는 칸은 null이다.
 */
export function positionUpdates(
  changes: PositionChange[],
  model: Pick<ErdModel, "groups" | "notes">,
  saved: Pick<LayoutFile, "tables" | "notes">,
  tableNodes: TableFlowNode[],
) {
  const groupById = new Map(model.groups.map((g) => [groupNodeId(g.name), g]));
  const noteById = new Map(model.notes.map((n) => [noteNodeId(n.name), n]));
  let live: Record<TableId, XY> | null = null;
  let tables: Record<TableId, XY> | null = null;
  let notes: Record<string, Rect> | null = null;
  for (const c of changes) {
    if (!c.position || c.dragging === undefined) continue;
    const group = groupById.get(c.id);
    const note = noteById.get(c.id);
    if (group) {
      const moved = movedByGroup(group, c.position, saved.tables, tableNodes);
      if (c.dragging) live = { ...(live ?? {}), ...moved };
      else tables = { ...(tables ?? saved.tables), ...moved };
    } else if (c.dragging) {
      continue;
    } else if (note) {
      const box = own(saved.notes, note.name);
      if (box) notes = { ...(notes ?? saved.notes), [note.name]: { ...box, ...c.position } };
    } else if (own(saved.tables, c.id)) {
      tables = { ...(tables ?? saved.tables), [c.id]: c.position };
    }
  }
  return { live, tables, notes };
}

/**
 * next에서 prev와 내용이 같은 항목은 prev 객체로 바꾼다. 순서와 구성은 next를 따른다.
 * React Flow는 같은 객체를 받으면 다시 재거나 그리지 않는다. 테이블 200개에서 한 글자 고칠 때마다 전부 다시 그리면 메인 스레드가 73ms 막혔다(M2 측정).
 */
export function keepUnchanged<T extends { id: string }>(prev: T[], next: T[], same: (a: T, b: T) => boolean): T[] {
  const old = new Map(prev.map((item) => [item.id, item]));
  return next.map((item) => {
    const p = old.get(item.id);
    return p && same(p, item) ? p : item;
  });
}

export const sameNode = (a: PlacedFlowNode, b: PlacedFlowNode) =>
  a.type === b.type &&
  a.position.x === b.position.x &&
  a.position.y === b.position.y &&
  a.width === b.width &&
  a.height === b.height &&
  a.ariaLabel === b.ariaLabel &&
  JSON.stringify(a.data) === JSON.stringify(b.data);
export const sameEdge = (a: RefFlowEdge, b: RefFlowEdge) => JSON.stringify(a) === JSON.stringify(b);
