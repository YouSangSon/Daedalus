// 가져온 SQL 파일의 바이트 → 글자. SSMS는 UTF-16으로, 옛 한글 Windows 도구는 CP949로 저장한다.
const decode = (label: string, bytes: Uint8Array) => new TextDecoder(label, { fatal: true }).decode(bytes); // BOM은 TextDecoder가 뺀다

export function decodeSql(bytes: Uint8Array): string {
  try {
    if (bytes[0] === 0xff && bytes[1] === 0xfe) return decode("utf-16le", bytes);
    if (bytes[0] === 0xfe && bytes[1] === 0xff) return decode("utf-16be", bytes);
    if (!bytes.includes(0)) {
      try {
        return decode("utf-8", bytes);
      } catch {
        return decode("euc-kr", bytes); // 웹 표준의 euc-kr은 CP949 글자까지 읽는다
      }
    }
  } catch {
    // 아래에서 알린다
  }
  throw new Error("글자를 읽을 수 없는 파일입니다. UTF-8로 저장한 뒤 다시 가져와 주세요. mysqldump로 뽑은 파일이면 --hex-blob을 붙여 다시 뽑아 주세요.");
}
