// 화면 전체가 함께 쓰는 선 아이콘. 글자가 옆에 있거나 단추에 이름이 있으므로 화면 읽기 프로그램에는 숨긴다.
import type { ReactNode } from "react";

const PATHS = {
  erd: <><rect x="1.5" y="2" width="6" height="5" /><rect x="8.5" y="9" width="6" height="5" /><path d="M4.5 7v4.5h4" /></>,
  board: <path d="M2 12c2-7 4-9 5-8s-3 7-1.5 7.5S10 5 11.5 6s-1.5 5 2.5 5" />,
  drawio: <><rect x="5" y="1.5" width="6" height="4" /><path d="M8 5.5V9M3.5 12V9h9v3" /><circle cx="3.5" cy="13" r="1.3" /><circle cx="12.5" cy="13" r="1.3" /></>,
  sql: <><ellipse cx="8" cy="4" rx="5" ry="2" /><path d="M3 4v8c0 1.1 2.2 2 5 2s5-.9 5-2V4M3 8c0 1.1 2.2 2 5 2s5-.9 5-2" /></>,
  folder: <path d="M1.5 4v8.5h13V5H8L6.5 3h-5z" />,
  plan: <path d="M2 2.5h12v11H2zM8 2.5v4M8 9.5v4M2 8h3.5M9.5 8H14" />,
  plus: <path d="M8 3v10M3 8h10" />,
  chevron: <path d="M6 4l4 4-4 4" />,
  down: <path d="M4.5 6.5L8 10l3.5-3.5" />,
  find: <><circle cx="7" cy="7" r="4" /><path d="M10 10l4 4" /></>,
  check: <path d="M3 8.5l3.5 3.5L13 4.5" />,
  close: <path d="M4.5 4.5l7 7M11.5 4.5l-7 7" />,
  dots: <path d="M3.5 8h.01M8 8h.01M12.5 8h.01" strokeWidth="2.2" />,
  keys: <><rect x="1.5" y="4" width="13" height="8.5" /><path d="M4 7h.01M6.7 7h.01M9.3 7h.01M12 7h.01M5 10h6" /></>,
  tidy: <><rect x="2" y="2" width="5" height="5" /><rect x="9" y="2" width="5" height="5" /><rect x="2" y="9" width="5" height="5" /><rect x="9" y="9" width="5" height="5" /></>,
  undo: <path d="M6 3L2.5 6.5 6 10M3 6.5h6.5a3.5 3.5 0 0 1 0 7H7" />,
  migrate: <path d="M2 5h10M9 2l3 3-3 3M14 11H4M7 8l-3 3 3 3" />,
  sidebar: <path d="M2 3h12v10H2zM6 3v10" />,
  image: <><rect x="2" y="3" width="12" height="10" /><path d="M2 11l4-4 3 3 2-2 3 3" /></>,
  update: <path d="M8 2v8M5 7l3 3 3-3M2.5 13.5h11" />,
  agent: <path d="M2 3h12v10H2zM4.5 6l2 2-2 2M8.5 10h3" />,
  feedback: <path d="M2 3h12v8H7l-3 3v-3H2z" />,
  paper: <path d="M3.5 2h6l3 3v9h-9zM6 8h4M6 10.5h4" />,
  export: <path d="M8 10V2M5 5l3-3 3 3M2.5 9v5h11V9" />,
} satisfies Record<string, ReactNode>;

export function Icon({ name, className = "" }: { name: keyof typeof PATHS; className?: string }) {
  return (
    <svg className={`icon ${className}`} viewBox="0 0 16 16" aria-hidden="true">
      {PATHS[name]}
    </svg>
  );
}
