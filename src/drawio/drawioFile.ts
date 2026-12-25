// draw.io 편집기와 주고받는 내용 다루기 (DESIGN 10.1).

// 오프라인 1인용이라 클라우드 저장소·서비스 워커·플러그인·수식(math4는 받지 않는다)을 끄고, 저장·종료 버튼은 자동 저장이 대신한다.
// suppressNewWindows: 링크를 새 창으로 열지 않고 openLink로 알리게 한다. browser=0: 받지 않는 파일(open.html)을 띄우는 "브라우저에서 가져오기"를 뺀다.
const QUERY =
  "embed=1&proto=json&spin=1&stealth=1&lockdown=1&pwa=0&plugins=0&math=0&noSaveBtn=1&noExitBtn=1&saveAndExit=0&suppressNewWindows=1&browser=0&lang=ko&dark=auto";

/**
 * draw.io 화면의 주소. 설치본에서는 앱과 다른 출처에서 준다(src-tauri/src/lib.rs, DESIGN 43).
 * Windows의 이름에 점이 하나 더 있어야 Tauri가 앱의 주소로 보지 않는다. `drawio.localhost`이면 앱의 것으로 본다.
 */
export function editorUrl({ protocol, hostname }: Pick<Location, "protocol" | "hostname">) {
  const server = protocol === "tauri:" ? "drawio://localhost" : hostname === "tauri.localhost" ? "http://drawio.sandbox.localhost" : ""; // 개발 서버는 자기가 준다
  return `${server}/drawio/index.html?${QUERY}`;
}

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
