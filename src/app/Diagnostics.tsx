// 문제를 알릴 때 붙여 넣을 정보. 문서와 폴더의 이름, 오류 문구는 넣지 않는다(오류 문구에는 이름이 섞인다). 복사하기 전에 그대로 보여 준다.
import { useEffect, useState } from "react";
import { api, type DocEntry } from "../api";
import { KIND_LABEL, KINDS } from "./NewItemForm";
import { Modal } from "./Modal";
import { kindOf } from "./fileOps";
import { savedTheme, THEMES } from "./theme";
import { autoCheck, type AutoCheck } from "./update";
import { savedZoom } from "./zoom";

const counts = (kinds: string[]) => KINDS.map((kind) => `${KIND_LABEL[kind]} ${kinds.filter((k) => k === kind).length}`).join(", ");

export function diagnosticsText(app: { versions: string; tabs: string[]; docs: DocEntry[]; skipped: number; view: string; settings: string; crashed: boolean }) {
  return [
    app.versions,
    `화면: ${app.view}`,
    `설정: ${app.settings}`,
    `열린 탭: ${counts(app.tabs.map(kindOf))}`,
    `작업 폴더의 문서: ${counts(app.docs.map((d) => d.kind))}, 읽지 못한 폴더 ${app.skipped}`,
    `지난 실행: ${app.crashed ? "비정상으로 끝남" : "정상"}`,
  ].join("\n");
}

export function DiagnosticsDialog({ tabs, docs, skipped, onClose }: { tabs: string[]; docs: DocEntry[]; skipped: number; onClose(): void }) {
  const [text, setText] = useState("");
  const [message, setMessage] = useState("");
  useEffect(() => {
    void Promise.all([api.versions().catch(String), api.lastRunCrashed().catch(() => false), autoCheck().catch((): AutoCheck => "on")]).then(([versions, crashed, check]) =>
      setText(
        diagnosticsText({
          versions, crashed, tabs, docs, skipped,
          view: `${window.innerWidth}x${window.innerHeight}, 배율 ${window.devicePixelRatio}, 확대 ${savedZoom()}`,
          settings: `${THEMES[savedTheme()]}, 새 버전 자동 확인 ${{ on: "켬", off: "끔", managed: "관리자가 끔" }[check]}`,
        }),
      ),
    );
  }, []); // 연 때의 것을 보여 준다

  return (
    <Modal className="mcp" labelledBy="diagnostics-title" onClose={onClose} onBackdrop={onClose}>
      <h2 id="diagnostics-title">진단 정보</h2>
      <p>문제를 알릴 때 붙여 넣으면 원인을 찾기 쉽습니다. 문서와 폴더의 이름, 문서 내용은 들어 있지 않습니다.</p>
      <pre tabIndex={0} aria-label="진단 정보">
        {text}
      </pre>
      <div className="modal-actions">
        <span role="status">{message}</span>
        <button onClick={() => void navigator.clipboard.writeText(text).then(() => setMessage("복사했습니다."), (e) => setMessage(`복사하지 못했습니다: ${e}`))}>복사</button>
        <button autoFocus onClick={onClose}>
          닫기
        </button>
      </div>
    </Modal>
  );
}
