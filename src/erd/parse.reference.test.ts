// parse.ts는 @dbml/core 대신 그 안의 컴파일러 @dbml/parse를 직접 쓴다(M2). @dbml/core가 컴파일 결과 위에서 하던 일을
// 빠뜨리지 않았는지, 같은 DBML을 두 쪽으로 읽어 화면에 쓰는 정보가 같은지 비교한다. TablePartial 누락이 이렇게 숨어 있었다.
import { Parser } from "@dbml/core";
import { describe, expect, it } from "vitest";
import { DEFAULT_SCHEMA, type ErdModel } from "./model";
import { parseDbml } from "./parse";

interface CoreIndex { pk?: boolean; unique?: boolean; columns: { type: string; value: string }[] }
interface CoreField { name: string; type: { type_name: string }; pk?: boolean; not_null?: boolean; unique?: boolean; increment?: boolean; note?: string | null }
interface CoreTable { name: string; headerColor?: string | null; note?: string | null; fields: CoreField[]; indexes: CoreIndex[] }
interface CoreEndpoint { schemaName: string | null; tableName: string; fieldNames: string[]; relation: string }
interface CoreRef { name?: string | null; color?: string | null; onDelete?: string | null; onUpdate?: string | null; note?: string | null; endpoints: CoreEndpoint[] }
interface CoreGroup { name: string; color?: string | null; note?: string | null; tables: { name: string; schema: { name: string } }[] }
interface CoreSchema { name: string; tables: CoreTable[]; refs: CoreRef[]; tableGroups: CoreGroup[] }
interface CoreNote { name: string; content: string; color?: string | null }

/** @dbml/core의 모델을 parse.ts와 같은 규칙으로 화면 모델 모양으로 옮긴다. id와 순서는 비교하지 않는다. */
function fromCore(text: string) {
  const db = new Parser().parse(text, "dbmlv2") as unknown as { schemas: CoreSchema[]; notes: CoreNote[] };
  const tables = db.schemas.flatMap((schema) =>
    schema.tables.map((table) => {
      const indexed = (want: "pk" | "unique") =>
        new Set(
          table.indexes
            .filter((index) => index[want] && (want === "pk" || index.columns.length === 1))
            .flatMap((index) => index.columns.filter((c) => c.type === "column").map((c) => c.value)),
        );
      const pk = indexed("pk");
      const unique = indexed("unique");
      return {
        id: `${schema.name}.${table.name}`,
        headerColor: table.headerColor || undefined,
        note: table.note || undefined,
        columns: table.fields.map((f) => ({
          name: f.name,
          type: f.type.type_name,
          pk: Boolean(f.pk) || pk.has(f.name),
          notNull: Boolean(f.not_null),
          unique: Boolean(f.unique) || unique.has(f.name),
          increment: Boolean(f.increment),
          note: f.note || undefined,
        })),
      };
    }),
  );
  const refs = db.schemas.flatMap((schema) =>
    schema.refs.map((ref) => ({
      ends: ref.endpoints.map((end) => ({ table: `${end.schemaName ?? DEFAULT_SCHEMA}.${end.tableName}`, columns: end.fieldNames, cardinality: end.relation })),
      settings: settingsOf({ name: ref.name, color: ref.color, onDelete: ref.onDelete, onUpdate: ref.onUpdate, note: ref.note }),
    })),
  );
  const groups = db.schemas.flatMap((schema) =>
    schema.tableGroups.map((g) => ({ name: g.name, tables: g.tables.map((t) => `${t.schema.name}.${t.name}`), color: g.color || undefined, note: g.note || undefined })),
  );
  const notes = db.notes.map((n) => ({ name: n.name, content: n.content, color: n.color || undefined }));
  return { tables: sortById(tables), refs: sortRefs(refs), groups, notes };
}

function fromParse(model: ErdModel) {
  const tables = model.tables.map(({ id, headerColor, note, columns }) => ({ id, headerColor, note, columns }));
  const refs = model.refs.map(({ ends, name, color, onDelete, onUpdate, note }) => ({
    ends: ends.map((end) => ({ ...end })),
    settings: settingsOf({ name, color, onDelete, onUpdate, note }),
  }));
  return { tables: sortById(tables), refs: sortRefs(refs), groups: model.groups, notes: model.notes };
}

/** 빈 값(null, 빈 글자)을 뺀다. 두 쪽이 "없음"을 다르게 적는다. */
const settingsOf = (s: Record<string, string | null | undefined>) => Object.fromEntries(Object.entries(s).filter(([, v]) => v));

const sortById = <T extends { id: string }>(items: T[]) => [...items].sort((a, b) => a.id.localeCompare(b.id));
const sortRefs = <T extends { table: string; columns: string[] }, R extends { ends: T[] }>(refs: R[]) =>
  refs
    .map((ref) => ({ ...ref, ends: [...ref.ends].sort((a, b) => `${a.table}.${a.columns}`.localeCompare(`${b.table}.${b.columns}`)) }))
    .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));

const SAMPLES: Record<string, string> = {
  "스키마·복합 키·선택 관계": `Table users [headercolor: #3498DB, note: "people"] {
  id integer [pk, increment]
  email varchar(255) [unique, not null, note: "login"]
}
Table shop.orders {
  id int [pk]
  user_id int [ref: > users.id]
}
Table shop.order_items {
  order_id int
  sku varchar
  indexes {
    (order_id, sku) [pk]
    sku [unique]
  }
}
Ref: shop.order_items.order_id >? shop.orders.id
`,
  "TablePartial·별칭": `TablePartial base [headercolor: #E67E22] {
  id int [pk]
  owner_id int [ref: > users.id]
}
TablePartial stamp {
  created_at timestamp [not null]
  id bigint
}
Table users as U [note: 'people'] {
  id int [pk]
  email varchar [unique, note: 'login']
}
Table posts {
  ~base
  title varchar
  ~stamp
}
Ref: posts.title - U.email
`,
  "테이블 열이 partial 열을 덮음": `TablePartial base {
  id bigint [pk]
  created_at timestamp
}
Table a {
  ~base
  name text
  created_at date [not null]
}
`,
  "enum·다대다·복합 관계·그룹·메모": `Enum status {
  active
  closed [note: 'done']
}
Table a {
  x int
  y int
  s status
  indexes {
    (x, y) [unique]
  }
}
Table b {
  ax int
  ay int
  Note: 'b table'
}
Table c {
  id int [pk]
}
Ref: b.(ax, ay) > a.(x, y)
Ref: a.x <> c.id
Ref: b.ax ?- c.id
TableGroup g {
  a
  b
}
Note sticky {
  'free text'
}
`,
  "그룹·메모·관계의 색과 규칙": `Table users { id int [pk] }
Table shop.orders {
  id int [pk]
  user_id int
}
TableGroup people [color: #3498DB, note: 'who'] {
  users
}
TableGroup sales {
  shop.orders
}
Ref fk_user: shop.orders.user_id > users.id [color: #E74C3C, delete: cascade, update: set null]
Note todo [color: #FFF3B0] {
  'check'
}
Note bare [color: none] { 'x' }
`,
};

describe("parseDbml과 @dbml/core", () => {
  for (const [name, text] of Object.entries(SAMPLES)) {
    it(`화면에 쓰는 정보가 같다: ${name}`, () => {
      const result = parseDbml(text);
      if (!result.ok) throw new Error(result.diagnostics.map((d) => d.message).join("\n"));
      expect(fromParse(result.model)).toEqual(fromCore(text));
    });
  }
});
