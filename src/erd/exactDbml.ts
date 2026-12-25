// DBML의 숫자와 타입을 적힌 그대로 읽는다 (DESIGN 9). @dbml/core는 숫자를 모두 double로 바꿔 19자리 id가 다른 값이 되고,
// 따옴표 없이 적은 enum('a','b')에서 안쪽 따옴표를 버려 MySQL이 읽지 못하는 enum(a,b)를 만든다.
import type { NormalizedModel, Parser } from "@dbml/core";
import { Compiler, DEFAULT_ENTRY, MemoryProjectLayout, SyntaxTokenKind as Kind } from "@dbml/parse";
import { partialOverflow } from "./parse.ts";

const PLAIN = /^-?\d+(\.\d+)?$/;
/** double로 바꾸면 값이 달라질 수 있는 숫자인가. 유효 숫자 15자리까지는 언제나 그대로다 */
export const losesDigits = (number: string) => PLAIN.test(number) && number.replace(/^[-0.]+|\./g, "").length > 15;

/** 긴 숫자는 백틱 식으로, 문자열이 든 타입은 따옴표로 감싼다. 줄 번호는 바뀌지 않는다 */
function quoteExact(dbml: string): string {
  const layout = new MemoryProjectLayout();
  layout.setSource(DEFAULT_ENTRY, dbml);
  const compiler = new Compiler(layout);
  const large = partialOverflow(compiler);
  if (large) throw { diags: [{ message: large.message, location: { start: large.from } }] }; // describeError가 읽는 모양이다
  const tokens = compiler.parse.tokens(DEFAULT_ENTRY);
  const is = (i: number, kind: Kind) => tokens[i]?.kind === kind;
  let out = "";
  let last = 0;
  const replace = (from: number, to: number, text: string) => {
    out += dbml.slice(last, from) + text;
    last = to;
  };
  for (let i = 0; i < tokens.length; i++) {
    const { start, end, value } = tokens[i];
    if (is(i, Kind.NUMERIC_LITERAL) && losesDigits(value)) {
      const minus = is(i - 1, Kind.OP) && tokens[i - 1].value === "-";
      replace(minus ? tokens[i - 1].start : start, end, `\`${minus ? "-" : ""}${value}\``);
    } else if (is(i, Kind.IDENTIFIER) && is(i + 1, Kind.LPAREN) && is(i + 2, Kind.STRING_LITERAL)) {
      let type = value;
      while (++i < tokens.length - 1 && !is(i, Kind.RPAREN)) type += is(i, Kind.STRING_LITERAL) ? `'${tokens[i].value.replace(/'/g, "''")}'` : tokens[i].value;
      replace(start, tokens[i].end, JSON.stringify(`${type})`));
    }
  }
  return out + dbml.slice(last);
}

export function readExact(dbml: string, core: { Parser: typeof Parser }): NormalizedModel {
  const m = new core.Parser().parse(quoteExact(dbml), "dbmlv2").normalize();
  // 식 기본값은 방언에 따라 괄호가 붙는다. 위에서 감싼 숫자는 숫자로 되돌린다
  for (const f of Object.values(m.fields) as { dbdefault?: { type: string; value: unknown } }[]) {
    if (f.dbdefault?.type === "expression" && losesDigits(String(f.dbdefault.value))) f.dbdefault.type = "number";
  }
  return m;
}
