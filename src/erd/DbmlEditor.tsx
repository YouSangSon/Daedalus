// CodeMirror 6 DBML 편집기. 문법 색상과 오류 줄 표시 (DESIGN 2·7).
import { useEffect, useRef } from "react";
import { basicSetup, EditorView } from "codemirror";
import { EditorState, type Text } from "@codemirror/state";
import { lintGutter, setDiagnostics, type Diagnostic } from "@codemirror/lint";
import { dbmlLanguage } from "./dbmlLanguage";
import type { DbmlDiagnostic } from "./parse";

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
