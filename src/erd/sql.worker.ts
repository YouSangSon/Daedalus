// @dbml/core를 쓰는 변환을 메인 스레드 밖에서 한다. sqlClient.ts가 부른다.
import { buildMigration } from "./migrate";
import { dbmlToSql, sqlToDbml } from "./sqlCore";

const tasks = { buildMigration, dbmlToSql, sqlToDbml };
export type Tasks = typeof tasks;

self.onmessage = (e: MessageEvent<{ task: keyof Tasks; args: never[] }>) => {
  const run = tasks[e.data.task] as (...args: never[]) => Promise<string>;
  run(...e.data.args).then(
    (sql) => self.postMessage({ ok: true, sql }),
    (error: Error) => self.postMessage({ ok: false, message: error.message }),
  );
};
