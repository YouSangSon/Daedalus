import { expect, it } from "vitest";
import { crates, npmPackages } from "./lockfiles.mjs";
import { covers, find, judge } from "./vulnerabilities.mjs";

it("잠금 파일의 패키지를 모두 읽고, 모르는 모양이면 멈춘다", () => {
  expect(npmPackages()).toContainEqual(expect.objectContaining({ ecosystem: "npm", name: "@xyflow/react", version: "13.1.0" }));
  expect(crates()).toContainEqual(expect.objectContaining({ ecosystem: "crates.io", name: "tauri" }));
  expect(crates().some((c) => c.name === "daedalus")).toBe(false);
  const lock = "packages:\n\n  a@1.0.0:\n    resolution: {integrity: sha512-AAAA}\n\n  b@https://example.com/b.tgz:\n    resolution: {tarball: https://example.com/b.tgz}\n\nsnapshots:\n";
  expect(() => npmPackages(lock)).toThrow("읽지 못한");
  expect(() => crates('[[package]]\nname = "app"\nversion = "1.0.0"\n\n[[package]]\nname = "b"\nversion = "1.0.0"\nsource = "git+https://example.com/b"\n')).toThrow("읽지 못한");
});

it.each([
  ["<= 32.8.8", "32.8.3", true],
  ["<= 32.8.2", "32.8.3", false],
  ["<= v30.2.6", "32.8.3", false],
  ["<32.10.0", "32.9.1", true], // 글자 순서가 아니라 숫자 순서
  ["30.2.4", "32.8.3", false],
  ["33.0.1", "32.8.3", true], // 버전만 적으면 그 버전까지로 본다
  [">= 2.0.0, <= 2.11.5", "2.11.5", true],
  [">= 2.0.0, <= 2.11.5", "2.12.7", false],
  [">=0.16.0 <0.17.6", "0.17.0", true],
  ["= 0.18.0", "0.18.0-0d9da45", true], // 시험판은 같은 번호의 정식판과 같이 본다
  [">= 2.0.0-beta.0, <=2.0.0-beta.19", "2.12.7", false],
  ["<= 33", "32.8.3", true],
  ["", "32.8.3", true], // 읽지 못하면 걸린 것으로 본다
  [null, "32.8.3", true],
  ["all versions before 33", "32.8.3", true],
  ["30.0.0-33.0.0", "32.8.3", true], // 시험판 이름이 아니라 "부터 까지"다
  ["< 0.18.0-5e5d3a2", "0.18.0-0d9da45", true], // 시험판끼리는 앞뒤를 알 수 없다
  ["< 2.0.0-beta.20", "2.0.0", false],
  ["<= 1.2.3", "1.2.3+build.5", true],
])("권고의 범위 %j에 %s가 드는지: %s", (range, version, expected) => {
  expect(covers(range, version)).toBe(expected);
});

it.each([
  [">= 1.0.0, < 1.2.0, >= 2.0.0, <= 2.3.0", ["1.0.0", "1.1.9", "2.0.0", "2.1.0", "2.3.0"]],
  ["< 1.2.0, >= 2.1.0", ["0.9.9", "1.0.0", "1.1.9", "2.1.0", "2.3.0", "2.3.1"]],
  ["= 1.1.9, = 2.1.0", ["1.1.9", "2.1.0"]],
  ["1.0.0, 2.0.0", ["0.9.9", "1.0.0", "1.1.9", "1.2.0", "1.9.0", "2.0.0"]],
])("구간이 여럿인 범위 %j에는 하나라도 맞는 버전이 모두 든다", (range, expected) => {
  const versions = ["0.9.9", "1.0.0", "1.1.9", "1.2.0", "1.9.0", "2.0.0", "2.1.0", "2.3.0", "2.3.1"];
  expect(versions.filter((v) => covers(range, v))).toEqual(expected);
});

const TODAY = "2026-12-25";
const problem = { ids: ["RUSTSEC-1", "GHSA-1"], severity: "medium", what: "a 1.0.0" };

it("중간 등급 이상은 고칠 것이다. 등급을 모르는 것도 그렇다", () => {
  for (const severity of ["medium", "moderate", "high", "critical", ""]) expect(judge([{ ...problem, severity }], [], TODAY).fix).toHaveLength(1);
  for (const severity of ["low", "info"]) expect(judge([{ ...problem, severity }], [], TODAY)).toMatchObject({ fix: [], note: [{ severity }] });
});

it("예외는 이유와 기한이 있고 기한이 지나지 않아야 받는다", () => {
  const excused = (exception) => judge([problem], [{ id: "GHSA-1", reason: "서버에만 있다", until: "2027-03-25", ...exception }], TODAY).fix.length === 0;
  expect(excused({})).toBe(true);
  expect(excused({ until: TODAY })).toBe(true);
  expect(excused({ until: "2026-12-24" })).toBe(false);
  expect(excused({ until: undefined })).toBe(false);
  expect(excused({ until: "언젠가" })).toBe(false);
  expect(excused({ reason: "" })).toBe(false);
  expect(excused({ id: "GHSA-2" })).toBe(false);
  expect(judge([], [{ id: "GHSA-1", reason: "서버에만 있다", until: "2027-03-25" }], TODAY).unused).toHaveLength(1);
});

it("OSV의 답과 저장소가 낸 권고를 함께 모은다", async () => {
  const glib = { ecosystem: "crates.io", name: "glib", version: "0.18.5" };
  const tauri = { ecosystem: "crates.io", name: "tauri", version: "2.11.5" };
  const advisory = (ghsa_id, name, range, more) => ({ ghsa_id, severity: "high", summary: "", html_url: "", vulnerabilities: [{ package: { name }, vulnerable_version_range: range }], ...more });
  const answers = {
    "/querybatch": { results: [{ vulns: [{ id: "GHSA-g" }, { id: "RUSTSEC-g" }] }, {}] },
    "/vulns/GHSA-g": { id: "GHSA-g", aliases: ["RUSTSEC-g"], database_specific: { severity: "MODERATE" }, affected: [{}] },
    "/vulns/RUSTSEC-g": { id: "RUSTSEC-g", aliases: ["GHSA-g"], affected: [{ database_specific: { informational: "unsound" } }] },
    "jgraph/drawio/security-advisories": [advisory("GHSA-d", "com.mxgraph:drawio", "<= 32.8.8"), advisory("GHSA-old", "", "<= 31.4.0"), advisory("GHSA-blank", "", "", { vulnerabilities: [] })],
    "tauri-apps/tauri/security-advisories": [advisory("GHSA-t", "Tauri", ">= 2.0.0, <= 2.11.5"), advisory("GHSA-cli", "tauri-cli", "<= 9.0.0"), advisory("GHSA-gone", "tauri", "<= 9.0.0", { withdrawn_at: "2026-01-01" })],
    "plugins-workspace/security-advisories": [advisory("GHSA-noname", "", "<= 1.0.0")],
  };
  const get = async (url) => answers[Object.keys(answers).find((end) => url.includes(end))] ?? [];
  const found = await find([glib, tauri], "32.8.3", get);
  expect(found.map((f) => [f.ids[0], f.severity, f.what])).toEqual([
    ["GHSA-g", "moderate", "glib 0.18.5"],
    ["RUSTSEC-g", "info", "glib 0.18.5"],
    ["GHSA-d", "high", "draw.io 32.8.3"],
    ["GHSA-blank", "high", "draw.io 32.8.3"],
    ["GHSA-t", "high", "tauri 2.11.5"],
    ["GHSA-noname", "high", "tauri-apps/plugins-workspace(패키지 이름이 없는 권고)"],
  ]);
});
