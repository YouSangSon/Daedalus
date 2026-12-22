import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import { describe, expect, it } from "vitest";
import { parseDbml } from "../erd/parse";
import { desiredRects, linkOf, planSync, relinkSource, unitsOf } from "./boardSync";
import { BOX_HEIGHT } from "./erdToBoard";

// Excalidraw 요소 중 갱신이 보는 필드만 채운다. 실제 요소는 Excalidraw 런타임이 만들어 Node 테스트에서 쓸 수 없다.
type Fields = Record<string, unknown>;
let seq = 0;
const el = (fields: Fields) =>
  ({ id: `e${++seq}`, type: "rectangle", x: 0, y: 0, width: 200, height: 60, angle: 0, version: 1, versionNonce: 0, isDeleted: false,
    boundElements: null, strokeColor: "#1e1e1e", backgroundColor: "transparent", locked: false, ...fields }) as unknown as ExcalidrawElement;
const SOURCE = "erd/shop.dbml";
const link = (key: string, view?: string) => ({ customData: { daedalus: { source: SOURCE, key, ...(view !== undefined && { view }) } } });
const box = (key: string, fields: Fields = {}) => el({ ...link(key), ...fields });
const label = (container: ExcalidrawElement, text: string, fields: Fields = {}) =>
  el({ type: "text", containerId: container.id, text, originalText: text, ...fields });
const arrow = (key: string | null, from: ExcalidrawElement, to: ExcalidrawElement, heads: [string, string] = ["cardinality_many", "cardinality_one"]) =>
  el({ type: "arrow", ...(key && link(key)), startBinding: { elementId: from.id, fixedPoint: [1, 0.5], mode: "orbit" },
    endBinding: { elementId: to.id, fixedPoint: [0, 0.5], mode: "orbit" }, startArrowhead: heads[0], endArrowhead: heads[1] });
/** 상자에 묶인 글·화살표를 상자의 boundElements에 적는다(Excalidraw가 하는 대로) */
const bind = (container: ExcalidrawElement, ...bound: ExcalidrawElement[]) =>
  ({ ...container, boundElements: bound.map((b) => ({ id: b.id, type: b.type as "text" | "arrow" })) }) as ExcalidrawElement;
const ref = "ref:public.orders(user_id)~public.users(id)";
const unit = { source: SOURCE };
const byId = (elements: readonly ExcalidrawElement[], id: string) => elements.find((e) => e.id === id);

