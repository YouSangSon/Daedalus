// 문서에 적힌 SQL 조각 검사 (DESIGN 43). 타입과 백틱으로 적은 식은 만드는 SQL에 그대로 들어간다.
// 조각이 제자리를 벗어나 문을 끝내거나 주석을 열면, 받은 문서가 그 SQL을 실행한 사람의 DB에서 다른 문을 실행한다.
import type { SqlDialect } from "../exportErd.ts";
import type { NormalizedModel } from "./snapshot.ts";

type Place = "type" | "default" | "expression";

// 따옴표 밖에서 문을 끝내거나, 주석을 열거나, psql·mysql 명령(\!)이 되거나, 달러 인용을 여는 글자
const STOPS: Record<SqlDialect, RegExp> = {
  postgres: /;|--|\/\*|\\|\$[\p{L}\p{N}_]*\$/uy,
  mysql: /;|--|\/\*|\\|#|\$[\p{L}\p{N}_]*\$/uy,
  mssql: /;|--|\/\*|\\/y,
  oracle: /;|--|\/\*|\\/y,
};
const QUOTES: Record<SqlDialect, Record<string, string>> = {
  postgres: { "'": "'", '"': '"' },
  mysql: { "'": "'", '"': '"', "`": "`" },
  mssql: { "'": "'", '"': '"', "[": "]" },
  oracle: { "'": "'", '"': '"' },
};
// sqlcmd와 SSMS는 따옴표 밖의 줄 첫머리에서 명령을 읽는다
const LINE_COMMAND = /[\r\n]\s*(?:(?:GO|EXIT|QUIT|RESET|ED|ON\s+ERROR)\b|:|!!)/i;
// T-SQL은 ; 없이도 문이 이어진다. 타입은 괄호 밖에 쓰므로 문이나 ALTER TABLE의 다른 동작을 시작하는 낱말을 막는다
const STATEMENT =
  /\b(?:ADD|ALTER|BACKUP|BEGIN|BREAK|BULK|CHECKPOINT|CLOSE|COMMIT|CONTINUE|COPY|CREATE|DBCC|DEALLOCATE|DECLARE|DELETE|DENY|DISABLE|DROP|ELSE|ENABLE|END|EXEC|EXECUTE|FETCH|GET|GOTO|GRANT|IF|INSERT|KILL|MERGE|MOVE|OPEN|PRINT|RAISERROR|READTEXT|RECEIVE|RECONFIGURE|RENAME|RESTORE|RETURN|REVERT|REVOKE|ROLLBACK|SAVE|SELECT|SEND|SET|SHUTDOWN|THROW|TRUNCATE|UPDATE|UPDATETEXT|USE|WAITFOR|WHILE|WRITETEXT)\b/i;

/** 조각이 제자리를 벗어나는 곳을 찾는다. 없으면 undefined */
function breakout(text: string, dialect: SqlDialect, place: Place): string | undefined {
  // 괄호로 감싸지 않는 자리에서는 쉼표가 다음 컬럼이나 ALTER 동작을 시작한다. @dbml/core는 Oracle 기본값도 감싸지 않는다
  const listed = place === "type" || (place === "default" && dialect === "oracle");
  let bare = ""; // 따옴표 안을 뺀 글
  let depth = 0;
  for (let i = 0; i < text.length; ) {
    const c = text[i];
    const close = QUOTES[dialect][c];
    if (close) {
      const prefix = text.slice(Math.max(0, i - 3), i);
      if (dialect === "oracle" && c === "'" && /(^|[^\w$#])n?q$/i.test(prefix)) return "q'"; // q'[…]'은 닫는 글자를 고를 수 있다
      const escapes = dialect === "mysql" ? c !== "`" : dialect === "postgres" && c === "'" && /(^|[^\w$])e$/i.test(prefix);
      let end = i + 1;
      for (;;) {
        end = text.indexOf(close, end);
        if (end === -1) return "닫히지 않은 따옴표";
        let slashes = 0;
        while (text[end - 1 - slashes] === "\\") slashes++;
        if (escapes && slashes % 2 === 1) return "\\'"; // 서버 설정(sql_mode)에 따라 문자열이 여기서 닫히기도 하고 이어지기도 한다
        if (text[end + 1] !== close) break;
        end += 2;
      }
      bare += "''";
      i = end + 1;
      continue;
    }
    STOPS[dialect].lastIndex = i;
    const stop = STOPS[dialect].exec(text);
    if (stop) return stop[0];
    if (c === "(") depth++;
    if (c === ")" && --depth < 0) return "짝이 맞지 않는 괄호";
    if (c === "," && depth === 0 && listed) return ",";
    bare += c;
    i++;
  }
  if (depth > 0) return "짝이 맞지 않는 괄호";
  if (dialect === "mssql") return (LINE_COMMAND.exec(bare) ?? (place === "type" ? STATEMENT.exec(bare) : null))?.[0].trim();
}

export function assertFragment(where: string, text: string, dialect: SqlDialect, place: Place) {
  const found = breakout(text, dialect, place);
  if (found) throw new Error(`SQL을 만들지 않았습니다. ${where}에 SQL 문을 벗어나는 글이 있습니다(${found}): ${JSON.stringify(text)}`);
}

/** 모델에서 SQL에 그대로 들어가는 타입과 식을 모두 본다. enum 컬럼의 타입은 이름이라 방언이 따옴표로 감싼다 */
export function assertFragments(m: NormalizedModel, dialect: SqlDialect) {
  for (const t of Object.values(m.tables)) {
    for (const f of t.fieldIds.map((id) => m.fields[id])) {
      if (!f.enumId) assertFragment(`${t.name}.${f.name}의 타입`, f.type.type_name, dialect, "type");
      if (f.dbdefault?.type === "expression") assertFragment(`${t.name}.${f.name}의 기본값`, String(f.dbdefault.value), dialect, "default");
      for (const id of f.checkIds) assertFragment(`${t.name}.${f.name}의 CHECK`, m.checks[id].expression, dialect, "expression");
    }
    for (const id of t.checkIds ?? []) assertFragment(`${t.name}의 CHECK`, m.checks[id].expression, dialect, "expression");
    for (const id of (t.indexIds ?? []).flatMap((i) => m.indexes[i].columnIds)) {
      const c = m.indexColumns[id];
      if (c.type === "expression") assertFragment(`${t.name}의 인덱스 식`, c.value, dialect, "expression");
    }
  }
}
