// SQL 변환을 Worker에 맡긴다. INSERT가 든 덤프는 1MB에 몇 분이 걸리기도 해, 메인 스레드에서 하면 저장도 종료도 못 한다 (DESIGN 41).
import type { Tasks } from "./sql.worker";

let idle: Worker | undefined; // 끝난 Worker는 다시 쓴다. @dbml/core(15MB)를 매번 새로 읽지 않는다

/** signal로 취소하면 Worker를 끝낸다. 변환이 동기라 다른 방법으로는 멈추지 않는다. */
export function runSql<T extends keyof Tasks>(task: T, args: Parameters<Tasks[T]>, signal?: AbortSignal): Promise<string> {
  if (signal?.aborted) return Promise.reject(new Error("취소했습니다"));
  const worker = idle ?? new Worker(new URL("./sql.worker.ts", import.meta.url), { type: "module" });
  idle = undefined;
  return new Promise<string>((resolve, reject) => {
    const stop = (error: Error) => {
      signal?.removeEventListener("abort", cancel);
      worker.terminate();
      reject(error);
    };
    const cancel = () => stop(new Error("취소했습니다"));
    worker.onmessage = ({ data }: MessageEvent<{ ok: true; sql: string } | { ok: false; message: string }>) => {
      signal?.removeEventListener("abort", cancel);
      idle?.terminate();
      idle = worker;
      if (data.ok) resolve(data.sql);
      else reject(new Error(data.message));
    };
    worker.onerror = (e) => stop(new Error(`SQL 변환이 멈췄습니다: ${e.message}`));
    signal?.addEventListener("abort", cancel);
    worker.postMessage({ task, args });
  });
}
