import { describe, expect, it } from "vitest";
import { parseDbml } from "../erd/parse";
import { boxOf, erdToBoard, type Rect } from "./erdToBoard";

type Box = { type: "rectangle"; id: string; x: number; y: number; width: number; height: number; groupIds?: string[]; label: { text: string; groupIds?: string[] } };
type Arrow = {
  type: "arrow";
  x: number;
  y: number;
  points: number[][];
  start: { id: string };
  end: { id: string };
  startArrowhead: string;
  endArrowhead: string;
  groupIds?: string[];
};

function board(dbml: string, rects: Record<string, Rect>) {
  const parsed = parseDbml(dbml);
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.diagnostics));
  const boxes = Object.fromEntries(Object.entries(rects).map(([id, r]) => [id, boxOf(r)]));
  const elements = erdToBoard(parsed.model, boxes, {}, { source: "shop.dbml" }) as unknown as (Box | Arrow)[];
  return {
    boxes: elements.filter((e): e is Box => e.type === "rectangle"),
    arrows: elements.filter((e): e is Arrow => e.type === "arrow"),
  };
}
const endOf = (a: Arrow) => ({ x: a.x + a.points[a.points.length - 1][0], y: a.y + a.points[a.points.length - 1][1] });
/** 화살표 방향은 관계를 적은 순서를 따르므로, 테이블 쪽 끝을 이름으로 찾는다. */
const sideOf = (a: Arrow, table: string) =>
  a.start.id === table ? { point: { x: a.x, y: a.y }, head: a.startArrowhead } : { point: endOf(a), head: a.endArrowhead };
const joins = (a: Arrow, x: string, y: string) => [a.start.id, a.end.id].sort().join() === [x, y].sort().join();

const USERS = { x: 0, y: 0, width: 200, height: 100 };
const ORDERS = { x: 400, y: 0, width: 200, height: 100 };

