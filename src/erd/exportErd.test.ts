import { exporter } from "@dbml/core";
import { describe, expect, it } from "vitest";
import { dbmlToSql, sqlToDbml } from "./sqlCore";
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

  // 받은 문서를 내보내 실행하면 문서가 적은 문이 함께 실행되던 문제. 타입과 식은 SQL에 그대로 들어간다
  describe("타입과 식이 SQL 문을 벗어나지 못한다", () => {
    const DIALECTS = ["postgres", "mysql", "mssql", "oracle"] as const;
    const none = "Table t {\n  id int [pk]\n}\n";
    const doc = (column: string, rest = "") => `Table t {\n  id int [pk]\n  ${column}\n${rest}}\n`;
    const both = (dbml: string, d: (typeof DIALECTS)[number]) => [
      () => dbmlToSql(dbml, d),
      () => buildMigration(none, dbml, d, { source: "a", base: "b", createdAt: "c" }),
    ];
    const at = {
      타입: (text: string) => doc(`c ${JSON.stringify(text)}`),
      기본값: (text: string) => doc(`c int [default: \`${text}\`]`),
      "컬럼 CHECK": (text: string) => doc(`c int [check: \`${text}\`]`),
      "표 CHECK": (text: string) => doc("c int", `  checks {\n    \`${text}\`\n  }\n`),
      "인덱스 식": (text: string) => doc("c int", `  indexes {\n    \`${text}\` [name: 'i']\n  }\n`),
    };

    it.each(
      Object.entries(at).flatMap(([place, make]) =>
        ["1); DROP TABLE victim; --", "1) DROP TABLE victim", "(1", "1 -- x", "1 /* x", "1 \\\\! id", "'a", "1; SELECT 1"].map((text) => [place, text, make(text)]),
      ),
    )("%s: %s", async (_, __, dbml) => {
      for (const d of DIALECTS) for (const run of both(dbml, d)) await expect(run()).rejects.toThrow("SQL을 만들지 않았습니다");
    });

    it("방언마다 다른 인용·주석·명령 표기도 막는다", async () => {
      for (const [d, dbml] of [
        ["mysql", at.기본값("1 # x")],
        ["mysql", at.기본값("'a\\'")], // sql_mode에 따라 문자열이 닫히기도 하고 이어지기도 한다
        ["postgres", at.기본값("e'a\\' || 'b'")],
        ["postgres", at.기본값("$$'$$ ); DROP TABLE victim; --'")],
        ["postgres", at.기본값("$x$'$x$ ); DROP TABLE victim; --'")],
        ["postgres", at.기본값("$😀$'$😀$ ); DROP TABLE victim; --'")], // 태그에는 0x80 이상의 글자를 모두 쓸 수 있다
        ["postgres", at.기본값("1e'a\\' || ')); DROP TABLE victim; --'")], // PostgreSQL 14까지는 1과 e'…'로 읽는다
        ["postgres", at.기본값("e'a'\n'b\\' || ')); DROP TABLE victim; --'")], // 줄을 바꿔 이어 쓴 문자열도 E'…'의 규칙을 따른다
        ["postgres", at.기본값("1e5$$'$$ )); DROP TABLE victim; --'")], // PostgreSQL 15까지는 숫자 바로 뒤에서도 달러 인용이 열린다
        ["postgres", at.기본값("0x1F$x$'$x$ )); DROP TABLE victim; --'")],
        ["oracle", at.기본값("q'[']' ); DROP TABLE victim; --'")],
        ["oracle", at.기본값("1q'[']' ); DROP TABLE victim; --'")],
        ["oracle", at.기본값("1, d int")],
        ["mssql", at.타입("int DROP TABLE victim")], // T-SQL은 ;이 없어도 문이 이어진다
        ...DIALECTS.map((x) => [x, at.타입("int, d int")] as const),
      ] as const)
        for (const run of both(dbml, d)) await expect(run(), `${d} ${dbml}`).rejects.toThrow("SQL을 만들지 않았습니다");
    });

    it("보통 쓰는 타입과 식은 그대로 내보낸다", async () => {
      for (const [d, dbml, sql] of [
        ["postgres", at.기본값("now()"), "DEFAULT (now())"],
        ["postgres", at.기본값("';--/*'"), "DEFAULT (';--/*')"],
        ["postgres", at["표 CHECK"]("c ~ '^[a-z]+\\.[a-z]+$' AND c NOT LIKE '%\\'"), "CHECK (c ~ '^[a-z]+\\.[a-z]+$' AND c NOT LIKE '%\\')"],
        ["postgres", at["인덱스 식"]("(data #>> '{a,b}')"), "((data #>> '{a,b}'))"],
        ["postgres", at.기본값("E'a\\\\'"), "DEFAULT (E'a\\\\')"],
        ["postgres", at["표 CHECK"]("a$b > 0 AND source > 0"), "CHECK (a$b > 0 AND source > 0)"],
        ["postgres", at["표 CHECK"]("c > 1e5 AND t1.a$b > .5"), "CHECK (c > 1e5 AND t1.a$b > .5)"],
        ["mysql", at.기본값("'a''b\\n'"), "DEFAULT ('a''b\\n')"],
        ["mysql", at.타입("enum('a','b;c')"), "enum('a','b;c')"],
        ["mssql", at["표 CHECK"]("[a;b] > 0 AND [a]]b] > 0"), "CHECK ([a;b] > 0 AND [a]]b] > 0)"],
        ["mssql", at.타입("int identity(100,1)"), "int identity(100,1)"],
        ["oracle", at["표 CHECK"]("REGEXP_LIKE(c, 'a''b;')"), "CHECK (REGEXP_LIKE(c, 'a''b;'))"],
      ] as const)
        for (const run of both(dbml, d)) expect(await run(), d).toContain(sql);
    });

    // sqlcmd와 SSMS는 GO를, mysql -G는 문 중간의 clear·go·system을 줄 첫머리에서 읽는다. 문서의 글이 줄을 시작하지 못하면 읽을 수 없다
    it("SQL Server와 MySQL은 따옴표 밖의 줄바꿈을 빈칸으로 바꿔 줄 첫머리의 명령이 되지 못한다", async () => {
      const text = "c > 0 AND\nGO\nclear\n  :r x.sql\n!!id\nc <> 'a\nb'";
      for (const d of ["mssql", "mysql"] as const) {
        for (const run of both(at["표 CHECK"](text), d)) expect(await run(), d).toContain("c > 0 AND GO clear   :r x.sql !!id c <> 'a\nb'");
        // 줄만 다르게 나눈 식은 바뀐 것이 아니다
        expect(await buildMigration(at["표 CHECK"]("c > 0\nAND c < 9"), at["표 CHECK"]("c > 0 AND c < 9"), d, { source: "a", base: "b", createdAt: "c" })).toContain("바뀐 것이 없습니다");
      }
      // PostgreSQL은 줄을 바꿔 적은 두 문자열만 하나로 잇는다. 빈칸으로 바꾸면 문법 오류가 된다
      for (const run of both(at.기본값("'a'\n'b'"), "postgres")) expect(await run()).toContain("DEFAULT ('a'\n'b')");
    });

    // psql은 NUL에서 줄을 자른다. 노트의 닫는 따옴표가 사라져 다음 노트에 적은 문이 실행됐다
    it("NUL 문자가 있으면 어디에 있든 SQL을 만들지 않는다", async () => {
      for (const dbml of [
        "Table t {\n  c int\n  Note: 'x\\0y'\n}\n",
        "Table t {\n  c text [default: 'x\\u0000y']\n}\n",
        'Table "t\0" {\n  c int\n}\n',
        "Enum e {\n  \"v\\0\"\n}\nTable t {\n  c e\n}\n",
      ])
        for (const d of DIALECTS) for (const run of both(dbml, d)) await expect(run(), JSON.stringify(dbml)).rejects.toThrow("NUL");
      const gone = 'Table "t\0" {\n  c int\n}\n'; // 지우는 표의 이름도 SQL에 들어간다
      await expect(buildMigration(gone, "Table z {\n  id int\n}\n", "postgres", { source: "a", base: "b", createdAt: "c" })).rejects.toThrow("NUL");
    });

    it("예시 데이터의 식도 막는다", async () => {
      for (const d of DIALECTS) await expect(dbmlToSql("Table t {\n  c int\n}\nrecords t(c) {\n  `1); DROP TABLE victim; --`\n}\n", d)).rejects.toThrow("t의 예시 데이터");
    });

    it("기준 문서에만 있는 식은 SQL에 쓰지 않으므로 막지 않는다", async () => {
      for (const d of DIALECTS) expect(await buildMigration(at.기본값("1; SELECT 1"), at.기본값("1"), d, { source: "a", base: "b", createdAt: "c" })).toContain("DEFAULT");
    });

    it("다대다 관계의 키가 enum이면 PostgreSQL이 아닌 방언은 연결 표를 만들지 못한다고 알린다", async () => {
      const dbml = 'Enum "x);drop" { a }\nTable a {\n  id "x);drop" [pk]\n}\nTable b {\n  id "x);drop" [pk]\n}\nRef: a.id <> b.id\n';
      for (const d of ["mysql", "mssql", "oracle"] as const) await expect(dbmlToSql(dbml, d)).rejects.toThrow("다대다");
      expect(await dbmlToSql(dbml, "postgres")).toContain('"a_id" "x);drop"');
    });
  });

  // 대문자로 적은 타입("VARCHAR(255)")을 통째로 이름처럼 감싸 PostgreSQL이 "type does not exist"로 멈추던 문제
  it.each([
    ["VARCHAR(255)", "VARCHAR(255)"],
    ["Decimal(10,2)", "Decimal(10,2)"],
    ["TIMESTAMPTZ", "TIMESTAMPTZ"],
    ["INT8", "INT8"],
    ["TEXT[]", "TEXT[]"],
    ["CITEXT", "CITEXT"],
    ["GEOMETRY(Point,4326)", "GEOMETRY(Point,4326)"],
    ['"timestamp(3) with time zone"', "timestamp(3) with time zone"],
    ['"CHARACTER VARYING(20)"', "CHARACTER VARYING(20)"],
    ['"interval day to second(3)"', "interval day to second(3)"],
    ["public.citext", "public.citext"],
    ["extensions.vector(3)", "extensions.vector(3)"],
    ["Ext.Geo", '"Ext"."Geo"'],
    ["MyDomain", '"MyDomain"'],
    ["MyDomain(3)", '"MyDomain"(3)'],
    ['"my type"', '"my type"'],
    ["USER", '"USER"'],
  ])("PostgreSQL 타입 %s는 내보내기와 마이그레이션 모두 %s로 쓴다", async (dbml, sql) => {
    const text = `Table t {\n  id int [pk]\n  c ${dbml}\n}\n`;
    expect(/"c" (.*)/.exec(await dbmlToSql(text, "postgres"))![1]).toBe(sql);
    const migration = await buildMigration("Table t {\n  id int [pk]\n}\n", text, "postgres", { source: "a", base: "b", createdAt: "c" });
    expect(migration).toContain(`ADD COLUMN "c" ${sql};`);
  });

  it("PostgreSQL 예시 데이터의 CAST도 컬럼과 같은 타입으로 쓴다", async () => {
    const cast = async (type: string) => /CAST\(.*/.exec(await dbmlToSql(`Table t {\n  id int\n  c ${type}\n}\nrecords t(id, c) {\n  1, "a"\n}\n`, "postgres"))![0];
    expect(await cast("uuid")).toBe("CAST('a' AS uuid));");
    expect(await cast("extensions.vector(3)")).toBe("CAST('a' AS extensions.vector(3)));");
    expect(await cast("MyDomain")).toBe("CAST('a' AS \"MyDomain\"));");
  });

  it("PostgreSQL 자동 증가는 int8 같은 별칭의 크기를 지킨다", async () => {
    const col = async (type: string) => /"id" (.*)/.exec(await dbmlToSql(`Table t {\n  id ${type} [pk, increment]\n}\n`, "postgres"))![1];
    expect(await col("int8")).toBe("BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY");
    expect(await col("int2")).toBe("SMALLINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY");
    expect(await col("serial8")).toBe("BIGSERIAL PRIMARY KEY");
    const none = "Table z {\n  id int [pk]\n}\n";
    expect(await buildMigration(none, `${none}Table t {\n  id int8 [pk, increment]\n}\n`, "postgres", { source: "a", base: "b", createdAt: "c" })).toContain('"id" BIGINT GENERATED BY DEFAULT AS IDENTITY');
  });

  it("PostgreSQL enum 이름은 컬럼 타입 자리에서도 따옴표로 감싼다", async () => {
    const col = async (name: string, schema = "") => /"c" (.*)/.exec(await dbmlToSql(`Enum ${schema}"${name}" { a }\nTable t {\n  c ${schema}"${name}"\n}\n`, "postgres"))![1];
    expect(await col("user-status")).toBe('"user-status"');
    expect(await col("x);drop/**/table/**/t;--")).toBe('"x);drop/**/table/**/t;--"');
    expect(await col("user-status", "core.")).toBe('"core"."user-status"');
    expect(await col("User Status")).toBe('"User Status"');
    expect(await col("status")).toBe("status");
    // 마이그레이션은 감싸지 않아 "user-status"가 깨지고, 이름에 적은 문이 그대로 실행됐다
    const added = async (name: string, schema = "") =>
      /ADD COLUMN "c" (.*);$/m.exec(
        await buildMigration("Table t {\n  id int\n}\n", `Enum ${schema}"${name}" { a }\nTable t {\n  id int\n  c ${schema}"${name}"\n}\n`, "postgres", { source: "a", base: "b", createdAt: "c" }),
      )![1];
    expect(await added("user-status")).toBe('"user-status"');
    expect(await added("x);drop/**/table/**/t;--")).toBe('"x);drop/**/table/**/t;--"');
    expect(await added("user-status", "core.")).toBe('"core"."user-status"');
    expect(await added("status", '"co-re".')).toBe('"co-re"."status"');
    expect(await added("status")).toBe("status");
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
