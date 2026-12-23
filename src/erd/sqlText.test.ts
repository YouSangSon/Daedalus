import { describe, expect, it } from "vitest";
import { decodeSql } from "./sqlText";

const SQL = "CREATE TABLE a (id int); -- 똠방";
const utf16 = (text: string, little: boolean) => {
  const bytes = new Uint8Array(2 + text.length * 2);
  const view = new DataView(bytes.buffer);
  [0xfeff, ...[...text].map((c) => c.charCodeAt(0))].forEach((code, i) => view.setUint16(i * 2, code, little));
  return bytes;
};

describe("decodeSql", () => {
  it("UTF-8은 BOM이 있어도 없어도 읽고 BOM은 뺀다", () => {
    expect(decodeSql(new TextEncoder().encode(SQL))).toBe(SQL);
    expect(decodeSql(new TextEncoder().encode("\ufeff" + SQL))).toBe(SQL);
  });
  it("SSMS가 저장한 UTF-16을 읽는다", () => {
    expect(decodeSql(utf16(SQL, true))).toBe(SQL);
    expect(decodeSql(utf16(SQL, false))).toBe(SQL);
  });
  it("CP949를 읽는다", () => {
    // Node의 euc-kr은 옛 KS X 1001까지만 안다. CP949에서 늘어난 글자(똠)는 브라우저에서만 읽힌다
    expect(decodeSql(new Uint8Array([0x2d, 0x2d, 0x20, 0xb0, 0xa1]))).toBe("-- 가");
  });
  it("글자가 아닌 파일은 거절한다", () => {
    for (const bytes of [[0xff, 0xfe, 0x00], [0x53, 0x00, 0x01], [0x89, 0xff, 0xff]]) expect(() => decodeSql(new Uint8Array(bytes))).toThrow("글자를 읽을 수 없는");
  });
});
