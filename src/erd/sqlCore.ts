// SQL 가져오기·내보내기 (DESIGN 9). 앱은 sqlClient.ts를 거쳐 Worker에서, MCP 서버는 바로 부른다.
// @dbml/core는 SQL 방언 파서 때문에 15MB가 넘어(M2 측정) 처음 쓸 때 불러온다.
import type { NormalizedModel } from "@dbml/core";
import { describeError, type SqlDialect, type SqlSource } from "./exportErd.ts";
import { assertNoNul, cleanFragments, fragment } from "./migrate/fragments.ts";
import { assertIndexType, type NormalizedModel as SnapshotModel } from "./migrate/snapshot.ts";
import { inBlock } from "./migrate/sql/oracle.ts";
import { incrementType, pgType } from "./migrate/sql/postgres.ts";

const loadCore = () => import("@dbml/core");
type Core = Awaited<ReturnType<typeof loadCore>>;
// @dbml/core는 이름을 이스케이프하지 않고 따옴표로 감싸기만 한다. 이 문자가 이름에 있으면 이름이 끊겨 나머지가 SQL이 된다
const CLOSES_NAME: Record<SqlDialect, string> = { postgres: '"', mysql: "`", mssql: "]", oracle: '"' };

/** 내보내면 뜻이 바뀌거나 다른 문이 섞이는 이름·타입·식·인덱스 종류·예시 데이터(records)를 막는다. 타입과 식은 한 줄로 바꿔 놓는다 */
function prepare(m: NormalizedModel, dialect: SqlDialect, { isNumericType, isBinaryType, isEndpointManySide }: Core) {
  assertNoNul(m);
  const check = (name: string | null | undefined, char: string) => {
    if (name?.includes(char)) throw new Error(`이름 ${JSON.stringify(name)}에 ${char} 문자가 있어 이 방언으로 내보낼 수 없습니다`);
  };
  // enum 이름은 PostgreSQL만 쓴다
  for (const map of [m.schemas, m.tables, m.fields, m.indexes, m.checks, m.refs, ...(dialect === "postgres" ? [m.enums] : [])]) {
    for (const x of Object.values(map) as { name?: string | null }[]) check(x.name, CLOSES_NAME[dialect]);
  }
  if (dialect === "mssql") {
    // 인덱스의 컬럼은 [] 대신 ""로, 노트를 다는 표와 컬럼은 '' 안에도 쓴다
    for (const c of Object.values(m.indexColumns)) if (c.type !== "expression") check(c.value, '"');
    for (const t of Object.values(m.tables)) {
      const noted = t.fieldIds.map((id: number) => m.fields[id]).filter((f: { note?: string | null }) => f.note);
      if (t.note || noted.length > 0) [m.schemas[t.schemaId], t, ...noted].forEach((x) => check(x.name, "'"));
    }
  }
  for (const i of Object.values(m.indexes)) assertIndexType(i.type);
  cleanFragments(m as unknown as SnapshotModel, dialect);
  // 다대다의 연결 표에는 키의 타입이 그대로 들어간다. enum을 타입으로 만드는 방언은 PostgreSQL뿐이다
  if (dialect !== "postgres") {
    for (const r of Object.values(m.refs)) {
      const ends: SnapshotModel["endpoints"][number][] = r.endpointIds.map((id: number) => m.endpoints[id]);
      const key = ends.flatMap((e) => e.fieldIds).find((id) => m.fields[id].enumId);
      if (key && ends.every((e) => isEndpointManySide(e.relation as never))) throw new Error(`${m.fields[key].name} 컬럼이 enum이라 다대다 관계의 연결 표를 이 방언으로 만들 수 없습니다`);
    }
  }
  // @dbml/core는 숫자·이진 컬럼의 값을 따옴표 없이 쓴다
  for (const r of Object.values(m.records)) {
    if (r.example) continue; // 내보내지 않는다
    for (const cell of r.values.flat()) {
      const { value, type } = cell;
      if (type === "expression") cell.value = fragment(`${r.tableName}의 예시 데이터`, String(value), dialect, "type");
      if (value === null || type === "expression") continue;
      const ok = isNumericType(type)
        ? /^(true|false)$/i.test(String(value)) || (String(value).trim() !== "" && Number.isFinite(Number(value)))
        : !isBinaryType(type) || (dialect !== "oracle" && dialect !== "mssql") || /^[0-9a-f]*$/i.test(String(value));
      if (!ok) throw new Error(`${r.tableName}의 예시 데이터 ${JSON.stringify(value)}는 ${type} 값이 아니라서 내보낼 수 없습니다`);
    }
  }
}

