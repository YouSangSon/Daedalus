import { expect, test } from "vitest";
import { isNewer } from "./update";

test.each([
  ["v0.1.1", "0.1.0", true],
  ["v0.10.0", "0.9.9", true],
  ["1.0.0", "0.9.9", true],
  ["v0.1.0", "0.1.0", false],
  ["v0.9.9", "0.10.0", false],
  ["v0.2.0-beta", "0.1.0", false],
  ["", "0.1.0", false],
])("%s가 %s보다 새 버전인지: %s", (tag, current, expected) => {
  expect(isNewer(tag, current)).toBe(expected);
});
