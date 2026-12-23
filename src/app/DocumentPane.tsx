// 문서 한 개의 화면. 확장자로 편집기를 고른다.
import { BoardEditor } from "../board/BoardEditor";
import { DrawioEditor } from "../drawio/DrawioEditor";
import { ErdEditor } from "../erd/ErdEditor";

interface Props {
  path: string;
  active: boolean;
  onCreateBoard: (name: string, text: string) => Promise<boolean>; // 새 보드를 만들어 연다(ERD를 화이트보드로 복사, 읽지 못하는 요소를 뺀 사본)
}

export function DocumentPane({ path, active, onCreateBoard }: Props) {
  if (path.endsWith(".dbml")) return <ErdEditor path={path} onCreateBoard={onCreateBoard} />;
  if (path.endsWith(".drawio")) return <DrawioEditor path={path} active={active} />;
  return <BoardEditor path={path} active={active} onCreateBoard={onCreateBoard} />;
}
