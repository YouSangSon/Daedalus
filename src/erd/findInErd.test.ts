import { expect, it } from "vitest";
import { findInErd } from "./findInErd";
import type { ErdModel } from "./model";
import { parseDbml } from "./parse";

const read = (dbml: string): ErdModel => {
  const parsed = parseDbml(dbml);
  if (!parsed.ok) throw new Error(parsed.diagnostics[0].message);
  return parsed.model;
};
const model = read(`
Table old_users { id int }
Table users { id int
  user_name varchar }
Table shop.orders { id int
  user_id int }
TableGroup user_side { users
  old_users }
`);
const labels = (query: string) => findInErd(model, query).map((h) => `${h.kind} ${h.label}`);

it("앞에서부터 맞는 테이블, 나머지 테이블, 그룹, 컬럼 순으로 낸다", () => {
  expect(labels(" USER ")).toEqual(["테이블 public.users", "테이블 public.old_users", "그룹 user_side", "컬럼 public.users.user_name", "컬럼 shop.orders.user_id"]);
});

it("스키마를 붙여 쳐도 찾고, 빈칸이면 테이블과 그룹을 모두 낸다", () => {
  expect(labels("shop.ord")).toEqual(["테이블 shop.orders"]);
  expect(labels("")).toHaveLength(4);
  expect(labels("없는이름")).toEqual([]);
});

it("컬럼을 고르면 그 테이블을, 그룹을 고르면 속한 테이블을 모두 보여 준다", () => {
  expect(findInErd(model, "user_id")[0].tables).toEqual(["shop.orders"]);
  expect(findInErd(model, "user_side")[0].tables).toEqual(["public.users", "public.old_users"]);
});

it("테이블 300개에서도 200ms 안에 낸다", () => {
  const big = read(Array.from({ length: 300 }, (_, i) => `Table t${i} {\n${Array.from({ length: 20 }, (_, c) => `  c${c} int`).join("\n")}\n}`).join("\n"));
  const started = performance.now();
  expect(findInErd(big, "t29")).toHaveLength(11);
  expect(performance.now() - started).toBeLessThan(200);
}, 30_000);
