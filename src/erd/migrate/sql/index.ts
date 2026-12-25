// 변경 목록을 방언의 SQL 문서로 쓴다 (DESIGN 26.4 "출력 순서"). 머리말, 번호 붙인 경고, 단계별 본문 순서다.
import type { Change, RenameHint } from "../diff.ts";
import { tableKey, type SchemaSnap, type TableId } from "../snapshot.ts";
import { changedParts, columnText, constraintText, dropKey, riskTypeKey, tableText, type Ctx, type Dialect, type Placed, type Stmt, type Warning } from "./dialect.ts";
import { mssql } from "./mssql.ts";
import { mysql } from "./mysql.ts";
import { oracle } from "./oracle.ts";
import { gains, plan } from "./plan.ts";
import { postgres } from "./postgres.ts";

export type SqlDialect = "postgres" | "mysql" | "mssql" | "oracle";
export const DIALECTS: Record<SqlDialect, Dialect> = { postgres, mysql, mssql, oracle };

export interface MigrationHeader {
  source: string; // 지금 편집기 내용의 파일
  base: string; // 기준: "커밋 abc1234 2026-12-15 메시지" 또는 "파일 erd/old.dbml"
  createdAt: string;
}

const STEPS: Record<Stmt["step"], string> = {
  1: "외래키 지우기",
  2: "인덱스·유니크·CHECK·기본키 지우기",
  3: "스키마·enum 만들기와 바꾸기",
  4: "표 만들기",
  5: "컬럼 더하기",
  6: "컬럼 고치기",
  7: "컬럼·표·enum 지우기 (데이터를 잃습니다)",
  8: "기본키·인덱스·유니크·CHECK 만들기",
  9: "외래키 만들기",
  10: "주석(note) 바꾸기",
};
const KIND_ORDER: Warning["kind"][] = ["drop", "rename", "unsupported", "risk"];
const KIND_LABEL: Record<Warning["kind"], string> = { drop: "지움", rename: "이름 바꾸기 후보", unsupported: "지원하지 않음", risk: "실패할 수 있음" };

/** 방언과 무관한 경고: 지우기(주석으로 둔다)와 데이터가 있으면 실패할 수 있는 문 */
function commonWarnings(c: Change, ctx?: Ctx): Warning[] {
  // 새로 만드는 표에는 행이 없고, 지웠다 그대로 다시 거는 제약은 지금 행이 이미 지킨다
  const old = (t: TableId) => ctx?.before.tables.find((x) => tableKey(x.id) === tableKey(t));
  switch (c.op) {
    case "addForeignKey": {
      const { table, columns, refTable, refColumns } = c.fk;
      const ends = (f: typeof c.fk) => JSON.stringify([tableKey(f.table), f.columns, tableKey(f.refTable), f.refColumns]);
      if (!old(table) || ctx?.before.foreignKeys.some((f) => ends(f) === ends(c.fk))) return [];
      const what = `${tableText(table)}(${columns.join(", ")}) → ${tableText(refTable)}(${refColumns.join(", ")})`;
      return [{ key: `risk-fk:${what}`, kind: "risk", text: `외래키 ${what}를 겁니다. 참조할 행이 없는 값이 있으면 실패합니다` }];
    }
    case "addCheck":
      if (!old(c.table) || old(c.table)!.checks.some((x) => x.expression === c.check.expression)) return [];
      return [{ key: `risk-check:${tableText(c.table)}.${c.check.name}`, kind: "risk", text: `${tableText(c.table)}에 CHECK ${c.check.name}을 겁니다. 조건에 어긋나는 행이 있으면 실패합니다` }];
    case "replaceUnnamedChecks":
      return [{ key: `risk-checks:${tableText(c.table)}`, kind: "risk", text: `${tableText(c.table)}의 CHECK를 모두 지우고 DBML에 있는 것을 다시 겁니다. DBML에 이름을 적은 CHECK만 그대로 둡니다. DB에만 있던 CHECK는 사라지고, 조건에 어긋나는 행이 있으면 실패합니다` }];
    case "dropTable":
      return [{ key: dropKey(`${c.table.id.schema}.${c.table.id.name}`), kind: "drop", text: `표 ${tableText(c.table.id)}를 지웁니다. 데이터가 사라집니다` }];
    case "dropColumn":
      return [
        { key: dropKey(`${c.table.schema}.${c.table.name}.${c.column.name}`), kind: "drop", text: `컬럼 ${columnText(c.table, c.column.name)}를 지웁니다. 데이터가 사라집니다` },
      ];
    case "addColumn":
      return c.column.notNull && !c.column.default && !c.column.increment
        ? [{ key: `risk:${columnText(c.table, c.column.name)}`, kind: "risk", text: `${columnText(c.table, c.column.name)}를 기본값 없이 NOT NULL로 더합니다. 행이 있으면 실패합니다` }]
        : [];
    case "alterColumn": {
      const p = changedParts(c.from, c.to);
      const w: Warning[] = [];
      if (p.type) w.push({ key: riskTypeKey(c.table, c.to.name), kind: "risk", text: `${columnText(c.table, c.to.name)}의 타입을 ${c.from.type}에서 ${c.to.type}로 바꿉니다. 바꿀 수 없거나 새 길이를 넘는 값이 있으면 실패합니다. 소수 자릿수·시간 정밀도를 줄이면 DB에 따라 실패하지 않고 반올림될 수 있습니다` });
      if (p.notNull && c.to.notNull) w.push({ key: `risk-null:${columnText(c.table, c.to.name)}`, kind: "risk", text: `${columnText(c.table, c.to.name)}에 NOT NULL을 겁니다. NULL인 행이 있으면 실패합니다` });
      return w;
    }
    case "addIndex":
      return c.index.unique ? [{ key: `risk-unique:${tableText(c.table)}(${c.index.columns.map((x) => x.value)})`, kind: "risk", text: `${tableText(c.table)}(${c.index.columns.map((x) => x.value).join(", ")})에 유니크를 겁니다. 겹치는 값이 있으면 실패합니다` }] : [];
    case "addPrimaryKey":
      return [{ key: `risk-pk:${tableText(c.table)}`, kind: "risk", text: `${tableText(c.table)}에 기본키 (${c.columns.join(", ")})를 겁니다. 겹치거나 빈 값이 있으면 실패합니다` }];
    default:
      return [];
  }
}

