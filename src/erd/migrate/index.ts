// 마이그레이션 SQL 만들기 (DESIGN 26.4). 화면 모델(ErdModel)에는 타입 세부·기본값·인덱스·enum 값이 없어 @dbml/core로 다시 읽는다.
// @dbml/core는 SQL 내보내기처럼 처음 쓸 때 불러온다.
import { readExact } from "../exactDbml.ts";
import { describeError } from "../exportErd.ts";
import { diffSchemas } from "./diff.ts";
import { assertNoNul, cleanFragments } from "./fragments.ts";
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
  const core = await import("@dbml/core");
  // Windows의 Git은 파일을 CRLF로 꺼내고 커밋은 LF로 준다. 그대로 비교하면 여러 줄 메모가 모두 바뀐 것으로 나온다
  const read = (text: string, label: string, compareOnly: boolean) => {
    let model: NormalizedModel;
    try {
      model = readExact(text.replace(/\r\n/g, "\n"), core) as unknown as NormalizedModel;
    } catch (e) {
      throw new Error(`${label} DBML을 읽지 못했습니다. ${describeError(e)}`);
    }
    assertNoNul(model);
    cleanFragments(model, dialect, compareOnly);
    return snapshot(model);
  };
  const [before, after] = [read(base, "기준", true), read(current, "지금", false)];
  return migrationSql(diffSchemas(before, after), { before, after }, dialect, header, options);
}
