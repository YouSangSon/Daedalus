// SQL Server. 타입·enum(nvarchar(255) CHECK)·자동 증가(IDENTITY)는 @dbml/core의 SqlServerExporter와 같게 쓰고 문마다 GO로 나눈다.
// 이름 없는 제약과 기본값 제약은 sys 카탈로그에서 이름을 찾아 EXEC로 지운다.
import type { Change, EnumCheck } from "../diff.ts";
import type { ColumnSnap, ForeignKeySnap, IndexSnap, TableId, TableSnap } from "../snapshot.ts";
import { changedParts, columnText, defaultSql, dropKey, enumNarrowing, quoteString, showsSchema, tableText, type Ctx, type Dialect, type Rendered, type Stmt } from "./dialect.ts";
import { lossOf } from "./loss.ts";

const q = (name: string) => `[${name.replace(/]/g, "]]")}]`;
const n = (s: string) => `N${quoteString(s)}`; // 유니코드 문자열
const table = (t: TableId, ctx: Ctx) => (showsSchema(t, ctx) ? `${q(t.schema)}.${q(t.name)}` : q(t.name));
const objectId = (t: TableId, ctx: Ctx) => `OBJECT_ID(${n(table(t, ctx))})`;
const go = (sql: string) => `${sql}\nGO`;

const typeSql = (c: ColumnSnap) => (c.enum || c.type === "varchar" ? "nvarchar(255)" : c.type);
const enumCheck = (column: string, values: string[]) => `CHECK (${q(column)} IN (${values.map(quoteString).join(", ")}))`;
const columnSql = (c: ColumnSnap) =>
  `${q(c.name)} ${typeSql(c)}${c.notNull ? " NOT NULL" : ""}${c.increment ? " IDENTITY(1, 1)" : ""}${c.enum ? ` ${enumCheck(c.name, c.enum.values)}` : ""}${defaultSql(c, quoteString, true)}`;

/** 주석은 확장 속성이다. 내보내기와 달리 값을 N'…'으로 써서 한글이 서버 문자 집합에 묶이지 않게 한다 */
function description(t: TableId, ctx: Ctx, column: string | undefined, from: string | undefined, to: string | undefined): Stmt[] {
  if ((from ?? "") === (to ?? "")) return [];
  const proc = !to ? "sp_dropextendedproperty" : from ? "sp_updateextendedproperty" : "sp_addextendedproperty";
  const lines = [
    `EXEC ${proc}`,
    `@name = N'${column ? "Column" : "Table"}_Description',`,
    ...(to ? [`@value = ${n(to)},`] : []),
    `@level0type = N'Schema', @level0name = ${n(showsSchema(t, ctx) ? t.schema : "dbo")},`,
    `@level1type = N'Table',  @level1name = ${n(t.name)}${column ? "," : ";"}`,
    ...(column ? [`@level2type = N'Column', @level2name = ${n(column)};`] : []),
  ];
  return [{ step: 10, sql: go(lines.join("\n")) }];
}

/** @n 이름을 끼운 문을 실행한다. EXEC (…)에는 함수 호출을 쓸 수 없어 @s에 먼저 만든다 */
const execWith = (before: string, after = "") => `BEGIN SET @s = ${n(before)} + QUOTENAME(@n)${after ? ` + ${n(after)}` : ""}; EXEC (@s); END`;
/** 찾은 이름(@n)으로 문을 실행한다. 찾지 못하면 무엇을 못 찾았는지 알리며 멈춘다 */
const lookupAndRun = (select: string, run: string, what: string) =>
  go(`DECLARE @n sysname = (${select}), @s nvarchar(max);
IF @n IS NULL THROW 50000, ${n(`Daedalus: ${what}를 찾지 못했습니다`)}, 1;
${run}`);
const dropConstraintRun = (t: TableId, ctx: Ctx) => execWith(`ALTER TABLE ${table(t, ctx)} DROP CONSTRAINT `);
const columnList = (from: string, join: string, where: string, order: string) =>
  `(SELECT STRING_AGG(c.name, ',') WITHIN GROUP (ORDER BY ${order}) FROM ${from} JOIN sys.columns c ON ${join} WHERE ${where})`;

