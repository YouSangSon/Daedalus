import { Parser } from "@dbml/core";
import { buildMigration } from ".";
import { describe, expect, it } from "vitest";
import { dbmlToSql } from "../sqlCore";
import { diffSchemas, mentions, type Change } from "./diff";
import { snapshot, type NormalizedModel } from "./snapshot";
import { migrationSql, type SqlDialect } from "./sql/index";

const DIALECTS: SqlDialect[] = ["postgres", "mysql", "mssql", "oracle"];
const FIXTURES = import.meta.glob<string>("./fixtures/*.dbml", { query: "?raw", import: "default", eager: true });
const header = { source: "지금.dbml", base: "파일 기준.dbml", createdAt: "2026-12-15T00:00:00Z" };

const snap = (text: string) => snapshot(new Parser().parse(text, "dbmlv2").normalize() as unknown as NormalizedModel);
const read = (name: string) => FIXTURES[`./fixtures/${name}`];
function pair(name: string) {
  const before = snap(read(`${name}.before.dbml`));
  const after = snap(read(`${name}.after.dbml`));
  return { before, after, diff: diffSchemas(before, after) };
}
const sqlOf = (name: string, dialect: SqlDialect, includeDestructive = false) => {
  const { before, after, diff } = pair(name);
  return migrationSql(diff, { before, after }, dialect, header, { includeDestructive });
};
/** 주석이 아닌(실행되는) 줄만 */
const live = (sql: string) =>
  sql
    .split("\n")
    .filter((l) => !l.startsWith("--"))
    .join("\n");
/** 경고 목록에서 그 문장을 가진 경고의 번호 */
const warningNumber = (sql: string, text: string) => {
  const line = sql.split("\n").find((l) => /^-- \[\d+\] \(/.test(l) && l.includes(text));
  expect(line, `경고 "${text}"`).toBeDefined();
  return Number(/^-- \[(\d+)\]/.exec(line!)![1]);
};
/** 본문(경고 목록 뒤)에서 그 말을 담은 줄 */
const bodyLines = (sql: string, word: string) =>
  sql
    .split("\n")
    .slice(sql.split("\n").findIndex((l) => /^-- \d+\. /.test(l)))
    .filter((l) => l.includes(word) && !/^-- \d+\. /.test(l));
const opsOf = (changes: Change[]) => changes.map((c) => c.op);
/** 고정 쌍 없이 DBML 두 개로 */
const sqlFrom = (beforeText: string, afterText: string, dialect: SqlDialect, includeDestructive = false) => {
  const before = snap(beforeText);
  const after = snap(afterText);
  return migrationSql(diffSchemas(before, after), { before, after }, dialect, header, { includeDestructive });
};
/** 첫 줄 "-- 경고"부터 빈 줄 전까지 */
const warningSection = (sql: string) => {
  const lines = sql.split(/\r\n|\r|\n/);
  const start = lines.indexOf("-- 경고");
  return lines.slice(start, lines.indexOf("", start));
};
const pairs = Object.keys(FIXTURES)
  .filter((f) => f.endsWith(".before.dbml"))
  .map((f) => f.slice("./fixtures/".length, -".before.dbml".length));

describe("스냅숏", () => {
  it("실제 NOT NULL, 기본키, 컬럼 unique, enum 값, 기본값, 주석을 담는다", () => {
    const s = snap(`Enum s {
  a
  b
}

Table t [note: '표'] {
  id int [pk, increment]
  code varchar(10) [unique, not null]
  st s [default: 'a']
  score decimal(5,1) [default: 1.5, note: '점수']
  plain int

  indexes {
    (code, st) [name: 'ix_code_st']
  }
}`);
    const t = s.tables[0];
    const col = (name: string) => t.columns.find((c) => c.name === name)!;
    expect(t.primaryKey).toEqual(["id"]);
    expect(col("id")).toMatchObject({ notNull: true, increment: true });
    expect(col("plain")).toMatchObject({ notNull: false, increment: false });
    expect(col("st").enum?.values).toEqual(["a", "b"]);
    expect(col("st").default).toEqual({ type: "string", value: "a" });
    expect(col("score")).toMatchObject({ type: "decimal(5,1)", default: { type: "number", value: "1.5" }, note: "점수" });
    expect(t.note).toBe("표");
    expect(t.indexes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ unique: true, columns: [expect.objectContaining({ value: "code" })] }),
        expect.objectContaining({ name: "ix_code_st", unique: false }),
      ]),
    );
    expect(t.indexes.find((i) => i.unique)?.name).toBeUndefined();
  });
});

describe("변경 목록", () => {
  it.each(pairs)("%s: 같은 스키마끼리는 바뀐 것이 없다", (name) => {
    const after = snap(read(`${name}.after.dbml`));
    expect(diffSchemas(after, after)).toEqual({ changes: [], renames: [] });
    expect(migrationSql(diffSchemas(after, after), { before: after, after }, "postgres", header)).toContain("-- 바뀐 것이 없습니다");
  });

  it.each(pairs)("%s: 기준과 지금이 다르면 변경이 하나 이상 나온다", (name) => {
    expect(pair(name).diff.changes.length).toBeGreaterThan(0);
  });

  it("컬럼 더하기·고치기와 enum 만들기·바꾸기·지우기를 낸다", () => {
    expect(opsOf(pair("add-column").diff.changes)).toEqual(["addColumn", "addColumn", "addColumn", "addColumn"]);
    // st는 enum 값이, k는 타입(enum → varchar)이 바뀐다. SQL Server·Oracle의 enum CHECK는 이름 없는 CHECK 묶음으로 다시 건다
    expect(opsOf(pair("enum").diff.changes)).toEqual(["alterEnum", "createEnum", "addColumn", "alterColumn", "alterColumn", "replaceUnnamedChecks", "dropEnum"]);
  });

  it("표를 지우면 그 표를 참조하던 외래키 지우기가 그 표 때문(becauseOf)이다", () => {
    const changes = pair("drop-table").diff.changes;
    expect(changes.find((c) => c.op === "dropForeignKey")?.becauseOf).toBe("public.users");
    expect(changes.find((c) => c.op === "dropTable")).toBeDefined();
  });
});

describe("이름이 같은 외래키", () => {
  const tables = ["users", "orders", "invoices"].map((t) => `Table ${t} {\n  id int [pk]\n  user_id int\n}\n`).join("");
  const refs = (orders: string | null, invoices: string | null) =>
    tables + [["orders", orders], ["invoices", invoices]].map(([t, set]) => (set === null ? "" : `Ref fk_user: ${t}.user_id > users.id${set}\n`)).join("");
  const both = refs("", "");
  const statements = (sql: string, re: RegExp) => live(sql).split("\n").filter((l) => re.test(l));

  it.each(DIALECTS)("%s: 표가 다르면 서로 다른 외래키다", (d) => {
    expect(statements(sqlFrom(tables, both, d), /ADD CONSTRAINT/)).toHaveLength(2);
    expect(statements(sqlFrom(both, tables, d), /DROP (CONSTRAINT|FOREIGN KEY)/)).toHaveLength(2);
    const drop = statements(sqlFrom(both, refs(null, ""), d), /DROP (CONSTRAINT|FOREIGN KEY)|ADD CONSTRAINT/);
    expect(drop).toHaveLength(1);
    expect(drop[0]).toMatch(/orders.*DROP/);
    const cascade = statements(sqlFrom(both, refs(" [delete: cascade]", ""), d), /DROP (CONSTRAINT|FOREIGN KEY)|ADD CONSTRAINT/);
    expect(cascade).toEqual([expect.stringMatching(/orders.*DROP/), expect.stringMatching(/orders.*ADD CONSTRAINT.*ON DELETE CASCADE/)]);
  });
});

