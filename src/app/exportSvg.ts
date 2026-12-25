/**
 * 내보낼 SVG에서 바깥 그림의 주소를 지운다. 앱 안에서는 CSP가 막지만, 받은 사람이 브라우저로 열면 그 주소로 접속이 나간다.
 * 사용자가 단 링크(<a>)는 눌러야 열리므로 그대로 둔다.
 */
export function withoutRemoteImages(svg: string): { svg: string; removed: number } {
  let removed = 0;
  const local = svg.replace(/<(?:\w+:)?(?:image|feImage|img)\b(?:"[^"]*"|'[^']*'|[^"'>])*>/gi, (tag) =>
    tag.replace(/(\s(?:xlink:href|href|src|srcset)\s*=\s*)("[^"]*"|'[^']*')/gi, (all, name: string, value: string) => {
      if (/^["']\s*(?:data:|#|["'])/i.test(value)) return all;
      removed++;
      return `${name}""`;
    }),
  );
  return { svg: local, removed };
}

export const REMOTE_IMAGES_REMOVED = "앱 밖의 주소를 가리키는 그림은 뺐습니다. 파일을 여는 사람의 접속이 그 주소로 알려지기 때문입니다.";
