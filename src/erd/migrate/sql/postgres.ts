// PostgreSQL. 타입 표기와 자동 증가는 @dbml/core의 PostgresExporter와 같게 쓴다 (DESIGN 26.4 "방언별 표기").
import type { Change } from "../diff.ts";
import type { ColumnSnap, EnumSnap, ForeignKeySnap, IndexSnap, TableId, TableSnap } from "../snapshot.ts";
import { changedParts, columnText, defaultSql, narrows, quoteString, showsSchema, type Ctx, type Dialect, type Rendered, type Stmt, type Warning } from "./dialect.ts";
import { lossOf } from "./loss.ts";

// 대소문자를 가리지 않는 타입 이름. PostgresExporter가 따옴표 없이 쓰는 이름에 별칭과 흔한 확장의 타입을 더했다
const KNOWN_TYPES = new Set(
  (
    "SMALLINT.INTEGER.INT.BIGINT.DECIMAL.NUMERIC.REAL.DOUBLE PRECISION.SMALLSERIAL.SERIAL.BIGSERIAL.FLOAT.MONEY.CHARACTER.CHAR.CHARACTER VARYING.VARCHAR.TEXT.NAME.BPCHAR.BYTEA.TIMESTAMP.TIMESTAMP WITH TIME ZONE.TIMESTAMP WITHOUT TIME ZONE.DATE.TIME.TIME WITH TIME ZONE.TIME WITHOUT TIME ZONE.INTERVAL.BOOLEAN.BOOL.POINT.LINE.LSEG.BOX.PATH.POLYGON.CIRCLE.CIDR.INET.MACADDR.MACADDR8.BIT.BIT VARYING.VARBIT.UUID.XML.JSON.JSONB.INT4RANGE.INT8RANGE.NUMRANGE.TSRANGE.TSTZRANGE.DATERANGE.OID.REGCLASS.REGCOLLATION.REGCONFIG.REGDICTIONARY.REGNAMESPACE.REGOPER.REGOPERATOR.REGPROC.REGPROCEDURE.REGROLE.REGTYPE.PG_LSN.VOID.RECORD.TRIGGER.EVENT_TRIGGER.PG_DDL_COMMAND.UNKNOWN.ANYELEMENT.ANYARRAY.ANYNONARRAY.ANYENUM.ANYRANGE.ANY.CSTRING.INTERNAL.LANGUAGE_HANDLER.FDW_HANDLER.INDEX_AM_HANDLER.TSM_HANDLER.OPAQUE." +
    "INT2.INT4.INT8.FLOAT4.FLOAT8.DEC.SERIAL2.SERIAL4.SERIAL8.TIMESTAMPTZ.TIMETZ.CHAR VARYING.NCHAR.NCHAR VARYING.NATIONAL CHAR.NATIONAL CHAR VARYING.NATIONAL CHARACTER.NATIONAL CHARACTER VARYING.JSONPATH.TSVECTOR.TSQUERY.REFCURSOR.XID.XID8.CID.TID.PG_SNAPSHOT.TXID_SNAPSHOT.INT4MULTIRANGE.INT8MULTIRANGE.NUMMULTIRANGE.TSMULTIRANGE.TSTZMULTIRANGE.DATEMULTIRANGE." +
    "CITEXT.HSTORE.LTREE.CUBE.VECTOR.HALFVEC.SPARSEVEC.GEOMETRY.GEOGRAPHY.RASTER"
  ).split("."),
);
const INTERVAL_FIELDS = /^INTERVAL (YEAR|MONTH|DAY|HOUR|MINUTE|SECOND)( TO (MONTH|HOUR|MINUTE|SECOND))?$/;
const IDENTITY_TYPES = new Set(["BIGINT", "INT", "INTEGER", "SMALLINT"]);
const SERIAL_TYPES = new Set(["SMALLSERIAL", "SERIAL", "BIGSERIAL"]);
// PostgresExporter는 이 이름만 알아보고, 별칭에는 4바이트 SERIAL을 쓴다. int8은 8바이트여야 한다
const INCREMENT_ALIASES: Record<string, string> = { INT2: "SMALLINT", INT4: "INTEGER", INT8: "BIGINT", SERIAL2: "SMALLSERIAL", SERIAL4: "SERIAL", SERIAL8: "BIGSERIAL" };
export const incrementType = (type: string) => INCREMENT_ALIASES[type.toUpperCase()] ?? type.toUpperCase();