// 스키마를 비교하는 쪽이 어떤 속성을 통째로 놓치면 "바뀐 것이 없습니다"가 나온다. 내보내기와 견주어 그런 구멍을 찾는다
describe("한 줄씩 지운 문서", () => {
  const DOC = `Enum st {
  a
  b
}
Table users [note: '표'] {
  id int [pk, increment]
  code varchar(10) [unique, not null, default: 'x', note: '메모']
  s st [not null, default: 'a']
  age int [check: \`age > 0\`]
}
Table orders {
  id int [pk]
  user_id int [not null]
  invoice_id int
  indexes {
    user_id [name: 'ix_user']
    (user_id, invoice_id) [unique]
  }
  checks {
    \`id > 0\` [name: 'ck_id']
    \`id < 100\`
  }
}
Table invoices {
  id int [pk]
  user_id int
}
Ref fk_user: orders.user_id > users.id [delete: cascade, update: cascade]
Ref fk_user: invoices.user_id > users.id
Ref: orders.invoice_id > invoices.id
`;
  /** 줄 하나, 또는 대괄호 안의 설정 하나를 뺀 문서들 */
  const variants = DOC.split("\n").flatMap((line, i, all) => {
    const put = (x: string[]) => [...all.slice(0, i), ...x, ...all.slice(i + 1)].join("\n");
    const settings = /\[(.*)\]/.exec(line)?.[1].split(", ") ?? [];
    const rest = (s: string) => settings.filter((x) => x !== s).join(", ");
    return [{ what: line, text: put([]) }, ...settings.map((s) => ({ what: `${line} - ${s}`, text: put([line.replace(/ \[.*\]/, rest(s) && ` [${rest(s)}]`)]) }))];
  });
  const lines = (sql: string) => JSON.stringify(sql.split("\n").map((l) => l.replace(/,$/, "")).sort());

  it.each(DIALECTS)("%s: 내보낸 SQL이 달라지면 마이그레이션도 비어 있지 않다", async (d) => {
    const full = lines(await dbmlToSql(DOC, d));
    let compared = 0;
    for (const { what, text } of variants) {
      const sql = await dbmlToSql(text, d).catch(() => null); // 중괄호 줄처럼 빼면 문서가 깨지는 줄
      if (sql === null || lines(sql) === full) continue;
      compared++;
      for (const out of [sqlFrom(DOC, text, d), sqlFrom(text, DOC, d)]) expect(out, what).not.toContain("바뀐 것이 없습니다");
    }
    expect(compared).toBeGreaterThan(25);
  });
});

describe("RENAME 후보", () => {
  it("같은 타입의 사라진 것과 생긴 것이 하나씩이면 후보로 알린다", () => {
    expect(pair("rename").diff.renames).toEqual([
      { kind: "column", table: { schema: "public", name: "people" }, from: "full_name", to: "display_name" },
      { kind: "table", table: { schema: "public", name: "old_logs" }, from: "old_logs", to: "new_logs" },
    ]);
  });

  it("같은 타입의 사라진 컬럼이 둘이면 짐작하지 않는다", () => {
    const before = snap("Table t {\n  id int [pk]\n  a int\n  b int\n}");
    const after = snap("Table t {\n  id int [pk]\n  c int\n}");
    expect(diffSchemas(before, after).renames).toEqual([]);
  });

  it("후보는 실행하지 않는 주석이다", () => {
    for (const d of DIALECTS) {
      const sql = sqlOf("rename", d, true);
      expect(sql).toMatch(/^-- 이름을 바꾼 것이라면/m);
      expect(live(sql)).not.toMatch(/RENAME|sp_rename/);
    }
  });

  it("짝을 못 찾은 사라진 표와 새 표가 함께 있으면 데이터가 옮겨지지 않는다고 경고한다", () => {
    const WARNING = "이 SQL은 데이터를 옮기지 않으니";
    const users = "Table users {\n id int [pk]\n name varchar(50)\n}\n";
    const members = "Table members {\n id int [pk]\n name varchar(50)\n email varchar(255)\n}\n";
    const tags = "Table tags {\n id int [pk]\n}\n";
    const labels = "Table labels {\n id int [pk]\n}\n";
    const sql = (from: string, to: string, dialect: SqlDialect = "postgres") => {
      const [before, after] = [snap(from), snap(to)];
      return migrationSql(diffSchemas(before, after), { before, after }, dialect, header);
    };
    for (const dialect of DIALECTS) {
      const out = sql(users, members, dialect);
      expect(out).toContain("사라진 표(users)와 새 표(members)가 있습니다");
      expect(live(out)).not.toContain(WARNING);
    }
    // 짝을 찾은 tags → labels는 이 경고에서 빠진다
    expect(sql(users + tags, members + labels)).toContain("사라진 표(users)와 새 표(members)가 있습니다");
    expect(sql(tags, labels)).not.toContain(WARNING);
    expect(sql(users, users + tags)).not.toContain(WARNING);
    expect(sql(users + tags, users)).not.toContain(WARNING);
  });
});

describe("딸린 제약 넓히기", () => {
  it("타입이 바뀌는 컬럼의 기본키·유니크·인덱스·외래키를 지우고 다시 만든다", () => {
    const changes = pair("type-with-keys").diff.changes;
    const on = (op: Change["op"], table: string) =>
      changes.filter((c) => c.op === op && ("table" in c ? ("id" in c.table ? c.table.id.name : c.table.name) === table : "fk" in c && c.fk.table.name === table));
    expect(on("dropPrimaryKey", "parents")).toHaveLength(1);
    expect(on("addPrimaryKey", "parents")).toHaveLength(1);
    expect(on("dropIndex", "parents")).toHaveLength(1); // code 유니크
    expect(on("dropIndex", "children")).toHaveLength(1); // parent_id 인덱스
    expect(on("dropForeignKey", "children")).toHaveLength(2);
    expect(on("addForeignKey", "children")).toHaveLength(2);
  });

  it("지우는 유니크를 참조하는 외래키도 다시 만든다", () => {
    const changes = pair("fk-to-changed-unique").diff.changes;
    expect(opsOf(changes)).toEqual(expect.arrayContaining(["dropIndex", "addIndex", "dropForeignKey", "addForeignKey"]));
    expect(changes.find((c) => c.op === "dropForeignKey")?.becauseOf).toBeUndefined();
  });

  it("NULL 허용만 바뀌는 컬럼의 키·CHECK는 SQL Server에서만 지우고 다시 만든다", () => {
    const rebuilt = pair("null-on-keyed").diff.changes.filter((c) => c.optional).flatMap((c) => [c, ...(c.again ? [c.again] : [])]);
    expect(opsOf(rebuilt)).toEqual(expect.arrayContaining(["dropIndex", "addIndex", "dropForeignKey", "addForeignKey", "replaceUnnamedChecks"]));
    expect(sqlOf("null-on-keyed", "mssql")).toMatch(/DROP INDEX|DROP CONSTRAINT/);
    for (const d of ["postgres", "mysql", "oracle"] as const) expect(live(sqlOf("null-on-keyed", d))).not.toMatch(/DROP|ADD (UNIQUE|FOREIGN|CHECK)|CREATE INDEX/);
  });
});

