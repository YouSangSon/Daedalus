import { build, defineConfig, type Plugin, type PreviewServer, type ViteDevServer } from "vite";
import react from "@vitejs/plugin-react";
// @ts-expect-error type error without @types/node package
import { readFileSync } from "node:fs";
// @ts-expect-error type error without @types/node package
import process from "node:process";
const host = process.env.TAURI_DEV_HOST;

// Excalidraw의 워커 파일은 자기 주소로 워커를 띄운다. 그 파일이 앱 진입 파일을 불러오면
// 워커 안에서 앱 전체가 실행되다 `document` 오류로 멈추고, 메인 스레드로 대신 그린다. 그런 빌드는 멈춘다.
const workersStayOffEntry: Plugin = {
  name: "workers-stay-off-entry",
  generateBundle(_, bundle) {
    const chunks = new Map(Object.values(bundle).flatMap((o) => (o.type === "chunk" ? [[o.fileName, o] as const] : [])));
    for (const worker of chunks.values()) {
      if (!/-worker\.chunk-/.test(worker.fileName)) continue;
      const seen = new Set<string>();
      const todo = [...worker.imports];
      while (todo.length) {
        const file = todo.pop()!;
        if (seen.has(file)) continue;
        seen.add(file);
        const chunk = chunks.get(file);
        if (chunk?.isEntry) this.error(`${worker.fileName}가 앱 진입 파일 ${file}을 불러옵니다. vite.config.ts의 codeSplitting 그룹을 고치세요.`);
        todo.push(...(chunk?.imports ?? []));
      }
    }
  },
};

// draw.io의 첫 화면에 앱의 스크립트(src/drawio/frame.ts)를 끼운다. 그 창은 앱과 출처가 달라 앱이 바깥에서 넣을 수 없다(DESIGN 43).
const drawioPage = () => {
  const html: string = readFileSync("public/drawio/index.html", "utf8");
  const first = '<script src="js/bootstrap.js"></script>';
  if (!html.includes(first)) throw new Error("public/drawio/index.html에 스크립트를 끼울 자리가 없습니다. draw.io를 올렸다면 vite.config.ts의 drawioPage를 고치세요.");
  return html.replace(first, `<script src="js/daedalus.js"></script> <!-- Daedalus가 끼웠다 -->\n\t${first}`);
};
/** 앱의 조각 파일을 불러오지 않게 따로, 파일 하나로 묶는다. */
const drawioScript = async () => {
  const [{ output }] = (await build({
    configFile: false,
    publicDir: false,
    logLevel: "warn",
    build: { write: false, lib: { entry: "src/drawio/frame.ts", formats: ["iife"], name: "daedalus" } },
  })) as { output: { code: string }[] }[];
  return output[0].code;
};
const drawioFrame: Plugin = {
  name: "drawio-frame",
  async generateBundle() {
    this.emitFile({ type: "asset", fileName: "drawio/index.html", source: drawioPage() });
    this.emitFile({ type: "asset", fileName: "drawio/js/daedalus.js", source: await drawioScript() });
  },
  // 개발 서버는 설치본의 drawio 프로토콜(src-tauri/src/lib.rs)이 하는 일을 대신한다
  configureServer(server) {
    allowDetached(server);
    server.middlewares.use("/drawio/index.html", (_, res) => void res.setHeader("Content-Type", "text/html").end(drawioPage()));
    server.middlewares.use("/drawio/js/daedalus.js", async (_, res) => void res.setHeader("Content-Type", "text/javascript").end(await drawioScript()));
  },
  configurePreviewServer: (server) => allowDetached(server),
};
// 떼어 놓은 창에서는 자기 파일도 남의 출처라 허락이 있어야 글과 글꼴을 읽는다
function allowDetached(server: ViteDevServer | PreviewServer) {
  server.middlewares.use("/drawio/", (_, res, next) => (res.setHeader("Access-Control-Allow-Origin", "*"), next()));
}

// https://vite.dev/config/
export default defineConfig(() => ({
  plugins: [react(), workersStayOffEntry, drawioFrame],
  // 파서 Worker가 코드 분할을 쓸 수 있게 ES 모듈로 만든다.
  worker: { format: "es" as const },
  build: {
    // 이보다 낮으면 light-dark()를 변수로 바꿔 쓴다. 그러면 ERD를 내보낼 때 밝은 색으로 되돌리지 못한다(DESIGN 37).
    cssTarget: ["safari17.5", "chrome123"],
    rolldownOptions: {
      output: {
        codeSplitting: {
          // Excalidraw 본체와 워커(미니맵, 글꼴 줄이기)가 함께 쓰는 도우미. 그냥 두면 앱 진입 파일에 합쳐진다.
          // shortcut: 0.18.0-0d9da45의 청크 이름을 적었다. Excalidraw를 올려 이름이 바뀌면 workersStayOffEntry가 빌드를 멈추니 그때 고친다.
          groups: [{ name: "excalidraw-worker-shared", test: /@excalidraw[\\/]excalidraw[\\/]dist[\\/]prod[\\/]chunk-(SRAX5OIU|A66AFZZU)\.js$/ }],
        },
      },
    },
  },

  // Vite options tailored for Tauri development and only applied in `tauri dev` or `tauri build`
  //
  // 1. prevent Vite from obscuring rust errors
  clearScreen: false,
  // 2. tauri expects a fixed port, fail if that port is not available
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host
      ? {
          protocol: "ws",
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      // 3. tell Vite to ignore watching `src-tauri`
      ignored: ["**/src-tauri/**"],
    },
  },
}));
