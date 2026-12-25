// 변경마다 실행할지, 번호 주석으로 둘지, 뺄지 정한다 (DESIGN 26.4 "딸린 제약 넓히기").
// 받은 SQL을 주석 그대로 실행했을 때 중간에 멈추면 안 된다. 그래서 주석으로 둔 문을 먼저 실행해야 하는 문은 실행문으로 두지 않는다.
import { indexUses, mentions, sameSet, startsWith, type Change } from "../diff.ts";
import { tableKey, type TableId } from "../snapshot.ts";
import { changedParts, dropKey, type Dialect } from "./dialect.ts";

const on = (a: TableId, b: TableId) => tableKey(a) === tableKey(b);

/** 기본키·인덱스를 만들거나 지우는 변경이면 그 표와 컬럼 */
function keyOf(c: Change | undefined) {
  if (c?.op === "addPrimaryKey" || c?.op === "dropPrimaryKey") return { table: c.table, columns: c.columns, unique: true };
  if (c?.op === "addIndex" || c?.op === "dropIndex") return { table: c.table, columns: c.index.columns.map((x) => x.value), unique: c.index.unique };
}

/** 이 변경으로 자동 증가가 되는 컬럼 */
export const gains = (c: Change) => (c.op === "addColumn" && c.column.increment ? c.column.name : c.op === "alterColumn" && c.to.increment && !c.from.increment ? c.to.name : undefined);

/** 고치는 표 */
function tablesOf(c: Change): string[] {
  switch (c.op) {
    case "addForeignKey":
    case "dropForeignKey":
      return [tableKey(c.fk.table), tableKey(c.fk.refTable)];
    case "addColumn":
    case "dropColumn":
    case "alterColumn":
    case "addPrimaryKey":
    case "dropPrimaryKey":
    case "addIndex":
    case "dropIndex":
    case "addCheck":
    case "dropCheck":
    case "replaceUnnamedChecks":
      return [tableKey(c.table)];
    default:
      return [];
  }
}

/** 만들거나 지우는 이름 가운데 스키마 안에서 하나뿐이어야 하는 것 */
function namesOf(c: Change, dialect: Dialect): string[] {
  const name = (kind: "index" | "constraint", t: TableId, n: string | undefined) => (n !== undefined && dialect.namesPerSchema.includes(kind) ? [`${kind} ${t.schema}.${n}`] : []);
  switch (c.op) {
    case "createTable":
      return [...c.table.indexes.flatMap((i) => name("index", c.table.id, i.name)), ...c.table.checks.flatMap((x) => name("constraint", c.table.id, x.name))];
    case "addIndex":
    case "dropIndex":
      return name("index", c.table, c.index.name);
    case "addCheck":
    case "dropCheck":
      return name("constraint", c.table, c.check.name);
    case "addForeignKey":
    case "dropForeignKey":
      return name("constraint", c.fk.table, c.fk.name);
    default:
      return [];
  }
}

/** 제약 지우기 d를 먼저 하지 않으면 변경 o가 실패하는지 */
function blocks(d: Change, o: Change, dialect: Dialect): boolean {
  if ((o.op.startsWith("add") || o.op === "createTable") && namesOf(d, dialect).some((n) => namesOf(o, dialect).includes(n))) return true;
  const alters = (kind: "foreignKey" | "key" | "check", t: TableId, uses: (column: string) => boolean) =>
    o.op === "alterColumn" && on(o.table, t) && uses(o.to.name) && dialect.blocksAlter(kind, o.from, o.to);
  // 외래키가 참조할 새 키는 옛 키를 지워야 만들 수 있다
  const replacedKey = () => !d.optional && o.op === "addForeignKey" && sameSet(keyOf(d.again)?.columns ?? [], o.fk.refColumns);
  // 새 자동 증가 컬럼은 새 키와 함께 만든다. 그 키를 만들려면 옛 키부터 지워야 한다
  const key = d.op === "dropPrimaryKey" || d.op === "dropIndex" ? keyOf(d.again) : undefined;
  if (key && dialect.incrementNeedsKey && gains(o) !== undefined && key.columns[0] === gains(o) && tablesOf(o).includes(tableKey(key.table))) return true;
  switch (d.op) {
    case "dropForeignKey": {
      const f = d.fk;
      const key = o.op === "dropPrimaryKey" || o.op === "dropIndex" ? keyOf(o) : undefined;
      if (key) return (key.unique && on(key.table, f.refTable) && sameSet(key.columns, f.refColumns)) || (!!dialect.foreignKeyUsesIndex && on(key.table, f.table) && startsWith(key.columns, f.columns));
      return alters("foreignKey", f.table, (c) => f.columns.includes(c)) || alters("foreignKey", f.refTable, (c) => f.refColumns.includes(c));
    }
    case "dropPrimaryKey":
      if (o.op === "addForeignKey") return on(d.table, o.fk.refTable) && replacedKey();
      return alters("key", d.table, (c) => d.columns.includes(c)) || (o.op === "alterColumn" && on(o.table, d.table) && d.columns.includes(o.to.name) && o.from.notNull && !o.to.notNull);
    case "dropIndex":
      if (o.op === "addForeignKey") return on(d.table, o.fk.refTable) && replacedKey();
      return alters("key", d.table, (c) => indexUses(d.index, c));
    case "dropCheck":
      return alters("check", d.table, (c) => mentions(d.check.expression, c));
    case "replaceUnnamedChecks":
      return alters("check", d.table, (c) => d.from.some((x) => mentions(x.expression, c)) || d.enumsFrom.some((e) => e.column === c));
    default:
      return false;
  }
}

