// 그룹 상자(TableGroup): 속한 표를 감싸는 테두리와 옅은 바탕, 끌기 손잡이인 이름표 (DESIGN 26.2).
import { memo } from "react";
import type { NodeProps } from "@xyflow/react";
import type { GroupFlowNode } from "./flow";
import { inkOn } from "./ink";
import { GROUP_COLOR } from "./layout";

export const GroupNode = memo(function GroupNode({ data: { group } }: NodeProps<GroupFlowNode>) {
  const color = group.color ?? GROUP_COLOR;
  return (
    <div className="erd-group" style={{ borderColor: color }}>
      <div className="erd-group-fill" style={{ background: color }} />
      <div className="erd-group-label" style={{ background: color, color: inkOn(color) }} title={group.note}>
        {group.name}
      </div>
    </div>
  );
});
