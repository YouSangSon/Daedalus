// ERD 화면이 보는 모델. DBML 컴파일러의 구조는 parse.ts만 안다 (DESIGN 7).
export type TableId = string; // "schema.table"

export const DEFAULT_SCHEMA = "public";

export interface ErdColumn {
  name: string;
  type: string;
  pk: boolean;
  notNull: boolean;
  unique: boolean;
  increment: boolean;
  note?: string;
}

export interface ErdTable {
  id: TableId;
  schema: string;
  name: string;
  headerColor?: string;
  note?: string;
  columns: ErdColumn[];
}

/** DBML 관계 기호 그대로다. 관계선 양 끝에 이 글자를 붙인다. */
export type Cardinality = "1" | "0..1" | "*" | "0..*";

export interface ErdRefEnd {
  table: TableId;
  columns: string[];
  cardinality: Cardinality;
}

export interface ErdRef {
  id: string;
  ends: [ErdRefEnd, ErdRefEnd];
  name?: string;
  color?: string;
  onDelete?: string;
  onUpdate?: string;
  note?: string;
}

/** TableGroup. DBML은 표 하나를 두 그룹에 넣지 못하게 하므로 그룹 상자끼리는 겹치지 않는다. */
export interface ErdGroup {
  name: string; // DBML에 쓴 이름
  tables: TableId[];
  color?: string;
  note?: string;
}

/** 최상위 메모(sticky note). color "none"은 바탕 없음 */
export interface ErdNote {
  name: string;
  content: string;
  color?: string;
}

/** DiagramView를 parse.ts가 풀어 둔 결과: 이 보기에서 보이는 표와 메모 */
export interface ErdView {
  name: string;
  tables: TableId[];
  notes: string[];
}

export interface ErdModel {
  tables: ErdTable[];
  refs: ErdRef[];
  groups: ErdGroup[];
  notes: ErdNote[];
  views: ErdView[];
}

export const EMPTY_MODEL: ErdModel = { tables: [], refs: [], groups: [], notes: [], views: [] };