/** 오류 없이 값을 깎는 타입 바꾸기의 경고. 공통 타입 경고(넘으면 실패)와 같은 키로 그 경고를 대신한다 */
function lossWarning(c: Change, dialect: Dialect): Warning | undefined {
  const lost = c.op === "alterColumn" && changedParts(c.from, c.to).type && dialect.loss(c.from, c.to);
  return lost ? { key: riskTypeKey(c.table, c.to.name), kind: "drop", text: `${columnText(c.table, c.to.name)}의 타입을 ${c.from.type}에서 ${c.to.type}로 바꿉니다. ${lost}` } : undefined;
}

// 경로·커밋 메시지·식의 줄바꿈이 주석을 끝내지 않게 한다. PostgreSQL은 \r 하나로도 -- 주석을 끝낸다
const oneLine = (s: string) => s.replace(/[\r\n\u2028\u2029]+/g, " ");
const commentOut = (sql: string, n: number) =>
  sql
    .split(/\r\n|\r|\n/)
    .map((line) => `-- [${n}] ${line}`)
    .join("\n");

/**
 * includeDestructive는 시험용이다. 데이터를 잃는 문을 주석 없이 낸다. RENAME 후보는 그대로 주석이다.
 * snaps는 비교한 두 스키마다. 방언이 enum 이름 표기나 MySQL 외래키 인덱스 정리에 쓴다.
 */
