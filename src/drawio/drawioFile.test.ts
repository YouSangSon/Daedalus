import { describe, expect, it } from "vitest";
import { exportBytes } from "./drawioFile";

describe("exportBytes", () => {
  it("base64 data URI(PNG)는 원래 바이트로 되돌린다", () => {
    const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0xff];
    const uri = "data:image/png;base64," + btoa(String.fromCharCode(...png));
    expect([...exportBytes(uri)]).toEqual(png);
  });

  it("글자 그대로 온 SVG는 UTF-8로 쓴다", () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg"><text>주문</text></svg>';
    expect(new TextDecoder().decode(exportBytes(svg))).toBe(svg);
  });
});