/** 컬럼에 걸린 기본값 제약(이름은 DB가 짓는다)을 지운다. 없으면 아무것도 하지 않는다 */
const dropDefault = (t: TableId, column: string, ctx: Ctx, step: Stmt["step"]): Stmt => ({
  step,
  sql: go(`DECLARE @n sysname = (SELECT d.name FROM sys.default_constraints d WHERE d.parent_object_id = ${objectId(t, ctx)} AND d.parent_column_id = COLUMNPROPERTY(${objectId(t, ctx)}, ${n(column)}, 'ColumnId')), @s nvarchar(max);
IF @n IS NOT NULL ${execWith(`ALTER TABLE ${table(t, ctx)} DROP CONSTRAINT `)}`),
});
const addDefault = (t: TableId, c: ColumnSnap, ctx: Ctx): Stmt => ({ step: 6, sql: go(`ALTER TABLE ${table(t, ctx)} ADD${defaultSql(c, quoteString, true)} FOR ${q(c.name)};`) });

const indexColumns = (i: IndexSnap) => i.columns.map((c) => `${c.expression ? `(${c.value})` : q(c.value)}${c.desc ? " DESC" : ""}`).join(", ");
const uniqueConstraint = (i: IndexSnap) => !i.name && i.unique && !i.columns.some((c) => c.expression);

/** 이름 없는 유니크는 제약으로, 이름 없는 인덱스는 지은 이름으로 만든다. SQL Server의 CREATE INDEX에는 이름이 있어야 한다 */
function createIndex(t: TableId, i: IndexSnap, ctx: Ctx): Stmt {
  if (uniqueConstraint(i)) return { step: 8, sql: go(`ALTER TABLE ${table(t, ctx)} ADD UNIQUE (${indexColumns(i)});`) };
  // shortcut: 이름 없는 인덱스의 이름을 표와 컬럼으로 짓는다(내보내기는 t_index_0처럼 순번). 같은 컬럼 인덱스가 둘이면 겹친다
  const name = i.name ?? `ix_${t.name}_${i.columns.map((c) => c.value.replace(/[^\p{L}\p{N}_]+/gu, "_")).join("_")}`;
  return { step: 8, sql: go(`CREATE${i.unique ? " UNIQUE" : ""} INDEX ${q(name)} ON ${table(t, ctx)} (${indexColumns(i)});`) };
}

function dropIndex(t: TableId, i: IndexSnap, ctx: Ctx): Rendered {
  if (i.name) {
    const drop = `DROP INDEX ${q(i.name)} ON ${table(t, ctx)};`;
    // DB에서 가져온 이름 있는 유니크는 제약일 수 있다. 제약이 쓰는 인덱스는 DROP INDEX로 지우지 못한다
    const constraint = `SELECT 1 FROM sys.key_constraints WHERE parent_object_id = ${objectId(t, ctx)} AND name = ${n(i.name)}`;
    return { stmts: [{ step: 2, sql: go(i.unique ? `IF EXISTS (${constraint}) ALTER TABLE ${table(t, ctx)} DROP CONSTRAINT ${q(i.name)};\nELSE ${drop}` : drop) }] };
  }
  if (i.columns.some((c) => c.expression)) return { stmts: [], unsupported: `${tableText(t)}의 이름 없는 식 인덱스는 찾아 지울 수 없습니다. DBML에서 인덱스에 이름을 붙이세요` };
  const cols = i.columns.map((c) => c.value);
  const select =
    `SELECT TOP 1 x.name FROM sys.indexes x WHERE x.object_id = ${objectId(t, ctx)} AND x.is_primary_key = 0 AND x.is_unique = ${i.unique ? 1 : 0} AND x.type > 0 ` +
    `AND ${columnList("sys.index_columns ic", "c.object_id = ic.object_id AND c.column_id = ic.column_id", "ic.object_id = x.object_id AND ic.index_id = x.index_id AND ic.key_ordinal > 0", "ic.key_ordinal")} = ${n(cols.join(","))}`;
  const run = `IF EXISTS (SELECT 1 FROM sys.key_constraints WHERE parent_object_id = ${objectId(t, ctx)} AND name = @n) ${dropConstraintRun(t, ctx)}
ELSE ${execWith("DROP INDEX ", ` ON ${table(t, ctx)}`)}`;
  return { stmts: [{ step: 2, sql: lookupAndRun(select, run, `${table(t, ctx)}의 (${cols.join(", ")}) ${i.unique ? "유니크" : "인덱스"}`) }] };
}