describe("planSync", () => {
  it("보드와 ERD에 모두 있으면 위치·크기·색은 보드 것을 두고 메모 글과 화살표 머리만 바꾼다", () => {
    const users = box("table:public.users", { x: 500, y: 300, width: 320, backgroundColor: "#ffc9c9" }); // 사람이 옮기고 키우고 칠함
    const orders = box("table:public.orders");
    const usersLabel = label(users, "users");
    const todo = box("note:todo", { height: 120 });
    const todoLabel = label(todo, "옛 메모");
    const line = arrow(ref, orders, users, ["cardinality_many", "cardinality_one"]);
    const scene = [bind(users, usersLabel, line), usersLabel, bind(orders, line), bind(todo, todoLabel), todoLabel, line];

    const dUsers = box("table:public.users");
    const dOrders = box("table:public.orders");
    const dTodo = box("note:todo");
    const dTodoLabel = label(dTodo, "새 메모");
    const dLine = arrow(ref, dOrders, dUsers, ["cardinality_zero_or_many", "cardinality_one"]);
    const desired = [dUsers, label(dUsers, "users"), dOrders, bind(dTodo, dTodoLabel), dTodoLabel, dLine];

    const { elements, report } = planSync(scene, desired, unit);
    expect(report).toEqual({ added: 0, removed: 0, changed: 2 });
    expect(elements.map((e) => e.id)).toEqual(scene.map((e) => e.id));
    expect(byId(elements, users.id)).toBe(scene[0]); // 옮긴 위치, 키운 크기, 바꾼 색이 그대로
    expect(byId(elements, todoLabel.id)).toMatchObject({ text: "새 메모", originalText: "새 메모", version: 2 });
    expect(byId(elements, line.id)).toMatchObject({ startArrowhead: "cardinality_zero_or_many", endArrowhead: "cardinality_one", version: 2 });
  });

  it("상자 너비만 바꿔 줄바꿈만 달라진 메모와 머리가 같은 화살표는 바뀌지 않아 같은 배열을 돌려준다", () => {
    const users = box("table:public.users");
    const orders = box("table:public.orders");
    const todo = box("note:todo", { width: 90 });
    const todoLabel = label(todo, "결제 재시도\n정리", { originalText: "결제 재시도 정리" });
    const line = arrow(ref, orders, users);
    const scene = [users, orders, bind(todo, todoLabel), todoLabel, line];
    const dUsers = box("table:public.users");
    const dOrders = box("table:public.orders");
    const dTodo = box("note:todo");
    const desired = [dUsers, dOrders, dTodo, label(dTodo, "결제 재시도 정리"), arrow(ref, dOrders, dUsers)];

    const { elements, report } = planSync(scene, desired, unit);
    expect(report).toEqual({ added: 0, removed: 0, changed: 0 });
    expect(elements).toBe(scene);
  });

  it("ERD에만 있으면 새로 만들고, 새 화살표는 보드에 있는 상자에 다시 묶는다. 새 그룹 바탕은 맨 앞에 둔다", () => {
    const users = box("table:public.users", { x: 500 });
    const scene = [users];
    const dUsers = box("table:public.users");
    const dOrders = box("table:public.orders");
    const dOrdersLabel = label(dOrders, "orders");
    const dLine = arrow(ref, dOrders, dUsers);
    const dGroup = box("group:shop");
    const desired = [dGroup, bind(dUsers, dLine), bind(dOrders, dOrdersLabel, dLine), dOrdersLabel, dLine];

    const { elements, report } = planSync(scene, desired, unit);
    expect(report).toEqual({ added: 3, removed: 0, changed: 0 });
    expect(elements.map((e) => e.id)).toEqual([dGroup.id, users.id, dOrders.id, dOrdersLabel.id, dLine.id]);
    const added = byId(elements, dLine.id) as ExcalidrawElement & { startBinding: { elementId: string }; endBinding: { elementId: string } };
    expect(added.endBinding.elementId).toBe(users.id); // 보드의 users 상자
    expect(added.startBinding.elementId).toBe(dOrders.id); // 함께 새로 만든 상자
    expect(byId(elements, users.id)).toMatchObject({ x: 500, boundElements: [{ id: dLine.id, type: "arrow" }], version: 2 });
  });

  it("보드에만 있으면 지우고 묶인 이름표 글도 지운다. 사람이 그려 그 상자에 묶은 화살표는 묶음만 푼다", () => {
    const users = box("table:public.users");
    const old = box("table:public.old");
    const oldLabel = label(old, "old");
    const linked = arrow("ref:public.old(user_id)~public.users(id)", old, users);
    const drawn = arrow(null, users, old); // 연결 표시가 없다
    const scene = [bind(users, linked, drawn), bind(old, oldLabel, linked, drawn), oldLabel, linked, drawn];
    const desired = [box("table:public.users")];

    const { elements, report } = planSync(scene, desired, unit);
    expect(report).toEqual({ added: 0, removed: 2, changed: 0 });
    expect(elements.map((e) => e.id)).toEqual([users.id, drawn.id]);
    expect(byId(elements, drawn.id)).toMatchObject({ startBinding: { elementId: users.id }, endBinding: null });
    expect(byId(elements, users.id)!.boundElements).toEqual([{ id: drawn.id, type: "arrow" }]);
  });

  it("연결 표시가 없는 요소와 다른 보기·다른 원본에서 온 요소는 건드리지 않는다", () => {
    const mine = box("table:public.gone");
    const drawn = el({});
    const otherView = box("table:public.gone", link("table:public.gone", "money"));
    const otherSource = el({ customData: { daedalus: { source: "other.dbml", key: "table:public.gone" } } });
    const scene = [mine, drawn, otherView, otherSource];

    const { elements, report } = planSync(scene, [], unit);
    expect(report).toEqual({ added: 0, removed: 1, changed: 0 });
    expect(elements).toEqual([drawn, otherView, otherSource]);
    expect(elements[1]).toBe(otherView);
  });

  it("사람이 복제한 같은 키의 요소는 모두 둘 다 있음으로 다뤄, 다시 만들지 않고 둘 다 글을 바꾼다", () => {
    const a = box("note:todo");
    const aLabel = label(a, "옛 메모");
    const b = box("note:todo", { x: 400 });
    const bLabel = label(b, "옛 메모");
    const scene = [bind(a, aLabel), aLabel, bind(b, bLabel), bLabel];
    const d = box("note:todo");
    const dLabel = label(d, "새 메모");

    const { elements, report } = planSync(scene, [bind(d, dLabel), dLabel], unit);
    expect(report).toEqual({ added: 0, removed: 0, changed: 2 });
    expect(elements.filter((e) => e.type === "text").map((e) => (e as { text: string }).text)).toEqual(["새 메모", "새 메모"]);
  });
});

