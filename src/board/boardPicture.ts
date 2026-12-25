// 보드 파일의 내용을 그림으로 그린다. 비교 창이 쓴다 (DESIGN 43.2).
import { exportScene, getNonDeletedElements, restoreAppState, restoreElements } from "@excalidraw/excalidraw";
import { parseBoard, savedState } from "./boardFile";

/** 글꼴까지 든 SVG 파일. 빈 보드나 읽을 수 없는 파일이면 null */
export async function boardPicture(text: string): Promise<Blob | null> {
  const data = parseBoard(text);
  const elements = getNonDeletedElements(restoreElements(data?.elements ?? [], null, { deleteInvisibleElements: true }));
  if (!data || elements.length === 0) return null;
  const svg = await exportScene({ type: "svg", data: { elements, appState: restoreAppState(savedState(data.appState), null), files: data.files ?? {} } });
  return new Blob([new XMLSerializer().serializeToString(svg)], { type: "image/svg+xml" });
}
