/** 새로고침 단축키. Windows의 WebView는 브라우저처럼 F5와 Ctrl+R을 받는다. */
export const isReloadKey = (e: Pick<KeyboardEvent, "key" | "code" | "ctrlKey" | "metaKey">) =>
  e.key === "F5" || ((e.ctrlKey || e.metaKey) && (e.code === "KeyR" || e.key.toLowerCase() === "r")); // code: 한글 입력 상태에서도 잡는다

/** WebKit 기본 메뉴의 "Reload"는 앱을 다시 띄워 저장하지 않은 입력을 버린다. 글자 입력 칸의 메뉴(붙여넣기 등)만 남긴다 (DESIGN 31.2). */
export function blockReloadMenu(target: Window) {
  target.addEventListener("contextmenu", (e) => {
    // iframe 안의 요소는 이 창의 Element가 아니라 instanceof로 가릴 수 없다
    const editable = (e.target as Element | null)?.closest?.("input:not([type=range], [type=radio], [type=checkbox], [type=color]), textarea, [contenteditable='true']");
    if (!editable) e.preventDefault();
  });
  target.addEventListener("keydown", (e) => isReloadKey(e) && e.preventDefault(), true);
}
