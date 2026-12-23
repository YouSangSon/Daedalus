// SQL 가져오기·내보내기와 ERD 이미지 (DESIGN 9).
// @dbml/core는 SQL 방언 파서 때문에 15MB가 넘어(M2 측정) 버튼을 누를 때 처음 불러온다.
import { toSvg } from "html-to-image";
import type { Rect } from "@xyflow/react";
import type { NormalizedModel } from "@dbml/core";
import { assertIndexType } from "./migrate/snapshot.ts";
import { inBlock } from "./migrate/sql/oracle.ts";

export type SqlDialect = "postgres" | "mysql" | "mssql" | "oracle";
export type SqlSource = SqlDialect | "snowflake";

export const SQL_DIALECTS: { value: SqlDialect; label: string }[] = [
  { value: "postgres", label: "PostgreSQL" },
  { value: "mysql", label: "MySQL" },
  { value: "mssql", label: "SQL Server" },
  { value: "oracle", label: "Oracle" },
];
export const SQL_SOURCES: { value: SqlSource; label: string }[] = [...SQL_DIALECTS, { value: "snowflake", label: "Snowflake" }];

const loadCore = () => import("@dbml/core");

/** @dbml/core의 오류({ diags: [{ message|text, location }] })를 한 줄로 바꾼다. ANTLR 오류는 기대 토큰 목록이 길어 자른다. */
export function describeError(e: unknown): string {
  const diag = (e as { diags?: { message?: string; text?: string; location?: { start?: { line?: number } } }[] })?.diags?.[0];
  const text = diag ? `${diag.location?.start?.line ?? "?"}번째 줄: ${diag.message ?? diag.text ?? ""}` : e instanceof Error ? e.message : String(e);
  return text.length > 200 ? `${text.slice(0, 200)}…` : text;
}

type Core = Awaited<ReturnType<typeof loadCore>>;
// @dbml/core는 이름을 이스케이프하지 않고 따옴표로 감싸기만 한다. 이 문자가 이름에 있으면 이름이 끊겨 나머지가 SQL이 된다
const CLOSES_NAME: Record<SqlDialect, string> = { postgres: '"', mysql: "`", mssql: "]", oracle: '"' };

/** 내보내면 뜻이 바뀌는 이름·인덱스 종류·예시 데이터(records)를 막는다. 백틱으로 적은 식과 타입은 사용자가 쓴 SQL이라 그대로 둔다 */
function assertExportable(m: NormalizedModel, dialect: SqlDialect, { isNumericType, isBinaryType }: Core) {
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
  // @dbml/core는 숫자·이진 컬럼의 값을 따옴표 없이 쓴다
  for (const r of Object.values(m.records)) {
    if (r.example) continue; // 내보내지 않는다
    for (const { value, type } of r.values.flat()) {
      if (value === null || type === "expression") continue;
      const ok = isNumericType(type)
        ? /^(true|false)$/i.test(String(value)) || (String(value).trim() !== "" && Number.isFinite(Number(value)))
        : !isBinaryType(type) || (dialect !== "oracle" && dialect !== "mssql") || /^[0-9a-f]*$/i.test(String(value));
      if (!ok) throw new Error(`${r.tableName}의 예시 데이터 ${JSON.stringify(value)}는 ${type} 값이 아니라서 내보낼 수 없습니다`);
    }
  }
}

