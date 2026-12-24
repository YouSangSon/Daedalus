// README의 관리자 안내가 실제 설정, 시험과 어긋나지 않는지 본다.
import { existsSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";

const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
const readme = read("README.md");
const workflow = read(".github/workflows/windows.yml");

it("앱이 연결할 수 있는 주소가 모두 README의 표에 있다", () => {
  const { csp } = JSON.parse(read("src-tauri/tauri.conf.json")).app.security;
  const hosts = [...csp.matchAll(/https:\/\/([^/\s;]+)/g)].map(([, host]) => host);
  expect(hosts.length).toBeGreaterThan(0);
  for (const host of hosts) expect(readme).toContain(`| \`${host}\``);
});

it("README의 제거 명령을 windows.yml이 그대로 실행한다", () => {
  const commands = [...readme.matchAll(/powershell -Command "(.+)"/g)].map(([, command]) => command.replaceAll("'", "''"));
  expect(commands.length).toBeGreaterThan(0);
  for (const command of commands) expect(workflow).toContain(`powershell -Command '${command}'`);
});

it("README와 릴리스가 같은 워크플로로 출처를 확인하고, 그 워크플로가 있다", () => {
  const [, path] = /--signer-workflow YouSangSon\/Daedalus\/(\S+)/.exec(readme);
  expect(existsSync(new URL(`../${path}`, import.meta.url))).toBe(true);
  expect(workflow).toContain(`--signer-workflow "$GITHUB_REPOSITORY/${path}"`);
});
