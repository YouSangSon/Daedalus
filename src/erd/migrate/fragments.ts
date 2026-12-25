// 문서에 적힌 SQL 조각 검사 (DESIGN 43). 타입과 백틱으로 적은 식은 만드는 SQL에 그대로 들어간다.
// 조각이 제자리를 벗어나 문을 끝내거나 주석을 열면, 받은 문서가 그 SQL을 실행한 사람의 DB에서 다른 문을 실행한다.
import type { SqlDialect } from "../exportErd.ts";
import type { NormalizedModel } from "./snapshot.ts";

type Place = "type" | "default" | "expression";

// 따옴표 밖에서 문을 끝내거나, 주석을 열거나, psql·mysql 명령(\!)이 되거나, 달러 인용($태그$)을 여는 글자
const STOPS: Record<SqlDialect, RegExp> = {
  postgres: /;|--|\/\*|[\\$]/y,
  mysql: /;|--|\/\*|[\\$#]/y,
  mssql: /;|--|\/\*|\\/y,
  oracle: /;|--|\/\*|\\/y,
};
// 이름과 숫자. 이름 속의 $는 달러 인용을 열지 않지만 숫자 바로 뒤의 $는 연다(1e5$$…$$, PostgreSQL 15까지)
const WORD = /[A-Za-z_][\w$]*|\.?\d[\w.]*/y;
const QUOTES: Record<SqlDialect, Record<string, string>> = {
  postgres: { "'": "'", '"': '"' },
  mysql: { "'": "'", '"': '"', "`": "`" },
  mssql: { "'": "'", '"': '"', "[": "]" },
  oracle: { "'": "'", '"': '"' },
};
// T-SQL은 ; 없이도 문이 이어진다. 타입은 괄호 밖에 쓰므로 문이나 ALTER TABLE의 다른 동작을 시작하는 낱말을 막는다
const STATEMENT =
  /\b(?:ADD|ALTER|BACKUP|BEGIN|BREAK|BULK|CHECKPOINT|CLOSE|COMMIT|CONTINUE|COPY|CREATE|DBCC|DEALLOCATE|DECLARE|DELETE|DENY|DISABLE|DROP|ELSE|ENABLE|END|EXEC|EXECUTE|FETCH|GET|GOTO|GRANT|IF|INSERT|KILL|MERGE|MOVE|OPEN|PRINT|RAISERROR|READTEXT|RECEIVE|RECONFIGURE|RENAME|RESTORE|RETURN|REVERT|REVOKE|ROLLBACK|SAVE|SELECT|SEND|SET|SHUTDOWN|THROW|TRUNCATE|UPDATE|UPDATETEXT|USE|WAITFOR|WHILE|WRITETEXT)\b/i;

/**
 * 조각이 제자리를 벗어나는 곳(found)을 찾는다. 없으면 SQL에 넣을 글(safe)을 준다.
 * sqlcmd와 SSMS는 줄 첫머리의 GO를, mysql -G는 clear·go·system을 명령으로 읽는다. 두 방언은 따옴표 밖의 줄바꿈을 빈칸으로 바꿔
 * 문서의 글이 줄을 시작하지 못하게 한다. PostgreSQL은 바꾸지 않는다: 줄을 바꿔 적은 두 문자열만 하나로 잇는다.
 */
function scan(text: string, dialect: SqlDialect, place: Place): { found: string } | { safe: string } {
  const oneLine = dialect === "mysql" || dialect === "mssql";
  // 괄호로 감싸지 않는 자리에서는 쉼표가 다음 컬럼이나 ALTER 동작을 시작한다. @dbml/core는 Oracle 기본값도 감싸지 않는다
  const listed = place === "type" || (place === "default" && dialect === "oracle");
  let escapes = dialect === "mysql"; // 문자열 안의 역슬래시가 다음 따옴표를 감출 수 있다
  let safe = "";
  let bare = ""; // 따옴표 안을 뺀 글
  let depth = 0;
  for (let i = 0; i < text.length; ) {
    WORD.lastIndex = i;
    const word = WORD.exec(text)?.[0];
    if (word) {
      safe += word;
      bare += word;
      i += word.length;
      if (text[i] === "'" && dialect === "oracle" && /q$/i.test(word)) return { found: "q'" }; // q'[…]'은 닫는 글자를 고를 수 있다
      if (text[i] === "'" && dialect === "postgres" && /e$/i.test(word)) escapes = true; // E'…'. 줄을 바꿔 이어 쓴 문자열에도 이어진다
      continue;
    }
    const c = text[i];
    const close = QUOTES[dialect][c];
    if (close) {
      let end = i + 1;
      for (;;) {
        end = text.indexOf(close, end);
        if (end === -1) return { found: "닫히지 않은 따옴표" };
        let slashes = 0;
        while (text[end - 1 - slashes] === "\\") slashes++;
        // 서버 설정(sql_mode)에 따라 문자열이 여기서 닫히기도 하고 이어지기도 한다
        if (escapes && slashes % 2 === 1 && (c === "'" || (dialect === "mysql" && c === '"'))) return { found: "\\'" };
        if (text[end + 1] !== close) break;
        end += 2;
      }
      safe += text.slice(i, end + 1);
      bare += "''";
      i = end + 1;
      continue;
    }
    STOPS[dialect].lastIndex = i;
    const stop = STOPS[dialect].exec(text);
    if (stop) return { found: stop[0] };
    if (c === "(") depth++;
    if (c === ")" && --depth < 0) return { found: "짝이 맞지 않는 괄호" };
    if (c === "," && depth === 0 && listed) return { found: "," };
    safe += oneLine && /[\r\n]/.test(c) ? " " : c;
    bare += c;
    i++;
  }
  if (depth > 0) return { found: "짝이 맞지 않는 괄호" };
  const statement = dialect === "mssql" && place === "type" ? STATEMENT.exec(bare) : null;
  return statement ? { found: statement[0] } : { safe };
}

/** psql은 NUL에서 줄을 자른다. 문자열의 닫는 따옴표가 사라져 그 뒤에 적은 글이 문이 된다 */
export function assertNoNul(m: object) {
  JSON.stringify(m, (_, v) => {
    if (typeof v === "string" && v.includes("\0")) throw new Error(`SQL을 만들지 않았습니다. NUL 문자가 든 글이 있습니다: ${JSON.stringify(v)}`);
    return v;
  });
}

/** SQL에 그대로 넣을 글을 돌려준다. 제자리를 벗어나면 멈춘다 */
export function fragment(where: string, text: string, dialect: SqlDialect, place: Place): string {
  const result = scan(text, dialect, place);
  if ("safe" in result) return result.safe;
  throw new Error(`SQL을 만들지 않았습니다. ${where}에 SQL 문을 벗어나는 글이 있습니다(${result.found}): ${JSON.stringify(text)}`);
}

/**
 * 모델에서 SQL에 그대로 들어가는 타입과 식을 모두 보고 바꿔 놓는다. enum 컬럼의 타입은 이름이라 방언이 따옴표로 감싼다.
 * compareOnly는 마이그레이션의 기준 문서다. SQL에 쓰지 않으므로 벗어난 글도 그대로 두고 지금 문서와 견주기만 한다.
 */
export function cleanFragments(m: NormalizedModel, dialect: SqlDialect, compareOnly = false) {
  const clean = (where: string, text: string, place: Place) => {
    if (!compareOnly) return fragment(where, text, dialect, place);
    const result = scan(text, dialect, place);
    return "safe" in result ? result.safe : text;
  };
  for (const t of Object.values(m.tables)) {
    for (const f of t.fieldIds.map((id) => m.fields[id])) {
      if (!f.enumId) f.type.type_name = clean(`${t.name}.${f.name}의 타입`, f.type.type_name, "type");
      if (f.dbdefault?.type === "expression") f.dbdefault.value = clean(`${t.name}.${f.name}의 기본값`, String(f.dbdefault.value), "default");
      for (const id of f.checkIds) m.checks[id].expression = clean(`${t.name}.${f.name}의 CHECK`, m.checks[id].expression, "expression");
    }
    for (const id of t.checkIds ?? []) m.checks[id].expression = clean(`${t.name}의 CHECK`, m.checks[id].expression, "expression");
    for (const id of (t.indexIds ?? []).flatMap((i) => m.indexes[i].columnIds)) {
      const c = m.indexColumns[id];
      if (c.type === "expression") c.value = clean(`${t.name}의 인덱스 식`, c.value, "expression");
    }
  }
}
