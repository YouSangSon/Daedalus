// 관계선: 열과 열을 잇고 양 끝에 관계 기호(1, *, 0..1)를 붙인다. DBML 색을 쓰고, 이름·규칙·메모는 마우스를 올리면 보인다 (DESIGN 9·26.2).
import { BaseEdge, getSmoothStepPath, Position, type EdgeProps } from "@xyflow/react";
import type { RefFlowEdge } from "./flow";

export function RefEdge({ id, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, data }: EdgeProps<RefFlowEdge>) {
  const [path] = getSmoothStepPath({ sourceX, sourceY, sourcePosition, targetX, targetY, targetPosition, borderRadius: 6, offset: 24 });
  return (
    <>
      {/* 설명이 있으면 마우스를 받는 굵은 투명 선을 직접 그려 그 안에 title을 둔다. BaseEdge의 것에는 자식을 넣을 수 없다 */}
      <BaseEdge id={id} path={path} style={data?.color ? { stroke: data.color } : undefined} interactionWidth={data?.tooltip ? 0 : undefined} />
      {data?.tooltip && (
        <path d={path} className="react-flow__edge-interaction" fill="none" strokeOpacity={0} strokeWidth={20}>
          <title>{data.tooltip}</title>
        </path>
      )}
      <EndLabel x={sourceX} y={sourceY} position={sourcePosition} text={data?.sourceLabel} />
      <EndLabel x={targetX} y={targetY} position={targetPosition} text={data?.targetLabel} />
    </>
  );
}

function EndLabel({ x, y, position, text }: { x: number; y: number; position: Position; text?: string }) {
  const right = position === Position.Right;
  return (
    <text className="erd-cardinality" x={x + (right ? 6 : -6)} y={y - 5} textAnchor={right ? "start" : "end"}>
      {text}
    </text>
  );
}
