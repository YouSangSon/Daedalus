// draw.io 창 안에서 도는 앱의 코드. 그 창은 앱과 출처가 달라 바깥에서 만질 수 없으므로, 안에서 고치고 메시지로만 이야기한다 (DESIGN 43).
// vite.config.ts가 따로 묶어 draw.io의 첫 스크립트로 끼운다. 먼저 돌아야 저장소를 바꿔 두고 메시지를 draw.io보다 앞서 받는다.
import { blockReloadMenu } from "../app/contextMenu";
import { commandOf } from "../app/shortcuts";

type Method = (this: unknown, ...args: unknown[]) => unknown;

/** draw.io 내부 가운데 이 앱이 쓰는 것 */
interface DrawioUi {
  actions?: { get(name: string): { visible: boolean } | undefined };
  loadScratchpad(reload: boolean): void;
  editor: {
    graph: {
      cellEditor: { editByTyping: boolean; getEditingCell(): unknown };
      isEditing(): boolean;
      startEditingAtCell(cell: unknown): void;
      stopEditing(cancel: boolean): void;
      clearSelection(): void;
    };
  };
}
interface DrawioGlobals {
  EditorUi?: {
    prototype: {
      handleError?: Method;
      createLoadMessage?: Method;
      lastExportTheme?: string;
      isShortcutsSheetEnabled?: () => boolean;
    };
  };
  mxCellRenderer?: { defaultShapes: Record<string, { prototype: { shapePointerEvents: boolean } } | undefined> };
}

/** 앱이 보내는 메시지. load는 draw.io의 것이고 나머지는 여기서만 받는다 */
type FromApp = { action: "load" } | { action: "settle"; id: number; typing: boolean } | { action: "store"; key: string; value: string | null };

// 이 앱에서 오류로 끝나는 항목. 인쇄와 PDF는 새 창을 띄워야 하고, PlantUML은 받지 않는 파일(js/plantuml)이 있어야 한다.
// about은 draw.io의 버전이라 이 앱의 버전으로 보인다. 저장 후 나가기·수정본·다른 이름으로 저장은 할 일이 없는데 단축키 창에만 나온다
const HIDDEN_ACTIONS = ["print", "exportPdf", "plantUml", "about", "saveAndExit", "createRevision", "saveAs"];

// 앱과 같은 출처로 열리거나 창 전체로 열리면 이 안의 스크립트가 앱 명령에 닿는다. iframe의 sandbox가 빠져도 여기서 멈춘다
if (window.origin !== "null" || window.top === window) {
  window.stop();
  throw new Error("draw.io는 앱 안의 떼어 놓은 창에서만 엽니다");
}

const tell = (message: object) => window.parent.postMessage(JSON.stringify(message), "*");

// 이 출처에서는 저장소가 막혀 있다. 설정과 스크래치 패드는 앱이 맡아 두고 창 이름에 실어 준다(kept.ts)
const kept = new Map<string, string>(Object.entries(JSON.parse(window.name || "{}")));
Object.defineProperty(window, "localStorage", {
  value: {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem(key: string, value: string) {
      if (kept.get(key) === value) return;
      kept.set(key, value);
      tell({ event: "store", key, value });
    },
    removeItem(key: string) {
      if (kept.delete(key)) tell({ event: "store", key, value: null });
    },
    key: (i: number) => [...kept.keys()][i] ?? null,
    get length() {
      return kept.size;
    },
  },
});

blockReloadMenu(window);
// 앱 단축키는 바깥 창이 듣는다. 프레임 안에서 누른 키는 바깥으로 가지 않아 넘겨준다
window.addEventListener(
  "keydown",
  (e) => {
    const command = commandOf(e);
    if (!command || command.startsWith("zoom")) return; // 확대 키는 draw.io가 그림에 쓴다
    e.preventDefault();
    e.stopImmediatePropagation();
    const { key, code, ctrlKey, metaKey, shiftKey, altKey, repeat } = e;
    tell({ event: "key", key, code, ctrlKey, metaKey, shiftKey, altKey, repeat });
  },
  true,
);

let opened: DrawioUi | null = null;
let failed = false; // draw.io의 실패는 handleError 호출로만 드러난다

