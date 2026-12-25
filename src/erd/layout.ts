// 테이블·메모 위치: 위치 파일 읽기·쓰기, 새 테이블·메모 배치, ELK 자동 정렬 (DESIGN 5·8.4·26.2).
import type { ELK } from "elkjs/lib/elk-api";
import type { ErdModel, ErdTable, TableId } from "./model";

export interface XY {
  x: number;
  y: number;
}
export interface Size {
  width: number;
  height: number;
}
export interface Viewport extends XY {
  zoom: number;
}
export interface Rect extends XY, Size {}
/** 메모리의 위치 파일. 버전은 저장할 때 정한다(serializeLayout). */
export interface LayoutFile {
  tables: Record<TableId, XY>;
  notes: Record<string, Rect>; // 메모 이름 → 위치·크기
  viewport?: Viewport;
}

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isXY = (v: unknown): v is XY => typeof v === "object" && v !== null && isNum((v as XY).x) && isNum((v as XY).y);
const isRect = (v: unknown): v is Rect => isXY(v) && isNum((v as Rect).width) && isNum((v as Rect).height) && (v as Rect).width > 0 && (v as Rect).height > 0;
const pick = <T>(obj: unknown, ok: (v: unknown) => v is T) =>
  Object.fromEntries(Object.entries((typeof obj === "object" && obj) || {}).filter(([, v]) => ok(v))) as Record<string, T>;

export const layoutPathOf = (path: string) => `${path}.layout.json`;
export const EMPTY_LAYOUT: LayoutFile = { tables: {}, notes: {} };

/** 맵에서 자기 속성만 읽는다. 메모 키는 DBML 이름 그대로라 `constructor` 같은 이름이 Object의 속성으로 읽히면 안 된다. */
export const own = <T>(map: Record<string, T>, key: string): T | undefined =>
  Object.prototype.hasOwnProperty.call(map, key) ? map[key] : undefined;

/**
 * 디스크의 위치 파일을 읽는다. 없거나 비었으면 빈 배치다. version 1과 2만 읽고, 1에는 메모 위치가 없다.
 * 읽을 수 없으면(병합 충돌 표시, JSON이 아님, 다른 버전) null을 돌려준다. 부르는 쪽은 사용자가 고르기 전에는 덮어쓰지 않는다.
 * 앱 밖에서 고친 파일일 수 있어, 형식이 맞는 항목만 남긴다.
 */
export function parseLayout(text: string | null): LayoutFile | null {
  const body = text?.replace(/^\uFEFF/, "").trim();
  if (!body) return EMPTY_LAYOUT;
  let raw: unknown;
  try {
    raw = JSON.parse(body);
  } catch {
    return null;
  }
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  if (obj.version !== 1 && obj.version !== 2) return null;
  const tables = pick(obj.tables, isXY);
  const notes = obj.version === 2 ? pick(obj.notes, isRect) : {};
  const vp = obj.viewport as Viewport | undefined;
  return isXY(vp) && isNum(vp.zoom) && vp.zoom > 0 ? { tables, notes, viewport: { x: vp.x, y: vp.y, zoom: vp.zoom } } : { tables, notes };
}

/**
 * 키를 정렬하고 정수로 반올림한다. Git diff가 작게 나오도록.
 * 메모 위치가 없으면 version 1로 써서, 메모를 쓰지 않는 기존 파일은 한 글자도 바뀌지 않는다. 있으면 2다.
 * 2로 올리는 이유: 예전 앱은 모르는 키를 버리고 저장하므로, 1에 notes를 넣으면 메모 위치를 조용히 지운다. 2는 읽기를 거부하고 묻는다.
 */
export function serializeLayout(layout: LayoutFile): string {
  const sorted = <T>(items: Record<string, T>, round: (v: T) => T) =>
    Object.fromEntries(Object.keys(items).sort().map((key) => [key, round(items[key])]));
  const tables = sorted(layout.tables, ({ x, y }) => ({ x: Math.round(x), y: Math.round(y) }));
  const notes = sorted(layout.notes, ({ x, y, width, height }) => ({ x: Math.round(x), y: Math.round(y), width: Math.round(width), height: Math.round(height) }));
  const hasNotes = Object.keys(notes).length > 0;
  const vp = layout.viewport;
  const viewport = vp && { x: Math.round(vp.x), y: Math.round(vp.y), zoom: Math.round(vp.zoom * 1000) / 1000 };
  return JSON.stringify({ version: hasNotes ? 2 : 1, tables, ...(hasNotes && { notes }), ...(viewport && { viewport }) }, null, 2) + "\n";
}

