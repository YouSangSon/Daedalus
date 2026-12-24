// 화면의 오류를 앱 로그 파일에 남긴다 (DESIGN 41). 이 컴퓨터 밖으로 보내지 않는다.
import { api } from "../api";

export function logError(what: string, error: unknown, where = "") {
  const detail = error instanceof Error ? (error.stack ?? String(error)) : String(error);
  // WebKit의 stack에는 오류 문구가 없다
  const text = error instanceof Error && !detail.includes(error.message) ? `${error}\n${detail}` : detail;
  api.logError(`${what}: ${text}${where}`).catch(console.warn);
}

/** 아무도 잡지 않은 오류를 남긴다. */
export function logUncaught(target: Window) {
  target.addEventListener("error", (e) => {
    if (!e.message.startsWith("ResizeObserver loop")) logError("잡지 못한 오류", e.error ?? e.message); // 크기 재기가 한 프레임 밀렸다는 알림이라 문제가 아니다
  });
  target.addEventListener("unhandledrejection", (e) => logError("잡지 못한 약속 실패", e.reason));
}
