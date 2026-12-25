// 막 연 문서의 표시. 문서 하나가 화면을 멈추게 해 앱을 억지로 끄면, 켤 때마다 그 문서를 다시 열어 또 멈춘다.
// 화면이 멈추면 타이머도 돌지 않아 표시가 남는다. 다음에 켤 때 그 문서만 열지 않는다.
// shortcut: 연 지 15초 뒤에 멈추는 문서는 한 번 더 멈춘 뒤에 걸린다. 그런 문서가 나오면 고칠 때도 표시를 남긴다
const key = (root: string) => `daedalus.opening:${root}`;
export const SETTLED_MS = 15_000;

/** 지난번에 멈춘 문서. 한 번 알리면 지운다. */
export function takeStuckDoc(root: string) {
  const path = localStorage.getItem(key(root));
  localStorage.removeItem(key(root));
  return path;
}

/** 문서를 보여 주기 시작했다. 돌려준 함수는 다른 문서로 옮기거나 앱을 제대로 끌 때 부른다. */
export function markOpening(root: string, path: string) {
  localStorage.setItem(key(root), path);
  const done = () => (clearTimeout(timer), localStorage.removeItem(key(root)));
  const timer = setTimeout(done, SETTLED_MS);
  return done;
}
