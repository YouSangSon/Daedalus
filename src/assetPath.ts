// Excalidraw는 이 경로 아래 fonts/에서 글꼴을 받는다(DESIGN 10). Excalidraw 모듈보다 먼저 실행되도록 main.tsx가 가장 먼저 import한다.
// CSP 때문에 index.html의 인라인 스크립트로는 넣을 수 없다.
declare global {
  interface Window {
    EXCALIDRAW_ASSET_PATH?: string;
  }
}
window.EXCALIDRAW_ASSET_PATH = "/";
export {};
