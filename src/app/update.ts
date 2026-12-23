// 새 버전 알림 (DESIGN 35). 켤 때와 한 시간마다 GitHub의 최신 릴리스 번호만 읽는다. 이 주소는 tauri.conf.json의 CSP에도 있다.
import { getVersion } from "@tauri-apps/api/app";

const LATEST = "https://api.github.com/repos/YouSangSon/Daedalus/releases/latest";

/** "v0.10.0"이 "0.9.1"보다 새 버전인지. 숫자 세 개가 아니면 알리지 않는다. */
export function isNewer(tag: string, current: string): boolean {
  const [a, b] = [tag, current].map((v) => /^v?(\d+)\.(\d+)\.(\d+)$/.exec(v)?.slice(1).map(Number));
  if (!a || !b) return false;
  const i = a.findIndex((n, k) => n !== b[k]);
  return i >= 0 && a[i] > b[i];
}

/** 새 버전이 있으면 그 번호. 확인하지 못하면 던진다. */
export async function newerVersion(): Promise<string | null> {
  const response = await fetch(LATEST);
  if (!response.ok) throw new Error(`GitHub 응답 ${response.status}`); // 같은 인터넷 주소에서 한 시간에 60번을 넘으면 403이다
  const { tag_name: tag } = (await response.json()) as { tag_name: string };
  return isNewer(tag, await getVersion()) ? tag.replace(/^v/, "") : null;
}
