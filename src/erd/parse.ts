// DBML 텍스트 → ErdModel 또는 오류 목록. DBML 컴파일러를 아는 유일한 모듈이다 (DESIGN 7).
// @dbml/core 대신 그 안의 DBML 컴파일러 @dbml/parse만 쓴다. @dbml/core는 SQL 파서(ANTLR) 때문에 Worker가 15.7MB가 된다(M2 측정).
import {
  BlockExpressionNode,
  Compiler,
  DEFAULT_ENTRY,
  ElementKind,
  FunctionApplicationNode,
  MemoryProjectLayout,
  PrefixExpressionNode,
  type Column,
  type Database,
  type ElementDeclarationNode,
  type SyntaxNode,
  type TablePartial,
} from "@dbml/parse";
import { DEFAULT_SCHEMA, EMPTY_MODEL, type Cardinality, type ErdGroup, type ErdModel, type ErdNote, type ErdRef, type ErdTable, type ErdView } from "./model.ts";
import { MULTI_FILE, multiFileError } from "./multiFile.ts";

export interface DbmlDiagnostic {
  from: { line: number; column: number }; // 1부터 센다
  to: { line: number; column: number };
  message: string;
}

// partial을 펼쳐 생기는 열과 관계의 상한. 몇 KB짜리 문서가 수백만 열이 되면, 평면도가 미리보기를 그리려고 읽는 것만으로 화면이 죽는다.
// 표 1000개에 열 50개짜리 partial을 넣은 만큼이다. 테이블에 직접 적은 열은 세지 않는다
const MAX_PARTIAL_COLUMNS = 50_000;
const MAX_PARTIAL_REFS = 5_000; // 컴파일러가 관계를 서로 견주어, 2만 개면 1분 넘게 걸린다

export type ParseResult = { ok: true; model: ErdModel } | { ok: false; diagnostics: DbmlDiagnostic[] };

export function parseDbml(text: string): ParseResult {
  const layout = new MemoryProjectLayout();
  layout.setSource(DEFAULT_ENTRY, text);
  const compiler = new Compiler(layout);
  const large = partialOverflow(compiler);
  if (large) return { ok: false, diagnostics: [large] };
  const errors = compiler.parse.errors(DEFAULT_ENTRY);
  if (errors.length > 0) {
    const multiFile = multiFileError(errors);
    return { ok: false, diagnostics: (multiFile ? [multiFile] : errors).map((e) => ({ ...range(e.nodeOrToken), message: multiFile ? MULTI_FILE : e.diagnostic })) };
  }
  const db = compiler.parse.rawDb(DEFAULT_ENTRY);
  if (!db) return { ok: true, model: EMPTY_MODEL };

  const idOf = (schemaName: string | null | undefined, tableName: string) => `${schemaName ?? DEFAULT_SCHEMA}.${tableName}`;

  const partials = new Map(db.tablePartials.map((p) => [p.name, p]));
  const merged = db.tables.map((table) => ({ table, ...withPartials(table, partials) }));

  const tables: ErdTable[] = merged.map(({ table, fields, used }) => {
    // 복합 PK와 한 열짜리 UNIQUE는 indexes 블록에 적는다. 열에도 같은 표시를 붙인다.
    const indexed = (want: "pk" | "unique") =>
      new Set(
        [table, ...used]
          .flatMap((t) => t.indexes)
          .filter((index) => index[want] && (want === "pk" || index.columns.length === 1))
          .flatMap((index) => index.columns.filter((c) => c.type === "column").map((c) => c.value)),
      );
    const pk = indexed("pk");
    const unique = indexed("unique");
    return {
      id: idOf(table.schemaName, table.name),
      schema: table.schemaName ?? DEFAULT_SCHEMA,
      name: table.name,
      headerColor: table.headerColor || [...used].reverse().find((p) => p.headerColor)?.headerColor || undefined,
      note: table.note?.value || [...used].reverse().find((p) => p.note)?.note?.value || undefined,
      columns: fields.map(({ field }) => ({
        name: field.name,
        type: field.type.type_name,
        pk: Boolean(field.pk) || pk.has(field.name),
        notNull: Boolean(field.not_null),
        unique: Boolean(field.unique) || unique.has(field.name),
        increment: Boolean(field.increment),
        note: field.note?.value || undefined,
      })),
    };
  });

  // 별칭(Table users as U)은 컴파일러가 이미 실제 테이블 이름으로 바꿔 둔다.
  const refs: ErdRef[] = db.refs.map((ref, i) => {
    const [a, b] = ref.endpoints.map((end) => ({
      table: idOf(end.schemaName, end.tableName),
      columns: end.fieldNames,
      cardinality: end.relation as Cardinality,
    }));
    return {
      id: `ref-${i}`,
      ends: [a, b],
      name: ref.name || undefined,
      color: ref.color || undefined,
      onDelete: ref.onDelete || undefined,
      onUpdate: ref.onUpdate || undefined,
      note: ref.note?.value || undefined,
    };
  });
  // partial 열의 인라인 관계는 db.refs에 없다. partial을 쓴 테이블마다 따로 만든다.
  for (const { table, fields } of merged) {
    for (const { field } of fields.filter((f) => f.fromPartial)) {
      for (const inline of field.inline_refs) {
        const [own, other] = inlineCardinality(inline.relation);
        refs.push({
          id: `ref-${refs.length}`,
          ends: [
            { table: idOf(table.schemaName, table.name), columns: [field.name], cardinality: own },
            { table: idOf(inline.schemaName, inline.tableName), columns: inline.fieldNames, cardinality: other },
          ],
        });
      }
    }
  }

  const groups: ErdGroup[] = db.tableGroups.map((g) => ({
    name: g.name ?? "",
    tables: g.tables.map((t) => idOf(t.schemaName, t.name)),
    color: g.color || undefined,
    note: g.note?.value || undefined,
  }));
  // shortcut: `Note a.todo`와 `Note b.todo`는 파서가 스키마 없이 같은 이름으로 주어 첫 메모만 쓴다, 스키마별 메모가 필요해지면 이름에 스키마를 붙인다
  const notes: ErdNote[] = db.notes
    .filter((n, i, all) => all.findIndex((m) => m.name === n.name) === i)
    .map((n) => ({ name: n.name, content: n.content, color: n.color || undefined }));
  const views = db.diagramViews.map((v) => resolveView(v.name, v.visibleEntities, tables, groups, notes));

  return { ok: true, model: { tables, refs, groups, notes, views } };
}

