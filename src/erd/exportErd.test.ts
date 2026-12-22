import { describe, expect, it } from "vitest";
import { dbmlToSql, sqlToDbml } from "./exportErd";
import { parseDbml } from "./parse";

const DBML = `Table users {
  id integer [pk, increment]
  email varchar(255) [unique, not null]
}
Table shop.orders {
  id int [pk]
  user_id int [ref: > users.id, not null]
}
Table shop.order_items {
  order_id int [ref: > shop.orders.id]
  sku varchar
  indexes {
    (order_id, sku) [pk]
  }
}
`;

const shape = (text: string) => {
  const result = parseDbml(text);
  if (!result.ok) throw new Error(result.diagnostics.map((d) => d.message).join("\n"));
  return {
    tables: result.model.tables.map((t) => [t.id, t.columns.map((c) => c.name)]),
    refs: result.model.refs.map((r) => r.ends.map((e) => `${e.table}.${e.columns}`).sort().join(" - ")).sort(),
  };
};

describe("SQL 내보내기·가져오기", () => {
  it("PostgreSQL로 내보내고 다시 가져오면 테이블·열·관계가 같다", async () => {
    const sql = await dbmlToSql(DBML, "postgres");
    expect(sql).toContain('CREATE SCHEMA "shop"');
    expect(sql).toContain('ALTER TABLE "shop"."orders" ADD FOREIGN KEY ("user_id") REFERENCES "users" ("id")');
    expect(shape(await sqlToDbml(sql, "postgres"))).toEqual(shape(DBML));
  });

  it("DBML 오류는 줄 번호가 붙은 한 줄 메시지가 된다", async () => {
    await expect(dbmlToSql("Table a {\n  id int [ref: > nowhere.id]\n}\n", "mysql")).rejects.toThrow(
      "2번째 줄: Table 'nowhere' does not exist in Schema 'public'",
    );
  });

  it("SQL 문법 오류는 줄 번호를 붙이고 긴 기대 토큰 목록은 자른다", async () => {
    const error = await sqlToDbml("CREATE TABLE ok (id int);\nCREATE TABLE x (id int,, );", "postgres").catch((e: Error) => e);
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toMatch(/^2번째 줄: /);
    expect((error as Error).message.length).toBeLessThanOrEqual(201);
  });

  it("테이블이 없는 SQL은 빈 문서를 만들지 않는다", async () => {
    await expect(sqlToDbml("SELECT 1;", "postgres")).rejects.toThrow("가져올 테이블이 없습니다");
  });
});
