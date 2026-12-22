import { describe, expect, it } from "vitest";
import { affectedTabs, buildTree, movedPath, nameProblem, renamedPath, type FolderNode } from "./fileOps";

const outline = (node: FolderNode): unknown => ({
  [node.name || "/"]: [...node.folders.map(outline), ...node.docs.map((d) => d.path)],
});

describe("폴더 트리", () => {
  it("폴더를 부모 아래에, 문서를 들어 있는 폴더에 둔다. 빈 폴더도 나온다", () => {
    const tree = buildTree({
      docs: [
        { path: "a.dbml", kind: "erd" },
        { path: "deep/x/b.excalidraw", kind: "board" },
        { path: "shop/c.drawio", kind: "drawio" },
      ],
      folders: ["deep", "deep/x", "empty", "shop"],
    });
    expect(outline(tree)).toEqual({
      "/": [{ deep: [{ x: ["deep/x/b.excalidraw"] }] }, { empty: [] }, { shop: ["shop/c.drawio"] }, "a.dbml"],
    });
  });
});

describe("이름과 경로", () => {
  it("빈 이름, /, 점으로 시작하는 이름을 거부한다", () => {
    expect(nameProblem("")).not.toBeNull();
    expect(nameProblem("a/b")).not.toBeNull();
    expect(nameProblem(".hidden")).not.toBeNull();
    expect(nameProblem("주문 v2")).toBeNull();
  });

  it("이름 바꾸기는 폴더와 확장자를 두고 이름만 바꾼다", () => {
    expect(renamedPath("shop/orders.dbml", "sales")).toBe("shop/sales.dbml");
    expect(renamedPath("flow.excalidraw", "Flow")).toBe("Flow.excalidraw");
  });

  it("옮기기는 파일 이름을 두고 폴더만 바꾼다", () => {
    expect(movedPath("shop/orders.dbml", "")).toBe("orders.dbml");
    expect(movedPath("orders.dbml", "deep/x")).toBe("deep/x/orders.dbml");
  });
});

describe("영향받는 탭", () => {
  const tabs = ["shop/a.dbml", "shop/sub/b.excalidraw", "shopping/c.dbml", "a.dbml"];
  it("문서는 그 탭만", () => expect(affectedTabs(tabs, "a.dbml", false)).toEqual(["a.dbml"]));
  it("폴더는 그 아래 탭 전부, 이름이 비슷한 다른 폴더는 빼고", () =>
    expect(affectedTabs(tabs, "shop", true)).toEqual(["shop/a.dbml", "shop/sub/b.excalidraw"]));
});
