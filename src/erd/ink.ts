// DBML에 쓴 바탕색 위의 글자색. 바탕의 밝기로 검정이나 흰색을 고르면 어떤 색이든 명암비가 4.5를 넘는다(WCAG 2.2 1.4.3).
export function inkOn(background: string): "#000" | "#fff" {
  const hex = background.length === 4 ? background.replace(/[^#]/g, "$&$&") : background; // #RGB
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.179 ? "#000" : "#fff";
}
