import ELK from "elkjs/lib/elk.bundled.js";
import { describe, expect, it } from "vitest";
import { autoLayout, carryRenamed, estimateSize, groupRect, parseLayout, placeNewNotes, placeNewTables, serializeLayout, type Rect, type Size, type XY } from "./layout";
import type { ErdModel, ErdRef, ErdTable } from "./model";

const elk = new ELK();
const layoutNow = elk.layout.bind(elk);

const table = (name: string, columns = 3): ErdTable => ({
  id: `public.${name}`,
  schema: "public",
  name,
  columns: Array.from({ length: columns }, (_, i) => ({
    name: `c${i}`, type: "int", pk: false, notNull: false, unique: false, increment: false,
  })),
});
const modelOf = (...names: string[]): ErdModel => ({ tables: names.map((n) => table(n)), refs: [], groups: [], notes: [], views: [] });
const sizesOf = (model: ErdModel) => Object.fromEntries(model.tables.map((t) => [t.id, estimateSize(t)]));

function overlaps(a: XY, as: Size, b: XY, bs: Size) {
  return a.x < b.x + bs.width && b.x < a.x + as.width && a.y < b.y + bs.height && b.y < a.y + as.height;
}
function expectNoOverlap(positions: Record<string, XY>, sizes: Record<string, Size>) {
  const ids = Object.keys(sizes);
  for (const a of ids) for (const b of ids) {
    if (a < b) expect(overlaps(positions[a], sizes[a], positions[b], sizes[b]), `${a} ↔ ${b}`).toBe(false);
  }
}

describe("위치 파일", () => {
  it("형식이 맞는 항목만 남긴다", () => {
    const text = JSON.stringify({
      version: 1,
      tables: { "public.a": { x: 1, y: 2 }, "public.b": { x: "1", y: 2 }, "public.c": null },
      viewport: { x: 0, y: 0, zoom: 0 },
    });
    expect(parseLayout(text)).toEqual({ tables: { "public.a": { x: 1, y: 2 } }, notes: {} });
  });

  it("없거나 빈 파일은 빈 배치, 읽을 수 없는 파일은 null이다(덮어쓰지 않게)", () => {
    expect(parseLayout(null)).toEqual({ tables: {}, notes: {} });
    expect(parseLayout("  \n")).toEqual({ tables: {}, notes: {} });
    const merged = '<<<<<<< HEAD\n{"version":1,"tables":{}}\n=======\n{"version":1,"tables":{}}\n>>>>>>> other\n';
    for (const text of ["{ not json", merged, "[]", '"x"', '{"version":3,"tables":{}}', '{"tables":{}}']) expect(parseLayout(text), text).toBeNull();
    expect(parseLayout('\uFEFF{"version":1,"tables":{"public.a":{"x":1,"y":2}}}')).toEqual({ tables: { "public.a": { x: 1, y: 2 } }, notes: {} });
  });

  it("저장하면 키 순서가 정렬되고 다시 읽어도 같다", () => {
    const layout = { tables: { "public.b": { x: 10.4, y: 0 }, "public.a": { x: 0, y: 5.6 } }, notes: {}, viewport: { x: 1, y: 2, zoom: 0.75 } };
    const text = serializeLayout(layout);
    expect(Object.keys(JSON.parse(text).tables)).toEqual(["public.a", "public.b"]);
    expect(parseLayout(text)).toEqual({
      tables: { "public.a": { x: 0, y: 6 }, "public.b": { x: 10, y: 0 } },
      notes: {},
      viewport: { x: 1, y: 2, zoom: 0.75 },
    });
  });

  it("메모 위치가 없으면 version 1로 써서 기존 파일이 한 글자도 바뀌지 않는다", () => {
    const before = '{\n  "version": 1,\n  "tables": {\n    "public.a": {\n      "x": 1,\n      "y": 2\n    }\n  },\n  "viewport": {\n    "x": 0,\n    "y": 0,\n    "zoom": 1\n  }\n}\n';
    expect(serializeLayout(parseLayout(before)!)).toBe(before);
  });

  it("메모 위치가 있으면 version 2로 쓰고, 1의 notes는 읽지 않는다", () => {
    const text = serializeLayout({ tables: {}, notes: { todo: { x: 480.4, y: 400, width: 200, height: 120.6 }, bad: { x: 0, y: 0, width: 0, height: 1 } } });
    expect(JSON.parse(text)).toEqual({ version: 2, tables: {}, notes: { bad: { x: 0, y: 0, width: 0, height: 1 }, todo: { x: 480, y: 400, width: 200, height: 121 } } });
    expect(parseLayout(text)).toEqual({ tables: {}, notes: { todo: { x: 480, y: 400, width: 200, height: 121 } } }); // 크기가 0인 항목은 버린다
    expect(parseLayout('{"version":1,"tables":{},"notes":{"todo":{"x":1,"y":2,"width":3,"height":4}}}')).toEqual({ tables: {}, notes: {} });
  });
});

