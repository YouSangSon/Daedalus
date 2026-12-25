// draw.io의 설정과 스크래치 패드를 대신 보관한다. draw.io 창은 앱과 출처가 달라 저장소를 쓰지 못한다 (DESIGN 43).
// 전에 draw.io가 직접 쓰던 자리(localStorage의 .drawio-*, IndexedDB의 database)를 그대로 써서, 쓰던 도형 목록과 스크래치 패드가 이어진다.
import { logError } from "../app/logError";

const PAD = ".scratchpad";
const MAX_SETTINGS = 1_000_000; // localStorage 5MB를 앱의 기록(열린 탭 등)과 나눠 쓴다
/** 앱의 기록(daedalus.…)은 draw.io가 읽거나 고치지 못한다 */
const isSetting = (key: string) => key.startsWith(".drawio-");
const settings = () => Object.entries(localStorage).filter(([key]) => isSetting(key));

function pads<T>(mode: IDBTransactionMode, run: (files: IDBObjectStore) => IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    const open = indexedDB.open("database", 2);
    // draw.io 32.8.3이 만드는 모양 그대로 둔다. 이전 버전의 앱으로 돌아가도 열린다
    open.onupgradeneeded = () => {
      open.result.createObjectStore("objects", { keyPath: "key" });
      open.result.createObjectStore("files", { keyPath: "title" });
      open.result.createObjectStore("filesInfo", { keyPath: "title" });
    };
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const work = open.result.transaction("files", mode);
      const request = run(work.objectStore("files"));
      work.oncomplete = () => resolve(request.result);
      work.onabort = () => reject(work.error);
      open.result.close(); // 하던 일이 끝나면 닫힌다
    };
  });
}

/** draw.io 창 이름에 실어 보낼 글(JSON) */
export async function readKept(): Promise<string> {
  const pad = await pads<{ data?: unknown } | undefined>("readonly", (files) => files.get(PAD)).catch((e) => void logError("스크래치 패드를 읽지 못했습니다", e));
  return JSON.stringify({ ...Object.fromEntries(settings()), ...(typeof pad?.data === "string" && { [PAD]: pad.data }) });
}

/** draw.io 창이 바꾼 것을 보관한다. 위의 둘이 아니면 버린다. */
export async function keep(key: string, value: string | null) {
  if (key === PAD) return void (await pads("readwrite", (files) => files.put({ title: PAD, data: value })));
  if (!isSetting(key)) return;
  if (value === null) return localStorage.removeItem(key);
  const others = settings().reduce((sum, [k, v]) => (k === key ? sum : sum + k.length + v.length), 0);
  if (others + key.length + value.length > MAX_SETTINGS) throw new Error("draw.io 설정이 너무 큽니다");
  localStorage.setItem(key, value);
}
