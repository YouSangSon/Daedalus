import { useSyncExternalStore } from "react";

const query = window.matchMedia("(prefers-color-scheme: dark)");
const subscribe = (run: () => void) => {
  query.addEventListener("change", run);
  return () => query.removeEventListener("change", run);
};

/** 화면이 어두운지. 컴퓨터 설정이나 앱에서 고른 밝기(theme.ts)를 따른다. 앱의 색은 App.css가 스스로 바꾸고, 자기 색을 쓰는 편집기만 이것을 본다. */
export const useDark = () => useSyncExternalStore(subscribe, () => query.matches);
