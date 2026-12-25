// CodeMirror 6 DBML 편집기. 문법 색상과 오류 줄 표시 (DESIGN 2·7).
import { useEffect, useRef } from "react";
import { basicSetup, EditorView } from "codemirror";
import { Compartment, EditorState, Prec, type Text } from "@codemirror/state";
import { placeholder } from "@codemirror/view";
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { tags } from "@lezer/highlight";
import { lintGutter, setDiagnostics, type Diagnostic } from "@codemirror/lint";
import { useDark } from "../app/useDark";
import { dbmlLanguage } from "./dbmlLanguage";
import { lineBreakOf } from "./lineBreak";
import type { DbmlDiagnostic } from "./parse";

const EXAMPLE = `// 예시입니다. 쓰기 시작하면 사라집니다.
Table users {
  id int [pk]
  name varchar(80)
}

Table orders {
  id int [pk]
  user_id int [ref: > users.id]
}`;

const colors = HighlightStyle.define([
  { tag: tags.keyword, color: "var(--code-keyword)" },
  { tag: tags.atom, color: "var(--code-atom)" },
  { tag: tags.number, color: "var(--code-number)" },
  { tag: tags.string, color: "var(--code-string)" },
  { tag: tags.comment, color: "var(--code-comment)" },
]);
// 웹 화면의 실행 취소 기록은 하나뿐이라, 다른 곳에서 누른 ⌘Z도 마지막으로 고친 편집기에 온다.
// 받아들이면 보이지 않는 탭의 글까지 되돌리고 저장하므로, 초점이 이 편집기에 있을 때만 듣는다.
const undoOnlyWhenFocused = Prec.highest(
  EditorView.domEventHandlers({
    beforeinput(e, view) {
      if (!e.inputType.startsWith("history") || document.activeElement === view.contentDOM) return false;
      e.preventDefault();
      return true;
    },
  }),
);
const theme = new Compartment(); // 커서, 찾기 창, 풍선 도움말은 CodeMirror의 밝은 색과 어두운 색을 쓴다

interface Props {
  initial: string; // 마운트할 때만 읽는다. 디스크에서 다시 읽으면 부모가 key를 바꿔 새로 마운트한다
  diagnostics: DbmlDiagnostic[];
  onChange: (text: string) => void;
}

export function DbmlEditor({ initial, diagnostics, onChange }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const onChangeRef = useRef(onChange);
  useEffect(() => {
    onChangeRef.current = onChange;
  });

  useEffect(() => {
    const eol = lineBreakOf(initial); // CodeMirror는 줄바꿈을 버린다. 파일이 쓰던 것으로 되돌려 저장한다
    const editor = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc: initial,
        extensions: [
          undoOnlyWhenFocused,
          basicSetup,
          dbmlLanguage,
          syntaxHighlighting(colors),
          theme.of([]),
          lintGutter(),
          placeholder(EXAMPLE),
          EditorView.contentAttributes.of({ "aria-label": "DBML 편집기" }), // 없으면 예시가 이름으로 읽힌다
          EditorView.updateListener.of((update) => {
            if (update.docChanged) onChangeRef.current(update.state.doc.sliceString(0, undefined, eol));
          }),
        ],
      }),
    });
    view.current = editor;
    return () => editor.destroy();
  }, [initial]);

  const dark = useDark();
  useEffect(() => {
    view.current?.dispatch({ effects: theme.reconfigure(EditorView.darkTheme.of(dark)) });
  }, [dark, initial]);

  useEffect(() => {
    const editor = view.current;
    if (editor) editor.dispatch(setDiagnostics(editor.state, diagnostics.map((d) => toCodeMirror(editor.state.doc, d))));
  }, [diagnostics]);

  return <div className="dbml-editor" ref={host} />;
}

/** 오류가 난 줄로 옮긴다. */
export function goTo(editor: HTMLElement, at: DbmlDiagnostic) {
  const view = EditorView.findFromDOM(editor);
  if (!view) return;
  view.dispatch({ selection: { anchor: toCodeMirror(view.state.doc, at).from }, scrollIntoView: true });
  view.focus();
}

// 파싱하는 동안 입력이 더 들어왔을 수 있어, 위치를 문서 범위 안으로 자른다.
function toCodeMirror(doc: Text, d: DbmlDiagnostic): Diagnostic {
  const offset = ({ line, column }: { line: number; column: number }) => {
    const l = doc.line(Math.min(Math.max(line, 1), doc.lines));
    return Math.min(l.from + Math.max(column, 1) - 1, l.to);
  };
  const from = offset(d.from);
  const to = Math.max(offset(d.to), Math.min(from + 1, doc.length));
  return { from, to, severity: "error", message: d.message };
}
