import { defineConfig } from "vite";

// MCP 서버를 의존성까지 파일 하나로 묶는다. 앱의 리소스로 들어가 저장소 없이 돈다(DESIGN 40).
export default defineConfig({
  publicDir: false,
  ssr: { noExternal: true },
  build: { ssr: "mcp/server.mjs", outDir: "dist-mcp", minify: true, rolldownOptions: { output: { entryFileNames: "daedalus-mcp.mjs", codeSplitting: false } } },
});
