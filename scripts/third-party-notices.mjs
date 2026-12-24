// 앱에 든 오픈소스의 라이선스 고지를 dist-licenses/THIRD-PARTY-NOTICES.txt로 모은다(DESIGN 41). pnpm build가 부른다.
import { execFileSync, execSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

process.chdir(join(dirname(fileURLToPath(import.meta.url)), ".."));
const NAMED = /^(licen[cs]e|copying|notice|unlicense)/i;
const textsIn = (dir) =>
  readdirSync(dir, { withFileTypes: true })
    .filter((f) => f.isFile() && NAMED.test(f.name))
    .map((f) => readFileSync(join(dir, f.name), "utf8").replace(/\r\n/g, "\n").trim());

const npm = Object.values(JSON.parse(execSync("pnpm licenses list --prod --json", { encoding: "utf8", maxBuffer: 1e8 })))
  .flat()
  .flatMap((p) => p.paths.map((dir, i) => ({ name: `${p.name} ${p.versions[i] ?? p.versions[0]}`, license: p.license, url: p.homepage, texts: textsIn(dir) })));

// 이 컴퓨터용 앱에 들어가는 크레이트만
const host = /host: (.+)/.exec(execFileSync("rustc", ["-vV"], { encoding: "utf8" }))[1];
const cargo = JSON.parse(
  execFileSync("cargo", ["metadata", "--format-version", "1", "--locked", "--filter-platform", host, "--manifest-path", "src-tauri/Cargo.toml"], { encoding: "utf8", maxBuffer: 1e9 }),
);
const used = new Set(cargo.resolve.nodes.map((n) => n.id));
const crates = cargo.packages
  .filter((p) => used.has(p.id) && p.source)
  .map((p) => ({ name: `${p.name} ${p.version}`, license: p.license ?? "파일 참고", url: p.repository, texts: textsIn(dirname(p.manifest_path)) }));

// 패키지 목록에 나오지 않는 것
const ofl = readFileSync("scripts/licenses/OFL-1.1.txt", "utf8").trim();
const apache = textsIn("node_modules/@dbml/core");
const bundled = [
  { name: `draw.io ${readFileSync("public/drawio/VERSION", "utf8").trim()}`, license: "Apache-2.0", url: "https://github.com/jgraph/drawio", texts: apache },
  {
    name: "글꼴 Excalifont, Virgil, Xiaolai, Nunito, Lilita One, Cascadia Code, Assistant, Liberation Sans",
    license: "OFL-1.1",
    url: "https://github.com/excalidraw/excalidraw/tree/master/packages/excalidraw/fonts",
    texts: [ofl],
  },
  { name: "글꼴 Comic Shanns", license: "MIT", url: "https://github.com/shannpersand/comic-shanns", texts: [readFileSync("scripts/licenses/comic-shanns.txt", "utf8").trim()] },
];

const all = [...bundled, ...[...npm, ...crates].sort((a, b) => a.name.localeCompare(b.name, "en"))];
if (npm.length < 50 || crates.length < 50) throw new Error(`의존성을 다 읽지 못했습니다: npm ${npm.length}, crates ${crates.length}`);

// 같은 전문은 한 번만 싣고 번호로 가리킨다
const numbers = new Map();
const number = (text) => numbers.get(text) ?? (numbers.set(text, numbers.size + 1), numbers.size);
const list = all.map(({ name, license, url, texts }) => {
  const refs = texts.map((t) => `[${number(t)}]`).join(" ");
  return `${name}\n  ${license}${refs && `, 전문 ${refs}`}${url ? `\n  ${url}` : ""}`;
});
const bodies = [...numbers].map(([text, n]) => `${"=".repeat(72)}\n[${n}]\n\n${text}`);
mkdirSync("dist-licenses", { recursive: true });
writeFileSync(
  "dist-licenses/THIRD-PARTY-NOTICES.txt",
  `Daedalus에 들어 있는 오픈소스\n\n각 소스 코드는 적힌 주소에서 받을 수 있습니다.\n\n${list.join("\n\n")}\n\n${bodies.join("\n\n")}\n`,
);
console.log(`라이선스 고지: 구성요소 ${all.length}개, 전문 ${numbers.size}개`);
