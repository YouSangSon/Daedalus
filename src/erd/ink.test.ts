import { expect, it } from "vitest";
import { inkOn } from "./ink";

const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (background: string) => {
  const l = luminance(background);
  return inkOn(background) === "#000" ? (l + 0.05) / 0.05 : 1.05 / (l + 0.05);
};

it("어떤 바탕색이든 글자와의 명암비가 4.5 이상이다", () => {
  let lowest = Infinity;
  for (let r = 0; r < 256; r += 5) for (let g = 0; g < 256; g += 5) for (let b = 0; b < 256; b += 5) {
    lowest = Math.min(lowest, contrast(`#${[r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("")}`));
  }
  expect(lowest).toBeGreaterThanOrEqual(4.5);
});

it("세 자리 색도 여섯 자리와 같게 읽는다", () => {
  expect([inkOn("#fe0"), inkOn("#ffee00"), inkOn("#14b"), inkOn("#1144bb")]).toEqual(["#000", "#000", "#fff", "#fff"]);
});
