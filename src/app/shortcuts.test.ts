import { expect, test, vi } from "vitest";
import { commandOf, erdCommandOf, isTrashKey, listenShortcuts, onCommand, tabFor } from "./shortcuts";
import { nextZoom } from "./zoom";

const press = (key: string, code: string, mods: Partial<Record<"ctrlKey" | "metaKey" | "shiftKey" | "altKey", boolean>> = {}) => ({
  key, code, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...mods,
});

test("Mac은 ⌘, Windows는 Ctrl이고 서로 바꿔 듣지 않는다", () => {
  const cmd = press("p", "KeyP", { metaKey: true });
  const ctrl = press("p", "KeyP", { ctrlKey: true });
  expect([commandOf(cmd, true), commandOf(ctrl, true)]).toEqual(["find", null]); // Mac의 Ctrl+P는 CodeMirror의 윗줄 이동이다
  expect([commandOf(ctrl, false), commandOf(cmd, false)]).toEqual(["find", null]);
});

test("한글 입력 상태에서도 듣고, 자판 배열이 다르면 글자를 따른다", () => {
  expect(commandOf(press("ㅔ", "KeyP", { metaKey: true }), true)).toBe("find");
  expect(commandOf(press("Process", "KeyS", { ctrlKey: true }), false)).toBe("save");
  expect(commandOf(press("w", "KeyZ", { ctrlKey: true }), false)).toBe("close"); // AZERTY
  expect(commandOf(press("z", "KeyW", { ctrlKey: true }), false)).toBe(null);
});

test("ERD 배치 되돌리기는 편집기의 실행 취소와 같은 키다", () => {
  const cmd = { metaKey: true }, ctrl = { ctrlKey: true }, shift = { shiftKey: true };
  expect([erdCommandOf(press("z", "KeyZ", cmd), true), erdCommandOf(press("Z", "KeyZ", { ...cmd, ...shift }), true)]).toEqual(["undo", "redo"]);
  expect([erdCommandOf(press("z", "KeyZ", ctrl), false), erdCommandOf(press("Z", "KeyZ", { ...ctrl, ...shift }), false), erdCommandOf(press("y", "KeyY", ctrl), false)]).toEqual(["undo", "redo", "redo"]);
  expect([erdCommandOf(press("f", "KeyF", cmd), true), erdCommandOf(press("ㄹ", "KeyF", ctrl), false), erdCommandOf(press("f", "KeyF", ctrl), true)]).toEqual(["findTable", "findTable", null]);
  expect([erdCommandOf(press("ㅋ", "KeyZ", cmd), true), erdCommandOf(press("Process", "KeyZ", ctrl), false)]).toEqual(["undo", "undo"]); // 한글 입력 상태
  expect([erdCommandOf(press("z", "KeyZ", ctrl), true), erdCommandOf(press("y", "KeyY", cmd), true), erdCommandOf(press("z", "KeyZ", { ...ctrl, altKey: true }), false), erdCommandOf(press("z", "KeyZ"), true)]).toEqual([null, null, null, null]);
  expect([commandOf(press("z", "KeyZ", cmd), true), commandOf(press("z", "KeyZ", ctrl), false)]).toEqual([null, null]); // 앱 전체에서 가로채면 다른 편집기의 실행 취소가 막힌다
});

test("종료는 Windows에서만 화면이 듣는다", () => {
  expect(commandOf(press("q", "KeyQ", { ctrlKey: true }), false)).toBe("quit");
  expect(commandOf(press("q", "KeyQ", { metaKey: true }), true)).toBe(null);
});

test("Shift나 Alt가 섞인 키는 편집기에 남긴다", () => {
  expect(commandOf(press("P", "KeyP", { metaKey: true, shiftKey: true }), true)).toBe(null);
  expect(commandOf(press("n", "KeyN", { ctrlKey: true, altKey: true }), false)).toBe(null);
  expect(commandOf(press("s", "KeyS"), true)).toBe(null);
});