/** 앱에 맞게 draw.io를 고친다. 고정한 버전(scripts/fetch-drawio.sh)의 이름이 바뀌었으면 false */
function adapt() {
  const { EditorUi, mxCellRenderer } = window as unknown as DrawioGlobals;
  const ui = EditorUi?.prototype;
  const handleError = ui?.handleError;
  const createLoadMessage = ui?.createLoadMessage;
  if (!ui || typeof handleError !== "function" || typeof createLoadMessage !== "function") return false;
  ui.lastExportTheme = "light"; // 어두운 화면에서도 내보낼 그림은 밝은 색을 먼저 고른다. 대화상자에서 바꿀 수 있다
  // 도움말의 단축키 창. 공개 배포판은 꺼 두는데, 그러면 이 앱이 막는 새 창으로 간다
  ui.isShortcutsSheetEnabled = () => true;
  // 선만 눌리는 사람 모양은 다리 사이나 머리 옆을 두 번 누르면 글자 대신 도형 고르기 창이 뜬다. 네모 칸 전체를 누를 수 있게 한다
  for (const name of ["umlActor", "mermaidUsecaseActor"]) {
    const shape = mxCellRenderer?.defaultShapes[name];
    if (shape) shape.prototype.shapePointerEvents = true;
  }
  ui.handleError = function (...args) {
    failed = true;
    return handleError.apply(this, args);
  };
  // 앱으로 보낼 메시지(load, autosave)를 만들 때마다 불린다. 거기서 편집기를 받아 둔다
  ui.createLoadMessage = function (...args) {
    opened = this as DrawioUi;
    document.querySelector('a[href="https://github.com/jgraph/drawio"]')?.remove(); // 구석의 GitHub 단추. 웹사이트는 앱 안에서 열 수 없다
    for (const name of HIDDEN_ACTIONS) {
      const action = opened.actions?.get(name);
      if (action) action.visible = false;
    }
    return { ...(createLoadMessage.apply(this, args) as object), failed };
  };
  return true;
}

/** 쓰던 글자를 마무리해 autosave로 나가게 한다. typing이면 여기서 쓰던 중이라 이어 쓰게 한다. 쓰던 글자가 있었는지를 돌려준다. */
function finishTyping(typing: boolean) {
  const graph = opened?.editor.graph;
  if (!graph?.isEditing()) return false;
  const cell = graph.cellEditor.getEditingCell();
  failed = false;
  graph.stopEditing(false);
  if (failed) throw new Error("draw.io가 쓰던 글자를 마무리하지 못했습니다");
  // draw.io는 글자를 마무리하면 도형을 고른 채 초점을 가져간다. 그때 친 글자는 도형의 글자를 통째로 바꾼다.
  if (typing) {
    graph.cellEditor.editByTyping = true; // 없으면 draw.io가 나중에 전체를 선택한다
    graph.startEditingAtCell(cell);
    window.getSelection()?.collapseToEnd();
  } else graph.clearSelection();
  return true;
}

window.addEventListener("message", (e) => {
  if (e.source !== window.parent) return;
  const message: FromApp = JSON.parse(e.data);
  if (message.action === "load") {
    if (adapt()) return; // 이어서 draw.io가 연다
    tell({ event: "unsupported" });
  } else if (message.action === "settle") {
    const answer: { typed?: boolean; error?: string } = {};
    try {
      answer.typed = finishTyping(message.typing);
    } catch (e) {
      answer.error = String(e);
    }
    tell({ event: "settled", id: message.id, ...answer }); // 메시지는 순서대로 가므로 앞서 보낸 autosave가 먼저 닿는다
  } else if (message.action === "store") {
    // 다른 탭의 draw.io가 바꾼 것. 모르고 있으면 이 창이 다음에 저장할 때 그 내용을 지운다
    const { key, value } = message;
    if (value === null) kept.delete(key);
    else kept.set(key, value);
    if (key === ".scratchpad") opened?.loadScratchpad(true);
    else window.dispatchEvent(new StorageEvent("storage", { key, newValue: value }));
  }
  e.stopImmediatePropagation();
});