/** @dbml/core는 PostgreSQL 컬럼 타입 자리의 enum 이름을 공백·대문자가 있을 때만 따옴표로 감싼다. "user-status" 같은 이름도 감싸게 한다 */
function quoteEnumTypes(m: NormalizedModel) {
  const plain = (name: string) => /^[\p{L}_][\p{L}\p{N}_$]*$/u.test(name);
  for (const { enumId, type } of Object.values(m.fields)) {
    if (!enumId) continue;
    if (type.schemaName && type.schemaName !== "public") {
      if (!plain(type.schemaName) || !plain(type.type_name)) type.originalTypeName = type.type_name; // 있으면 스키마와 이름을 모두 감싼다
    } else if (!plain(type.type_name) && !/[\sA-Z]/.test(type.type_name)) type.type_name = `"${type.type_name}"`;
  }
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
    assertExportable(model, dialect, core);
    if (dialect === "postgres") quoteEnumTypes(model);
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

const PADDING = 40;
// shortcut: PNG 픽셀 수 상한을 어림으로 정했다(RGBA 256MB). 넘으면 배율을 낮춘다. WKWebView에서 2900×21900 캔버스까지 확인했다.
const MAX_PNG_PIXELS = 64_000_000;
// 보이지 않는 요소(연결 핸들, 관계선의 클릭 영역)와 메모의 크기 조정 손잡이는 그림에서 뺀다. html-to-image가 요소마다 계산된 스타일 약 400개를 복사해
// 요소 하나가 SVG에서 약 9KB가 되므로, 테이블이 많을수록 이것이 PNG 한계(아래)를 좌우한다.
const isInvisible = (node: Node) =>
  node instanceof Element &&
  ["react-flow__handle", "react-flow__edge-interaction", "react-flow__resize-control"].some((c) => node.classList.contains(c));

/** React Flow의 `.react-flow__viewport`를 노드 범위만큼 잘라 그린다(React Flow 공식 예제 방식). 현재 화면 이동·확대와 무관하다. */
export async function renderErdImage(viewport: HTMLElement, bounds: Rect, kind: "png" | "svg"): Promise<Uint8Array> {
  const width = Math.ceil(bounds.width + PADDING * 2);
  const height = Math.ceil(bounds.height + PADDING * 2);
  const options = {
    width,
    height,
    skipFonts: true, // 시스템 글꼴만 쓴다. 글꼴을 받아 오려는 요청을 CSP가 막지 않게 아예 하지 않는다
    filter: (node: HTMLElement) => !isInvisible(node),
    style: { width: `${width}px`, height: `${height}px`, transform: `translate(${PADDING - bounds.x}px, ${PADDING - bounds.y}px) scale(1)` },
  };
  // 화면이 어두워도 그림은 밝은 색으로 만든다. 화면이 번쩍이지 않게 창 밖의 복사본에 밝은 색을 입혀 그린다(DESIGN 37).
  const flow = viewport.closest(".react-flow")!;
  const stage = flow.parentElement!.cloneNode() as HTMLElement;
  const light = stage.appendChild(flow.cloneNode() as HTMLElement);
  const copy = light.appendChild(viewport.cloneNode(true) as HTMLElement);
  stage.style.cssText = `position: fixed; left: -100000px; top: 0; width: ${width}px; height: ${height}px`;
  light.style.colorScheme = "light";
  light.style.color = "var(--ink)"; // 물려받는 글자색은 이미 어두운 화면의 색으로 정해져 있다
  document.body.append(stage);
  const svgUrl = await toSvg(copy, options).finally(() => stage.remove());
  // 흰 바탕은 SVG 맨 앞에 깐다. html-to-image의 backgroundColor는 위에서 옮긴(translate) 요소에 칠해져, 옮긴 만큼 가장자리가 투명하게 남았다.
  // 색 이름(--ink 등)은 이미 색으로 풀려 있는데 요소마다 모두 복사된다. SVG의 1/3을 넘어 PNG 한계(아래)에 일찍 닿으므로 뺀다. &quot; 같은 표기의 ;은 값의 끝이 아니다.
  const svg = decodeURIComponent(svgUrl.slice(svgUrl.indexOf(",") + 1))
    .replace(">", '><rect width="100%" height="100%" fill="#fff"/>')
    .replace(/ style="[^"]*"/g, (style) => style.replace(/--[\w-]+:(?:&[#\w]+;|[^;&"])*;/g, ""));
  if (kind === "svg") return new TextEncoder().encode(svg);
  return pngFromSvg(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`, width, height);
}

/** 이미 만든 SVG(data URL)를 캔버스에 그려 PNG로 만든다. html-to-image의 toBlob은 SVG를 한 번 더 만들고, 그리기 실패를 Event 그대로 넘긴다. */
async function pngFromSvg(svgUrl: string, width: number, height: number): Promise<Uint8Array> {
  const img = new Image();
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    // WKWebView는 약 64MB가 넘는 data URL을 불러오지 못한다(53MB 성공, 67MB 실패 측정). Blob URL은 foreignObject SVG를 그린 캔버스를 오염시켜 쓸 수 없다.
    // shortcut: 그보다 큰 다이어그램은 PNG를 포기하고 SVG를 권한다. 필요해지면 영역을 나눠 그린 뒤 이어 붙인다.
    img.onerror = () =>
      reject(new Error(`다이어그램이 커서 PNG로 그리지 못했습니다(SVG ${Math.round(svgUrl.length / 1048576)}MB). SVG로 내보내 주세요`));
    img.src = svgUrl;
  });
  const ratio = Math.min(2, Math.sqrt(MAX_PNG_PIXELS / (width * height)));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("PNG를 만들지 못했습니다");
  return new Uint8Array(await blob.arrayBuffer());
}
