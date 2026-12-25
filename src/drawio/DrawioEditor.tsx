// draw.io 탭: 공식 draw.io 편집기(public/drawio)를 앱과 떼어 놓은 iframe으로 띄우고, 메시지로 열기·자동 저장·내보내기를 잇는다 (DESIGN 10.1·43).
// 떼어 놓은 창에는 앱이 닿지 못한다. 안에서 고칠 것은 frame.ts가 한다.
import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "../api";
import { DocNotOpen, DocProblem } from "../app/DocStatus";
import { commandOf } from "../app/shortcuts";
import { REMOTE_IMAGES_REMOVED, withoutRemoteImages } from "../app/exportSvg";
import { useDocument, type DocController } from "../app/useDocument";
import { drawioProblem, editorUrl, exportBytes } from "./drawioFile";
import { keep, readKept } from "./kept";

const UNREADABLE = "draw.io가 이 파일을 읽지 못했습니다. 원본을 지키려고 바뀐 내용을 저장하지 않습니다. 파일을 고치고 앱으로 돌아오면 다시 읽습니다.";

const ANSWER_MS = 5000; // draw.io의 답을 기다리는 시간
const editors = new Set<(message: object) => void>(); // 열린 draw.io 창마다 하나. 그 창에 메시지를 보낸다

/** draw.io 창이 보내는 메시지. event가 key·store·settled·unsupported인 것과 load의 failed는 frame.ts가 보탠 것이다 */
interface EditorMessage {
  event?: string;
  xml?: unknown;
  data?: unknown;
  format?: unknown;
  filename?: unknown;
  href?: unknown;
  failed?: unknown;
  id?: unknown;
  error?: unknown;
  typed?: unknown;
  key?: unknown;
  code?: unknown;
  value?: unknown;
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
  // 다 열리면 초점을 준다. 숨은 탭에서 다시 읽은 편집기가 초점을 가져가 키 입력을 받지 않도록, 탭이 보일 때 띄운다.
  const [shown, setShown] = useState(active);
  if (active && !shown) setShown(true);
  const problem = useMemo(() => drawioProblem(xml), [xml]);
  const [kept, setKept] = useState<string | null>(null); // draw.io의 설정과 스크래치 패드
  useEffect(() => void readKept().then(setKept), []);

