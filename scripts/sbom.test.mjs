import { expect, it } from "vitest";
import { npmEdges, purl, sbom } from "./sbom.mjs";

const app = { name: "Daedalus", version: "1.2.3", publisher: "만든 이", purl: "pkg:github/a/daedalus@v1.2.3", platform: "x86_64-pc-windows-msvc", parts: [{ type: "application", name: "daedalus-mcp", version: "1.2.3" }] };
const react = { name: "react", version: "19.0.0", license: "MIT", url: "https://react.dev", publisher: "Meta <a@b.test>, c c@d.test", purl: "pkg:npm/react@19.0.0", sha: "ab".repeat(64) };
const font = { name: "글꼴 Virgil", license: "OFL-1.1", purl: "pkg:generic/Virgil" };
const crate = { name: "adler", version: "1.0.0", license: "MIT/Apache-2.0", purl: "pkg:cargo/adler@1.0.0", sha: "cd".repeat(32) };
const bom = sbom(app, [react, font, crate], { [app.purl]: [react.purl, crate.purl], [react.purl]: ["pkg:npm/없는것@1.0.0"] }, [font.purl]);

it("누가, 언제, 무엇으로, 어느 버전에 대해 만들었는지 적는다", () => {
  expect(bom).toMatchObject({ bomFormat: "CycloneDX", specVersion: "1.6", version: 1, serialNumber: expect.stringMatching(/^urn:uuid:[0-9a-f-]{36}$/) });
  expect(bom.metadata).toMatchObject({
    timestamp: expect.stringMatching(/^\d{4}-\d\d-\d\dT/),
    lifecycles: [{ phase: "build" }],
    manufacturer: { name: "만든 이" },
    component: { name: "Daedalus", version: "1.2.3", purl: app.purl, components: [{ name: "daedalus-mcp", version: "1.2.3" }] },
  });
  expect(bom.metadata.tools.components).toEqual([expect.objectContaining({ name: expect.any(String), version: "1.2.3" })]);
});

it("구성 요소마다 식별자, 버전, 라이선스, 해시를 적고 모르는 값은 모른다고 적는다", () => {
  expect(bom.components.map((c) => c.name)).toEqual(["react", "글꼴 Virgil", "adler"]);
  expect(bom.components[0]).toMatchObject({ version: "19.0.0", purl: "pkg:npm/react@19.0.0", publisher: "Meta, c", licenses: [{ expression: "MIT" }], hashes: [{ alg: "SHA-512", content: react.sha }] });
  expect(bom.components[1]).toMatchObject({ version: "unknown", publisher: "unknown", properties: [{ name: "daedalus:unknown", value: "hash" }] });
  expect(bom.components[2]).toMatchObject({ licenses: [{ expression: "MIT OR Apache-2.0" }], hashes: [{ alg: "SHA-256" }] });
  expect(sbom(app, [{ ...react, license: "Unknown" }], {}, []).components[0].licenses).toEqual([{ license: { name: "unknown" } }]);
});

it("의존 관계는 목록에 있는 것끼리만 잇고, 속을 다 모르는 것을 표시한다", () => {
  expect(bom.dependencies).toEqual([
    { ref: app.purl, dependsOn: [react.purl, crate.purl] },
    { ref: react.purl, dependsOn: [] },
  ]);
  expect(bom.compositions).toEqual([{ aggregate: "incomplete", assemblies: [font.purl] }]);
});

it("이름과 버전의 특별한 글자를 package-url 규칙대로 바꾼다", () => {
  expect(purl("npm", "@a/b", "1.0.0-rc.1")).toBe("pkg:npm/%40a/b@1.0.0-rc.1");
  expect(purl("cargo", "wasi", "0.14.7+wasi-0.2.4")).toBe("pkg:cargo/wasi@0.14.7%2Bwasi-0.2.4");
  expect(purl("generic", "Lilita One")).toBe("pkg:generic/Lilita%20One");
});

it("누가 무엇을 바로 쓰는지 읽는다. 다른 이름으로 넣은 패키지는 본래 이름으로 적는다", () => {
  const b = { from: "@a/b", version: "1.0.0", dependencies: { wide: { from: "string-width", version: "4.2.3" } } };
  const tree = { dependencies: { c: { from: "c", version: "2.0.0", dependencies: { "@a/b": { ...b, dependencies: undefined, deduped: true } } }, "@a/b": b } };
  expect(npmEdges("앱", tree)).toEqual({
    앱: ["pkg:npm/c@2.0.0", "pkg:npm/%40a/b@1.0.0"],
    "pkg:npm/c@2.0.0": ["pkg:npm/%40a/b@1.0.0"],
    "pkg:npm/%40a/b@1.0.0": ["pkg:npm/string-width@4.2.3"],
    "pkg:npm/string-width@4.2.3": [],
  });
});
