// 큰 ERD에서 테이블·컬럼·그룹으로 바로 가는 창. 치는 동안에는 그림을 움직이지 않고, 고르면 옮긴다.
import { useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Modal } from "../app/Modal";
import { findInErd, type ErdHit } from "./findInErd";
import type { ErdModel, TableId } from "./model";

const MAX_SHOWN = 50; // 더 있으면 더 치게 한다

export function FindDialog({ model, shown, onPick, onClose }: { model: ErdModel; shown: (id: TableId) => boolean; onPick(hit: ErdHit): void; onClose(): void }) {
  const [query, setQuery] = useState("");
  const [at, setAt] = useState(0);
  const list = useRef<HTMLUListElement>(null);
  const found = useMemo(() => findInErd(model, query), [model, query]);
  const hits = found.slice(0, MAX_SHOWN);

  function onKeyDown(e: KeyboardEvent) {
    if (e.nativeEvent.isComposing) return; // 한글을 조합하는 Enter는 글자를 끝내는 것이다
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (step && hits.length > 0) {
      e.preventDefault();
      const next = (at + step + hits.length) % hits.length;
      setAt(next);
      list.current?.children[next]?.scrollIntoView({ block: "nearest" });
    } else if (e.key === "Enter" && hits[at]) {
      e.preventDefault();
      onPick(hits[at]);
    }
  }

  return (
    <Modal className="erd-find" labelledBy="erd-find-title" onClose={onClose} onBackdrop={onClose}>
      <h2 id="erd-find-title">테이블 찾기</h2>
      <input
        autoFocus
        type="text"
        role="combobox"
        aria-expanded={hits.length > 0}
        aria-controls="erd-find-list"
        aria-activedescendant={hits[at] ? `erd-find-${at}` : undefined}
        aria-label="테이블, 컬럼, 그룹 이름"
        placeholder="테이블, 컬럼, 그룹 이름"
        value={query}
        onChange={(e) => (setQuery(e.target.value), setAt(0))}
        onKeyDown={onKeyDown}
      />
      <ul id="erd-find-list" role="listbox" aria-label="찾은 것" ref={list}>
        {hits.map((hit, i) => (
          <li key={hit.key} id={`erd-find-${i}`} role="option" aria-selected={i === at} onClick={() => onPick(hit)}>
            <span>{hit.label}</span>
            <small>{hit.tables.some(shown) ? hit.kind : `${hit.kind}, 지금 보기에 없음`}</small>
          </li>
        ))}
      </ul>
      <p role="status">{found.length === 0 ? "맞는 이름이 없습니다." : found.length > MAX_SHOWN ? `${found.length}개 가운데 ${MAX_SHOWN}개만 보입니다. 더 치면 좁혀집니다.` : `${found.length}개`}</p>
    </Modal>
  );
}
