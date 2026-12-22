// draw.io 탭: 공식 draw.io 편집기(public/drawio)를 같은 출처 iframe으로 띄우고, embed 메시지로 열기·자동 저장·내보내기를 잇는다 (DESIGN 10.1).
import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "../api";
import { blockReloadMenu } from "../app/contextMenu";
import { DocNotOpen, DocProblem } from "../app/DocStatus";
import { useDocument, type DocController } from "../app/useDocument";
import { drawioProblem, exportBytes } from "./drawioFile";

// 오프라인 1인용이라 클라우드 저장소·서비스 워커·플러그인·수식(math4는 받지 않는다)을 끄고, 저장·종료 버튼은 자동 저장이 대신한다.
// suppressNewWindows: 링크를 window.open(_top 등)으로 열지 않는다. 열면 앱 전체가 다시 로드되어 탭과 저장 대기 내용이 사라진다.
const EDITOR_URL =
  "/drawio/index.html?embed=1&proto=json&spin=1&stealth=1&lockdown=1&pwa=0&plugins=0&math=0&noSaveBtn=1&noExitBtn=1&saveAndExit=0&suppressNewWindows=1&lang=ko";

const UNREADABLE = "draw.io가 이 파일을 읽지 못했습니다. 원본을 지키려고 바뀐 내용을 저장하지 않습니다. 파일을 고치고 앱으로 돌아오면 다시 읽습니다.";

type HandleError = (this: unknown, ...args: unknown[]) => unknown;

interface EditorMessage {
  event?: string;
  xml?: unknown;
  data?: unknown;
  format?: unknown;
  filename?: unknown;
  href?: unknown;
}

export function DrawioEditor({ path, active }: { path: string; active: boolean }) {
  const { state, doc } = useDocument(path);
  if (state.status !== "open") return <DocNotOpen state={state} doc={doc} />;
  return (
    <div className="pane">
      <DocProblem state={state} doc={doc} />
      {/* 앱 밖에서 바뀐 파일을 다시 읽으면 revision이 바뀌어 편집기를 새로 띄운다. */}
      <Diagram key={state.revision} xml={state.initial ?? ""} doc={doc} title={path.split("/").pop()!} active={active} />
    </div>
  );
}

function Diagram({ xml, doc, title, active }: { xml: string; doc: DocController; title: string; active: boolean }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [stopped, setStopped] = useState<string | null>(null); // 저장을 멈춘 이유. 다른 안내가 덮지 않도록 따로 둔다
  // draw.io는 열고 나서 window.focus()를 부른다. 숨은 탭에서 다시 읽은 편집기가 포커스를 가져가 키 입력을 받지 않도록, 탭이 보일 때 띄운다.
  const [shown, setShown] = useState(active);
  if (active && !shown) setShown(true);
  const problem = useMemo(() => drawioProblem(xml), [xml]);

  useEffect(() => {
    if (problem) return;
    // draw.io는 읽다 실패한 페이지를 빈 페이지로 바꾸고도 load를 보낸다. 실패는 handleError 호출로만 드러나므로
    // 열기를 요청한 뒤 load가 올 때까지 그 호출이 없었을 때만 저장한다. 아니면 빈 그림이 원본을 덮는다.
    let loaded = false;
    let failed = false;
    let requested = false;
    function onMessage(e: MessageEvent) {
      const editor = frame.current?.contentWindow;
      // 탭마다 draw.io가 하나씩 떠 있으므로 이 탭의 iframe이 보낸 메시지만 받는다.
      if (!editor || e.source !== editor || typeof e.data !== "string") return;
      let msg: EditorMessage;
      try {
        msg = JSON.parse(e.data);
      } catch {
        return;
      }
      switch (msg.event) {
        case "init": {
          // 두 번째 init은 iframe이 스스로 다시 로드됐다는 뜻이다(_self 링크 등). 처음 받은 xml을 다시 넣으면 그 뒤 저장이 낡은 내용으로 디스크를 덮는다.
          if (requested) {
            loaded = false;
            setStopped("draw.io 편집기가 다시 시작되어 저장을 멈췄습니다. 탭을 닫았다가 다시 여세요.");
            return;
          }
          // 같은 출처라 draw.io 내부에 닿는다. 고정한 버전(scripts/fetch-drawio.sh)의 이름이 바뀌면 열지 않는다.
          const ui = (editor as unknown as { EditorUi?: { prototype: { handleError?: HandleError } } }).EditorUi?.prototype;
          const original = ui?.handleError;
          if (!ui || typeof original !== "function") {
            setStopped("이 draw.io 버전에서는 읽기 실패를 알 수 없어 파일을 열지 않습니다.");
            return;
          }
          requested = true;
          blockReloadMenu(editor as Window);
          ui.handleError = function (...args) {
            failed = true;
            return original.apply(this, args);
          };
          editor.postMessage(JSON.stringify({ action: "load", xml, title, autosave: 1, exportProtocol: 1 }), location.origin);
          break;
        }
        case "load":
          loaded = !failed;
          if (failed) setStopped(UNREADABLE);
          break;
        case "autosave":
        case "save":
          if (typeof msg.xml !== "string") return;
          if (loaded) doc.schedule(msg.xml);
          break;
        case "export": {
          if (typeof msg.data !== "string") return;
          const file = typeof msg.filename === "string" ? msg.filename : `.${String(msg.format)}`;
          // embed 모드의 draw.io는 파일 이름을 몰라 ".drawio.png"처럼 확장자만 보낸다.
          const name = file.startsWith(".") ? title.replace(/\.drawio$/, "") + file : file;
          const data = msg.data;
          Promise.resolve()
            .then(() => api.exportFile(exportBytes(data), name))
            .then(
              (saved) => saved && setNote({ ok: true, text: `저장했습니다: ${saved}` }),
              (err) => setNote({ ok: false, text: `내보내지 못했습니다: ${String(err)}` }),
            );
          break;
        }
        case "openLink":
          // draw.io가 링크를 연 뒤에 보내는 통지다. 새 창은 suppressNewWindows가 막는다. 외부 사이트는 어차피 열 수 없다.
          setNote({ ok: false, text: `링크는 앱 안에서 열지 않습니다: ${String(msg.href)}` });
          break;
      }
    }
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [xml, problem, doc, title]);

  if (problem) {
    return <p className="pane-message error">draw.io 파일을 읽을 수 없습니다({problem}). 파일을 고치고 앱으로 돌아오면 다시 읽습니다.</p>;
  }
  return (
    <div className="drawio-editor">
      {stopped && (
        <p className="erd-note error" role="alert">
          {stopped}
        </p>
      )}
      {note && (
        <p className={note.ok ? "erd-note" : "erd-note error"} role="status">
          {note.text}
        </p>
      )}
      {shown && <iframe ref={frame} className="drawio-frame" src={EDITOR_URL} title={title} />}
    </div>
  );
}
