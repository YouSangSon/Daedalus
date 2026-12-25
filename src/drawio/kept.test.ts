import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { keep, readKept } from "./kept";

// 스크래치 패드(IndexedDB)는 Node에 없어 실제 브라우저에서 확인했다. 여기서는 읽지 못하는 경우만 본다
let store: Record<string, string>;
beforeEach(() => {
  store = { "daedalus.tabs:/ws": "앱의 기록", ".drawio-config": "{}" };
  const methods = { setItem: (k: string, v: string) => (store[k] = v), removeItem: (k: string) => delete store[k] };
  vi.stubGlobal("localStorage", Object.defineProperties(store, Object.fromEntries(Object.entries(methods).map(([k, value]) => [k, { value }]))));
  vi.spyOn(console, "warn").mockImplementation(() => {}); // Tauri가 없어 오류 기록이 실패한다
});
afterEach(() => vi.unstubAllGlobals());

describe("draw.io의 설정 맡아 두기", () => {
  it("draw.io에 앱의 기록을 보이지 않고, 스크래치 패드를 읽지 못해도 연다", async () => {
    expect(JSON.parse(await readKept())).toEqual({ ".drawio-config": "{}" });
  });

  it("draw.io의 설정만 고치고 지운다", async () => {
    await keep(".drawio-config", "새 설정");
    await keep("daedalus.tabs:/ws", "가로챈 값");
    await keep("daedalus.tabs:/ws", null);
    expect(store).toEqual({ "daedalus.tabs:/ws": "앱의 기록", ".drawio-config": "새 설정" });
    await keep(".drawio-config", null);
    expect(store).toEqual({ "daedalus.tabs:/ws": "앱의 기록" });
  });

  it("앱의 기록이 쓸 자리를 다 채우지 못하게 한다", async () => {
    const half = "x".repeat(600_000);
    await keep(".drawio-a", half);
    await keep(".drawio-a", half); // 같은 것을 고쳐 쓰는 것은 더 쓰는 것이 아니다
    await expect(keep(".drawio-b", half)).rejects.toThrow("너무 큽니다");
    expect(store).not.toHaveProperty([".drawio-b"]);
  });
});