function addForeignKey(f: ForeignKeySnap, ctx: Ctx): Stmt {
  const name = f.name ? `CONSTRAINT ${q(f.name)} ` : "";
  const action = (when: string, what: string | undefined) => (what ? ` ON ${when} ${what.toUpperCase() === "RESTRICT" ? "NO ACTION" : what.toUpperCase()}` : ""); // RESTRICT가 없다
  const actions = action("DELETE", f.onDelete) + action("UPDATE", f.onUpdate);
  return {
    step: 9,
    sql: go(`ALTER TABLE ${table(f.table, ctx)} ADD ${name}FOREIGN KEY (${f.columns.map(q).join(", ")}) REFERENCES ${table(f.refTable, ctx)} (${f.refColumns.map(q).join(", ")})${actions};`),
  };
}

function dropForeignKey(f: ForeignKeySnap, ctx: Ctx): Stmt {
  if (f.name) return { step: 1, sql: go(`ALTER TABLE ${table(f.table, ctx)} DROP CONSTRAINT ${q(f.name)};`) };
  const fkColumns = (side: "parent" | "referenced") =>
    columnList("sys.foreign_key_columns fc", `c.object_id = fc.${side}_object_id AND c.column_id = fc.${side}_column_id`, "fc.constraint_object_id = x.object_id", "fc.constraint_column_id");
  const select =
    `SELECT TOP 1 x.name FROM sys.foreign_keys x WHERE x.parent_object_id = ${objectId(f.table, ctx)} AND x.referenced_object_id = ${objectId(f.refTable, ctx)} ` +
    `AND ${fkColumns("parent")} = ${n(f.columns.join(","))} AND ${fkColumns("referenced")} = ${n(f.refColumns.join(","))}`;
  return { step: 1, sql: lookupAndRun(select, dropConstraintRun(f.table, ctx), `${table(f.table, ctx)}의 (${f.columns.join(", ")}) 외래키`) };
}

function createTable(t: TableSnap, ctx: Ctx): Stmt[] {
  const lines = [
    ...t.columns.map(columnSql),
    ...t.checks.map((c) => `${c.name ? `CONSTRAINT ${q(c.name)} ` : ""}CHECK (${c.expression})`),
    ...(t.primaryKey ? [`PRIMARY KEY (${t.primaryKey.map(q).join(", ")})`] : []),
    ...t.indexes.filter(uniqueConstraint).map((i) => `UNIQUE (${indexColumns(i)})`),
  ];
  return [
    { step: 4, sql: go(`CREATE TABLE ${table(t.id, ctx)} (\n${lines.map((l) => `  ${l}`).join(",\n")}\n);`) },
    ...t.indexes.filter((i) => !uniqueConstraint(i)).map((i) => createIndex(t.id, i, ctx)),
    ...description(t.id, ctx, undefined, undefined, t.note),
    ...t.columns.flatMap((c) => description(t.id, ctx, c.name, undefined, c.note)),
  ];
}

const retypes = (from: ColumnSnap, to: ColumnSnap) => changedParts(from, to).type && typeSql(from) !== typeSql(to);

