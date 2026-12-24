// MySQL. 타입 표기·enum(컬럼의 ENUM)·주석은 @dbml/core의 MysqlExporter와 같게 쓴다.
// 이름 없는 제약은 information_schema에서 이름을 찾아 PREPARE로 지운다. 프로시저를 만들지 않으려고 한 문으로 만든다.
import type { Change } from "../diff.ts";
import type { ColumnSnap, ForeignKeySnap, IndexSnap, TableId, TableSnap } from "../snapshot.ts";
import { changedParts, columnText, defaultSql, narrows, showsSchema, type Ctx, type Dialect, type Rendered, type Stmt } from "./dialect.ts";
import { lossOf } from "./loss.ts";

const ENCODE: Record<string, string> = { "\\": "\\\\", "'": "''", "\0": "\\0", "\b": "\\b", "\n": "\\n", "\r": "\\r", "\t": "\\t", "\x1a": "\\Z" };
const quote = (s: string) => `'${s.replace(/[\\\0\b\n\r\t\x1a']/g, (c) => ENCODE[c])}'`;
const q = (name: string) => `\`${name.replace(/`/g, "``")}\``;
const table = (t: TableId, ctx: Ctx) => (showsSchema(t, ctx) ? `${q(t.schema)}.${q(t.name)}` : q(t.name));
const schemaOf = (t: TableId, ctx: Ctx) => (showsSchema(t, ctx) ? quote(t.schema) : "DATABASE()");
// CONCAT 안에 들어가는 이름은 백틱을 넣은 문자열이다
const tableInString = (t: TableId, ctx: Ctx) => quote(table(t, ctx));

function typeSql(c: ColumnSnap) {
  if (c.enum) return `ENUM (${c.enum.values.map(quote).join(", ")})`;
  return c.type === "varchar" ? "varchar(255)" : c.type;
}
const columnSql = (c: ColumnSnap) =>
  `${q(c.name)} ${typeSql(c)}${c.notNull ? " NOT NULL" : ""}${c.increment ? " AUTO_INCREMENT" : ""}${defaultSql(c, quote)}${c.note ? ` COMMENT ${quote(c.note)}` : ""}`;

const indexColumns = (i: IndexSnap) => i.columns.map((c) => `${c.expression ? `(${c.value})` : q(c.value)}${c.desc ? " DESC" : ""}`).join(", ");
const indexSql = (i: IndexSnap) => `${i.unique ? "UNIQUE " : ""}INDEX${i.name ? ` ${q(i.name)}` : ""} (${indexColumns(i)})${i.type ? ` USING ${i.type.toUpperCase()}` : ""}`;

/** CONCAT 안에서 카탈로그의 이름을 백틱으로 감싼다. 이름에 든 백틱은 두 번 써야 이름이 거기서 끝나지 않는다 */
const quotedName = (column: string) => `'\`', REPLACE(${column}, '\`', '\`\`'), '\`'`;

/** @s에 만든 문을 실행한다. 찾지 못해 @s가 NULL이면 PREPARE가 실패해 멈춘다 */
const run = (select: string, step: Stmt["step"], orNothing = false): Stmt => ({
  step,
  sql: `SET @daedalus = (${select});\n${orNothing ? "SET @daedalus = COALESCE(@daedalus, 'DO 0');\n" : ""}PREPARE daedalus_stmt FROM @daedalus;\nEXECUTE daedalus_stmt;\nDEALLOCATE PREPARE daedalus_stmt;`,
});

function dropUnnamedIndex(t: TableId, columns: string[], unique: boolean, ctx: Ctx, step: Stmt["step"]): Stmt {
  return run(
    `SELECT CONCAT('ALTER TABLE ', ${tableInString(t, ctx)}, ' DROP INDEX ', ${quotedName("INDEX_NAME")}) FROM information_schema.STATISTICS ` +
      `WHERE TABLE_SCHEMA = ${schemaOf(t, ctx)} AND TABLE_NAME = ${quote(t.name)} AND INDEX_NAME <> 'PRIMARY' AND NON_UNIQUE = ${unique ? 0 : 1} ` +
      `GROUP BY INDEX_NAME HAVING GROUP_CONCAT(COLUMN_NAME ORDER BY SEQ_IN_INDEX SEPARATOR ',') = ${quote(columns.join(","))} LIMIT 1`,
    step,
  );
}

function dropIndex(t: TableId, i: IndexSnap, ctx: Ctx): Rendered {
  if (i.name) return { stmts: [{ step: 2, sql: `ALTER TABLE ${table(t, ctx)} DROP INDEX ${q(i.name)};` }] };
  if (i.columns.some((c) => c.expression)) return { stmts: [], unsupported: `${columnText(t, "")}의 이름 없는 식 인덱스(${indexColumns(i)})는 찾아 지울 수 없습니다. DBML에서 인덱스에 이름을 붙이세요` };
  return { stmts: [dropUnnamedIndex(t, i.columns.map((c) => c.value), i.unique, ctx, 2)] };
}

