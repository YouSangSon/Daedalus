// 메모(sticky note): 글을 공백·줄바꿈 그대로 보여 주고, 선택하면 크기를 바꿀 수 있다 (DESIGN 26.2).
import { createContext, memo, useContext } from "react";
import { NodeResizer, type NodeProps } from "@xyflow/react";
import type { NoteFlowNode } from "./flow";
import { inkOn } from "./ink";
import type { Rect } from "./layout";

/** 크기 조정이 끝났을 때 위치·크기를 저장한다. 다이어그램이 제공한다. */
export const NoteResizeEnd = createContext<(name: string, box: Rect) => void>(() => {});

export const NOTE_MIN = { width: 120, height: 60 };

export const NoteNode = memo(function NoteNode({ data: { note }, selected }: NodeProps<NoteFlowNode>) {
  const onResizeEnd = useContext(NoteResizeEnd);
  const plain = note.color === "none";
  return (
    <>
      <NodeResizer isVisible={selected} minWidth={NOTE_MIN.width} minHeight={NOTE_MIN.height} onResizeEnd={(_, box) => onResizeEnd(note.name, box)} />
      {/* nowheel: 글이 길면 노드 안에서 스크롤한다. 없으면 휠이 화면 확대로 간다 */}
      <div className={plain ? "erd-sticky plain nowheel" : "erd-sticky nowheel"} style={plain || !note.color ? undefined : { background: note.color, color: inkOn(note.color) }}>
        {note.content}
      </div>
    </>
  );
});