function alterColumn(t: TableId, from: ColumnSnap, to: ColumnSnap, ctx: Ctx): Rendered {
  const p = changedParts(from, to);
  // 자동 증가는 못 바꿔도 나머지는 바꾼다. IDENTITY를 떼는 쪽은 컬럼이 여전히 IDENTITY라 기본값(오류 1754)과 NULL 허용을 바꾸지 못한다
  const stuck = from.increment && !to.increment && (p.default || p.notNull) ? ". 이 컬럼의 기본값·NULL 허용 변경도 빠집니다" : "";
  const text = `SQL Server는 있는 컬럼 ${columnText(t, to.name)}에 IDENTITY를 더하거나 떼지 못합니다${stuck}`;
  if (stuck) return { ...alterColumn(t, from, { ...to, default: from.default, notNull: from.notNull }, ctx), warnings: [{ key: `unsupported:${text}`, kind: "unsupported", text }] };
  const retype = retypes(from, to);
  const stmts: Stmt[] = [];
  // 기본값 제약이 걸린 컬럼은 타입을 바꿀 수 없어 지우고 다시 건다
  if (from.default && (p.default || retype)) stmts.push(dropDefault(t, to.name, ctx, 6));
  if (retype || p.notNull) stmts.push({ step: 6, sql: go(`ALTER TABLE ${table(t, ctx)} ALTER COLUMN ${q(to.name)} ${typeSql(to)} ${to.notNull ? "NOT NULL" : "NULL"};`) });
  if (to.default && (p.default || (retype && from.default))) stmts.push(addDefault(t, to, ctx));
  if (p.note) stmts.push(...description(t, ctx, to.name, from.note, to.note));
  return { stmts, ...(p.increment && { warnings: [{ key: `unsupported:${text}`, kind: "unsupported", text }] }) };
}

/** 이름 없는 CHECK와 enum CHECK를 모두 지우고 지금 것을 다시 건다. 이름 있는 CHECK(keep)는 남긴다 */
function replaceUnnamedChecks(t: TableId, to: { expression: string }[], enumsTo: EnumCheck[], keep: string[], ctx: Ctx): Stmt[] {
  const keepNamed = keep.length > 0 ? ` AND name NOT IN (${keep.map(n).join(", ")})` : "";
  return [
    {
      step: 2,
      sql: go(`DECLARE @sql nvarchar(max) = (SELECT STRING_AGG(CONVERT(nvarchar(max), ${n(`ALTER TABLE ${table(t, ctx)} DROP CONSTRAINT `)} + QUOTENAME(name)), N'; ') FROM sys.check_constraints WHERE parent_object_id = ${objectId(t, ctx)}${keepNamed});
IF @sql IS NOT NULL EXEC (@sql);`),
    },
    ...to.map((x): Stmt => ({ step: 8, sql: go(`ALTER TABLE ${table(t, ctx)} ADD CHECK (${x.expression});`) })),
    ...enumsTo.map((e): Stmt => ({ step: 8, sql: go(`ALTER TABLE ${table(t, ctx)} ADD ${enumCheck(e.column, e.values)};`) })),
  ];
}

