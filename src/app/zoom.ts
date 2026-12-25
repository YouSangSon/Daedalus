// 화면 확대. 단축키와 메뉴로 바꾸고 이 기기에 기억한다. 웹뷰의 확대 단축키(zoomHotkeysEnabled)는 배율을 기억하지 않고 운영체제마다 달라 쓰지 않는다.
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { logError } from "./logError";

export const ZOOMS = [0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2];
const KEY = "daedalus.zoom";

export const savedZoom = () => ZOOMS.find((z) => z === Number(localStorage.getItem(KEY))) ?? 1;

export type ZoomStep = "zoomIn" | "zoomOut" | "zoomReset";
export const nextZoom = (now: number, step: ZoomStep) =>
  step === "zoomReset" ? 1 : ZOOMS[Math.max(0, Math.min(ZOOMS.length - 1, ZOOMS.indexOf(now) + (step === "zoomIn" ? 1 : -1)))];

export function setZoom(zoom: number) {
  localStorage.setItem(KEY, String(zoom));
  getCurrentWebview().setZoom(zoom).catch((e) => logError("화면을 확대하지 못했습니다", e));
}
