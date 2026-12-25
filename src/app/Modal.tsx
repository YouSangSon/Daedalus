// 확인·안내 창. 브라우저의 모달 dialog라 창 뒤로 초점이 나가지 않고, 어디를 눌렀든 Esc로 닫힌다.
import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { focusOrigin } from "./Menu";

// ref는 그릴 때마다 같은 함수여야 한다. 바뀌면 창을 닫았다 다시 연다
function show(dialog: HTMLDialogElement | null) {
  if (!dialog) return;
  const wanted = document.activeElement; // autoFocus로 고른 단추. showModal은 첫 단추로 초점을 옮긴다
  dialog.showModal();
  if (wanted instanceof HTMLElement && dialog.contains(wanted)) wanted.focus();
  return () => dialog.close(); // 열기 전에 있던 곳으로 초점을 돌려준다
}

export function Modal(props: { labelledBy: string; className?: string; role?: "alertdialog"; onClose(): void; onBackdrop?(): void; children: ReactNode }) {
  // 열기 전에 있던 곳으로 초점을 돌려준다. dialog.close()도 하지만 요소가 먼저 떨어져 나가면 듣지 않는다. 부르는 쪽이 다른 곳에 주었으면 둔다
  const [opener] = useState(focusOrigin);
  useEffect(() => () => void (document.activeElement === document.body && opener?.focus()), [opener]);
  // 탭 안에 그리면 다른 탭으로 넘어갈 때 창만 숨고 화면은 계속 막힌다
  return createPortal(
    <dialog
      ref={show}
      className="modal-backdrop"
      role={props.role}
      aria-labelledby={props.labelledBy}
      onCancel={(e) => (e.preventDefault(), props.onClose())}
      onClick={(e) => e.target === e.currentTarget && props.onBackdrop?.()}
    >
      <div className={`modal ${props.className ?? ""}`}>{props.children}</div>
    </dialog>,
    document.body,
  );
}
