import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Notices, PASSING_MS } from "./notices";

let logged: string[];
let notices: Notices;
const texts = () => notices.getState().map((n) => n.text);

beforeEach(() => {
  vi.useFakeTimers();
  logged = [];
  notices = new Notices((what, error) => logged.push(`${what}: ${error}`));
});
afterEach(() => vi.useRealTimers());

it("성공과 안내만 스스로 사라지고, 실패는 남아 오류 기록에도 적힌다", () => {
  notices.fail("이름을 바꾸지 못했습니다", "권한이 없습니다");
  notices.tell("저장했습니다");
  expect(texts()).toEqual(["이름을 바꾸지 못했습니다: 권한이 없습니다", "저장했습니다"]);
  vi.advanceTimersByTime(PASSING_MS);
  expect(texts()).toEqual(["이름을 바꾸지 못했습니다: 권한이 없습니다"]);
  vi.advanceTimersByTime(24 * 60 * 60_000);
  expect(texts()).toEqual(["이름을 바꾸지 못했습니다: 권한이 없습니다"]);
  expect(logged).toEqual(["이름을 바꾸지 못했습니다: 권한이 없습니다"]);
});

it("다른 일의 실패는 함께 남고, 같은 일이 또 실패하면 새것 하나만 남는다", () => {
  notices.fail("이름을 바꾸지 못했습니다", "하나");
  notices.fail("폴더를 만들지 못했습니다", "둘");
  notices.fail("이름을 바꾸지 못했습니다", "셋");
  expect(texts()).toEqual(["폴더를 만들지 못했습니다: 둘", "이름을 바꾸지 못했습니다: 셋"]);
  expect(logged).toHaveLength(3);
});

it("한 일이 되면 그 일의 실패만 지운다", async () => {
  notices.fail("폴더를 만들지 못했습니다", "둘");
  expect(await notices.attempt("SQL 파일을 읽지 못했습니다", () => Promise.reject(new Error("없는 파일")))).toBe(null);
  expect(texts()).toEqual(["폴더를 만들지 못했습니다: 둘", "SQL 파일을 읽지 못했습니다: 없는 파일"]);
  expect(await notices.attempt("SQL 파일을 읽지 못했습니다", async () => "dump")).toBe("dump");
  expect(texts()).toEqual(["폴더를 만들지 못했습니다: 둘"]);
});

it("새 안내는 앞의 안내를 바꾸고, 그때부터 다시 잰다", () => {
  notices.tell("하나");
  vi.advanceTimersByTime(PASSING_MS - 1);
  notices.tell("둘");
  vi.advanceTimersByTime(PASSING_MS - 1);
  expect(texts()).toEqual(["둘"]);
  notices.clear("둘");
  expect(texts()).toEqual([]);
});

it("같은 실패가 되풀이되면 새 알림으로 다시 알린다", () => {
  notices.fail("이름을 바꾸지 못했습니다", "권한이 없습니다");
  const [first] = notices.getState();
  notices.fail("이름을 바꾸지 못했습니다", "권한이 없습니다");
  expect(notices.getState()).toHaveLength(1);
  expect(notices.getState()[0].id).not.toBe(first.id); // 화면은 id로 새로 그린다
});