/** 컴파일러의 줄·칸은 0부터 센다. */
const range = ({ startPos, endPos }: Pick<SyntaxNode, "startPos" | "endPos">) => ({
  from: { line: startPos.line + 1, column: startPos.column + 1 },
  to: { line: endPos.line + 1, column: endPos.column + 1 },
});

/** partial을 펼친 크기가 상한을 넘으면 그 오류. SQL 내보내기와 마이그레이션도 펼치기 전에 부른다(exactDbml.ts) */
export function partialOverflow(compiler: Compiler): DbmlDiagnostic | undefined {
  const table = tooManyPartials(compiler);
  if (!table) return undefined;
  const message = `TablePartial을 펼치면 열이나 관계가 너무 많습니다(열 ${MAX_PARTIAL_COLUMNS}개, 관계 ${MAX_PARTIAL_REFS}개까지). partial의 열이나 partial을 쓰는 테이블을 줄여 주세요`;
  return { ...range(table), message };
}

/**
 * partial을 펼쳐 생기는 열이나 관계가 상한을 넘는 첫 테이블. 컴파일러는 오류를 찾으면서 이미 표마다 partial을 펼치므로 문법만 읽은 트리에서 어림한다.
 * 관계는 partial의 글에서 `ref:`를 센다.
 */
function tooManyPartials(compiler: Compiler): ElementDeclarationNode | undefined {
  const { ast } = compiler.parseFile(DEFAULT_ENTRY).getValue();
  const text = (node: SyntaxNode | undefined) => (node ? ast.source.slice(node.start, node.end) : "");
  const nameOf = (node: SyntaxNode | undefined) => text(node).replace(/^"|"$/g, "");
  const itemsOf = (e: ElementDeclarationNode) => (e.body instanceof BlockExpressionNode ? e.body.body : []);
  const sizes = new Map<string, { columns: number; refs: number }>();
  for (const e of ast.declarations) {
    if (e.isKind(ElementKind.TablePartial)) sizes.set(nameOf(e.name), { columns: itemsOf(e).length, refs: text(e).match(/\bref\s*:/gi)?.length ?? 0 });
  }
  let columns = 0;
  let refs = 0;
  return ast.declarations.find((e) => {
    for (const item of itemsOf(e)) {
      if (!(item instanceof FunctionApplicationNode && item.callee instanceof PrefixExpressionNode)) continue;
      const size = sizes.get(nameOf(item.callee.expression));
      columns += size?.columns ?? 0;
      refs += size?.refs ?? 0;
    }
    return columns > MAX_PARTIAL_COLUMNS || refs > MAX_PARTIAL_REFS;
  });
}

