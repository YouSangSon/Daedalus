// SQL → DBML (DESIGN 9). 표·컬럼·기본키·유니크·관계는 @dbml/core가 읽는다. 그런데 @dbml/core는 모르는 절을 말없이 건너뛰고
// INSERT 값의 부호까지 버린다. 그래서 값·기본값·CHECK·인덱스·자동 증가는 원문에서 읽어 모델을 고치고,
// 그래도 DBML에 담지 못한 것은 이름을 모아 문서 첫머리에 주석으로 적는다.
import { escapeString, getRecordValueType, isDateTimeType, isNumericType, isValidIdentifier } from "@dbml/parse";
import { losesDigits } from "./exactDbml.ts";
import type { SqlSource } from "./exportErd.ts";
import type { NormalizedModel } from "./migrate/snapshot.ts";
import { parseDbml } from "./parse.ts";
import { statements, type Statement, type Token } from "./sqlTokens.ts";

type Field = NormalizedModel["fields"][number];
interface Table {
  raw: NormalizedModel["tables"][number];
  schema: string;
  label: string; // 알릴 때 쓰는 이름
  field: (name: string) => Field | undefined;
}
type Literal = { type: "number" | "string" | "boolean"; value: string };
/** @dbml/core가 SQL에서 읽은 것 가운데 여기서 고치는 부분 */
interface RawSchema {
  tables: { name: string; schemaName?: string | null; fields: { name: string }[] }[];
  refs: { name?: string; endpoints: { tableName: string; schemaName?: string | null; fieldNames?: string[] }[] }[]; // REFERENCES u처럼 컬럼을 적지 않으면 fieldNames가 없다
  enums: { name: string; values: { name: string }[] }[];
}

const READ = { postgres: "parsePostgresToJSONv2", mysql: "parseMySQLToJSONv2", mssql: "parseMSSQLToJSONv2", oracle: "parseOracleToJSON", snowflake: "parseSnowflakeToJSON" } as const;
// CREATE가 만드는 것과 알릴 때 쓸 이름. 빈 글은 여기서 읽거나, 문서와 관계없어 알리지 않는다
const OBJECTS: Record<string, string> = {
  TABLE: "",
  INDEX: "",
  TYPE: "타입",
  SEQUENCE: "시퀀스",
  VIEW: "뷰",
  FUNCTION: "함수",
  AGGREGATE: "함수",
  PROCEDURE: "프로시저",
  PROC: "프로시저",
  PACKAGE: "패키지",
  TRIGGER: "트리거",
  EVENT: "이벤트",
  RULE: "규칙(RULE)",
  DOMAIN: "도메인",
  EXTENSION: "확장(EXTENSION)",
  POLICY: "행 보안 정책(RLS)",
  SYNONYM: "동의어",
  SCHEMA: "",
  DATABASE: "",
  USER: "",
  ROLE: "",
  LOGIN: "",
};
// 표의 모양과 데이터를 바꾸지 않는 문
const HARMLESS =
  /^(ANALYZE|BEGIN|CHECKPOINT|COMMIT|COPY|DECLARE|DENY|DROP|END|FLUSH|GRANT|IF|LOCK|OPTIMIZE|PRINT|REFRESH|REINDEX|RESET|REVOKE|ROLLBACK|SECURITY|SELECT|SET|SHOW|START|UNLOCK|USE|VACUUM)$/;
const RUNS = /^(CALL|DELETE|DO|EXEC|EXECUTE|INSERT|MERGE|REPLACE|TRUNCATE|UPDATE)$/;
const HARMLESS_ALTER = /^(AUTO_INCREMENT|CHECK|CLUSTER|DISABLE|ENABLE|ENGINE|FORCE|LOGGING|NO|NOCHECK|NOLOGGING|NOPARALLEL|OWNER|PARALLEL|REPLICA|RESET|SET|VALIDATE)$/;
// 컬럼의 타입이나 기본값이 끝나는 낱말
const CLAUSE =
  /^(AS|AUTOINCREMENT|AUTO_INCREMENT|CHARSET|CHECK|COLLATE|COMMENT|COMPRESSION|CONSTRAINT|DEFAULT|DEFERRABLE|DISABLE|ENABLE|ENCODE|GENERATED|IDENTITY|INITIALLY|INVISIBLE|KEY|NOT|NULL|ON|PERSISTED|PRIMARY|REFERENCES|ROWGUIDCOL|SPARSE|STORAGE|STORED|UNIQUE|USING|VIRTUAL|VISIBLE)$/;
// 요즘 DB의 기본값이라 알릴 것이 없는 문자 집합과 정렬 규칙
const USUAL_CHARSET = /^((CHARSET|CHARACTER SET) ?=? ?utf8(mb[34])?|COLLATE ?=? ?(utf8(mb[34])?_(0900_ai|general|unicode)_ci|pg_catalog\."default"))$/i;
// @dbml/core가 값을 바꾸지 않는 날짜와 시각의 모양
const USUAL_DATE = /^(\d{4}-\d\d-\d\d)?((^| )([01]\d|2[0-3])(:[0-5]\d){2})?$/;
const SIMPLE_NAME = /^[\p{L}_][\p{L}\p{N}_$]*$/u;
// @dbml/core는 이름으로 읽지만 MySQL 8.4나 MariaDB에서는 백틱을 떼면 안 되는 낱말
const MYSQL_RESERVED =
  /^(binary|condition|cube|cume_dist|current_(date|time|timestamp|user)|database|default|dense_rank|dual|empty|except|false|first_value|function|group|grouping|groups|if|insert|intersect|json_table|lag|last_value|lateral|lead|left|localtime|localtimestamp|mod|nth_value|ntile|null|of|order|parallel|percent_rank|primary|qualify|rank|read_write|recursive|repeat|replace|right|row|row_number|rows|schema|sensitive|specific|system|true|utc_(date|time|timestamp)|virtual)$/i;

const upper = (t: Token | undefined) => (t?.kind === "word" ? t.text.toUpperCase() : "");
const is = (t: Token | undefined, ...words: string[]) => words.includes(upper(t));
const op = (t: Token | undefined, text: string) => t?.kind === "op" && t.text === text;

/** 따옴표를 벗긴 이름. 두 번 적은 따옴표는 하나다 */
function nameOf(t: Token | undefined): string {
  if (!t || t.kind === "word") return t?.text ?? "";
  const close = t.text[t.text.length - 1];
  return t.text.slice(1, -1).split(close + close).join(close);
}