export function migrationSql(
  diff: { changes: Change[]; renames: RenameHint[] },
  snaps: { before: SchemaSnap; after: SchemaSnap },
  dialectName: SqlDialect,
  header: MigrationHeader,
  options: { includeDestructive?: boolean } = {},
): string {
  const dialect = DIALECTS[dialectName];
  const ctx: Ctx = { printPublic: snaps.after.printPublic, ...snaps };
  const head = [
    `-- Daedalus 마이그레이션 SQL (${dialect.label})`,
    `-- 원본: ${oneLine(header.source)}`,
    `-- 기준: ${oneLine(header.base)}`,
    `-- 만든 시각: ${oneLine(header.createdAt)}`,
    `-- ${dialect.transaction}`,
  ];

  const warnings: Warning[] = [];
  const placed: Placed[] = [];
  const firstStmt = new Map<string, Stmt>(); // RENAME 안내를 붙일 ADD COLUMN·CREATE TABLE
  const addWarning = (w: Warning) => {
    if (!warnings.some((x) => x.key === w.key)) warnings.push(w);
  };
  const renders = new Map(diff.changes.map((c) => [c, dialect.render(c, ctx)]));
  // 스스로 주석인 변경의 번호 키
  const own = new Map(
    diff.changes.map((c) => {
      const rendered = renders.get(c)!.stmts.find((s) => s.hold)?.hold;
      return [c, rendered ?? (c.becauseOf ? dropKey(c.becauseOf) : c.op === "dropTable" || c.op === "dropColumn" ? commonWarnings(c)[0].key : lossWarning(c, dialect)?.key)];
    }),
  );
  const holds = plan(diff.changes, own, dialect);
  for (const c of diff.changes) {
    if (!holds.has(c)) continue;
    const r = renders.get(c)!;
    const reason = c.unsupported ?? r.unsupported;
    if (reason) {
      addWarning({ key: `unsupported:${warnings.length}`, kind: "unsupported", text: reason });
      continue;
    }
    if (own.get(c) !== undefined && holds.get(c) === undefined)
      addWarning({
        key: `released:${constraintText(c)}`,
        kind: "drop",
        text: `${constraintText(c)}를 먼저 지웁니다. 이것을 쓰는 표·컬럼 지우기는 주석으로 두었지만, 이것이 남아 있으면 다른 문이 실패합니다. 데이터는 그대로입니다`,
      });
    // 방언의 경고가 먼저다. 같은 키의 공통 경고를 대신할 수 있다
    const lost = lossWarning(c, dialect);
    if (lost) addWarning(lost);
    r.warnings?.forEach(addWarning);
    if (r.stmts.length > 0) commonWarnings(c, ctx).forEach(addWarning);
    // 있는 컬럼의 주석(note)은 데이터를 잃지 않으므로 늘 바꾼다
    const rendered = r.stmts.map((s): Stmt => ({ ...s, hold: s.step === 10 && c.op !== "addColumn" ? undefined : holds.get(c) }));
    // 옛 자동 증가 컬럼을 지운 뒤에야 더할 수 있어 함께 주석이 된 컬럼. MySQL은 combine이 한 문으로 묶는다
    const late = c.op === "addColumn" && gains(c) !== undefined && holds.get(c) !== undefined && !dialect.combine;
    if (late) for (const s of rendered) if (s.step === 5) s.step = 7;
    if (c.op === "addColumn" && rendered[0]) firstStmt.set(`addColumn:${c.table.schema}.${c.table.name}.${c.column.name}`, rendered[0]);
    if (c.op === "createTable" && rendered[0]) firstStmt.set(`createTable:${c.table.id.schema}.${c.table.id.name}`, rendered[0]);
    placed[c.op === "dropColumn" ? "unshift" : "push"]({ change: c, stmts: rendered });
  }
  dialect.combine?.(placed, ctx);
  const stmts = placed.flatMap((p) => p.stmts);

  const finish = (lines: string[]) => {
    const text = lines.join("\n");
    const first = dialect.firstLine?.(text);
    return first ? `${first}\n${text}` : text;
  };
  if (stmts.length === 0 && warnings.length === 0) return finish([...head, "", "-- 바뀐 것이 없습니다", ""]);

  // 이름을 바꾼 것일 수 있는 짝은 실행하지 않는 주석으로만 알린다
  const notes = new Map<Stmt, string>();
  for (const h of diff.renames) {
    const sql = dialect.rename(h, ctx);
    const what = h.kind === "column" ? `컬럼 ${columnText(h.table!, h.from)} → ${h.to}` : `표 ${tableText({ schema: h.table!.schema, name: h.from })} → ${h.to}`;
    addWarning({ key: `rename:${what}`, kind: "rename", text: `${what}: 이름을 바꾼 것일 수 있습니다. 그렇다면 더하기와 지우기 대신 ${sql}` });
    const target = firstStmt.get(h.kind === "column" ? `addColumn:${h.table!.schema}.${h.table!.name}.${h.to}` : `createTable:${h.table!.schema}.${h.to}`);
    if (target) notes.set(target, `-- 이름을 바꾼 것이라면, 이 문과 7단계의 주석 처리된 지우기${h.kind === "table" ? ", 이 표의 인덱스·제약·외래키를 만드는 문" : ""} 대신 다음을 실행하세요: ${oneLine(sql)}`);
  }

  // 짝을 못 찾은 표는 짐작하지 않고, 이름을 바꾼 것이면 데이터가 옮겨지지 않는다는 것만 알린다
  const unpaired = (op: "dropTable" | "createTable", side: "from" | "to") =>
    diff.changes.flatMap((c) =>
      c.op === op && !diff.renames.some((h) => h.kind === "table" && h.table!.schema === c.table.id.schema && h[side] === c.table.id.name) ? [tableText(c.table.id)] : [],
    );
  const gone = unpaired("dropTable", "from");
  const born = unpaired("createTable", "to");
  if (gone.length > 0 && born.length > 0)
    addWarning({
      key: "rename:unpaired",
      kind: "rename",
      text: `사라진 표(${gone.join(", ")})와 새 표(${born.join(", ")})가 있습니다. 이름을 바꾼 표가 있다면 이 SQL은 데이터를 옮기지 않으니, 새로 만들기와 지우기 대신 RENAME으로 고쳐 쓰세요`,
    });

  warnings.sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind));
  const number = new Map(warnings.map((w, i) => [w.key, i + 1]));
  const out = [...head, ""];
  if (warnings.length > 0) {
    out.push("-- 경고");
    for (const w of warnings) {
      const held = stmts.some((s) => s.hold === w.key);
      const tail = held && !options.includeDestructive ? ` 아래 [${number.get(w.key)}] 주석을 풀어야 실행됩니다.` : "";
      out.push(`-- [${number.get(w.key)}] (${KIND_LABEL[w.kind]}) ${oneLine(w.text)}.${tail}`);
    }
    out.push("");
  }

  // 같은 단계 안에서는 변경 목록 순서를 지킨다
  const ordered = stmts.map((s, n) => ({ s, n })).sort((a, b) => a.s.step - b.s.step || a.n - b.n);
  let step = 0;
  for (const { s } of ordered) {
    if (s.step !== step) {
      step = s.step;
      out.push(`-- ${step}. ${STEPS[s.step]}`);
    }
    const note = notes.get(s);
    if (note) out.push(note);
    out.push(s.hold && !options.includeDestructive ? commentOut(s.sql, number.get(s.hold) ?? 0) : s.sql, "");
  }
  return finish(out);
}