/**
 * 보기에 보이는 표와 메모를 정한다(DESIGN 26.2). 컴파일러는 칸마다 null(없음), [](별표 또는 적지 않음), 목록을 준다.
 * `Tables { users }`도 그룹·스키마 칸이 []라서 []를 늘 "전부"로 읽을 수 없다. 그래서 표는 세 칸이 모두 null이면 없음,
 * 모두 []이면 전부, 그 밖에는 목록이 든 칸만 합친다. 메모는 null이면 없음, []이면 전부다.
 */
function resolveView(name: string, v: Database["diagramViews"][number]["visibleEntities"], tables: ErdTable[], groups: ErdGroup[], notes: ErdNote[]): ErdView {
  const lists = [v.tables, v.tableGroups, v.schemas];
  let shown: Set<string>;
  if (lists.every((l) => l === null)) shown = new Set();
  else if (lists.every((l) => l?.length === 0)) shown = new Set(tables.map((t) => t.id));
  else {
    const groupNames = new Set(v.tableGroups?.map((g) => g.name));
    const schemas = new Set(v.schemas?.map((s) => s.name));
    shown = new Set([
      ...(v.tables ?? []).map((t) => `${t.schemaName ?? DEFAULT_SCHEMA}.${t.name}`),
      ...groups.filter((g) => groupNames.has(g.name)).flatMap((g) => g.tables),
      ...tables.filter((t) => schemas.has(t.schema)).map((t) => t.id),
    ]);
  }
  const noteNames = v.stickyNotes === null ? [] : v.stickyNotes.length === 0 ? notes.map((n) => n.name) : v.stickyNotes.map((n) => n.name);
  return { name, tables: tables.filter((t) => shown.has(t.id)).map((t) => t.id), notes: noteNames };
}

type RawTable = Database["tables"][number];

/**
 * TablePartial(`~이름`)은 컴파일러가 합치지 않고 따로 준다. 표시용으로 테이블에 합친다.
 * `order`는 본문에서 열과 `~이름`만 센 자리다. 같은 이름의 열은 테이블 자신의 것이, partial끼리는 나중 것이 이기고,
 * 이긴 정의가 나온 자리에 놓인다(@dbml/core와 같다. parse.reference.test.ts가 비교한다).
 */
function withPartials(table: RawTable, partials: Map<string, TablePartial>) {
  const uses = [...table.partials].sort((a, b) => a.order - b.order);
  const used = uses.map((u) => partials.get(u.name)).filter((p): p is TablePartial => p !== undefined);
  const body: { field: Column; fromPartial: boolean }[] = [];
  let own = 0;
  for (let pos = 0; pos < table.fields.length + uses.length; pos++) {
    const use = uses.find((u) => u.order === pos);
    if (use) partials.get(use.name)?.fields.forEach((field) => body.push({ field, fromPartial: true }));
    else body.push({ field: table.fields[own++], fromPartial: false });
  }
  const winner = new Map<string, (typeof body)[number]>();
  for (const entry of body) {
    const prev = winner.get(entry.field.name);
    if (!prev || prev.fromPartial) winner.set(entry.field.name, entry);
  }
  return { fields: body.filter((entry) => winner.get(entry.field.name) === entry), used };
}

/** 인라인 관계 "열 OP 대상"의 양 끝 표시. 기호 앞뒤의 `?`는 그쪽이 없어도 된다는 뜻이다(0..). */
function inlineCardinality(op: string): [Cardinality, Cardinality] {
  const base = op.replace(/\?/g, "");
  const end = (many: boolean, optional: boolean): Cardinality => (many ? (optional ? "0..*" : "*") : optional ? "0..1" : "1");
  return [end(base === ">" || base === "<>", op.startsWith("?")), end(base === "<" || base === "<>", op.endsWith("?"))];
}
