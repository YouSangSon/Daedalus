import { describe, expect, it } from "vitest";
import type { Listing } from "../api";
import { addDoc, addFolder, DocList, FULL_DEPTH, moveItem, removeItem, SHALLOW_DEPTH } from "./docList";

const listing = (...paths: string[]): Listing => ({ docs: paths.map((path) => ({ path, kind: "erd" as const })), folders: [], skipped: [] });
const tick = () => new Promise((r) => setTimeout(r));

/** 훑기마다 손으로 끝내는 디스크 */
function slowDisk() {
  const walks: { depth: number; done: (l: Listing) => Promise<unknown>; fail: () => Promise<unknown> }[] = [];
  const list = new DocList(
    (depth) =>
      new Promise((resolve, reject) =>
        walks.push({ depth, done: (l) => (resolve(l), tick()), fail: () => (reject(new Error("권한 없음")), tick()) }),
      ),
  );
  const errors: unknown[] = [];
  list.onError = (e) => errors.push(e);
  const paths = () => list.getState().listing.docs.map((d) => d.path);
  return { walks, list, paths, errors };
}

describe("문서 목록", () => {
  it("처음 열 때 얕은 목록을 먼저 보이고, 다 읽기 전에는 complete가 아니다", async () => {
    const { walks, list, paths } = slowDisk();
    list.open();
    expect(walks.map((w) => w.depth)).toEqual([SHALLOW_DEPTH]);
    await walks[0].done(listing("a.dbml"));
    expect(paths()).toEqual(["a.dbml"]);
    expect(list.getState()).toMatchObject({ complete: false, loading: true });
    expect(walks[1].depth).toBe(FULL_DEPTH);
    await walks[1].done(listing("a.dbml", "x/y/z/w/deep.dbml"));
    expect(paths()).toEqual(["a.dbml", "x/y/z/w/deep.dbml"]);
    expect(list.getState()).toMatchObject({ complete: true, loading: false });
  });

  it("훑는 동안 만든·옮긴·지운 문서는 바로 보이고, 변경 전을 본 훑기 결과가 되돌리지 않는다", async () => {
    const { walks, list, paths } = slowDisk();
    list.open();
    list.edit(addDoc("new.dbml", "erd"));
    expect(paths()).toEqual(["new.dbml"]);
    await walks[0].done(listing("gone.dbml", "old.dbml"));
    list.edit(moveItem("old.dbml", "sub/moved.dbml", "erd"));
    list.edit(removeItem("gone.dbml"));
    await walks[1].done(listing("gone.dbml", "old.dbml"));
    expect(paths()).toEqual(["new.dbml", "sub/moved.dbml"]);
  });

  it("변경을 이미 본 훑기 결과에 다시 얹어도 겹치지 않는다", () => {
    const once = [addDoc("a.dbml", "erd"), addFolder("f")].reduce((l, e) => e(l), listing("a.dbml"));
    expect(once).toEqual({ docs: [{ path: "a.dbml", kind: "erd" }], folders: ["f"], skipped: [] });
  });

  it("읽지 못한 폴더는 문서를 만들어도 남고, 다음 훑기가 되면 실패 표시가 풀린다", async () => {
    const { walks, list, errors } = slowDisk();
    list.open();
    await walks[0].fail();
    expect(list.getState()).toMatchObject({ failed: true, loading: false, complete: false });
    expect(errors).toHaveLength(1);
    list.refresh();
    await walks[1].done(listing());
    await walks[2].done({ ...listing(), skipped: ["locked"] });
    list.edit(addDoc("a.dbml", "erd"));
    list.edit(addFolder("f"));
    expect(list.getState()).toMatchObject({ failed: false, listing: { skipped: ["locked"] } });
  });

  it("폴더를 지우면 그 아래만 지우고 이름이 비슷한 폴더는 둔다", () => {
    const l = { ...listing("shop/a.dbml", "shopping/b.dbml"), folders: ["shop", "shop/sub", "shopping"] };
    expect(removeItem("shop")(l)).toEqual({ ...listing("shopping/b.dbml"), folders: ["shopping"] });
  });

  it("훑는 동안 다섯 번 새로 고쳐도 겹치지 않고, 끝난 뒤 한 번만 더 돈다", async () => {
    const { walks, list } = slowDisk();
    list.open();
    for (let i = 0; i < 5; i++) list.refresh();
    expect(walks.length).toBe(1);
    await walks[0].done(listing());
    await walks[1].done(listing());
    expect(walks.length).toBe(3);
    await walks[2].done(listing("late.dbml"));
    expect(walks.length).toBe(3);
    expect(list.getState().listing.docs.length).toBe(1);
  });

  it("작업 폴더를 바꾸면 옛 폴더의 결과를 버린다", async () => {
    const { walks, list, paths } = slowDisk();
    list.open();
    const waiting = list.full().catch((e: Error) => e.message);
    list.open();
    expect(await waiting).toContain("끝까지 읽지 못했습니다"); // 옛 폴더의 훑기가 끝나기를 기다리지 않는다
    await walks[0].done(listing("old.dbml"));
    expect(paths()).toEqual([]);
    await walks[1].done(listing("new.dbml"));
    await walks[2].done(listing("new.dbml"));
    expect(paths()).toEqual(["new.dbml"]);
    list.refresh(); // 한 번 다 읽은 뒤에는 새로 고침을 기다리지 않는다
    expect((await list.full()).docs.length).toBe(1);
  });

  it("읽기에 실패하면 알리고, 다음 새로 고침이 다시 읽는다", async () => {
    const { walks, list, errors } = slowDisk();
    list.open();
    await walks[0].fail();
    expect(errors.length).toBe(1);
    expect(list.getState()).toMatchObject({ complete: false, loading: false });
    await expect(list.full()).rejects.toThrow();
    list.refresh();
    expect(walks.length).toBe(2);
  });
});
