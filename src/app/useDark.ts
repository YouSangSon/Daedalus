import { useSyncExternalStore } from "react";

const query = window.matchMedia("(prefers-color-scheme: dark)");
const subscribe = (run: () => void) => {
  query.addEventListener("change", run);
  return () => query.removeEventListener("change", run);
};

/** 컴퓨터가 어두운 화면으로 설정돼 있는지. 앱의 색은 App.css가 스스로 바꾸고, 자기 색을 쓰는 편집기만 이것을 본다. */
export const useDark = () => useSyncExternalStore(subscribe, () => query.matches);
