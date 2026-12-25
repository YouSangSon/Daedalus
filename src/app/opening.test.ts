import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { markOpening, SETTLED_MS, takeStuckDoc } from "./opening";

beforeEach(() => {
  const store = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) });
  vi.useFakeTimers();
});
afterEach(() => (vi.useRealTimers(), vi.unstubAllGlobals()));

it("멈춰서 타이머가 돌지 못한 문서만 표시가 남는다", () => {
  markOpening("/w", "bomb.dbml");
  expect(takeStuckDoc("/other")).toBe(null);
  expect([takeStuckDoc("/w"), takeStuckDoc("/w")]).toEqual(["bomb.dbml", null]);
  markOpening("/w", "fine.dbml");
  vi.advanceTimersByTime(SETTLED_MS);
  expect(takeStuckDoc("/w")).toBe(null);
});

it("다른 문서로 옮기거나 제대로 끄면 바로 지운다", () => {
  markOpening("/w", "a.dbml")();
  expect(takeStuckDoc("/w")).toBe(null);
});
