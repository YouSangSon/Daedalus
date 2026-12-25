// 방언별 SQL 작성기가 함께 쓰는 형태 (DESIGN 26.4 "출력 순서").
import { typeOf, type Change, type EnumCheck, type RenameHint } from "../diff.ts";
import type { ColumnSnap, SchemaSnap, TableId } from "../snapshot.ts";

/**
 * 본문 단계. 1 외래키 지우기, 2 인덱스·유니크·CHECK·기본키 지우기, 3 스키마·enum, 4 표 만들기, 5 컬럼 더하기,
 * 6 컬럼 고치기, 7 (주석) 컬럼·표·enum 지우기, 8 기본키·인덱스·유니크·CHECK 만들기, 9 외래키 만들기, 10 주석(note) 바꾸기
 */
export type Step = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10;

export interface Stmt {
  step: Step;
  sql: string; // 끝맺음(; 또는 GO)까지 넣은 문
  hold?: string; // 이 경고 키의 주석으로 둔다(데이터를 잃는 문)
}
export interface Warning {
  key: string;
  kind: "drop" | "rename" | "unsupported" | "risk";
  text: string;
}
export interface Rendered {
  stmts: Stmt[];
  warnings?: Warning[];
  unsupported?: string; // 이 방언에서 ALTER로 할 수 없는 변경. 문 없이 경고만 낸다
}
/** 실행하거나 주석으로 두기로 정한 변경과 그 문 */
export interface Placed {
  change: Change;
  stmts: Stmt[];
}
export interface Ctx {
  printPublic: boolean;
  before: SchemaSnap;
  after: SchemaSnap;
}
export interface Dialect {
  label: string;
  /** 제약이 걸린 채로는 컬럼을 이렇게 고치지 못하는지. key는 기본키·유니크·인덱스다. 고치는 동안 제약을 지워 둔다 (sql/plan.ts) */
  blocksAlter(constraint: "foreignKey" | "key" | "check", from: ColumnSnap, to: ColumnSnap): boolean;
  foreignKeyUsesIndex?: true; // 외래키가 기대는 인덱스를 지우지 못한다
  oneIncrement?: true; // 표마다 자동 증가 컬럼을 하나만 받는다
  incrementNeedsKey?: true; // 자동 증가 컬럼은 언제나 어떤 키의 첫 컬럼이어야 한다
  namesPerSchema: ("index" | "constraint")[]; // 다른 표와도 겹칠 수 없는 이름. 나머지는 표 안에서만 하나면 된다
  transaction: string; // 머리말의 트랜잭션 안내
  firstLine?: (sql: string) => string | undefined; // 결과 맨 앞, 머리말보다 먼저 둘 줄
  render(change: Change, ctx: Ctx): Rendered;
  /** 나누어 실행하면 실패하는 문을 묶는다. 묶은 문은 stmts의 항목을 고치고 나머지를 뺀다 */
  combine?(rendered: Placed[], ctx: Ctx): void;
  loss(from: ColumnSnap, to: ColumnSnap): string | undefined; // 타입을 바꿀 때 오류 없이 사라지는 것
  rename(hint: RenameHint, ctx: Ctx): string;
}

export const quoteString = (s: string) => `'${s.replace(/'/g, "''")}'`;
export const showsSchema = (t: TableId, ctx: Ctx) => t.schema !== "public" || ctx.printPublic;
export const dropKey = (target: string) => `drop:${target}`;

/** 내보내기와 같은 기본값 표기. 식은 괄호로 감싼다. SQL Server는 숫자도 괄호로 감싼다. */
export function defaultSql(c: ColumnSnap, quote: (s: string) => string = quoteString, wrapValue = false) {
  const d = c.default;
  if (!d) return "";
  if (d.type === "expression") return ` DEFAULT (${d.value})`;
  if (d.type === "string") return ` DEFAULT ${quote(d.value)}`;
  return wrapValue ? ` DEFAULT (${d.value})` : ` DEFAULT ${d.value}`;
}

/** alterColumn에서 바뀐 부분 */
export function changedParts(from: ColumnSnap, to: ColumnSnap) {
  return {
    type: typeOf(from) !== typeOf(to),
    notNull: from.notNull !== to.notNull,
    default: JSON.stringify(from.default) !== JSON.stringify(to.default),
    increment: from.increment !== to.increment,
    note: (from.note ?? "") !== (to.note ?? ""),
    enumValues: JSON.stringify(from.enum?.values) !== JSON.stringify(to.enum?.values),
  };
}

/** enum 값을 빼거나 순서를 바꾸는지. 더하기만이면 false */
export function narrows(from: string[], to: string[]) {
  let i = 0;
  for (const v of to) if (v === from[i]) i++;
  return i !== from.length;
}

export const columnText = (t: TableId, column: string) => `${t.schema === "public" ? "" : t.schema + "."}${t.name}.${column}`;
export const riskTypeKey = (t: TableId, column: string) => `risk-type:${columnText(t, column)}`;
export const tableText = (t: TableId) => `${t.schema === "public" ? "" : t.schema + "."}${t.name}`;

/**
 * SQL Server·Oracle의 enum은 CHECK다. 값이 빠지면 CHECK 묶음 전체를 주석으로 둔다(DESIGN 26.4 "enum 값 빼기는 주석").
 * 순서만 바뀌는 것은 CHECK에서 손실이 아니다.
 */
export function enumNarrowing(t: TableId, from: EnumCheck[], to: EnumCheck[]): Warning | undefined {
  const narrowed = to.filter((e) => from.find((f) => f.column === e.column)?.values.some((v) => !e.values.includes(v)));
  if (narrowed.length === 0) return undefined;
  return {
    key: `enum-narrow:${tableText(t)}`,
    kind: "drop",
    text: `${narrowed.map((e) => columnText(t, e.column)).join(", ")}의 enum에서 값을 뺍니다. 빠진 값을 쓰는 행이 있으면 CHECK를 다시 걸 때 실패합니다. 같은 표의 이름 없는 CHECK 바꾸기도 함께 주석입니다`,
  };
}

/** 제약·인덱스 지우기를 부르는 말 */
export function constraintText(c: Change): string {
  switch (c.op) {
    case "dropForeignKey":
      return `외래키 ${tableText(c.fk.table)}(${c.fk.columns.join(", ")}) → ${tableText(c.fk.refTable)}(${c.fk.refColumns.join(", ")})`;
    case "dropPrimaryKey":
      return `기본키 ${tableText(c.table)}(${c.columns.join(", ")})`;
    case "dropIndex":
      return `${c.index.unique ? "유니크" : "인덱스"} ${tableText(c.table)}(${c.index.columns.map((x) => x.value).join(", ")})`;
    case "dropCheck":
      return `${tableText(c.table)}의 CHECK ${c.check.name}`;
    case "replaceUnnamedChecks":
      return `${tableText(c.table)}의 이름 없는 CHECK`;
    default:
      return "";
  }
}