const q = (name: string) => `"${name.replace(/"/g, '""')}"`;
const table = (t: TableId, ctx: Ctx) => (showsSchema(t, ctx) ? `${q(t.schema)}.${q(t.name)}` : q(t.name));
const regclass = (t: TableId, ctx: Ctx) => `${quoteString(table(t, ctx))}::regclass`;
const textArray = (items: string[]) => `ARRAY[${items.map(quoteString).join(", ")}]::text[]`;
const enumName = (e: EnumSnap, ctx: Ctx) => (e.schema !== "public" || ctx.printPublic ? `${q(e.schema)}.${q(e.name)}` : q(e.name));
/** DO 블록. 이름에 $$가 있어도 블록이 끝나지 않게, 본문에 없는 달러 인용 표시를 고른다 */
function doBlock(body: string) {
  let tag = "$$";
  for (let n = 1; body.includes(tag); n++) tag = `$daedalus${n}$`;
  return `DO ${tag}\n${body} ${tag};`;
}
/** RAISE의 첫 인자는 형식 문자열이라 %를 두 번 쓴다 */
const raise = (message: string) => `RAISE EXCEPTION ${quoteString(`Daedalus: ${message}`.replace(/%/g, "%%"))}`;
/** 길이·정밀도를 뺀 타입. 따옴표로 감싼 이름 안의 괄호는 그대로 둔다 */
const withoutSize = (type: string) => type.replace(/("(?:[^"]|"")*")|\s*\([^()]*\)/g, (_, quoted?: string) => quoted ?? "");

const splitArray = (type: string) => {
  const [, head, array] = /^(.*?)((?:\[\d*\])*)$/s.exec(type)!;
  return [head.toLowerCase(), array];
};
/** 이름을 점으로 잇는다. PostgreSQL은 따옴표가 없으면 소문자로 바꿔 읽으므로, 하나라도 그렇지 않은 이름이 있으면 모두 감싼다 */
const typeName = (...names: string[]) =>
  names.every((n) => /^[\p{Ll}\p{Lo}_][\p{Ll}\p{Lo}\p{N}_$]*$/u.test(n)) ? names.join(".") : names.map(q).join(".");

/**
 * 타입 자리에 쓸 글. 내보내기와 마이그레이션이 함께 쓴다. 아는 타입은 길이나 배열이 붙어도 적은 그대로 쓰고,
 * 모르는 이름은 만든 타입으로 보아 필요하면 따옴표로 감싼다. 이때 길이와 배열 표시는 따옴표 밖에 둔다.
 * @dbml/core는 "VARCHAR(255)"처럼 통째로 감싸 PostgreSQL이 그런 타입이 없다며 멈춘다.
 */
export function pgType(type: string, schema: string | null | undefined, isEnum: boolean) {
  if (isEnum) return schema && schema !== "public" ? typeName(schema, type) : typeName(type);
  const text = schema && type.startsWith(`${schema}.`) ? type.slice(schema.length + 1) : type; // @dbml/core가 스키마를 이미 붙여 준다
  const known = splitArray(withoutSize(text))[0].trim().replace(/\s+/g, " ").toUpperCase();
  if (KNOWN_TYPES.has(known) || INTERVAL_FIELDS.test(known)) return schema ? `${typeName(schema)}.${text}` : text;
  const [, name, rest] = /^(.*?)((?:\([^()]*\))?\s*(?:\[\d*\])*)$/s.exec(text)!;
  if (!schema && name === "user") return q(name) + rest; // 따옴표가 없으면 지금 사용자를 뜻하는 예약어다
  return typeName(...(schema ? [schema] : []), name) + rest;
}
const baseType = (c: ColumnSnap) => pgType(c.type, c.typeSchema, c.enum !== undefined);

