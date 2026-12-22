// 복사한 보드를 ERD에 맞추는 계획 (DESIGN 26.3). 순수 함수다. 캔버스가 필요한 변환과 글 크기 재기는 부르는 쪽이 한다.
// Excalidraw는 타입만 가져온다. 런타임을 가져오면 Vitest(Node)에서 불러오지 못한다(CommonJS 의존성).
import type { BoundElement, ExcalidrawElement, ExcalidrawTextElement } from "@excalidraw/excalidraw/element/types";
import { estimateSize, placeNewNotes, placeNewTables } from "../erd/layout";
import type { ErdModel, TableId } from "../erd/model";
import { BOX_HEIGHT, shownIn, type BoardLink, type BoardUnit, type Rect } from "./erdToBoard";

export interface SyncReport {
  added: number;
  removed: number;
  changed: number;
}

/** 요소의 연결 표시. 모양이 맞지 않으면(앱 밖에서 고친 파일) 연결되지 않은 요소로 본다. */
export function linkOf(element: { customData?: Record<string, unknown> }): BoardLink | null {
  const d = element.customData?.daedalus as Partial<Record<keyof BoardLink, unknown>> | undefined;
  if (typeof d !== "object" || d === null || typeof d.source !== "string" || typeof d.key !== "string") return null;
  if (d.view !== undefined && typeof d.view !== "string") return null;
  return { source: d.source, key: d.key, ...(d.view !== undefined && { view: d.view }) };
}

const inUnit = (link: BoardLink | null, unit: BoardUnit): link is BoardLink => link !== null && link.source === unit.source && link.view === unit.view;

/** 보드에 있는 연결 단위들. 보드 전체의 연결 정보는 따로 두지 않고 요소에서 모은다. */
export function unitsOf(elements: readonly ExcalidrawElement[]): BoardUnit[] {
  const units = new Map<string, BoardUnit>();
  for (const el of elements) {
    const link = linkOf(el);
    if (link) units.set(JSON.stringify([link.source, link.view]), { source: link.source, ...(link.view !== undefined && { view: link.view }) });
  }
  return [...units.values()];
}

/**
 * 갱신 때 erdToBoard에 넘길 사각형. ERD 위치 파일은 읽지 않는다(없거나 읽지 못하면 연결 요소가 모두 지워지므로).
 * 보드에 있는 상자는 그 상자의 지금 사각형이다. 그래서 새 화살표의 끝점이 보드 상자 테두리에 맞는다.
 * 새 상자는 보드의 모든 요소 아래에 줄지어 놓는다. 표는 estimateSize의 너비에 높이 BOX_HEIGHT, 메모는 200×120이다.
 */
export function desiredRects(model: ErdModel, unit: BoardUnit, scene: readonly ExcalidrawElement[]) {
  const shown = shownIn(model, unit.view);
  // 빈 파일이나 사라진 원본의 빈 텍스트와 맞추면 연결 요소가 모두 "ERD에서 사라짐"이 된다. 보기가 없을 때처럼 갱신하지 않는다
  if (shown.tables.length + shown.notes.length === 0) throw new Error("표도 메모도 없어 갱신하지 않았습니다");
  const onBoard = new Map<string, Rect>(); // 키 → 첫 요소의 사각형. 메모 이름은 Object의 속성 이름일 수 있어 Map에 둔다
  for (const el of scene) {
    const link = linkOf(el);
    if (inUnit(link, unit) && !onBoard.has(link.key)) onBoard.set(link.key, { x: el.x, y: el.y, width: el.width, height: el.height });
  }
  const all = scene.map(({ x, y, width, height }) => ({ x, y, width, height }));
  const sizes = Object.fromEntries(
    shown.tables.map((t) => [t.id, onBoard.get(`table:${t.id}`) ?? { width: estimateSize(t).width, height: BOX_HEIGHT }]),
  );
  const onBoardOf = <T extends { id?: string; name?: string }>(items: T[], key: (item: T) => string) =>
    Object.fromEntries(items.flatMap((item) => {
      const rect = onBoard.get(key(item));
      return rect ? [[key(item).slice(key(item).indexOf(":") + 1), rect]] : [];
    }));
  const saved = onBoardOf(shown.tables, (t) => `table:${t.id}`);
  const placed = placeNewTables({ ...model, tables: shown.tables }, saved, sizes, all);
  const boxes: Record<TableId, Rect> = Object.fromEntries(shown.tables.map((t) => [t.id, { ...placed[t.id], width: sizes[t.id].width, height: sizes[t.id].height }]));
  const notes = placeNewNotes({ ...model, notes: shown.notes }, onBoardOf(shown.notes, (n) => `note:${n.name}`), [...all, ...Object.values(boxes)]);
  return { boxes, notes };
}

