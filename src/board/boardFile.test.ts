import { describe, expect, it } from "vitest";
import { parseBoard, savedState } from "./boardFile";

describe("화이트보드 파일 읽기", () => {
  it("없거나 빈 파일은 빈 보드다", () => {
    expect(parseBoard(null)).toEqual({});
    expect(parseBoard("﻿  \n")).toEqual({});
  });

  it("excalidraw.com이 저장한 형식을 그대로 읽는다", () => {
    const text = JSON.stringify({
      type: "excalidraw",
      version: 2,
      source: "https://excalidraw.com",
      elements: [{ id: "a", type: "rectangle" }],
      appState: { viewBackgroundColor: "#ffffff" },
      files: {},
    });
    expect(parseBoard(text)?.elements).toHaveLength(1);
  });

  it("Excalidraw 파일이 아니면 null이다", () => {
    expect(parseBoard("<<<<<<< HEAD\n{}")).toBeNull();
    expect(parseBoard("[]")).toBeNull();
    expect(parseBoard(JSON.stringify({ type: "excalidrawlib", libraryItems: [] }))).toBeNull();
    expect(parseBoard(JSON.stringify({ type: "excalidraw", elements: {} }))).toBeNull();
    expect(parseBoard(JSON.stringify({ type: "excalidraw", elements: [], appState: "x" }))).toBeNull();
  });

  it("이 앱보다 새 형식이면 열지 않는다", () => {
    expect(parseBoard(JSON.stringify({ type: "excalidraw", version: 3, elements: [] }))).toBeNull();
    expect(parseBoard(JSON.stringify({ type: "excalidraw", elements: [] }))).not.toBeNull();
  });

  it("저장 대상이 아닌 화면 상태는 읽지 않는다", () => {
    const appState = { viewBackgroundColor: "#fff", gridModeEnabled: false, gridSize: null, collaborators: {}, selectedElementIds: null };
    expect(savedState(appState as never)).toEqual({ viewBackgroundColor: "#fff", gridModeEnabled: false });
    expect(savedState(null)).toEqual({});
  });
});
