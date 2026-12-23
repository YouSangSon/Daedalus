// 평면도에 놓는 ERD 미리보기. 저장된 위치와 관계를 그대로 줄여 그린다. 그릴 수 없으면 ERD 기호를 둔다.
import { memo, useEffect, useState } from "react";
import { api } from "../api";
import { Icon } from "../app/icons";
import { layoutPathOf } from "./ErdEditor";
import { estimateSize, parseLayout, type Rect } from "./layout";
import { parseInWorker } from "./parseClient";

interface Thumb {
  boxes: Rect[];
  lines: [Rect, Rect][];
}
// 평면도로 돌아올 때마다 다시 파싱하지 않는다. 키에 두 파일의 버전이 들어 있어 파일이 바뀌면 다시 그린다
const cache = new Map<string, { version: string; thumb: Thumb | null }>();

async function load(key: string, path: string): Promise<{ version: string; thumb: Thumb | null }> {
  const [doc, layout] = await Promise.all([api.readDoc(path), api.readDoc(layoutPathOf(path))]);
  const version = `${doc?.version} ${layout?.version}`;
  const known = cache.get(key);
  if (known?.version === version) return known;
  const places = parseLayout(layout?.text ?? null)?.tables ?? {};
  const parsed = doc && Object.keys(places).length > 0 ? await parseInWorker(doc.text) : null;
  let thumb: Thumb | null = null;
  if (parsed?.ok) {
    const at = new Map(parsed.model.tables.flatMap((t) => (places[t.id] ? [[t.id, { ...places[t.id], ...estimateSize(t) }] as const] : [])));
    const lines = parsed.model.refs.flatMap(({ ends: [a, b] }): [Rect, Rect][] => {
      const [from, to] = [at.get(a.table), at.get(b.table)];
      return from && to && from !== to ? [[from, to]] : [];
    });
    if (at.size > 0) thumb = { boxes: [...at.values()], lines };
  }
  return { version, thumb };
}

/** diskTick이 바뀌면 파일을 다시 읽는다. */
export const ErdThumb = memo(function ErdThumb({ root, path, diskTick }: { root: string; path: string; diskTick: number }) {
  const key = `${root}\n${path}`;
  const [thumb, setThumb] = useState(cache.get(key)?.thumb ?? null);
  useEffect(() => {
    let current = true;
    load(key, path).then(
      (loaded) => {
        if (!current) return;
        cache.set(key, loaded);
        setThumb(loaded.thumb);
      },
      () => {}, // 미리보기를 못 읽어도 문서는 열 수 있다. 여는 화면이 이유를 알린다
    );
    return () => void (current = false);
  }, [key, path, diskTick]);

  if (!thumb) return <Icon name="erd" className="kind-erd" />;
  const left = Math.min(...thumb.boxes.map((b) => b.x));
  const top = Math.min(...thumb.boxes.map((b) => b.y));
  const width = Math.max(...thumb.boxes.map((b) => b.x + b.width)) - left;
  const height = Math.max(...thumb.boxes.map((b) => b.y + b.height)) - top;
  const pad = Math.max(width, height) * 0.08;
  return (
    <svg className="erd-thumb" viewBox={`${left - pad} ${top - pad} ${width + pad * 2} ${height + pad * 2}`} aria-hidden="true">
      {thumb.lines.map(([a, b], i) => (
        <path key={i} d={`M${a.x + a.width / 2} ${a.y + a.height / 2}L${b.x + b.width / 2} ${b.y + b.height / 2}`} />
      ))}
      {thumb.boxes.map((b, i) => (
        <g key={i}>
          <rect x={b.x} y={b.y} width={b.width} height={b.height} />
          <path d={`M${b.x} ${b.y + 32}h${b.width}`} />
        </g>
      ))}
    </svg>
  );
});