describe("placeNewTables", () => {
  it("새 테이블이 없으면 저장된 위치를 그대로 돌려준다", () => {
    const model = modelOf("a");
    const saved = { "public.a": { x: 5, y: 5 } };
    expect(placeNewTables(model, saved, sizesOf(model))).toBe(saved);
  });

  it("저장된 위치는 움직이지 않고, 새 테이블은 아무것과도 겹치지 않는다", () => {
    const model = modelOf("a", "b", "n1", "n2", "n3", "n4", "n5", "n6", "n7", "n8");
    const saved = { "public.a": { x: 0, y: 0 }, "public.b": { x: 300, y: 40 }, "public.gone": { x: 9, y: 9 } };
    const sizes = sizesOf(model);
    const next = placeNewTables(model, saved, sizes);
    expect(next["public.a"]).toEqual(saved["public.a"]);
    expect(next["public.b"]).toEqual(saved["public.b"]);
    expect(next["public.gone"]).toEqual(saved["public.gone"]); // 텍스트에서 사라진 테이블의 위치도 남긴다
    expectNoOverlap(next, sizes);
  });
});

describe("carryRenamed", () => {
  const spot = { x: 5, y: 7 };
  const other = { x: 300, y: 0 };
  const saved = { "public.a": spot, "public.b": other };
  it("표 하나의 이름만 바뀌면 위치를 새 이름으로 옮긴다", () => {
    expect(carryRenamed(modelOf("a", "b"), modelOf("a2", "b"), saved)).toEqual({ "public.a2": spot, "public.b": other });
  });

  it.each<[string, ErdModel, ErdModel, Record<string, XY>]>([
    ["바뀐 표가 없다", modelOf("a", "b"), modelOf("a", "b"), saved],
    ["더하기만", modelOf("a"), modelOf("a", "c"), saved],
    ["지우기만", modelOf("a", "b"), modelOf("b"), saved],
    ["둘이 함께 바뀌었다", modelOf("a", "b"), modelOf("a2", "b2"), saved],
    ["컬럼 목록이 다르다", modelOf("a"), { ...modelOf(), tables: [table("a2", 4)] }, saved],
    ["새 이름의 위치가 이미 있다", modelOf("a"), modelOf("b"), saved],
    ["옛 표의 위치가 없다", modelOf("n"), modelOf("n2"), saved],
  ])("%s: 그대로 돌려준다", (_, prev, next, positions) => {
    expect(carryRenamed(prev, next, positions)).toBe(positions);
  });
});

