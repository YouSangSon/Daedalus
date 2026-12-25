import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { Tabs } from "./Tabs";

const nothing = () => {};
/** 탭마다 화면 읽기 프로그램이 읽는 이름과 속성 */
function tabsOf(tabs: string[], active: string | null, unsaved: string[] = []) {
  const html = renderToStaticMarkup(<Tabs tabs={tabs} active={active} unsaved={unsaved} sidebar onSidebar={nothing} onSelect={nothing} onClose={nothing} />);
  return [...html.matchAll(/<button([^>]*class="tab-title"[^>]*)>(.*?)<\/button>/g)].map(([, attributes, inside]) => ({
    name: inside.replace(/<svg.*?<\/svg>/g, "").replace(/<[^>]+>/g, " ").trim().replace(/\s+/g, " "),
    selected: attributes.includes('aria-current="page"'),
  }));
}

it("저장이 멈춘 문서는 다른 탭을 보는 동안에도 탭 이름에 보인다", () => {
  expect(tabsOf(["a.dbml", "b.dbml"], "b.dbml", ["a.dbml"])).toEqual([
    { name: "평면도", selected: false },
    { name: "a.dbml 저장 안 됨", selected: false },
    { name: "b.dbml", selected: true },
  ]);
});

it("이름이 같은 탭만 폴더로 구별한다", () => {
  expect(tabsOf(["billing/db/schema.dbml", "member/db/schema.dbml", "schema.dbml", "a.dbml"], null).map((t) => t.name).slice(1)).toEqual([
    "schema.dbml billing/db",
    "schema.dbml member/db",
    "schema.dbml 맨 위",
    "a.dbml",
  ]);
});
