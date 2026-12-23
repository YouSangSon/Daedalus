// CodeMirror 6 DBML 편집기. 문법 색상과 오류 줄 표시 (DESIGN 2·7).
import { useEffect, useRef } from "react";
import { basicSetup, EditorView } from "codemirror";
import { EditorState, type Text } from "@codemirror/state";
import { placeholder } from "@codemirror/view";
import { lintGutter, setDiagnostics, type Diagnostic } from "@codemirror/lint";
import { dbmlLanguage } from "./dbmlLanguage";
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
    const editor = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc: initial,
        extensions: [
          basicSetup,
          dbmlLanguage,
          lintGutter(),
          placeholder(EXAMPLE),
          EditorView.updateListener.of((update) => {
            if (update.docChanged) onChangeRef.current(update.state.doc.toString());
          }),
        ],
      }),
    });
    view.current = editor;
    return () => editor.destroy();
  }, [initial]);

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
