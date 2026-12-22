// 화이트보드 파일(.excalidraw) 읽기 (DESIGN 10). 저장은 Excalidraw의 serializeAsJSON이 맡는다.
import type { ImportedDataState } from "@excalidraw/excalidraw/data/types";

/** 새 화이트보드 파일의 내용. Excalidraw가 저장하는 파일과 같은 모양이다. */
export const boardText = (elements: readonly unknown[] = []) =>
  JSON.stringify({ type: "excalidraw", version: 2, source: "daedalus", elements, appState: {}, files: {} }, null, 2);

/**
 * 디스크의 화이트보드 파일을 읽는다. 없거나 비었으면 빈 보드다.
 * 읽을 수 없으면(JSON이 아님, Excalidraw 파일이 아님) null을 돌려준다. 부르는 쪽은 열지도 덮어쓰지도 않는다.
 * 형식 검사는 Excalidraw의 isValidExcalidrawData와 같다. 요소 하나하나는 restoreElements()가 고친다.
 */
export function parseBoard(text: string | null): ImportedDataState | null {
  const body = text?.replace(/^﻿/, "").trim();
  if (!body) return {};
  let raw: unknown;
  try {
    raw = JSON.parse(body);
  } catch {
    return null;
  }
  if (typeof raw !== "object" || raw === null) return null;
  const data = raw as { type?: unknown; elements?: unknown; appState?: unknown };
  if (data.type !== "excalidraw") return null;
  if (data.elements != null && !Array.isArray(data.elements)) return null;
  if (data.appState != null && typeof data.appState !== "object") return null;
  return raw as ImportedDataState;
}