// TableNode.css의 크기와 맞춘다. 노드를 그려서 재기 전(처음 배치)에만 쓰는 추정값이다.
const HEADER_HEIGHT = 32;
const ROW_HEIGHT = 24;
const CHAR_WIDTH = 7.4;
const MIN_WIDTH = 180;

export function estimateSize(table: ErdTable): Size {
  const row = Math.max(0, ...table.columns.map((c) => c.name.length + c.type.length + 12));
  const width = Math.max(MIN_WIDTH, Math.ceil(Math.max(table.name.length + 4, row) * CHAR_WIDTH + 20));
  return { width, height: HEADER_HEIGHT + ROW_HEIGHT * table.columns.length };
}

const GAP = 60;
export const NEW_NOTE_SIZE: Size = { width: 200, height: 120 };

/** missing을 placed 묶음 아래에 줄지어 놓을 자리. placed는 움직이지 않는다. */
function rowsBelow(placed: Rect[], missing: { id: string; size: Size }[]): Record<string, XY> {
  const bounds = placed.reduce(
    (b, r) => ({ minX: Math.min(b.minX, r.x), maxX: Math.max(b.maxX, r.x + r.width), maxY: Math.max(b.maxY, r.y + r.height) }),
    { minX: placed.length ? Infinity : 0, maxX: placed.length ? -Infinity : 0, maxY: placed.length ? -Infinity : -GAP },
  );
  const rowLimit = bounds.minX + Math.max(bounds.maxX - bounds.minX, 1200);

  const spots: Record<string, XY> = {};
  let x = bounds.minX;
  let y = bounds.maxY + GAP;
  let rowHeight = 0;
  for (const { id, size } of missing) {
    if (x > bounds.minX && x + size.width > rowLimit) {
      x = bounds.minX;
      y += rowHeight + GAP;
      rowHeight = 0;
    }
    spots[id] = { x, y };
    x += size.width + GAP;
    rowHeight = Math.max(rowHeight, size.height);
  }
  return spots;
}

/**
 * 위치가 없는 테이블만 기존 배치(테이블과 others) 아래에 줄지어 놓는다. 기존 배치는 움직이지 않는다.
 * 놓을 테이블이 없으면 saved를 그대로 돌려준다(호출자가 바뀌었는지 참조로 판단한다).
 * shortcut: 그룹의 새 표도 기존 배치 아래에 놓아 그룹 상자가 늘어난다, 불편하면 그룹 옆 빈자리를 찾는 배치를 더한다
 */
export function placeNewTables(
  model: ErdModel,
  saved: Record<TableId, XY>,
  sizes: Record<TableId, Size>,
  others: Rect[] = [],
): Record<TableId, XY> {
  const missing = model.tables.filter((t) => !saved[t.id]);
  if (missing.length === 0) return saved;
  const placed = model.tables.filter((t) => saved[t.id]).map((t) => ({ ...saved[t.id], ...sizes[t.id] }));
  return { ...saved, ...rowsBelow([...placed, ...others], missing.map((t) => ({ id: t.id, size: sizes[t.id] }))) };
}

/** 직전 모델에서 표 하나가 사라지고 하나가 생겼고 컬럼 이름 목록이 같으면 이름을 바꾼 것으로 본다. 둘 이상 바뀌었으면 null. */
export function renamedTable(prev: ErdModel, next: ErdModel): { from: TableId; to: TableId } | null {
  const without = (a: ErdModel, b: ErdModel) => a.tables.filter((t) => !b.tables.some((u) => u.id === t.id));
  const [gone, ...otherGone] = without(prev, next);
  const [born, ...otherBorn] = without(next, prev);
  if (!gone || !born || otherGone.length > 0 || otherBorn.length > 0) return null;
  const names = (t: ErdTable) => JSON.stringify(t.columns.map((c) => c.name));
  return names(gone) === names(born) ? { from: gone.id, to: born.id } : null;
}

/** 표 이름을 바꾸면 위치를 새 이름으로 옮긴다. 이름을 바꾼 것이 아니거나 새 이름의 위치가 이미 있으면 saved를 그대로 돌려준다. */
export function carryRenamed(prev: ErdModel, next: ErdModel, saved: Record<TableId, XY>): Record<TableId, XY> {
  const renamed = renamedTable(prev, next);
  if (!renamed || !own(saved, renamed.from) || own(saved, renamed.to)) return saved;
  const { [renamed.from]: spot, ...rest } = saved;
  return { ...rest, [renamed.to]: spot };
}

