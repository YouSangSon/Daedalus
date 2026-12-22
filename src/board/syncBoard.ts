// 보드의 "ERD에서 갱신"과, ERD를 옮긴 뒤 보드의 연결 경로 고치기 (DESIGN 26.3).
// 계획 자체는 bridge/boardSync.ts의 순수 함수가 세운다. 여기서는 원본을 읽고, 골격을 요소로 바꾸고, 바뀐 글의 크기를 잰다.
import { convertToExcalidrawElements, newElementWith, restoreElements } from "@excalidraw/excalidraw";
import type { ExcalidrawElement, ExcalidrawTextElement } from "@excalidraw/excalidraw/element/types";
import { api } from "../api";
import { freezeTabs, isTabUnsaved, reloadTabs, thawTabs } from "../app/useDocument";
import { desiredRects, planSync, relinkSource, unitsOf, type SyncReport } from "../bridge/boardSync";
import { erdToBoard } from "../bridge/erdToBoard";
import { liveErdText } from "../erd/ErdEditor";
import { parseInWorker } from "../erd/parseClient";
import { parseBoard } from "./boardFile";

export type SyncPlan =
  | { status: "ready"; elements: readonly ExcalidrawElement[]; report: SyncReport }
  | { status: "missing"; source: string } // 원본 .dbml이 디스크에 없다
  | { status: "failed"; message: string };

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/**
 * 보드의 연결 단위마다 원본 ERD를 읽어 갱신 계획을 이어 붙인다. 적용은 부르는 쪽이 updateScene 한 번으로 한다.
 * 원본 ERD가 탭에 열려 있으면 편집기의 지금 텍스트를, 아니면 디스크를 읽는다.
 * 파싱에 실패하거나 연결의 보기가 DBML에 없으면 갱신하지 않는다. 보드 쪽에는 "마지막으로 성공한 그림"이 없다.
 */
export async function planBoardSync(scene: readonly ExcalidrawElement[]): Promise<SyncPlan> {
  let elements = scene;
  const report: SyncReport = { added: 0, removed: 0, changed: 0 };
  for (const unit of unitsOf(scene)) {
    let text: string | undefined;
    try {
      text = liveErdText(unit.source) ?? (await api.readDoc(unit.source))?.text;
    } catch (e) {
      return { status: "failed", message: `원본 ERD ${unit.source}를 읽지 못했습니다: ${message(e)}` };
    }
    if (text === undefined) return { status: "missing", source: unit.source };
    const parsed = await parseInWorker(text);
    if (!parsed.ok) {
      const [first] = parsed.diagnostics;
      return { status: "failed", message: `${unit.source}에 DBML 오류가 있어 갱신하지 않았습니다(${first.from.line}번째 줄: ${first.message})` };
    }
    let desired: readonly ExcalidrawElement[];
    try {
      const { boxes, notes } = desiredRects(parsed.model, unit, elements);
      desired = convertToExcalidrawElements(erdToBoard(parsed.model, boxes, notes, unit));
    } catch (e) {
      return { status: "failed", message: `${unit.source}: ${message(e)}` };
    }
    const planned = planSync(elements, desired, unit);
    elements = planned.elements;
    report.added += planned.report.added;
    report.removed += planned.report.removed;
    report.changed += planned.report.changed;
  }
  return { status: "ready", elements: elements === scene ? scene : fitTexts(scene, elements), report };
}

const BOUND_TEXT_PADDING = 5; // Excalidraw가 상자와 묶인 글 사이에 두는 여백

/**
 * 글이 바뀐 글 요소의 줄바꿈과 크기를 Excalidraw로 다시 잰다(restoreElements의 refreshDimensions).
 * 상자보다 길어지면 상자 높이를 늘린다. 사람이 상자에 글을 칠 때 Excalidraw가 하는 것과 같다.
 */
