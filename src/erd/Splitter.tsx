// DBML 편집기와 그림 사이의 경계. 끌거나 방향키로 옮기고, 두 번 누르면 처음 폭으로 돌아간다. 폭은 모든 ERD 탭이 함께 쓴다.
import { useState } from "react";

const KEY = "daedalus.erd.split";
const DEFAULT = 38;
const clamp = (percent: number) => Math.round(Math.min(70, Math.max(20, percent)) * 10) / 10;
const saved = () => clamp(Number(localStorage.getItem(KEY)) || DEFAULT);
// 탭마다 상태를 두지 않고 CSS 변수 하나로 맞춘다
const apply = (percent: number) => document.documentElement.style.setProperty("--split", `${percent}%`);
apply(saved());

export function Splitter() {
  const [percent, setPercent] = useState(saved);
  const move = (to: number) => {
    const next = clamp(to);
    setPercent(next);
    apply(next);
    localStorage.setItem(KEY, String(next));
  };
  return (
    <div
      className="splitter"
      role="separator"
      aria-orientation="vertical"
      aria-label="편집기 폭"
      aria-valuemin={20}
      aria-valuemax={70}
      aria-valuenow={percent}
      tabIndex={0}
      title="끌어서 폭 바꾸기, 두 번 눌러 되돌리기"
      onFocus={() => setPercent(saved())} // 다른 탭에서 바꿨을 수 있다
      onPointerDown={(e) => e.button === 0 && e.currentTarget.setPointerCapture(e.pointerId)}
      onPointerMove={(e) => {
        if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
        const area = e.currentTarget.closest(".erd-editor")!.getBoundingClientRect();
        move(((e.clientX - area.left) / area.width) * 100);
      }}
      onDoubleClick={() => move(DEFAULT)}
      onKeyDown={(e) => {
        const step = { ArrowLeft: -2, ArrowRight: 2 }[e.key];
        if (!step) return;
        e.preventDefault();
        move(saved() + step);
      }}
    />
  );
}
