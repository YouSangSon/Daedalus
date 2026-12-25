// 배치 되돌리기와 다시 하기의 기록 (DESIGN 9). 순수 함수다.
import { own, type LayoutFile, type Rect, type XY } from "./layout";
import type { TableId } from "./model";

type Places = Pick<LayoutFile, "tables" | "notes">;
type Changes<T> = Record<string, { before?: T; after?: T }>; // 빠진 쪽은 그때 위치가 없었다

/** 조작 하나가 바꾼 위치만 담는다. 배치를 통째로 담으면 되돌릴 때 그 뒤에 놓인 새 표까지 옛 배치로 덮는다. */
interface Step {
  tables: Changes<XY>;
  notes: Changes<Rect>;
  at: number;
}
export interface History {
  past: Step[];
  future: Step[];
}
export const NO_HISTORY: History = { past: [], future: [] };

const MERGE_MS = 500;

/** 조작 하나를 더한다. 다시 할 것은 사라진다. 바뀐 위치가 없으면 history를 그대로 돌려준다. */
export function record(history: History, before: Places, after: Places, at: number): History {
  const step: Step = { tables: changes(before.tables, after.tables), notes: changes(before.notes, after.notes), at };
  if (namesIn(step) === namesIn({ tables: {}, notes: {}, at })) return history;
  const last = history.past[history.past.length - 1];
  // 방향키를 누르고 있으면 조금씩 수십 번 옮겨진다. 같은 것을 잇달아 옮겼으면 한 단계다
  if (!last || at - last.at >= MERGE_MS || namesIn(last) !== namesIn(step)) return { past: [...history.past, step], future: [] };
  const joined = { tables: join(last.tables, step.tables), notes: join(last.notes, step.notes), at };
  return { past: [...history.past.slice(0, -1), joined], future: [] };
}

/** 한 단계 되돌리거나 다시 한다. 할 것이 없으면 null. 그 단계가 바꾸지 않은 위치는 now 그대로 둔다. */
export function travel(history: History, way: "undo" | "redo", now: Places) {
  const undo = way === "undo";
  const step = undo ? history.past[history.past.length - 1] : history.future[history.future.length - 1];
  if (!step) return null;
  const { past, future } = history;
  return {
    history: undo ? { past: past.slice(0, -1), future: [...future, step] } : { past: [...past, step], future: future.slice(0, -1) },
    places: { tables: apply(now.tables, step.tables, undo), notes: apply(now.notes, step.notes, undo) },
    tables: Object.keys(step.tables),
    notes: Object.keys(step.notes),
  };
}

/** 표 이름을 바꾸면 기록에서도 바꾼다. 아니면 되돌리기가 없어진 이름을 옮긴다. */
export function renameTable(history: History, from: TableId, to: TableId): History {
  const rename = (step: Step): Step => {
    const { [from]: change, ...rest } = step.tables;
    return change ? { ...step, tables: { ...rest, [to]: change } } : step;
  };
  return { past: history.past.map(rename), future: history.future.map(rename) };
}

const namesIn = (step: Step) => JSON.stringify([Object.keys(step.tables), Object.keys(step.notes)]);

function changes<T>(before: Record<string, T>, after: Record<string, T>): Changes<T> {
  const names = new Set([...Object.keys(before), ...Object.keys(after)]);
  const all = [...names].map((name) => [name, { before: own(before, name), after: own(after, name) }] as const);
  return Object.fromEntries(all.filter(([, c]) => JSON.stringify(c.before) !== JSON.stringify(c.after)));
}

const join = <T>(first: Changes<T>, second: Changes<T>): Changes<T> =>
  Object.fromEntries(Object.entries(second).map(([name, c]) => [name, { before: first[name].before, after: c.after }]));

function apply<T>(now: Record<string, T>, step: Changes<T>, undo: boolean): Record<string, T> {
  const rest = Object.entries(now).filter(([name]) => !own(step, name));
  const moved = Object.entries(step).flatMap(([name, { before, after }]) => {
    const to = undo ? before : after;
    return to ? [[name, to] as const] : [];
  });
  return Object.fromEntries([...rest, ...moved]);
}
