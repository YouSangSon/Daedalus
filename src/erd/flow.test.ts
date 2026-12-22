import { describe, expect, it } from "vitest";
import { groupNodes, keepUnchanged, positionUpdates, refTooltip, sameEdge, sameNode, toFlow, type TableFlowNode } from "./flow";
import { estimateSize, type XY } from "./layout";
import type { ErdModel, ErdTable } from "./model";

const table = (name: string): ErdTable => ({ id: `public.${name}`, schema: "public", name, columns: [] });
const model: ErdModel = {
  tables: [table("orders"), table("users"), table("draft")],
  refs: [
    { id: "r1", ends: [{ table: "public.orders", columns: ["user_id"], cardinality: "*" }, { table: "public.users", columns: ["id"], cardinality: "1" }] },
    { id: "r2", ends: [{ table: "public.users", columns: ["manager_id"], cardinality: "*" }, { table: "public.users", columns: ["id"], cardinality: "0..1" }] },
    { id: "r3", ends: [{ table: "public.draft", columns: ["x"], cardinality: "1" }, { table: "public.users", columns: ["id"], cardinality: "1" }] },
  ],
  groups: [],
  notes: [],
  views: [],
};
const flowOf = (m: ErdModel, tables: Record<string, XY>) => toFlow(m, { tables, notes: {} }, null);

describe("toFlow", () => {
  it("관계선은 두 테이블 사이 가까운 쪽 열 연결점을 잇는다", () => {
    const left = flowOf(model, { "public.orders": { x: 0, y: 0 }, "public.users": { x: 400, y: 0 } });
    expect(left.edges.find((e) => e.id === "r1")).toMatchObject({
      source: "public.orders", sourceHandle: "r:user_id",
      target: "public.users", targetHandle: "l:id",
      data: { sourceLabel: "*", targetLabel: "1" },
    });
    const right = flowOf(model, { "public.orders": { x: 800, y: 0 }, "public.users": { x: 400, y: 0 } });
    expect(right.edges.find((e) => e.id === "r1")).toMatchObject({ sourceHandle: "l:user_id", targetHandle: "r:id" });
  });

  it("자기 자신을 가리키는 관계는 오른쪽끼리 잇는다", () => {
    const { edges } = flowOf(model, { "public.users": { x: 0, y: 0 } });
    expect(edges.find((e) => e.id === "r2")).toMatchObject({ sourceHandle: "r:manager_id", targetHandle: "r:id" });
  });

  it("위치가 아직 없는 테이블과 그 관계선은 그리지 않는다", () => {
    const { nodes, edges } = flowOf(model, { "public.orders": { x: 0, y: 0 }, "public.users": { x: 400, y: 0 } });
    expect(nodes.map((n) => n.id)).toEqual(["public.orders", "public.users"]);
    expect(edges.map((e) => e.id)).not.toContain("r3");
  });
});

describe("keepUnchanged", () => {
  const positions = { "public.orders": { x: 0, y: 0 }, "public.users": { x: 400, y: 0 }, "public.draft": { x: 0, y: 300 } };

  it("다시 계산해도 내용이 같은 노드·선은 이전 객체를 그대로 돌려준다", () => {
    const before = flowOf(model, positions);
    const edited: ErdModel = { ...model, tables: model.tables.map((t) => (t.name === "users" ? { ...t, note: "고침" } : { ...t })) };
    const after = flowOf(edited, { ...positions, "public.draft": { x: 0, y: 500 } });

    const nodes = keepUnchanged(before.nodes, after.nodes, sameNode);
    expect(nodes[0]).toBe(before.nodes[0]); // orders: 그대로
    expect(nodes[1]).toBe(after.nodes[1]); // users: 메모가 바뀜
    expect(nodes[2]).toBe(after.nodes[2]); // draft: 위치가 바뀜
    expect(keepUnchanged(before.edges, after.edges, sameEdge)).toEqual(after.edges);
    expect(keepUnchanged(before.edges, after.edges, sameEdge)[0]).toBe(before.edges[0]);
  });

  it("구성과 순서는 새 목록을 따른다", () => {
    const before = flowOf(model, positions);
    const after = flowOf({ ...model, tables: [model.tables[1], table("audit")] }, { ...positions, "public.audit": { x: 800, y: 0 } });
    expect(keepUnchanged(before.nodes, after.nodes, sameNode).map((n) => n.id)).toEqual(["public.users", "public.audit"]);
  });
});

