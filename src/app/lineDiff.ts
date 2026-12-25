// 두 글의 줄 단위 차이 (DESIGN 43.2). 충돌을 풀 때와 이전 버전으로 되돌리기 전에 보여 준다.
export type DiffRow = { kind: "same" | "del" | "add"; text: string } | { kind: "skip"; count: number };

const CONTEXT = 3; // 바뀐 줄 앞뒤로 보여 줄 같은 줄
const MAX_CELLS = 10_000_000; // 3,000줄 × 3,000줄쯤. 가장 긴 공통 줄을 찾는 표의 크기

const rowsOf = (kind: "same" | "del" | "add", lines: string[]): DiffRow[] => lines.map((text) => ({ kind, text }));

/** 줄바꿈 문자의 종류(\r\n, \n)는 차이로 치지 않는다. */
export function lineDiff(before: string, after: string): DiffRow[] {
  const [a, b] = [before.split(/\r\n?|\n/), after.split(/\r\n?|\n/)];
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  let tail = 0;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  const middle = changed(a.slice(head, a.length - tail), b.slice(head, b.length - tail));
  return fold([...rowsOf("same", a.slice(0, head)), ...middle, ...rowsOf("same", a.slice(a.length - tail))]);
}

function changed(a: string[], b: string[]): DiffRow[] {
  // shortcut: 바뀐 구간이 이보다 길면 짝을 찾지 않고 통째로 보여 준다. 그런 비교가 잦아지면 Myers 알고리즘으로 바꾼다
  if (a.length * b.length > MAX_CELLS) return [...rowsOf("del", a), ...rowsOf("add", b)];
  const width = b.length + 1;
  const common = new Uint16Array((a.length + 1) * width); // [i, j]: a의 i번째, b의 j번째 줄부터 끝까지 가장 긴 공통 줄 수
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      common[i * width + j] = a[i] === b[j] ? common[(i + 1) * width + j + 1] + 1 : Math.max(common[(i + 1) * width + j], common[i * width + j + 1]);
    }
  }
  const rows: DiffRow[] = [];
  let [i, j] = [0, 0];
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      rows.push({ kind: "same", text: a[i] });
      i++;
      j++;
    } else if (j === b.length || (i < a.length && common[(i + 1) * width + j] >= common[i * width + j + 1])) rows.push({ kind: "del", text: a[i++] });
    else rows.push({ kind: "add", text: b[j++] });
  }
  return rows;
}

/** 바뀐 줄에서 먼 같은 줄을 접는다. */
function fold(rows: DiffRow[]): DiffRow[] {
  const near = new Uint8Array(rows.length);
  rows.forEach((row, at) => row.kind !== "same" && near.fill(1, Math.max(0, at - CONTEXT), at + CONTEXT + 1));
  near.forEach((on, at) => !on && (near[at - 1] ?? 1) && (near[at + 1] ?? 1) && (near[at] = 1)); // 한 줄은 접어도 짧아지지 않는다
  const folded: DiffRow[] = [];
  rows.forEach((row, at) => {
    const last = folded[folded.length - 1];
    if (near[at]) folded.push(row);
    else if (last?.kind === "skip") last.count++;
    else folded.push({ kind: "skip", count: 1 });
  });
  return folded;
}
