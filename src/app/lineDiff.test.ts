import { describe, expect, it } from "vitest";
import { lineDiff, type DiffRow } from "./lineDiff";

const shown = (rows: DiffRow[]) => rows.map((r) => (r.kind === "skip" ? `…${r.count}` : `${{ same: " ", del: "-", add: "+" }[r.kind]}${r.text}`));
/** 접지 않은 줄에서 한쪽 글을 되살린다 */
const side = (rows: DiffRow[], drop: "del" | "add") => rows.flatMap((r) => (r.kind === "skip" || r.kind === drop ? [] : [r.text])).join("\n");

describe("lineDiff", () => {
  it("바뀐 줄과 앞뒤 세 줄만 보여 주고 나머지는 접는다", () => {
    const before = Array.from({ length: 20 }, (_, i) => `줄 ${i}`);
    const after = before.map((l, i) => (i === 10 ? "고친 줄" : l));
    expect(shown(lineDiff(before.join("\n"), after.join("\n")))).toEqual(["…7", " 줄 7", " 줄 8", " 줄 9", "-줄 10", "+고친 줄", " 줄 11", " 줄 12", " 줄 13", "…6"]);
  });

  it("같은 줄은 짝을 맞추고, 끼워 넣거나 지운 줄만 바뀐 것으로 본다", () => {
    expect(shown(lineDiff("a\nb\nc\nd", "a\nx\nb\nd"))).toEqual([" a", "+x", " b", "-c", " d"]);
  });

  it("접을 줄이 하나뿐이면 그 줄을 보여 준다", () => {
    expect(shown(lineDiff("0\n1\n2\n3\n4", "0\n1\n2\n3\nx"))).toEqual([" 0", " 1", " 2", " 3", "-4", "+x"]);
    expect(shown(lineDiff("0\n1\n2\n3\n4\n5", "0\n1\n2\n3\n4\nx"))).toEqual(["…2", " 2", " 3", " 4", "-5", "+x"]);
  });

  it("줄바꿈 문자만 다르면 차이가 없다", () => {
    expect(shown(lineDiff("a\r\nb\r\n", "a\nb\n"))).toEqual(["…3"]);
    expect(shown(lineDiff("", ""))).toEqual([" "]);
  });

  it("어떤 글이든 두 쪽을 그대로 되살릴 수 있다", () => {
    let seed = 7;
    const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    for (let round = 0; round < 300; round++) {
      const [a, b] = [0, 1].map(() => Array.from({ length: random(7) }, () => "abc"[random(3)]).join("\n"));
      const rows = lineDiff(a, b);
      if (rows.some((r) => r.kind === "skip")) continue;
      expect([side(rows, "add"), side(rows, "del")]).toEqual([a, b]);
    }
  });

  it("바뀐 구간이 아주 길어도 멈추지 않는다", () => {
    const many = (name: string) => Array.from({ length: 20_000 }, (_, i) => `${name} ${i}`).join("\n");
    const rows = lineDiff(many("앞"), many("뒤"));
    expect([rows.length, rows[0].kind, rows[20_000].kind]).toEqual([40_000, "del", "add"]);
  });
});
