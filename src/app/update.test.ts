import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api } from "../api";
import { autoCheck, dailyVersion, DAY, isNewer, newerVersion, setAutoCheck } from "./update";

vi.mock("@tauri-apps/api/app", () => ({ getVersion: async () => "0.1.6" }));

test.each([
  ["v0.1.1", "0.1.0", true],
  ["v0.10.0", "0.9.9", true],
  ["1.0.0", "0.9.9", true],
  ["v0.1.0", "0.1.0", false],
  ["v0.9.9", "0.10.0", false],
  ["v0.2.0-beta", "0.1.0", false],
  ["", "0.1.0", false],
])("%s가 %s보다 새 버전인지: %s", (tag, current, expected) => {
  expect(isNewer(tag, current)).toBe(expected);
});

describe("스스로 하는 확인", () => {
  const T = Date.UTC(2026, 11, 25);
  let store: Map<string, string>;
  let managed: boolean;
  let answer: () => Response;
  let asked: number;
  beforeEach(() => {
    store = new Map();
    managed = false;
    asked = 0;
    answer = () => Response.json({ tag_name: "v0.2.0" });
    vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) });
    vi.stubGlobal("fetch", async () => (asked++, answer()));
    vi.spyOn(api, "updateCheckDisabled").mockImplementation(async () => managed);
  });
  afterEach(() => vi.unstubAllGlobals());

  test("하루에 한 번만 묻고, 그 사이 다시 켜도 찾은 새 버전을 알린다", async () => {
    expect(await dailyVersion(T)).toBe("0.2.0");
    expect(await dailyVersion(T + DAY - 1)).toBe("0.2.0");
    expect(asked).toBe(1);
    await dailyVersion(T + DAY);
    expect(asked).toBe(2);
  });

  test("사용자나 관리자가 끄면 요청이 없고, 직접 누른 확인은 된다", async () => {
    setAutoCheck(false);
    expect([await autoCheck(), await dailyVersion(T)]).toEqual(["off", null]);
    setAutoCheck(true);
    managed = true;
    expect([await autoCheck(), await dailyVersion(T)]).toEqual(["managed", null]);
    expect(asked).toBe(0);
    expect(await newerVersion(T)).toBe("0.2.0");
  });

  test("너무 자주 물었다는 답을 받으면 알려 준 시각까지 쉰다", async () => {
    const until = T + 5 * 60 * 60_000;
    answer = () => new Response("", { status: 403, headers: { "x-ratelimit-reset": String(until / 1000) } });
    await expect(dailyVersion(T)).rejects.toThrow("403");
    expect(await dailyVersion(until - 1)).toBe(null);
    expect(asked).toBe(1);
    answer = () => new Response("", { status: 429, headers: { "retry-after": "7200" } });
    await expect(dailyVersion(until)).rejects.toThrow("429");
    await dailyVersion(until + 7_199_000);
    expect(asked).toBe(2);
    await expect(dailyVersion(until + 7_200_000)).rejects.toThrow("429");
  });

  test("인터넷이 없으면 한 시간 뒤에 다시 해 보고, 시계가 되돌아가도 멈추지 않는다", async () => {
    answer = () => { throw new TypeError("Failed to fetch"); };
    await expect(dailyVersion(T)).rejects.toThrow();
    await dailyVersion(T + 60_000);
    expect(asked).toBe(1);
    await expect(dailyVersion(T + 60 * 60_000)).rejects.toThrow();
    await expect(dailyVersion(T - 30 * DAY)).rejects.toThrow();
    expect(asked).toBe(3);
  });
});
