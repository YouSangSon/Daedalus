// Oracle. 타입은 DBML에 적은 그대로, enum은 nvarchar2(255) CHECK로 쓴다 (@dbml/core의 OracleExporter와 같다).
// 이름 없는 제약은 PL/SQL 블록이 카탈로그에서 이름을 찾아 지운다. 블록은 / 줄로 끝난다(SQL*Plus·SQLcl·SQL Developer).
import type { Change, EnumCheck } from "../diff.ts";
import type { ColumnSnap, ForeignKeySnap, IndexSnap, TableId, TableSnap } from "../snapshot.ts";
import { changedParts, columnText, defaultSql, dropKey, enumNarrowing, quoteString, showsSchema, tableText, type Ctx, type Dialect, type Rendered, type Stmt, type Warning } from "./dialect.ts";

const q = (name: string) => `"${name.replace(/"/g, '""')}"`;
const table = (t: TableId, ctx: Ctx) => (showsSchema(t, ctx) ? `${q(t.schema)}.${q(t.name)}` : q(t.name));
const owner = (t: TableId, ctx: Ctx) => (showsSchema(t, ctx) ? literal(t.schema) : "SYS_CONTEXT('USERENV', 'CURRENT_SCHEMA')");

// SQL*Plus는 문자열 안에서도 줄 단위로 명령을 읽는다. / 줄은 문을 실행해 버리고 다음 줄은 명령(HOST면 셸)이 되며, 빈 줄과 끝의 ;·-도 문을 끊거나 바꾼다.
// 그래서 DBML에서 온 줄바꿈은 SQL에 그대로 쓰지 않고 CHR로 쓴다.
const NEWLINE = /[\r\n]/;
/** EXECUTE IMMEDIATE 문자열 안에 넣을 SQL. SQL*Plus는 5000자쯤을 넘는 줄을 버리므로 문자열 밖에서 줄을 나눈다. 다음 줄은 늘 ' 로 시작한다 */
const inString = (sql: string) => sql.replace(/'/g, "''").replace(/[\r\n]/g, (c) => `' || CHR(${c.charCodeAt(0)}) ||\n'`);
/** PL/SQL 블록 안에서 쓰는 문자열 */
const literal = (s: string) => `'${inString(s)}'`;
/** 줄바꿈이 든 문은 통째로 문자열로 실행한다. COMMENT ON은 문자열 리터럴만 받아서 값만 CHR로 바꿀 수 없다 */
export const inBlock = (sql: string) => `BEGIN\n  EXECUTE IMMEDIATE ${literal(sql.replace(/;$/, ""))};\nEND;\n/`;

const typeSql = (c: ColumnSnap) => (c.enum ? "nvarchar2(255)" : c.type);
const enumCheck = (column: string, values: string[]) => `CHECK (${q(column)} IN (${values.map(quoteString).join(", ")}))`;
// 자동 증가 컬럼은 기본값과 NOT NULL을 쓰지 않는다(identity가 NOT NULL을 건다)
const columnSql = (c: ColumnSnap) =>
  `${q(c.name)} ${typeSql(c)}${c.increment ? " GENERATED AS IDENTITY" : `${defaultSql(c)}${c.notNull ? " NOT NULL" : ""}`}${c.enum ? ` ${enumCheck(c.name, c.enum.values)}` : ""}`;
const comment = (target: string, note: string | undefined): string => `COMMENT ON ${target} IS ${quoteString(note ?? "")};`;
const columnComment = (t: TableId, c: ColumnSnap, ctx: Ctx): Stmt => ({ step: 10, sql: comment(`COLUMN ${table(t, ctx)}.${q(c.name)}`, c.note) });

/** 찾은 이름(n)으로 문을 실행한다. 찾지 못하면 무엇을 못 찾았는지 알리며 멈춘다 */
const lookupAndRun = (select: string, run: string, what: string) => `DECLARE
  n VARCHAR2(128);
  o VARCHAR2(128);
BEGIN
  SELECT name, owner INTO n, o FROM (${select}) WHERE ROWNUM = 1;
  ${run}
EXCEPTION
  WHEN NO_DATA_FOUND THEN RAISE_APPLICATION_ERROR(-20001, 'Daedalus: ${inString(what)}를 찾지 못했습니다');
END;
/`;
const consColumns = (alias: string) =>
  `(SELECT LISTAGG(cc.column_name, ',') WITHIN GROUP (ORDER BY cc.position) FROM all_cons_columns cc WHERE cc.owner = ${alias}.owner AND cc.constraint_name = ${alias}.constraint_name)`;
const dropConstraintRun = (t: TableId, ctx: Ctx) => `EXECUTE IMMEDIATE 'ALTER TABLE ${inString(table(t, ctx))} DROP CONSTRAINT "' || n || '"';`;

function dropIndex(t: TableId, i: IndexSnap, ctx: Ctx): Rendered {
  if (i.name) {
    const drop = `DROP INDEX ${showsSchema(t, ctx) ? q(t.schema) + "." : ""}${q(i.name)}`;
    if (!i.unique) return { stmts: [{ step: 2, sql: `${drop};` }] };
    // DB에서 가져온 이름 있는 유니크는 제약일 수 있다. 제약이 쓰는 인덱스는 DROP INDEX로 지우지 못한다(ORA-02429)
    const sql = `DECLARE
  c NUMBER;
BEGIN
  SELECT COUNT(*) INTO c FROM all_constraints WHERE owner = ${owner(t, ctx)} AND table_name = ${literal(t.name)} AND constraint_name = ${literal(i.name)} AND constraint_type = 'U';
  IF c > 0 THEN EXECUTE IMMEDIATE 'ALTER TABLE ${inString(table(t, ctx))} DROP CONSTRAINT ${inString(q(i.name))}';
  ELSE EXECUTE IMMEDIATE '${inString(drop)}'; END IF;
END;
/`;
    return { stmts: [{ step: 2, sql }] };
  }
  if (i.columns.some((c) => c.expression)) return { stmts: [], unsupported: `${tableText(t)}의 이름 없는 식 인덱스는 찾아 지울 수 없습니다. DBML에서 인덱스에 이름을 붙이세요` };
  const cols = i.columns.map((c) => c.value).join(",");
  // 유니크는 제약(ALTER TABLE ADD UNIQUE)이면 제약을, 인덱스만 있으면 인덱스를 지운다. 기본키의 인덱스는 건드리지 않는다
  const select =
    `SELECT x.index_name AS name, x.owner FROM all_indexes x WHERE x.table_owner = ${owner(t, ctx)} AND x.table_name = ${literal(t.name)} ` +
    `AND x.uniqueness = '${i.unique ? "UNIQUE" : "NONUNIQUE"}' ` +
    `AND (SELECT LISTAGG(ic.column_name, ',') WITHIN GROUP (ORDER BY ic.column_position) FROM all_ind_columns ic WHERE ic.index_owner = x.owner AND ic.index_name = x.index_name) = ${literal(cols)} ` +
    `AND NOT EXISTS (SELECT 1 FROM all_constraints k WHERE k.owner = x.table_owner AND k.index_name = x.index_name AND k.constraint_type = 'P')`;
  const run = `DECLARE c VARCHAR2(128);
  BEGIN
    SELECT MAX(constraint_name) INTO c FROM all_constraints WHERE owner = ${owner(t, ctx)} AND table_name = ${literal(t.name)} AND index_name = n AND constraint_type = 'U';
    IF c IS NOT NULL THEN EXECUTE IMMEDIATE 'ALTER TABLE ${inString(table(t, ctx))} DROP CONSTRAINT "' || c || '"';
    ELSE EXECUTE IMMEDIATE 'DROP INDEX "' || o || '"."' || n || '"'; END IF;
  END;`;
  return { stmts: [{ step: 2, sql: lookupAndRun(select, run, `${table(t, ctx)}의 (${i.columns.map((c) => c.value).join(", ")}) ${i.unique ? "유니크" : "인덱스"}`) }] };
}

const indexColumns = (i: IndexSnap) => i.columns.map((c) => `${c.expression ? c.value : q(c.value)}${c.desc ? " DESC" : ""}`).join(", ");
const uniqueConstraint = (i: IndexSnap) => !i.name && i.unique && !i.columns.some((c) => c.expression);

/** 이름 없는 유니크는 표 제약으로, 이름 있는 것은 CREATE INDEX로 만든다. Oracle은 이름 없는 CREATE INDEX를 받지 않는다 */
function indexStmt(t: TableId, i: IndexSnap, ctx: Ctx): Rendered {
  const cols = indexColumns(i);
  if (i.name) return { stmts: [{ step: 8, sql: `CREATE${i.unique ? " UNIQUE" : ""} INDEX ${q(i.name)} ON ${table(t, ctx)} (${cols});` }] };
  // Oracle은 앞 컬럼이 같은 인덱스가 이미 있으면 유니크 제약에 그 인덱스를 빌려 쓴다. 그러면 그 인덱스를 지울 수 없게 되므로
  // 다른 인덱스(8단계)보다 먼저 만들어 자기 인덱스를 갖게 한다. CREATE TABLE 안의 UNIQUE와 같은 결과다
  if (uniqueConstraint(i)) return { stmts: [{ step: 6, sql: `ALTER TABLE ${table(t, ctx)} ADD UNIQUE (${cols});` }] };
  return { stmts: [], unsupported: `Oracle은 이름 없는 인덱스를 만들지 못합니다(${tableText(t)} (${cols})). DBML에서 인덱스에 이름을 붙이세요. SQL 내보내기도 같은 이유로 실패합니다` };
}

function addForeignKey(f: ForeignKeySnap, ctx: Ctx): Stmt[] {
  const name = f.name ? `CONSTRAINT ${q(f.name)} ` : "";
  // Oracle에는 ON UPDATE가 없다. 내보내기도 ON DELETE만 쓴다
  // ON DELETE는 CASCADE와 SET NULL만 받는다. RESTRICT·NO ACTION은 적지 않았을 때의 동작이다
  const onDelete = f.onDelete && !/^(restrict|no action)$/i.test(f.onDelete) ? ` ON DELETE ${f.onDelete.toUpperCase()}` : "";
  const grant: Stmt[] = f.table.schema !== f.refTable.schema ? [{ step: 9, sql: `GRANT REFERENCES ON ${table(f.refTable, ctx)} TO PUBLIC;` }] : [];
  return [
    ...grant,
    {
      step: 9,
      sql: `ALTER TABLE ${table(f.table, ctx)} ADD ${name}FOREIGN KEY (${f.columns.map(q).join(", ")}) REFERENCES ${table(f.refTable, ctx)} (${f.refColumns.map(q).join(", ")})${onDelete} DEFERRABLE INITIALLY IMMEDIATE;`,
    },
  ];
}

function dropForeignKey(f: ForeignKeySnap, ctx: Ctx): Stmt {
  if (f.name) return { step: 1, sql: `ALTER TABLE ${table(f.table, ctx)} DROP CONSTRAINT ${q(f.name)};` };
  const select =
    `SELECT c.constraint_name AS name, c.owner FROM all_constraints c JOIN all_constraints r ON r.owner = c.r_owner AND r.constraint_name = c.r_constraint_name ` +
    `WHERE c.owner = ${owner(f.table, ctx)} AND c.table_name = ${literal(f.table.name)} AND c.constraint_type = 'R' ` +
    `AND r.owner = ${owner(f.refTable, ctx)} AND r.table_name = ${literal(f.refTable.name)} ` +
    `AND ${consColumns("c")} = ${literal(f.columns.join(","))} AND ${consColumns("r")} = ${literal(f.refColumns.join(","))}`;
  return { step: 1, sql: lookupAndRun(select, dropConstraintRun(f.table, ctx), `${table(f.table, ctx)}의 (${f.columns.join(", ")}) 외래키`) };
}

function createTable(t: TableSnap, ctx: Ctx): Rendered {
  const indexes = t.indexes.filter((i) => !uniqueConstraint(i)).map((i) => indexStmt(t.id, i, ctx));
  const lines = [
    ...t.columns.map(columnSql),
    ...t.checks.map((c) => `${c.name ? `CONSTRAINT ${q(c.name)} ` : ""}CHECK (${c.expression})`),
    ...(t.primaryKey ? [`PRIMARY KEY (${t.primaryKey.map(q).join(", ")})`] : []),
    ...t.indexes.filter(uniqueConstraint).map((i) => `UNIQUE (${indexColumns(i)})`),
  ];
  const create = `CREATE TABLE ${table(t.id, ctx)} (\n${lines.map((l) => `  ${l}`).join(",\n")}\n);`;
  return {
    stmts: [
      { step: 4, sql: NEWLINE.test([table(t.id, ctx), ...lines].join("")) ? inBlock(create) : create },
      ...indexes.flatMap((r) => r.stmts),
      ...(t.note ? [{ step: 10 as const, sql: comment(`TABLE ${table(t.id, ctx)}`, t.note) }] : []),
      ...t.columns.filter((c) => c.note).map((c) => columnComment(t.id, c, ctx)),
    ],
    warnings: indexes.filter((r) => r.unsupported).map((r): Warning => ({ key: `unsupported:${r.unsupported}`, kind: "unsupported", text: r.unsupported! })),
  };
}

/** 이미 NULL 허용이면(ORA-01451, 기본키를 지우면 Oracle이 NOT NULL도 푼다) 넘어간다 */
const allowNull = (t: TableId, c: string, ctx: Ctx) => `BEGIN
  EXECUTE IMMEDIATE 'ALTER TABLE ${inString(table(t, ctx))} MODIFY (${inString(q(c))} NULL)';
EXCEPTION
  WHEN OTHERS THEN IF SQLCODE != -1451 THEN RAISE; END IF;
END;
/`;

const retypes = (from: ColumnSnap, to: ColumnSnap) => changedParts(from, to).type && typeSql(from) !== typeSql(to);

function alterColumn(t: TableId, from: ColumnSnap, to: ColumnSnap, ctx: Ctx): Rendered {
  const p = changedParts(from, to);
  const adds = p.increment && to.increment; // 못 바꾸지만 같은 컬럼의 나머지 변경은 낸다
  const text = `Oracle은 있는 컬럼 ${columnText(t, to.name)}를 자동 증가(identity)로 바꾸지 못합니다`;
  const modify = (what: string): Stmt => ({ step: 6, sql: `ALTER TABLE ${table(t, ctx)} MODIFY (${q(to.name)} ${what});` });
  const stmts: Stmt[] = [];
  if (p.increment && !adds) stmts.push(modify("DROP IDENTITY"));
  if (retypes(from, to)) stmts.push(modify(typeSql(to)));
  // Oracle은 기본값을 없애지 못한다. DEFAULT NULL이 기본값이 없는 것과 같게 동작한다
  if (p.default || (p.increment && to.default)) stmts.push(modify(to.default ? defaultSql(to).trim() : "DEFAULT NULL"));
  if (p.notNull || (p.increment && !to.notNull)) stmts.push(to.notNull ? modify("NOT NULL") : { step: 6, sql: allowNull(t, to.name, ctx) });
  if (p.note) stmts.push(columnComment(t, to, ctx));
  return { stmts, ...(adds && { warnings: [{ key: `unsupported:${text}`, kind: "unsupported", text }] }) };
}

/** enum CHECK와 이름 없는 CHECK를 모두 지우고 지금 것을 다시 건다. NOT NULL이 만든 CHECK("c" IS NOT NULL)와 이름 있는 CHECK는 남긴다 */
function replaceUnnamedChecks(t: TableId, to: { expression: string }[], enumsTo: EnumCheck[], keep: string[], ctx: Ctx): Stmt[] {
  // shortcut: "c" IS NOT NULL 꼴의 CHECK는 NOT NULL로 보고 남긴다. 같은 식을 직접 쓴 CHECK도 남는다
  const keepNamed = keep.length > 0 ? ` AND constraint_name NOT IN (${keep.map(literal).join(", ")})` : "";
  return [
    {
      step: 2,
      sql: `BEGIN
  FOR r IN (SELECT constraint_name FROM all_constraints WHERE owner = ${owner(t, ctx)} AND table_name = ${literal(t.name)} AND constraint_type = 'C'${keepNamed}
            AND NOT REGEXP_LIKE(search_condition_vc, '^"[^"]+" IS NOT NULL$')) LOOP
    EXECUTE IMMEDIATE 'ALTER TABLE ${inString(table(t, ctx))} DROP CONSTRAINT "' || r.constraint_name || '"';
  END LOOP;
END;
/`,
    },
    ...to.map((x): Stmt => ({ step: 8, sql: `ALTER TABLE ${table(t, ctx)} ADD CHECK (${x.expression});` })),
    ...enumsTo.map((e): Stmt => ({ step: 8, sql: `ALTER TABLE ${table(t, ctx)} ADD ${enumCheck(e.column, e.values)};` })),
  ];
}

const statements: Dialect = {
  label: "Oracle",
  blocksAlter: (_, from, to) => retypes(from, to),
  oneIncrement: true,
  namesPerSchema: ["index", "constraint"],
  transaction: "Oracle의 DDL은 문마다 확정됩니다. 중간에 멈추면 앞의 문은 이미 적용되어 있습니다. PL/SQL 블록은 / 줄에서 실행됩니다",
  // SQL*Plus는 주석 안의 &에서도 값을 묻는다. PL/SQL 블록의 / 줄처럼 SQL*Plus에서 실행하는 것을 전제로 한다
  firstLine: (sql) => (sql.includes("&") ? "SET DEFINE OFF" : undefined),
  render(c: Change, ctx: Ctx): Rendered {
    switch (c.op) {
      case "createSchema": {
        const create = `CREATE USER ${q(c.schema)}\nNO AUTHENTICATION\nDEFAULT TABLESPACE system\nTEMPORARY TABLESPACE temp\nQUOTA UNLIMITED ON system;`;
        return { stmts: [{ step: 3, sql: NEWLINE.test(c.schema) ? inBlock(create) : create }] };
      }
      case "createEnum":
      case "alterEnum":
      case "dropEnum":
        return { stmts: [] }; // enum은 컬럼의 CHECK다. 값이 바뀌면 replaceUnnamedChecks가 CHECK를 다시 건다
      case "createTable":
        return createTable(c.table, ctx);
      case "dropTable":
        return { stmts: [{ step: 7, sql: `DROP TABLE ${table(c.table.id, ctx)};` }] };
      case "addColumn":
        return {
          stmts: [{ step: 5, sql: `ALTER TABLE ${table(c.table, ctx)} ADD (${columnSql(c.column)});` }, ...(c.column.note ? [columnComment(c.table, c.column, ctx)] : [])],
        };
      case "dropColumn":
        return { stmts: [{ step: 7, sql: `ALTER TABLE ${table(c.table, ctx)} DROP COLUMN ${q(c.column.name)};` }] };
      case "alterColumn":
        return alterColumn(c.table, c.from, c.to, ctx);
      case "addPrimaryKey":
        return { stmts: [{ step: 8, sql: `ALTER TABLE ${table(c.table, ctx)} ADD PRIMARY KEY (${c.columns.map(q).join(", ")});` }] };
      case "dropPrimaryKey":
        return { stmts: [{ step: 2, sql: `ALTER TABLE ${table(c.table, ctx)} DROP PRIMARY KEY;` }] };
      case "addIndex":
        return indexStmt(c.table, c.index, ctx);
      case "dropIndex":
        return dropIndex(c.table, c.index, ctx);
      case "addCheck":
        return { stmts: [{ step: 8, sql: `ALTER TABLE ${table(c.table, ctx)} ADD CONSTRAINT ${q(c.check.name!)} CHECK (${c.check.expression});` }] };
      case "dropCheck":
        return { stmts: [{ step: 2, sql: `ALTER TABLE ${table(c.table, ctx)} DROP CONSTRAINT ${q(c.check.name!)};` }] };
      case "replaceUnnamedChecks": {
        const narrowed = enumNarrowing(c.table, c.enumsFrom, c.enumsTo);
        const stmts = replaceUnnamedChecks(c.table, c.to, c.enumsTo, c.keep, ctx);
        // 이 묶음은 표의 CHECK를 모두 지운다. 지워지는 enum 컬럼의 CHECK도 지우므로 becauseOf가 없으면 그 컬럼의 주석에 둔다
        const hold = narrowed?.key ?? (c.becauseOf || !c.enumGone ? undefined : dropKey(c.enumGone));
        return { stmts: hold ? stmts.map((x) => ({ ...x, hold })) : stmts, ...(narrowed && { warnings: [narrowed] }) };
      }
      case "addForeignKey":
        return {
          stmts: addForeignKey(c.fk, ctx),
          ...(c.fk.onUpdate && !/^(restrict|no action)$/i.test(c.fk.onUpdate) && {
            warnings: [{ key: `on-update:${JSON.stringify(c.fk)}`, kind: "unsupported", text: `Oracle에는 ON UPDATE가 없어 ${tableText(c.fk.table)}(${c.fk.columns.join(", ")}) 외래키의 ON UPDATE ${c.fk.onUpdate.toUpperCase()}를 뺍니다` }],
          }),
        };
      case "dropForeignKey":
        return { stmts: [dropForeignKey(c.fk, ctx)] };
      case "setTableComment":
        return { stmts: [{ step: 10, sql: comment(`TABLE ${table(c.table, ctx)}`, c.to) }] };
      case "manyToMany":
        return { stmts: [] };
    }
  },
  // Oracle이 값이 든 컬럼에서 깎아 주는 짝은 TIMESTAMP(시간대가 없거나 LOCAL)에서 DATE뿐이다. 다른 짝은 오류로 멈춘다(ORA-01439·01440·01441)
  loss: (from, to) =>
    /^timestamp\s*(\((?!0\))\d+\))?(\s+with local time zone)?$/i.test(typeSql(from).trim()) && /^date$/i.test(typeSql(to).trim()) ? "초 아래 자릿수가 반올림됩니다" : undefined,
  rename(h, ctx) {
    return h.kind === "column"
      ? `ALTER TABLE ${table(h.table!, ctx)} RENAME COLUMN ${q(h.from)} TO ${q(h.to)};`
      : `ALTER TABLE ${table({ schema: h.table!.schema, name: h.from }, ctx)} RENAME TO ${q(h.to)};`;
  },
};

export const oracle: Dialect = {
  ...statements,
  render(c, ctx) {
    const r = statements.render(c, ctx);
    // CREATE USER(3)·CREATE TABLE(4)은 스스로 줄을 나누므로 만드는 곳에서 본다. / 로 끝나는 것은 이미 블록이다
    const safe = (s: Stmt) => (s.step === 3 || s.step === 4 || s.sql.endsWith("\n/") || !NEWLINE.test(s.sql) ? s : { ...s, sql: inBlock(s.sql) });
    return { ...r, stmts: r.stmts.map(safe) };
  },
};
