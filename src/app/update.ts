// 새 버전 알림 (DESIGN 35). 하루에 한 번 GitHub의 최신 릴리스 번호만 읽는다. 이 주소는 tauri.conf.json의 CSP에도 있다.
import { getVersion } from "@tauri-apps/api/app";
import { api } from "../api";

const LATEST = "https://api.github.com/repos/YouSangSon/Daedalus/releases/latest";
const HOUR = 60 * 60_000;
export const DAY = 24 * HOUR;

const OFF_KEY = "daedalus.updateCheck";
const LAST_KEY = "daedalus.updateLast";

/** next: 이 시각까지는 스스로 묻지 않는다. tag: 마지막으로 읽은 릴리스 */
interface Last {
  next: number;
  tag: string;
}

/** "v0.10.0"이 "0.9.1"보다 새 버전인지. 숫자 세 개가 아니면 알리지 않는다. */
export function isNewer(tag: string, current: string): boolean {
  const [a, b] = [tag, current].map((v) => /^v?(\d+)\.(\d+)\.(\d+)$/.exec(v)?.slice(1).map(Number));
  if (!a || !b) return false;
  const i = a.findIndex((n, k) => n !== b[k]);
  return i >= 0 && a[i] > b[i];
}

const newer = async (tag: string) => (isNewer(tag, await getVersion()) ? tag.replace(/^v/, "") : null);

const remember = (last: Last) => localStorage.setItem(LAST_KEY, JSON.stringify(last));
function remembered(): Last {
  try {
    const { next, tag } = JSON.parse(localStorage.getItem(LAST_KEY) ?? "") as Last;
    return { next: Number(next) || 0, tag: String(tag) };
  } catch {
    return { next: 0, tag: "" }; // 처음이거나 망가졌다
  }
}

/** GitHub이 알려 준, 다시 물어도 되는 시각. 없으면 0 */
function allowedAt(headers: Headers, now: number) {
  const wait = Number(headers.get("retry-after")) * 1000;
  return wait ? now + wait : Number(headers.get("x-ratelimit-reset")) * 1000;
}

/** 새 버전이 있으면 그 번호. 확인하지 못하면 던진다. 사용자가 직접 누른 확인은 언제나 이것을 부른다. */
export async function newerVersion(now = Date.now()): Promise<string | null> {
  const { tag } = remembered();
  remember({ next: now + HOUR, tag }); // 인터넷이 없으면 한 시간 뒤에 다시 해 본다
  const response = await fetch(LATEST);
  if (!response.ok) {
    const until = allowedAt(response.headers, now); // 같은 인터넷 주소에서 한 시간에 60번을 넘으면 403이다
    remember({ next: Math.min(now + DAY, Math.max(now + HOUR, until)), tag });
    throw new Error(`GitHub 응답 ${response.status}`);
  }
  const { tag_name: latest } = (await response.json()) as { tag_name: string };
  remember({ next: now + DAY, tag: latest });
  return newer(latest);
}

export type AutoCheck = "on" | "off" | "managed"; // managed: 관리자가 껐다

export async function autoCheck(): Promise<AutoCheck> {
  if (await api.updateCheckDisabled()) return "managed";
  return localStorage.getItem(OFF_KEY) === "off" ? "off" : "on";
}
export const setAutoCheck = (on: boolean) => (on ? localStorage.removeItem(OFF_KEY) : localStorage.setItem(OFF_KEY, "off"));

/** 스스로 하는 확인. 껐으면 아무 데도 묻지 않고, 물을 때가 아니면 지난번에 읽은 번호로 답한다. */
export async function dailyVersion(now = Date.now()): Promise<string | null> {
  if ((await autoCheck()) !== "on") return null;
  const { next, tag } = remembered();
  if (now < next && next <= now + DAY) return newer(tag); // 시계를 되돌려 너무 먼 시각이면 다시 묻는다
  return newerVersion(now);
}