// newElementWith(Excalidraw)와 같다: 버전을 올려야 자동 저장·실행 취소가 바뀐 것으로 본다.
function bump<T extends ExcalidrawElement>(element: T, updates: Partial<T>): T {
  return { ...element, ...updates, version: element.version + 1, versionNonce: Math.floor(Math.random() * 2 ** 31), updated: Date.now() };
}

type Updates = Record<string, unknown>; // 바꿀 필드. 요소 타입은 읽기 전용이라 모을 때만 쓴다

/**
 * 보드(scene)를 같은 단위의 "있어야 할 요소"(desired, erdToBoard 결과를 변환한 것)에 키로 맞춘다.
 * - 둘 다 있음: 위치·크기·색·선·글꼴·각도·잠금은 보드 것을 둔다. 메모 글, 그룹 이름표 글, 화살표 머리만 바꾼다.
 *   글은 originalText로 비교한다(상자 너비만 바꾸면 줄바꿈된 text만 달라진다). 바뀐 글의 크기는 부르는 쪽이 다시 잰다.
 * - ERD에만 있음: 새로 만든다. 새 화살표가 보드에 있는 상자에 닿으면 그 상자에 다시 묶는다. 새 그룹 바탕은 맨 앞에 둔다.
 * - 보드에만 있음: 지운다. 거기 묶인 글도 지우고, 거기 묶인 다른 화살표(사람이 그림, 다른 단위)는 묶음만 푼다.
 * - 연결 표시가 없거나 다른 단위의 요소는 건드리지 않는다. 같은 키가 여럿이면(사람이 복제) 모두 "둘 다 있음"이다.
 * 바뀐 것이 없으면 scene을 그대로 돌려준다.
 */
