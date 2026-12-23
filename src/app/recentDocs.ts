// 최근에 연 문서의 순서. 작업 폴더마다 이 기기의 WebView 저장소에 둔다. 잃어도 문서는 그대로라 저장 실패는 알리지 않는다.
import { useCallback, useEffect, useState } from "react";
import type { DocEntry } from "../api";

export interface Recent {
  path: string;
  at: number; // 연 시각(ms)
}

const LIMIT = 200;
const keyOf = (root: string) => `daedalus.recent:${root}`;

export const touch = (list: Recent[], path: string, at: number): Recent[] => [{ path, at }, ...list.filter((r) => r.path !== path)].slice(0, LIMIT);
export const renameRecent = (list: Recent[], from: string, to: string): Recent[] =>
  list.filter((r) => r.path !== to).map((r) => (r.path === from ? { ...r, path: to } : r));

export function parseRecent(raw: string | null): Recent[] {
  try {
    const list: unknown = JSON.parse(raw ?? "[]");
    return Array.isArray(list) ? list.filter((r): r is Recent => typeof r?.path === "string" && Number.isFinite(r.at)) : [];
  } catch {
    return [];
  }
}

function load(root: string | null): Recent[] {
  try {
    return root === null ? [] : parseRecent(localStorage.getItem(keyOf(root)));
  } catch {
    return [];
  }
}

export function useRecentDocs(root: string | null) {
  const [state, setState] = useState(() => ({ root, list: load(root) }));
  if (state.root !== root) setState({ root, list: load(root) }); // 작업 폴더가 바뀌면 그 폴더의 기록으로 바꾼다
  useEffect(() => {
    if (state.root === null) return;
    try {
      localStorage.setItem(keyOf(state.root), JSON.stringify(state.list));
    } catch (e) {
      console.warn(e);
    }
  }, [state]);
  const change = useCallback((edit: (list: Recent[]) => Recent[]) => setState((s) => ({ ...s, list: edit(s.list) })), []);
  return [state.list, change] as const;
}

/** 최근에 연 문서가 앞, 연 적 없는 문서는 원래 순서로 뒤에 둔다. 목록에 없는 기록은 뺀다. */
export function byRecency(docs: DocEntry[], recent: Recent[]): DocEntry[] {
  const left = new Map(docs.map((d) => [d.path, d]));
  const opened = recent.flatMap((r) => {
    const doc = left.get(r.path);
    left.delete(r.path);
    return doc ?? [];
  });
  return [...opened, ...left.values()];
}

export function whenText(at: number, now: number): string {
  const then = new Date(at);
  const today = new Date(now);
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((day(today) - day(then)) / 86_400_000);
  if (days <= 0) return now - at < 10 * 60_000 ? "방금 전" : "오늘";
  if (days === 1) return "어제";
  const year = then.getFullYear() === today.getFullYear() ? "" : `${then.getFullYear()}년 `;
  return `${year}${then.getMonth() + 1}월 ${then.getDate()}일`;
}
