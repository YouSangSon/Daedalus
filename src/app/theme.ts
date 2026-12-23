// 화면 밝기. 창의 밝기를 바꾸면 웹 화면의 prefers-color-scheme이 따라 바뀌어 편집기를 하나씩 고치지 않아도 된다 (DESIGN 37).
import { getCurrentWindow } from "@tauri-apps/api/window";

const KEY = "daedalus.theme";
export const THEMES = { system: "컴퓨터 설정대로", light: "밝게", dark: "어둡게" };
export type Theme = keyof typeof THEMES;

export function savedTheme(): Theme {
  const saved = localStorage.getItem(KEY);
  return saved === "light" || saved === "dark" ? saved : "system";
}

export function setTheme(theme: Theme) {
  localStorage.setItem(KEY, theme);
  void getCurrentWindow().setTheme(theme === "system" ? null : theme);
}
