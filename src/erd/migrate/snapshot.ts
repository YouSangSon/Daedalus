// 마이그레이션 비교용 스냅숏 (DESIGN 26.4). @dbml/core의 정규화 모델에서 DB에 남는 것만 뽑는다.
// 같은 제약을 다르게 적은 것은 한 모양으로 맞춘다: 컬럼 unique와 인덱스 unique, 컬럼 pk와 indexes의 [pk].
// 이 폴더의 import는 `.ts`까지 쓴다. scripts/migration-check.mjs가 Node로 바로 불러오기 때문이다.
import { parseCardinality } from "@dbml/parse";

// @dbml/core의 NormalizedModel 타입은 이 프로젝트에서 any로 풀린다. 쓰는 필드만 적는다
type IdMap<T> = Record<number, T>;
export interface NormalizedModel {
  database: IdMap<{ hasDefaultSchema: boolean; schemaIds: number[] }>;
  schemas: IdMap<{ name: string }>;
  tables: IdMap<{ id: number; name: string; note: string | null; fieldIds: number[]; indexIds?: number[]; checkIds?: number[]; schemaId: number }>;
  fields: IdMap<{
    name: string;
    type: { schemaName: string | null; type_name: string };
    unique?: boolean;
    pk?: boolean;
    not_null?: boolean;
    note: string | null;
    dbdefault?: { type: string; value: number | string | null };
    increment?: boolean;
    tableId: number;
    enumId?: number | null;
    checkIds: number[];
  }>;
  enums: IdMap<{ id: number; name: string; valueIds: number[]; schemaId: number }>;
  enumValues: IdMap<{ name: string }>;
  indexes: IdMap<{ name?: string | null; unique?: boolean; pk?: boolean; type?: string | null; columnIds: number[] }>;
  indexColumns: IdMap<{ type: string; value: string; sortOrder?: string }>;
  checks: IdMap<{ name?: string | null; expression: string }>;
  refs: IdMap<{ name?: string | null; onDelete?: string | null; onUpdate?: string | null; endpointIds: number[] }>;
  endpoints: IdMap<{ relation: string; fieldNames: string[]; fieldIds: number[] }>;
}

/** 인덱스 종류는 USING 뒤에 따옴표 없이 쓴다. 파서가 "btree; …" 같은 문자열도 통과시키므로 낱말만 받는다 */
export function assertIndexType(type: string | null | undefined) {
  if (type && !/^\w+$/.test(type)) throw new Error(`인덱스 종류 ${JSON.stringify(type)}는 쓸 수 없습니다`);
}

export interface TableId {
  schema: string;
  name: string;
}
export const tableKey = (t: TableId) => `${t.schema}.${t.name}`;

export interface EnumSnap {
  schema: string;
  name: string;
  values: string[];
}
export interface ColumnSnap {
  name: string;
  type: string; // DBML에 적은 그대로(예: varchar(100)). enum 컬럼은 enum 이름
  typeSchema?: string;
  enum?: EnumSnap; // 값까지 담아 방언이 혼자 컬럼 정의를 쓸 수 있게 한다(MySQL ENUM, SQL Server·Oracle CHECK)
  notNull: boolean; // 실제로 NULL을 막는지. 기본키·자동 증가 컬럼은 DB가 NOT NULL로 만든다
  default?: { type: "number" | "string" | "boolean" | "expression"; value: string };
  increment: boolean;
  note?: string;
}
export interface IndexColumn {
  value: string;
  expression: boolean;
  desc: boolean;
}
export interface IndexSnap {
  name?: string;
  unique: boolean;
  columns: IndexColumn[];
  type?: string; // hash, btree 등
}
export interface CheckSnap {
  name?: string;
  expression: string;
}
export interface TableSnap {
  id: TableId;
  columns: ColumnSnap[];
  primaryKey?: string[];
  indexes: IndexSnap[]; // 유니크 포함, 기본키 제외
  checks: CheckSnap[];
  note?: string;
}
export interface ForeignKeySnap {
  name?: string;
  table: TableId;
  columns: string[];
  refTable: TableId;
  refColumns: string[];
  onDelete?: string;
  onUpdate?: string;
}
export interface SchemaSnap {
  printPublic: boolean; // 내보내기가 public 스키마 이름도 붙이는지(DBML에 public을 적었을 때)
  schemas: string[]; // 내보내기가 CREATE SCHEMA 하는 스키마
  tables: TableSnap[];
  enums: EnumSnap[];
  foreignKeys: ForeignKeySnap[];
  manyToMany: string[]; // 다대다 관계. 내보내기가 연결 표를 만들지만 마이그레이션은 다루지 않는다
}

/** 내보내기와 같은 기준으로 기본값이 있는지 본다. boolean의 null은 기본값이 없는 것이다. */
function defaultOf(d: { type: string; value: number | string | null } | undefined): ColumnSnap["default"] {
  if (!d) return undefined;
  if (d.type === "boolean" && (d.value === null || String(d.value).toLowerCase() === "null")) return undefined;
  return { type: d.type as NonNullable<ColumnSnap["default"]>["type"], value: String(d.value) };
}

