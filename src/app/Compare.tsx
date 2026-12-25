// 두 내용을 나란히 보여 준다: 그림은 두 쪽, 글은 줄 단위 차이 (DESIGN 43.2). 충돌을 풀 때와 이전 버전으로 되돌리기 전에 쓴다.
import { useEffect, useMemo, useState } from "react";
import { api, type DocKind } from "../api";
import { boardPicture } from "../board/boardPicture";
import { ErdPicture } from "../erd/ErdThumb";
import { layoutPathOf } from "../erd/layout";
import { kindOf } from "./fileOps";
import { lineDiff } from "./lineDiff";
import { Modal } from "./Modal";
import { shownAt, shownWith, type DocController } from "./useDocument";

export interface Side {
  title: string;
  text: string;
  layout: string | null; // ERD의 위치 파일
}

const MAX_ROWS = 2000; // 이보다 많이 바뀌면 앞부분만 보여 준다

/** 디스크에 있는 내용. 문서가 없으면 빈 글이다. */
export async function diskSide(path: string): Promise<Omit<Side, "title">> {
  const [doc, layout] = await Promise.all([api.readDoc(path), kindOf(path) === "erd" ? api.readDoc(layoutPathOf(path)) : null]);
  return { text: doc?.text ?? "", layout: layout?.text ?? null };
}
/** 열어 둔 문서면 편집기에 보이는 내용, 아니면 디스크의 내용 */
export const currentSide = async (path: string) => shownAt(path) ?? (await diskSide(path));

export function Compare({ kind, before, after }: { kind: DocKind; before: Side; after: Side }) {
  if (before.text === after.text && before.layout === after.layout) return <p>두 내용이 같습니다.</p>;
  return (
    <div className="compare">
      {kind === "drawio" ? (
        <p>draw.io 그림은 여기에서 그리지 못합니다. 사본으로 열면 탭에서 나란히 볼 수 있습니다.</p>
      ) : (
        <div className="compare-pictures">
          {[before, after].map((side) => (
            <figure key={side.title}>
              <figcaption>{side.title}</figcaption>
              {kind === "erd" ? <ErdPicture text={side.text} layout={side.layout} /> : <BoardPicture side={side} />}
            </figure>
          ))}
        </div>
      )}
      {kind === "erd" && <TextDiff before={before} after={after} />}
    </div>
  );
}

function BoardPicture({ side }: { side: Side }) {
  const [src, setSrc] = useState<string | null | undefined>(undefined); // undefined: 그리는 중
  useEffect(() => {
    let url: string | undefined;
    let current = true;
    boardPicture(side.text).then(
      (blob) => {
        if (!current) return;
        if (blob) url = URL.createObjectURL(blob);
        setSrc(url ?? null);
      },
      (e) => (console.warn(e), current && setSrc(null)),
    );
    return () => {
      current = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [side.text]);
  if (src === null) return <p>빈 보드이거나 읽을 수 없는 파일입니다.</p>;
  return src === undefined ? <p>그리는 중…</p> : <img src={src} alt={`${side.title}의 그림`} />;
}

function TextDiff({ before, after }: { before: Side; after: Side }) {
  const rows = useMemo(() => lineDiff(before.text, after.text), [before.text, after.text]);
  if (before.text === after.text) return <p>글은 같고 테이블 위치만 다릅니다.</p>;
  if (!rows.some((row) => row.kind === "del" || row.kind === "add")) return <p>글은 같고 줄바꿈 문자의 종류만 다릅니다.</p>;
  return (
    <>
      <p className="diff-key">
        <del>− {before.title}에만 있는 줄</del>
        <ins>+ {after.title}에만 있는 줄</ins>
      </p>
      <div className="diff" role="region" aria-label="글의 차이" tabIndex={0}>
        {rows.slice(0, MAX_ROWS).map((row, i) => {
          if (row.kind === "skip") return <p key={i}>같은 줄 {row.count.toLocaleString()}개</p>;
          const Tag = row.kind === "same" ? "div" : row.kind === "del" ? "del" : "ins";
          return <Tag key={i}>{`${{ same: " ", del: "−", add: "+" }[row.kind]} ${row.text}`}</Tag>;
        })}
        {rows.length > MAX_ROWS && <p>외 {(rows.length - MAX_ROWS).toLocaleString()}줄</p>}
      </div>
    </>
  );
}

/** 충돌한 문서의 디스크 내용과 내 내용을 비교한다. */
export function CompareDialog({ doc, onClose }: { doc: DocController; onClose(): void }) {
  const [sides, setSides] = useState<[Side, Side] | string | null>(null);
  const path = doc.path.replace(/\.layout\.json$/, "");
  useEffect(() => {
    diskSide(path).then(
      (disk) => setSides([{ title: "디스크", ...disk }, { title: "내 내용", ...(shownWith(doc) ?? { text: "", layout: null }) }]),
      (e) => setSides(`읽지 못했습니다. ${e}`),
    );
  }, [doc, path]);
  return (
    <Modal className="comparing" labelledBy="compare-title" onClose={onClose} onBackdrop={onClose}>
      <h2 id="compare-title">디스크와 내 내용 비교</h2>
      <p className="modal-path">{path}</p>
      {typeof sides === "string" ? <p role="alert">{sides}</p> : sides && <Compare kind={kindOf(path)} before={sides[0]} after={sides[1]} />}
      <div className="modal-actions">
        <button autoFocus onClick={onClose}>
          닫기
        </button>
      </div>
    </Modal>
  );
}
