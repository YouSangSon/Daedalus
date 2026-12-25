// 앱에 든 오픈소스를 dist-licenses에 두 가지로 적는다: 라이선스 고지(THIRD-PARTY-NOTICES.txt, DESIGN 41)와 SBOM(sbom.cdx.json). pnpm build가 부른다.
import { execFileSync, execSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { crates as lockedCrates, npmPackages } from "./lockfiles.mjs";
import { npmEdges, purl, sbom } from "./sbom.mjs";

process.chdir(join(dirname(fileURLToPath(import.meta.url)), ".."));
const NAMED = /^(licen[cs]e|copying|notice|unlicense)/i;
const textsIn = (dir) =>
  readdirSync(dir, { withFileTypes: true })
    .filter((f) => f.isFile() && NAMED.test(f.name))
    .map((f) => readFileSync(join(dir, f.name), "utf8").replace(/\r\n/g, "\n").trim());

const pnpm = (command) => JSON.parse(execSync(`pnpm ${command}`, { encoding: "utf8", maxBuffer: 1e8 }));
const npm = Object.values(pnpm("licenses list --prod --json"))
  .flat()
  .flatMap((p) =>
    p.paths.map((dir, i) => {
      const version = p.versions[i] ?? p.versions[0];
      return { name: p.name, version, license: p.license, url: p.homepage, publisher: p.author, purl: purl("npm", p.name, version), texts: textsIn(dir) };
    }),
  );

// 이 컴퓨터용 앱에 들어가는 크레이트만
const rustc = execFileSync("rustc", ["-vV"], { encoding: "utf8" });
const [host, rustVersion] = ["host", "release"].map((key) => new RegExp(`${key}: (.+)`).exec(rustc)[1]);
const cargo = JSON.parse(
  execFileSync("cargo", ["metadata", "--format-version", "1", "--locked", "--filter-platform", host, "--manifest-path", "src-tauri/Cargo.toml"], { encoding: "utf8", maxBuffer: 1e9 }),
);
const used = new Set(cargo.resolve.nodes.map((n) => n.id));
const crates = cargo.packages
  .filter((p) => used.has(p.id) && p.source)
  .map((p) => ({
    name: p.name,
    version: p.version,
    license: p.license ?? "Unknown",
    url: p.repository,
    publisher: p.authors.join(", "),
    purl: purl("cargo", p.name, p.version),
    texts: textsIn(dirname(p.manifest_path)),
  }));

// 패키지 목록에 나오지 않는 것
const text = (name) => readFileSync(`scripts/licenses/${name}.txt`, "utf8").trim();
const drawioVersion = readFileSync("public/drawio/VERSION", "utf8").trim();
const drawio = {
  name: "draw.io",
  version: drawioVersion,
  license: "Apache-2.0",
  url: "https://github.com/jgraph/drawio",
  publisher: "JGraph",
  purl: purl("github", "jgraph/drawio", `v${drawioVersion}`),
  sha: /^SHA256=(.+)/m.exec(readFileSync("scripts/fetch-drawio.sh", "utf8"))[1],
  texts: textsIn("node_modules/@dbml/core"), // 같은 Apache-2.0 전문
};
const rust = {
  name: "Rust 표준 라이브러리",
  version: rustVersion,
  license: "MIT OR Apache-2.0",
  url: "https://github.com/rust-lang/rust",
  publisher: "The Rust Project",
  purl: purl("github", "rust-lang/rust", rustVersion),
  texts: [text("rust")],
};
const fonts = [
  ...["Excalifont", "Virgil", "Xiaolai", "Nunito", "Lilita One", "Cascadia Code", "Assistant", "Liberation Sans"].map((name) => ({
    name: `글꼴 ${name}`,
    license: "OFL-1.1",
    url: "https://github.com/excalidraw/excalidraw/tree/master/packages/excalidraw/fonts",
    purl: purl("generic", name),
    texts: [text("OFL-1.1")],
  })),
  { name: "글꼴 Comic Shanns", license: "MIT", url: "https://github.com/shannpersand/comic-shanns", purl: purl("generic", "Comic Shanns"), texts: [text("comic-shanns")] },
];

const title = (p) => (p.version ? `${p.name} ${p.version}` : p.name);
const all = [drawio, rust, ...fonts, ...[...npm, ...crates].sort((a, b) => title(a).localeCompare(title(b), "en"))];
if (npm.length < 50 || crates.length < 50) throw new Error(`의존성을 다 읽지 못했습니다: npm ${npm.length}, crates ${crates.length}`);

// 같은 전문은 한 번만 싣고 번호로 가리킨다
const numbers = new Map();
const number = (text) => numbers.get(text) ?? (numbers.set(text, numbers.size + 1), numbers.size);
const list = all.map((p) => {
  const refs = p.texts.map((t) => `[${number(t)}]`).join(" ");
  return `${title(p)}\n  ${p.license === "Unknown" ? "파일 참고" : p.license}${refs && `, 전문 ${refs}`}${p.url ? `\n  ${p.url}` : ""}`;
});
const bodies = [...numbers].map(([text, n]) => `${"=".repeat(72)}\n[${n}]\n\n${text}`);
mkdirSync("dist-licenses", { recursive: true });
writeFileSync(
  "dist-licenses/THIRD-PARTY-NOTICES.txt",
  `Daedalus에 들어 있는 오픈소스\n\n각 소스 코드는 적힌 주소에서 받을 수 있습니다.\n\n${list.join("\n\n")}\n\n${bodies.join("\n\n")}\n`,
);

// SBOM. 의존 관계는 pnpm과 cargo가 푼 것을 그대로 옮긴다
const conf = JSON.parse(readFileSync("src-tauri/tauri.conf.json", "utf8"));
const app = {
  name: conf.productName,
  version: conf.version,
  publisher: conf.bundle.publisher,
  purl: purl("github", "yousangson/daedalus", `v${conf.version}`),
  platform: host,
  parts: [{ type: "application", name: "daedalus-mcp", version: conf.version }],
};
const npmRef = (name) => npm.find((p) => p.name === name).purl;
const crateRef = new Map(cargo.packages.map((p) => [p.id, p.source ? purl("cargo", p.name, p.version) : app.purl]));
const edges = npmEdges(app.purl, pnpm("list --prod --json --depth Infinity")[0]);
for (const { id, dependencies } of cargo.resolve.nodes) (edges[crateRef.get(id)] ??= []).push(...dependencies.map((d) => crateRef.get(d)));
edges[app.purl].push(drawio.purl, rust.purl);
edges[npmRef("@excalidraw/excalidraw")].push(...fonts.map((p) => p.purl));
const hashes = new Map([
  ...npmPackages().map((p) => [purl("npm", p.name, p.version), p.sha512]),
  ...lockedCrates().map((p) => [purl("cargo", p.name, p.version), p.sha256]),
]);
const parts = all.map((p) => ({ sha: hashes.get(p.purl), ...p }));
// 이 셋은 DOMPurify, HarfBuzz, EMF 같은 다른 라이브러리를 한 파일로 합쳐 담고 있다
const opaque = [drawio.purl, npmRef("@excalidraw/excalidraw"), npmRef("elkjs")];
writeFileSync("dist-licenses/sbom.cdx.json", `${JSON.stringify(sbom(app, parts, edges, opaque), null, 1)}\n`);
console.log(`라이선스 고지와 SBOM: 구성요소 ${all.length}개, 전문 ${numbers.size}개`);
