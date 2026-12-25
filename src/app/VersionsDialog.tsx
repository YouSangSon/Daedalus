// 문서의 이전 버전을 고르는 창 (DESIGN 42·43.2). 되돌리기 전 내용도 버전으로 남으므로 되돌릴지 다시 묻지 않는다.
import { useCallback, useEffect, useState } from "react";
import { api, type Version } from "../api";
import { layoutPathOf } from "../erd/layout";
import { Compare, currentSide, type Side } from "./Compare";
import { kindOf } from "./fileOps";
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
  const [looking, setLooking] = useState<{ at: number; now: Side; then: Side } | null>(null); // 지금과 비교하는 버전
  const [last, setLast] = useState<number | null>(null); // 목록으로 돌아오면 초점을 줄 줄
  const [clearing, setClearing] = useState(false);
  const load = useCallback(() => api.listVersions(path).then(setVersions, (e) => setError(`이전 버전을 읽지 못했습니다. ${e}`)), [path]);
  useEffect(() => void load(), [load]);

  async function look(at: number) {
    setError(null);
    try {
      const [text, layout, now] = await Promise.all([
        api.readVersion(path, at),
        kindOf(path) === "erd" ? api.readVersion(layoutPathOf(path), at).catch(() => null) : null, // 그때는 위치 파일이 없었을 수 있다
        currentSide(path),
      ]);
      setLooking({ at, now: { ...now, title: "지금" }, then: { title: timeText(at), text, layout } });
      setLast(at);
    } catch (e) {
      setError(`그 버전을 읽지 못했습니다. ${e}`);
    }
  }

  async function clear() {
    setClearing(false);
    await api.clearVersions(path).catch((e) => setError(`지우지 못했습니다. ${e}`));
    await load();
  }

  return (
    <Modal className={looking ? "comparing" : "versions"} labelledBy="versions-title" onClose={looking ? () => setLooking(null) : onClose} onBackdrop={onClose}>
      <h2 id="versions-title">{looking ? `${timeText(looking.at)}까지의 내용` : "이전 버전"}</h2>
      <p className="modal-path">{path}</p>
      {error !== null && <p role="alert">{error}</p>}
      {looking ? (
        <>
          <Compare kind={kindOf(path)} before={looking.now} after={looking.then} />
          <div className="modal-actions">
            <button autoFocus onClick={() => setLooking(null)}>
              목록으로
            </button>
            <button onClick={() => onCopy(looking.at)}>사본으로 열기</button>
            <button className="primary" onClick={() => onRestore(looking.at)}>
              이 내용으로 되돌리기
            </button>
          </div>
        </>
      ) : (
        <>
          {versions?.length === 0 && <p>아직 없습니다. 문서를 고치면 고치기 전 내용이 여기에 남습니다.</p>}
          {versions !== null && versions.length > 0 && (
            <ul>
              {versions.map(({ at, bytes, beforeShrink }) => (
                <li key={at}>
                  <span>
                    {timeText(at)}까지{beforeShrink && <b>크게 줄기 전</b>}
                  </span>
                  <small>{Math.ceil(bytes / 1024).toLocaleString()}KB</small>
                  <button autoFocus={at === last} aria-label={`${timeText(at)}까지의 내용을 지금과 비교`} onClick={() => void look(at)}>
                    비교
                  </button>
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
          <p className="versions-rule">
            이 컴퓨터에 30일 동안 둡니다. 오래된 것일수록 드문드문 남고, 크게 줄기 전 내용은 솎아 내지 않습니다. 되돌리기 전 내용도 여기에 남습니다.
          </p>
          {clearing ? (
            <div className="modal-actions" role="alertdialog" aria-label="이전 버전 지우기 확인">
              <span>이 문서의 이전 버전을 모두 지웁니다. 되돌릴 수 없습니다.</span>
              <button autoFocus onClick={() => setClearing(false)}>
                취소
              </button>
              <button className="danger" onClick={() => void clear()}>
                지우기
              </button>
            </div>
          ) : (
            <div className="modal-actions">
              {versions !== null && versions.length > 0 && (
                <button className="danger" onClick={() => setClearing(true)}>
                  모두 지우기
                </button>
              )}
              <button autoFocus={last === null} onClick={onClose}>
                닫기
              </button>
            </div>
          )}
        </>
      )}
    </Modal>
  );
}
