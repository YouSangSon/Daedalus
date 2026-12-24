// 두 스냅숏의 변경 목록 (DESIGN 26.4). 방언과 무관하다. SQL로 바꾸는 일은 sql/*.ts가 한다.
import { tableKey, type CheckSnap, type ColumnSnap, type EnumSnap, type ForeignKeySnap, type IndexSnap, type SchemaSnap, type TableId, type TableSnap } from "./snapshot.ts";

/** SQL Server·Oracle은 enum을 이름 없는 CHECK로 만든다. 그 CHECK를 이름 없는 CHECK 묶음에 넣어 함께 다시 만든다. */
export interface EnumCheck {
  column: string;
  values: string[];
}

export type Change = (
  | { op: "createSchema"; schema: string }
  | { op: "createEnum"; enum: EnumSnap }
  | { op: "alterEnum"; from: EnumSnap; to: EnumSnap }
  | { op: "dropEnum"; enum: EnumSnap }
  | { op: "createTable"; table: TableSnap }
  | { op: "dropTable"; table: TableSnap }
  | { op: "addColumn"; table: TableId; column: ColumnSnap }
  | { op: "dropColumn"; table: TableId; column: ColumnSnap }
  | { op: "alterColumn"; table: TableId; from: ColumnSnap; to: ColumnSnap } // 타입, NOT NULL, 기본값, 자동 증가, 주석, enum 값 중 바뀐 것
  | { op: "addPrimaryKey" | "dropPrimaryKey"; table: TableId; columns: string[] }
  | { op: "addIndex" | "dropIndex"; table: TableId; index: IndexSnap } // 유니크 포함
  | { op: "addCheck" | "dropCheck"; table: TableId; check: CheckSnap } // 이름 있는 CHECK
  // 이름 없는 CHECK는 DB가 지은 이름과 바뀐 식을 맞출 수 없어, 표 단위로 모두 지우고 다시 만든다. keep은 지우지 않을 이름 있는 CHECK
  | {
      op: "replaceUnnamedChecks";
      table: TableId;
      from: CheckSnap[];
      to: CheckSnap[];
      keep: string[];
      enumsFrom: EnumCheck[];
      enumsTo: EnumCheck[];
      enumGone?: string; // 지워지는 enum 컬럼(schema.table.column). SQL Server·Oracle에서는 이 묶음이 그 컬럼의 enum CHECK도 지운다
    }
  | { op: "addForeignKey" | "dropForeignKey"; fk: ForeignKeySnap } // 바뀐 외래키는 지우고 다시 만든다
  | { op: "setTableComment"; table: TableId; from?: string; to?: string }
  | { op: "manyToMany"; ref: string }
) & {
  unsupported?: string;
  becauseOf?: string; // 지워지는 컬럼·표 때문에 지우는 제약이면 그 대상(schema.table 또는 schema.table.column)
  // NULL 허용만 바뀌는 컬럼에 걸린 키·CHECK를 지우고 다시 만드는 변경. SQL Server는 그런 컬럼을 ALTER COLUMN 하지 못해 이 변경이 필요하고, 다른 방언은 쓰지 않는다
  forAlterColumn?: true;
};

export interface RenameHint {
  kind: "table" | "column";
  table?: TableId;
  from: string;
  to: string;
}

export const typeOf = (c: ColumnSnap) => `${c.typeSchema ?? ""}.${c.type}`.toLowerCase().replace(/\s+/g, " ").trim();
const enumKey = (e: EnumSnap) => `${e.schema}.${e.name}`;
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const indexId = (i: IndexSnap) => i.name ?? `${i.unique}|${i.type ?? ""}|${i.columns.map((c) => `${c.expression ? "(" + c.value + ")" : c.value}${c.desc ? " desc" : ""}`).join(",")}`;
// PostgreSQL의 제약 이름은 표 안에서만 유일하다. 이름만으로 맞추면 다른 표의 같은 이름 외래키가 사라진다
const fkId = (f: ForeignKeySnap) => `${tableKey(f.table)}${f.name === undefined ? `(${f.columns})>${tableKey(f.refTable)}(${f.refColumns})` : `.${f.name}`}`;
const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x));

