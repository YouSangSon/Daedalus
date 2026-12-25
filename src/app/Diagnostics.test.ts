import { expect, it } from "vitest";
import { diagnosticsText } from "./Diagnostics";

it("진단 정보에는 문서와 폴더의 이름이 없다", () => {
  const text = diagnosticsText({
    versions: "Daedalus 0.1.6 aarch64, macOS 26, WebView 1",
    tabs: ["비밀회사/급여.dbml", "secret/board.excalidraw"],
    docs: [{ path: "비밀회사/급여.dbml", kind: "erd" }, { path: "a.drawio", kind: "drawio" }],
    skipped: 2, view: "1280x820", settings: "어둡게", crashed: true,
  });
  expect(text).not.toMatch(/비밀회사|급여|secret|board\.|a\.drawio/);
  expect(text).toContain("ERD 1");
  expect(text).toContain("읽지 못한 폴더 2");
  expect(text).toContain("비정상으로 끝남");
});
