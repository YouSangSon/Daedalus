// 첫 화면 평면도의 치수 계산 (DESIGN 33). 폴더는 방, 문서는 도면. 그리기는 FloorPlan.tsx가 한다.
import type { DocEntry } from "../api";
import { allDocs, type FolderNode } from "./fileOps";

export interface Room {
  path: string; // 작업 폴더 기준. 맨 위에 놓인 문서의 방은 ""
  docs: DocEntry[]; // 최근에 연 순서
}
interface Point {
  x: number;
  y: number;
}
export interface PlacedRoom extends Point {
  room: Room;
  maxWidth: number; // 이름 줄의 너비
  hidden: number; // 자리가 없어 그리지 못한 문서 수
}
export interface Plan {
  width: number;
  height: number;
  walls: string;
  doors: string[];
  lit: (Point & { width: number; height: number }) | null; // 마지막으로 연 문서가 있는 방
  rooms: PlacedRoom[];
  cards: (Point & { doc: DocEntry })[];
  cardHeight: number;
  others: (Point & { width: number; maxHeight: number; rooms: Room[] }) | null; // 방으로 그리지 못한 폴더
}

export const CARD_WIDTH = 184;
const LEFT = 28;
const TOP = 24;
const DOOR = 58;
const GAP = 14; // 도면 사이
const LABEL = 44; // 방 이름이 차지하는 높이
const MIN_COLUMN = 230;
const MIN_ROOM = 230;

/** 방 = 문서가 있는 맨 위 폴더. 그 폴더에 바로 놓인 문서가 없고 여러 하위 폴더로 갈리면 하위 폴더마다 한 방이다. 경로 순이라 최근 순서가 바뀌어도 자리는 그대로다. */
export function roomsOf(tree: FolderNode, ordered: DocEntry[]): Room[] {
  const rank = new Map(ordered.map((d, i) => [d.path, i]));
  const byRank = (docs: DocEntry[]) => [...docs].sort((a, b) => rank.get(a.path)! - rank.get(b.path)!);
  const used = (node: FolderNode) => node.folders.map((folder) => ({ folder, docs: allDocs(folder) })).filter((f) => f.docs.length > 0);
  const rooms = used(tree).flatMap(({ folder, docs }) => {
    const inner = used(folder);
    return folder.docs.length > 0 || inner.length < 2 ? [{ folder, docs }] : inner;
  });
  return [
    ...(tree.docs.length > 0 ? [{ path: "", docs: byRank(tree.docs) }] : []),
    ...rooms.map(({ folder, docs }) => ({ path: folder.path, docs: byRank(docs) })).sort((a, b) => a.path.localeCompare(b.path)),
  ];
}

/**
 * ordered: 모든 문서를 최근에 연 순서로. opened: 그중 앞에서 몇 개가 실제로 연 기록이 있는지.
 * width·height는 평면도가 보이는 칸의 크기다. 낮거나 좁으면 그보다 큰 평면도를 돌려주고, 화면은 스크롤한다.
 */