export function planSync(
  scene: readonly ExcalidrawElement[],
  desired: readonly ExcalidrawElement[],
  unit: BoardUnit,
): { elements: readonly ExcalidrawElement[]; report: SyncReport } {
  const labelOf = (elements: readonly ExcalidrawElement[]) =>
    new Map(elements.flatMap((e) => (e.type === "text" && e.containerId ? [[e.containerId, e] as const] : [])));
  const sceneLabels = labelOf(scene);
  const desiredLabels = labelOf(desired);
  const wanted = new Map<string, ExcalidrawElement>();
  for (const d of desired) {
    const link = linkOf(d);
    if (link) wanted.set(link.key, d);
  }

  const report: SyncReport = { added: 0, removed: 0, changed: 0 };
  const updates = new Map<string, Updates>();
  const update = (id: string, u: Updates) => updates.set(id, { ...updates.get(id), ...u });
  const removed = new Set<string>();
  const firstOnBoard = new Map<string, ExcalidrawElement>();

  for (const el of scene) {
    const link = linkOf(el);
    if (!inUnit(link, unit)) continue;
    const want = wanted.get(link.key);
    if (!want) {
      removed.add(el.id);
      report.removed++;
      continue;
    }
    if (!firstOnBoard.has(link.key)) firstOnBoard.set(link.key, el);
    let changed = false;
    if (el.type === "arrow" && want.type === "arrow" && (el.startArrowhead !== want.startArrowhead || el.endArrowhead !== want.endArrowhead)) {
      update(el.id, { startArrowhead: want.startArrowhead, endArrowhead: want.endArrowhead });
      changed = true;
    }
    if (link.key.startsWith("note:") || link.key.startsWith("group-label:")) {
      const have: ExcalidrawTextElement | undefined = el.type === "text" ? el : sceneLabels.get(el.id);
      const text: ExcalidrawTextElement | undefined = want.type === "text" ? want : desiredLabels.get(want.id);
      if (have && text && have.originalText !== text.originalText) {
        update(have.id, { text: text.originalText, originalText: text.originalText });
        changed = true;
      }
    }
    if (changed) report.changed++;
  }
  // 지우는 요소에 묶인 글(상자 이름표, 화살표 글)도 지운다
  for (const el of scene) if (el.type === "text" && el.containerId && removed.has(el.containerId)) removed.add(el.id);

  // 새 요소. 새 그룹 바탕은 맨 앞(가장 아래), 나머지는 맨 뒤에 둔다. 상자에 묶인 글은 상자 바로 뒤에 둔다
  const sceneById = new Map(scene.map((e) => [e.id, e]));
  const onBoardId = new Map([...firstOnBoard].map(([key, el]) => [wanted.get(key)!.id, el.id])); // 있어야 할 요소 id → 보드 요소 id
  const fresh = desired.filter((d) => {
    const link = linkOf(d);
    return link !== null && !firstOnBoard.has(link.key);
  });
  report.added = fresh.length;
  if (report.added + report.removed + report.changed === 0) return { elements: scene, report };

  const freshIds = new Set(fresh.flatMap((d) => [d.id, ...(desiredLabels.has(d.id) ? [desiredLabels.get(d.id)!.id] : [])]));
  const place = (d: ExcalidrawElement): ExcalidrawElement[] => {
    const u: Updates = {};
    if (d.type === "arrow") {
      for (const side of ["startBinding", "endBinding"] as const) {
        const binding = d[side];
        const boardId = binding && onBoardId.get(binding.elementId);
        if (!binding || !boardId) continue;
        u[side] = { ...binding, elementId: boardId };
        const bound = (updates.get(boardId)?.boundElements as BoundElement[] | undefined) ?? sceneById.get(boardId)!.boundElements ?? [];
        if (!bound.some((b) => b.id === d.id)) update(boardId, { boundElements: [...bound, { id: d.id, type: "arrow" }] }); // 자기 참조는 두 끝이 같은 상자다
      }
    }
    // 보드에 이미 있는 화살표(사람이 지운 상자가 다시 생길 때)는 새 상자에 묶지 않는다
    if (d.boundElements?.some((b) => !freshIds.has(b.id))) u.boundElements = d.boundElements.filter((b) => freshIds.has(b.id));
    const label = desiredLabels.get(d.id);
    return [Object.keys(u).length ? ({ ...d, ...u } as ExcalidrawElement) : d, ...(label ? [label] : [])];
  };
  const isGroup = (d: ExcalidrawElement) => linkOf(d)!.key.startsWith("group:");
  const front = fresh.filter(isGroup).flatMap(place);
  const back = fresh.filter((d) => !isGroup(d)).flatMap(place);

  const kept = scene.flatMap((el) => {
    if (removed.has(el.id)) return [];
    const u: Updates = { ...updates.get(el.id) };
    if (el.type === "arrow" || el.type === "line") {
      if (el.startBinding && removed.has(el.startBinding.elementId)) u.startBinding = null;
      if (el.endBinding && removed.has(el.endBinding.elementId)) u.endBinding = null;
    }
    const bound = (u.boundElements as BoundElement[] | undefined) ?? el.boundElements;
    if (bound?.some((b) => removed.has(b.id))) u.boundElements = bound.filter((b) => !removed.has(b.id));
    return [Object.keys(u).length ? bump(el, u as Partial<typeof el>) : el];
  });
  return { elements: [...front, ...kept, ...back], report };
}

/**
 * 요소의 customData.daedalus.source만 from에서 to로 바꾼다. 다른 것(버전 포함)은 그대로다. 바꿀 것이 없으면 null.
 * 앱 밖 파일을 고칠 때 쓴다. Excalidraw의 복원·직렬화를 거치지 않아 이 앱이 못 읽는 요소도 그대로 남는다.
 */
export function relinkSource<T extends { customData?: Record<string, unknown> }>(elements: readonly T[], from: string, to: string): T[] | null {
  let found = false;
  const next = elements.map((el) => {
    if (linkOf(el)?.source !== from) return el;
    found = true;
    return { ...el, customData: { ...el.customData, daedalus: { ...(el.customData!.daedalus as object), source: to } } };
  });
  return found ? next : null;
}
