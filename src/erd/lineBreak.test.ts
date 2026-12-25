import { expect, it } from "vitest";
import { lineBreakOf } from "./lineBreak";

it("더 많이 쓰인 줄바꿈을 고른다", () => {
  expect(["a\r\nb\r\n", "a\nb\n", "a\r\nb\nc\n", "a\r\nb\r\nc\n", "한 줄"].map(lineBreakOf)).toEqual(["\r\n", "\n", "\n", "\r\n", "\n"]);
});