/** 위치가 없는 메모를 테이블과 메모 전부의 아래에 200×120으로 놓는다. 놓을 것이 없으면 saved를 그대로 돌려준다. */
export function placeNewNotes(model: ErdModel, saved: Record<string, Rect>, tables: Rect[]): Record<string, Rect> {
  const missing = model.notes.filter((n) => !own(saved, n.name));
  if (missing.length === 0) return saved;
  const placed = model.notes.flatMap((n) => own(saved, n.name) ?? []);
  const spots = rowsBelow([...tables, ...placed], missing.map((n) => ({ id: n.name, size: NEW_NOTE_SIZE })));
  return { ...saved, ...Object.fromEntries(missing.map((n) => [n.name, { ...spots[n.name], ...NEW_NOTE_SIZE }])) };
}

// 그룹 상자: 속한 테이블을 감싸는 사각형에 여백을 두고, 위쪽에 이름표 자리를 더한다. 자동 정렬의 묶음 노드도 같은 여백을 쓴다.
export const GROUP_PAD = 24;
export const GROUP_LABEL = 28;
export const GROUP_COLOR = "#8c959f"; // DBML에 색을 쓰지 않은 그룹. 화이트보드로 복사할 때도 쓴다

export function groupRect(members: Rect[]): Rect | null {
  if (members.length === 0) return null;
  const minX = Math.min(...members.map((r) => r.x));
  const minY = Math.min(...members.map((r) => r.y));
  const maxX = Math.max(...members.map((r) => r.x + r.width));
  const maxY = Math.max(...members.map((r) => r.y + r.height));
  return {
    x: minX - GROUP_PAD,
    y: minY - GROUP_PAD - GROUP_LABEL,
    width: maxX - minX + GROUP_PAD * 2,
    height: maxY - minY + GROUP_PAD * 2 + GROUP_LABEL,
  };
}

/** ELK에 그래프를 넘겨 자리를 받는다. 앱은 Worker(elkWorker.ts)로, 시험은 그 자리에서 계산한다. */
export type GraphLayout = ELK["layout"];

/**
 * 모든 테이블의 위치를 새로 계산한다. 텍스트에 없는 테이블의 위치는 결과에 없다. 메모는 사람이 의미를 두고 놓은 자리라 옮기지 않는다.
 * 그룹은 ELK의 묶음 노드로 넘겨 같은 그룹의 표를 모은다. 묶음 안 노드의 좌표는 부모 기준이라 절대 좌표로 바꾼다.
 */
export async function autoLayout(model: ErdModel, sizes: Record<TableId, Size>, layout: GraphLayout): Promise<Record<TableId, XY>> {
  const leaf = (t: ErdTable) => ({ id: t.id, ...sizes[t.id] });
  const groupOf = new Map(model.groups.flatMap((g, i) => g.tables.map((id) => [id, i] as const)));
  const grouped = model.groups
    .map((_, i) => model.tables.filter((t) => groupOf.get(t.id) === i))
    .filter((members) => members.length > 0);
  const graph = await layout({
    id: "root",
    layoutOptions: {
      "elk.algorithm": "layered",
      "elk.direction": "RIGHT",
      "elk.spacing.nodeNode": String(GAP),
      "elk.layered.spacing.nodeNodeBetweenLayers": "100",
      "elk.spacing.componentComponent": "80",
      "elk.hierarchyHandling": "INCLUDE_CHILDREN", // 그룹을 넘는 선도 함께 정렬한다
    },
    children: [
      // 테이블 id에는 늘 "."이 있어 묶음 노드 id와 겹치지 않는다
      ...grouped.map((members, i) => ({
        id: `group-${i}`,
        layoutOptions: { "elk.padding": `[top=${GROUP_PAD + GROUP_LABEL},left=${GROUP_PAD},bottom=${GROUP_PAD},right=${GROUP_PAD}]` },
        children: members.map(leaf),
      })),
      ...model.tables.filter((t) => !groupOf.has(t.id)).map(leaf),
    ],
    edges: model.refs
      .filter((r) => r.ends[0].table !== r.ends[1].table)
      .map((r) => ({ id: r.id, sources: [r.ends[0].table], targets: [r.ends[1].table] })),
  });
  const positions: Record<TableId, XY> = {};
  for (const n of graph.children ?? []) {
    if (!n.children) positions[n.id] = { x: n.x ?? 0, y: n.y ?? 0 };
    for (const c of n.children ?? []) positions[c.id] = { x: (n.x ?? 0) + (c.x ?? 0), y: (n.y ?? 0) + (c.y ?? 0) };
  }
  return positions;
}
