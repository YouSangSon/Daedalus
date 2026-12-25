// 화이트보드 파일(.excalidraw) 읽기 (DESIGN 10). 저장은 Excalidraw의 serializeAsJSON이 맡는다.
import type { ImportedDataState } from "@excalidraw/excalidraw/data/types";

// serializeAsJSON("local")이 파일에 남기는 화면 상태. 나머지는 저장되지 않으므로 읽지도 않는다
const SAVED_STATE = ["viewBackgroundColor", "gridSize", "gridStep", "gridModeEnabled", "lockedMultiSelections"] as const;

/** 파일의 appState에서 저장 대상만 남긴다. 다른 도구가 getAppState()를 통째로 적으면 collaborators가 {}가 되어 Excalidraw가 그리다 멈춘다. */
export function savedState(appState: ImportedDataState["appState"]): ImportedDataState["appState"] {
  return Object.fromEntries(SAVED_STATE.flatMap((key) => (appState?.[key] == null ? [] : [[key, appState[key]]])));
}

const VERSION = 2; // 이 앱의 Excalidraw가 쓰는 파일 형식

/** 새 화이트보드 파일의 내용. Excalidraw가 저장하는 파일과 같은 모양이다. */
export const boardText = (elements: readonly unknown[] = []) =>
  JSON.stringify({ type: "excalidraw", version: VERSION, source: "daedalus", elements, appState: {}, files: {} }, null, 2);

/**
 * 디스크의 화이트보드 파일을 읽는다. 없거나 비었으면 빈 보드다.
 * 읽을 수 없으면(JSON이 아님, Excalidraw 파일이 아님, 이 앱보다 새 형식) null을 돌려준다. 부르는 쪽은 열지도 덮어쓰지도 않는다.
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
  const data = raw as { type?: unknown; version?: unknown; elements?: unknown; appState?: unknown };
  if (data.type !== "excalidraw") return null;
  if (Number(data.version) > VERSION) return null; // 열면 저장할 때 모르는 내용이 지워지고 버전도 내려간다
  if (data.elements != null && !Array.isArray(data.elements)) return null;
  if (data.appState != null && typeof data.appState !== "object") return null;
  return raw as ImportedDataState;
}
