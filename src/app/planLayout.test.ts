import { expect, test } from "vitest";
import type { DocEntry } from "../api";
import { buildTree, folderOf } from "./fileOps";
import { CARD_WIDTH, planLayout, roomsOf } from "./planLayout";

const docsOf = (...paths: string[]): DocEntry[] => paths.map((path) => ({ path, kind: "erd" }));
const treeOf = (docs: DocEntry[]) => buildTree({ docs, folders: [...new Set(docs.map((d) => folderOf(d.path)).filter(Boolean))], skipped: [] });
const plan = (docs: DocEntry[], opened: number, width: number, height: number) => planLayout(roomsOf(treeOf(docs), docs), docs, opened, width, height);

test("하위 폴더로 갈리는 폴더만 나누고, 방 안은 최근 순서다", () => {
  const docs = docsOf("svc/b/x/new.dbml", "top.dbml", "svc/a/one.dbml", "svc/b/old.dbml", "docs/deep/only.dbml", "mix/m.dbml", "mix/in/n.dbml");
  expect(roomsOf(treeOf(docs), docs).map((r) => [r.path, r.docs.map((d) => d.path)])).toEqual([
    ["", ["top.dbml"]],
    ["docs", ["docs/deep/only.dbml"]],
    ["mix", ["mix/m.dbml", "mix/in/n.dbml"]],
    ["svc/a", ["svc/a/one.dbml"]],
    ["svc/b", ["svc/b/x/new.dbml", "svc/b/old.dbml"]],
  ]);
});

test("문서를 다시 열어 최근 순서가 바뀌어도 방의 자리는 그대로다", () => {
  const docs = docsOf("a/1.dbml", "b/1.dbml", "c/1.dbml", "d/1.dbml");
  const at = (d: DocEntry[]) => plan(d, 4, 1020, 756).rooms.map((r) => [r.room.path, r.x, r.y]);
  expect(at([docs[2], docs[0], docs[1], docs[3]])).toEqual(at(docs));
});

test("폴더가 다 들어가지 않으면 최근에 쓴 방만 그리고 나머지는 이름만 모은다", () => {
  const docs = docsOf(...Array.from({ length: 20 }, (_, i) => `f${String(i).padStart(2, "0")}/a.dbml`)).reverse();
  const p = plan(docs, 3, 1020, 756);
  expect(p.rooms.map((r) => r.room.path)).toEqual(["f13", "f14", "f15", "f16", "f17", "f18", "f19"]);
  expect(p.others?.rooms).toHaveLength(13);
});

test("연 적이 없으면 밝힌 방이 없다", () => {
  expect(plan(docsOf("a/1.dbml", "b/1.dbml"), 0, 1020, 756).lit).toBeNull();
});

// 창 크기와 문서 수를 바꿔 가며, 도면이 서로 겹치거나 평면도 밖으로 나가지 않고, 감춘 수가 맞는지 본다
test.each([
  [380, 400], [640, 576], [1020, 756], [1420, 976], [2300, 1300],
])("%i×%i에서 도면이 겹치거나 넘치지 않는다", (width, height) => {
  for (const [folders, each] of [[1, 1], [1, 40], [2, 3], [3, 1], [5, 9], [30, 2]]) {
    const docs = docsOf(...Array.from({ length: folders * each }, (_, i) => `f${i % folders}/${i}.dbml`));
    const p = plan(docs, 5, width, height);
    const label = `폴더 ${folders}, 문서 ${each}`;
    p.cards.forEach((a, i) => {
      expect(a.x >= 28 && a.x + CARD_WIDTH <= p.width - 28 && a.y >= 24 && a.y + p.cardHeight <= p.height - 24, label).toBe(true);
      for (const b of p.cards.slice(i + 1))
        expect(Math.abs(a.x - b.x) >= CARD_WIDTH || Math.abs(a.y - b.y) >= p.cardHeight, label).toBe(true);
    });
    const hidden = p.rooms.reduce((n, r) => n + r.hidden, 0) + (p.others?.rooms.reduce((n, r) => n + r.docs.length, 0) ?? 0);
    expect(p.cards.length + hidden, label).toBe(docs.length);
    expect(p.width, label).toBe(Math.max(width, 516));
  }
});
