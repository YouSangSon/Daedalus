import { expect, it } from "vitest";
import { mismatches, SOURCES } from "./versions.mjs";

const files = (over = {}) => ({
  "package.json": '{ "version": "1.2.3" }',
  "src-tauri/tauri.conf.json": '{ "version": "1.2.3" }',
  "src-tauri/Cargo.toml": '[package]\nname = "daedalus"\nversion = "1.2.3"\n\n[dependencies]\nserde = { version = "1" }\n',
  "src-tauri/Cargo.lock": '[[package]]\nname = "a"\nversion = "9.9.9"\n\n[[package]]\nname = "daedalus"\nversion = "1.2.3"\n',
  "mcp/server.mjs": 'send({ serverInfo: { name: "daedalus", version: "1.2.3" } });',
  "CHANGELOG.md": "## [Unreleased]\n\n## [1.2.3] - 2026-12-25\n",
  ...over,
});

it("버전을 적은 곳이 모두 같으면 어긋난 것이 없다", () => {
  expect(mismatches(files())).toEqual([]);
  expect(mismatches(files(), "v1.2.3")).toEqual([]);
});

it.each(SOURCES)("%s만 버전이 다르면 알린다", (file) => {
  const old = files()[file];
  expect(mismatches({ ...files(), [file]: old.replace("1.2.3", "1.2.2") })).toEqual(expect.arrayContaining([expect.stringContaining("1.2.2")]));
});

it("MCP 서버의 버전을 빌드할 때 넣으면 비교하지 않는다. 버전 자리를 찾지 못하면 알린다", () => {
  expect(mismatches(files({ "mcp/server.mjs": 'send({ serverInfo: { name: "daedalus", version: __VERSION__ } });' }))).toEqual([]);
  expect(mismatches(files({ "mcp/server.mjs": "send({ info });" }))).toEqual([expect.stringContaining("mcp/server.mjs")]);
});

it("태그가 앱의 버전과 다르면 알린다. 태그만 올리면 새 버전 알림이 사라지지 않는다", () => {
  expect(mismatches(files(), "v1.2.4")).toEqual([expect.stringContaining("v1.2.4")]);
});

it.each(["## [Unreleased]\n", "## [1.2.3]\n", "## [1.2.30] - 2026-12-25\n", "## [1.2.3] - 2026-12-25 [YANKED]\n"])("CHANGELOG에 이 버전의 날짜가 없거나 거둬들인 버전이면 알린다: %j", (text) => {
  expect(mismatches(files({ "CHANGELOG.md": text }))).toEqual([expect.stringContaining("CHANGELOG.md")]);
});
