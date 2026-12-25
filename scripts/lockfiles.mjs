// 두 잠금 파일에 적힌 패키지. 취약점 검사와 SBOM이 함께 쓴다.
// 도구가 만드는 파일이라 줄 모양이 정해져 있다. 모르는 모양이 있으면 빠뜨리지 않고 멈춘다.
import { readFileSync } from "node:fs";

/** 빌드 도구까지 든 npm 패키지 */
export function npmPackages(text = readFileSync("pnpm-lock.yaml", "utf8")) {
  const [, section] = /^packages:\n([^]*)^snapshots:\n/m.exec(text);
  const found = [...section.matchAll(/^ {2}'?(@?[^@'\n]+)@([^':\n]+)'?:\n {4}resolution: \{integrity: sha512-([^,}]+)/gm)];
  if (found.length !== section.match(/^ {2}\S/gm).length) throw new Error("pnpm-lock.yaml에 읽지 못한 패키지가 있습니다");
  return found.map(([, name, version, hash]) => ({ ecosystem: "npm", name, version, sha512: Buffer.from(hash, "base64").toString("hex") }));
}

/** 모든 운영체제용 크레이트. 저장소에 있는 앱 자신은 뺀다 */
export function crates(text = readFileSync("src-tauri/Cargo.lock", "utf8")) {
  const found = [...text.matchAll(/^\[\[package\]\]\nname = "(.+)"\nversion = "(.+)"\nsource = "registry\+.+"\nchecksum = "(.+)"$/gm)];
  if (found.length !== text.match(/^\[\[package\]\]$/gm).length - 1) throw new Error("Cargo.lock에 읽지 못한 크레이트가 있습니다");
  return found.map(([, name, version, sha256]) => ({ ecosystem: "crates.io", name, version, sha256 }));
}