function fitTexts(scene: readonly ExcalidrawElement[], elements: readonly ExcalidrawElement[]) {
  const before = new Map(scene.map((e) => [e.id, e]));
  const byId = new Map(elements.map((e) => [e.id, e]));
  const grow = new Map<string, number>();
  const fitted = elements.map((el) => {
    const old = before.get(el.id);
    if (el.type !== "text" || old?.type !== "text" || old.originalText === el.originalText) return el;
    const container = el.containerId ? byId.get(el.containerId) : undefined;
    const measured = restoreElements(container ? [container, el] : [el], null, { repairBindings: true, refreshDimensions: true })
      .find((e) => e.id === el.id) as ExcalidrawTextElement;
    const need = measured.height + BOUND_TEXT_PADDING * 2;
    if (container && need > container.height) grow.set(container.id, need);
    return { ...el, text: measured.text, x: measured.x, y: measured.y, width: measured.width, height: measured.height };
  });
  return grow.size === 0 ? fitted : fitted.map((el) => (grow.has(el.id) ? newElementWith(el, { height: grow.get(el.id)! }) : el));
}

/** 원본을 다시 고른다: 그 원본의 연결 요소를 장면 안에서 모두 바꾼다. 버전을 올려 실행 취소할 수 있다. 바꿀 것이 없으면 null. */
export function repointScene(scene: readonly ExcalidrawElement[], from: string, to: string) {
  const next = relinkSource(scene, from, to);
  return next && next.map((el, i) => (el === scene[i] ? el : newElementWith(scene[i], { customData: el.customData })));
}

/**
 * ERD를 옮긴 뒤(move_doc 성공 뒤) 보드의 연결 경로를 고친다. 고치지 못한 보드의 경로를 돌려준다. 그 보드는 "다시 고르기"로 잇는다.
 * root는 옮길 때의 작업 폴더다. 그 사이 다른 폴더를 열었으면 저장이 거부된다.
 * 열린 보드는 저장하고 멈춘 뒤 디스크를 고치고 다시 읽는다. 메모리의 장면이 나중에 저장되며 고침을 덮거나 충돌 배너를 띄우지 않게 하기 위해서다.
 */
export async function relinkBoards(boards: string[], openTabs: string[], from: string, to: string, root: string): Promise<string[]> {
  const needle = JSON.stringify(from); // 이 문자열이 없는 파일은 해석하지 않는다(이미지가 든 큰 보드). \uXXXX로 쓴 파일은 건너뛰어진다
  const skipped: string[] = [];
  for (const board of boards) {
    const open = openTabs.includes(board);
    if (open) {
      // 옛 경로가 없는 열린 보드는 멈추지 않는다. 저장하지 못한 무관한 보드를 "고치지 못함"으로 알리지 않기 위해서다
      const before = await api.readDoc(board).catch(() => null);
      if (before && !before.text.includes(needle)) continue;
      if ((await freezeTabs([board])) !== null) {
        skipped.push(board); // 저장하지 못한 내용이 있다. 다시 읽으면 그 내용을 버린다
        continue;
      }
    }
    let relinked = false;
    try {
      const snapshot = await api.readDoc(board);
      if (!snapshot?.text.includes(needle)) continue;
      const data = parseBoard(snapshot.text);
      // Excalidraw의 복원·직렬화를 거치지 않는다. 거치면 이 앱이 못 읽는 요소가 사라질 수 있다
      const elements = data?.elements && relinkSource(data.elements, from, to);
      if (!elements) continue;
      const saved = await api.saveDoc(board, JSON.stringify({ ...data, elements }, null, 2), snapshot.version, root);
      if (saved.status === "conflict") skipped.push(board);
      else relinked = true;
    } catch {
      skipped.push(board);
    } finally {
      // 멈춘 사이에 그린 것이 있으면 다시 읽지 않는다. 풀면 저장이 충돌로 멈춰 사용자가 고른다
      if (open) await (relinked && !isTabUnsaved(board) ? reloadTabs([board]) : thawTabs([board]));
    }
  }
  return skipped;
}
