// ERD에서 테이블·컬럼·그룹 찾기. 순수 함수다.
import type { ErdModel, TableId } from "./model";

export interface ErdHit {
  key: string;
  kind: "테이블" | "컬럼" | "그룹";
  label: string;
  tables: TableId[]; // 고르면 보여 줄 테이블
}

const plain = (s: string) => s.normalize("NFC").toLowerCase();

/** 이름 일부가 맞는 것. 테이블, 그룹, 컬럼 순이고 앞에서부터 맞는 것이 먼저다. 빈칸이면 모든 테이블과 그룹이다. */
export function findInErd({ tables, groups }: Pick<ErdModel, "tables" | "groups">, query: string): ErdHit[] {
  const wanted = plain(query.trim());
  const ranked = (hits: (ErdHit & { name: string })[]) => {
    const found = hits.filter((h) => plain(h.name).includes(wanted));
    const first = (h: { name: string }) => plain(h.name).startsWith(wanted);
    return [...found.filter(first), ...found.filter((h) => !first(h))].map(({ name: _, ...hit }) => hit);
  };
  // 스키마까지 쳐도 찾게 id도 본다
  const byName = ranked(tables.map((t) => ({ key: t.id, kind: "테이블", label: t.id, tables: [t.id], name: wanted.includes(".") ? t.id : t.name })));
  const byGroup = ranked(groups.map((g) => ({ key: `group:${g.name}`, kind: "그룹", label: g.name, tables: g.tables, name: g.name })));
  if (!wanted) return [...byName, ...byGroup];
  const byColumn = ranked(tables.flatMap((t) => t.columns.map((c) => ({ key: `${t.id}\n${c.name}`, kind: "컬럼" as const, label: `${t.id}.${c.name}`, tables: [t.id], name: c.name }))));
  return [...byName, ...byGroup, ...byColumn];
}
