// 문서 하나의 상태 표시: 읽는 중·읽기 실패 안내와 충돌·저장 실패 배너 (DESIGN 8.1·8.2).
import type { DocController, DocState } from "./useDocument";

type OpenState = Extract<DocState, { status: "open" }>;

export function DocNotOpen({ state, doc }: { state: Exclude<DocState, OpenState>; doc: DocController }) {
  if (state.status === "loading") return <p className="pane-message">불러오는 중…</p>;
  return (
    <p className="pane-message error">
      읽지 못했습니다: {state.message} <button onClick={() => void doc.load()}>다시 읽기</button>
    </p>
  );
}

const NO_DRAFT = " 복구본도 남기지 못했습니다. 앱을 끄면 이 내용은 사라집니다.";
const timeText = (ms: number) => new Date(ms).toLocaleString("ko-KR", { dateStyle: "medium", timeStyle: "short" });
/** Rust version_of가 만드는 "수정 시각(ns)-크기"에서 시각만 꺼낸다. */
const modifiedMs = (version: string) => Number(version.split("-")[0]) / 1e6;

function recoveredText(recoveredAt: number, diskVersion: string | null) {
  const mine = `지난번에 저장하지 못한 내용을 열었습니다(${timeText(recoveredAt)}). 디스크에는 아직 쓰지 않았습니다.`;
  if (diskVersion === null) return `${mine} 디스크에는 이 파일이 없습니다.`;
  const disk = modifiedMs(diskVersion);
  return `${mine} 디스크의 파일은 ${timeText(disk)}에 바뀌었습니다${disk > recoveredAt ? ". 디스크 쪽이 더 새것입니다" : ""}.`;
}

/** label: 탭 하나가 문서 여러 개를 열 때 어느 파일의 문제인지 붙인다. */
export function DocProblem({ state, doc, label }: { state: OpenState; doc: DocController; label?: string }) {
  const { problem } = state;
  const prefix = label ? `${label}: ` : "";
  if (problem?.kind === "conflict") {
    return (
      <div className="banner conflict" role="alert">
        <span>
          {prefix}
          {problem.recoveredAt !== undefined
            ? recoveredText(problem.recoveredAt, problem.diskVersion)
            : `${problem.diskVersion === null ? "디스크에서 이 파일이 삭제되었습니다." : "앱 밖에서 이 파일이 바뀌었습니다."} 자동 저장을 멈췄습니다. 디스크 내용은 그대로입니다.`}
          {problem.draftFailed && NO_DRAFT}
        </span>
        <button onClick={() => void doc.reloadFromDisk()}>디스크 내용 불러오기</button>
        <button onClick={() => void doc.overwriteDisk()}>내 내용으로 덮어쓰기</button>
      </div>
    );
  }
  if (problem?.kind === "saveFailed") {
    return (
      <div className="banner error" role="alert">
        <span>
          {prefix}저장하지 못했습니다: {problem.message}. 다음 입력 때 다시 시도합니다.
          {problem.draftFailed && NO_DRAFT}
        </span>
        <button onClick={() => void doc.reloadFromDisk()}>내 변경 버리고 디스크 내용 불러오기</button>
      </div>
    );
  }
  return null;
}
