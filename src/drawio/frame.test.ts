import { afterEach, describe, expect, it, vi } from "vitest";
import { IS_MAC } from "../app/shortcuts";

type Told = { event: string; [key: string]: unknown };

/** draw.io 창과 그 안의 draw.io를 흉내 낸다. */
function drawioWindow({ origin = "null", detached = true, name = "" } = {}) {
  const told: Told[] = [];
  const parent = { postMessage: (text: string) => told.push(JSON.parse(text)) };
  const window = Object.assign(new EventTarget(), { origin, parent, name, stop: vi.fn(), getSelection: () => null, top: parent as unknown });
  if (!detached) window.top = window;
  const seen: string[] = []; // draw.io까지 간 메시지
  const print = { visible: true };
  const typing = { cell: null as string | null, fails: false };
  class EditorUi {
    actions = { get: (action: string) => (action === "print" ? print : undefined) };
    loadScratchpad = vi.fn();
    editor = {
      graph: {
        cellEditor: { editByTyping: false, getEditingCell: () => typing.cell },
        isEditing: () => typing.cell !== null,
        startEditingAtCell: (cell: string) => (typing.cell = cell),
        stopEditing: () => {
          if (typing.fails) this.handleError();
          typing.cell = null;
          parent.postMessage(JSON.stringify({ event: "autosave" }));
        },
        clearSelection: vi.fn(),
      },
    };
    handleError() {}
    createLoadMessage(event: string) {
      return { event };
    }
  }
  /** 앱이 보낸 메시지. 이어서 draw.io의 처리기가 돈다 */
  const send = (message: object, source: unknown = parent) => window.dispatchEvent(Object.assign(new Event("message"), { data: JSON.stringify(message), source }));
  const start = async () => {
    vi.stubGlobal("window", window);
    vi.stubGlobal("document", { querySelector: () => null });
    vi.stubGlobal("StorageEvent", class extends Event {
      key: string;
      constructor(type: string, init: { key: string }) {
        super(type);
        this.key = init.key;
      }
    });
    vi.resetModules();
    await import("./frame");
    window.addEventListener("message", (e) => seen.push(JSON.parse((e as MessageEvent).data).action));
    Object.assign(window, { EditorUi });
  };
  const storage = () => (window as unknown as { localStorage: Storage }).localStorage;
  return { window, told, seen, print, typing, EditorUi, send, start, storage };
}

afterEach(() => vi.unstubAllGlobals());

