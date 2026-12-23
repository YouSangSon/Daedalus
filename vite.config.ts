import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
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

// https://vite.dev/config/
export default defineConfig(() => ({
  plugins: [react(), workersStayOffEntry],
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