describe("erdToBoard", () => {
  it("테이블은 이름표 상자로, 관계는 양 끝이 상자 테두리에 닿고 묶인 화살표로 바뀐다", () => {
    const { boxes, arrows } = board("Table users {\n id int [pk]\n}\nTable shop.orders {\n user_id int [ref: > users.id]\n}\n", {
      "public.users": USERS,
      "shop.orders": ORDERS,
    });
    expect(boxes.map((b) => b.label.text)).toEqual(["users", "shop.orders"]);
    expect(arrows).toHaveLength(1);
    const [arrow] = arrows;
    // 상자 id가 테이블 id라, 화살표가 묶인 상자가 실제로 있다
    expect(joins(arrow, "public.users", "shop.orders")).toBe(true);
    expect(sideOf(arrow, "public.users")).toEqual({ point: { x: 200, y: 50 }, head: "cardinality_one" }); // users의 오른쪽 테두리
    expect(sideOf(arrow, "shop.orders")).toEqual({ point: { x: 400, y: 50 }, head: "cardinality_many" }); // orders의 왼쪽 테두리
  });

  it("없어도 되는 쪽(?)은 0을 포함한 머리로 그린다", () => {
    const { arrows } = board("Table users {\n id int [pk]\n}\nTable orders {\n user_id int\n}\nRef: orders.user_id >? users.id\n", {
      "public.users": USERS,
      "public.orders": ORDERS,
    });
    expect(sideOf(arrows[0], "public.orders").head).toBe("cardinality_many");
    expect(sideOf(arrows[0], "public.users").head).toBe("cardinality_zero_or_one");
  });

  it("관계를 반대로 고쳐 써도 같은 키·같은 시작과 끝·같은 머리의 화살표다", () => {
    const tables = "Table users {\n id int [pk]\n}\nTable orders {\n user_id int\n}\n";
    const of = (ref: string) => {
      const parsed = parseDbml(tables + ref);
      if (!parsed.ok) throw new Error(JSON.stringify(parsed.diagnostics));
      const arrow = erdToBoard(parsed.model, { "public.users": boxOf(USERS), "public.orders": boxOf(ORDERS) }, {}, { source: "shop.dbml" })
        .find((e) => e.type === "arrow") as unknown as Arrow & { customData: { daedalus: { key: string } } };
      return { key: arrow.customData.daedalus.key, start: arrow.start.id, end: arrow.end.id, heads: [arrow.startArrowhead, arrow.endArrowhead] };
    };
    const written = of("Ref: orders.user_id > users.id\n");
    expect(of("Ref: users.id < orders.user_id\n")).toEqual(written);
    expect(written).toEqual({
      key: "ref:public.orders(user_id)~public.users(id)",
      start: "public.orders",
      end: "public.users",
      heads: ["cardinality_many", "cardinality_one"],
    });
  });

  it("위치가 없는 테이블과 그 관계는 빠진다", () => {
    const { boxes, arrows } = board("Table users {\n id int [pk]\n}\nTable orders {\n user_id int [ref: > users.id]\n}\n", { "public.users": USERS });
    expect(boxes.map((b) => b.id)).toEqual(["public.users"]);
    expect(arrows).toEqual([]);
  });

  it("같은 두 테이블 사이 관계는 겹치지 않고, 자기 자신을 가리키는 관계는 같은 상자의 윗면으로 돌아온다", () => {
    const dbml = `Table users {
 id int [pk]
 manager_id int [ref: > users.id]
}
Table orders {
 created_by int [ref: > users.id]
 updated_by int [ref: > users.id]
}
`;
    const { arrows } = board(dbml, { "public.users": USERS, "public.orders": ORDERS });
    const between = arrows.filter((a) => joins(a, "public.users", "public.orders"));
    expect(between).toHaveLength(2);
    expect(sideOf(between[0], "public.orders").point.y).not.toBe(sideOf(between[1], "public.orders").point.y);
    for (const a of between) expect(sideOf(a, "public.orders").point.x).toBe(400);

    const loop = arrows.find((a) => a.start.id === a.end.id)!;
    expect(loop.start.id).toBe("public.users");
    // 상자는 USERS의 세로 가운데에 높이 60으로 놓이므로 윗면은 y=20이다. 옆면은 다른 테이블로 가는 화살표가 쓴다
    expect(loop.y).toBe(20);
    expect(endOf(loop).y).toBe(20);
    expect(endOf(loop).x).not.toBe(loop.x);
  });

  it("관계가 많아도 화살표 끝과 고리는 상자 테두리 안에 있다", () => {
    const columns = (n: number, target: string) => Array.from({ length: n }, (_, i) => ` c${i} int [ref: > ${target}.id]`).join("\n");
    const dbml = `Table users {\n id int [pk]\n${columns(4, "users")}\n}\nTable orders {\n${columns(7, "users")}\n}\n`;
    const { arrows } = board(dbml, { "public.users": USERS, "public.orders": ORDERS });
    const between = arrows.filter((a) => joins(a, "public.users", "public.orders"));
    expect(between).toHaveLength(7);
    for (const a of between) {
      for (const [table, edgeX] of [["public.users", 200], ["public.orders", 400]] as const) {
        const { point } = sideOf(a, table);
        expect(point.x).toBe(edgeX);
        expect(point.y).toBeGreaterThan(20); // 상자는 y 20~80
        expect(point.y).toBeLessThan(80);
      }
    }
    const loops = arrows.filter((a) => a.start.id === a.end.id);
    expect(loops).toHaveLength(4);
    for (const a of loops) {
      for (const [dx] of a.points) {
        expect(a.x + dx).toBeGreaterThanOrEqual(0); // 상자는 x 0~200
        expect(a.x + dx).toBeLessThanOrEqual(200);
      }
    }
  });

  it("자기 참조가 있는 테이블만 상자·이름표·고리가 한 그룹이라 함께 움직인다", () => {
    const dbml = "Table users {\n id int [pk]\n manager_id int [ref: > users.id]\n}\nTable orders {\n user_id int [ref: > users.id]\n}\n";
    const { boxes, arrows } = board(dbml, { "public.users": USERS, "public.orders": ORDERS });
    const users = boxes.find((b) => b.id === "public.users")!;
    const loop = arrows.find((a) => a.start.id === a.end.id)!;
    expect(users.groupIds).toHaveLength(1);
    expect(users.label.groupIds).toEqual(users.groupIds);
    expect(loop.groupIds).toEqual(users.groupIds);
    expect(boxes.find((b) => b.id === "public.orders")!.groupIds).toBeUndefined();
    expect(arrows.find((a) => a.start.id !== a.end.id)!.groupIds).toBeUndefined();
  });
});