/** i 자리의 `스키마.이름`. 그 앞에 데이터베이스 이름이 더 붙어 있으면 버린다 */
function qualified(tokens: Token[], i: number) {
  const parts = [nameOf(tokens[i])];
  for (; op(tokens[i + 1], "."); i += 2) parts.push(nameOf(tokens[i + 2]));
  return { schema: parts[parts.length - 2] as string | undefined, name: parts[parts.length - 1], next: i + 1 };
}

const opens = (t: Token | undefined) => op(t, "(") || op(t, "["); // [는 PostgreSQL의 ARRAY[…]다. T-SQL의 [이름]은 name이다

/** open 자리의 여는 괄호와 짝인 자리. 짝이 없으면 끝이다 */
function closing(tokens: Token[], open: number): number {
  let depth = 0;
  for (let i = open; i < tokens.length; i++) {
    if (opens(tokens[i])) depth++;
    if ((op(tokens[i], ")") || op(tokens[i], "]")) && --depth === 0) return i;
  }
  return tokens.length;
}

/** 괄호 안을 건너뛰며 자리를 차례로 준다. 여는 괄호는 준다 */
function* outside(tokens: Token[], from = 0) {
  for (let i = from; i < tokens.length; i = opens(tokens[i]) ? closing(tokens, i) + 1 : i + 1) yield i;
}

function find(tokens: Token[], from: number, test: (t: Token, i: number) => boolean): number {
  for (const i of outside(tokens, from)) if (test(tokens[i], i)) return i;
  return -1;
}

function split(tokens: Token[]): Token[][] {
  const parts: Token[][] = [];
  let start = 0;
  for (const i of outside(tokens)) {
    if (!op(tokens[i], ",")) continue;
    parts.push(tokens.slice(start, i));
    start = i + 1;
  }
  return start < tokens.length ? [...parts, tokens.slice(start)] : parts;
}

/** 전체를 감싼 괄호를 벗긴다 */
function unparen(tokens: Token[]): Token[] {
  while (op(tokens[0], "(") && closing(tokens, 0) === tokens.length - 1) tokens = tokens.slice(1, -1);
  return tokens;
}

/** 낱말 사이의 빈칸과 주석을 빈칸 하나로 줄인 원문. 줄을 바꿔 적은 두 문자열은 줄바꿈이 있어야 하나로 이어진다 */
const raw = (tokens: Token[], text = (t: Token) => t.text) =>
  tokens
    .map((t, i) => {
      const p = tokens[i - 1];
      if (!p || p.at + p.text.length === t.at) return text(t);
      return (p.kind === "string" && t.kind === "string" ? "\n" : " ") + text(t);
    })
    .join("");

const ESCAPES: Record<string, string> = { b: "\b", n: "\n", r: "\r", t: "\t" };
const MYSQL_ESCAPES: Record<string, string> = { ...ESCAPES, 0: "\0", Z: "\x1a", "%": "\\%", _: "\\_" };

