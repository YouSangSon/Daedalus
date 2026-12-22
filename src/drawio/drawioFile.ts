// draw.io 편집기와 주고받는 내용 다루기 (DESIGN 10.1).

/** draw.io가 내보낸 내용을 파일 바이트로 바꾼다. PNG 같은 이미지는 base64 data URI로, SVG·XML·HTML은 글자 그대로 온다(draw.io saveData). */
export function exportBytes(data: string): Uint8Array {
  const head = /^data:[^,]*;base64,/.exec(data);
  if (!head) return new TextEncoder().encode(data);
  return Uint8Array.from(atob(data.slice(head[0].length)), (c) => c.charCodeAt(0));
}

/** 열기 전에 draw.io 그림인지 본다. 문제가 있으면 글로 돌려준다. 빈 파일은 새 그림으로 연다. */
export function drawioProblem(text: string): string | null {
  if (text.trim() === "") return null;
  const doc = new DOMParser().parseFromString(text, "application/xml");
  if (doc.getElementsByTagName("parsererror").length > 0) return "XML 오류";
  const root = doc.documentElement;
  if (root.nodeName === "mxGraphModel") return null;
  if (root.nodeName !== "mxfile") return `draw.io 그림이 아님(<${root.nodeName}>)`;
  // draw.io는 처음 보이는 페이지만 열 때 읽고 나머지는 고를 때 읽는데, 그때 그림이 아닌 페이지는 오류 없이 빈 페이지로 저장된다.
  // 압축하지 않은 페이지는 여기서 미리 본다. shortcut: 압축된 페이지가 풀린 뒤 그림이 아닌 경우는 보지 않는다. 그런 파일을 겪으면 DecompressionStream으로 풀어 본다.
  for (const page of Array.from(root.children)) {
    const first = page.nodeName === "diagram" ? page.firstElementChild : null;
    if (first && first.nodeName !== "mxGraphModel") return `"${page.getAttribute("name") ?? ""}" 페이지가 draw.io 그림이 아님(<${first.nodeName}>)`;
  }
  return null;
}