describe("erdToBoard 그룹·메모·보기·연결 표시", () => {
  const dbml = `Table users {
 id int [pk]
}
Table billing.invoices {
 id int [pk]
 user_id int [ref: > users.id]
}
Table billing.plans {
 id int [pk]
}
TableGroup billing [color: #2da44e] {
 billing.invoices
 billing.plans
}
Note todo {
 '결제 재시도 정리'
}
Note plain [color: none] {
 'x'
}
DiagramView money {
 Tables { billing.invoices }
 Notes { todo }
}
`;
  type El = { type: string; x?: number; y?: number; width?: number; height?: number; text?: string; backgroundColor?: string; strokeColor?: string;
    customData?: { daedalus: { source: string; view?: string; key: string } }; label?: { text: string; customData?: unknown } };
  const parsed = parseDbml(dbml);
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.diagnostics));
  const model = parsed.model;
  const boxes = {
    "public.users": { x: 0, y: 0, width: 200, height: 60 },
    "billing.invoices": { x: 300, y: 0, width: 200, height: 60 },
    "billing.plans": { x: 300, y: 200, width: 200, height: 60 },
  };
  const notes = { todo: { x: 0, y: 400, width: 240, height: 120 }, plain: { x: 300, y: 400, width: 200, height: 120 } };
  const run = (view?: string) => erdToBoard(model, boxes, notes, { source: "erd/shop.dbml", ...(view && { view }) }) as unknown as El[];
  const keyOf = (e: El) => e.customData?.daedalus.key;

  it("그룹은 속한 상자를 감싸는 바탕과 왼쪽 위 이름표 글로, 요소 배열 맨 앞에 둔다", () => {
    const elements = run();
    expect(elements.slice(0, 2).map(keyOf)).toEqual(["group:billing", "group-label:billing"]);
    const [bg, label] = elements;
    expect(bg).toMatchObject({ type: "rectangle", x: 276, y: -52, width: 248, height: 336, strokeColor: "#2da44e", backgroundColor: "#2da44e" });
    expect(label).toMatchObject({ type: "text", text: "billing", strokeColor: "#2da44e" });
    expect(label.x).toBeGreaterThan(bg.x!);
    expect(label.y).toBeGreaterThan(bg.y!);
  });

  it("메모는 글이 든 색 상자다. 색이 없으면 노란 바탕, none이면 바탕 없음", () => {
    const elements = run();
    const todo = elements.find((e) => keyOf(e) === "note:todo")!;
    expect(todo).toMatchObject({ type: "rectangle", ...notes.todo, backgroundColor: "#fff8c5", label: { text: "결제 재시도 정리" } });
    expect(elements.find((e) => keyOf(e) === "note:plain")!.backgroundColor).toBe("transparent");
  });

  it("모든 요소에 원본 경로와 키를 붙이고, 상자에 묶인 이름표 글에는 붙이지 않는다", () => {
    const elements = run();
    expect(elements.map(keyOf)).toEqual([
      "group:billing",
      "group-label:billing",
      "table:public.users",
      "table:billing.invoices",
      "table:billing.plans",
      "note:todo",
      "note:plain",
      "ref:billing.invoices(user_id)~public.users(id)",
    ]);
    for (const e of elements) expect(e.customData!.daedalus.source).toBe("erd/shop.dbml");
    for (const e of elements) expect(e.label?.customData).toBeUndefined();
  });

  it("보기를 고르면 그 보기의 표와 메모만, 보이는 표만 감싸는 그룹으로 만들고 연결 표시에 보기 이름을 남긴다", () => {
    const elements = run("money");
    expect(elements.map(keyOf)).toEqual(["group:billing", "group-label:billing", "table:billing.invoices", "note:todo"]);
    expect(elements[0]).toMatchObject({ y: -52, height: 136 }); // plans가 빠져 invoices만 감싼다
    for (const e of elements) expect(e.customData!.daedalus.view).toBe("money");
  });

  it("DBML에 없는 보기면 던진다(빈 보기로 풀어 갱신이 연결 요소를 지우지 않게)", () => {
    expect(() => run("gone")).toThrow(/gone/);
  });
});
