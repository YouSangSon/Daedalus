import { baseName, kindOf } from "./fileOps";
import { Icon } from "./icons";
import { KEYS } from "./shortcuts";

interface Props {
  tabs: string[];
  active: string | null; // null: 평면도
  onSelect(path: string | null): void;
  onClose(path: string): void;
}

export function Tabs({ tabs, active, onSelect, onClose }: Props) {
  return (
    <nav className="tabs" role="tablist">
      <div className={active === null ? "tab active" : "tab"}>
        <button className="tab-title" role="tab" aria-selected={active === null} title={`평면도 (${KEYS.plan})`} onClick={() => onSelect(null)}>
          <Icon name="plan" />
          평면도
        </button>
      </div>
      {tabs.map((path) => (
        <div key={path} className={path === active ? "tab active" : "tab"}>
          <button className="tab-title" role="tab" aria-selected={path === active} title={path} onClick={() => onSelect(path)}>
            <Icon name={kindOf(path)} className={`kind-${kindOf(path)}`} />
            {baseName(path)}
          </button>
          <button className="tab-close" aria-label={`${path} 닫기`} title={path === active ? `닫기 (${KEYS.close})` : "닫기"} onClick={() => onClose(path)}>
            <Icon name="close" />
          </button>
        </div>
      ))}
    </nav>
  );
}
