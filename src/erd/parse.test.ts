import { describe, expect, it } from "vitest";
import { parseDbml } from "./parse";

const SAMPLE = `Table users [headercolor: #3498DB, note: "people"] {
  id integer [pk, increment]
  email varchar(255) [unique, not null, note: "login"]
}
Table shop.orders {
  id int [pk]
  user_id int [ref: > users.id]
}
Table shop.order_items {
  order_id int
  sku varchar
  indexes {
    (order_id, sku) [pk]
  }
}
Ref: shop.order_items.order_id >? shop.orders.id
`;

describe("parseDbml", () => {
  it("테이블·열·관계를 뽑고, 스키마를 적지 않은 테이블은 public이다", () => {
    const result = parseDbml(SAMPLE);
    if (!result.ok) throw new Error(JSON.stringify(result.diagnostics));
    const { tables, refs } = result.model;
    expect(tables.map((t) => t.id)).toEqual(["public.users", "shop.orders", "shop.order_items"]);
    expect(tables[0]).toMatchObject({ name: "users", schema: "public", headerColor: "#3498DB", note: "people" });
    expect(tables[0].columns).toEqual([
      { name: "id", type: "integer", pk: true, notNull: false, unique: false, increment: true, note: undefined },
      { name: "email", type: "varchar(255)", pk: false, notNull: true, unique: true, increment: false, note: "login" },
    ]);
    // indexes 블록의 복합 PK도 열에 표시한다
    expect(tables[2].columns.map((c) => c.pk)).toEqual([true, true]);

    expect(refs.map((r) => r.ends)).toEqual(
      expect.arrayContaining([
        [
          { table: "public.users", columns: ["id"], cardinality: "1" },
          { table: "shop.orders", columns: ["user_id"], cardinality: "*" },
        ],
        [
          { table: "shop.order_items", columns: ["order_id"], cardinality: "*" },
          { table: "shop.orders", columns: ["id"], cardinality: "0..1" },
        ],
      ]),
    );
    expect(refs).toHaveLength(2);
  });

  it("빈 텍스트는 빈 다이어그램이다", () => {
    expect(parseDbml("")).toEqual({ ok: true, model: { tables: [], refs: [], groups: [], notes: [], views: [] } });
  });

  it("문법 오류의 줄·칸을 돌려준다", () => {
    const result = parseDbml("Table users {\n  id int [pk\n}\n");
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.diagnostics[0]).toMatchObject({ from: { line: 3, column: 1 } });
    expect(result.diagnostics[0].message).not.toBe("");
  });

  it("없는 테이블을 가리키는 관계도 그 위치의 오류다", () => {
    const result = parseDbml("Table a {\n  id int\n}\nRef: a.id > b.id\n");
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.diagnostics[0].from.line).toBe(4);
  });

  it("TablePartial의 열·인덱스·머리글 색을 ~이름을 쓴 자리에 합친다", () => {
    const result = parseDbml(`TablePartial base [headercolor: #FF0000] {
  id bigint [pk]
  created_at timestamp
}
Table a {
  ~base
  name text
  created_at date
}
Table b {
  a_id int
}
Ref: b.a_id > a.id
`);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const a = result.model.tables.find((t) => t.name === "a")!;
    expect(a.headerColor).toBe("#FF0000");
    // 같은 이름은 테이블 자신의 열이 이기고, 그 열이 나온 자리에 놓인다(@dbml/core와 같다)
    expect(a.columns.map((c) => [c.name, c.type, c.pk])).toEqual([["id", "bigint", true], ["name", "text", false], ["created_at", "date", false]]);
    expect(result.model.refs[0].ends[1]).toMatchObject({ table: "public.a", columns: ["id"] });
  });

  it("partial 열의 인라인 관계는 테이블에 직접 쓴 것과 같은 관계가 된다", () => {
    const endsOf = (text: string) => {
      const result = parseDbml(text);
      if (!result.ok) throw new Error(result.diagnostics[0].message);
      return result.model.refs.map((r) => [...r.ends].sort((x, y) => x.table.localeCompare(y.table)));
    };
    for (const op of [">", "<", "-", "<>", ">?", "?<"]) {
      const target = "Table u {\n  id int\n}\n";
      const direct = endsOf(`${target}Table a {\n  u_id int [ref: ${op} u.id]\n}\n`);
      const viaPartial = endsOf(`${target}TablePartial p {\n  u_id int [ref: ${op} u.id]\n}\nTable a {\n  ~p\n}\n`);
      expect(direct, op).toHaveLength(1);
      expect(viaPartial, op).toEqual(direct);
    }
  });

  it("그룹·메모·관계 설정을 읽고, 같은 이름의 테이블·그룹·메모도 따로 남긴다", () => {
    const result = parseDbml(`Table billing { id int [pk] }
Table shop.orders {
  id int [pk]
  billing_id int
}
TableGroup billing [color: #ff0000, note: 'money'] {
  billing
  shop.orders
}
Ref fk_order: shop.orders.billing_id > billing.id [color: #00ff00, delete: cascade, update: no action, note: 'why']
Note billing [color: #ffd] {
  '''first
second'''
}
Note plain [color: none] { 'x' }
`);
    if (!result.ok) throw new Error(JSON.stringify(result.diagnostics));
    const { groups, notes, refs } = result.model;
    expect(groups).toEqual([{ name: "billing", tables: ["public.billing", "shop.orders"], color: "#ff0000", note: "money" }]);
    expect(notes).toEqual([
      { name: "billing", content: "first\nsecond", color: "#ffd" },
      { name: "plain", content: "x", color: "none" },
    ]);
    expect(refs[0]).toMatchObject({ name: "fk_order", color: "#00ff00", onDelete: "cascade", onUpdate: "no action", note: "why" });
  });

  it("스키마만 다른 같은 이름의 메모는 첫 것만 쓴다(파서가 스키마 없이 같은 이름으로 준다)", () => {
    const result = parseDbml("Table a { id int }\nNote x.todo { 'first' }\nNote y.todo { 'second' }\n");
    if (!result.ok) throw new Error(JSON.stringify(result.diagnostics));
    expect(result.model.notes.map((n) => [n.name, n.content])).toEqual([["todo", "first"]]);
  });
});

