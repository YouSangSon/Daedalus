// 문서 하나의 상태 표시: 읽는 중·읽기 실패 안내와 충돌·저장 실패 배너 (DESIGN 8.1·8.2·43.2).
import { createContext, useContext, useState } from "react";
import { CompareDialog } from "./Compare";
import { Modal } from "./Modal";
import { abandonTab, dismissWith, retryWith, revive, type DocController, type DocState } from "./useDocument";

type OpenState = Extract<DocState, { status: "open" }>;

export function DocNotOpen({ state, doc }: { state: Exclude<DocState, OpenState>; doc: DocController }) {
  if (state.status === "loading") return <p className="pane-message">불러오는 중…</p>;
  return (
    <p className="pane-message error">
      읽지 못했습니다: {state.message} <button onClick={() => void doc.load()}>다시 읽기</button>
    </p>
  );
}

const timeText = (ms: number) => new Date(ms).toLocaleString("ko-KR", { dateStyle: "medium", timeStyle: "short" });
/** Rust version_of가 만드는 "수정 시각(ns)-크기"에서 시각만 꺼낸다. */
const modifiedMs = (version: string) => Number(version.split("-")[0]) / 1e6;

function recoveredText(recoveredAt: number, diskVersion: string | null) {
  const mine = `지난번에 저장하지 못한 내용을 열었습니다(${timeText(recoveredAt)}). 디스크에는 아직 쓰지 않았습니다.`;
  if (diskVersion === null) return `${mine} 디스크에는 이 파일이 없습니다.`;
  const disk = modifiedMs(diskVersion);
  return `${mine} 디스크의 파일은 ${timeText(disk)}에 바뀌었습니다${disk > recoveredAt ? ". 디스크 쪽이 더 새것입니다" : ""}.`;
}

/** 배너가 앱에 시키는 일. App이 넣어 준다 */
export const TabActions = createContext<{ saveAside(doc: DocController): void; close(doc: DocController): void }>({ saveAside() {}, close() {} });

/** 내 내용을 이전 버전에 남기고 버린다. 남기지 못하면 되돌릴 수 없으므로 먼저 묻는다. run은 남기지 못하면 던지고, force면 그래도 버린다. */
function Discard({ doc, label, run }: { doc: DocController; label: string; run(force: boolean): Promise<void> }) {
  const [unkept, setUnkept] = useState<string | null>(null);
  const cancel = () => setUnkept(null);
  return (
    <>
      <button onClick={() => void run(false).catch((e) => setUnkept(String(e)))}>{label}</button>
      {unkept !== null && (
        <Modal role="alertdialog" labelledBy="discard-title" onClose={cancel}>
          <h2 id="discard-title">내 내용을 버릴까요?</h2>
          <p className="modal-path">{doc.path}</p>
          <p>이전 버전에 남기지 못해, 버리면 되돌릴 수 없습니다. {unkept}</p>
          <div className="modal-actions">
            <button autoFocus onClick={cancel}>
              취소
            </button>
            <button className="danger" onClick={() => (cancel(), void run(true))}>
              그래도 버리기
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}

/** label: 탭 하나가 문서 여러 개를 열 때 어느 파일의 문제인지 붙인다. */
export function DocProblem({ state, doc, label }: { state: OpenState; doc: DocController; label?: string }) {
  const { problem } = state;
  const { saveAside, close } = useContext(TabActions);
  const [comparing, setComparing] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const prefix = label ? `${label}: ` : "";
  if (!problem) {
    // 고친 뒤에야 저장하지 못한다고 알리면 늦다
    return state.readOnly ? (
      <div className="banner update" role="status">
        <span>{prefix}읽기 전용 파일입니다. 여기서 고친 내용은 이 파일에 저장되지 않습니다.</span>
        <button onClick={() => saveAside(doc)}>사본으로 저장</button>
      </div>
    ) : null;
  }
  const draft = problem.draftFailed ? "복구본도 남기지 못했습니다. 앱을 끄면 이 내용은 사라집니다." : "지금 내용은 복구본에 남겨 두었습니다.";
  const reload = <Discard doc={doc} label="디스크 내용 불러오기" run={(force) => doc.reloadFromDisk(force)} />;
  const aside = <button onClick={() => saveAside(doc)}>사본으로 저장</button>;

  if (problem.kind === "conflict" && problem.diskVersion === null) {
    return (
      <div className="banner conflict" role="alert">
        <span>
          {prefix}
          {problem.recoveredAt !== undefined
            ? recoveredText(problem.recoveredAt, null)
            : problem.unkept !== undefined
              ? `디스크에서 이 파일이 사라졌습니다. 보이는 내용은 아직 이전 버전에 남기지 못했습니다. ${problem.unkept}`
              : "디스크에서 이 파일이 사라졌습니다. 닫아도 보이는 내용은 이전 버전에 남습니다."}
          {problem.draftFailed && ` ${draft}`}
        </span>
        <Discard doc={doc} label="닫기" run={(force) => abandonTab(doc, force).then(() => close(doc))} />
        <button onClick={() => void revive(doc)}>되살리기</button>
      </div>
    );
  }
  if (problem.kind === "conflict") {
    return (
      <div className="banner conflict" role="alert">
        <span>
          {prefix}
          {problem.recoveredAt !== undefined
            ? recoveredText(problem.recoveredAt, problem.diskVersion)
            : problem.unkept !== undefined
              ? `앱 밖에서 이 파일이 바뀌었습니다. 보이는 내용을 이전 버전에 남기지 못해 다시 읽지 않았습니다. ${problem.unkept}`
              : "앱 밖에서 이 파일이 바뀌어 자동 저장을 멈췄습니다. 어느 쪽을 골라도 다른 쪽은 이전 버전에 남습니다."}
          {problem.draftFailed && ` ${draft}`}
        </span>
        <button onClick={() => setComparing(true)}>비교</button>
        {aside}
        {reload}
        <button onClick={() => void doc.overwriteDisk()}>내 내용으로 덮어쓰기</button>
        {comparing && <CompareDialog doc={doc} onClose={() => setComparing(false)} />}
      </div>
    );
  }
  if (problem.kind === "saveFailed") {
    return (
      <div className="banner error" role="alert">
        <span>
          {prefix}저장하지 못했습니다. {problem.message}
          <br />
          30초마다, 그리고 이 창으로 돌아올 때 다시 시도합니다. {draft}
        </span>
        <button disabled={retrying} onClick={() => (setRetrying(true), void retryWith(doc).finally(() => setRetrying(false)))}>
          {retrying ? "저장하는 중…" : "다시 저장"}
        </button>
        {aside}
        {reload}
      </div>
    );
  }
  if (problem.kind === "slow") {
    return (
      <div className="banner error" role="alert">
        <span>
          {prefix}저장이 끝나지 않고 있습니다. 네트워크 드라이브나 외장 디스크의 연결을 확인해 주세요. 끝나면 이어서 저장합니다. {draft}
        </span>
      </div>
    );
  }
  return (
    <div className="banner conflict" role="alert">
      <span>
        {prefix}저장했지만, 고치기 전 내용을 이전 버전에 남기지 못했습니다. {problem.message}
      </span>
      <button onClick={() => dismissWith(doc, problem.message)}>닫기</button>
    </div>
  );
}
