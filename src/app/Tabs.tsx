interface Props {
  tabs: string[];
  active: string | null;
  onSelect(path: string): void;
  onClose(path: string): void;
}

const fileName = (path: string) => path.split("/").pop() ?? path;

export function Tabs({ tabs, active, onSelect, onClose }: Props) {
  return (
    <nav className="tabs" role="tablist">
      {tabs.map((path) => (
        <div key={path} className={`tab ${path === active ? "active" : ""}`} role="tab" aria-selected={path === active}>
          <button className="tab-title" title={path} onClick={() => onSelect(path)}>
            {fileName(path)}
          </button>
          <button className="tab-close" aria-label={`${path} 닫기`} onClick={() => onClose(path)}>
            ×
          </button>
        </div>
      ))}
    </nav>
  );
}
