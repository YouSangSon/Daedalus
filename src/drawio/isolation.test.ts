// 앱의 CSP와, draw.io를 앱과 다른 출처에 떼어 두는 주소들 (DESIGN 11, 43). 느슨해지면 여기서 실패한다.
import { describe, expect, it } from "vitest";
import cargo from "../../src-tauri/Cargo.toml?raw";
import rust from "../../src-tauri/src/lib.rs?raw";
import config from "../../src-tauri/tauri.conf.json";
import windows from "../../src-tauri/tauri.windows.conf.json";
import page from "../../index.html?raw";
import editor from "./DrawioEditor.tsx?raw";
import { editorUrl } from "./drawioFile";

const directives = (csp: string) => Object.fromEntries(csp.split("; ").map((d) => [d.split(" ")[0], d.split(" ").slice(1)]));
const app = directives(config.app.security.csp);
const DRAWIO = ["drawio:", "http://drawio.sandbox.localhost"]; // macOS, Windows

describe("앱의 CSP", () => {
  it("앱이 준 스크립트만 돈다", () => {
    expect(app["default-src"]).toEqual(["'self'"]);
    expect(app["script-src"] ?? app["default-src"]).toEqual(["'self'"]);
    expect(app["worker-src"]).toEqual(["'self'", "blob:"]);
    expect([app["object-src"], app["base-uri"], app["form-action"]]).toEqual([["'none'"], ["'none'"], ["'none'"]]);
  });

  it("밖으로는 새 버전 확인만 나간다", () => {
    const outside = Object.values(app).flat().filter((source) => !/^('.*'|data:|blob:|ipc:|http:\/\/ipc\.localhost)$/.test(source) && !DRAWIO.includes(source));
    expect(outside).toEqual([`https://api.github.com/repos/YouSangSon/Daedalus/releases/latest`]);
    expect(app["connect-src"]).toContain(outside[0]);
  });

  it("첫 화면에 스타일이나 스크립트를 바로 적지 않는다", () => {
    // 적으면 Tauri가 CSP에 nonce를 넣고, 그러면 'unsafe-inline'이 꺼져 편집기가 만드는 스타일이 설치본에서만 막힌다 (DESIGN 10.1)
    expect(page).not.toMatch(/<style|\sstyle=|<script(?![^>]*\ssrc=)/);
  });

  it("설정과 빌드가 CSP를 끄거나 앱 명령을 더 열지 않는다", () => {
    expect(Object.keys(config.app.security)).toEqual(["csp"]);
    expect(config.app).not.toHaveProperty("withGlobalTauri");
    expect(Object.keys(windows.app)).toEqual(["windows"]);
    expect(cargo).toMatch(/^tauri = \{ version = "2", features = \[\] \}$/m); // devtools를 켜지 않는다
  });
});

describe("떼어 놓은 draw.io", () => {
  it("설치본에서는 앱과 다른 출처에서 띄운다", () => {
    const query = editorUrl({ protocol: "http:", hostname: "localhost" }).slice("/drawio/index.html".length); // 개발 서버
    expect(query).toContain("suppressNewWindows=1");
    expect(editorUrl({ protocol: "tauri:", hostname: "localhost" })).toBe(`drawio://localhost/drawio/index.html${query}`);
    expect(editorUrl({ protocol: "http:", hostname: "tauri.localhost" })).toBe(`http://drawio.sandbox.localhost/drawio/index.html${query}`);
  });

  it("앱은 draw.io만 iframe으로 띄우고, 그 창은 출처가 없다", () => {
    expect(app["frame-src"]).toEqual(DRAWIO);
    expect(editor.match(/sandbox="[^"]*"/g)).toEqual(['sandbox="allow-scripts"']); // allow-same-origin을 더하면 앱 명령에 닿는다
  });

  it("draw.io 화면의 CSP는 자기 파일만 받는다", () => {
    const csp = directives(/const DRAWIO_CSP: &str = "([^"]*)";/.exec(rust)![1].replace(/\\\s*/g, ""));
    expect(csp).toEqual({
      sandbox: ["allow-scripts"],
      "default-src": DRAWIO,
      "img-src": [...DRAWIO, "data:", "blob:"],
      "font-src": [...DRAWIO, "data:"],
      "style-src": [...DRAWIO, "'unsafe-inline'"],
      "frame-src": ["'none'"],
      "object-src": ["'none'"],
      "base-uri": ["'none'"],
      "form-action": ["'none'"],
    });
  });
});
