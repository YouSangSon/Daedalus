// 앱과 빌드 도구에 알려진 취약점이 있는지 본다. 기한과 예외 규칙은 SECURITY.md에 있다. check.yml이 push, PR, 매주 부른다.
// 잠금 파일의 패키지는 OSV에 묻는다(RustSec과 GitHub 권고가 모인 곳). draw.io는 잠금 파일에 없고,
// Tauri에는 OSV에 없는 권고가 있어(GHSA-w28w-mhc8-qvjv) 저장소가 직접 낸 권고도 읽는다.
import { appendFileSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { crates, npmPackages } from "./lockfiles.mjs";

const REPOS = ["jgraph/drawio", "tauri-apps/tauri", "tauri-apps/plugins-workspace", "excalidraw/excalidraw"];

const compare = (a, b) => {
  const [x, y] = [a, b].map((v) => v.replace(/[-+].*/, "").split(".").map(Number));
  const i = [0, 1, 2].find((n) => (x[n] ?? 0) !== (y[n] ?? 0));
  return i === undefined ? 0 : (x[i] ?? 0) - (y[i] ?? 0);
};

/**
 * 사람이 손으로 적은 범위라 모양이 제각각이다(`<= v30.2.6`, `>=0.16.0 <0.17.6`, `30.2.4`). 읽지 못하면 걸린 것으로 본다.
 * 떨어진 구간이 이어지면(`>= 1.0, < 1.2, >= 2.0, < 2.3`) 하나라도 맞을 때 걸린 것이다.
 */
export function covers(range, version) {
  const bound = /(<=|>=|<|>|=)?\s*v?(\d+(?:\.\d+)*)(-(?!\d+\.\d)[\w.]+)?/g;
  if (!range || range.replace(bound, "").replace(/[\s,]/g, "")) return true;
  const sections = [];
  let open = false;
  for (const [, op, limit, prerelease] of range.matchAll(bound)) {
    const d = compare(version, limit);
    const unordered = d === 0 && prerelease && version.includes("-"); // 시험판끼리는 앞뒤를 알 수 없다
    const inside = unordered || { "<": d < 0, "<=": d <= 0, "=": d === 0, ">": d > 0, ">=": d >= 0 }[op ?? "<="];
    // 아래쪽 끝(`>`) 바로 뒤의 위쪽 끝(`<`)만 같은 구간이다
    sections.push(open && op?.startsWith("<") ? sections.pop() && inside : inside);
    open = op?.startsWith(">");
  }
  return sections.some(Boolean);
}

/** 걸린 권고. `ids`에는 같은 문제의 다른 이름도 있다 */
export async function find(packages, drawio, get) {
  const found = [];
  // shortcut: OSV는 한 번에 1000개까지 받는다(지금 744개). 넘으면 요청이 거절되니 그때 나눈다
  const queries = packages.map(({ ecosystem, name, version }) => ({ package: { ecosystem, name }, version }));
  const { results } = await get("https://api.osv.dev/v1/querybatch", { queries });
  for (const [i, { vulns = [], next_page_token }] of results.entries()) {
    if (next_page_token) throw new Error(`${packages[i].name}의 권고를 다 받지 못했습니다`);
    for (const { id } of vulns) {
      const v = await get(`https://api.osv.dev/v1/vulns/${id}`);
      found.push({
        ids: [id, ...(v.aliases ?? [])],
        // 관리 중단 같은 알림은 취약점이 아니다(cargo audit도 경고만 한다)
        severity: v.affected.some((a) => a.database_specific?.informational) ? "info" : (v.database_specific?.severity ?? "").toLowerCase(),
        what: `${packages[i].name} ${packages[i].version}`,
        summary: v.summary,
        url: `https://osv.dev/${id}`,
      });
    }
  }
  for (const repo of REPOS) {
    // shortcut: 최근 권고 100개만 본다. 고정한 버전에 걸리는 것은 최근 것이다
    for (const a of await get(`https://api.github.com/repos/${repo}/security-advisories?per_page=100`)) {
      if (a.withdrawn_at) continue;
      const add = (what) => found.push({ ids: [a.ghsa_id], severity: a.severity ?? "", what, summary: a.summary, url: a.html_url });
      const ranges = a.vulnerabilities ?? [];
      if (repo === "jgraph/drawio") {
        if (!ranges.length || ranges.some((v) => covers(v.vulnerable_version_range, drawio))) add(`draw.io ${drawio}`);
        continue;
      }
      if (!ranges.length || ranges.some((v) => !v.package?.name)) add(`${repo}(패키지 이름이 없는 권고)`);
      for (const p of packages) {
        if (ranges.some((v) => v.package?.name?.toLowerCase() === p.name && covers(v.vulnerable_version_range, p.version))) add(`${p.name} ${p.version}`);
      }
    }
  }
  return found;
}

/** 고칠 것, 예외로 둔 것, 알아만 둘 것, 쓰이지 않는 예외로 나눈다 */
export function judge(found, exceptions, today) {
  const exceptionOf = (f) => exceptions.find((e) => f.ids.includes(e.id));
  const valid = (e) => !!e?.reason && /^\d{4}-\d\d-\d\d$/.test(e.until) && today <= e.until;
  const note = found.filter((f) => ["low", "info"].includes(f.severity));
  const rest = found.filter((f) => !note.includes(f));
  return {
    fix: rest.filter((f) => !valid(exceptionOf(f))),
    excused: rest.filter((f) => valid(exceptionOf(f))).map((f) => ({ ...f, ...exceptionOf(f) })),
    note,
    unused: exceptions.filter((e) => !found.some((f) => f.ids.includes(e.id))),
  };
}

async function get(url, body) {
  const token = url.startsWith("https://api.github.com/") && process.env.GITHUB_TOKEN;
  const res = await fetch(url, { headers: token ? { authorization: `Bearer ${token}` } : {}, ...(body && { method: "POST", body: JSON.stringify(body) }) });
  if (!res.ok) throw new Error(`${url} 응답 ${res.status}`);
  return res.json();
}

if (import.meta.main) {
  process.chdir(join(dirname(fileURLToPath(import.meta.url)), ".."));
  const packages = [...npmPackages(), ...crates()];
  const drawio = /^VERSION=(.+)$/m.exec(readFileSync("scripts/fetch-drawio.sh", "utf8"))[1];
  const exceptions = JSON.parse(readFileSync("scripts/vulnerability-exceptions.json", "utf8"));
  const { fix, excused, note, unused } = judge(await find(packages, drawio, get), exceptions, new Date().toISOString().slice(0, 10));
  const latest = (await get("https://api.github.com/repos/jgraph/drawio/releases/latest")).tag_name.replace("v", "");

  const report = [
    `취약점 검사: 패키지 ${packages.length}개, draw.io ${drawio}(최신 ${latest})`,
    ...fix.map((f) => `- 고칠 것: ${f.what}, ${f.ids[0]} ${f.severity || "등급 모름"}, ${f.summary} ${f.url}`),
    ...excused.map((f) => `- 예외(${f.until}까지): ${f.what}, ${f.ids[0]} ${f.severity}, ${f.reason}`),
    ...note.map((f) => `- 참고: ${f.what}, ${f.ids[0]} ${f.severity}, ${f.summary}`),
    ...unused.map((e) => `- 이제 필요 없는 예외: ${e.id}`),
    fix.length ? "" : "- 고칠 것 없음",
  ].join("\n");
  console.log(report);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${report}\n`); // 릴리스를 만든 실행에 확인한 결과가 남는다
  if (compare(drawio, latest) < 0) console.log(`::warning title=draw.io::고정한 ${drawio}보다 새 ${latest}가 나왔습니다. draw.io는 최신 버전만 고칩니다.`);
  if (fix.length) process.exitCode = 1;
}