const INTEGERS = ["smallint", "int2", "smallserial", "serial2", "int", "integer", "int4", "serial", "serial4", "bigint", "int8", "bigserial", "serial8"];
/** serial은 진짜 타입이 아니라 '정수 컬럼 + 시퀀스 기본값'이다. ALTER COLUMN TYPE에는 정수 이름만 쓸 수 있다 */
const SERIALS: Record<string, string> = { smallserial: "smallint", serial2: "smallint", serial: "integer", serial4: "integer", bigserial: "bigint", serial8: "bigint" };
const isSerial = (c: ColumnSnap) => c.type.toLowerCase() in SERIALS;
const plain = (c: ColumnSnap): ColumnSnap => ({ ...c, type: SERIALS[c.type.toLowerCase()] ?? c.type });
/** 외래키로 잇고 CHECK에서 견줄 수 있는 타입의 무리. 정수끼리, 글자끼리는 크기가 달라도 된다 */
function family(c: ColumnSnap) {
  const type = withoutSize(baseType(c)).toLowerCase();
  return INTEGERS.includes(type) ? "integer" : ["varchar", "character varying", "text"].includes(type) ? "text" : type;
}

/** PostgreSQL이 bit로 캐스트해 주는 정수(int4·int8)에서 bit로 바꾸는지. smallint는 캐스트가 없어 오류로 멈춘다 */
const cutsBits = (from: ColumnSnap, to: ColumnSnap) =>
  splitArray(withoutSize(baseType(to)))[0] === "bit" && ["int", "integer", "int4", "bigint", "int8", "serial", "serial4", "bigserial", "serial8"].includes(splitArray(baseType(from))[0]);

/**
 * 타입 바꾸기의 USING. 새 길이로 캐스트하면 PostgreSQL은 긴 값을 오류 없이 자른다('abcdef'::varchar(3)은 'abc').
 * 그래서 길이를 뺀 타입으로 캐스트하고, 새 길이는 대입 변환이 검사하게 한다. 대입 변환은 넘치는 값에서 멈춘다.
 * - 길이·정밀도만 바뀌면 USING을 쓰지 않는다.
 * - char는 길이를 빼면 char(1)이라 text로 캐스트한다.
 * - bit는 길이를 빼면 bit(1)이라 varbit으로 캐스트한다. 정수는 varbit으로 캐스트할 수 없어 bit(n)을 그대로 쓰는데,
 *   그러면 넘치는 위쪽 비트가 오류 없이 잘리므로 그 문을 주석으로 둔다(loss).
 */
function usingCast(from: ColumnSnap, to: ColumnSnap) {
  const target = baseType(to);
  const bare = withoutSize(target);
  if (withoutSize(baseType(from)).toLowerCase() === bare.toLowerCase()) return "";
  const [head, array] = splitArray(bare);
  const cast = ["char", "character", "bpchar", "nchar", "national character"].includes(head) ? "text" : cutsBits(from, to) ? target : head === "bit" ? `varbit${array}` : bare;
  return ` USING ${q(to.name)}${from.enum && to.enum ? "::text" : ""}::${cast}`; // enum끼리는 바로 캐스트하지 못한다
}

function typeSql(c: ColumnSnap) {
  if (!c.increment) return baseType(c);
  const upper = incrementType(c.type);
  return IDENTITY_TYPES.has(upper) ? `${upper} GENERATED BY DEFAULT AS IDENTITY` : SERIAL_TYPES.has(upper) ? upper : "SERIAL";
}

const columnSql = (c: ColumnSnap) => `${q(c.name)} ${typeSql(c)}${c.notNull ? " NOT NULL" : ""}${defaultSql(c)}`;
const columnComment = (t: TableId, c: ColumnSnap, ctx: Ctx): Stmt => ({
  step: 10,
  sql: `COMMENT ON COLUMN ${table(t, ctx)}.${q(c.name)} IS ${c.note ? quoteString(c.note) : "NULL"};`,
});

const indexColumns = (i: IndexSnap) => i.columns.map((c) => `${c.expression ? `(${c.value})` : q(c.value)}${c.desc ? " DESC" : ""}`).join(", ");

function createIndex(t: TableId, i: IndexSnap, ctx: Ctx): Stmt {
  const name = i.name ? ` ${q(i.name)}` : "";
  const using = i.type ? ` USING ${i.type.toUpperCase()}` : "";
  return { step: 8, sql: `CREATE${i.unique ? " UNIQUE" : ""} INDEX${name} ON ${table(t, ctx)}${using} (${indexColumns(i)});` };
}