describe("desiredRects", () => {
  const parsed = parseDbml("Table users {\n id int [pk]\n}\nTable orders {\n id int [pk]\n user_id int\n}\nNote todo {\n 'x'\n}\n");
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.diagnostics));
  const model = parsed.model;

  it("보드에 있는 상자는 지금 사각형을, 없는 것은 보드의 모든 요소 아래 빈 줄을 쓴다(ERD 위치 파일은 읽지 않는다)", () => {
    const users = box("table:public.users", { x: 100, y: 50, width: 260, height: 90 });
    const drawn = el({ x: 0, y: 0, width: 50, height: 400 }); // 사람이 그린 큰 도형. 새 상자는 이것보다 아래다
    const { boxes, notes } = desiredRects(model, unit, [users, drawn]);
    expect(boxes["public.users"]).toEqual({ x: 100, y: 50, width: 260, height: 90 });
    expect(boxes["public.orders"].y).toBeGreaterThan(400);
    expect(boxes["public.orders"].height).toBe(BOX_HEIGHT);
    expect(notes.todo.y).toBeGreaterThan(400);
    expect(notes.todo).toMatchObject({ width: 200, height: 120 });
  });

  it("연결의 보기가 DBML에 없으면 던진다", () => {
    expect(() => desiredRects(model, { source: SOURCE, view: "gone" }, [])).toThrow(/gone/);
  });

  it("표도 메모도 없으면(빈 파일 등) 던진다. 빈 모델과 맞추면 연결 요소가 모두 지워진다", () => {
    const empty = parseDbml("");
    if (!empty.ok) throw new Error(JSON.stringify(empty.diagnostics));
    expect(() => desiredRects(empty.model, unit, [box("table:public.users")])).toThrow(/표도 메모도/);
  });
});

describe("연결 표시", () => {
  it("모양이 맞지 않는 customData는 연결되지 않은 요소로 본다", () => {
    expect(linkOf({ customData: { daedalus: { source: "a.dbml", key: "table:public.a" } } })).toEqual({ source: "a.dbml", key: "table:public.a" });
    expect(linkOf({ customData: { daedalus: { source: "a.dbml", key: 1 } } })).toBeNull();
    expect(linkOf({ customData: { daedalus: { source: "a.dbml", key: "k", view: 3 } } })).toBeNull();
    expect(linkOf({ customData: { other: true } })).toBeNull();
    expect(linkOf({})).toBeNull();
  });

  it("단위는 원본과 보기의 쌍이다", () => {
    const units = unitsOf([box("table:a"), box("table:b"), box("table:a", link("table:a", "money")), el({})]);
    expect(units).toEqual([{ source: SOURCE }, { source: SOURCE, view: "money" }]);
  });

  it("relinkSource는 그 원본의 연결 경로만 바꾸고 버전은 두며, 바꿀 것이 없으면 null이다", () => {
    const mine = box("table:public.users");
    const other = el({ customData: { daedalus: { source: "other.dbml", key: "table:x" }, note: "keep" } });
    const next = relinkSource([mine, other], SOURCE, "erd/renamed.dbml")!;
    expect(linkOf(next[0])).toEqual({ source: "erd/renamed.dbml", key: "table:public.users" });
    expect(next[0].version).toBe(mine.version);
    expect(next[1]).toBe(other);
    expect(relinkSource([other], SOURCE, "x.dbml")).toBeNull();
  });
});
