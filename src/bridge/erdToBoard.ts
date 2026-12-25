// ERD를 화이트보드 요소 골격으로 바꾼다 (DESIGN 10, 26.3). 순수 함수다.
// 골격을 실제 요소로 만드는 convertToExcalidrawElements는 화살표를 상자에 묶기만 하고 위치는 계산하지 않는다. 그래서 끝점을 여기서 정한다.
import type { ExcalidrawElementSkeleton } from "@excalidraw/excalidraw/element/transform";
import type { Arrowhead, ExcalidrawLinearElement } from "@excalidraw/excalidraw/element/types";
import { inkOn } from "../erd/ink";
import { GROUP_COLOR, groupRect, own } from "../erd/layout";
import { DEFAULT_SCHEMA, type Cardinality, type ErdModel, type ErdRefEnd, type TableId } from "../erd/model";

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** 보드 요소가 ERD의 무엇에서 왔는지. 요소의 customData.daedalus에 둔다 (DESIGN 26.3) */
export interface BoardLink {
  source: string; // 원본 .dbml의 작업 폴더 기준 경로
  view?: string; // 복사할 때 고른 보기. 갱신도 같은 보기로 한다
  key: string; // table:…, ref:…, group:…, group-label:…, note:…
}
/** 갱신을 맞추는 단위. 같은 보드에 다른 보기에서 온 요소가 있어도 서로를 지우지 않는다 */
export type BoardUnit = Omit<BoardLink, "key">;

export const BOX_HEIGHT = 60;
const NOTE_COLOR = "#fff8c5"; // App.css .erd-sticky의 바탕색

/** ERD 표 노드의 사각형 → 보드 상자. 표와 같은 너비·세로 가운데, 높이는 BOX_HEIGHT다. */
export const boxOf = (r: Rect): Rect => ({ x: r.x, y: r.y + r.height / 2 - BOX_HEIGHT / 2, width: r.width, height: BOX_HEIGHT });

/**
 * 보기에서 보이는 표와 메모. 보기 이름이 DBML에 없으면 던진다.
 * 빈 보기로 풀면 갱신이 연결된 요소를 모두 "ERD에서 사라짐"으로 지우기 때문이다.
 */
export function shownIn(model: ErdModel, view: string | undefined) {
  if (view === undefined) return { tables: model.tables, notes: model.notes };
  const found = model.views.find((v) => v.name === view);
  if (!found) throw new Error(`보기 "${view}"가 DBML에 없습니다(지웠거나 이름을 바꿈)`);
  return { tables: model.tables.filter((t) => found.tables.includes(t.id)), notes: model.notes.filter((n) => found.notes.includes(n.name)) };
}

// 관계의 키: 양 끝을 "schema.table(col1,col2)"로 써서 정렬한다. `a > b`를 `b < a`로 고쳐 써도 같은 키다.
const endKey = (e: ErdRefEnd) => `${e.table}(${e.columns.join(",")})`;
const sortedEnds = (ends: [ErdRefEnd, ErdRefEnd]): [ErdRefEnd, ErdRefEnd] => (endKey(ends[0]) <= endKey(ends[1]) ? ends : [ends[1], ends[0]]);
const PARALLEL_GAP = 16; // 같은 두 테이블 사이 화살표끼리의 간격
const LOOP = 30; // 자기 자신을 가리키는 고리의 너비와 높이

// DBML의 "*"에는 반드시 있어야 하는지가 없으므로 "1 이상"이 아니라 그냥 "여럿"으로 그린다.
const HEAD: Record<Cardinality, Arrowhead> = {
  "1": "cardinality_one",
  "0..1": "cardinality_zero_or_one",
  "*": "cardinality_many",
  "0..*": "cardinality_zero_or_many",
};

type Point = { x: number; y: number };
const center = (r: Rect): Point => ({ x: r.x + r.width / 2, y: r.y + r.height / 2 });

/** from(상자 안)에서 dir 방향으로 가다 상자 테두리를 만나는 점 */
function exitPoint(r: Rect, from: Point, dir: Point): Point {
  const along = (d: number, p: number, lo: number, hi: number) => (d > 0 ? (hi - p) / d : d < 0 ? (lo - p) / d : Infinity);
  const t = Math.min(along(dir.x, from.x, r.x, r.x + r.width), along(dir.y, from.y, r.y, r.y + r.height));
  return Number.isFinite(t) ? { x: from.x + dir.x * t, y: from.y + dir.y * t } : from;
}

/**
 * 그룹은 바탕 사각형과 이름표 글로(맨 앞, 가장 아래에 그려짐), 테이블은 이름표가 붙은 상자로, 메모는 글이 든 색 상자로,
 * 관계는 테이블끼리 잇는 화살표로 바꾼다. 모든 요소에 연결 표시를 붙인다(상자에 묶인 이름표 글은 빼고).
 * 보기에 없거나 boxes·notes에 없는(아직 배치되지 않은) 표·메모와 그 관계는 빠진다. 골격의 상자 id는 테이블 id다.
 */