/** 이름 없는 유니크·인덱스는 컬럼으로 카탈로그에서 찾는다. 유니크는 제약일 수도(컬럼 unique) 인덱스일 수도 있다 */
function dropIndex(t: TableId, i: IndexSnap, ctx: Ctx): Rendered {
  if (i.name) {
    const drop = `DROP INDEX ${showsSchema(t, ctx) ? q(t.schema) + "." : ""}${q(i.name)};`;
    if (!i.unique) return { stmts: [{ step: 2, sql: drop }] };
    // DB에서 가져온 이름 있는 유니크는 제약일 수 있다. 제약이 쓰는 인덱스는 DROP INDEX로 지우지 못한다
    const constraint = `SELECT 1 FROM pg_constraint WHERE conrelid = ${regclass(t, ctx)} AND contype = 'u' AND conname = ${quoteString(i.name)}`;
    return { stmts: [{ step: 2, sql: doBlock(`BEGIN\n  IF EXISTS (${constraint}) THEN ALTER TABLE ${table(t, ctx)} DROP CONSTRAINT ${q(i.name)};\n  ELSE ${drop} END IF;\nEND`) }] };
  }
  if (i.columns.some((c) => c.expression)) return { stmts: [], unsupported: `${columnText(t, "")}의 이름 없는 식 인덱스(${indexColumns(i)})는 찾아 지울 수 없습니다. DBML에서 인덱스에 이름을 붙이세요` };
  const cols = i.columns.map((c) => c.value);
  const am = i.type ? `JOIN pg_class ic ON ic.oid = i.indexrelid JOIN pg_am am ON am.oid = ic.relam AND am.amname = ${quoteString(i.type)}` : "";
  return {
    stmts: [
      {
        step: 2,
        sql: doBlock(`DECLARE idx oid; con text;
BEGIN
  SELECT i.indexrelid INTO idx FROM pg_index i ${am}
  WHERE i.indrelid = ${regclass(t, ctx)} AND i.indisunique = ${i.unique} AND NOT i.indisprimary AND i.indexprs IS NULL
    AND ARRAY(SELECT a.attname::text FROM unnest(i.indkey::int2[]) WITH ORDINALITY k(n, o) JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = k.n ORDER BY k.o) = ${textArray(cols)}
  LIMIT 1;
  IF idx IS NULL THEN ${raise(`${table(t, ctx)}에서 (${cols.join(", ")}) ${i.unique ? "유니크" : "인덱스"}를 찾지 못했습니다`)}; END IF;
  SELECT conname INTO con FROM pg_constraint WHERE conindid = idx AND conrelid = ${regclass(t, ctx)} AND contype = 'u';
  IF con IS NOT NULL THEN EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', ${quoteString(table(t, ctx))}, con);
  ELSE EXECUTE format('DROP INDEX %s', idx::regclass); END IF;
END`),
      },
    ],
  };
}

const constraintLookup = (t: TableId, ctx: Ctx, where: string, what: string) => doBlock(`DECLARE con text;
BEGIN
  SELECT c.conname INTO con FROM pg_constraint c WHERE c.conrelid = ${regclass(t, ctx)} AND ${where} LIMIT 1;
  IF con IS NULL THEN ${raise(`${table(t, ctx)}에서 ${what}를 찾지 못했습니다`)}; END IF;
  EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', ${quoteString(table(t, ctx))}, con);
END`);

const keyColumns = (key: "conkey" | "confkey", rel: "conrelid" | "confrelid") =>
  `ARRAY(SELECT a.attname::text FROM unnest(c.${key}) WITH ORDINALITY k(n, o) JOIN pg_attribute a ON a.attrelid = c.${rel} AND a.attnum = k.n ORDER BY k.o)`;

