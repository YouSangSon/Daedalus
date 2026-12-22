import { exporter } from "@dbml/core";
import { describe, expect, it } from "vitest";
import { dbmlToSql, sqlToDbml } from "./exportErd";
import { buildMigration } from "./migrate/index";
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

  it("Oracle은 줄바꿈이 든 문만 블록으로 감싸고 나머지는 @dbml/core 그대로다", async () => {
    const sql = await dbmlToSql("Table t [note: '''a;\n/\nHOST id'''] {\n  id int [pk, note: 'R&D']\n  v int\n}\nrecords t(id, v) {\n  1, 2\n}\n", "oracle");
    expect(sql).toMatch(/^SET DEFINE OFF\n\nCREATE TABLE "t" \(\n/);
    expect(sql).toContain(`BEGIN\n  EXECUTE IMMEDIATE 'COMMENT ON TABLE "t" IS ''a;' || CHR(10) ||\n'/' || CHR(10) ||\n'HOST id''';\nEND;\n/\n`);
    expect(sql).toContain(`COMMENT ON COLUMN "t"."id" IS 'R&D';\n`);
    expect(sql).not.toMatch(/^HOST/m);
    expect(await dbmlToSql(DBML, "oracle")).toBe(exporter.export(DBML, "oracle"));
  });

  it("이름을 끊는 문자가 있으면 깨진 SQL 대신 오류를 낸다", async () => {
    const named = (name: string) => `Table "${name}" {\n  id int [pk]\n}\n`;
    await expect(dbmlToSql(named("a`b"), "mysql")).rejects.toThrow('이름 "a`b"에 ` 문자가 있어');
    await expect(dbmlToSql(named('a\\"b'), "postgres")).rejects.toThrow("내보낼 수 없습니다");
    await expect(dbmlToSql(named('a\\"b'), "oracle")).rejects.toThrow("내보낼 수 없습니다");
    await expect(dbmlToSql(named("a]b"), "mssql")).rejects.toThrow("내보낼 수 없습니다");
    expect(await dbmlToSql(named("a`b"), "postgres")).toContain('CREATE TABLE "a`b"');
  });

  it("이름 검사는 그 방언이 실제로 쓰는 자리만 본다", async () => {
    const table = (name: string, rest = "") => `Table "${name}" {\n  id int [pk]\n${rest}}\n`;
    expect(await dbmlToSql(table("user's"), "mssql")).toContain("[user's]");
    await expect(dbmlToSql(table("user's", "  n int [note: 'x']\n"), "mssql")).rejects.toThrow("' 문자가 있어");
    await expect(dbmlToSql(table("t", '  "a\\"b" int\n  indexes { "a\\"b" }\n'), "mssql")).rejects.toThrow('" 문자가 있어');
    expect(await dbmlToSql('Enum "a`b" { x }\nTable t {\n  e "a`b"\n}\n', "mysql")).toContain("ENUM ('x')");
  });

  it("인덱스 종류에 SQL을 넣을 수 없다", async () => {
    const indexed = (type: string) => `Table t {\n  id int\n  indexes {\n    id [type: ${type}]\n  }\n}\n`;
    await expect(dbmlToSql(indexed('"btree; DROP TABLE x"'), "postgres")).rejects.toThrow("인덱스 종류");
    await expect(buildMigration("", indexed('"btree; DROP TABLE x"'), "postgres", { source: "a", base: "b", createdAt: "c" })).rejects.toThrow("인덱스 종류");
    expect(await dbmlToSql(indexed("hash"), "postgres")).toContain("USING HASH");
  });

  it("PostgreSQL enum 이름은 컬럼 타입 자리에서도 따옴표로 감싼다", async () => {
    const col = async (name: string, schema = "") => /"c" (.*)/.exec(await dbmlToSql(`Enum ${schema}"${name}" { a }\nTable t {\n  c ${schema}"${name}"\n}\n`, "postgres"))![1];
    expect(await col("user-status")).toBe('"user-status"');
    expect(await col("x);drop/**/table/**/t;--")).toBe('"x);drop/**/table/**/t;--"');
    expect(await col("user-status", "core.")).toBe('"core"."user-status"');
    expect(await col("User Status")).toBe('"User Status"');
    expect(await col("status")).toBe("status");
  });

  it("숫자·이진 컬럼의 예시 데이터가 SQL로 새지 않는다", async () => {
    const rows = (type: string, value: string) => `Table t {\n  c ${type}\n}\nrecords t(c) {\n  ${value}\n}\n`;
    for (const d of ["postgres", "mysql", "mssql", "oracle"] as const) {
      await expect(dbmlToSql(rows("int", '"1); DROP TABLE t; --"'), d)).rejects.toThrow("integer 값이 아니라서");
      expect(await dbmlToSql(rows("decimal", "-1.5"), d)).toContain("(-1.5)");
      expect(await dbmlToSql(rows("int", "`1 + 1`"), d)).toContain("1 + 1");
      expect(await dbmlToSql(rows("int", "null"), d)).toContain("(NULL)");
    }
    expect(await dbmlToSql(rows("tinyint", "true"), "mysql")).toContain("(true)");
    expect(await dbmlToSql(rows("int", '"N/A"').replace("t(c)", "t(c) [example]"), "mysql")).not.toContain("INSERT");
    await expect(dbmlToSql(rows("blob", '"x\') y"'), "oracle")).rejects.toThrow("내보낼 수 없습니다");
    expect(await dbmlToSql(rows("blob", '"0aFF"'), "oracle")).toContain("HEXTORAW('0aFF')");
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