describe("그룹·메모·보기", () => {
  const full: ErdModel = {
    ...model,
    tables: [...model.tables, { id: "billing.billing", schema: "billing", name: "billing", columns: [] }],
    groups: [{ name: "billing", tables: ["public.orders", "public.users"], color: "#ff0000" }],
    notes: [{ name: "billing", content: "메모" }, { name: "later", content: "" }],
    views: [{ name: "v", tables: ["public.orders", "public.draft"], notes: ["later"] }],
  };
  const tables = { "public.orders": { x: 0, y: 0 }, "public.users": { x: 400, y: 100 }, "public.draft": { x: 0, y: 300 }, "billing.billing": { x: 900, y: 0 } };
  const notes = { billing: { x: 0, y: 600, width: 200, height: 120 }, later: { x: 300, y: 600, width: 150, height: 90 } };
  const tableNodes = (m: ErdModel, view: ErdModel["views"][number] | null) =>
    toFlow(m, { tables, notes }, view).nodes.filter((n): n is TableFlowNode => n.type === "table");

  it("같은 이름의 테이블·그룹·메모가 서로 다른 노드 id를 가진다", () => {
    const { nodes } = toFlow(full, { tables, notes }, null);
    const ids = [...nodes.map((n) => n.id), ...groupNodes(full.groups, tableNodes(full, null)).map((n) => n.id)];
    expect(ids).toEqual(expect.arrayContaining(["billing.billing", "note:billing", "group:billing"]));
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("메모는 저장된 위치와 크기로 그린다", () => {
    const note = toFlow(full, { tables, notes }, null).nodes.find((n) => n.id === "note:later");
    expect(note).toMatchObject({ type: "stickyNote", position: { x: 300, y: 600 }, width: 150, height: 90 });
  });

  it("그룹 상자는 속한 표를 감싸고 여백과 이름표 자리를 둔다. 끌기 손잡이는 이름표이고 선택되지 않는다", () => {
    const [box] = groupNodes(full.groups, tableNodes(full, null));
    const size = (name: string) => estimateSize(model.tables.find((t) => t.name === name)!);
    expect(box.position).toEqual({ x: -24, y: -24 - 28 }); // 여백 24, 이름표 28 (DESIGN 26.2)
    expect(box.width).toBe(400 + size("users").width + 24 * 2);
    expect(box.height).toBe(100 + size("users").height + 24 * 2 + 28);
    expect(box).toMatchObject({ type: "tableGroup", selectable: false, dragHandle: ".erd-group-label" });
    expect(box.zIndex).toBeLessThan(0);
  });

  it("보기에서는 그 보기의 표·메모와 양 끝이 보이는 관계만 내고, 그룹 상자는 보이는 표만 감싼다", () => {
    const view = full.views[0];
    const { nodes, edges } = toFlow(full, { tables, notes }, view);
    expect(nodes.map((n) => n.id)).toEqual(["public.orders", "public.draft", "note:later"]);
    expect(edges).toEqual([]); // r1(orders-users), r3(draft-users) 모두 users가 숨어 빠진다
    const [box] = groupNodes(full.groups, tableNodes(full, view));
    expect(box.width).toBe(estimateSize(model.tables[0]).width + 24 * 2); // orders만 감싼다
    expect(groupNodes(full.groups, tableNodes(full, { name: "x", tables: ["public.draft"], notes: [] }))).toEqual([]);
  });

  it("그룹 상자를 끄는 동안은 표를 화면에서만 옮기고, 끝나면 숨은 표까지 같은 거리로 저장한다", () => {
    const view = { name: "v", tables: ["public.orders"], notes: [] };
    const visible = tableNodes(full, view); // users는 숨어 있다
    const [box] = groupNodes(full.groups, visible);
    const to = { x: box.position.x + 50, y: box.position.y - 20 };
    const moved = { "public.orders": { x: 50, y: -20 }, "public.users": { x: 450, y: 80 } };
    const during = positionUpdates([{ id: "group:billing", position: to, dragging: true }], full, { tables, notes }, visible);
    expect(during).toEqual({ live: moved, tables: null, notes: null });
    const end = positionUpdates([{ id: "group:billing", position: to, dragging: false }], full, { tables, notes }, visible);
    expect(end).toEqual({ live: null, tables: { ...tables, ...moved }, notes: null });
  });

  it("끈 위치는 노드 종류별 자리에 저장하고, 끄는 중·크기 조정 중·배치에 없는 id는 저장하지 않는다", () => {
    const visible = tableNodes(full, null);
    const saved = { tables, notes };
    // 테이블·그룹과 이름이 같은 메모(billing)를 옮겨도 메모 자리에만 들어간다
    expect(positionUpdates([{ id: "note:billing", position: { x: 5, y: 6 }, dragging: false }], full, saved, visible)).toEqual({
      live: null, tables: null, notes: { ...notes, billing: { x: 5, y: 6, width: 200, height: 120 } },
    });
    expect(positionUpdates([{ id: "billing.billing", position: { x: 1, y: 2 }, dragging: false }], full, saved, visible)).toEqual({
      live: null, tables: { ...tables, "billing.billing": { x: 1, y: 2 } }, notes: null,
    });
    const ignored = positionUpdates([
      { id: "public.orders", position: { x: 1, y: 1 }, dragging: true }, // 끄는 중
      { id: "note:later", position: { x: 1, y: 1 } }, // 메모 크기 조정 중
      { id: "note:gone", position: { x: 1, y: 1 }, dragging: false }, // 끄는 동안 텍스트에서 사라진 메모
      { id: "group:gone", position: { x: 1, y: 1 }, dragging: false },
    ], full, saved, visible);
    expect(ignored).toEqual({ live: null, tables: null, notes: null });
  });

  it("관계선은 DBML 색을 쓰고, 이름·규칙·메모를 설명으로 단다", () => {
    const ref = { ...model.refs[0], name: "fk_user", color: "#00ff00", onDelete: "cascade", note: "왜" };
    expect(refTooltip(ref)).toBe("fk_user\nON DELETE CASCADE\n왜");
    expect(refTooltip(model.refs[0])).toBeUndefined();
    const { edges } = flowOf({ ...model, refs: [ref] }, tables);
    expect(edges[0].data).toEqual({ sourceLabel: "*", targetLabel: "1", color: "#00ff00", tooltip: "fk_user\nON DELETE CASCADE\n왜" });
  });
});