const startsWith = (cols: string[], prefix: string[]) => prefix.every((c, i) => cols[i] === c);

/**
 * 외래키를 지워도 MySQL이 외래키 때문에 만든 인덱스는 남는다. 새로 만든 DB와 같게 그 인덱스도 지운다.
 * 기준·지금 DBML에 그 컬럼으로 시작하는 인덱스·기본키가 있거나, 지금 DBML의 다른 외래키가 같은 컬럼을 쓰면 남긴다.
 */
function dropForeignKey(f: ForeignKeySnap, ctx: Ctx): Stmt[] {
  const drop: Stmt = f.name
    ? { step: 1, sql: `ALTER TABLE ${table(f.table, ctx)} DROP FOREIGN KEY ${q(f.name)};` }
    : run(
        `SELECT CONCAT('ALTER TABLE ', ${tableInString(f.table, ctx)}, ' DROP FOREIGN KEY ', ${quotedName("CONSTRAINT_NAME")}) FROM information_schema.KEY_COLUMN_USAGE ` +
          `WHERE TABLE_SCHEMA = ${schemaOf(f.table, ctx)} AND TABLE_NAME = ${quote(f.table.name)} AND REFERENCED_TABLE_SCHEMA = ${schemaOf(f.refTable, ctx)} AND REFERENCED_TABLE_NAME = ${quote(f.refTable.name)} ` +
          `GROUP BY CONSTRAINT_NAME HAVING GROUP_CONCAT(COLUMN_NAME ORDER BY ORDINAL_POSITION) = ${quote(f.columns.join(","))} ` +
          `AND GROUP_CONCAT(REFERENCED_COLUMN_NAME ORDER BY ORDINAL_POSITION) = ${quote(f.refColumns.join(","))} LIMIT 1`,
        1,
      );
  const key = `${f.table.schema}.${f.table.name}`;
  const tableIn = (s: typeof ctx.after) => s.tables.find((t) => `${t.id.schema}.${t.id.name}` === key);
  const after = tableIn(ctx.after);
  if (!after) return [drop]; // 표를 지우면 인덱스도 사라진다
  const covered = [tableIn(ctx.before), after].some(
    (t?: TableSnap) => t && (t.indexes.some((i) => startsWith(i.columns.map((c) => c.value), f.columns)) || (t.primaryKey && startsWith(t.primaryKey, f.columns))),
  );
  const reused = ctx.after.foreignKeys.some((o) => `${o.table.schema}.${o.table.name}` === key && startsWith(o.columns, f.columns));
  return covered || reused ? [drop] : [drop, dropUnnamedIndex(f.table, f.columns, false, ctx, 1)];
}

function createTable(t: TableSnap, ctx: Ctx): Stmt[] {
  // AUTO_INCREMENT 컬럼은 키가 있어야 해서 인덱스를 CREATE TABLE 안에 둔다
  const lines = [
    ...t.columns.map(columnSql),
    ...t.checks.map((c) => `${c.name ? `CONSTRAINT ${q(c.name)} ` : ""}CHECK (${c.expression})`),
    ...(t.primaryKey ? [`PRIMARY KEY (${t.primaryKey.map(q).join(", ")})`] : []),
    ...t.indexes.map(indexSql),
  ];
  return [
    { step: 4, sql: `CREATE TABLE ${table(t.id, ctx)} (\n${lines.map((l) => `  ${l}`).join(",\n")}\n);` },
    ...(t.note ? [{ step: 10 as const, sql: `ALTER TABLE ${table(t.id, ctx)} COMMENT = ${quote(t.note)};` }] : []),
  ];
}