export const mssql: Dialect = {
  label: "SQL Server",
  blocksAlter: (_, from, to) => retypes(from, to) || from.notNull !== to.notNull,
  oneIncrement: true,
  namesPerSchema: ["constraint"],
  transaction: "트랜잭션으로 감싸지 않았습니다. 중간에 멈추면 앞의 문은 이미 적용되어 있습니다. GO는 sqlcmd·SSMS의 배치 구분자입니다",
  render(c: Change, ctx: Ctx): Rendered {
    switch (c.op) {
      case "createSchema":
        return { stmts: [{ step: 3, sql: go(`CREATE SCHEMA ${q(c.schema)};`) }] };
      case "createEnum":
      case "alterEnum":
      case "dropEnum":
        return { stmts: [] }; // enum은 컬럼의 CHECK다. 값이 바뀌면 replaceUnnamedChecks가 CHECK를 다시 건다
      case "createTable":
        return { stmts: createTable(c.table, ctx) };
      case "dropTable":
        return { stmts: [{ step: 7, sql: go(`DROP TABLE ${table(c.table.id, ctx)};`) }] };
      case "addColumn":
        return {
          stmts: [{ step: 5, sql: go(`ALTER TABLE ${table(c.table, ctx)} ADD ${columnSql(c.column)};`) }, ...description(c.table, ctx, c.column.name, undefined, c.column.note)],
        };
      case "dropColumn": {
        // 기본값 제약과 그 컬럼에만 걸린 CHECK(enum 포함)가 있으면 컬럼을 지울 수 없어 함께 지운다
        const t = c.table;
        const columnId = `COLUMNPROPERTY(${objectId(t, ctx)}, ${n(c.column.name)}, 'ColumnId')`;
        return {
          stmts: [
            {
              step: 7,
              sql: go(`DECLARE @sql nvarchar(max) = (SELECT STRING_AGG(CONVERT(nvarchar(max), ${n(`ALTER TABLE ${table(t, ctx)} DROP CONSTRAINT `)} + QUOTENAME(name)), N'; ') FROM (
  SELECT name FROM sys.default_constraints WHERE parent_object_id = ${objectId(t, ctx)} AND parent_column_id = ${columnId}
  UNION ALL SELECT name FROM sys.check_constraints WHERE parent_object_id = ${objectId(t, ctx)} AND parent_column_id = ${columnId}) x);
IF @sql IS NOT NULL EXEC (@sql);
ALTER TABLE ${table(t, ctx)} DROP COLUMN ${q(c.column.name)};`),
            },
          ],
        };
      }
      case "alterColumn":
        return alterColumn(c.table, c.from, c.to, ctx);
      case "addPrimaryKey":
        return { stmts: [{ step: 8, sql: go(`ALTER TABLE ${table(c.table, ctx)} ADD PRIMARY KEY (${c.columns.map(q).join(", ")});`) }] };
      case "dropPrimaryKey":
        return {
          stmts: [
            {
              step: 2,
              sql: lookupAndRun(`SELECT name FROM sys.key_constraints WHERE parent_object_id = ${objectId(c.table, ctx)} AND type = 'PK'`, dropConstraintRun(c.table, ctx), `${table(c.table, ctx)}의 기본키`),
            },
          ],
        };
      case "addIndex":
        return { stmts: [createIndex(c.table, c.index, ctx)] };
      case "dropIndex":
        return dropIndex(c.table, c.index, ctx);
      case "addCheck":
        return { stmts: [{ step: 8, sql: go(`ALTER TABLE ${table(c.table, ctx)} ADD CONSTRAINT ${q(c.check.name!)} CHECK (${c.check.expression});`) }] };
      case "dropCheck":
        return { stmts: [{ step: 2, sql: go(`ALTER TABLE ${table(c.table, ctx)} DROP CONSTRAINT ${q(c.check.name!)};`) }] };
      case "replaceUnnamedChecks": {
        const narrowed = enumNarrowing(c.table, c.enumsFrom, c.enumsTo);
        const stmts = replaceUnnamedChecks(c.table, c.to, c.enumsTo, c.keep, ctx);
        // 이 묶음은 표의 CHECK를 모두 지운다. 지워지는 enum 컬럼의 CHECK도 지우므로 becauseOf가 없으면 그 컬럼의 주석에 둔다
        const hold = narrowed?.key ?? (c.becauseOf || !c.enumGone ? undefined : dropKey(c.enumGone));
        return { stmts: hold ? stmts.map((x) => ({ ...x, hold })) : stmts, ...(narrowed && { warnings: [narrowed] }) };
      }
      case "addForeignKey":
        return { stmts: [addForeignKey(c.fk, ctx)] };
      case "dropForeignKey":
        return { stmts: [dropForeignKey(c.fk, ctx)] };
      case "setTableComment":
        return { stmts: description(c.table, ctx, undefined, c.from, c.to) };
      case "manyToMany":
        return { stmts: [] };
    }
  },
  loss: (from, to) => lossOf("mssql", typeSql(from), typeSql(to)),
  rename(h, ctx) {
    const from = table({ schema: h.table!.schema, name: h.from }, ctx);
    return h.kind === "column" ? `EXEC sp_rename ${n(`${table(h.table!, ctx)}.${q(h.from)}`)}, ${n(h.to)}, N'COLUMN';` : `EXEC sp_rename ${n(from)}, ${n(h.to)};`;
  },
};