describe("DiagramView", () => {
  const BASE = `Table users { id int }
Table public.orders { id int }
Table billing.invoices { id int }
Table billing.plans { id int }
TableGroup g {
  orders
  billing.plans
}
Note todo { 'a' }
Note later { 'b' }
`;
  const view = (body: string, base = BASE) => {
    const result = parseDbml(`${base}DiagramView v {\n${body}\n}\n`);
    if (!result.ok) throw new Error(JSON.stringify(result.diagnostics));
    const { tables, notes } = result.model.views[0];
    return { tables, notes };
  };
  const ALL = ["public.users", "public.orders", "billing.invoices", "billing.plans"];

  // DESIGN 26.2 표의 여덟 경우
  it.each([
    ["Tables { users }", ["public.users"], []],
    ["Tables { users }\nTableGroups { g }", ["public.users", "public.orders", "billing.plans"], []],
    ["Tables { * }", ALL, []],
    ["TableGroups { g }", ["public.orders", "billing.plans"], []],
    ["TableGroups { * }", ["public.orders", "billing.plans"], []],
    ["Schemas { billing }", ["billing.invoices", "billing.plans"], []],
    ["Notes { todo }", [], ["todo"]],
    ["Tables { users }\nNotes { * }", ["public.users"], ["todo", "later"]],
    ["", [], []],
    // DBML 문서: 별표는 그 칸 전부. 파서가 세 칸을 모두 []로 바꾸므로 다른 칸과 섞어도 표 전부다
    ["Tables { * }\nTableGroups { g }", ALL, []],
    ["Schemas { * }", ALL, []],
  ])("%s", (body, tables, notes) => {
    expect(view(body)).toEqual({ tables, notes });
  });

  it("그룹이 없는 DBML의 TableGroups { * }는 표 전부다(드문 경우라 그대로 둔다)", () => {
    expect(view("TableGroups { * }", "Table a { id int }\nTable b { id int }\n").tables).toEqual(["public.a", "public.b"]);
  });
});
