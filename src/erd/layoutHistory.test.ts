import ELK from "elkjs/lib/elk.bundled.js";
import { expect, it } from "vitest";
import { autoLayout, estimateSize, serializeLayout, type LayoutFile } from "./layout";
import { NO_HISTORY, record, renameTable, travel, type History } from "./layoutHistory";
import type { ErdModel } from "./model";

const elk = new ELK();
const layoutNow = elk.layout.bind(elk);

const model: ErdModel = {
  tables: ["a", "b", "c", "d"].map((name) => ({ id: `public.${name}`, schema: "public", name, columns: [] })),
  refs: [], groups: [], notes: [], views: [],
};
const start: LayoutFile = {
  tables: { "public.a": { x: 0, y: 0 }, "public.b": { x: 400, y: 900 }, "public.c": { x: 800, y: 40 }, "public.d": { x: 33, y: 700 } },
  notes: { n: { x: 0, y: 1200, width: 200, height: 120 } },
};

/** 화면처럼 배치와 기록을 함께 들고 있는다. 조작 사이의 시간은 1초다. */
function session(layout = start) {
  let history: History = NO_HISTORY;
  let clock = 0;
  return {
    get layout() { return layout; },
    get steps() { return [history.past.length, history.future.length]; },
    do(change: Partial<LayoutFile>, after = 1000) {
      const next = { ...layout, ...change };
      history = record(history, layout, next, (clock += after));
      layout = next;
    },
    auto(change: Partial<LayoutFile>) { layout = { ...layout, ...change }; }, // 앱이 새 표를 놓는 것처럼 기록하지 않는 변경
    move(id: string, x: number, after?: number) { this.do({ tables: { ...layout.tables, [id]: { ...layout.tables[id], x } } }, after); },
    rename(from: string, to: string) {
      const { [from]: spot, ...rest } = layout.tables;
      layout = { ...layout, tables: { ...rest, [to]: spot } };
      history = renameTable(history, from, to);
    },
    go(way: "undo" | "redo", times = 1) {
      for (let i = 0; i < times; i++) {
        const done = travel(history, way, layout);
        if (!done) return false;
        history = done.history;
        layout = { ...layout, ...done.places };
      }
      return true;
    },
  };
}

it("세 번 옮기고 정렬하고 하나 더 옮긴 것을 다섯 번에 되돌리고 다섯 번에 다시 한다", async () => {
  const s = session();
  s.move("public.a", 50);
  s.move("public.b", 60);
  s.move("public.c", 70);
  s.do({ tables: await autoLayout(model, Object.fromEntries(model.tables.map((t) => [t.id, estimateSize(t)])), layoutNow) });
  s.move("public.d", 5000);
  const last = serializeLayout(s.layout);
  expect(s.steps).toEqual([5, 0]);
  expect(s.go("undo", 5)).toBe(true);
  expect(serializeLayout(s.layout)).toBe(serializeLayout(start));
  expect(s.go("undo")).toBe(false);
  expect(s.go("redo", 5)).toBe(true);
  expect(serializeLayout(s.layout)).toBe(last);
  expect(s.go("redo")).toBe(false);
});

it("100단계가 넘어도 처음까지 되돌린다", () => {
  const s = session();
  for (let i = 1; i <= 250; i++) s.move("public.a", i);
  expect(s.go("undo", 250)).toBe(true);
  expect(s.layout.tables).toEqual(start.tables);
});

it("여럿을 함께 옮긴 것은 한 단계이고, 메모의 자리와 크기도 되돌린다", () => {
  const s = session();
  s.do({ tables: { ...start.tables, "public.a": { x: 9, y: 9 }, "public.b": { x: 8, y: 8 } }, notes: { n: { x: 5, y: 5, width: 300, height: 90 } } });
  expect(s.steps).toEqual([1, 0]);
  s.go("undo");
  expect(s.layout).toEqual(start);
});

it("방향키를 누르고 있는 동안 같은 것을 옮긴 것은 한 단계로 합치고, 쉬었다 옮기거나 다른 것을 옮기면 나눈다", () => {
  const s = session();
  s.move("public.a", 5);
  for (let x = 10; x <= 100; x += 5) s.move("public.a", x, 40);
  expect(s.steps).toEqual([1, 0]);
  s.move("public.b", 1, 40);
  s.move("public.b", 2, 600);
  expect(s.steps).toEqual([3, 0]);
  s.go("undo", 3);
  expect(s.layout.tables).toEqual(start.tables);
});

it("되돌린 뒤 새로 옮기면 다시 할 것이 사라지고, 바뀐 것이 없는 조작은 기록하지 않는다", () => {
  const s = session();
  s.move("public.a", 5);
  s.go("undo");
  s.move("public.a", 0); // 제자리
  expect(s.steps).toEqual([0, 1]);
  s.move("public.b", 7);
  expect(s.steps).toEqual([1, 0]);
});

it("되돌려도 그 사이에 앱이 놓은 새 표와 화면 위치는 그대로다", () => {
  const s = session();
  s.move("public.a", 50);
  s.auto({ tables: { ...s.layout.tables, "public.new": { x: 1, y: 2 } }, viewport: { x: 3, y: 4, zoom: 2 } });
  s.go("undo");
  expect(s.layout).toEqual({ ...start, tables: { ...start.tables, "public.new": { x: 1, y: 2 } }, viewport: { x: 3, y: 4, zoom: 2 } });
});

it("정렬이 정리한 옛 표의 위치도 되돌리면 돌아오고, 다시 하면 또 없어진다", () => {
  const s = session();
  const { "public.d": gone, ...left } = start.tables;
  s.do({ tables: { ...left, "public.a": { x: 1, y: 1 } } });
  s.go("undo");
  expect(s.layout.tables["public.d"]).toEqual(gone);
  s.go("redo");
  expect(s.layout.tables).not.toHaveProperty("public.d");
});

it("이름이 바뀐 표는 새 이름의 위치를 되돌린다", () => {
  const s = session();
  s.move("public.a", 50);
  s.rename("public.a", "public.a2");
  s.go("undo");
  const { "public.a": spot, ...rest } = start.tables;
  expect(s.layout.tables).toEqual({ ...rest, "public.a2": spot });
});