// 받은 SQL은 주석을 풀지 않은 채 실행해도 중간에 멈추지 않아야 한다
describe("주석으로 둔 문과 실행문의 순서", () => {
  const statements = (sql: string) => sql.split("\n").filter((l) => /DROP|ALTER|MODIFY|CREATE|ADD/.test(l) && !/^-- (\[\d+\] \(|\d+\. |이름을)/.test(l));
  const live = (sql: string, re = /./) => statements(sql).filter((l) => !l.startsWith("--") && re.test(l));
  const held = (sql: string, re = /./) => statements(sql).filter((l) => l.startsWith("-- [") && re.test(l));

  // 지우는 표·컬럼에 딸린 제약 가운데 다른 실행문을 막는 것. 이것만 먼저 지우고 경고에 적는다
  const RELEASED: Record<string, Record<SqlDialect, string[]>> = {
    // users.id의 타입을 바꾼다. PostgreSQL은 정수끼리면 외래키를 둔 채 바꾼다
    "held-table-fk": { postgres: [], mysql: ["fk_audit_user"], mssql: ["fk_audit_user"], oracle: ["fk_audit_user"] },
    // 같은 인덱스의 tenant는 타입을, 같은 CHECK의 low는 NOT NULL을 바꾼다
    "held-column-key": { postgres: [], mysql: [], mssql: ["ix_docs_tenant_code", "ck_docs_range"], oracle: ["ix_docs_tenant_code"] },
    // 새 표가 지울 표의 인덱스·외래키·CHECK 이름을 그대로 쓴다. 이름이 스키마에서 하나뿐인 것만 막는다
    "rename-table-names": { postgres: ["ix_order_user"], mysql: ["fk_order_user", "ck_order_total"], mssql: ["fk_order_user", "ck_order_total"], oracle: ["fk_order_user", "ix_order_user", "ck_order_total"] },
  };
  it.each(Object.keys(RELEASED).flatMap((name) => DIALECTS.map((d) => [name, d] as const)))("%s, %s: 실행문을 막는 제약만 먼저 지운다", (name, d) => {
    const sql = sqlOf(name, d);
    const dropped = live(sql, /DROP/).map((l) => /\b(?:fk|ix|ck)_\w+/.exec(l)?.[0]);
    // 이름 없는 기본키와 fk_orders_user는 지웠다가 다시 만드는 쌍이다
    expect(dropped.filter((n) => n && n !== "fk_orders_user").sort()).toEqual([...RELEASED[name][d]].sort());
    expect(warningSection(sql).filter((l) => /\(지움\) .*를 먼저 지웁니다/.test(l))).toHaveLength(RELEASED[name][d].length);
    expect(held(sql, /DROP TABLE|DROP COLUMN/).length).toBeGreaterThan(0);
  });

  it("PostgreSQL도 외래키로 이을 수 없는 타입으로 바꾸면 외래키를 먼저 지운다", () => {
    const doc = (type: string, rest: string) => `Table users {\n  id ${type} [pk]\n}\nTable orders {\n  id int [pk]\n  user_id ${type}\n}\nRef fk_o: orders.user_id > users.id\n${rest}`;
    const log = "Table audit_log {\n  id int [pk]\n  user_id varchar(36)\n}\nRef fk_log: audit_log.user_id > users.id\n";
    const sql = sqlFrom(doc("varchar(36)", log), doc("uuid", ""), "postgres");
    expect(live(sql, /fk_/).map((l) => /(DROP|ADD) CONSTRAINT "\w+"/.exec(l)![0])).toEqual(['DROP CONSTRAINT "fk_o"', 'DROP CONSTRAINT "fk_log"', 'ADD CONSTRAINT "fk_o"']);
  });

  it.each(DIALECTS)("%s: 참조하는 기본키가 바뀌면 지울 표의 외래키를 먼저 지운다", (d) => {
    const users = (id: string, code: string) => `Table users {\n  id int [${id}]\n  code int [${code}]\n}\n`;
    const sql = sqlFrom(`${users("pk", "not null")}Table audit_log {\n  id int [pk]\n  user_id int\n}\nRef fk_log: audit_log.user_id > users.id\n`, users("not null", "pk"), d);
    expect(live(sql, /fk_log/)).toHaveLength(1);
    expect(held(sql, /DROP TABLE/)).toHaveLength(1);
  });

  it.each(["postgres", "mysql"] as const)("%s: 타입만 바뀌면 기본키·유니크·인덱스를 다시 만들지 않는다", (d) => {
    const sql = sqlOf("type-with-keys", d);
    expect(live(sql, /PRIMARY KEY|INDEX|UNIQUE/)).toEqual([]);
    expect(live(sql, /TYPE|MODIFY/)).toHaveLength(4);
  });

  it.each(DIALECTS)("%s: 지울 컬럼이 든 기본키를 없앨 때, 남는 컬럼의 NOT NULL 풀기도 같은 주석이다", (d) => {
    const sql = sqlOf("held-primary-key", d);
    expect(live(sql)).toEqual([]);
    expect(held(sql, /NULL|MODIFY/).length).toBeGreaterThan(0);
  });

  it("MySQL은 외래키가 쓰는 인덱스를 지울 때 외래키를 지웠다가 다시 만든다", () => {
    const index = (columns: string, name: string) => `    ${columns} [name: '${name}']\n`;
    const doc = (...indexes: string[]) => `Table u {\n  id int [pk]\n}\nTable t {\n  id int [pk]\n  u_id int\n  v int\n${indexes.length > 0 ? `  indexes {\n${indexes.join("")}  }\n` : ""}}\nRef fk_u: t.u_id > u.id\n`;
    const [own, other] = [index("u_id", "ix_u"), index("(u_id, v)", "ix_uv")];
    expect(live(sqlFrom(doc(own), doc(), "mysql"), /fk_u|ix_u/).map((l) => /(DROP|ADD) \w+/.exec(l)![0])).toEqual(["DROP FOREIGN", "DROP INDEX", "ADD CONSTRAINT"]);
    // 다른 인덱스가 그 컬럼으로 시작하면 막히지 않는다
    expect(live(sqlFrom(doc(own, other), doc(other), "mysql"))).toEqual([expect.stringContaining("DROP INDEX `ix_u`")]);
    expect(live(sqlFrom(doc(own), doc(), "postgres"))).toEqual([expect.stringContaining('DROP INDEX "ix_u"')]);
  });

  describe("값을 깎아 주석으로 둔 타입 바꾸기", () => {
    it.each(DIALECTS)("%s: 그 컬럼에 걸린 제약 다시 만들기도 같은 주석이다", (d) => {
      const doc = (type: string) => `Table p {\n  code ${type} [pk]\n  n int\n  checks {\n    \`code > 0\` [name: 'ck_code']\n  }\n}\nTable c {\n  id int [pk]\n  p_code ${type}\n}\nRef fk_p: c.p_code > p.code\n`;
      // Oracle은 소수 자릿수를 줄이면 오류로 멈추므로 주석이 아니다
      const sql = sqlFrom(doc("decimal(12,2)"), doc("int"), d);
      if (d === "oracle") expect(live(sql, /fk_p/)).toHaveLength(2);
      else expect(live(sql)).toEqual([]);
    });

    it.each(["postgres", "mysql", "mssql"] as const)("%s: 새 타입이라야 걸 수 있는 외래키·CHECK도 같은 주석이다", (d) => {
      const doc = (type: string, rest: string) => `Table p {\n  id int [pk]\n}\nTable c {\n  id int [pk]\n  p_id ${type}\n  other int\n${rest}`;
      const sql = sqlFrom(doc("decimal(12,2)", "}\n"), doc("int", "  checks {\n    `p_id % 2 = 0` [name: 'ck_even']\n    `other > 0` [name: 'ck_other']\n  }\n}\nRef fk_p: c.p_id > p.id\n"), d);
      const n = warningNumber(sql, "소수 부분이");
      for (const name of ["fk_p", "ck_even"]) expect(statements(sql).filter((l) => l.includes(name))).toEqual([expect.stringMatching(new RegExp(`^-- \\[${n}\\] `))]);
      expect(live(sql)).toEqual([expect.stringContaining("ck_other")]);
    });
  });

  it("SQL Server: enum에서 값을 빼 주석이 된 CHECK 묶음이 붙든 컬럼은 고치기도 같은 주석이다", () => {
    const doc = (values: string, type: string) => `Enum st {\n  a\n${values}}\nTable t {\n  id int [pk]\n  s st\n  n ${type}\n  checks {\n    \`n > 0\`\n  }\n}\n`;
    const sql = sqlFrom(doc("  b\n", "int"), doc("", "bigint"), "mssql");
    expect(live(sql)).toEqual([]);
    expect(held(sql, /ALTER COLUMN \[n\]/)).toHaveLength(1);
  });
});

// MySQL은 키가 없는 자동 증가 컬럼을 받지 않는다(오류 1075). 문이 실제로 실행되는지는 고정 쌍 increment-*의 왕복 시험이 본다
describe("자동 증가 컬럼과 키", () => {
  const doc = (columns: string, indexes = "") => `Table t {\n${columns}\n${indexes && `  indexes {\n${indexes}\n  }\n`}}\n`;
  const run = (sql: string) => live(sql).split("\n").filter(Boolean);

  it.each<[string, string, string, string[]]>([
    ["타입만 바꾸면 기본키를 두고", doc("id int [pk, increment]"), doc("id bigint [pk, increment]"), ["MODIFY COLUMN `id` bigint NOT NULL AUTO_INCREMENT"]],
    ["기본키 없는 표에 더할 때", doc("x int"), doc("id int [pk, increment]\nx int"), ["ADD COLUMN `id` int NOT NULL AUTO_INCREMENT, ADD PRIMARY KEY (`id`)"]],
    [
      "연결 표에 대리키를 더할 때",
      doc("a int [pk]\nb int [pk]"),
      doc("id int [pk, increment]\na int [not null]\nb int [not null]", "(a, b) [unique]"),
      ["ADD COLUMN `id` int NOT NULL AUTO_INCREMENT, DROP PRIMARY KEY, ADD PRIMARY KEY (`id`)", "ADD UNIQUE INDEX (`a`, `b`)"],
    ],
    ["기본키를 다른 컬럼으로 옮길 때", doc("id int [pk, increment]\nu int [not null]"), doc("id int [unique, increment]\nu int [pk]"), ["DROP PRIMARY KEY, ADD PRIMARY KEY (`u`), ADD UNIQUE INDEX (`id`)"]],
    ["자동 증가를 다른 컬럼으로 옮길 때", doc("id int [pk, increment]\ns int [unique, not null]"), doc("id int [pk]\ns int [unique, increment]"), ["MODIFY COLUMN `id` int NOT NULL, MODIFY COLUMN `s` int NOT NULL AUTO_INCREMENT"]],
    ["기본키와 자동 증가를 함께 없앨 때", doc("id int [pk, increment]"), doc("id int"), ["MODIFY COLUMN `id` int, DROP PRIMARY KEY"]],
    ["기본키에서 뺀 컬럼이 NULL을 허용할 때", doc("a int [pk]\nb int [pk]"), doc("a int [pk]\nb int"), ["MODIFY COLUMN `b` int, DROP PRIMARY KEY, ADD PRIMARY KEY (`a`)"]],
    ["기대던 인덱스를 다시 정의할 때", doc("id int [increment]\nx int", "id [name: 'ix']"), doc("id int [increment]\nx int", "(id, x) [name: 'ix']"), ["DROP INDEX `ix`, ADD INDEX `ix` (`id`, `x`)"]],
  ])("MySQL은 %s 한 문으로 쓴다", (_, before, after, specs) => {
    expect(run(sqlFrom(before, after, "mysql"))).toEqual(specs.map((s) => `ALTER TABLE \`t\` ${s};`));
  });

  it("MySQL: 자동 증가 컬럼이 기대던 이름 없는 유니크는 새 기본키를 만든 뒤에 지운다", () => {
    const sql = live(sqlFrom(doc("id int [unique, increment]"), doc("id int [pk, increment]"), "mysql"));
    expect(sql.indexOf("ADD PRIMARY KEY")).toBeGreaterThan(-1);
    expect(sql.indexOf("DROP INDEX")).toBeGreaterThan(sql.indexOf("ADD PRIMARY KEY"));
  });

  it("MySQL: 지울 컬럼이 기본키였으면 새 자동 증가 기본키를 위해 먼저 지우고 알린다", () => {
    const sql = sqlFrom(doc("code int [pk]\nx int"), doc("id int [pk, increment]\nx int"), "mysql");
    expect(run(sql)).toEqual(["ALTER TABLE `t` ADD COLUMN `id` int NOT NULL AUTO_INCREMENT, DROP PRIMARY KEY, ADD PRIMARY KEY (`id`);"]);
    warningNumber(sql, "기본키 t(code)를 먼저 지웁니다");
    expect(bodyLines(sql, "DROP COLUMN `code`")).toEqual([expect.stringMatching(/^-- \[\d+\] /)]);
  });

  // 이 셋은 표마다 자동 증가 컬럼을 하나만 받는다. 컬럼 이름을 바꾼 문서에서는 옛 컬럼 지우기가 주석이라 새 컬럼을 먼저 더할 수 없다
  const renamed = (id: string) => `Table users {\n  ${id} int [pk, increment, note: '번호']\n}\nTable orders {\n  id int [pk]\n  u int\n}\nRef fk_o: orders.u > users.${id}\n`;
  it.each(["mysql", "mssql", "oracle"] as const)("%s: 지울 자동 증가 컬럼이 남아 있는 동안은 새 자동 증가 컬럼도, 그것을 쓰는 문도 같은 주석이다", (d) => {
    const sql = sqlFrom(renamed("id"), renamed("user_id"), d);
    expect(run(sql)).toEqual([]);
    const n = warningNumber(sql, "컬럼 users.id를 지웁니다");
    expect(new Set(bodyLines(sql, "user_id").flatMap((l) => /^-- \[(\d+)\]/.exec(l)?.[1] ?? []))).toEqual(new Set([`${n}`]));
  });

  it("모두 풀어 실행하면 옛 자동 증가를 없앤 뒤에 새 자동 증가 컬럼을 더한다", () => {
    expect(run(sqlFrom(renamed("id"), renamed("user_id"), "mysql", true))).toContain(
      "ALTER TABLE `users` ADD COLUMN `user_id` int NOT NULL AUTO_INCREMENT COMMENT '번호', MODIFY COLUMN `id` int COMMENT '번호', DROP PRIMARY KEY, ADD PRIMARY KEY (`user_id`);",
    );
    for (const d of ["mssql", "oracle"] as const) {
      const sql = live(sqlFrom(renamed("id"), renamed("user_id"), d, true));
      expect(sql.indexOf("DROP COLUMN")).toBeGreaterThan(-1);
      expect(sql.indexOf("IDENTITY")).toBeGreaterThan(sql.indexOf("DROP COLUMN"));
    }
  });

  it("PostgreSQL은 자동 증가 컬럼이 여럿이어도 되므로 새 컬럼을 바로 더한다", () => {
    expect(run(sqlFrom(renamed("id"), renamed("user_id"), "postgres")).filter((l) => /ADD COLUMN/.test(l))).toHaveLength(1);
  });

  it("MySQL: 있는 컬럼을 자동 증가로 바꾸면 값이 0인 행이 새 번호를 받는다고 알린다", () => {
    warningNumber(sqlFrom(doc("id int [pk]"), doc("id int [pk, increment]"), "mysql"), "값이 0인 행은 새 번호를 받습니다");
  });
});

describe("조용히 빠지거나 DB가 거부하던 변경", () => {
  const t = (column: string, extra = "") => `Table t {\n  ${column}\n  x int\n}\n${extra}`;
  const enums = (a: string, b = "") => `Enum st {\n${a}\n}\n${b}`;

  it("PostgreSQL: 있는 컬럼에 자동 증가를 더하면 번호를 있는 값 다음으로 맞춘다", () => {
    const sql = live(sqlFrom(t("id int [pk]"), t("id int [pk, increment]"), "postgres"));
    expect(sql).toMatch(/ADD GENERATED BY DEFAULT AS IDENTITY;[\s\S]*setval\(pg_get_serial_sequence\('"t"', 'id'\), GREATEST\(COALESCE\(\(SELECT MAX\("id"\) FROM "t"\), 0\), 0\) \+ 1, false\)/);
  });

  it("PostgreSQL: 기본값이 있는 컬럼은 기본값을 지우고 타입을 바꾼 뒤 다시 건다", () => {
    const sql = live(sqlFrom(t("s varchar [default: 'a']", enums("a")), t("s st [default: 'a']", enums("a")), "postgres"));
    expect(sql.split("\n").filter((l) => l.includes('COLUMN "s"')).map((l) => /DROP DEFAULT|TYPE|SET DEFAULT/.exec(l)![0])).toEqual(["DROP DEFAULT", "TYPE", "SET DEFAULT"]);
  });

  it("PostgreSQL: enum끼리는 text를 거쳐 캐스트하고, 이름의 대소문자만 달라도 다른 enum이다", () => {
    const sql = live(sqlFrom(t("s st", enums("a")), t("s ST", "Enum ST {\na\n}"), "postgres"));
    expect(sql).toContain('TYPE "ST" USING "s"::text::"ST"');
  });

  it("PostgreSQL: serial의 크기를 바꾸면 컬럼과 시퀀스를 함께 바꾼다", () => {
    const sql = live(sqlFrom(t("id serial [pk]"), t("id bigserial [pk]"), "postgres"));
    expect(sql).toContain('ALTER COLUMN "id" TYPE bigint ');
    expect(sql).toMatch(/ALTER SEQUENCE %s AS bigint/);
    // 타입에 적은 글자가 EXECUTE 문자열을 끊고 나가지 않는다
    const odd = sqlFrom(t("id serial [pk]"), t(`id "x', 'y'); DROP TABLE t; --" [pk, increment]`), "postgres");
    expect(odd).not.toContain("ALTER SEQUENCE");
    for (const l of live(odd).split("\n").filter((l) => l.includes("DROP TABLE"))) expect(l).toContain(`"x', 'y'); DROP TABLE t; --"`);
  });

  it("PostgreSQL: 더하지 못한 enum 값을 기본값으로 걸지 않는다", () => {
    const sql = sqlFrom(t("s st", enums("a\nb")), t("s st [default: 'c']", enums("a\nc")), "postgres");
    expect(live(sql)).not.toContain("SET DEFAULT");
    warningNumber(sql, "기본값 'c'도 걸지 않습니다");
  });

  it.each(["mssql", "oracle"] as const)("%s: 자동 증가를 더하지 못해도 타입과 주석은 바꾸고, 못 바꾼 것은 알린다", (d) => {
    const ref = "Table o {\n  t_id TYPE\n}\nRef: o.t_id > t.id\n";
    const sql = sqlFrom(t("id int [pk]", ref.replace("TYPE", "int")), t("id bigint [pk, increment, note: '번호']", ref.replace("TYPE", "bigint")), d);
    expect(live(sql)).toMatch(/[["]id["\]] bigint/);
    expect(live(sql)).toContain("번호");
    expect(warningSection(sql).some((l) => l.includes("(지원하지 않음)"))).toBe(true);
  });

  it("외래키 동작은 방언에 있는 말로 쓴다", () => {
    const before = "Table u {\n  id int [pk]\n}\nTable o {\n  u int\n}\n";
    const after = `${before}Ref: o.u > u.id [delete: restrict, update: cascade]\n`;
    expect(live(sqlFrom(before, after, "mssql"))).toContain("ON DELETE NO ACTION ON UPDATE CASCADE");
    const oracle = sqlFrom(before, after, "oracle");
    expect(live(oracle)).not.toMatch(/ON DELETE|ON UPDATE/);
    warningNumber(oracle, "ON UPDATE CASCADE를 뺍니다");
  });

  it("SQL Server: 한글 컬럼에 지은 인덱스 이름이 서로 겹치지 않는다", () => {
    const sql = live(sqlFrom("Table 회원 {\n  이름 int\n  나이 int\n}", "Table 회원 {\n  이름 int\n  나이 int\n  indexes {\n    이름\n    나이\n  }\n}", "mssql"));
    expect(sql).toContain("[ix_회원_이름]");
    expect(sql).toContain("[ix_회원_나이]");
  });

  it.each(DIALECTS)("%s: 있는 표에 거는 외래키와 CHECK는 실패할 수 있다고 알리고, 새 표에 딸린 것은 알리지 않는다", (d) => {
    const u = "Table u {\n  id int [pk]\n}\n";
    const o = (check: string) => `Table o {\n  u int\n${check}}\n`;
    const after = `${u}${o("  checks {\n    `u > 0` [name: 'ck_u']\n  }\n")}Ref: o.u > u.id\n`;
    const sql = sqlFrom(u + o(""), after, d);
    warningNumber(sql, "외래키 o(u) → u(id)를 겁니다");
    warningNumber(sql, "CHECK ck_u을 겁니다");
    expect(sqlFrom(u, after, d)).not.toContain("실패할 수 있음");
  });

  it.each(DIALECTS)("%s: DB에만 있던 CHECK까지 지우는 문에는 그렇다고 알린다", (d) => {
    const o = (e: string) => `Table o {\n  u int\n  checks {\n    \`${e}\`\n  }\n}\n`;
    warningNumber(sqlFrom(o("u > 0"), o("u > 1"), d), "DB에만 있던 CHECK는 사라지고");
  });

  it.each(["postgres", "mssql", "oracle"] as const)("%s: 이름 있는 유니크는 DB에서 가져온 제약일 수도 있어 찾아보고 지운다", (d) => {
    const o = (e: string) => `Table o {\n  u int\n  v int\n  indexes {\n    ${e}\n  }\n}\n`;
    const sql = live(sqlFrom(o("u [unique, name: 'uq']\nv"), o("v"), d));
    expect(sql).toMatch(/DROP CONSTRAINT/);
    expect(sql).toMatch(/DROP INDEX/);
  });
});

describe("데이터를 잃는 문", () => {
  it.each(DIALECTS)("%s: 컬럼·표 지우기는 번호 붙은 주석이고, includeDestructive일 때만 실행된다", (d) => {
    for (const name of ["drop-column", "drop-table"]) {
      const sql = sqlOf(name, d);
      expect(live(sql)).not.toMatch(/DROP (COLUMN|TABLE)/);
      expect(sql).toMatch(/^-- \[\d+\] .*DROP (COLUMN|TABLE)/m);
      expect(sql).toMatch(/^-- \[\d+\] \(지움\) .*아래 \[\d+\] 주석을 풀어야 실행됩니다\.$/m);
      expect(live(sqlOf(name, d, true))).toMatch(/DROP (COLUMN|TABLE)/);
    }
  });

  it.each(DIALECTS)("%s: 지워지는 컬럼에 딸린 인덱스·유니크 지우기는 그 컬럼과 같은 번호의 주석이다", (d) => {
    const sql = sqlOf("drop-column-named", d);
    const legacy = warningNumber(sql, "컬럼 users.legacy를 지웁니다");
    const code = warningNumber(sql, "컬럼 users.code를 지웁니다");
    expect(bodyLines(sql, "users_legacy").every((l) => l.startsWith(`-- [${legacy}] `))).toBe(true);
    expect(bodyLines(sql, "users_email_legacy").every((l) => l.startsWith(`-- [${legacy}] `))).toBe(true);
    expect(bodyLines(sql, "code").length).toBeGreaterThan(0);
    expect(bodyLines(sql, "code").every((l) => l.startsWith(`-- [${code}] `))).toBe(true);
  });

  it.each(DIALECTS)("%s: 지워지는 컬럼을 쓰던 이름 없는 CHECK 바꾸기는 그 컬럼의 주석이다", (d) => {
    const sql = sqlOf(d === "mysql" ? "check-drop-column-plain" : "check-drop-column", d);
    const old = warningNumber(sql, "컬럼 t.old를 지웁니다");
    expect(live(sql).trim()).toBe("");
    expect(bodyLines(sql, "CHECK").every((l) => l.startsWith(`-- [${old}] `))).toBe(true);
  });

  it("식이 컬럼을 쓰는지는 대소문자를 가리지 않고, 따옴표로 감싼 공백 있는 이름도 본다", () => {
    expect(mentions("PRICE > 0", "price")).toBe(true);
    expect(mentions('"unit price" > 0', "unit price")).toBe(true);
    expect(mentions("[unit price] > 0", "unit price")).toBe(true);
    expect(mentions("a_b > 0", "a")).toBe(false);
  });

  it.each([
    ["postgres", "drop-column-held"],
    ["mysql", "drop-column-held"],
    ["mssql", "drop-column-held"],
    ["postgres", "drop-column-held-quoted"],
    ["mssql", "drop-column-held-quoted"],
    ["oracle", "drop-column-held-quoted"],
  ] as const)("%s %s: 지워지는 컬럼을 쓰던 것은 같은 이름으로 다시 정의해도 지우기와 만들기가 모두 그 컬럼의 주석이다", (d, name) => {
    const sql = sqlOf(name, d);
    const b = warningNumber(sql, "컬럼 t.b를 지웁니다");
    const price = warningNumber(sql, "price를 지웁니다");
    // PostgreSQL의 이름 없는 CHECK 바꾸기는 남길 이름 목록에 ck_ab를 쓴다. 지우기·만들기 문만 본다
    const statements = (word: string) => bodyLines(sql, word).filter((l) => /^(-- \[\d+\] )?(DROP INDEX|CREATE UNIQUE INDEX|ALTER TABLE \S+ (DROP|ADD))/.test(l));
    expect(statements("ck_ab")).toHaveLength(2);
    // 이름 있는 유니크는 제약인지 인덱스인지 찾아 지우는 여러 줄짜리 문이다
    const unique = bodyLines(sql, "uq_ab");
    for (const verb of [/DROP INDEX/, /CREATE UNIQUE INDEX|ADD UNIQUE INDEX/]) expect(unique.some((l) => verb.test(l)), `${verb}`).toBe(true);
    for (const l of [...statements("ck_ab"), ...unique]) expect(l).toMatch(new RegExp(`^-- \\[${b}\\] `));
    expect(statements("ck_price")).toHaveLength(1);
    expect(statements("ck_price")[0]).toMatch(new RegExp(`^-- \\[${price}\\] `));
    expect(live(sqlOf(name, d, true))).toMatch(/uq_ab/);
  });

  it.each(["mssql", "oracle"] as const)("%s: enum 컬럼을 지우면서 이름 없는 CHECK를 바꾸면 CHECK 묶음 전체가 그 컬럼의 주석이다", (d) => {
    const sql = sqlOf("drop-column-held-quoted", d);
    const status = warningNumber(sql, "컬럼 t.status를 지웁니다");
    expect(bodyLines(sql, '"n" > 1').every((l) => l.startsWith(`-- [${status}] `))).toBe(true);
    expect(live(sql).trim()).toBe("");
  });

  it("PostgreSQL: 지워지는 컬럼을 식으로 쓰는 인덱스 지우기는 그 컬럼의 주석이다", () => {
    const sql = sqlOf("drop-column-expr-index", "postgres");
    const email = warningNumber(sql, "컬럼 users.email를 지웁니다");
    expect(bodyLines(sql, "ix_lower")).toEqual([`-- [${email}] DROP INDEX "ix_lower";`]);
  });

  it("enum 값 빼기는 PostgreSQL에서 지원하지 않는 변경이고, 다른 방언에서는 주석이다", () => {
    const pg = sqlOf("enum-narrow", "postgres");
    expect(pg).toMatch(/^-- \[\d+\] \(지원하지 않음\) PostgreSQL은 enum s의 값을/m);
    expect(live(pg).trim()).toBe("");
    for (const d of ["mysql", "mssql", "oracle"] as const) {
      const sql = sqlOf("enum-narrow", d);
      expect(sql).toMatch(/^-- \[\d+\] \(지움\) .*enum/im);
      expect(live(sql).trim()).toBe("");
      expect(live(sqlOf("enum-narrow", d, true)).trim()).not.toBe("");
    }
  });
});

describe("지원하지 않는 변경", () => {
  it("SQL Server·Oracle에서 있는 컬럼을 자동 증가로 바꾸면 경고만 낸다", () => {
    for (const d of ["mssql", "oracle"] as const) {
      const sql = sqlOf("increment-add", d, true);
      expect(sql).toMatch(/\(지원하지 않음\)/);
      expect(live(sql).trim()).toBe("");
    }
    expect(live(sqlOf("increment-add", "postgres"))).toContain("ADD GENERATED BY DEFAULT AS IDENTITY");
  });

  it("Oracle은 이름 없는 일반 인덱스를 만들지 않고 경고한다", () => {
    const sql = sqlOf("index", "oracle", true);
    expect(sql).toMatch(/\(지원하지 않음\) Oracle은 이름 없는 인덱스를 만들지 못합니다/);
  });
});

describe("PostgreSQL 타입 바꾸기", () => {
  const t = (type: string) => `Table t {\n  id int [pk]\n  s ${type}\n}\n`;
  const alter = (from: string, to: string) => live(sqlFrom(t(from), t(to), "postgres")).match(/ALTER COLUMN "s" TYPE .*;/)![0];

  it("길이만 줄이면 USING 없이 바꿔, 넘치는 값에서 실패하게 한다", () => {
    expect(alter("varchar(100)", "varchar(5)")).toBe('ALTER COLUMN "s" TYPE varchar(5);');
  });

  it("다른 타입에서 바꾸면 길이를 뺀 타입으로 캐스트한다. 새 길이로 캐스트하면 긴 값이 오류 없이 잘린다", () => {
    expect(alter("text", "varchar(5)")).toBe('ALTER COLUMN "s" TYPE varchar(5) USING "s"::varchar;');
    expect(alter("int", "decimal(10,2)")).toBe('ALTER COLUMN "s" TYPE decimal(10,2) USING "s"::decimal;');
    expect(alter("text", "char(5)")).toBe('ALTER COLUMN "s" TYPE char(5) USING "s"::text;');
    expect(alter("varchar", "bit(4)")).toBe('ALTER COLUMN "s" TYPE bit(4) USING "s"::varbit;');
    expect(alter("varbit", "bit(4)")).toBe('ALTER COLUMN "s" TYPE bit(4) USING "s"::varbit;');
    expect(alter("varchar[]", "bit(4)[]")).toBe('ALTER COLUMN "s" TYPE bit(4)[] USING "s"::varbit[];');
  });

  it.each(["int", "integer", "bigint", "int8", "int[]"])("%s를 bit(n)으로 바꾸는 문은 위쪽 비트가 오류 없이 잘리므로 주석이다", (type) => {
    const to = type.endsWith("[]") ? "bit(4)[]" : "bit(4)";
    const before = `Table t {\n  id int [pk]\n  s ${type} [default: 1]\n}\n`;
    const after = `Table t {\n  id int [pk]\n  s ${to} [not null]\n}\n`;
    const sql = sqlFrom(before, after, "postgres");
    const n = warningNumber(sql, "비트가 오류 없이 잘립니다");
    expect(warningSection(sql).join("\n")).not.toContain("새 길이를 넘는 값이 있으면 실패");
    expect(bodyLines(sql, 'COLUMN "s"').length).toBeGreaterThan(1);
    expect(bodyLines(sql, 'COLUMN "s"').every((l) => l.startsWith(`-- [${n}] `))).toBe(true);
    expect(live(sqlFrom(before, after, "postgres", true))).toContain(`TYPE ${to} USING "s"::${to};`);
  });
});

// PostgreSQL 16과 MariaDB 10.5에서 값이 든 표에 실행해 본 짝이다. SQL Server와 Oracle은 공식 문서의 변환 규칙을 따른다
describe("값을 깎는 타입 바꾸기", () => {
  const t = (type: string) => `Table t {\n  id int [pk]\n  c ${type.includes(" ") ? `"${type}"` : type}\n}\n`;
  const change = /ALTER COLUMN .c. |MODIFY COLUMN .c. |MODIFY \(.c. /;

  it.each([
    ["postgres", "timestamp", "date", "시각"],
    ["postgres", "timestamp", "time", "날짜"],
    ["postgres", "timestamptz", "timestamp", "시간대"],
    ["postgres", "timestamp with time zone", "timestamp without time zone", "시간대"],
    ["postgres", "timestamptz", "date", "시각·시간대"],
    ["postgres", "timestamp(6)", "timestamp(0)", "초 아래"],
    ["postgres", "timestamp[]", "date[]", "시각"],
    ["postgres", "interval", "time", "날짜"],
    ["postgres", "double precision", "int", "소수"],
    ["postgres", "numeric(12,4)", "int", "소수"],
    ["postgres", "numeric(12,4)", "numeric(12,2)", "소수"],
    ["postgres", "numeric", "decimal(10,2)", "소수"],
    ["postgres", "float8", "real", "어림값"],
    ["postgres", "bigint", "double precision", "어림값"],
    ["postgres", "int", "boolean", "0이 아닌"],
    ["mysql", "datetime", "date", "시각"],
    ["mysql", "timestamp", "date", "시각"],
    ["mysql", "datetime", "time", "날짜"],
    ["mysql", "datetime(6)", "datetime", "초 아래"],
    ["mysql", "double", "int", "소수"],
    ["mysql", "decimal(12,4)", "int", "소수"],
    ["mysql", "double", "float", "어림값"],
    ["mysql", "int unsigned", "float", "어림값"],
    ["mssql", "nvarchar(50)", "varchar(50)", "?로"],
    ["mssql", "varchar", "varchar(50)", "?로"], // 길이 없는 varchar는 nvarchar(255)로 만든다
    ["mssql", "datetime2", "date", "시각"],
    ["mssql", "datetimeoffset", "datetime2", "시간대"],
    ["mssql", "datetime2", "datetime", "초 아래"],
    ["mssql", "datetime", "smalldatetime", "분까지만"],
    ["mssql", "float", "int", "소수"],
    ["mssql", "money", "int", "소수"],
    ["mssql", "int", "bit", "0이 아닌"],
    ["oracle", "TIMESTAMP", "DATE", "초 아래"],
    ["oracle", "timestamp(3) with local time zone", "date", "초 아래"],
  ] as const)("%s: %s → %s는 번호 주석이고 무엇이 사라지는지(%s) 알린다", (d, from, to, what) => {
    const sql = sqlFrom(t(from), t(to), d);
    const n = warningNumber(sql, what);
    expect(warningSection(sql)[n]).toMatch(/\(지움\) t\.c의 타입을 .* 아래 \[\d+\] 주석을 풀어야 실행됩니다\.$/);
    expect(live(sql).trim()).toBe("");
    expect(bodyLines(sql, "c").filter((l) => change.test(l))).toEqual([expect.stringMatching(new RegExp(`^-- \\[${n}\\] `))]);
    expect(live(sqlFrom(t(from), t(to), d, true))).toMatch(change);
  });

  it.each([
    ["postgres", "int", "bigint"],
    ["postgres", "varchar(20)", "varchar(100)"],
    ["postgres", "varchar(100)", "varchar(20)"], // 넘치는 값에서 멈춘다
    ["postgres", "date", "timestamp"],
    ["postgres", "timestamp(0)", "timestamp"],
    ["postgres", "int", "numeric(12,2)"],
    ["postgres", "smallint", "real"],
    ["postgres", "real", "double precision"],
    ["postgres", "jsonb", "json"],
    ["postgres", "bigint", "boolean"], // 캐스트가 없어 멈춘다
    ["mysql", "int", "bigint"],
    ["mysql", "date", "datetime"],
    ["mysql", "decimal(10,2)", "decimal(12,4)"],
    ["mysql", "int", "boolean"], // tinyint(1)이라 넘치는 값에서 멈춘다
    ["mssql", "varchar(50)", "nvarchar(50)"],
    ["mssql", "date", "smalldatetime"],
    ["mssql", "datetime", "datetime2"],
    ["mssql", "xml", "nvarchar(max)"],
    ["oracle", "DATE", "TIMESTAMP"],
    ["oracle", "TIMESTAMP(0)", "DATE"],
    ["oracle", "NUMBER(12,4)", "NUMBER(12,2)"], // ORA-01440으로 멈춘다
  ] as const)("%s: %s → %s는 그대로 실행한다", (d, from, to) => {
    const sql = sqlFrom(t(from), t(to), d);
    expect(live(sql)).toMatch(change);
    expect(sql).not.toContain("(지움)");
  });

  it.each(DIALECTS)("%s: 같은 컬럼의 기본값·NOT NULL은 함께 주석이다", (d) => {
    const [from, to] = d === "oracle" ? ["TIMESTAMP", "DATE"] : ["datetime2", "date"].map((x) => (d === "mssql" ? x : x.replace("datetime2", "timestamp")));
    const doc = (type: string, rest: string) => `Table t {\n  id int [pk]\n  c ${type}${rest}\n}\n`;
    const sql = sqlFrom(doc(from, ""), doc(to, " [not null, default: `CURRENT_DATE`]"), d);
    expect(live(sql).trim()).toBe("");
    expect(sql).toMatch(/^-- \[1\] .*NOT NULL/m);
    expect(sql).toMatch(/^-- \[1\] .*DEFAULT/m);
  });
});

describe("이름과 식의 인용", () => {
  it("PostgreSQL DO 블록은 본문에 없는 달러 인용 표시를 쓰고, RAISE 문구의 따옴표와 %를 풀어 쓴다", () => {
    const sql = sqlFrom(`Table "a$$b" {\n  id int [pk]\n  "it's%" int [unique]\n}\n`, `Table "a$$b" {\n  id int [pk]\n  "it's%" int\n}\n`, "postgres");
    expect(sql).toMatch(/^DO \$daedalus1\$$/m);
    expect(sql).toMatch(/END \$daedalus1\$;$/m);
    expect(sql).toContain(`it''s%%`);
  });

  it.each(DIALECTS)("%s: 여러 줄 식이 경고와 주석을 끝내지 않는다", (d) => {
    const before = "Table t {\n  id int [pk]\n  a int\n  b int\n\n  checks {\n    `a > 0 AND\r\nb > 0` [name: 'ck']\n  }\n}\n";
    const after = "Table t {\n  id int [pk]\n  a int\n\n  checks {\n    `a >\r0` [name: 'ck']\n  }\n  indexes {\n    `(a\n+ 1)` [unique, name: 'ix']\n  }\n}\n";
    const sql = sqlFrom(before, after, d);
    expect(warningSection(sql).every((l) => l.startsWith("--"))).toBe(true);
    const held = sql.split(/\r\n|\r|\n/).filter((l) => /^\s*0\)/.test(l) || /^-- \[\d+\] .*0\)/.test(l));
    expect(held.length).toBeGreaterThan(0);
    expect(held.every((l) => l.startsWith("-- ["))).toBe(true);
  });

  it("MySQL은 DB에서 찾은 이름의 백틱을 두 번 쓴다", () => {
    const t = (rest: string) => `Table p {\n  id int [pk]\n}\nTable t {\n  id int [pk]\n  a int\n${rest}}\n`;
    const sql = live(sqlFrom(t("  b int [ref: > p.id]\n  indexes {\n    a\n  }\n  checks {\n    `a > 0`\n  }\n"), t("  b int\n"), "mysql"));
    for (const name of ["INDEX_NAME", "CONSTRAINT_NAME"]) expect(sql).toContain(`REPLACE(${name}, '\`', '\`\`')`);
    expect(sql).not.toMatch(/`', (INDEX|CONSTRAINT)_NAME, '`/);
  });

  // SQL*Plus는 문자열 안에서도 줄 단위로 명령을 읽는다. / 줄은 지금까지의 문을 실행하고 다음 줄은 명령이 된다
  it.each([
    ["표 노트", "Table t [note: '''x\n/\nHOST id''']", ""],
    ["컬럼 노트", "Table t", "  a int [note: '''x\n/\nHOST id''']\n"],
    ["기본값", "Table t", "  a varchar2(20) [default: '''x\n/\nHOST id''']\n"],
    ["CHECK 식", "Table t", "  checks {\n    `id <> 1\n/\nHOST id\n`\n  }\n"],
    ["컬럼 이름", "Table t", '  "x\\n/\\nHOST id" int [unique]\n'],
    ["표 이름", 'Table "x\\n/\\nHOST id"', "  a int [unique]\n"],
    ["스키마 이름", 'Table "x\\n/\\nHOST id".t', "  a int [unique]\n"],
    ["CHECK 이름", "Table t", "  checks {\n    `id > 0`\n    `id > 1` [name: '''x\n/\nHOST id''']\n  }\n"],
  ])("Oracle: %s의 줄바꿈이 SQL*Plus 명령 줄이 되지 않는다", (_, head, body) => {
    const none = "Table z {\n  id int [pk]\n}\n";
    const evil = `${head} {\n  id int [pk]\n${body}}\n`;
    const plain = `${head.replace(/ \[note.*/s, "")} {\n  id int [pk]\n}\n`;
    const all = [[none, evil], [evil, none], [plain, evil], [evil, plain]].map(([b, a]) => sqlFrom(b, a, "oracle", true));
    for (const sql of all) expect(sql).not.toMatch(/^\s*HOST/m);
    expect(all[0]).toContain("CHR(10)");
  });

  it("Oracle: 감싼 문도 SQL*Plus가 버리는 긴 줄(5000자)을 만들지 않는다", () => {
    const columns = Array.from({ length: 100 }, (_, i) => `  column_${i} varchar2(100) [not null]\n`).join("");
    const sql = sqlFrom("Table z {\n  id int [pk]\n}\n", `Table t {\n  id int [pk]\n${columns}  checks {\n    \`id > 0\nOR 1 = 1\`\n  }\n}\n`, "oracle", true);
    expect(sql).toContain("EXECUTE IMMEDIATE 'CREATE TABLE");
    expect(Math.max(...sql.split("\n").map((l) => l.length))).toBeLessThan(1000);
  });

  it("Oracle은 &가 있으면 SQL*Plus가 값을 묻지 않게 맨 앞에 SET DEFINE OFF를 둔다", () => {
    const plain = "Table t {\n  id int [pk]\n}\n";
    expect(sqlFrom(plain, "Table t [note: 'R&D'] {\n  id int [pk]\n}\n", "oracle").split("\n")[0]).toBe("SET DEFINE OFF");
    expect(sqlFrom(plain, "Table t [note: 'RD'] {\n  id int [pk]\n}\n", "oracle").split("\n")[0]).not.toBe("SET DEFINE OFF");
  });
});

