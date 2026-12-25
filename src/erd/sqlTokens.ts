// SQL 파일을 낱말로 훑어 문을 하나씩 준다 (DESIGN 9). 원문은 고치지 않고, 문법도 검사하지 않는다(@dbml/core가 한다).
// 문자열·주석·함수 본문 안의 글을 문으로 잘못 읽지 않으려고 만들었다. 긴 INSERT에서도 빠르도록 문자열은 indexOf로 건너뛴다.
import type { SqlSource } from "./exportErd.ts";

export interface Token {
  kind: "word" | "name" | "string" | "number" | "op"; // name은 따옴표로 감싼 이름이다
  text: string; // 원문 그대로. 따옴표와 앞 글자(E'…', N'…')까지 든다
  at: number;
}
export interface Statement {
  tokens: Token[];
  from: number;
  to: number; // 끝 표시(;, GO)의 앞
}

// 본문에 ;이 든 문. PostgreSQL은 BEGIN ATOMIC 함수와 괄호로 묶은 RULE만 그렇다
const ROUTINE: Partial<Record<SqlSource, RegExp>> = {
  postgres: /^CREATE (OR REPLACE )?(FUNCTION|PROCEDURE|RULE)$/,
  mssql: /^(CREATE|ALTER|CREATE OR ALTER) (PROC|PROCEDURE|FUNCTION|TRIGGER|VIEW)$/,
  oracle: /^(CREATE (OR REPLACE )?((NON)?EDITIONABLE )?(FUNCTION|PROCEDURE|PACKAGE|TRIGGER|TYPE)|DECLARE|BEGIN)$/,
};
// T-SQL은 ; 없이 문이 이어진다
const TSQL_START = /^(ALTER|BEGIN|CREATE|DECLARE|DELETE|DENY|DROP|END|EXEC|EXECUTE|GRANT|IF|INSERT|MERGE|PRINT|REVOKE|SELECT|SET|TRUNCATE|UPDATE|USE)$/i;
const SQLPLUS_LINE = /^(@|(CONN|CONNECT|COLUMN|DEFINE|EXIT|HOST|PROMPT|QUIT|REM|REMARK|SET|SPOOL|UNDEFINE|WHENEVER)\b)/i;
const NUMBER = /0x[0-9a-f]+|(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/iy;
const DOLLAR = /\$(?:[\p{L}_][\p{L}\p{N}_]*)?\$/uy;
const HINT = /\/\*M?!(?!999999)\d*/y; // MySQL이 실행하는 주석(/*!50001 … */). MariaDB 덤프의 첫 줄은 999999라 실행하지 않는다

export function* statements(sql: string, source: SqlSource): Generator<Statement> {
  const word = source === "mssql" ? /[\p{L}_@#][\p{L}\p{M}\p{N}_$@#]*/uy : /[\p{L}_][\p{L}\p{M}\p{N}_$]*/uy;
  const batches = source === "mssql" && /^[ \t]*GO\b/im.test(sql); // GO가 없으면 프로시저의 끝을 알 수 없어 보통 문처럼 나눈다
  let tokens: Token[] = [];
  let depth = 0;
  let routine = false;
  let atomic = 0; // PostgreSQL의 BEGIN ATOMIC … END와 그 안의 CASE … END
  let hinted = false;
  let fresh = true; // 줄의 첫 낱말인가
  let end = ";";
  let i = 0;

  const match = (re: RegExp) => {
    re.lastIndex = i;
    return re.exec(sql)?.[0];
  };
  const lineEnd = () => {
    const n = sql.indexOf("\n", i);
    return n === -1 ? sql.length : n;
  };
  const fail = (what: string) => {
    throw new Error(`${sql.slice(0, i).split("\n").length}번째 줄: ${what}`);
  };
  /** open 자리의 따옴표가 닫힌 다음 자리 */
  const closeQuote = (open: number, quote: string, escapes: boolean) => {
    for (let at = open + 1; ; ) {
      const found = sql.indexOf(quote, at);
      if (found === -1) return fail("닫히지 않은 따옴표가 있습니다") as never;
      let slashes = 0;
      while (escapes && found - 1 - slashes > open && sql[found - 1 - slashes] === "\\") slashes++;
      if (slashes % 2 === 1) at = found + 1;
      else if (sql[found + 1] === quote) at = found + 2;
      else return found + 1;
    }
  };
  const push = (kind: Token["kind"], to: number) => {
    tokens.push({ kind, text: sql.slice(i, to), at: i });
    fresh = false;
    i = to;
  };
  /** 모은 낱말로 문 하나를 끝낸다 */
  const cut = (): Statement[] => {
    const done = tokens.length > 0 ? [{ tokens, from: tokens[0].at, to: i }] : [];
    tokens = [];
    depth = atomic = 0;
    routine = false;
    return done;
  };

  while (i < sql.length) {
    const c = sql[i];
    const next = sql[i + 1];
    if (c === "\n") {
      fresh = true;
      i++;
      continue;
    }
    if (c <= " " || c === "\u00a0" || c === "\ufeff" || c === "\u3000") {
      i++;
      continue;
    }
    const lineComment =
      (c === "-" && next === "-" && (source !== "mysql" || !(sql[i + 2] > " "))) || (c === "#" && source === "mysql") || (c === "/" && next === "/" && source === "snowflake");
    if (lineComment) {
      i = lineEnd();
      continue;
    }
    if (c === "/" && next === "*") {
      const hint = source === "mysql" && match(HINT);
      if (hint) {
        hinted = true;
        i += hint.length;
        continue;
      }
      const nests = source === "postgres" || source === "mssql";
      let level = 1;
      for (let at = i + 2; level > 0; ) {
        const close = sql.indexOf("*/", at);
        if (close === -1) fail("닫히지 않은 주석이 있습니다");
        const open = nests ? sql.indexOf("/*", at) : -1;
        const inner = open !== -1 && open < close;
        level += inner ? 1 : -1;
        at = (inner ? open : close) + 2;
        if (level === 0) i = at;
      }
      continue;
    }
    if (hinted && c === "*" && next === "/") {
      hinted = false;
      i += 2;
      continue;
    }

    // 서버가 아니라 psql, mysql, sqlcmd, SQL*Plus가 읽는 줄
    if (fresh && source !== "snowflake") {
      const line = source === "postgres" ? "" : sql.slice(i, lineEnd()).trim();
      if ((source === "mssql" && /^GO(\s+\d+)?\s*(--.*)?$/i.test(line)) || (source === "oracle" && line === "/")) {
        yield* cut();
        i = lineEnd();
        continue;
      }
      const delimiter = source === "mysql" && tokens.length === 0 && /^DELIMITER\s+(\S+)/i.exec(line);
      if (delimiter) end = delimiter[1];
      if (tokens.length === 0 && (delimiter || (source === "postgres" && c === "\\") || (source === "oracle" && SQLPLUS_LINE.test(line)))) {
        i = lineEnd();
        continue;
      }
    }
    if (source === "mysql" ? sql.startsWith(end, i) : c === ";" && !(routine && (source !== "postgres" || atomic > 0 || depth > 0))) {
      const copies = source === "postgres" && /^COPY$/i.test(tokens[0]?.text) && tokens.some((t) => /^STDIN$/i.test(t.text));
      yield* cut();
      i += source === "mysql" ? end.length : 1;
      if (copies) {
        const last = sql.indexOf("\n\\.", i); // COPY의 데이터는 \.만 있는 줄에서 끝난다
        i = last === -1 ? sql.length : last + 3;
      }
      continue;
    }

    const w = match(word);
    if (w) {
      const quoted = sql[i + w.length] === "'";
      if (quoted && source === "oracle" && /^n?q$/i.test(w)) {
        const open = sql[i + w.length + 1];
        const close = sql.indexOf(`${{ "[": "]", "(": ")", "{": "}", "<": ">" }[open] ?? open}'`, i + w.length + 2);
        if (close === -1) fail("닫히지 않은 따옴표가 있습니다");
        push("string", close + 2);
      } else if (quoted && /^([benx]|_\w+)$/i.test(w)) {
        push("string", closeQuote(i + w.length, "'", source === "mysql" || source === "snowflake" || /^e$/i.test(w)));
      } else {
        const previous = tokens[tokens.length - 1];
        const starts =
          source === "mssql"
            ? depth === 0 && !routine && TSQL_START.test(w) && !/^\s+(COLUMN|CONSTRAINT)\b/i.test(sql.slice(i + w.length, i + w.length + 40))
            : routine && source === "oracle" && previous?.text === ";" && /^(ALTER|COMMENT|CREATE|DROP|GRANT)$/i.test(w); // PL/SQL 본문에는 올 수 없는 문이다
        if (fresh && starts) yield* cut();
        push("word", i + w.length);
        if (!routine && tokens.length <= 6 && (source !== "mssql" || batches)) {
          routine = ROUTINE[source]?.test(tokens.map((t) => t.text.toUpperCase()).join(" ")) ?? false;
        }
        if (source === "postgres" && routine) {
          if (atomic > 0 && /^CASE$/i.test(w)) atomic++;
          else if (atomic > 0 && /^END$/i.test(w)) atomic--;
          else if (/^ATOMIC$/i.test(w) && /^BEGIN$/i.test(previous?.text)) atomic = 1;
        }
      }
      continue;
    }
    if (c === "'" || (c === '"' && source === "mysql")) {
      push("string", closeQuote(i, c, source === "mysql" || source === "snowflake"));
      continue;
    }
    if (c === '"' || c === "`" || (c === "[" && source === "mssql")) {
      push("name", closeQuote(i, c === "[" ? "]" : c, false));
      continue;
    }
    const dollar = (source === "postgres" || source === "snowflake") && c === "$" && match(DOLLAR);
    if (dollar) {
      const close = sql.indexOf(dollar, i + dollar.length);
      if (close === -1) fail("닫히지 않은 따옴표가 있습니다");
      push("string", close + dollar.length);
      continue;
    }
    const number = match(NUMBER);
    if (c === "(") depth++;
    if (c === ")") depth--;
    push(number ? "number" : "op", i + (number?.length ?? (sql.startsWith("::", i) ? 2 : 1)));
  }
  if (atomic > 0) fail("BEGIN ATOMIC으로 시작한 함수가 끝나지 않았습니다");
  yield* cut();
}
