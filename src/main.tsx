import "./assetPath";
import React from "react";
import ReactDOM from "react-dom/client";
import App from "./app/App";
import "./app/App.css";
import { blockReloadMenu } from "./app/contextMenu";
import { ErrorBoundary } from "./app/ErrorBoundary";
import { logUncaught } from "./app/logError";
import { listenShortcuts } from "./app/shortcuts";
import { savedTheme, setTheme } from "./app/theme";

// draw.io의 _self 링크 등으로 앱이 iframe 안에서 다시 뜨면 같은 창의 종료 이벤트를 받아 바깥 앱의 저장보다 먼저 앱을 끌 수 있다.
if (window.top !== window) {
  document.body.textContent = "Daedalus는 프레임 안에서 열지 않습니다. 탭을 닫았다가 다시 여세요.";
} else {
  logUncaught(window);
  blockReloadMenu(window);
  listenShortcuts(window);
  if (savedTheme() !== "system") setTheme(savedTheme());
  ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
    <React.StrictMode>
      <ErrorBoundary what="앱 화면을" retry="앱 다시 열기" onRetry={() => location.reload()}>
        <App />
      </ErrorBoundary>
    </React.StrictMode>,
  );
}
