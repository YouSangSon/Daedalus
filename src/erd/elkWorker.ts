// 자동 정렬 계산을 메인 스레드 밖에서 한다. 관계가 얽힌 테이블 300개에서 1초를 넘겨, 화면에서 하면 그동안 입력과 저장이 멈춘다 (DESIGN 43).
import ELK from "elkjs/lib/elk-api";
import Engine from "elkjs/lib/elk-worker.min.js?worker";
import type { GraphLayout } from "./layout";

export const layoutInWorker: GraphLayout = (graph) =>
  new Promise((resolve, reject) => {
    const worker = new Engine();
    worker.onerror = (e) => (worker.terminate(), reject(new Error(e.message || "정렬 계산이 멈췄습니다")));
    new ELK({ workerFactory: () => worker }).layout(graph).then(resolve, reject).finally(() => worker.terminate());
  });