describe("draw.io 창 안의 스크립트", () => {
  it("앱과 같은 출처이거나 창 전체로 열리면 draw.io를 돌리지 않는다", async () => {
    for (const wrong of [{ origin: "tauri://localhost" }, { detached: false }]) {
      const frame = drawioWindow(wrong);
      await expect(frame.start()).rejects.toThrow("떼어 놓은 창");
      expect(frame.window.stop).toHaveBeenCalled();
    }
  });

  it("읽다 실패했는지를 load에 적고, 이 앱에서 안 되는 메뉴를 숨긴다", async () => {
    const { start, send, seen, print, EditorUi } = drawioWindow();
    await start();
    send({ action: "load" });
    expect(seen).toEqual(["load"]); // draw.io가 이어서 연다
    const ui = new EditorUi();
    expect(ui.createLoadMessage("load")).toEqual({ event: "load", failed: false });
    expect(print.visible).toBe(false);
    ui.handleError();
    expect(ui.createLoadMessage("load")).toMatchObject({ failed: true });
  });

  it("draw.io의 이름이 바뀌어 실패를 알 수 없으면 열지 않고 알린다", async () => {
    const { start, send, seen, told, window } = drawioWindow();
    await start();
    Object.assign(window, { EditorUi: undefined });
    send({ action: "load" });
    expect(told).toEqual([{ event: "unsupported" }]);
    expect(seen).toEqual([]);
  });

  it("쓰던 글자를 마무리해 저장으로 보낸 뒤에 답한다", async () => {
    const { start, send, told, typing, seen, EditorUi } = drawioWindow();
    await start();
    send({ action: "load" });
    new EditorUi().createLoadMessage("load");
    typing.cell = "2";
    send({ action: "settle", id: 1, typing: false });
    expect(told).toEqual([{ event: "autosave" }, { event: "settled", id: 1, typed: true }]);
    send({ action: "settle", id: 2, typing: false });
    expect(told[told.length - 1]).toEqual({ event: "settled", id: 2, typed: false });
    expect(seen).toEqual(["load"]); // draw.io는 모르는 메시지에 오류를 띄운다
  });

  it("여기서 쓰던 중이면 마무리한 뒤 이어 쓰게 한다", async () => {
    const { start, send, typing, EditorUi } = drawioWindow();
    await start();
    send({ action: "load" });
    new EditorUi().createLoadMessage("load");
    typing.cell = "2";
    send({ action: "settle", id: 1, typing: true });
    expect(typing.cell).toBe("2");
  });

  it("글자를 마무리하지 못하면 이유를 답한다", async () => {
    const { start, send, told, typing, EditorUi } = drawioWindow();
    await start();
    send({ action: "load" });
    new EditorUi().createLoadMessage("load");
    Object.assign(typing, { cell: "2", fails: true });
    send({ action: "settle", id: 1, typing: false });
    expect(told[told.length - 1]).toMatchObject({ event: "settled", id: 1, error: expect.stringContaining("마무리하지 못했습니다") });
  });

  it("앱 단축키만 바깥 창으로 넘긴다", async () => {
    const { start, window, told } = drawioWindow();
    await start();
    const reached = vi.fn();
    window.addEventListener("keydown", reached);
    const press = (key: string, code: string) =>
      window.dispatchEvent(Object.assign(new Event("keydown", { cancelable: true }), { key, code, ctrlKey: !IS_MAC, metaKey: IS_MAC, shiftKey: false, altKey: false, repeat: false }));
    expect(press("s", "KeyS")).toBe(false); // 브라우저의 "페이지 저장"이 뜨지 않는다
    expect(told).toEqual([expect.objectContaining({ event: "key", key: "s", code: "KeyS" })]);
    expect(reached).not.toHaveBeenCalled();
    press("b", "KeyB"); // draw.io의 굵게
    expect(told).toHaveLength(1);
    expect(reached).toHaveBeenCalledOnce();
  });

  it("설정은 창 이름에서 읽고, 바뀐 것만 앱에 맡긴다", async () => {
    const { start, storage, told } = drawioWindow({ name: JSON.stringify({ ".drawio-config": "a" }) });
    await start();
    expect(storage().getItem(".drawio-config")).toBe("a");
    expect([storage().length, storage().key(0), storage().getItem("없음")]).toEqual([1, ".drawio-config", null]);
    storage().setItem(".drawio-config", "a");
    storage().removeItem("없음");
    expect(told).toEqual([]);
    storage().setItem(".drawio-config", "b");
    storage().removeItem(".drawio-config");
    expect(told).toEqual([
      { event: "store", key: ".drawio-config", value: "b" },
      { event: "store", key: ".drawio-config", value: null },
    ]);
  });

  it("다른 탭의 draw.io가 바꾼 설정과 스크래치 패드를 받는다. 앱이 보낸 것만 듣는다", async () => {
    const { start, send, window, storage, told, EditorUi } = drawioWindow();
    await start();
    send({ action: "load" });
    const ui = new EditorUi();
    ui.createLoadMessage("load");
    const changed: string[] = [];
    window.addEventListener("storage", (e) => changed.push((e as StorageEvent).key!));
    send({ action: "store", key: ".drawio-config", value: "b" });
    send({ action: "store", key: ".scratchpad", value: "<mxlibrary>[]</mxlibrary>" });
    expect([storage().getItem(".drawio-config"), storage().getItem(".scratchpad")]).toEqual(["b", "<mxlibrary>[]</mxlibrary>"]);
    expect(changed).toEqual([".drawio-config"]);
    expect(ui.loadScratchpad).toHaveBeenCalledWith(true);
    expect(told).toEqual([]); // 받은 것을 되돌려 보내지 않는다
    send({ action: "store", key: ".drawio-config", value: "c" }, {});
    expect(storage().getItem(".drawio-config")).toBe("b");
  });
});