/** @dbml/core는 타입을 길이까지 한 이름으로 감싼다("VARCHAR(255)"). 타입 자리에 표시를 넣어 내보낸 뒤 마이그레이션과 같은 표기(pgType)로 바꾼다 */
function postgresSql(m: NormalizedModel, { ModelExporter, isNumericType, isStringType, isDateTimeType, isBinaryType, isBooleanType }: Core): string {
  let mark = "\uFDD0"; // 유니코드 비문자. 문서에 있으면 더 길게 만들어 겹치지 않게 한다
  for (const text = JSON.stringify(m); text.includes(mark); ) mark += "\uFDD0";
  const types: string[] = [];
  const marked = (type: string) => `${mark}${types.push(type) - 1}${mark}`;
  const casts = (type: string) => ![isNumericType, isStringType, isDateTimeType, isBinaryType, isBooleanType].some((is) => is(type)) && type !== "expression";
  const typeOf = new Map<string, string>(); // 표 번호와 컬럼 이름 → 타입
  for (const f of Object.values(m.fields)) {
    const { type_name, schemaName } = f.type;
    const type = pgType(type_name, schemaName, Boolean(f.enumId));
    typeOf.set(`${f.tableId}.${f.name}`, type);
    f.type = { schemaName: null, type_name: f.increment ? incrementType(type_name) : marked(type) }; // 자동 증가는 타입 이름을 보고 IDENTITY·SERIAL을 고른다
  }
  for (const r of Object.values(m.records)) {
    for (const row of r.values as { type: string }[][]) row.forEach((v, i) => casts(v.type) && (v.type = marked(typeOf.get(`${r.tableId}.${r.columns[i]}`)!)));
  }
  return ModelExporter.export(m, "postgres").replace(new RegExp(`${mark}(\\d+)${mark}`, "g"), (_, i) => types[Number(i)]);
}

/**
 * SQL*Plus는 문자열 안의 줄도 명령으로 읽는다(migrate/sql/oracle.ts). DBML에서 온 줄바꿈을 유니코드 비문자로 바꿔 내보내면
 * 남은 ";\n"은 모두 문의 끝이다. 거기서 나눠, 줄바꿈이 든 문만 블록으로 감싼다.
 * shortcut: 한 문이 32767바이트를 넘으면 Oracle이 오류로 멈춘다(PL/SQL 문자열 한계). 여러 줄 예시 데이터를 많이 내보내게 되면 INSERT를 나눈다.
 */
function oracleSql(model: NormalizedModel, { ModelExporter }: Core): string {
  const marked = JSON.parse(JSON.stringify(model, (_, v) => (typeof v === "string" ? v.replace(/\n/g, "\uFDD0").replace(/\r/g, "\uFDD1") : v))) as NormalizedModel;
  const sql = ModelExporter.export(marked, "oracle")
    .split(/(?<=;\n)/)
    .map((s) => (/[\uFDD0\uFDD1]/.test(s) ? `${inBlock(s.trim().replace(/\uFDD0/g, "\n").replace(/\uFDD1/g, "\r"))}\n` : s))
    .join("");
  return sql.includes("&") ? `SET DEFINE OFF\n\n${sql}` : sql; // SQL*Plus는 문자열 안의 &에서도 값을 묻는다
}

export async function dbmlToSql(dbml: string, dialect: SqlDialect): Promise<string> {
  const core = await loadCore();
  try {
    const model = new core.Parser().parse(dbml, "dbmlv2").normalize();
    prepare(model, dialect, core);
    if (dialect === "postgres") return postgresSql(model, core);
    return dialect === "oracle" ? oracleSql(model, core) : core.ModelExporter.export(model, dialect);
  } catch (e) {
    throw new Error(describeError(e));
  }
}

export async function sqlToDbml(sql: string, source: SqlSource): Promise<string> {
  const { importer } = await loadCore();
  let dbml: string;
  try {
    dbml = importer.import(sql, source);
  } catch (e) {
    throw new Error(describeError(e));
  }
  if (!dbml.trim()) throw new Error("가져올 테이블이 없습니다");
  return dbml;
}
