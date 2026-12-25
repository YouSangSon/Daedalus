// SQL 형식 목록과 ERD 이미지 (DESIGN 9). SQL 변환은 sqlCore.ts가 한다.
import { toSvg } from "html-to-image";
import type { Rect } from "@xyflow/react";
import { MULTI_FILE, multiFileError } from "./multiFile.ts";

export type SqlDialect = "postgres" | "mysql" | "mssql" | "oracle";
export type SqlSource = SqlDialect | "snowflake";

export const SQL_DIALECTS: { value: SqlDialect; label: string }[] = [
  { value: "postgres", label: "PostgreSQL" },
  { value: "mysql", label: "MySQL" },
  { value: "mssql", label: "SQL Server" },
  { value: "oracle", label: "Oracle" },
];
export const SQL_SOURCES: { value: SqlSource; label: string }[] = [...SQL_DIALECTS, { value: "snowflake", label: "Snowflake" }];

/** @dbml/core의 오류({ diags: [{ message|text, location }] })를 한 줄로 바꾼다. ANTLR 오류는 기대 토큰 목록이 길어 자른다. */
export function describeError(e: unknown): string {
  const diags = (e as { diags?: { code?: number; message?: string; text?: string; location?: { start?: { line?: number } } }[] })?.diags ?? [];
  const multiFile = multiFileError(diags);
  const diag = multiFile ?? diags[0];
  const text = diag ? `${diag.location?.start?.line ?? "?"}번째 줄: ${multiFile ? MULTI_FILE : (diag.message ?? diag.text ?? "")}` : e instanceof Error ? e.message : String(e);
  return text.length > 200 ? `${text.slice(0, 200)}…` : text;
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
  copy.querySelectorAll(".selected").forEach((e) => e.classList.remove("selected")); // 고른 표시는 화면에만 둔다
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