describe("문서 형태", () => {
  it("머리말에 원본·기준·방언·트랜잭션 안내를 쓰고, 경고는 지움→이름 바꾸기→지원하지 않음→실패할 수 있음 순서다", () => {
    const sql = sqlOf("rename", "postgres");
    expect(sql.split("\n").slice(0, 5)).toEqual([
      "-- Daedalus 마이그레이션 SQL (PostgreSQL)",
      "-- 원본: 지금.dbml",
      "-- 기준: 파일 기준.dbml",
      "-- 만든 시각: 2026-12-15T00:00:00Z",
      expect.stringMatching(/^-- 트랜잭션으로 감싸지 않았습니다/),
    ]);
    const kinds = sql
      .split("\n")
      .filter((l) => /^-- \[\d+\] \(/.test(l))
      .map((l) => /\((.+?)\)/.exec(l)![1]);
    expect(kinds).toEqual(["지움", "지움", "이름 바꾸기 후보", "이름 바꾸기 후보"]);
  });
});

it("줄바꿈 종류만 다르면 바뀐 것이 없다", async () => {
  const text = "Table users {\n  id int [pk]\n  Note: '''\n  first\n  second\n  '''\n}\n";
  const header = { source: "a.dbml", base: "b", createdAt: "2026-12-24T00:00:00Z" };
  const same = await buildMigration(text, text, "mysql", header);
  expect(await buildMigration(text, text.replace(/\n/g, "\r\n"), "mysql", header)).toBe(same);
});
