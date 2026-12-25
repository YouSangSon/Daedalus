/** 파일이 더 많이 쓰는 줄바꿈. 섞인 파일을 저장할 때 손대지 않은 줄이 덜 바뀐다. */
export function lineBreakOf(text: string): "\r\n" | "\n" {
  const crlf = text.split("\r\n").length - 1;
  return crlf > text.split("\n").length - 1 - crlf ? "\r\n" : "\n";
}