/**
 * 식이 그 컬럼 이름을 쓰는지. 따옴표로 감싼 이름("", ``, [])이나, 따옴표를 벗긴 단어로 본다.
 * 대소문자를 가리지 않는다. 따옴표 없는 이름은 DB가 대소문자를 접고, 넘치게 맞으면 주석으로 더 묶일 뿐이다.
 */
export function mentions(expression: string, column: string) {
  const e = expression.toLowerCase();
  const c = column.toLowerCase();
  if ([`"${c}"`, `\`${c}\``, `[${c}]`].some((quoted) => e.includes(quoted))) return true;
  return e
    .replace(/["`[\]]/g, " ")
    .split(/[^\p{L}\p{N}_$]+/u)
    .includes(c);
}

function byKey<T>(items: T[], key: (t: T) => string) {
  return new Map(items.map((t) => [key(t), t]));
}

/** 이름 없는 CHECK 묶음의 비교값. 식 목록과 (두 쪽에 다 있는 컬럼의) enum CHECK. */
function enumChecks(t: TableSnap, columns: Set<string>): EnumCheck[] {
  return t.columns.filter((c) => c.enum && columns.has(c.name)).map((c) => ({ column: c.name, values: c.enum!.values }));
}

export function diffSchemas(before: SchemaSnap, after: SchemaSnap): { changes: Change[]; renames: RenameHint[] } {
  const changes: Change[] = [];
  const renames: RenameHint[] = [];

  for (const s of after.schemas) if (!before.schemas.includes(s)) changes.push({ op: "createSchema", schema: s });

  const enumsBefore = byKey(before.enums, enumKey);
  const enumsAfter = byKey(after.enums, enumKey);
  for (const [k, e] of enumsAfter) {
    const old = enumsBefore.get(k);
    if (!old) changes.push({ op: "createEnum", enum: e });
    else if (!same(old.values, e.values)) changes.push({ op: "alterEnum", from: old, to: e });
  }

  const tablesBefore = byKey(before.tables, (t) => tableKey(t.id));
  const tablesAfter = byKey(after.tables, (t) => tableKey(t.id));
  const droppedTables = new Set([...tablesBefore.keys()].filter((k) => !tablesAfter.has(k)));
  const createdTables = [...tablesAfter.keys()].filter((k) => !tablesBefore.has(k));
  const droppedColumns = new Map<string, Set<string>>(); // 표 → 지워지는 컬럼
  const typeChanged = new Map<string, Set<string>>(); // 표 → 타입이 바뀌는 컬럼
  const nullChangedBy = new Map<string, Set<string>>(); // 표 → 타입은 그대로이고 NULL 허용만 바뀌는 컬럼
  const removedKeys: { table: TableId; columns: string[]; becauseOf?: string; forAlterColumn?: true }[] = []; // 지우는 기본키·유니크. 이것을 참조하는 외래키도 다시 만든다

  for (const k of createdTables) changes.push({ op: "createTable", table: tablesAfter.get(k)! });

  for (const [k, t] of tablesAfter) {
    const old = tablesBefore.get(k);
    if (!old) continue;
    const id = t.id;
    const oldCols = byKey(old.columns, (c) => c.name);
    const newCols = byKey(t.columns, (c) => c.name);
    const added = t.columns.filter((c) => !oldCols.has(c.name));
    const dropped = old.columns.filter((c) => !newCols.has(c.name));
    droppedColumns.set(k, new Set(dropped.map((c) => c.name)));
    const changedTypes = new Set<string>();
    typeChanged.set(k, changedTypes);
    const nullChanged = new Set<string>();
    nullChangedBy.set(k, nullChanged);
    const becauseOfColumn = (columns: string[]) => {
      const gone = columns.find((c) => droppedColumns.get(k)!.has(c));
      return gone === undefined ? undefined : `${k}.${gone}`;
    };

    for (const c of added) changes.push({ op: "addColumn", table: id, column: c });
    for (const c of t.columns) {
      const from = oldCols.get(c.name);
      if (!from || same(from, c)) continue;
      if (typeOf(from) !== typeOf(c)) changedTypes.add(c.name);
      else if (from.notNull !== c.notNull) nullChanged.add(c.name);
      changes.push({ op: "alterColumn", table: id, from, to: c });
    }
    for (const c of dropped) changes.push({ op: "dropColumn", table: id, column: c });

    // RENAME 후보: 그 타입의 사라진 컬럼과 생긴 컬럼이 각각 하나씩일 때만
    for (const c of added) {
      const goneSameType = dropped.filter((d) => typeOf(d) === typeOf(c));
      const addedSameType = added.filter((a) => typeOf(a) === typeOf(c));
      if (goneSameType.length === 1 && addedSameType.length === 1) renames.push({ kind: "column", table: id, from: goneSameType[0].name, to: c.name });
    }

    // 기본키. 타입이 바뀌는 컬럼에 걸려 있으면 지우고 다시 만든다
    const pkRebuild = old.primaryKey && t.primaryKey && same(old.primaryKey, t.primaryKey) && old.primaryKey.some((c) => changedTypes.has(c));
    if (old.primaryKey && (!same(old.primaryKey, t.primaryKey) || pkRebuild)) {
      // 지워지는 컬럼 때문에 바뀌는 기본키는 새 기본키도 같은 주석에 둔다. 주석을 풀지 않으면 옛 기본키가 남아 새 것을 더할 수 없다
      const held = becauseOfColumn(old.primaryKey);
      changes.push({ op: "dropPrimaryKey", table: id, columns: old.primaryKey, ...(held && { becauseOf: held }) });
      removedKeys.push({ table: id, columns: old.primaryKey, becauseOf: held });
      if (t.primaryKey) changes.push({ op: "addPrimaryKey", table: id, columns: t.primaryKey, ...(held && { becauseOf: held }) });
    } else if (!old.primaryKey && t.primaryKey) changes.push({ op: "addPrimaryKey", table: id, columns: t.primaryKey });

    // 인덱스·유니크
    const oldIdx = byKey(old.indexes, indexId);
    const newIdx = byKey(t.indexes, indexId);
    const columnsOf = (i: IndexSnap) => i.columns.filter((c) => !c.expression).map((c) => c.value);
    // 식 인덱스는 식에 쓴 컬럼으로 본다
    const goneFromIndex = (i: IndexSnap) => {
      const gone = [...droppedColumns.get(k)!].find((col) => i.columns.some((c) => (c.expression ? mentions(c.value, col) : c.value === col)));
      return gone === undefined ? undefined : `${k}.${gone}`;
    };
    for (const [ik, i] of oldIdx) {
      const next = newIdx.get(ik);
      const unchanged = next && same(next, i);
      const rebuild = unchanged && columnsOf(i).some((c) => changedTypes.has(c));
      const forAlter = unchanged && !rebuild && columnsOf(i).some((c) => nullChanged.has(c));
      if (unchanged && !rebuild && !forAlter) continue;
      // 같은 이름으로 다시 정의해도, 옛 정의가 지워지는 컬럼을 쓰면 새 정의까지 그 컬럼의 주석에 둔다. 옛 것이 남으면 같은 이름을 더할 수 없다
      const becauseOf = goneFromIndex(i);
      const mark = forAlter ? { forAlterColumn: true as const } : {};
      changes.push({ op: "dropIndex", table: id, index: i, ...(becauseOf && { becauseOf }), ...mark });
      if (i.unique) removedKeys.push({ table: id, columns: columnsOf(i), becauseOf, ...mark });
      if (next) changes.push({ op: "addIndex", table: id, index: next, ...(becauseOf && { becauseOf }), ...mark });
    }
    for (const [ik, i] of newIdx) if (!oldIdx.has(ik)) changes.push({ op: "addIndex", table: id, index: i });

    // 이름 있는 CHECK는 이름으로 맞춘다. 타입이 바뀌는 컬럼이 있으면 모두 다시 만든다(SQL Server는 CHECK가 걸린 컬럼의 타입을 못 바꾼다)
    const rebuildChecks = changedTypes.size > 0;
    const named = (cs: CheckSnap[]) => byKey(cs.filter((c) => c.name), (c) => c.name!);
    const oldNamed = named(old.checks);
    const newNamed = named(t.checks);
    const mentionsNullChanged = (expression: string) => [...nullChanged].some((col) => mentions(expression, col));
    for (const [n, c] of oldNamed) {
      const next = newNamed.get(n);
      const unchanged = next && next.expression === c.expression && !rebuildChecks;
      const forAlter = unchanged && mentionsNullChanged(c.expression);
      if (unchanged && !forAlter) continue;
      const gone = [...droppedColumns.get(k)!].find((col) => mentions(c.expression, col));
      const held = gone !== undefined && { becauseOf: `${k}.${gone}` };
      const mark = forAlter ? { forAlterColumn: true as const } : {};
      changes.push({ op: "dropCheck", table: id, check: c, ...held, ...mark });
      if (next) changes.push({ op: "addCheck", table: id, check: next, ...held, ...mark });
    }
    for (const [n, c] of newNamed) if (!oldNamed.has(n)) changes.push({ op: "addCheck", table: id, check: c });

    const shared = new Set(t.columns.filter((c) => oldCols.has(c.name)).map((c) => c.name));
    const fromUnnamed = old.checks.filter((c) => !c.name);
    const toUnnamed = t.checks.filter((c) => !c.name);
    const enumsFrom = enumChecks(old, shared);
    const enumsTo = enumChecks(t, shared);
    const exprs = (cs: CheckSnap[]) => cs.map((c) => c.expression).sort();
    const groupChanged = !same(exprs(fromUnnamed), exprs(toUnnamed)) || !same(enumsFrom, enumsTo) || (rebuildChecks && (fromUnnamed.length > 0 || enumsFrom.length > 0));
    const groupForAlter = !groupChanged && (fromUnnamed.some((c) => mentionsNullChanged(c.expression)) || enumsFrom.some((e) => nullChanged.has(e.column)));
    if (groupChanged || groupForAlter) {
      // shortcut: 지워지는 컬럼을 쓰던 CHECK가 묶음에서 빠지면 묶음 전체를 그 컬럼의 주석에 둔다. 같은 표에서 함께 더한 CHECK도 주석을 풀어야 들어간다
      const removed = fromUnnamed.filter((c) => !toUnnamed.some((n) => n.expression === c.expression));
      const gone = [...droppedColumns.get(k)!].find((col) => removed.some((c) => mentions(c.expression, col)));
      const enumGone = old.columns.find((c) => c.enum && droppedColumns.get(k)!.has(c.name));
      changes.push({
        op: "replaceUnnamedChecks",
        table: id,
        from: fromUnnamed,
        to: toUnnamed,
        keep: [...oldNamed.keys()],
        enumsFrom,
        enumsTo,
        ...(gone !== undefined && { becauseOf: `${k}.${gone}` }),
        ...(enumGone && { enumGone: `${k}.${enumGone.name}` }),
        ...(groupForAlter && { forAlterColumn: true as const }),
      });
    }

    if ((old.note ?? "") !== (t.note ?? "")) changes.push({ op: "setTableComment", table: id, from: old.note, to: t.note });
  }

  for (const k of droppedTables) changes.push({ op: "dropTable", table: tablesBefore.get(k)! });
  // enum은 그것을 쓰는 컬럼·표를 지운 뒤에 지운다(같은 7단계 안에서는 이 순서를 따른다)
  for (const [k, e] of enumsBefore) if (!enumsAfter.has(k)) changes.push({ op: "dropEnum", enum: e });
  // 표 RENAME 후보: 컬럼 이름과 타입이 모두 같은 사라진 표와 생긴 표
  const shape = (t: TableSnap) => JSON.stringify(t.columns.map((c) => `${c.name}:${typeOf(c)}`).sort());
  for (const k of createdTables) {
    const t = tablesAfter.get(k)!;
    const gone = [...droppedTables].map((d) => tablesBefore.get(d)!).filter((d) => shape(d) === shape(t));
    const born = createdTables.map((c) => tablesAfter.get(c)!).filter((c) => shape(c) === shape(t));
    if (gone.length === 1 && born.length === 1 && gone[0].id.schema === t.id.schema) renames.push({ kind: "table", table: gone[0].id, from: gone[0].id.name, to: t.id.name });
  }

  // 외래키. 바뀐 것, 타입이 바뀌는 컬럼에 걸린 것, 지우는 기본키·유니크를 참조하는 것은 지우고 다시 만든다
  const fksBefore = byKey(before.foreignKeys, fkId);
  const fksAfter = byKey(after.foreignKeys, fkId);
  const touchesChangedType = (t: TableId, cols: string[]) => cols.some((c) => typeChanged.get(tableKey(t))?.has(c));
  const refsRemovedKey = (f: ForeignKeySnap, forAlter: boolean) =>
    removedKeys.some((r) => !!r.forAlterColumn === forAlter && tableKey(r.table) === tableKey(f.refTable) && sameSet(r.columns, f.refColumns));
  for (const [fk, f] of fksBefore) {
    const next = fksAfter.get(fk);
    const unchanged = next && same(next, f);
    const rebuild = unchanged && (touchesChangedType(f.table, f.columns) || touchesChangedType(f.refTable, f.refColumns) || refsRemovedKey(f, false));
    const forAlter = unchanged && !rebuild && (f.columns.some((c) => nullChangedBy.get(tableKey(f.table))?.has(c)) || refsRemovedKey(f, true));
    if (forAlter) {
      changes.push({ op: "dropForeignKey", fk: f, forAlterColumn: true }, { op: "addForeignKey", fk: next, forAlterColumn: true });
      continue;
    }
    if (unchanged && !rebuild) continue;
    let becauseOf: string | undefined;
    if (!next) {
      const t = tableKey(f.table);
      const r = tableKey(f.refTable);
      const goneColumn = (table: string, cols: string[]) => cols.find((c) => droppedColumns.get(table)?.has(c));
      becauseOf = droppedTables.has(t) ? t : droppedTables.has(r) ? r : undefined;
      const c1 = goneColumn(t, f.columns);
      const c2 = goneColumn(r, f.refColumns);
      becauseOf ??= c1 !== undefined ? `${t}.${c1}` : c2 !== undefined ? `${r}.${c2}` : undefined;
    } else {
      // 다시 만드는 외래키가 참조하는 키를 지워지는 컬럼 때문에 지우면, 이 외래키도 그 주석에 둔다
      becauseOf = removedKeys.find((r) => r.becauseOf && tableKey(r.table) === tableKey(f.refTable) && sameSet(r.columns, f.refColumns))?.becauseOf;
    }
    changes.push({ op: "dropForeignKey", fk: f, ...(becauseOf && { becauseOf }) });
    if (next) changes.push({ op: "addForeignKey", fk: next, ...(becauseOf && { becauseOf }) });
  }
  for (const [fk, f] of fksAfter) if (!fksBefore.has(fk)) changes.push({ op: "addForeignKey", fk: f });

  for (const ref of after.manyToMany.filter((r) => !before.manyToMany.includes(r)))
    changes.push({ op: "manyToMany", ref, unsupported: `다대다 관계 ${ref}의 연결 표는 만들지 않습니다. 연결 표를 DBML에 직접 적으세요` });
  for (const ref of before.manyToMany.filter((r) => !after.manyToMany.includes(r)))
    changes.push({ op: "manyToMany", ref, unsupported: `다대다 관계 ${ref}의 연결 표는 지우지 않습니다` });

  return { changes, renames };
}
