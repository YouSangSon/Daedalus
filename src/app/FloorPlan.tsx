// 첫 화면: 작업 폴더의 평면도 (DESIGN 33). 폴더는 방, 문서는 그 방에 놓인 도면이다.
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import type { DocEntry, DocKind, Listing, Workspace } from "../api";
import { ErdThumb } from "../erd/ErdThumb";
import { baseName, buildTree, matches } from "./fileOps";
import { Icon } from "./icons";
import { Menu, menuAt, type MenuAt } from "./Menu";
import { KIND_LABEL, KINDS } from "./NewItemForm";
import { CARD_WIDTH, planLayout, roomsOf } from "./planLayout";
import { whenText, type Recent } from "./recentDocs";

interface Props {
  workspace: Workspace;
  listing: Listing;
  docs: DocEntry[]; // 최근에 연 순서
  recent: Recent[];
  diskTick: number;
  state: "reading" | "complete" | "failed"; // 끝까지 읽기 전의 빈 목록은 "문서 없음"이 아니다
  query: string;
  onOpen(path: string): void;
  onCreate(kind: DocKind, folder: string): void;
  onImportSql(): void;
  onReveal(folder: string): void;
}

export function FloorPlan({ workspace, listing, docs, recent, diskTick, state, query, onOpen, onCreate, onImportSql, onReveal }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const [menu, setMenu] = useState<{ folder: string; at: MenuAt } | null>(null);

  useLayoutEffect(() => {
    const element = box.current!;
    const measure = () => setSize({ width: element.clientWidth, height: element.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const rooms = useMemo(() => roomsOf(buildTree(listing), docs), [listing, docs]);
  const openedAt = useMemo(() => new Map(recent.map((r) => [r.path, r.at])), [recent]);
  const opened = useMemo(() => docs.filter((d) => openedAt.has(d.path)).length, [docs, openedAt]);
  const plan = useMemo(() => size && rooms.length > 0 && planLayout(rooms, docs, opened, size.width, size.height), [rooms, docs, opened, size]);
  const now = Date.now();
  const last = opened > 0 ? docs[0].path : null;

  return (
    <div className="plan" ref={box}>
      {size && !plan && state === "reading" && <p className="pane-message">폴더를 읽는 중…</p>}
      {size && !plan && state === "failed" && <p className="pane-message error">폴더를 끝까지 읽지 못했습니다. 앱으로 다시 돌아오면 한 번 더 읽습니다.</p>}
      {size && !plan && state === "complete" && <EmptyPlan name={workspace.name} {...size} onCreate={(kind) => onCreate(kind, "")} onImportSql={onImportSql} />}
      {plan && (
        <div className="sheet" style={{ width: plan.width, height: plan.height }}>
          <svg aria-hidden="true">
            {plan.lit && <rect className="lit" {...plan.lit} />}
            {plan.doors.map((d) => (
              <path key={d} className="door" d={d} />
            ))}
            <path className="wall" d={plan.walls} />
          </svg>
          {plan.rooms.map(({ room, x, y, maxWidth, hidden }) => {
            const name = room.path || workspace.name;
            return (
              <div key={room.path} className="room" style={{ left: x, top: y, maxWidth }}>
                <b title={name}>{name}</b>
                {hidden > 0 && (
                  <button className="room-more" aria-label={`${name}의 문서 ${hidden}개 더 보기`} onClick={() => onReveal(room.path)}>
                    외 {hidden}개
                  </button>
                )}
                <button
                  title="여기에 새로 만들기"
                  aria-label={`${name}에 새로 만들기`}
                  aria-haspopup="menu"
                  aria-expanded={menu?.folder === room.path}
                  onClick={(e) => setMenu({ folder: room.path, at: menuAt(e.currentTarget) })}
                >
                  <Icon name="plus" />
                </button>
              </div>
            );
          })}
          {plan.others && (
            <div className="others" style={{ left: plan.others.x, top: plan.others.y, width: plan.others.width, maxHeight: plan.others.maxHeight }}>
              <b>다른 폴더 {plan.others.rooms.length}개</b>
              {plan.others.rooms.map((room) => (
                <button key={room.path} title={room.path || workspace.name} onClick={() => onReveal(room.path)}>
                  <Icon name="folder" />
                  <span>{room.path || workspace.name}</span>
                  <small>{room.docs.length}</small>
                </button>
              ))}
            </div>
          )}
          {plan.cards.map(({ doc, x, y }) => {
            const at = openedAt.get(doc.path);
            const dim = query.trim() !== "" && !matches(doc.path, query);
            return (
              <button
                key={doc.path}
                className={`card${doc.path === last ? " last" : ""}${dim ? " dim" : ""}`}
                style={{ left: x, top: y, width: CARD_WIDTH, height: plan.cardHeight }}
                title={doc.path}
                onClick={() => onOpen(doc.path)}
              >
                <span className="card-picture">
                  {doc.kind === "erd" && !doc.onlineOnly ? <ErdThumb root={workspace.root} path={doc.path} diskTick={diskTick} /> : <Icon name={doc.kind} className={`kind-${doc.kind}`} />}
                </span>
                <b>{baseName(doc.path)}</b>
                <small>{doc.path === last ? "여기서 이어 하기" : doc.onlineOnly ? "온라인에만 있음" : at === undefined ? KIND_LABEL[doc.kind] : whenText(at, now)}</small>
              </button>
            );
          })}
        </div>
      )}
      {menu && (
        <Menu at={menu.at} label={`${menu.folder || workspace.name}에 새로 만들기`} onClose={() => setMenu(null)}>
          {KINDS.map((kind) => (
            <button key={kind} role="menuitem" onClick={() => (setMenu(null), onCreate(kind, menu.folder))}>
              <Icon name={kind} className={`kind-${kind}`} />
              {KIND_LABEL[kind]}
            </button>
          ))}
        </Menu>
      )}
    </div>
  );
}

/** 문서가 없는 작업 폴더: 아직 짓지 않은 방 하나 */
function EmptyPlan(props: { name: string; width: number; height: number; onCreate(kind: DocKind): void; onImportSql(): void }) {
  const width = Math.max(props.width, 560);
  const height = Math.max(props.height, 360);
  const [right, bottom, middle] = [width - 28, height - 24, height / 2];
  return (
    <div className="sheet" style={{ width, height }}>
      <svg aria-hidden="true">
        <path className="unbuilt" d={`M28 ${middle - 46}V24H${right}V${bottom}H28V${middle + 46}`} />
      </svg>
      <div className="first" style={{ left: 72, width: Math.min(560, right - 92), top: middle - 82 }}>
        <h2>첫 문서를 만드세요</h2>
        <p>{props.name} 폴더에 아직 문서가 없습니다. 만든 문서는 이 폴더에 파일로 저장됩니다.</p>
        <div>
          {KINDS.map((kind) => (
            <button key={kind} onClick={() => props.onCreate(kind)}>
              <Icon name={kind} className={`kind-${kind}`} />
              {KIND_LABEL[kind]}
            </button>
          ))}
          <button onClick={props.onImportSql}>
            <Icon name="sql" />
            SQL 파일 가져오기
          </button>
        </div>
      </div>
    </div>
  );
}
