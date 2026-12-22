// DBML 파싱을 메인 스레드 밖에서 한다. parseClient.ts가 부른다.
import { parseDbml } from "./parse";

self.onmessage = (e: MessageEvent<{ id: number; text: string }>) => {
  self.postMessage({ id: e.data.id, result: parseDbml(e.data.text) });
};
