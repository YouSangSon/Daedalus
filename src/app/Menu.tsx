// 단추 옆이나 누른 자리에 뜨는 메뉴. 방향키로 오가고 Esc로 닫으며, 닫히면 연 단추로 초점을 돌려준다.
import { useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";

/** 메뉴를 띄울 자리. 오른쪽 클릭이면 누른 점이다. */
export interface MenuAt {
  left: number;
  right: number;
  top: number;
  bottom: number;
  opener: HTMLElement;
}
export function menuAt(opener: HTMLElement, point?: { clientX: number; clientY: number }): MenuAt {
  if (point) return { left: point.clientX, right: point.clientX, top: point.clientY, bottom: point.clientY, opener };
  const { left, right, top, bottom } = opener.getBoundingClientRect();
  return { left, right, top, bottom, opener };
}

interface Props {
  at: MenuAt;
  label: string;
  align?: "left" | "right";
  role?: "menu" | "dialog"; // 고르는 칸이 섞인 메뉴는 dialog다
  onClose(): void;
  children: ReactNode;
}

const EDGE = 8;

let lastOpener: HTMLElement | null = null;
/** 지금 초점이 있는 곳. 메뉴 항목이면 곧 사라지므로 그 메뉴를 연 단추다. */
export const focusOrigin = () => (document.activeElement?.closest(".menu") ? lastOpener : (document.activeElement as HTMLElement | null));

export function Menu({ at, label, align = "left", role = "menu", onClose, children }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<CSSProperties>({ visibility: "hidden", left: 0, top: 0 });

  useLayoutEffect(() => {
    const { offsetWidth: w, offsetHeight: h } = ref.current!;
    const left = Math.max(EDGE, Math.min(align === "right" ? at.right - w : at.left, window.innerWidth - w - EDGE));
    const below = at.bottom + 4;
    const top = below + h + EDGE <= window.innerHeight ? below : Math.max(EDGE, at.top - 4 - h);
    setPlace({ left, top });
  }, [at, align]);

  // 숨은 요소는 초점을 받지 못하므로 자리를 잡은 뒤에 옮긴다
  const placed = place.visibility === undefined;
  useLayoutEffect(() => {
    if (!placed) return;
    const menu = ref.current!;
    lastOpener = at.opener;
    (menu.querySelector<HTMLElement>("button:not(:disabled)") ?? menu).focus(); // 모두 꺼져 있어도 Esc를 받는다
    return () => {
      // WebKit은 단추를 눌러도 초점을 주지 않아, 연 단추를 직접 기억한다. 그 사이 다른 칸이 초점을 받았으면 뺏지 않는다
      const now = document.activeElement;
      if (now === null || now === document.body || menu.contains(now)) at.opener.focus();
    };
  }, [placed, at]);

  function onKeyDown(e: KeyboardEvent) {
    e.stopPropagation(); // 포털 안의 이벤트도 React 부모(목록의 방향키 처리)로 올라간다
    if (e.key === "Escape" || (e.key === "Tab" && role === "menu")) {
      e.preventDefault();
      onClose();
      return;
    }
    if (e.key === "Tab") {
      // 메뉴가 떠 있는 채로 초점이 뒤로 나가지 않게, 단추와 고르는 칸 사이를 돈다
      e.preventDefault();
      const stops = [...ref.current!.querySelectorAll<HTMLElement>("button:not(:disabled), select:not(:disabled), input:not(:disabled)")];
      const from = stops.indexOf(document.activeElement as HTMLElement);
      stops[from < 0 && e.shiftKey ? stops.length - 1 : (from + (e.shiftKey ? -1 : 1) + stops.length) % stops.length]?.focus();
      return;
    }
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (!step || e.target instanceof HTMLSelectElement) return;
    e.preventDefault();
    const items = [...ref.current!.querySelectorAll<HTMLElement>("button:not(:disabled)")];
    const from = items.indexOf(document.activeElement as HTMLElement); // -1: 메뉴의 빈 곳을 눌러 메뉴 자체에 초점이 있다
    items[from < 0 && step < 0 ? items.length - 1 : (from + step + items.length) % items.length]?.focus();
  }

  return createPortal(
    <div
      className="menu-backdrop"
      onClick={(e) => {
        e.stopPropagation();
        if (e.target === e.currentTarget) onClose();
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        if (e.target === e.currentTarget) onClose();
      }}
      onPointerDown={(e) => e.stopPropagation()}
      onKeyDown={onKeyDown}
    >
      <div className="menu" role={role} aria-label={label} tabIndex={-1} ref={ref} style={place}>
        {children}
      </div>
    </div>,
    document.body,
  );
}
