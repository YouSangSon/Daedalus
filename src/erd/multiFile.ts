// 여러 파일로 나눈 DBML(use, reuse)의 오류. 앱은 파서에 문서 하나만 넘기므로 파서는 옆에 있는 파일도 없다고 말한다(DESIGN 9).
// 화면(parse.ts)과 SQL 변환(exportErd.ts)이 같은 말을 하도록 따로 둔다. 둘은 서로 다른 라이브러리를 불러와 한쪽에 둘 수 없다.
const NONEXISTENT_MODULE = 4001; // @dbml/parse의 CompileErrorCode
export const MULTI_FILE = "여러 파일로 나눈 DBML(use, reuse)은 아직 지원하지 않습니다. 필요한 테이블을 이 문서에 함께 적어 주세요";

/** use 때문에 난 오류. 함께 나온 "없는 테이블" 오류들은 여기서 이어진 것이라 이것 하나만 보여 준다 */
export const multiFileError = <T extends { code?: number }>(errors: readonly T[]): T | undefined => errors.find((e) => e.code === NONEXISTENT_MODULE);
