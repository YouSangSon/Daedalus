// DBML 문법 색상용 토크나이저 (DESIGN 7). 색상만 담당하고, 문법 검사는 parse.ts가 한다.
import { StreamLanguage } from "@codemirror/language";

const KEYWORDS = new Set([
  "table", "ref", "enum", "project", "note", "tablegroup", "tablepartial", "records", "indexes", "as",
  "pk", "increment", "unique", "null", "not", "default", "headercolor", "delete", "update", "cascade", "restrict",
]);

interface State {
  blockComment: boolean;
  tripleString: boolean;
}

export const dbmlLanguage = StreamLanguage.define<State>({
  name: "dbml",
  startState: () => ({ blockComment: false, tripleString: false }),
  token(stream, state) {
    if (state.blockComment || state.tripleString) {
      const close = state.blockComment ? "*/" : "'''";
      const style = state.blockComment ? "comment" : "string";
      if (stream.skipTo(close)) {
        stream.match(close);
        state.blockComment = state.tripleString = false;
      } else {
        stream.skipToEnd();
      }
      return style;
    }
    if (stream.eatSpace()) return null;
    if (stream.match("//")) {
      stream.skipToEnd();
      return "comment";
    }
    if (stream.match("/*")) {
      state.blockComment = true;
      return "comment";
    }
    if (stream.match("'''")) {
      state.tripleString = true;
      return "string";
    }
    if (stream.match(/^'(?:[^'\\]|\\.)*'?/) || stream.match(/^"(?:[^"\\]|\\.)*"?/) || stream.match(/^`[^`]*`?/)) return "string";
    if (stream.match(/^#[0-9a-fA-F]{3,8}\b/)) return "atom";
    if (stream.match(/^\d+(?:\.\d+)?/)) return "number";
    if (stream.match(/^(?:<>|[<>-])/)) return "operator";
    if (stream.match(/^[A-Za-z_]\w*/)) return KEYWORDS.has(stream.current().toLowerCase()) ? "keyword" : "variableName";
    stream.next();
    return null;
  },
  languageData: { commentTokens: { line: "//", block: { open: "/*", close: "*/" } } },
});
