import { useEffect, useState, useSyncExternalStore } from "react";
import { subscribeDocs, tabStatus } from "./useDocument";

const CALM_MS = 1000; // 이어서 고치는 동안 저장할 때마다 글이 바뀌며 깜빡이지 않게 한다

/** 문서의 저장 상태. 연 뒤로 고친 적이 없으면 비워 둔다. "저장됨"은 디스크에 쓴 뒤에만 나온다. 탭마다 두어 다른 탭에 다녀와도 이어진다. */
export function SaveState({ path, hidden }: { path: string; hidden: boolean }) {
  const status = useSyncExternalStore(subscribeDocs, () => tabStatus(path));
  const [last, setLast] = useState<"" | "저장 중…" | "저장됨">("");
  useEffect(() => {
    if (status !== "saved") return setLast("저장 중…");
    const timer = setTimeout(() => setLast((text) => text && "저장됨"), CALM_MS);
    return () => clearTimeout(timer);
  }, [status]);
  return (
    <span className={status === "stopped" ? "save-state stopped" : "save-state"} hidden={hidden}>
      {status === "stopped" ? "저장 못 함" : status === "saving" ? "저장 중…" : last}
    </span>
  );
}
