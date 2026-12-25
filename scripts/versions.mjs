// 버전을 적은 곳이 모두 같은지, CHANGELOG에 그 버전이 있는지 본다. 버전 태그에서 돌면 태그와도 비교한다.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const READ = {
  "package.json": (text) => JSON.parse(text).version,
  "src-tauri/tauri.conf.json": (text) => JSON.parse(text).version,
  "src-tauri/Cargo.toml": (text) => /^version = "(.+)"$/m.exec(text)?.[1],
  "src-tauri/Cargo.lock": (text) => /^name = "daedalus"\nversion = "(.+)"$/m.exec(text)?.[1],
  // 따옴표가 없으면 빌드할 때 넣는 이름이다
  "mcp/server.mjs": (text) => /serverInfo: \{[^}]*version: ("?[\w.-]+"?)/.exec(text)?.[1],
};
export const SOURCES = Object.keys(READ);

export function mismatches(files, tag) {
  const want = READ["package.json"](files["package.json"]);
  const found = SOURCES.map((file) => [file, READ[file](files[file])]);
  const problems = found
    .filter(([file, got]) => (file === "mcp/server.mjs" && got ? got.startsWith('"') && got !== `"${want}"` : got !== want))
    .map(([file, got]) => `${file}: ${got ?? "버전을 찾지 못했습니다"} (package.json은 ${want})`);
  if (tag && tag !== `v${want}`) problems.push(`태그 ${tag}: 앱의 버전은 ${want}입니다`);
  if (!new RegExp(`^## \\[${want.replaceAll(".", "\\.")}\\] - \\d{4}-\\d\\d-\\d\\d$`, "m").test(files["CHANGELOG.md"])) problems.push(`CHANGELOG.md: "## [${want}] - 날짜" 제목이 없습니다`);
  return problems;
}

if (import.meta.main) {
  process.chdir(join(dirname(fileURLToPath(import.meta.url)), ".."));
  const files = Object.fromEntries([...SOURCES, "CHANGELOG.md"].map((file) => [file, readFileSync(file, "utf8")]));
  const problems = mismatches(files, process.env.GITHUB_REF_TYPE === "tag" ? process.env.GITHUB_REF_NAME : undefined);
  console.log(problems.join("\n") || `버전이 모두 ${JSON.parse(files["package.json"]).version}입니다`);
  process.exitCode = problems.length ? 1 : 0;
}
