// 문서의 이전 버전을 고르는 창 (DESIGN 42). 되돌리기 전 내용도 버전으로 남으므로 되돌릴지 다시 묻지 않는다.
import { useEffect, useState } from "react";
import { api, type Version } from "../api";
import { Modal } from "./Modal";

interface Props {
  path: string;
  onCopy(at: number): void;
  onRestore(at: number): void;
  onClose(): void;
}

const timeText = (ms: number) => new Date(ms).toLocaleString("ko-KR", { dateStyle: "medium", timeStyle: "medium" });

export function VersionsDialog({ path, onCopy, onRestore, onClose }: Props) {
  const [versions, setVersions] = useState<Version[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => void api.listVersions(path).then(setVersions, (e) => setError(String(e))), [path]);

  return (
    <Modal className="versions" labelledBy="versions-title" onClose={onClose} onBackdrop={onClose}>
      <h2 id="versions-title">이전 버전</h2>
      <p className="modal-path">{path}</p>
      {error !== null && <p role="alert">이전 버전을 읽지 못했습니다: {error}</p>}
      {versions?.length === 0 && <p>아직 없습니다. 문서를 고치면 고치기 전 내용이 여기에 남습니다.</p>}
      {versions !== null && versions.length > 0 && (
        <ul>
          {versions.map(({ at, bytes }) => (
            <li key={at}>
              <span>{timeText(at)}까지</span>
              <small>{Math.ceil(bytes / 1024).toLocaleString()}KB</small>
              <button aria-label={`${timeText(at)}까지의 내용을 사본으로 열기`} onClick={() => onCopy(at)}>
                사본 열기
              </button>
              <button aria-label={`${timeText(at)}까지의 내용으로 되돌리기`} onClick={() => onRestore(at)}>
                되돌리기
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className="versions-rule">이 컴퓨터에 30일 동안 둡니다. 오래된 것일수록 드문드문 남습니다. 되돌리기 전 내용도 여기에 남습니다.</p>
      <div className="modal-actions">
        <button autoFocus onClick={onClose}>
          닫기
        </button>
      </div>
    </Modal>
  );
}
