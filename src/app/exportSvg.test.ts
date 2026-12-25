import { expect, it } from "vitest";
import { withoutRemoteImages } from "./exportSvg";

it("바깥 그림의 주소만 지우고 담긴 그림과 링크는 둔다", () => {
  const kept = '<image href="data:image/png;base64,AA=="/><a href="https://example.com"><text>a &gt; b</text></a><use href="#x"/><image href="#y"/>';
  expect(withoutRemoteImages(kept)).toEqual({ svg: kept, removed: 0 });
  for (const tag of [
    '<image x="1" xlink:href="https://evil.example/a.png" width="3"/>',
    "<image\n href = 'http://evil.example/a.png'/>",
    '<image alt="a > b" href="//evil.example/a.png"/>',
    '<svg:image href=" HTTPS://evil.example/a.png"/>',
    '<img src="https://evil.example/a.png">',
    '<feImage href="https://evil.example/a.png"/>',
  ]) {
    const { svg, removed } = withoutRemoteImages(`<svg>${tag}${kept}</svg>`);
    expect(svg, tag).not.toMatch(/evil/i);
    expect(svg).toContain(kept);
    expect(removed).toBe(1);
  }
});