function addForeignKey(f: ForeignKeySnap, ctx: Ctx): Stmt {
  const name = f.name ? `CONSTRAINT ${q(f.name)} ` : "";
  const actions = `${f.onDelete ? ` ON DELETE ${f.onDelete.toUpperCase()}` : ""}${f.onUpdate ? ` ON UPDATE ${f.onUpdate.toUpperCase()}` : ""}`;
  return {
    step: 9,
    sql: `ALTER TABLE ${table(f.table, ctx)} ADD ${name}FOREIGN KEY (${f.columns.map(q).join(", ")}) REFERENCES ${table(f.refTable, ctx)} (${f.refColumns.map(q).join(", ")})${actions} DEFERRABLE INITIALLY IMMEDIATE;`,
  };
}

function dropForeignKey(f: ForeignKeySnap, ctx: Ctx): Stmt {
  if (f.name) return { step: 1, sql: `ALTER TABLE ${table(f.table, ctx)} DROP CONSTRAINT ${q(f.name)};` };
  const where = `c.contype = 'f' AND c.confrelid = ${regclass(f.refTable, ctx)} AND ${keyColumns("conkey", "conrelid")} = ${textArray(f.columns)} AND ${keyColumns("confkey", "confrelid")} = ${textArray(f.refColumns)}`;
  return { step: 1, sql: constraintLookup(f.table, ctx, where, `(${f.columns.join(", ")}) 외래키`) };
}

function createTable(t: TableSnap, ctx: Ctx): Stmt[] {
  const lines = [
    ...t.columns.map((c) => columnSql(c)),
    ...t.checks.map((c) => `${c.name ? `CONSTRAINT ${q(c.name)} ` : ""}CHECK (${c.expression})`),
    ...(t.primaryKey ? [`PRIMARY KEY (${t.primaryKey.map(q).join(", ")})`] : []),
  ];
  return [
    { step: 4, sql: `CREATE TABLE ${table(t.id, ctx)} (\n${lines.map((l) => `  ${l}`).join(",\n")}\n);` },
    ...t.indexes.map((i) => createIndex(t.id, i, ctx)),
    ...(t.note ? [{ step: 10 as const, sql: `COMMENT ON TABLE ${table(t.id, ctx)} IS ${quoteString(t.note)};` }] : []),
    ...t.columns.filter((c) => c.note).map((c) => columnComment(t.id, c, ctx)),
  ];
}

function alterColumn(t: TableId, from: ColumnSnap, to: ColumnSnap, ctx: Ctx): Rendered {
  const p = changedParts(from, to);
  const alter = (what: string): Stmt => ({ step: 6, sql: `ALTER TABLE ${table(t, ctx)} ALTER COLUMN ${q(to.name)} ${what};` });
  const stmts: Stmt[] = [];
  const warnings: Warning[] = [];
  const name = columnText(t, to.name);
  const unsupported = (text: string) => warnings.push({ key: `unsupported:${name}:${text}`, kind: "unsupported", text });
  // 자동 증가를 못 바꿔도 같은 컬럼의 나머지 변경은 낸다. 말없이 빠지면 외래키 양쪽의 타입이 달라진다
  const identity = (c: ColumnSnap) => c.increment && IDENTITY_TYPES.has(incrementType(c.type));
  const serial = (c: ColumnSnap) => isSerial(c) || (c.increment && !identity(c));
  if (identity(from) && !identity(to)) stmts.push(alter("DROP IDENTITY"));
  if (serial(from) && !serial(to)) unsupported(`${name}의 SERIAL 자동 증가는 떼지 않습니다`);
  const sequence = `pg_get_serial_sequence(${quoteString(table(t, ctx))}, ${quoteString(to.name)})`;
  if (p.type && baseType(plain(from)).toLowerCase() !== baseType(plain(to)).toLowerCase()) {
    const using = usingCast(plain(from), plain(to));
    // 옛 기본값은 새 타입으로 바뀌지 않을 수 있다. 문서의 순서대로 지우고, 바꾸고, 다시 건다
    if (from.default && (using || !to.default)) stmts.push(alter("DROP DEFAULT"));
    stmts.push(alter(`TYPE ${baseType(plain(to))}${using}`));
    const int = SERIALS[to.type.toLowerCase()]; // DBML의 타입 글자는 문자열 안에 그대로 넣지 않는다
    if (serial(from) && int) stmts.push({ step: 6, sql: doBlock(`BEGIN\n  EXECUTE format('ALTER SEQUENCE %s AS ${int}', ${sequence});\nEND`) });
    if (to.default && (p.default || using)) stmts.push(alter(`SET${defaultSql(to)}`));
  } else if (p.default) {
    const missing = to.default?.type === "string" && from.enum && to.enum && narrows(from.enum.values, to.enum.values) && !from.enum.values.includes(to.default.value);
    if (missing) unsupported(`enum에 새 값을 더하지 않으므로 ${name}의 기본값 ${quoteString(to.default!.value)}도 걸지 않습니다`);
    else stmts.push(alter(to.default ? `SET${defaultSql(to)}` : "DROP DEFAULT"));
  }
  if (p.notNull) stmts.push(alter(to.notNull ? "SET NOT NULL" : "DROP NOT NULL"));
  if (serial(to) && !serial(from)) unsupported(`${name}를 SERIAL로 바꾸지 않습니다. int·bigint·smallint만 자동 증가로 바꿉니다`);
  if (identity(to) && !identity(from) && !serial(from)) {
    stmts.push(alter("ADD GENERATED BY DEFAULT AS IDENTITY"));
    // 번호는 1부터 시작한다. 있는 행의 다음 번호로 맞추지 않으면 다음 INSERT가 중복 키로 실패한다
    stmts.push({ step: 6, sql: `SELECT setval(${sequence}, GREATEST(COALESCE((SELECT MAX(${q(to.name)}) FROM ${table(t, ctx)}), 0), 0) + 1, false);` });
    warnings.push({ key: `risk-identity:${name}`, kind: "risk", text: `${name}에 자동 증가를 더합니다. DB의 컬럼에 nextval 기본값이 이미 있으면 실패합니다. 그러면 이미 자동 증가하는 컬럼이니 이 문을 빼세요` });
  }
  if (p.note) stmts.push(columnComment(t, to, ctx));
  return { stmts, warnings };
}

