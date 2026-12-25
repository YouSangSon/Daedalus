import { useEffect, useRef, type ReactNode } from "react";
import { baseName, folderOf, kindOf } from "./fileOps";
import { Icon } from "./icons";
import { KEYS } from "./shortcuts";

interface Props {
  tabs: string[];
  active: string | null; // null: 평면도
  unsaved: string[]; // 저장이 멈춘 탭
  sidebar: boolean;
  onSidebar(): void;
  onSelect(path: string | null): void;
  onClose(path: string): void;
  children?: ReactNode; // 탭 줄의 오른쪽 끝
}

export function Tabs({ tabs, active, unsaved, sidebar, onSidebar, onSelect, onClose, children }: Props) {
  // 탭이 많으면 고른 탭이 줄 밖에 있을 수 있다
  const shown = useRef<HTMLDivElement>(null);
  useEffect(() => {
    shown.current?.scrollIntoView({ block: "nearest", inline: "nearest" }); // 새 Chromium에서는 Promise를 돌려주므로 반환하지 않는다
  }, [active]);
  const byKey = useRef(false); // 닫기 단추를 키보드로 눌렀다. 단추가 사라지면 초점을 남은 탭으로 옮긴다
  useEffect(() => {
    if (byKey.current && document.activeElement === document.body) shown.current?.querySelector<HTMLElement>(".tab-title")?.focus();
    byKey.current = false;
  }, [tabs]);
  const sameName = (path: string) => tabs.some((other) => other !== path && baseName(other) === baseName(path));
  const toggle = `왼쪽 목록 ${sidebar ? "접기" : "펼치기"}`;
  return (
    <nav className="tabs" aria-label="열린 문서">
      <button className="tabs-sidebar" aria-label={toggle} aria-expanded={sidebar} title={`${toggle} (${KEYS.sidebar})`} onClick={onSidebar}>
        <Icon name="sidebar" />
      </button>
      <div className="tabs-list">
        <div ref={active === null ? shown : undefined} className={active === null ? "tab active" : "tab"}>
          <button className="tab-title" aria-current={active === null ? "page" : undefined} title={`평면도 (${KEYS.plan})`} onClick={() => onSelect(null)}>
            <Icon name="plan" />
            평면도
          </button>
        </div>
        {tabs.map((path) => (
          <div
            key={path}
            ref={path === active ? shown : undefined}
            className={path === active ? "tab active" : "tab"}
            onMouseDown={(e) => e.button === 1 && e.preventDefault()} // Windows의 가운데 단추 스크롤을 막는다
            onAuxClick={(e) => e.button === 1 && onClose(path)}
          >
            <button className="tab-title" aria-current={path === active ? "page" : undefined} title={path} onClick={() => onSelect(path)}>
              <Icon name={kindOf(path)} className={`kind-${kindOf(path)}`} />
              <span>{baseName(path)}</span>
              {sameName(path) && <small>{folderOf(path) || "맨 위"}</small>}
              {unsaved.includes(path) && <small className="tab-unsaved">저장 안 됨</small>}
            </button>
            <button className="tab-close" aria-label={`${path} 닫기`} title={path === active ? `닫기 (${KEYS.close})` : "닫기"} onClick={(e) => ((byKey.current = e.detail === 0), onClose(path))}>
              <Icon name="close" />
            </button>
          </div>
        ))}
      </div>
      {children}
    </nav>
  );
}