  useEffect(() => {
    if (problem) return;
    // draw.io는 읽다 실패한 페이지를 빈 페이지로 바꾸고도 load를 보낸다. 실패 없이 열었을 때만 저장한다. 아니면 빈 그림이 원본을 덮는다.
    let loaded = false;
    let requested = false;
    let silent = false; // 물었는데 답이 없었다
    let asked = 0;
    const answers = new Map<unknown, (answer: EditorMessage) => void>();
    // 떼어 놓은 출처는 이름이 없어 받는 쪽을 "*"로 적을 수밖에 없다. 그 칸에는 앱의 draw.io만 뜬다(CSP의 frame-src)
    const tell = (message: object) => frame.current?.contentWindow?.postMessage(JSON.stringify(message), "*");
    editors.add(tell);
    doc.stopped = false;
    const stop = (reason: string) => {
      doc.stopped = true;
      setStopped(reason);
    };
    function onMessage(e: MessageEvent) {
      // 탭마다 draw.io가 하나씩 떠 있으므로 이 탭의 iframe이 보낸 메시지만 받는다. 그 안의 스크립트는 믿지 않는다.
      if (!frame.current || e.source !== frame.current.contentWindow || typeof e.data !== "string") return;
      let msg: EditorMessage;
      try {
        msg = JSON.parse(e.data);
      } catch {
        return;
      }
      silent = false;
      switch (msg.event) {
        case "init": {
          // 두 번째 init은 iframe이 스스로 다시 로드됐다는 뜻이다(_self 링크 등). 처음 받은 xml을 다시 넣으면 그 뒤 저장이 낡은 내용으로 디스크를 덮는다.
          if (requested) {
            loaded = false;
            stop("draw.io 편집기가 다시 시작되어 저장을 멈췄습니다. 탭을 닫았다가 다시 여세요.");
            return;
          }
          requested = true;
          tell({ action: "load", xml, title, autosave: 1, exportProtocol: 1 });
          break;
        }
        case "unsupported":
          stop("이 draw.io 버전에서는 읽기 실패나 쓰던 글자를 알 수 없어 파일을 열지 않습니다.");
          break;
        case "load":
          loaded = msg.failed === false;
          if (!loaded) stop(UNREADABLE);
          if (!frame.current?.closest("[hidden]")) frame.current?.focus(); // 떼어 놓은 창은 스스로 초점을 가져오지 못한다
          break;
        case "key":
          // 앱 단축키는 바깥 창에서 누른 것처럼 보낸다. 다른 키는 받지 않는다
          if (typeof msg.key === "string" && typeof msg.code === "string" && commandOf(msg as KeyboardEvent)) {
            window.dispatchEvent(new KeyboardEvent("keydown", msg as KeyboardEventInit));
          }
          break;
        case "store": {
          const { key, value } = msg;
          if (typeof key !== "string" || (typeof value !== "string" && value !== null)) return;
          keep(key, value).catch((err) => setNote({ ok: false, text: `draw.io 설정을 저장하지 못했습니다: ${String(err)}` }));
          editors.forEach((other) => other !== tell && other({ action: "store", key, value }));
          break;
        }
        case "settled":
          answers.get(msg.id)?.(msg);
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
          const { svg: data, removed } = name.endsWith(".svg") ? withoutRemoteImages(msg.data) : { svg: msg.data, removed: 0 };
          Promise.resolve()
            .then(() => api.exportFile(exportBytes(data), name))
            .then(
              (saved) => saved && setNote({ ok: true, text: `저장했습니다: ${saved}${removed ? `. ${REMOTE_IMAGES_REMOVED}` : ""}` }),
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
    // draw.io는 도형의 글자를 다 쓴 뒤에야 autosave를 보낸다. 쓰는 중에 탭을 닫거나 앱을 끄면 그 글자가 사라진다.
    doc.settle = async () => {
      if (!loaded || silent) return; // 열지 못했거나 답이 없는 draw.io에서는 더 받을 것이 없다
      const before = document.activeElement as HTMLElement | null;
      const typing = before === frame.current;
      const id = ++asked;
      const answer = await new Promise<EditorMessage | null>((done) => {
        answers.set(id, done);
        tell({ action: "settle", id, typing });
        setTimeout(done, ANSWER_MS, null);
      });
      answers.delete(id);
      if (!answer) {
        silent = true;
        throw new Error("draw.io가 답하지 않아 쓰던 글자를 저장하지 못했습니다. 다시 하면 그 글자 없이 계속합니다");
      }
      if (answer.error) throw new Error(String(answer.error));
      if (!answer.typed || typing) return;
      const giveBack = () => {
        if (document.activeElement !== frame.current) return;
        frame.current?.blur();
        before?.focus();
      };
      giveBack(); // draw.io는 글자를 마무리하면 초점을 가져간다
      setTimeout(giveBack); // setTimeout(0)에서 한 번 더 가져간다
    };
    return () => {
      doc.settle = null;
      window.removeEventListener("message", onMessage);
      editors.delete(tell);
    };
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
      {/* sandbox에 allow-same-origin을 더하면 draw.io 안의 스크립트가 앱 명령에 닿는다. frame.ts도 그때는 열지 않는다 */}
      {shown && kept !== null && (
        <iframe ref={frame} className="drawio-frame" name={kept} src={editorUrl(location)} sandbox="allow-scripts" allow="clipboard-read; clipboard-write" title={title} />
      )}
    </div>
  );
}
