// 테이블 노드: 머리글과 열 목록. 열마다 양옆에 연결점이 있다 (DESIGN 9).
import { memo } from "react";
import { Handle, Position, type NodeProps } from "@xyflow/react";
import { handleId, type TableFlowNode } from "./flow";
import { inkOn } from "./ink";
import { DEFAULT_SCHEMA, type ErdColumn } from "./model";

const flags = (c: ErdColumn) =>
  [c.pk && "PK", c.notNull && "NN", c.unique && "UQ", c.increment && "AI"].filter(Boolean).join(" ");

export const TableNode = memo(function TableNode({ data: { table } }: NodeProps<TableFlowNode>) {
  return (
    <div className="erd-table" title={table.note}>
      <div className="erd-table-name" style={table.headerColor ? { background: table.headerColor, color: inkOn(table.headerColor) } : undefined}>
        {table.schema === DEFAULT_SCHEMA ? table.name : table.id}
      </div>
      {table.columns.map((c) => (
        <div key={c.name} className="erd-column" title={c.note}>
          <Handle type="source" position={Position.Left} id={handleId("l", c.name)} isConnectable={false} />
          <span className={c.pk ? "erd-column-name pk" : "erd-column-name"}>{c.name}</span>
          <span className="erd-column-type">{c.type}</span>
          <span className="erd-column-flags">{flags(c)}</span>
          <Handle type="source" position={Position.Right} id={handleId("r", c.name)} isConnectable={false} />
        </div>
      ))}
    </div>
  );
});