/**
 * 변경마다 주석 번호의 키를 준다. 실행하는 변경은 undefined이고, 빼는 변경(아무것도 막지 않는 optional)은 담지 않는다.
 * own은 스스로 주석인 변경의 키다: 데이터를 잃는 문과, 지워지는 표·컬럼에 딸린 제약 지우기.
 */
export function plan(changes: Change[], own: Map<Change, string | undefined>, dialect: Dialect): Map<Change, string | undefined> {
  const hold = new Map<Change, string | undefined>();
  const dropOf = new Map(changes.flatMap((c) => (c.again ? [[c.again, c] as const] : [])));
  const keysOf = (c: Change) => [...tablesOf(c), ...namesOf(c, dialect)];
  const near = new Map<string, Change[]>(); // 표·이름 → 그것을 다루는 변경
  for (const c of changes)
    for (const k of keysOf(c)) {
      if (!near.has(k)) near.set(k, []);
      near.get(k)!.push(c);
    }

  /** 지우고 다시 만드는 쌍은 함께 정한다 */
  const decide = (c: Change, key: string | undefined, queue: Change[]) => {
    const first = dropOf.get(c) ?? c;
    for (const x of first.again ? [first, first.again] : [first]) {
      hold.set(x, key);
      queue.push(x);
    }
  };
  /** 정한 변경 c에 이어지는 변경을 같은 쪽에 둔다 */
  const spread = (queue: Change[], follows: (other: Change, c: Change) => boolean) => {
    for (const c of queue) for (const other of new Set(keysOf(c).flatMap((k) => near.get(k)!))) if (!hold.has(other) && follows(other, c)) decide(other, hold.get(c), queue);
  };
  // 지워지는 표·컬럼에 딸린 제약 지우기. 데이터는 잃지 않으므로 실행문을 막으면 먼저 실행한다
  const yields = (c: Change) => c.op !== "dropTable" && c.op !== "dropColumn" && !!own.get(c)?.startsWith(dropKey(""));

  /** 주석으로 둔 h를 먼저 실행해야 하는 변경인지. h가 타입 바꾸기면 새 타입에 거는 외래키·CHECK가 그렇다 */
  const waits = (o: Change, h: Change): boolean => {
    if (h.op === "dropColumn" || h.op === "addColumn" || h.op === "alterColumn") {
      const key = keyOf(o);
      if (key && !on(key.table, h.table)) return false;
      // 자동 증가 컬럼이 남아 있는 동안은 새 자동 증가 컬럼을 더할 수도, 그 컬럼이 기대는 키를 지울 수도 없다
      const loses = h.op === "dropColumn" ? h.column : h.op === "alterColumn" && !h.to.increment ? h.from : undefined;
      if (loses?.increment && dialect.oneIncrement && gains(o) !== undefined && tablesOf(o).includes(tableKey(h.table))) return true;
      if (loses?.increment && dialect.incrementNeedsKey && o.op.startsWith("drop") && key?.columns[0] === loses.name) return true;
      if (h.op === "alterColumn" && dialect.incrementNeedsKey && gains(h) !== undefined && o.op.startsWith("add") && key?.columns[0] === h.to.name) return true;
      if (h.op === "dropColumn") return false;
      if (h.op === "addColumn") {
        const name = h.column.name;
        if (o.op === "addForeignKey") return (on(o.fk.table, h.table) && o.fk.columns.includes(name)) || (on(o.fk.refTable, h.table) && o.fk.refColumns.includes(name));
        if (o.op === "addIndex") return indexUses(o.index, name);
        if (o.op === "addCheck") return on(o.table, h.table) && mentions(o.check.expression, name);
        if (o.op === "replaceUnnamedChecks") return on(o.table, h.table) && o.to.some((x) => mentions(x.expression, name));
        return o.op === "addPrimaryKey" && o.columns.includes(name);
      }
    }
    if (h.op !== "alterColumn") return blocks(h, o, dialect);
    const d = dropOf.get(o);
    if (d?.optional) return d.op === "dropForeignKey" && blocks(d, h, dialect);
    const uses = (t: TableId, column: (c: string) => boolean) => on(t, h.table) && column(h.to.name);
    if (o.op === "addForeignKey") return uses(o.fk.table, (c) => o.fk.columns.includes(c)) || uses(o.fk.refTable, (c) => o.fk.refColumns.includes(c));
    if (o.op === "addCheck") return uses(o.table, (c) => mentions(o.check.expression, c));
    return o.op === "replaceUnnamedChecks" && !o.optional && uses(o.table, (c) => o.to.some((x) => mentions(x.expression, c)));
  };

  const held: Change[] = [];
  for (const c of changes) if (own.get(c) !== undefined && !yields(c)) decide(c, own.get(c), held);
  spread(held, waits);
  // NULL 허용만 푸는 문 때문에 기본키를 먼저 지우지는 않는다. 그 문을 기본키의 주석에 둔다
  for (const d of changes)
    if (d.op === "dropPrimaryKey" && yields(d) && !hold.has(d))
      for (const o of near.get(tableKey(d.table))!)
        if (!hold.has(o) && o.op === "alterColumn" && !changedParts(o.from, o.to).type && blocks(d, o, dialect)) decide(o, own.get(d), held);

  const live: Change[] = [];
  for (const c of changes) if (!hold.has(c) && !dropOf.has(c) && !c.optional && !yields(c)) decide(c, undefined, live);
  spread(live, (d, o) => blocks(d, o, dialect));
  for (const c of changes) if (!hold.has(c) && !c.optional && yields(c)) decide(c, own.get(c), held);
  spread(held, (d, o) => !!d.optional && blocks(d, o, dialect));
  return hold;
}
