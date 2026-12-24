// 마이그레이션 SQL 만들기 (DESIGN 26.4). 화면 모델(ErdModel)에는 타입 세부·기본값·인덱스·enum 값이 없어 @dbml/core로 다시 읽는다.
// @dbml/core는 SQL 내보내기처럼 처음 쓸 때 불러온다.
import { describeError } from "../exportErd.ts";
import { diffSchemas } from "./diff.ts";
import { assertFragments, assertNoNul } from "./fragments.ts";
import { snapshot, type NormalizedModel } from "./snapshot.ts";
import { migrationSql, type MigrationHeader, type SqlDialect } from "./sql/index.ts";

export type { MigrationHeader, SqlDialect };

export async function buildMigration(
  base: string,
  current: string,
  dialect: SqlDialect,
  header: MigrationHeader,
  options?: { includeDestructive?: boolean },
): Promise<string> {
  const { Parser } = await import("@dbml/core");
  // Windows의 Git은 파일을 CRLF로 꺼내고 커밋은 LF로 준다. 그대로 비교하면 여러 줄 메모가 모두 바뀐 것으로 나온다
  const read = (text: string, label: string) => {
    try {
      const model = new Parser().parse(text.replace(/\r\n/g, "\n"), "dbmlv2").normalize() as unknown as NormalizedModel;
      return { model, schema: snapshot(model) };
    } catch (e) {
      throw new Error(`${label} DBML을 읽지 못했습니다. ${describeError(e)}`);
    }
  };
  const [{ model: old, schema: before }, { model, schema: after }] = [read(base, "기준"), read(current, "지금")];
  [old, model].forEach(assertNoNul);
  assertFragments(model, dialect); // 기준 문서의 타입과 식은 SQL에 쓰지 않는다
  return migrationSql(diffSchemas(before, after), { before, after }, dialect, header, options);
}
