// 평면도와 비교 창에 놓는 ERD 미리보기. 저장된 위치와 관계를 그대로 줄여 그린다. 평면도에서 그릴 수 없으면 ERD 기호를 둔다.
import { memo, useEffect, useState } from "react";
import { api } from "../api";
import { Icon } from "../app/icons";
import { estimateSize, layoutPathOf, parseLayout, type Rect } from "./layout";
import { parseInWorker } from "./parseClient";

interface Thumb {
  boxes: (Rect & { name: string })[];
  lines: [Rect, Rect][];
}
// 평면도로 돌아올 때마다 다시 파싱하지 않는다. 키에 두 파일의 버전이 들어 있어 파일이 바뀌면 다시 그린다
const cache = new Map<string, { version: string; thumb: Thumb | null }>();

async function thumbOf(text: string, layout: string | null): Promise<Thumb | null> {
  const places = parseLayout(layout)?.tables ?? {};
  const parsed = Object.keys(places).length > 0 ? await parseInWorker(text) : null;
  if (!parsed?.ok) return null;
  const at = new Map(parsed.model.tables.flatMap((t) => (places[t.id] ? [[t.id, { ...places[t.id], ...estimateSize(t), name: t.name }] as const] : [])));
  const lines = parsed.model.refs.flatMap(({ ends: [a, b] }): [Rect, Rect][] => {
    const [from, to] = [at.get(a.table), at.get(b.table)];
    return from && to && from !== to ? [[from, to]] : [];
  });
  return at.size > 0 ? { boxes: [...at.values()], lines } : null;
}

async function load(key: string, path: string): Promise<{ version: string; thumb: Thumb | null }> {
  const [doc, layout] = await Promise.all([api.readDoc(path), api.readDoc(layoutPathOf(path))]);
  const version = `${doc?.version} ${layout?.version}`;
  const known = cache.get(key);
  if (known?.version === version) return known;
  return { version, thumb: doc && (await thumbOf(doc.text, layout?.text ?? null)) };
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

  return thumb ? <Drawing thumb={thumb} /> : <Icon name="erd" className="kind-erd" />;
});

/** 파일이 아니라 받은 내용을 그린다. */
export function ErdPicture({ text, layout }: { text: string; layout: string | null }) {
  const [thumb, setThumb] = useState<Thumb | null | undefined>(undefined); // undefined: 읽는 중
  useEffect(() => {
    let current = true;
    void thumbOf(text, layout).then((drawn) => current && setThumb(drawn));
    return () => void (current = false);
  }, [text, layout]);
  if (thumb === null) return <p>{layout === null ? "위치 파일이 없어" : "문법 오류나 위치 파일 때문에"} 그리지 못합니다.</p>;
  return thumb && <Drawing thumb={thumb} named />;
}

function Drawing({ thumb, named = false }: { thumb: Thumb; named?: boolean }) {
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
          {named && (
            <text x={b.x + 8} y={b.y + 22}>
              {b.name}
            </text>
          )}
        </g>
      ))}
    </svg>
  );
}