export const mysql: Dialect = {
  label: "MySQL",
  // 인덱스는 MySQL이 새 타입으로 다시 만든다
  blocksAlter: (constraint, from, to) => constraint !== "key" && changedParts(from, to).type && typeSql(from) !== typeSql(to),
  foreignKeyUsesIndex: true,
  namesPerSchema: ["constraint"],
  transaction:
    "MySQL의 DDL은 문마다 확정됩니다. 중간에 멈추면 앞의 문은 이미 적용되어 있습니다. MODIFY COLUMN은 컬럼 정의를 통째로 다시 써서, DBML에 없는 문자셋·정렬·ON UPDATE는 기본값으로 돌아갑니다",
  render(c: Change, ctx: Ctx): Rendered {
    switch (c.op) {
      case "createSchema":
        return { stmts: [{ step: 3, sql: `CREATE SCHEMA ${q(c.schema)};` }] };
      case "createEnum":
      case "alterEnum":
      case "dropEnum":
        return { stmts: [] }; // MySQL의 enum은 컬럼 타입이다. 값이 바뀌면 그 컬럼의 alterColumn이 MODIFY한다
      case "createTable":
        return { stmts: createTable(c.table, ctx) };
      case "dropTable":
        return { stmts: [{ step: 7, sql: `DROP TABLE ${table(c.table.id, ctx)};` }] };
      case "addColumn":
        return { stmts: [{ step: 5, sql: `ALTER TABLE ${table(c.table, ctx)} ADD COLUMN ${columnSql(c.column)};` }] };
      case "dropColumn":
        return { stmts: [{ step: 7, sql: `ALTER TABLE ${table(c.table, ctx)} DROP COLUMN ${q(c.column.name)};` }] };
      case "alterColumn": {
        // UNIQUE·PRIMARY KEY는 정의에 다시 쓰지 않는다. 다시 쓰면 인덱스가 겹쳐 생긴다
        const stmt: Stmt = { step: 6, sql: `ALTER TABLE ${table(c.table, ctx)} MODIFY COLUMN ${columnSql(c.to)};` };
        const p = changedParts(c.from, c.to);
        if (p.enumValues && c.from.enum && c.to.enum && narrows(c.from.enum.values, c.to.enum.values)) {
          const key = `enum-narrow:${columnText(c.table, c.to.name)}`;
          return {
            stmts: [{ ...stmt, hold: key }],
            warnings: [{ key, kind: "drop", text: `${columnText(c.table, c.to.name)}의 ENUM에서 값을 빼거나 순서를 바꿉니다. 빠진 값을 쓰는 행이 있으면 실패하거나 값을 잃습니다` }],
          };
        }
        return { stmts: [stmt] };
      }
      case "addPrimaryKey":
        return { stmts: [{ step: 8, sql: `ALTER TABLE ${table(c.table, ctx)} ADD PRIMARY KEY (${c.columns.map(q).join(", ")});` }] };
      case "dropPrimaryKey":
        return { stmts: [{ step: 2, sql: `ALTER TABLE ${table(c.table, ctx)} DROP PRIMARY KEY;` }] };
      case "addIndex":
        return { stmts: [{ step: 8, sql: `ALTER TABLE ${table(c.table, ctx)} ADD ${indexSql(c.index)};` }] };
      case "dropIndex":
        return dropIndex(c.table, c.index, ctx);
      case "addCheck":
        return { stmts: [{ step: 8, sql: `ALTER TABLE ${table(c.table, ctx)} ADD CONSTRAINT ${q(c.check.name!)} CHECK (${c.check.expression});` }] };
      case "dropCheck":
        return { stmts: [{ step: 2, sql: `ALTER TABLE ${table(c.table, ctx)} DROP CHECK ${q(c.check.name!)};` }] };
      case "replaceUnnamedChecks": {
        const exprs = (cs: { expression: string }[]) => JSON.stringify(cs.map((x) => x.expression).sort());
        if (exprs(c.from) === exprs(c.to)) return { stmts: [] };
        const keep = c.keep.length > 0 ? c.keep.map(quote).join(", ") : "''";
        return {
          stmts: [
            run(
              `SELECT CONCAT('ALTER TABLE ', ${tableInString(c.table, ctx)}, ' ', GROUP_CONCAT(CONCAT('DROP CHECK ', ${quotedName("CONSTRAINT_NAME")}) SEPARATOR ', ')) ` +
                `FROM information_schema.TABLE_CONSTRAINTS WHERE TABLE_SCHEMA = ${schemaOf(c.table, ctx)} AND TABLE_NAME = ${quote(c.table.name)} ` +
                `AND CONSTRAINT_TYPE = 'CHECK' AND CONSTRAINT_NAME NOT IN (${keep}) HAVING COUNT(*) > 0`,
              2,
              true,
            ),
            ...c.to.map((x): Stmt => ({ step: 8, sql: `ALTER TABLE ${table(c.table, ctx)} ADD CHECK (${x.expression});` })),
          ],
        };
      }
      case "addForeignKey": {
        const f = c.fk;
        const actions = `${f.onDelete ? ` ON DELETE ${f.onDelete.toUpperCase()}` : ""}${f.onUpdate ? ` ON UPDATE ${f.onUpdate.toUpperCase()}` : ""}`;
        return {
          stmts: [
            {
              step: 9,
              sql: `ALTER TABLE ${table(f.table, ctx)} ADD ${f.name ? `CONSTRAINT ${q(f.name)} ` : ""}FOREIGN KEY (${f.columns.map(q).join(", ")}) REFERENCES ${table(f.refTable, ctx)} (${f.refColumns.map(q).join(", ")})${actions};`,
            },
          ],
        };
      }
      case "dropForeignKey":
        return { stmts: dropForeignKey(c.fk, ctx) };
      case "setTableComment":
        return { stmts: [{ step: 10, sql: `ALTER TABLE ${table(c.table, ctx)} COMMENT = ${quote(c.to ?? "")};` }] };
      case "manyToMany":
        return { stmts: [] };
    }
  },
  loss: (from, to) => lossOf("mysql", typeSql(from), typeSql(to)),
  rename(h, ctx) {
    return h.kind === "column"
      ? `ALTER TABLE ${table(h.table!, ctx)} RENAME COLUMN ${q(h.from)} TO ${q(h.to)};`
      : `RENAME TABLE ${table({ schema: h.table!.schema, name: h.from }, ctx)} TO ${table({ schema: h.table!.schema, name: h.to }, ctx)};`;
  },
};
