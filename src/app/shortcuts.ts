// 앱 단축키. Mac은 ⌘, Windows는 Ctrl을 쓴다. 편집기(CodeMirror, Excalidraw, draw.io)가 쓰는 키와 겹치지 않게 골랐다 (DESIGN 34).
import type { ZoomStep } from "./zoom";

export type Command = "new" | "find" | "save" | "close" | "quit" | "next" | "previous" | "sidebar" | ZoomStep | `tab${number}`;

export const IS_MAC = navigator.platform.startsWith("Mac");

type Key = Pick<KeyboardEvent, "key" | "code" | "ctrlKey" | "metaKey" | "shiftKey" | "altKey">;

const LETTERS: Record<string, Command> = { n: "new", p: "find", s: "save", w: "close" };

const withCommandKey = (e: Key, mac: boolean) => (mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey);
// 한글 입력 상태에서는 key가 "ㅔ"나 "Process"로 온다. 그때만 자판의 자리(code)로 본다
const letterOf = (e: Key) => (/^[a-z]$/i.test(e.key) ? e.key : e.code.replace(/^Key/, "")).toLowerCase();

export function commandOf(e: Key, mac = IS_MAC): Command | null {
  if (e.altKey) return null; // Windows의 AltGr은 Ctrl+Alt로 온다
  if (e.key === "Tab") return e.ctrlKey && !e.metaKey ? (e.shiftKey ? "previous" : "next") : null;
  if (!withCommandKey(e, mac)) return null;
  // 자판에 따라 +가 Shift와 함께 온다
  if (e.key === "+" || e.code === "Equal" || e.code === "NumpadAdd") return "zoomIn";
  if (e.shiftKey) return null;
  if (e.key === "-") return "zoomOut";
  if (e.key === "0") return "zoomReset";
  // 프랑스 자판은 숫자 줄이 글자라 자리로 본다. 숫자패드는 NumLock을 끄면 화살표가 되므로 글자로 본다
  const digit = /^Digit([1-9])$/.exec(e.code)?.[1] ?? /^[1-9]$/.exec(e.key)?.[0];
  if (digit) return `tab${Number(digit)}`;
  if (e.code === "Backslash") return "sidebar"; // 한국어 자판은 글자가 ₩로 와서 자리로 본다. ⌘B는 draw.io의 굵게라 쓰지 않는다
  const letter = letterOf(e);
  if (letter === "q") return mac ? null : "quit"; // Mac은 메뉴가 듣는다
  return LETTERS[letter] ?? null;
}

/** ERD 그림의 단축키. 글 편집기와 같은 키라 앱 전체에서 듣지 않고, 보이는 ERD가 글 칸에 초점이 없을 때 듣는다. */
export function erdCommandOf(e: Key, mac = IS_MAC): "undo" | "redo" | "findTable" | null {
  if (e.altKey || !withCommandKey(e, mac)) return null;
  const letter = letterOf(e);
  if (letter === "f") return e.shiftKey ? null : "findTable";
  if (letter === "z") return e.shiftKey ? "redo" : "undo";
  return letter === "y" && !mac && !e.shiftKey ? "redo" : null; // Windows 편집기의 다시 하기는 Ctrl+Y다
}

/** 목록의 줄을 휴지통으로 보내는 키. Finder와 탐색기를 따른다. */
export const isTrashKey = (e: Key, mac = IS_MAC) =>
  !e.altKey && !e.shiftKey && !e.ctrlKey && (mac ? e.metaKey && e.key === "Backspace" : !e.metaKey && e.key === "Delete");

/** 화면에 보일 단축키 이름 */
export const keysFor = (mac: boolean) => ({
  new: mac ? "⌘N" : "Ctrl+N",
  find: mac ? "⌘P" : "Ctrl+P",
  save: mac ? "⌘S" : "Ctrl+S",
  close: mac ? "⌘W" : "Ctrl+W",
  next: mac ? "⌃Tab" : "Ctrl+Tab",
  previous: mac ? "⌃⇧Tab" : "Ctrl+Shift+Tab",
  plan: mac ? "⌘1" : "Ctrl+1",
  tabs: mac ? "⌘2 ~ ⌘8" : "Ctrl+2 ~ Ctrl+8",
  last: mac ? "⌘9" : "Ctrl+9",
  sidebar: mac ? "⌘\\" : "Ctrl+\\",
  undo: mac ? "⌘Z" : "Ctrl+Z",
  redo: mac ? "⇧⌘Z" : "Ctrl+Shift+Z",
  findTable: mac ? "⌘F" : "Ctrl+F",
  rename: "F2",
  trash: mac ? "⌘⌫" : "Delete",
  zoom: mac ? "⌘+  ⌘-  ⌘0" : "Ctrl++  Ctrl+-  Ctrl+0",
  quit: mac ? "⌘Q" : "Ctrl+Q",
});
export const KEYS = keysFor(IS_MAC);

/** ⌘1은 평면도, ⌘2부터 문서 탭, ⌘9는 브라우저처럼 마지막 탭이다. 없는 자리면 undefined. */
export function tabFor(command: Command, tabs: string[], shown: string | null): string | null | undefined {
  const all = [null, ...tabs];
  if (command === "next" || command === "previous") {
    return all[(all.indexOf(shown) + (command === "next" ? 1 : -1) + all.length) % all.length];
  }
  if (!command.startsWith("tab")) return undefined;
  const n = Number(command.slice(3));
  return all[n === 9 ? all.length - 1 : n - 1];
}

const listeners = new Set<(command: Command) => void>();
export function onCommand(listener: (command: Command) => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** 창의 단축키를 듣는다. draw.io는 iframe이라 키가 바깥으로 오지 않아 그 창에도 단다. */
export function listenShortcuts(target: Window) {
  target.addEventListener(
    "keydown",
    (e) => {
      const command = commandOf(e);
      if (!command) return;
      if (command.startsWith("zoom") && document.activeElement?.closest(".excalidraw, iframe")) return; // 그림 편집기는 같은 키로 그림을 확대한다
      // 할 일이 없어도 막는다. 두면 Windows의 WebView가 인쇄나 페이지 저장 창을 띄운다
      e.preventDefault();
      e.stopImmediatePropagation();
      if (command !== "quit" && !command.startsWith("zoom") && document.querySelector(".modal-backdrop, .menu-backdrop")) return; // 뒤의 화면을 바꾸지 않는다
      if (e.repeat && command !== "next" && command !== "previous") return; // 누르고 있어도 탭을 줄줄이 닫지 않는다
      [...listeners].forEach((run) => run(command)); // 부르는 동안 App이 다시 등록한다. Set을 그대로 돌면 새로 든 것까지 불러 끝나지 않는다
    },
    true,
  );
}
