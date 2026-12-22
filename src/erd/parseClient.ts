// 파싱은 Worker에서 한다. 테이블 200개에서 파싱이 약 100ms 걸려(M2 측정), 메인 스레드에서 하면 입력이 끊긴다.
import type { ParseResult } from "./parse";

let worker: Worker | undefined;
let nextId = 0;
const waiting = new Map<number, (result: ParseResult) => void>();

function start() {
  const w = new Worker(new URL("./parse.worker.ts", import.meta.url), { type: "module" });
  w.onmessage = (e: MessageEvent<{ id: number; result: ParseResult }>) => {
    waiting.get(e.data.id)?.(e.data.result);
    waiting.delete(e.data.id);
  };
  w.onerror = (e) => {
    w.terminate();
    const failed: ParseResult = {
      ok: false,
      diagnostics: [{ from: { line: 1, column: 1 }, to: { line: 1, column: 1 }, message: `DBML 파서가 멈췄습니다: ${e.message}` }],
    };
    waiting.forEach((resolve) => resolve(failed));
    waiting.clear();
    worker = undefined; // 다음 요청 때 새로 띄운다
  };
  return w;
}

export function parseInWorker(text: string): Promise<ParseResult> {
  worker ??= start();
  const id = ++nextId;
  return new Promise((resolve) => {
    waiting.set(id, resolve);
    worker!.postMessage({ id, text });
  });
}