export function erdToBoard(model: ErdModel, rects: Record<TableId, Rect>, notes: Record<string, Rect>, unit: BoardUnit): ExcalidrawElementSkeleton[] {
  const shown = shownIn(model, unit.view);
  const link = (key: string) => ({ customData: { daedalus: { source: unit.source, ...(unit.view !== undefined && { view: unit.view }), key } } });
  const boxes = new Map<TableId, Rect>();
  for (const t of shown.tables) if (rects[t.id]) boxes.set(t.id, rects[t.id]);

  const groups: ExcalidrawElementSkeleton[] = model.groups.flatMap((g) => {
    const rect = groupRect(g.tables.flatMap((id) => boxes.get(id) ?? []));
    if (!rect) return [];
    const color = g.color ?? GROUP_COLOR;
    // 바탕이 30%라 이름은 그룹 색과 관계없이 검은 글자가 읽힌다
    // Excalidraw 그룹(groupIds)으로 묶지 않는다. 묶으면 표 하나를 고칠 때마다 더블클릭으로 그룹 안에 들어가야 한다
    return [
      { type: "rectangle", ...rect, strokeColor: color, backgroundColor: color, fillStyle: "solid", opacity: 30, ...link(`group:${g.name}`) },
      { type: "text", x: rect.x + 8, y: rect.y + 6, text: g.name, fontSize: 16, strokeColor: "#1e1e1e", ...link(`group-label:${g.name}`) },
    ];
  });

  const refs = model.refs.filter((r) => boxes.has(r.ends[0].table) && boxes.has(r.ends[1].table));
  // Excalidraw는 상자를 옮길 때 묶인 화살표의 끝점만 옮겨, 꺾인 고리는 일그러진다. 그래서 자기 참조 고리는 상자와 한 그룹으로 묶어 함께 움직이게 한다.
  const loopGroup = (t: TableId) => (refs.some((r) => r.ends[0].table === t && r.ends[1].table === t) ? { groupIds: [`self-ref:${t}`] } : {});

  const skeleton: ExcalidrawElementSkeleton[] = [
    ...groups,
    ...shown.tables
      .filter((t) => boxes.has(t.id))
      .map((t): ExcalidrawElementSkeleton => ({
        type: "rectangle",
        id: t.id,
        ...boxes.get(t.id)!,
        ...loopGroup(t.id),
        ...link(`table:${t.id}`),
        label: { text: t.schema === DEFAULT_SCHEMA ? t.name : t.id, ...loopGroup(t.id) },
      })),
    ...shown.notes.flatMap((n): ExcalidrawElementSkeleton[] => {
      const rect = own(notes, n.name);
      if (!rect) return [];
      const background = n.color === "none" ? "transparent" : (n.color ?? NOTE_COLOR);
      return [{
        type: "rectangle",
        ...rect,
        backgroundColor: background,
        fillStyle: "solid",
        ...link(`note:${n.name}`),
        label: { text: n.content, fontSize: 16, textAlign: "left", verticalAlign: "top", ...(n.color && n.color !== "none" && { strokeColor: inkOn(n.color) }) },
      }];
    }),
  ];

  // 같은 두 테이블 사이 관계가 여럿이면 옆으로 벌린다. 방향과 상관없이 같은 쌍으로 센다.
  const pairOf = (a: TableId, b: TableId) => (a < b ? `${a}\n${b}` : `${b}\n${a}`);
  const total = new Map<string, number>();
  for (const r of refs) {
    const pair = pairOf(r.ends[0].table, r.ends[1].table);
    total.set(pair, (total.get(pair) ?? 0) + 1);
  }
  const seen = new Map<string, number>();

  for (const r of refs) {
    // 시작은 키의 첫 끝이다. DBML에 쓴 순서를 따르면 `a > b`를 `b < a`로 고쳐 쓸 때 갱신이 머리를 반대로 붙인다
    const [a, b] = sortedEnds(r.ends);
    const pair = pairOf(a.table, b.table);
    const k = seen.get(pair) ?? 0;
    seen.set(pair, k + 1);
    const A = boxes.get(a.table)!;
    let start: Point;
    let points: number[][];
    if (a.table === b.table) {
      // 윗면 가운데로 나갔다 돌아오는 고리. 자동 정렬이 왼쪽→오른쪽이라 다른 화살표는 주로 옆면에 붙는다. 여럿이면 위로 높이고, 너비는 상자 안에서 넓힌다.
      const width = Math.min(LOOP + 2 * PARALLEL_GAP * k, A.width - 8);
      const out = LOOP + PARALLEL_GAP * k;
      start = { x: center(A).x - width / 2, y: A.y };
      points = [[0, 0], [0, -out], [width, -out], [width, 0]];
    } else {
      const B = boxes.get(b.table)!;
      // 벌리는 방향은 쌍의 정해진 순서로 잡아, 반대 방향 관계와 서로 상쇄되지 않게 한다.
      const [first, second] = a.table < b.table ? [A, B] : [B, A];
      const axis = { x: center(second).x - center(first).x, y: center(second).y - center(first).y };
      const len = Math.hypot(axis.x, axis.y) || 1;
      // 벌린 폭이 상자 높이를 넘으면 화살표가 상자 밖에서 시작하므로, 관계가 많으면 간격을 줄인다
      const n = total.get(pair) ?? 1;
      const shift = (k - (n - 1) / 2) * Math.min(PARALLEL_GAP, (BOX_HEIGHT - 8) / Math.max(1, n - 1));
      const offset = (p: Point) => ({ x: p.x - (axis.y / len) * shift, y: p.y + (axis.x / len) * shift });
      const from = offset(center(A));
      const to = offset(center(B));
      const dir = { x: to.x - from.x, y: to.y - from.y };
      start = exitPoint(A, from, dir);
      const end = exitPoint(B, to, { x: -dir.x, y: -dir.y });
      points = [[0, 0], [end.x - start.x, end.y - start.y]];
    }
    skeleton.push({
      type: "arrow",
      x: start.x,
      y: start.y,
      points: points as unknown as ExcalidrawLinearElement["points"],
      start: { id: a.table },
      end: { id: b.table },
      startArrowhead: HEAD[a.cardinality],
      endArrowhead: HEAD[b.cardinality],
      ...(a.table === b.table ? loopGroup(a.table) : {}),
      ...link(`ref:${endKey(a)}~${endKey(b)}`),
    });
  }
  return skeleton;
}