describe("placeNewNotes", () => {
  it("위치가 없는 메모만 테이블과 메모 전부의 아래에 200×120으로 놓는다", () => {
    const model: ErdModel = { ...modelOf(), notes: [{ name: "kept", content: "" }, { name: "n1", content: "" }, { name: "n2", content: "" }] };
    const tables: Rect[] = [{ x: 0, y: 0, width: 300, height: 400 }];
    const saved = { kept: { x: 500, y: 300, width: 250, height: 300 } };
    const next = placeNewNotes(model, saved, tables);
    expect(next.kept).toBe(saved.kept);
    for (const name of ["n1", "n2"]) {
      expect(next[name]).toMatchObject({ width: 200, height: 120 });
      expect(next[name].y).toBeGreaterThanOrEqual(600); // 가장 아래(300 + 300)보다 아래
    }
    expect(overlaps(next.n1, next.n1, next.n2, next.n2)).toBe(false);
    expect(placeNewNotes(model, next, tables)).toBe(next);
  });

  it("메모 이름이 Object의 속성 이름(constructor, toString)이어도 숫자 위치를 받고 파일에 남는다", () => {
    const model: ErdModel = { ...modelOf(), notes: [{ name: "constructor", content: "" }, { name: "toString", content: "" }, { name: "todo", content: "" }] };
    const next = placeNewNotes(model, {}, [{ x: 0, y: 0, width: 300, height: 400 }]);
    const reread = parseLayout(serializeLayout({ tables: {}, notes: next }))!;
    for (const name of ["constructor", "toString", "todo"]) {
      expect(Number.isFinite(reread.notes[name]?.x)).toBe(true);
      expect(Number.isFinite(reread.notes[name]?.y)).toBe(true);
    }
  });
});

describe("autoLayout", () => {
  it("모든 테이블을 겹치지 않게 놓고, 텍스트에 없는 테이블은 결과에 없다", async () => {
    const model: ErdModel = {
      tables: ["users", "orders", "items", "logs"].map((n) => table(n, 4)),
      refs: [
        { id: "r1", ends: [{ table: "public.orders", columns: ["c0"], cardinality: "*" }, { table: "public.users", columns: ["c0"], cardinality: "1" }] },
        { id: "r2", ends: [{ table: "public.items", columns: ["c0"], cardinality: "*" }, { table: "public.orders", columns: ["c0"], cardinality: "1" }] },
        { id: "r3", ends: [{ table: "public.users", columns: ["c1"], cardinality: "*" }, { table: "public.users", columns: ["c0"], cardinality: "1" }] },
      ],
      groups: [],
      notes: [],
      views: [],
    };
    const sizes = sizesOf(model);
    const positions = await autoLayout(model, sizes, layoutNow);
    expect(Object.keys(positions).sort()).toEqual(model.tables.map((t) => t.id).sort());
    expectNoOverlap(positions, sizes);
  });

  it("같은 그룹의 표를 모아, 그룹 상자가 다른 표를 덮지 않는다", async () => {
    const names = ["users", "orders", "items", "logs", "plans", "audit"];
    const ref = (id: string, from: string, to: string): ErdRef => ({
      id,
      ends: [{ table: `public.${from}`, columns: ["c0"], cardinality: "*" }, { table: `public.${to}`, columns: ["c0"], cardinality: "1" }],
    });
    const model: ErdModel = {
      ...modelOf(...names),
      refs: [ref("r1", "orders", "users"), ref("r2", "items", "orders"), ref("r3", "logs", "users"), ref("r4", "audit", "plans"), ref("r5", "plans", "items")],
      groups: [{ name: "shop", tables: ["public.orders", "public.items", "public.audit"] }, { name: "ops", tables: ["public.logs", "public.plans"] }],
    };
    const sizes = sizesOf(model);
    const positions = await autoLayout(model, sizes, layoutNow);
    expect(Object.keys(positions).sort()).toEqual(model.tables.map((t) => t.id).sort());
    expectNoOverlap(positions, sizes);
    for (const g of model.groups) {
      const box = groupRect(g.tables.map((id) => ({ ...positions[id], ...sizes[id] })))!;
      for (const t of model.tables.filter((t) => !g.tables.includes(t.id))) {
        expect(overlaps(box, box, positions[t.id], sizes[t.id]), `${g.name} ↔ ${t.id}`).toBe(false);
      }
    }
  });
});
