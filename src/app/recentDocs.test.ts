import { expect, test } from "vitest";
import type { DocEntry } from "../api";
import { byRecency, parseRecent, renameRecent, touch, whenText } from "./recentDocs";

const doc = (path: string): DocEntry => ({ path, kind: "erd" });

test("연 문서가 맨 앞으로 오고 겹치지 않는다", () => {
  const list = touch(touch(touch([], "a", 1), "b", 2), "a", 3);
  expect(list).toEqual([{ path: "a", at: 3 }, { path: "b", at: 2 }]);
});

test("이름을 바꾸면 순서와 시각은 그대로고, 새 이름의 옛 기록은 버린다", () => {
  const list = [{ path: "a", at: 3 }, { path: "b", at: 2 }, { path: "c", at: 1 }];
  expect(renameRecent(list, "b", "c")).toEqual([{ path: "a", at: 3 }, { path: "c", at: 2 }]);
});

test("최근 문서 뒤에 연 적 없는 문서를 두고, 목록에 없는 기록은 뺀다", () => {
  const recent = [{ path: "gone", at: 9 }, { path: "c", at: 8 }];
  expect(byRecency([doc("a"), doc("b"), doc("c")], recent).map((d) => d.path)).toEqual(["c", "a", "b"]);
});

test("깨졌거나 형식이 다른 기록은 버린다", () => {
  expect(parseRecent("{")).toEqual([]);
  expect(parseRecent('{"a":1}')).toEqual([]);
  expect(parseRecent('[null,{"path":1,"at":1},{"path":"a","at":1}]')).toEqual([{ path: "a", at: 1 }]);
});

test("연 시각을 날짜 기준으로 말한다", () => {
  const now = new Date(2026, 11, 22, 0, 30).getTime();
  expect(whenText(now - 60_000, now)).toBe("방금 전");
  expect(whenText(now - 20 * 60_000, now)).toBe("오늘");
  expect(whenText(now - 40 * 60_000, now)).toBe("어제"); // 하루가 안 지났어도 날짜가 바뀌었다
  expect(whenText(new Date(2026, 11, 18).getTime(), now)).toBe("12월 18일");
  expect(whenText(new Date(2025, 11, 22).getTime(), now)).toBe("2025년 12월 22일");
});