export function snapshot(m: NormalizedModel): SchemaSnap {
  const db = Object.values(m.database)[0];
  const printPublic = db.hasDefaultSchema;
  const schemaName = (id: number) => m.schemas[id].name;
  const enumOf = (id: number): EnumSnap => {
    const e = m.enums[id];
    return { schema: schemaName(e.schemaId), name: e.name, values: e.valueIds.map((v) => m.enumValues[v].name) };
  };
  const tableIdOf = (id: number): TableId => ({ schema: schemaName(m.tables[id].schemaId), name: m.tables[id].name });

  const tables = Object.values(m.tables).map((t): TableSnap => {
    const fields = t.fieldIds.map((id) => m.fields[id]);
    const pkIndex = (t.indexIds ?? []).map((id) => m.indexes[id]).find((i) => i.pk);
    const primaryKey = pkIndex
      ? pkIndex.columnIds.map((id) => m.indexColumns[id].value)
      : fields.filter((f) => f.pk).map((f) => f.name);
    const columns = fields.map(
      (f): ColumnSnap => ({
        name: f.name,
        type: f.type.type_name,
        ...(f.type.schemaName && { typeSchema: f.type.schemaName }),
        ...(f.enumId !== null && f.enumId !== undefined && { enum: enumOf(f.enumId) }),
        notNull: Boolean(f.not_null || f.increment || primaryKey.includes(f.name)),
        ...(defaultOf(f.dbdefault) && { default: defaultOf(f.dbdefault) }),
        increment: Boolean(f.increment),
        ...(f.note && { note: f.note }),
      }),
    );
    const indexes: IndexSnap[] = [
      ...fields.filter((f) => f.unique).map((f) => ({ unique: true, columns: [{ value: f.name, expression: false, desc: false }] })),
      ...(t.indexIds ?? [])
        .map((id) => m.indexes[id])
        .filter((i) => {
          assertIndexType(i.type);
          return !i.pk;
        })
        .map((i) => ({
          ...(i.name && { name: i.name }),
          unique: Boolean(i.unique),
          columns: i.columnIds.map((id) => {
            const c = m.indexColumns[id];
            return { value: c.value, expression: c.type === "expression", desc: c.sortOrder === "desc" };
          }),
          ...(i.type && { type: i.type.toLowerCase() }),
        })),
    ];
    // 컬럼의 CHECK가 여럿이면 내보내기는 (a) AND (b) 하나로 묶고, 이름은 하나일 때만 쓴다
    const columnChecks = fields
      .filter((f) => f.checkIds.length > 0)
      .map((f): CheckSnap => {
        const checks = f.checkIds.map((id) => m.checks[id]);
        return checks.length === 1
          ? { ...(checks[0].name && { name: checks[0].name }), expression: checks[0].expression }
          : { expression: checks.map((c) => `(${c.expression})`).join(" AND ") };
      });
    const tableChecks = (t.checkIds ?? []).map((id) => m.checks[id]).map((c) => ({ ...(c.name && { name: c.name }), expression: c.expression }));
    return {
      id: tableIdOf(t.id),
      columns,
      ...(primaryKey.length > 0 && { primaryKey }),
      indexes,
      checks: [...columnChecks, ...tableChecks],
      ...(t.note && { note: t.note }),
    };
  });

  const foreignKeys: ForeignKeySnap[] = [];
  const manyToMany: string[] = [];
  for (const r of Object.values(m.refs)) {
    const ends = r.endpointIds.map((id) => m.endpoints[id]);
    const endText = (e: (typeof ends)[number]) => `${tableKey(tableIdOf(m.fields[e.fieldIds[0]].tableId))}(${e.fieldNames.join(", ")})`;
    // 내보내기와 같게 "하나" 쪽 첫 끝을 참조 대상으로 본다. 1:1이면 앞 끝이 대상이다
    const one = ends.findIndex((e) => parseCardinality(e.relation as never).max === 1);
    if (one === -1) {
      manyToMany.push(`${endText(ends[0])} <> ${endText(ends[1])}`);
      continue;
    }
    const target = ends[one];
    const source = ends[1 - one];
    const ref = r;
    foreignKeys.push({
      ...(ref.name && { name: ref.name }),
      table: tableIdOf(m.fields[source.fieldIds[0]].tableId),
      columns: source.fieldIds.map((id) => m.fields[id].name),
      refTable: tableIdOf(m.fields[target.fieldIds[0]].tableId),
      refColumns: target.fieldIds.map((id) => m.fields[id].name),
      ...(ref.onDelete && { onDelete: ref.onDelete.toLowerCase() }),
      ...(ref.onUpdate && { onUpdate: ref.onUpdate.toLowerCase() }),
    });
  }

  return {
    printPublic,
    schemas: db.schemaIds.map(schemaName).filter((s) => s !== "public" || printPublic),
    tables,
    enums: Object.values(m.enums).map((e) => enumOf(e.id)),
    foreignKeys,
    manyToMany,
  };
}