/** 문자열의 값. 비트열이나 글자 번호(\x41, U&'…')처럼 글이 아니거나 옮기기 어려우면 null이다 */
function stringOf(t: Token, source: SqlSource): string | null {
  const start = t.text.search(/['"$]/);
  const prefix = t.text.slice(0, start).toLowerCase();
  const body = t.text.slice(start);
  if (body[0] === "$") {
    const tag = body.indexOf("$", 1) + 1;
    return body.slice(tag, -tag);
  }
  if (prefix.endsWith("q")) return body.slice(2, -2);
  if (prefix !== "" && prefix !== "n" && prefix !== "e") return null;
  const quote = body[0];
  const text = body.slice(1, -1);
  if (source !== "mysql" && source !== "snowflake" && prefix !== "e") return text.split("''").join("'");
  if (source !== "mysql" && /\\[0-7xuU]/.test(text)) return null;
  const table = source === "mysql" ? MYSQL_ESCAPES : { ...ESCAPES, f: "\f" };
  return text.replace(quote === "'" ? /\\([\s\S])|''/g : /\\([\s\S])|""/g, (_, c?: string) => (c === undefined ? quote : (table[c] ?? c)));
}

/** 보통 문자열로 다시 적은 글 */
const quoteSql = (value: string, source: SqlSource) =>
  `'${(source === "mysql" || source === "snowflake" ? value.replace(/\\/g, "\\\\").replace(/\0/g, "\\0") : value).replace(/'/g, "''")}'`;

/** 부호가 붙은 숫자나 문자열·참거짓·NULL 하나면 그 값 */
function literalOf(tokens: Token[], source: SqlSource): Literal | undefined {
  const last = tokens[tokens.length - 1];
  if (last?.kind === "number" && tokens.length <= 2 && (tokens.length === 1 || op(tokens[0], "-") || op(tokens[0], "+"))) {
    const value = (op(tokens[0], "-") ? "-" : "") + last.text;
    return /^-?\d+(\.\d+)?$/.test(value) && !losesDigits(value) ? { type: "number", value } : undefined;
  }
  if (tokens.length !== 1) return undefined;
  if (is(last, "NULL", "TRUE", "FALSE")) return { type: "boolean", value: last.text.toLowerCase() };
  const value = last.kind === "string" ? stringOf(last, source) : null;
  return value === null || value.includes("\0") ? undefined : { type: "string", value };
}

/** CREATE·ALTER가 다루는 것과 그 이름의 자리. 앞에 붙는 OR REPLACE, DEFINER=… 등은 건너뛴다 */
function objectOf(tokens: Token[]) {
  let i = tokens.findIndex((t, at) => at > 0 && at < 20 && OBJECTS[upper(t)] !== undefined && !(is(t, "EVENT") && is(tokens[at + 1], "TRIGGER")));
  if (i === -1) return undefined;
  const kind = upper(tokens[i++]);
  while (is(tokens[i], "BODY", "CONCURRENTLY", "IF", "NOT", "EXISTS", "ONLY")) i++;
  return { kind, at: i };
}

/** @dbml/core에 맡길 문인가. 모르는 문은 맡겨서 지금처럼 문법 오류가 나게 한다 */
function forCore({ tokens }: Statement): boolean {
  const first = upper(tokens[0]);
  const kind = objectOf(tokens)?.kind;
  if (first === "CREATE") return kind === "TABLE" || (kind === "TYPE" && tokens.some((t) => is(t, "ENUM")));
  if (first === "ALTER") return kind === "TABLE" && tokens.some((t) => is(t, "PRIMARY", "UNIQUE", "FOREIGN"));
  if (first === "COMMENT") return is(tokens[2], "TABLE", "COLUMN");
  return !HARMLESS.test(first) && !RUNS.test(first);
}

/** @dbml/core에 넘길 글. 나머지 문은 줄바꿈만 남겨 오류의 줄 번호를 지킨다 */
function coreSql(sql: string, source: SqlSource): string {
  let out = "";
  let last = 0;
  for (const s of statements(sql, source)) {
    const hinted = /\/\*M?!\d*\s*$/.test(sql.slice(Math.max(0, s.from - 20), s.from)); // mysqldump가 뷰 자리에 잠시 만드는 표
    if (hinted || !forCore(s)) continue;
    out += sql.slice(last, s.from).replace(/[^\n]+/g, "");
    let text = sql.slice(s.from, s.to);
    s.tokens.forEach((t, i) => {
      // @dbml/core는 Oracle의 가상 컬럼(GENERATED ALWAYS AS (…) VIRTUAL)에서 멈춘다. 같은 길이의 빈칸으로 바꾼다
      if (source !== "oracle" || !is(t, "GENERATED") || !op(s.tokens[i + 3], "(")) return;
      const close = closing(s.tokens, i + 3);
      const end = s.tokens[is(s.tokens[close + 1], "VIRTUAL") ? close + 1 : close];
      const [a, b] = [t.at - s.from, end.at + end.text.length - s.from];
      text = text.slice(0, a) + text.slice(a, b).replace(/[^\n]/g, " ") + text.slice(b);
    });
    out += `${text};`;
    last = s.to;
  }
  return out;
}

/** 이름으로 찾는다. 따옴표 없이 적은 이름은 대소문자가 달라도 같은 것이다 */
function lookup<T>(entries: [string, T][]) {
  const exact = new Map(entries);
  const loose = new Map(entries.map(([name, value]) => [name.toLowerCase(), value]));
  return (name: string) => exact.get(name) ?? loose.get(name.toLowerCase());
}

/** DBML에 담을 수 없어, 그대로 두면 @dbml/core가 모델을 만들다 멈추는 외래키와 enum을 뺀다 */
function dropUnfit(json: RawSchema, source: SqlSource, note: (what: string, name: string) => void) {
  const key = (schema: string | null | undefined, name: string) => `${schema ?? "public"}.${name}`;
  const tableOf = lookup(json.tables.map((t) => [key(t.schemaName, t.name), t]));
  const seen = new Set<string>();
  json.refs = json.refs.filter((r) => {
    const [child, parent] = r.endpoints;
    const where = `${child.tableName}.${r.name ?? child.fieldNames?.join(", ")}`;
    for (const e of r.endpoints) {
      const t = tableOf(key(e.schemaName, e.tableName));
      if (!t) return note("이 SQL에 없는 테이블을 가리키는 외래키", `${where} (${parent.tableName})`);
      const fieldOf = lookup(t.fields.map((f) => [f.name, f.name]));
      Object.assign(e, { tableName: t.name, schemaName: t.schemaName, fieldNames: e.fieldNames?.map((name) => fieldOf(name) ?? name) });
    }
    const ends = r.endpoints.map((e) => JSON.stringify([e.schemaName, e.tableName, e.fieldNames]));
    if (ends[0] === ends[1] || seen.has(ends.sort().join())) return note("같은 컬럼에 겹친 외래키", where);
    seen.add(ends.join());
    return true;
  });
  json.enums = json.enums.filter((e) => {
    if (e.values.every((v) => v.name !== "")) return true;
    if (source !== "mysql") note("빈 값이 있는 enum", e.name); // MySQL의 enum('Y','')은 컬럼의 타입에 원문 그대로 남는다(setType)
  });
}

/** 길이를 뺀 타입 이름. pg_dump는 character(3) 컬럼의 기본값을 'KRW'::bpchar로 적는다 */
const typeKey = (tokens: Token[]) =>
  raw(tokens)
    .replace(/\([^)]*\)/g, "")
    .toLowerCase()
    .replace(/^bpchar$/, "character");

/** 1이 아닌 시작값과 증가폭 */
const oddSteps = (tokens: Token[]) =>
  (raw(tokens).match(/\b(START|INCREMENT)( WITH| BY)? -?\d+/gi) ?? []).filter((x) => !/ 1$/.test(x)).join(" ");

export function importSql(sql: string, source: SqlSource, { Parser, ModelExporter, CompilerDiagnostics }: typeof import("@dbml/core")): string {
  const lost = new Map<string, Set<string>>();
  const note = (what: string, name: string) => {
    if (!lost.has(what)) lost.set(what, new Set());
    lost.get(what)!.add(name.replace(/\s+/g, " "));
  };

  const readModel = () => {
    const json = Parser[READ[source]](coreSql(sql, source)) as unknown as RawSchema;
    dropUnfit(json, source, note);
    const build = Parser.parseJSONToDatabase as (json: unknown, options: object) => ReturnType<typeof Parser.parseJSONToDatabase>;
    return build(json, { overrideCardinality: true }).normalize(); // SQL을 읽을 때 Parser.parse가 주는 옵션이다. NOT NULL 외래키를 1로 읽는다
  };
  let model: ReturnType<typeof readModel>;
  try {
    model = readModel();
  } catch (e) {
    throw CompilerDiagnostics.create(e as never); // 줄 번호가 든 오류의 목록이다. exportErd.ts의 describeError가 읽는다
  }
  const m = model as unknown as NormalizedModel;
  let lastId = 0;
  const newId = () => --lastId; // @dbml/core의 번호는 1부터 센다

  // @dbml/core는 이름의 두 번 적은 따옴표를 하나로 바꾸지 않는다
  const close = source === "mysql" ? "`" : source === "mssql" ? "]" : '"';
  for (const map of [m.schemas, m.tables, m.fields, m.enums, m.indexes, m.checks, m.refs]) {
    for (const x of Object.values(map) as { name?: string | null }[]) x.name = x.name?.split(close + close).join(close);
  }
  // CHECK와 인덱스는 원문에서 다시 읽는다. UNIQUE 제약은 @dbml/core가 읽은 것을 쓰되, MySQL은 인덱스와 섞여 있어 함께 읽는다
  m.checks = {};
  for (const f of Object.values(m.fields)) f.checkIds = [];
  const all: Table[] = Object.values(m.tables).map((t) => {
    t.checkIds = [];
    if (source === "mysql") t.indexIds = t.indexIds!.filter((id) => m.indexes[id].pk);
    const schema = m.schemas[t.schemaId].name;
    const label = schema === "public" || schema === "dbo" ? t.name : `${schema}.${t.name}`;
    return { raw: t, schema, label, field: lookup(t.fieldIds.map((id) => [m.fields[id].name, m.fields[id]])) };
  });
  const bySchema = lookup(all.map((t) => [`${t.schema}.${t.raw.name}`, t]));
  const byName = lookup(all.map((t) => [t.raw.name, t]));
  /** 스키마를 적지 않은 표는 @dbml/core가 public에 둔다 */
  const tableOf = ({ schema = "public", name }: { schema?: string; name: string }) =>
    bySchema(`${schema}.${name}`) ?? (schema === "public" ? byName(name) : schema === "dbo" ? bySchema(`public.${name}`) : undefined);

  const types = new Map<Field, Token[]>(); // 원문에 적은 타입
  const sequences = new Map<string, string>(); // 시퀀스 이름 → 1이 아닌 시작값과 증가폭
  const nextvals = new Map<string, { where: string; f: Field }[]>(); // 시퀀스 이름 → 기본값으로 쓰는 컬럼
  const data = new Map<Table, { fields: Field[]; rows: string[][] }>();
  const views = new Set<string>();
  const unread = new Set<string>();
  const made = new Set<Table>();

  /** @dbml/core가 이 식을 읽을 수 있나. MySQL의 예약어 이름은 백틱을 떼면 읽지 못한다 */
  const readable = (text: string) => {
    try {
      new Parser().parse(`CREATE TABLE t (c int, CHECK (${text}));`, source);
      return true;
    } catch {
      return false;
    }
  };
  /** 백틱 식에 넣을 글. DBML의 식에는 백틱을 적을 방법이 없어 MySQL은 이름의 백틱을 뗀다. 뗄 수 없으면 null이다 */
  const expression = (tokens: Token[]): string | null => {
    const bare: string[] = [];
    const text = raw(unparen(tokens), (t) => {
      if (t.kind === "name" && t.text[0] === "`") return bare[bare.push(nameOf(t)) - 1];
      // 내보낼 때 $$…$$, q'[…]', \'가 든 식은 막는다(migrate/fragments.ts). 보통 문자열로 적는다
      const value = t.kind === "string" && /^([$e]|n?q')|\\'/i.test(t.text) ? stringOf(t, source) : null;
      return value === null ? t.text : quoteSql(value, source);
    });
    if (text.includes("`") || !bare.every((name) => SIMPLE_NAME.test(name) && !MYSQL_RESERVED.test(name))) return null;
    return bare.length === 0 || readable(text) ? text : null;
  };

  const setDefault = (where: string, f: Field, tokens: Token[]) => {
    const e = unparen(tokens);
    const sequence = source === "postgres" && is(e[0], "NEXTVAL") && e[2]?.kind === "string" ? stringOf(e[2], source) : null;
    if (sequence) {
      const name = /("(?:[^"]|"")*"|[^."]+)$/.exec(sequence)?.[1].replace(/^"|"$/g, "") ?? sequence;
      nextvals.set(name, [...(nextvals.get(name) ?? []), { where, f }]);
    }
    let value = literalOf(e, source);
    // pg_dump는 'x'::character varying처럼 적는다. 컬럼과 같은 타입이면 값만 남긴다
    const cast = find(e, 0, (t) => op(t, "::"));
    const sameType = (a: Token[], b: Token[]) => typeKey(a) === typeKey(b);
    if (!value && cast > 0 && sameType(e.slice(cast + 1), types.get(f) ?? [])) {
      value = literalOf(e.slice(0, cast), source);
      if (value?.type === "string" && isNumericType(typeKey(e.slice(cast + 1))) && /^-?\d+(\.\d+)?$/.test(value.value) && !losesDigits(value.value)) value.type = "number";
    }
    const text = value ? value.value : expression(e);
    if (text === null) return note("기본값", `${where} (${raw(e)})`);
    f.dbdefault = { type: value?.type ?? "expression", value: text };
  };

  const addCheck = (label: string, ids: { column?: number[]; table: number[] }, tokens: Token[], at: number) => {
    const end = closing(tokens, at + 1);
    const name = is(tokens[at - 2], "CONSTRAINT") ? nameOf(tokens[at - 1]) : undefined;
    const text = expression(tokens.slice(at + 2, end));
    if (text === null) return note("CHECK", `${label} (${raw(tokens.slice(at + 1, end + 1))})`);
    const id = newId();
    m.checks[id] = { name, expression: text };
    (ids.column && !name ? ids.column : ids.table).push(id); // DBML의 컬럼 CHECK에는 이름을 적을 수 없다
  };

  /** @dbml/core가 타입에서 버린 것을 원문에서 되살린다 */
  const setType = (f: Field, tokens: Token[]) => {
    types.set(f, tokens);
    if (f.enumId) return;
    const { type } = f;
    if (type.schemaName && type.type_name.startsWith(`${type.schemaName}.`)) type.type_name = type.type_name.slice(type.schemaName.length + 1); // 내보낼 때 스키마를 한 번 더 붙인다
    const text = raw(tokens);
    const zoned = /^(time|timestamp) ?(\(\d+\))? with time zone$/i.exec(text);
    const squeeze = (x: string) => x.replace(/\s+/g, "").toLowerCase();
    if (source === "postgres" && zoned) type.type_name = `${zoned[1].toLowerCase()}tz${zoned[2] ?? ""}`;
    else if (/^enum ?\(|\b(unsigned|zerofill|with (local )?time zone)\b/i.test(text) || (/\s/.test(text) && squeeze(text) === squeeze(type.type_name))) type.type_name = text;
  };

  const charset = (where: string, text: string) => {
    if (!USUAL_CHARSET.test(text)) note("문자 집합·정렬 규칙", `${where} (${text})`);
  };

  const column = (t: Table, f: Field, def: Token[]) => {
    const where = `${t.label}.${f.name}`;
    const ends = (x: Token, i: number) => CLAUSE.test(upper(x)) || (is(x, "CHARACTER") && is(def[i + 1], "SET"));
    const clause = (from: number) => {
      const i = find(def, from, ends);
      return i === -1 ? def.length : i;
    };
    const first = clause(0);
    if (first > 0) setType(f, def.slice(0, first));
    for (const i of outside(def, first)) {
      const [x, next] = [def[i], def[i + 1]];
      if (is(x, "NOT") && is(next, "NULL")) f.not_null = true;
      else if (is(x, "CHECK")) addCheck(where, { column: f.checkIds, table: t.raw.checkIds! }, def, i);
      else if (is(x, "AUTO_INCREMENT", "AUTOINCREMENT")) f.increment = true;
      else if (is(x, "DEFAULT") && !is(def[i - 1], "BY")) {
        const from = is(next, "ON") ? i + 3 : i + 1; // Oracle의 DEFAULT ON NULL
        setDefault(where, f, def.slice(from, clause(from + 1)));
      } else if (is(x, "IDENTITY")) {
        const step = op(next, "(") ? raw(def.slice(i + 2, closing(def, i + 1))).replace(/\s/g, "") : "1,1";
        if (source !== "mssql") f.increment = true;
        else if (step === "1,1") {
          // 다른 시작값과 증가폭은 @dbml/core처럼 타입에 적어 둔다. DBML의 increment에는 적을 곳이 없다
          f.increment = true;
          f.type.type_name = f.type.type_name.replace(/ IDENTITY\b.*$/i, "");
        }
      } else if (is(x, "AS") && op(next, "(")) {
        const end = closing(def, i + 1);
        if (source === "mssql") f.type.type_name = raw(def.slice(i, is(def[end + 1], "PERSISTED") ? end + 2 : end + 1));
        else note("생성 컬럼의 식", `${where} ${raw(def.slice(i + 1, end + 1))}`);
      } else if (is(x, "COLLATE", "CHARSET") || (is(x, "CHARACTER") && is(next, "SET"))) {
        charset(where, raw(def.slice(i, clause(i + (is(x, "CHARACTER") ? 2 : 1)))));
      } else if (is(x, "ON") && is(next, "UPDATE") && !is(def[i + 2], "CASCADE", "SET", "NO", "RESTRICT")) note("ON UPDATE CURRENT_TIMESTAMP", where);
    }
    if (def.some((x) => is(x, "IDENTITY", "AUTOINCREMENT")) && f.increment && oddSteps(def)) note("자동 증가의 시작값·증가폭", `${where} (${oddSteps(def)})`);
    references([f], def, where);
  };

  /** 외래키에서 @dbml/core가 버리는 것 */
  const references = (fields: Field[], tokens: Token[], where: string) => {
    const at = tokens.findIndex((x) => is(x, "REFERENCES"));
    if (at === -1) return;
    if (tokens.some((x, i) => is(x, "INITIALLY") && is(tokens[i + 1], "DEFERRED"))) note("늦게 검사하는 외래키(INITIALLY DEFERRED)", where);
    const on = tokens.findIndex((x, i) => is(x, "ON") && is(tokens[i + 1], "DELETE"));
    if (source !== "oracle" || on === -1) return;
    const parent = tableOf(qualified(tokens, at + 1));
    for (const r of Object.values(m.refs)) {
      const ends = r.endpointIds.map((id) => m.endpoints[id].fieldIds.map((x) => m.fields[x]));
      const child = ends.findIndex((x) => x.length === fields.length && x.every((f, i) => f === fields[i]));
      if (child !== -1 && ends[1 - child][0].tableId === parent?.raw.id) r.onDelete = is(tokens[on + 2], "CASCADE") ? "cascade" : "set null";
    }
  };

  /** tokens는 컬럼 목록의 여는 괄호부터 문의 끝까지다 */
  const addIndex = (t: Table, name: string, unique: boolean, type: string | undefined, tokens: Token[]) => {
    const end = closing(tokens, 0);
    const where = `${t.label}.${name || raw(tokens.slice(0, end + 1))}`;
    const columns: { type: string; value: string; sortOrder?: string }[] = [];
    for (const item of split(tokens.slice(1, end))) {
      const f = t.field(nameOf(item[0]));
      const prefix = source === "mysql" && op(item[1], "(") && item[2]?.kind === "number"; // KEY (bio(20))
      const plain = f && (prefix || !item[1] || item[1].kind === "word");
      const last = item[item.length - 1];
      // PostgreSQL의 식은 괄호로 끝나고 그 뒤에 연산자 클래스가 온다
      const stop = plain ? 1 : source === "postgres" ? closing(item, item.findIndex((x) => op(x, "("))) + 1 : item.length - (is(last, "ASC", "DESC") ? 1 : 0);
      const value = plain ? f.name : expression(item.slice(0, stop));
      // MySQL의 TEXT·BLOB 인덱스에는 길이가 있어야 한다. 길이를 빼면 내보낸 SQL이 실패한다
      if (value === null || (prefix && /text|blob/i.test(f?.type.type_name ?? ""))) return note("인덱스", `${where} (${raw(tokens.slice(1, end))})`);
      const rest = item.slice(stop);
      if (rest.some((x) => !is(x, "ASC", "DESC"))) note("인덱스의 세부 설정", `${where} (${raw(item)})`);
      columns.push({ type: plain ? "column" : "expression", value, sortOrder: rest.some((x) => is(x, "DESC")) ? "desc" : undefined });
    }
    const id = newId();
    const columnIds = columns.map((c) => {
      const columnId = newId();
      m.indexColumns[columnId] = c;
      return columnId;
    });
    m.indexes[id] = { name, unique, type, columnIds };
    t.raw.indexIds!.push(id);
    indexOptions(where, unique, tokens.slice(end + 1));
  };

  const indexOptions = (where: string, unique: boolean, rest: Token[]) => {
    const include = rest.findIndex((x) => is(x, "INCLUDE"));
    if (include !== -1) note("인덱스의 세부 설정", `${where} (${raw(rest.slice(include, closing(rest, include + 1) + 1))})`);
    if (rest.some((x) => is(x, "NULLS"))) note("인덱스의 세부 설정", `${where} (NULLS NOT DISTINCT)`);
    const from = find(rest, 0, (x) => is(x, "WHERE"));
    if (from === -1) return;
    const to = find(rest, from, (x) => is(x, "WITH")); // T-SQL은 조건 뒤에 WITH (…)가 온다
    note(unique ? "부분 유니크 인덱스의 조건" : "부분 인덱스의 조건", `${where} (${raw(rest.slice(from, to === -1 ? undefined : to))})`);
  };

  const createIndex = (tokens: Token[], at: number) => {
    const on = find(tokens, at, (x) => is(x, "ON"));
    const id = qualified(tokens, is(tokens[on + 1], "ONLY") ? on + 2 : on + 1);
    const t = tableOf(id);
    const name = at < on ? qualified(tokens, at).name : "";
    const kind = tokens.slice(1, at).find((x) => is(x, "FULLTEXT", "SPATIAL", "BITMAP", "COLUMNSTORE"));
    const open = find(tokens, id.next, (x) => op(x, "("));
    if (!t || kind || open === -1) return note(kind ? `${upper(kind)} 인덱스` : "인덱스", `${t?.label ?? id.name}.${name}`);
    if (name && t.raw.indexIds!.some((x) => m.indexes[x].name === name)) return; // Oracle은 기본키와 유니크 제약의 인덱스를 따로 한 번 더 적는다
    const type = is(tokens[id.next], "USING") ? tokens[id.next + 1].text.toLowerCase() : undefined;
    addIndex(t, name, is(tokens[1], "UNIQUE"), type, tokens.slice(open));
  };

  /** 표의 제약이나 MySQL의 KEY. 첫 낱말이 그런 것이 아니면 false다 */
  const constraint = (t: Table, item: Token[]): boolean => {
    let i = is(item[0], "CONSTRAINT") ? 1 : 0;
    const name = i === 1 && !is(item[1], "PRIMARY", "UNIQUE", "FOREIGN", "CHECK") ? nameOf(item[i++]) : "";
    const kind = upper(item[i]);
    const open = find(item, i, (x) => op(x, "("));
    const where = `${t.label}.${name || raw(item)}`;
    if (source === "mysql" && /^(UNIQUE|KEY|INDEX|FULLTEXT|SPATIAL)$/.test(kind)) {
      let at = i + 1;
      while (is(item[at], "KEY", "INDEX")) at++;
      const own = at < open && !is(item[at], "USING") ? nameOf(item[at]) : name;
      if (kind === "FULLTEXT" || kind === "SPATIAL") note(`${kind} 인덱스`, `${t.label}.${own || raw(item.slice(open))}`);
      else addIndex(t, own, kind === "UNIQUE", undefined, item.slice(open));
      return true;
    }
    if (kind === "CHECK") addCheck(t.label, { table: t.raw.checkIds! }, item, i);
    else if (kind === "EXCLUDE" && open !== -1) note("EXCLUDE 제약", where);
    else if (kind === "LIKE") note("LIKE로 가져온 컬럼", `${t.label} (${raw(item)})`);
    else if (kind === "DEFAULT") {
      const to = find(item, i, (x) => is(x, "FOR")); // T-SQL: DEFAULT (값) FOR 컬럼
      const f = t.field(nameOf(item[to + 1]));
      if (f) setDefault(`${t.label}.${f.name}`, f, item.slice(i + 1, to));
    } else if (kind === "FOREIGN") {
      const fields = split(item.slice(open + 1, closing(item, open))).map((x) => t.field(nameOf(x[0]))!);
      references(fields, item, where);
    } else if (kind === "PRIMARY" || kind === "UNIQUE") {
      indexOptions(where, true, item.slice(closing(item, open) + 1));
      if (source === "postgres" && kind === "PRIMARY" && name && name !== `${t.raw.name}_pkey`) note("기본키 이름", where);
    } else return false;
    return true;
  };

  const createTable = (tokens: Token[], at: number) => {
    const id = qualified(tokens, at);
    const t = tableOf(id);
    if (is(tokens[id.next], "PARTITION")) return note("파티션", `${id.name} (${raw(tokens.slice(id.next))})`);
    if (!t || t.raw.fieldIds.length === 0) return void unread.add(id.name);
    made.add(t);
    const listed = op(tokens[id.next], "(");
    const end = listed ? closing(tokens, id.next) : id.next - 1;
    for (const item of listed ? split(tokens.slice(id.next + 1, end)) : []) {
      const f = t.field(nameOf(item[0]));
      if (constraint(t, item)) continue;
      if (f) column(t, f, item.slice(1));
      else note("그 밖의 테이블 정의", `${t.label} (${raw(item)})`);
    }
    const rest = tokens.slice(end + 1);
    const from = rest.findIndex((x) => is(x, "PARTITION", "INHERITS"));
    if (from !== -1) note(is(rest[from], "INHERITS") ? "상속(INHERITS)" : "파티션", `${t.label} (${raw(rest.slice(from))})`);
    if (source === "mysql") for (const x of raw(rest).match(/\b(CHARSET|CHARACTER SET|COLLATE) ?=? ?\w+/gi) ?? []) charset(t.label, x);
  };

  const alterTable = (tokens: Token[], at: number) => {
    const id = qualified(tokens, at);
    const t = tableOf(id);
    if (!t) return;
    let verb = "";
    for (let item of split(tokens.slice(id.next))) {
      if (is(item[0], "WITH")) item = item.slice(2); // T-SQL의 WITH CHECK ADD
      if (is(item[0], "ADD", "ALTER", "MODIFY", "CHANGE", "DROP", "RENAME", "ATTACH", "INHERIT")) verb = upper(item[0]);
      else if (verb === "" || HARMLESS_ALTER.test(upper(item[0]))) {
        if (is(item[0], "ENABLE", "FORCE") && is(item[1], "ROW")) note("행 보안 정책(RLS)", t.label);
        else if (!HARMLESS_ALTER.test(upper(item[0]))) note("ALTER TABLE로 바꾼 것", `${t.label} ${raw(item)}`);
        continue;
      } else item = [item[0], ...item]; // ADD a int, b int처럼 동작을 한 번만 적었다
      let body = item.slice(1);
      if (is(body[0], "COLUMN")) body = body.slice(1);
      const parts = op(body[0], "(") ? split(unparen(body)) : [body]; // Oracle의 MODIFY ("A" …, "B" …)
      for (const part of parts) if (!change(t, verb, part)) note(verb === "ATTACH" ? "파티션" : verb === "INHERIT" ? "상속(INHERITS)" : "ALTER TABLE로 바꾼 것", `${t.label} ${raw(item)}`);
    }
  };

  /** ALTER TABLE의 동작 하나. 문서에 옮겼거나 옮길 것이 없으면 true다 */
  const change = (t: Table, verb: string, part: Token[]): boolean => {
    if (verb === "ADD") return constraint(t, part);
    const f = t.field(nameOf(part[0]));
    if (!f) return false;
    const def = part.slice(1);
    if (verb === "MODIFY") {
      const before = types.get(f);
      const same = CLAUSE.test(upper(def[0])) || !before || typeKey(def.slice(0, find(def, 0, (x) => CLAUSE.test(upper(x))) >>> 0)) === typeKey(before);
      if (same) column(t, f, def);
      return same;
    }
    if (verb !== "ALTER") return false;
    if (is(def[0], "SET") && is(def[1], "DEFAULT")) setDefault(`${t.label}.${f.name}`, f, def.slice(2));
    else if (is(def[0], "SET") && is(def[1], "NOT")) f.not_null = true;
    else if (is(def[0], "ADD") && is(def[1], "GENERATED")) column(t, f, def.slice(1));
    else return is(def[0], "SET") && (is(def[1], "STATISTICS", "STORAGE", "COMPRESSION") || op(def[1], "("));
    return true;
  };

  /** SQL Server가 확장 속성에 적는 설명. @dbml/core는 N'…'과 SSMS가 쓰는 이름을 읽지 못한다 */
  const describe = (tokens: Token[]) => {
    const order = ["name", "value", "level0type", "level0name", "level1type", "level1name", "level2type", "level2name"];
    const args: Record<string, string> = {};
    split(tokens).forEach((arg, i) => {
      const last = arg[arg.length - 1];
      const key = op(arg[1], "=") ? arg[0].text.slice(1).toLowerCase() : order[i];
      args[key] = (last.kind === "string" ? stringOf(last, source) : null) ?? nameOf(last);
    });
    const t = /description$/i.test(args.name) ? tableOf({ schema: args.level0name, name: args.level1name ?? "" }) : undefined;
    const owner = /^column$/i.test(args.level2type ?? "") ? t?.field(args.level2name) : args.level2type ? undefined : t?.raw;
    if (owner) owner.note = args.value;
    return Boolean(owner);
  };

  /** DBML 문자열로 적어도 내보낼 때 값이 그대로인가. @dbml/core는 아는 타입의 값을 바꿔 적는다(24:00:00은 00:00:00으로, bit는 참거짓으로, enum의 ''은 NULL로) */
  const keepsString = (f: Field, value: string) => {
    const type = f.type.type_name.replace(/\([^)]*\)/g, "");
    if (isDateTimeType(type)) return source !== "oracle" && USUAL_DATE.test(value);
    const kind = getRecordValueType(type, Boolean(f.enumId));
    return f.enumId ? value !== "" : kind === "string" || (value !== "" && source === "postgres" && kind === type && !type.includes("["));
  };
  const cell = (f: Field, tokens: Token[]): string | null => {
    const value = literalOf(unparen(tokens), source);
    if (value && value.type !== "string") return value.value;
    const text = value && keepsString(f, value.value) ? null : expression(tokens);
    if (text !== null && tokens.some((x) => is(x, "ARRAY"))) return `\`(${text})\``; // 괄호 밖에 쉼표가 있는 값은 내보내지 못한다(migrate/fragments.ts)
    return text !== null ? `\`${text}\`` : value ? `'${escapeString(value.value, { quote: "'" })}'` : null;
  };

  const insert = (tokens: Token[]) => {
    const all = is(tokens[1], "ALL", "FIRST"); // Oracle의 INSERT ALL INTO … VALUES (…) INTO …
    let i = all ? 2 : 1;
    do {
      while (is(tokens[i], "DELAYED", "HIGH_PRIORITY", "IGNORE", "INTO", "LOW_PRIORITY", "ONLY", "OVERWRITE", "TABLE")) i++;
      const id = qualified(tokens, i);
      const t = tableOf(id);
      i = id.next;
      let names: string[] | undefined;
      if (op(tokens[i], "(")) {
        const end = closing(tokens, i);
        names = split(tokens.slice(i + 1, end)).map((x) => nameOf(x[0]));
        i = end + 1;
      }
      i = find(tokens, i, (x, at) => is(x, "VALUES", "VALUE") && op(tokens[at + 1], "(")) + 1;
      const fields = names ? names.map((name) => t?.field(name)) : (t?.raw.fieldIds.map((x) => m.fields[x]) ?? []);
      if (!t || i === 0 || !fields.every((f): f is Field => f !== undefined)) return note("INSERT 데이터", t?.label ?? id.name);
      if (!data.has(t)) data.set(t, { fields: [], rows: [] });
      const { fields: known, rows } = data.get(t)!;
      for (const f of fields) if (!known.includes(f)) known.push(f);
      const places = fields.map((f) => known.indexOf(f));
      for (; op(tokens[i], "("); i += op(tokens[i], ",") ? 1 : 0) {
        const end = closing(tokens, i);
        const cells = split(tokens.slice(i + 1, end));
        i = end + 1;
        const row: string[] = [];
        const written = cells.length === fields.length && cells.length > 0 && cells.every((x, at) => (row[places[at]] = cell(fields[at], x) ?? "") !== "");
        if (written) rows.push(row);
        else note("INSERT 데이터", `${t.label} (${raw(cells.flat())})`);
      }
    } while (all && is(tokens[i], "INTO"));
  };

  const read = ({ tokens, to }: Statement) => {
    const first = upper(tokens[0]);
    if (first === "INSERT" || first === "REPLACE") return insert(tokens);
    if (first === "COPY") {
      const empty = /^;\s*\\\./.test(sql.slice(to, to + 9)); // pg_dump는 빈 표에도 COPY를 적는다
      return empty ? undefined : note("COPY 데이터(pg_dump --inserts로 뽑으면 들어옵니다)", tableOf(qualified(tokens, 1))?.label ?? raw(tokens));
    }
    if (/^EXEC(UTE)?$/.test(first)) {
      const id = qualified(tokens, 1);
      if (/^sp_addextendedproperty$/i.test(id.name) && describe(tokens.slice(id.next))) return;
    }
    if (RUNS.test(first)) return note(/^(DELETE|MERGE|TRUNCATE|UPDATE)$/.test(first) ? "데이터를 고치는 문" : "실행하는 문(EXEC·CALL·DO)", raw(tokens.slice(0, 4)));
    const object = objectOf(tokens);
    if (first === "DROP" && object?.kind === "TABLE") {
      for (const x of split(tokens.slice(object.at))) if (made.has(tableOf(qualified(x, 0))!)) note("만든 뒤 지운 테이블(DROP)", tableOf(qualified(x, 0))!.label);
    }
    if (first !== "CREATE" && first !== "ALTER") return;
    const name = object ? qualified(tokens, object.at).name : "";
    if (first === "ALTER") {
      if (object?.kind === "TABLE") alterTable(tokens, object.at);
      else if (object?.kind === "TYPE" && tokens.some((x) => is(x, "ADD", "RENAME"))) note("ALTER TYPE으로 바꾼 것", raw(tokens.slice(2)));
      return;
    }
    if (!object) return note("그 밖의 CREATE 문", raw(tokens.slice(1, 5)));
    if (object.kind === "TABLE") createTable(tokens, object.at);
    else if (object.kind === "INDEX") createIndex(tokens, object.at);
    else if (object.kind === "SEQUENCE") sequences.set(name, oddSteps(tokens));
    else if (object.kind === "TYPE" && tokens.some((x) => is(x, "ENUM"))) return;
    else if (OBJECTS[object.kind]) note(OBJECTS[object.kind], name);
    if (object.kind === "VIEW") views.add(name);
  };
  for (const s of statements(sql, source)) read(s);

  // 컬럼 하나만 쓰는 시퀀스는 그 컬럼의 자동 증가다
  for (const [name, [use, ...others]] of nextvals) {
    if (others.length > 0 || !/int|serial/i.test(use.f.type.type_name)) continue;
    use.f.increment = true;
    delete use.f.dbdefault;
    const steps = sequences.get(name);
    if (steps) note("자동 증가의 시작값·증가폭", `${use.where} (${steps})`);
    sequences.delete(name);
  }
  for (const name of sequences.keys()) note("시퀀스", name);
  for (const name of unread) if (!views.has(name)) note("읽지 못한 테이블", name); // mysqldump는 뷰와 같은 이름의 표를 먼저 만들었다 지운다

  // @dbml/core는 이름을 이스케이프하지 않고 따옴표로 감싸기만 하며, 인덱스의 컬럼과 enum 이름은 감싸지도 않는다
  const escaped = (name: string) => escapeString(name, { quote: '"' });
  const quoted = (name: string) => `"${escaped(name)}"`;
  const records = [...data].map(([t, { fields, rows }]) => {
    const lines = rows.map((row) => `  ${fields.map((_, i) => row[i] ?? "`DEFAULT`").join(", ")}\n`);
    return `Records ${t.schema === "public" ? "" : `${quoted(t.schema)}.`}${quoted(t.raw.name)}(${fields.map((f) => quoted(f.name)).join(", ")}) {\n${lines.join("")}}\n`;
  });
  for (const f of Object.values(m.fields)) {
    const { enumId, type, dbdefault } = f;
    // @dbml/core는 줄바꿈이 든 문자열을 '''…'''로 적는데, 그러면 앞뒤 빈 줄과 들여쓰기가 달라진다. 값을 그대로 적는 number로 넘긴다
    if (dbdefault?.type === "string" && /[\r\n]/.test(String(dbdefault.value))) f.dbdefault = { type: "number", value: `'${escapeString(String(dbdefault.value), { quote: "'" })}'` };
    const simple = /^[\p{L}_][\p{L}\p{N}_.]*(\([\w, ]*\))?$/u;
    const inType = (text: string, plain: boolean) => (plain ? text : /[\s[\]]/.test(text) ? escaped(text) : quoted(text)); // 빈칸과 []가 있으면 @dbml/core가 감싼다
    type.type_name = enumId ? inType(m.enums[enumId].name, isValidIdentifier(m.enums[enumId].name)) : inType(type.type_name, simple.test(type.type_name));
    if (type.schemaName && !isValidIdentifier(type.schemaName)) type.schemaName = /\s/.test(type.schemaName) ? escaped(type.schemaName) : quoted(type.schemaName);
  }
  for (const c of Object.values(m.indexColumns)) if (c.type !== "expression" && !isValidIdentifier(c.value)) c.value = quoted(c.value);
  for (const c of Object.values(m.checks)) c.name = c.name && escapeString(c.name, { quote: "'" });
  for (const map of [m.schemas, m.tables, m.fields, m.enums, m.enumValues, m.indexes, m.refs]) {
    for (const x of Object.values(map) as { name?: string | null }[]) x.name = x.name && escaped(x.name);
  }

  const schema = ModelExporter.export(model, "dbml", { includeRecords: false });
  if (!schema.trim()) throw new Error("가져올 테이블이 없습니다");
  const dbml = [...header(lost), schema, ...records].join("\n");
  const check = parseDbml(dbml);
  if (check.ok) return dbml;
  const [{ from, message }] = check.diagnostics;
  throw new Error(`이 부분을 DBML로 옮기지 못해 문서를 만들지 않았습니다. SQL에서 빼고 다시 가져와 주세요: ${dbml.split("\n")[from.line - 1].trim().slice(0, 100)} (${message})`);
}

/** 문서 첫머리의 주석. 첫 줄은 화면 알림으로도 쓴다(App.tsx) */
function header(lost: Map<string, Set<string>>): string[] {
  if (lost.size === 0) return [];
  const short = (name: string) => (name.length > 200 ? `${name.slice(0, 200)}…` : name);
  const list = (names: string[]) => names.slice(0, 20).map(short).join(", ") + (names.length > 20 ? ` 외 ${names.length - 20}개` : "");
  return [
    `// 가져왔지만 다음은 DBML에 담지 못했습니다: ${[...lost].map(([what, names]) => `${what} ${names.size}개`).join(", ")}. 원본 SQL과 견줘 보세요.`,
    ...[...lost].map(([what, names]) => `// - ${what}: ${list([...names])}`),
    "",
  ];
}