function alterEnum(from: EnumSnap, to: EnumSnap, ctx: Ctx): Rendered {
  if (narrows(from.values, to.values))
    return { stmts: [], unsupported: `PostgreSQL은 enum ${from.name}의 값을 빼거나 순서를 바꾸지 못합니다. 새 enum을 만들어 컬럼을 옮기세요` };
  const added = to.values.filter((v) => !from.values.includes(v));
  return {
    stmts: added.map((v) => {
      const i = to.values.indexOf(v);
      const next = to.values.slice(i + 1).find((n) => from.values.includes(n));
      const position = next !== undefined ? ` BEFORE ${quoteString(next)}` : i > 0 ? ` AFTER ${quoteString(to.values[i - 1])}` : "";
      return { step: 3, sql: `ALTER TYPE ${enumName(to, ctx)} ADD VALUE ${quoteString(v)}${position};` };
    }),
  };
}

export const postgres: Dialect = {
  label: "PostgreSQL",
  // 인덱스와 CHECK는 PostgreSQL이 새 타입으로 다시 만든다. CHECK는 새 타입에 맞지 않는 식이면 멈춘다
  blocksAlter: (constraint, from, to) => constraint !== "key" && family(from) !== family(to),
  namesPerSchema: ["index"],
  transaction:
    "트랜잭션으로 감싸지 않았습니다. 중간에 멈추면 앞의 문은 이미 적용되어 있습니다. enum 값을 더하지 않는 마이그레이션이면 BEGIN·COMMIT으로 감싸 실행할 수 있습니다. 인덱스 만들기와 타입 바꾸기는 끝날 때까지 그 표의 쓰기를 막습니다. 큰 표에는 CREATE INDEX CONCURRENTLY를 쓰세요(트랜잭션 밖에서만 됩니다)",
  render(c: Change, ctx: Ctx): Rendered {
    switch (c.op) {
      case "createSchema":
        return { stmts: [{ step: 3, sql: `CREATE SCHEMA ${q(c.schema)};` }] };
      case "createEnum":
        return { stmts: [{ step: 3, sql: `CREATE TYPE ${enumName(c.enum, ctx)} AS ENUM (${c.enum.values.map(quoteString).join(", ")});` }] };
      case "alterEnum":
        return alterEnum(c.from, c.to, ctx);
      case "dropEnum": {
        const key = `drop-enum:${c.enum.schema}.${c.enum.name}`;
        return {
          stmts: [{ step: 7, sql: `DROP TYPE ${enumName(c.enum, ctx)};`, hold: key }],
          warnings: [{ key, kind: "drop", text: `enum ${c.enum.name}을 지웁니다` }],
        };
      }
      case "createTable":
        return { stmts: createTable(c.table, ctx) };
      case "dropTable":
        return { stmts: [{ step: 7, sql: `DROP TABLE ${table(c.table.id, ctx)};` }] };
      case "addColumn":
        return {
          stmts: [
            { step: 5, sql: `ALTER TABLE ${table(c.table, ctx)} ADD COLUMN ${columnSql(c.column)};` },
            ...(c.column.note ? [columnComment(c.table, c.column, ctx)] : []),
          ],
        };
      case "dropColumn":
        return { stmts: [{ step: 7, sql: `ALTER TABLE ${table(c.table, ctx)} DROP COLUMN ${q(c.column.name)};` }] };
      case "alterColumn":
        return alterColumn(c.table, c.from, c.to, ctx);
      case "addPrimaryKey":
        return { stmts: [{ step: 8, sql: `ALTER TABLE ${table(c.table, ctx)} ADD PRIMARY KEY (${c.columns.map(q).join(", ")});` }] };
      case "dropPrimaryKey":
        return { stmts: [{ step: 2, sql: constraintLookup(c.table, ctx, "c.contype = 'p'", "기본키") }] };
      case "addIndex":
        return { stmts: [createIndex(c.table, c.index, ctx)] };
      case "dropIndex":
        return dropIndex(c.table, c.index, ctx);
      case "addCheck":
        return { stmts: [{ step: 8, sql: `ALTER TABLE ${table(c.table, ctx)} ADD CONSTRAINT ${q(c.check.name!)} CHECK (${c.check.expression});` }] };
      case "dropCheck":
        return { stmts: [{ step: 2, sql: `ALTER TABLE ${table(c.table, ctx)} DROP CONSTRAINT ${q(c.check.name!)};` }] };
      case "replaceUnnamedChecks": {
        // enum CHECK는 PostgreSQL에 없다. 식이 같으면(타입 바꾸기로 다시 만드는 경우) 그대로 둔다
        const exprs = (cs: { expression: string }[]) => JSON.stringify(cs.map((x) => x.expression).sort());
        if (exprs(c.from) === exprs(c.to)) return { stmts: [] };
        return {
          stmts: [
            {
              step: 2,
              sql: doBlock(`DECLARE r record;
BEGIN
  FOR r IN SELECT conname FROM pg_constraint WHERE conrelid = ${regclass(c.table, ctx)} AND contype = 'c' AND NOT (conname = ANY(${textArray(c.keep)})) LOOP
    EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', ${quoteString(table(c.table, ctx))}, r.conname);
  END LOOP;
END`),
            },
            ...c.to.map((x): Stmt => ({ step: 8, sql: `ALTER TABLE ${table(c.table, ctx)} ADD CHECK (${x.expression});` })),
          ],
        };
      }
      case "addForeignKey":
        return { stmts: [addForeignKey(c.fk, ctx)] };
      case "dropForeignKey":
        return { stmts: [dropForeignKey(c.fk, ctx)] };
      case "setTableComment":
        return { stmts: [{ step: 10, sql: `COMMENT ON TABLE ${table(c.table, ctx)} IS ${c.to ? quoteString(c.to) : "NULL"};` }] };
      case "manyToMany":
        return { stmts: [] };
    }
  },
  loss: (from, to) => (cutsBits(from, to) ? "새 길이에 들어가지 않는 위쪽 비트가 오류 없이 잘립니다" : lossOf("postgres", baseType(from), baseType(to))),
  rename(h, ctx) {
    return h.kind === "column"
      ? `ALTER TABLE ${table(h.table!, ctx)} RENAME COLUMN ${q(h.from)} TO ${q(h.to)};`
      : `ALTER TABLE ${table({ schema: h.table!.schema, name: h.from }, ctx)} RENAME TO ${q(h.to)};`;
  },
};