export function planLayout(all: Room[], ordered: DocEntry[], opened: number, width: number, height: number): Plan {
  const w = Math.max(width - LEFT * 2, MIN_COLUMN * 2);
  const columns = Math.floor(w / MIN_COLUMN);
  const hall = height < 700 ? 68 : 92;

  // 두 줄에 다 들어가지 않으면 최근에 쓴 방만 그리고 나머지는 이름만 한 방에 모은다
  const rank = new Map(ordered.map((d, i) => [d.path, i]));
  const recency = (r: Room) => rank.get(r.docs[0].path)!;
  const kept = all.length > columns * 2 ? new Set([...all].sort((a, b) => recency(a) - recency(b)).slice(0, columns * 2 - 1)) : new Set(all);
  const rest = all.filter((r) => !kept.has(r));
  const boxes: { room: Room | null; size: number }[] = all.filter((r) => kept.has(r)).map((room) => ({ room, size: 1 }));
  if (rest.length > 0) boxes.push({ room: null, size: 1 });
  const half = Math.ceil(boxes.length / 2);
  const rows = [boxes.slice(0, half), boxes.slice(half)].filter((row) => row.length > 0);

  const roomHeight = Math.max(MIN_ROOM, Math.floor((height - TOP * 2 - hall) / rows.length));
  const cardHeight = Math.min(200, roomHeight - 128);
  const lines = Math.max(1, Math.floor((roomHeight - LABEL - DOOR + GAP) / (cardHeight + GAP)));
  // 한 줄은 도면 columns장 너비다. 남는 너비는 문서가 많이 남은 방이 받는다
  const waiting = (b: (typeof boxes)[number]) => (b.room?.docs.length ?? 0) - b.size * lines;
  for (const row of rows) {
    for (let used = row.length; used < columns; used++) {
      const most = row.reduce((a, b) => (waiting(b) > waiting(a) ? b : a));
      if (waiting(most) <= 0) break;
      most.size += 1;
    }
  }

  const upper = TOP + roomHeight; // 윗방의 문이 있는 벽
  const lower = upper + hall; // 아랫방의 문이 있는 벽. 방이 한 줄이면 복도의 아래 벽
  const bottom = rows.length === 1 ? lower : lower + roomHeight;
  const right = LEFT + w;
  const plan: Plan = {
    width: w + LEFT * 2, height: bottom + TOP, walls: `M${LEFT} ${upper}V${TOP}H${right}V${bottom}H${LEFT}V${lower}`, doors: [],
    lit: null, rooms: [], cards: [], cardHeight, others: null,
  };

  rows.forEach((row, side) => {
    const top = side === 0;
    const into = top ? -1 : 1; // 복도에서 방으로 들어가는 방향
    const edge = top ? upper : lower;
    const units = row.reduce((sum, b) => sum + b.size, 0);
    let x = LEFT;
    let from = LEFT;
    row.forEach(({ room, size }, i) => {
      const roomWidth = (w * size) / units;
      const door = x + (roomWidth - DOOR) / 2;
      if (i > 0) plan.walls += `M${x} ${top ? TOP : lower}V${top ? upper : bottom}`;
      plan.walls += `M${from} ${edge}H${door}`;
      from = door + DOOR;
      plan.doors.push(`M${door} ${edge}v${into * DOOR}a${DOOR} ${DOOR} 0 0 ${top ? 1 : 0} ${DOOR} ${-into * DOOR}`);
      if (room === null) {
        plan.others = { x: x + 14, y: lower + DOOR + 6, width: roomWidth - 28, maxHeight: roomHeight - DOOR - 16, rooms: rest };
      } else {
        const perLine = Math.max(1, Math.floor((roomWidth - 12) / (CARD_WIDTH + GAP)));
        const shown = room.docs.slice(0, perLine * lines);
        const inLine = Math.min(perLine, shown.length);
        const space = (roomWidth - inLine * CARD_WIDTH) / (inLine + 1);
        if (opened > 0 && room.docs.includes(ordered[0])) plan.lit = { x, y: top ? TOP : lower, width: roomWidth, height: roomHeight };
        plan.rooms.push({ room, x: x + 14, y: top ? TOP + 9 : bottom - 37, maxWidth: roomWidth - 24, hidden: room.docs.length - shown.length });
        shown.forEach((doc, k) => {
          // 이름이 있는 벽에서 떨어진 거리. 최근 문서를 문 가까운 줄에 둔다
          const down = LABEL + (Math.ceil(shown.length / perLine) - 1 - Math.floor(k / perLine)) * (cardHeight + GAP);
          plan.cards.push({ doc, x: x + space + (k % perLine) * (CARD_WIDTH + space), y: top ? TOP + down : bottom - down - cardHeight });
        });
      }
      x += roomWidth;
    });
    plan.walls += `M${from} ${edge}H${right}`;
  });

  return plan;
}