test("Ctrl+Tab은 두 운영체제에서 같다", () => {
  for (const mac of [true, false]) {
    expect(commandOf(press("Tab", "Tab", { ctrlKey: true }), mac)).toBe("next");
    expect(commandOf(press("Tab", "Tab", { ctrlKey: true, shiftKey: true }), mac)).toBe("previous");
    expect(commandOf(press("Tab", "Tab"), mac)).toBe(null);
  }
});

test("목록 접기는 한국어 자판의 ₩ 자리에서도 듣는다", () => {
  expect(commandOf(press("\\", "Backslash", { ctrlKey: true }), false)).toBe("sidebar");
  expect(commandOf(press("₩", "Backslash", { metaKey: true }), true)).toBe("sidebar");
  expect(commandOf(press("\\", "Backslash", { metaKey: true, altKey: true }), true)).toBe(null); // CodeMirror의 들여쓰기
});

test("탭 이동은 평면도를 끼고 돌고, 9는 마지막 탭이다", () => {
  const tabs = ["a", "b"];
  expect([tabFor("next", tabs, null), tabFor("next", tabs, "b"), tabFor("previous", tabs, null)]).toEqual(["a", null, "b"]);
  expect([tabFor("tab1", tabs, "a"), tabFor("tab3", tabs, null), tabFor("tab4", tabs, null), tabFor("tab9", tabs, null)]).toEqual([null, "b", undefined, "b"]);
  expect(tabFor("save", tabs, null)).toBe(undefined);
});

test("확대는 자판마다 다른 + 자리에서 듣고, 그림 편집기 안에서는 넘긴다", () => {
  const cmd = { metaKey: true };
  expect([commandOf(press("=", "Equal", cmd), true), commandOf(press("+", "Equal", { ...cmd, shiftKey: true }), true), commandOf(press("+", "BracketRight", { ctrlKey: true }), false)]).toEqual(["zoomIn", "zoomIn", "zoomIn"]);
  expect([commandOf(press("-", "Minus", cmd), true), commandOf(press("0", "Digit0", cmd), true), commandOf(press("-", "Minus"), true)]).toEqual(["zoomOut", "zoomReset", null]);
  expect([nextZoom(1, "zoomIn"), nextZoom(2, "zoomIn"), nextZoom(0.8, "zoomOut"), nextZoom(1.5, "zoomReset")]).toEqual([1.1, 2, 0.8, 1]);
});

test("숫자패드는 NumLock이 켜졌을 때만 탭을 옮긴다", () => {
  expect(commandOf(press("1", "Numpad1", { ctrlKey: true }), false)).toBe("tab1");
  expect(commandOf(press("End", "Numpad1", { ctrlKey: true }), false)).toBe(null);
  expect(commandOf(press("&", "Digit1", { ctrlKey: true }), false)).toBe("tab1");
});

test("휴지통 키는 Mac에서 ⌘⌫, Windows에서 Delete다", () => {
  expect([isTrashKey(press("Backspace", "Backspace", { metaKey: true }), true), isTrashKey(press("Backspace", "Backspace"), true)]).toEqual([true, false]);
  expect([isTrashKey(press("Delete", "Delete"), false), isTrashKey(press("Delete", "Delete", { shiftKey: true }), false)]).toEqual([true, false]);
});

test("듣는 함수가 도는 중에 다시 등록돼도 한 번만 부른다", () => {
  // App은 그릴 때마다 다시 등록한다. 단축키가 화면을 바로 다시 그리면 그 일이 도는 중에 일어난다
  let press = (_: unknown) => {};
  listenShortcuts({ addEventListener: (_: string, run: typeof press) => (press = run) } as unknown as Window);
  vi.stubGlobal("document", { querySelector: () => null });
  let calls = 0;
  let stop = () => {};
  const listen = () => {
    stop = onCommand(() => {
      if (++calls > 5) throw new Error("끝없이 돈다");
      stop();
      listen();
    });
  };
  listen();
  press({ key: "Tab", code: "Tab", ctrlKey: true, metaKey: false, shiftKey: false, altKey: false, preventDefault() {}, stopImmediatePropagation() {} });
  stop();
  vi.unstubAllGlobals();
  expect(calls).toBe(1);
});
