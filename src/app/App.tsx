// 작업 폴더, 사이드바, 탭, 종료 경로 (DESIGN 4.3·8.2·8.3).
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { api, type DocKind, type Workspace } from "../api";
import { boardText } from "../board/boardFile";
import { relinkBoards } from "../board/syncBoard";
import type { SqlSource } from "../erd/exportErd";
import { layoutPathOf } from "../erd/layout";
import { runSql } from "../erd/sqlClient";
import { DocumentPane } from "./DocumentPane";
import { TabActions } from "./DocStatus";
import { ErrorBoundary } from "./ErrorBoundary";
import { FloorPlan } from "./FloorPlan";
import { Icon } from "./icons";
import { Modal } from "./Modal";
import { KIND_LABEL, KINDS, type NewItem } from "./NewItemForm";
import { byRecency, renameRecent, touch, useRecentDocs } from "./recentDocs";
import { onCommand, tabFor } from "./shortcuts";
import { Sidebar } from "./Sidebar";
import { Tabs } from "./Tabs";
import { addDoc, addFolder, docList, moveItem, removeItem, type Edit } from "./docList";
import { affectedTabs, folderOf, kindOf, splitExt } from "./fileOps";
import { getVersion } from "@tauri-apps/api/app";
import { notices } from "./notices";
import { SaveState } from "./SaveState";
import { DiagnosticsDialog } from "./Diagnostics";
import { markOpening, takeStuckDoc } from "./opening";
import { autoCheck, dailyVersion, newerVersion, setAutoCheck, type AutoCheck } from "./update";
import { nextZoom, savedZoom, setZoom, type ZoomStep } from "./zoom";
import {
  checkAllDocs, flushAll, flushTab, freezeTabs, isTabDrafted, isTabStopped, isTabUnsaved, leaveToDisk, reloadTabs, shownWith, subscribeDocs, tabStatus, thawTabs, unsavedTabs,
  type DocController,
} from "./useDocument";

const NEW_DOC: Record<DocKind, { ext: string; text: string }> = {
  erd: { ext: ".dbml", text: "" },
  board: { ext: ".excalidraw", text: boardText() },
  drawio: {
    ext: ".drawio",
    // diagrams.net이 새로 만드는 빈 그림과 같은 구조다. 빈 파일보다 다른 도구에서도 바로 열린다.
    text: '<mxfile><diagram name="Page-1" id="page-1"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/></root></mxGraphModel></diagram></mxfile>\n',
  },
};

// 복구본이 남은 문서. 위치 파일의 복구본은 그 ERD로 친다.
const draftedDocs = async () => (await api.listDrafts()).map((p) => p.replace(/\.layout\.json$/, ""));
// APFS는 대소문자와 한글 정규화만 다른 이름을 같은 파일로 본다
const sameName = (p: string) => p.normalize("NFC").toLowerCase();
const draftOf = async (path: string) => (await draftedDocs()).find((p) => sameName(p) === sameName(path));

const SIDEBAR_KEY = "daedalus.sidebar";

// 여러 곳에서 알리는 일의 이름
const NOT_SAVED = "저장하지 못했습니다";
const NOT_MADE = "문서를 만들지 못했습니다";
const UNSEEN = "확인이 필요한 문서가 있습니다";
const IMPORT = "SQL 가져오기";
const UNREAD = "작업 폴더를 읽지 못했습니다";
const NOT_OPENED = "작업 폴더를 열지 못했습니다";
const LAST_RUN = "지난 실행";

docList.onError = (e) => notices.fail(UNREAD, e, undefined, { label: "다시 읽기", run: () => docList.refresh() });
const openLog = () => void notices.attempt("오류 기록을 열지 못했습니다", api.openLog);

// 열린 탭. 작업 폴더마다 이 기기에 기억한다. 그 사이 사라진 문서는 뺀다. 없는 문서를 열면 빈 문서로 보인다
const tabsKey = (root: string) => `daedalus.tabs:${root}`;
async function savedTabs(root: string): Promise<{ tabs: string[]; active: string | null }> {
  try {
    const { tabs, active } = JSON.parse(localStorage.getItem(tabsKey(root)) ?? '{"tabs":[],"active":null}') as { tabs: string[]; active: string | null };
    const there = await Promise.all(tabs.map((path) => api.readDoc(path).then((doc) => doc !== null, () => true)));
    return { tabs: tabs.filter((_, i) => there[i]), active };
  } catch (e) {
    console.warn(e);
    return { tabs: [], active: null };
  }
}

export default function App() {
  const [workspace, setWorkspace] = useState<Workspace | null | undefined>(undefined); // undefined: 복원 중
  const list = useSyncExternalStore(docList.subscribe, docList.getState);
  const [tabs, setTabs] = useState<string[]>([]);
  const [active, setActive] = useState<string | null>(null); // null: 평면도
  const [recent, editRecent] = useRecentDocs(workspace?.root ?? null);
  const [query, setQuery] = useState(""); // 문서 찾기. 사이드바 목록과 평면도가 함께 쓴다
  const [newItem, setNewItem] = useState<(NewItem & { id: number }) | null>(null);
  const [sidebar, setSidebar] = useState(() => localStorage.getItem(SIDEBAR_KEY) !== "closed");
  const showSidebar = (open: boolean) => {
    localStorage.setItem(SIDEBAR_KEY, open ? "open" : "closed");
    const inside = !open && document.activeElement?.closest(".sidebar");
    flushSync(() => setSidebar(open)); // 펼친 목록의 단추와 입력 칸을 바로 쓴다
    if (inside) document.querySelector<HTMLElement>(".tabs-sidebar")?.focus();
  };
  const askNew = (item: NewItem | null) => (item && showSidebar(true), setNewItem(item && { ...item, id: performance.now() })); // 같은 것을 다시 골라도 이름 칸을 새로 띄운다
  const [reveal, setReveal] = useState<{ folder: string } | null>(null);
  const [diskTick, setDiskTick] = useState(0); // 파일이 바뀌었을 수 있을 때 올린다. 평면도의 미리보기가 다시 읽는다
  const latestTabs = useRef(tabs); // 목록을 기다린 뒤에도 지금 열린 탭을 본다
  latestTabs.current = tabs;
  const visit = useRef(0); // 폴더를 고를 때마다 올린다. 늦게 끝난 되살리기가 다른 폴더에 탭을 열지 않게 한다
  const keepTabs = useRef(false); // 열린 탭을 기억해도 되는가. 되살리기 전과 폴더를 바꾸는 동안의 빈 탭은 기억하지 않는다
  const dormant = useRef(new Set<string>()); // 되살렸지만 아직 보지 않은 탭. 켤 때 draw.io를 여러 개 띄우지 않게 볼 때 연다
  const relinkingFrom = useRef<string | null>(null); // 보드 연결을 고치는 중인 ERD의 옛 경로
  const relocating = useRef(false);
  const focusPanel = useRef(false); // 단축키로 탭을 옮기면 바로 쓸 수 있게 그 편집기에 초점을 준다
  const told = useSyncExternalStore(notices.subscribe, notices.getState);
  const [stuck, setStuck] = useState<{ path: string; drafted: boolean }[] | null>(null); // 끄려는데 저장하지 못한 문서들

  const [update, setUpdate] = useState<string | null>(null); // 새 버전 번호
  const later = useRef<string | null>(null); // "나중에"를 누른 버전. 다시 확인할 때 또 띄우지 않는다
  useEffect(() => {
    // 인터넷 없이 쓰는 앱이라 실패는 알리지 않는다
    const check = () => void dailyVersion().then((v) => v !== later.current && setUpdate(v), () => {});
    check();
    const timer = setInterval(check, 60 * 60_000); // 앱을 켜 둔 사이에 나온 버전도 알린다. 묻는 것은 하루에 한 번이다
    return () => clearInterval(timer);
  }, []);
  const [auto, setAuto] = useState<AutoCheck>("on");
  useEffect(() => void autoCheck().then(setAuto, () => {}), []);
  const [zoom, showZoom] = useState(savedZoom);
  const zoomBy = (step: ZoomStep) => (setZoom(nextZoom(zoom, step)), showZoom(savedZoom()));
  useEffect(() => void (savedZoom() !== 1 && setZoom(savedZoom())), []);
  const [diagnosing, setDiagnosing] = useState(false);

  /** 지난번에 저장하지 못한 문서를 탭으로 연다 (DESIGN 31.2). 위치 파일의 복구본은 그 ERD 탭이 보여 준다. */
  const openDrafts = useCallback(async (stuck: string | null) => {
    const paths = (await notices.attempt("저장하지 못한 문서가 있는지 확인하지 못했습니다", draftedDocs)) ?? [];
    if (paths.length === 0) return;
    paths.forEach((path) => (path === stuck ? dormant.current.add(path) : dormant.current.delete(path))); // 저장하지 못한 내용이 있는 탭은 바로 연다
    setTabs((open) => [...new Set([...open, ...paths])]);
    const first = paths.find((path) => path !== stuck);
    if (first !== undefined) setActive(first);
  }, []);

  /** 지난번에 열어 둔 탭을 되살린다. 저장하지 못한 문서가 있으면 그것을 먼저 보여 준다. */
  const reopen = useCallback(async (root: string) => {
    const mine = ++visit.current;
    const stuck = takeStuckDoc(root); // 열다가 멈춘 문서. 이번에는 스스로 열지 않는다
    const saved = await savedTabs(root);
    if (visit.current !== mine) return;
    saved.tabs.forEach((path) => dormant.current.add(path));
    keepTabs.current = true;
    setTabs((open) => [...new Set([...saved.tabs, ...open])]);
    setActive((now) => now ?? (saved.active === stuck ? null : saved.active));
    if (stuck !== null) {
      notices.keep(LAST_RUN, `지난번에 ${stuck}을(를) 연 뒤 앱이 멈추거나 꺼져서, 이번에는 바로 열지 않았습니다. 탭을 누르면 엽니다.`, { label: "오류 기록 열기", run: openLog });
    } else if (await api.lastRunCrashed().catch(() => false)) {
      notices.keep(LAST_RUN, "지난번에 앱이 비정상으로 끝났습니다. 저장하지 못한 내용이 있으면 그 문서를 다시 보여 드립니다.", { label: "오류 기록 열기", run: openLog });
    }
    await openDrafts(stuck);
  }, [openDrafts]);

  /** 열린 문서를 모두 저장한다. 충돌 등으로 남은 내용이 있으면 그 탭을 보여 주고 false. */
  const saveAll = useCallback(async () => {
    if (!(await notices.attempt(NOT_SAVED, () => flushAll().then(() => true)))) return false;
    const unsaved = unsavedTabs();
    if (unsaved.length === 0) return true;
    setActive(unsaved[0]);
    notices.tell("저장하지 못한 문서가 있습니다. 그 문서의 배너에서 먼저 정리해 주세요.");
    return false;
  }, []);

  const restore = useCallback(() => {
    api.restoreWorkspace().then((restored) => {
      notices.clear(NOT_OPENED);
      setWorkspace(restored);
      if (!restored) return;
      docList.open();
      void reopen(restored.root);
    }, (e) => {
      setWorkspace(null);
      notices.fail(NOT_OPENED, e, undefined, { label: "다시 확인", run: () => restore() }); // 빠졌던 디스크를 다시 꽂은 뒤
    });
  }, [reopen]);
  useEffect(restore, [restore]);
  useEffect(() => void (list.complete && !list.failed && notices.clear(UNREAD)), [list]);

  // 창 닫기 버튼과 직접 만든 Quit 메뉴 (8.3). 저장하지 못한 내용이 있으면 그래도 끌지 묻는다. 끊긴 드라이브 때문에 앱을 끄지 못하는 일이 없게 한다.
  const settled = useRef(() => {}); // 지금 문서를 연 표시를 지운다. 제대로 끌 때 부른다
  useEffect(() => {
    const mayQuit = async () => {
      if (await saveAll()) return settled.current(), true;
      setStuck(unsavedTabs().map((path) => ({ path, drafted: isTabDrafted(path) })));
      return false;
    };
    const closing = getCurrentWindow().onCloseRequested(async (event) => {
      await api.cancelQuit(); // 아래와 같다
      if (!(await mayQuit())) event.preventDefault();
    });
    const quit = async () => {
      // 받자마자 응답해 5초 강제 종료를 끈다. 강제 종료는 프런트엔드가 응답하지 못할 때만 돈다(오래 걸리는 저장을 끊지 않게).
      await api.cancelQuit();
      if (await mayQuit()) await api.quit();
    };
    const quitting = listen("flush-and-quit", quit);
    // Windows에서는 화면에 초점이 있으면 메뉴의 Ctrl+Q가 듣지 않아 화면도 듣는다
    const unlistenKey = onCommand((command) => command === "quit" && void quit());
    return () => (unlistenKey(), void Promise.all([closing, quitting]).then((unlisten) => unlisten.forEach((u) => u())));
  }, [saveAll]);

  // 창이 다시 포커스를 받으면 앱 밖의 변경을 확인한다 (8.2).
  useEffect(() => {
    if (!workspace) return;
    const focusing = getCurrentWindow().onFocusChanged(({ payload: focused }) => {
      if (!focused) return;
      docList.refresh();
      checkAllDocs();
      setDiskTick((n) => n + 1);
    });
    return () => void focusing.then((u) => u());
  }, [workspace]);

  async function openFolder() {
    if (!(await saveAll())) return;
    // 탭을 먼저 닫는다. 열린 문서가 새 폴더의 같은 상대 경로에 저장되는 일을 막는다.
    visit.current++;
    keepTabs.current = false;
    setTabs([]);
    setActive(null);
    const picked = await notices.attempt(NOT_OPENED, api.pickWorkspace);
    if (!picked) return void (workspace && reopen(workspace.root));
    setTabs([]); // 고르는 동안 연 것도 닫는다
    setActive(null);
    setWorkspace(picked);
    setQuery("");
    setNewItem(null);
    notices.clear();
    docList.open();
    void reopen(picked.root);
  }

  function openDoc(path: string) {
    setTabs((open) => (open.includes(path) ? open : [...open, path]));
    setActive(path);
  }

  function selectTab(path: string | null) {
    // 초점이 먼저 옮겨 가야 한다. draw.io에 남아 있으면 떠난 탭에서 글자 편집을 다시 연다
    flushSync(() => setActive(path));
    if (path === null) void notices.attempt(NOT_SAVED, flushAll).then(() => setDiskTick((n) => n + 1)); // 방금 고친 것도 미리보기에 나오게
  }

  async function closeTab(path: string, byKey = false) {
    if (!(await notices.attempt(NOT_SAVED, () => flushTab(path).then(() => true)))) return;
    if (isTabUnsaved(path)) {
      setActive(path); // 배너가 보이는 탭에 머문다
      return;
    }
    focusPanel.current = byKey;
    setTabs((open) => open.filter((p) => p !== path));
  }

  /** 저장하지 못한 내용이 남은 이름에 다른 문서를 두지 않는다. 두면 옛 복구본이 새 문서 위에 뜬다. 남아 있으면 그 탭을 보여 주고 true. */
  async function heldByDraft(path: string) {
    const draft = await draftOf(path);
    if (draft === undefined) return false;
    openDoc(draft);
    notices.tell(`${draft}에 저장하지 못한 내용이 남아 있습니다. 그 탭의 배너에서 먼저 정리해 주세요.`);
    return true;
  }

  /** 새 문서를 만들어 연다. 있는 파일은 덮어쓰지 않는다. numbered면 "이름 2", "이름 3"…으로 비어 있는 이름을 찾는다. layout: ERD의 위치 파일 */
  async function createDoc(kind: DocKind, name: string, text = NEW_DOC[kind].text, numbered = false, layout: string | null = null) {
    let path = "";
    for (let n = 1; ; n++) {
      path = (n === 1 ? name : `${name} ${n}`) + NEW_DOC[kind].ext;
      // 옮긴 ERD의 옛 이름으로 새 ERD를 만들면, 새 ERD의 보드까지 옮긴 ERD로 이어진다
      if (path === relinkingFrom.current) {
        notices.tell(`${path}에 이어진 보드를 새 이름으로 고치고 있습니다. 잠시 뒤 다시 하거나 다른 이름을 써 주세요.`);
        return false;
      }
      try {
        if (numbered && (await draftOf(path)) !== undefined) continue;
        if (!numbered && (await heldByDraft(path))) return false;
        const result = await api.saveDoc(path, text, null);
        if (result.status === "saved") break;
      } catch (e) {
        notices.fail(NOT_MADE, e);
        return false;
      }
      if (!numbered || n >= 100) {
        notices.fail(NOT_MADE, `${path} 파일이 이미 있습니다.`);
        return false;
      }
    }
    notices.clear(NOT_MADE);
    // 남아 있던 위치 파일은 덮지 않는다. 위치를 잃어도 새로 배치하면 되므로 문서는 연다
    if (layout !== null) await notices.attempt("ERD의 배치를 저장하지 못했습니다", () => api.saveDoc(layoutPathOf(path), layout, null));
    docList.edit(addDoc(path, kind)); // 폴더를 다 훑기를 기다리지 않고 연다 (DESIGN 31.1)
    focusPanel.current = true; // 만들고 바로 쓴다
    openDoc(path);
    return true;
  }

  /**
   * 옮기기·삭제 순서 (DESIGN 26.1): 영향받는 탭을 저장하고 멈춘다 → Rust 명령 → 성공하면 탭을 새 경로로 바꾸거나 닫는다.
   * 멈춘 옛 문서는 언마운트될 때까지 저장하지 않아, 옛 경로에 파일이 되살아나지 않는다. 실패하면 다시 푼다.
   */
  async function relocate(failed: string, open: string[], change: Edit, run: () => Promise<void>, after: (open: string[]) => void) {
    // 겹친 호출이 실패하며 앞 호출이 멈춘 옛 문서를 풀지 않게 한다
    if (relocating.current) {
      notices.tell("앞의 옮기기나 삭제를 마무리하고 있습니다. 잠시 뒤 다시 해 주세요.");
      return false;
    }
    relocating.current = true;
    try {
      const blocked = await freezeTabs(open);
      if (blocked !== null) {
        setActive(blocked);
        notices.tell("저장하지 못한 내용이 있어 멈췄습니다. 그 문서의 배너에서 먼저 정리해 주세요.");
        return false;
      }
      try {
        await run();
      } catch (e) {
        thawTabs(open);
        notices.fail(failed, e);
        docList.refresh(); // 휴지통 부분 실패처럼 디스크가 이미 바뀌었을 수 있다
        return false;
      }
      docList.edit(change);
      after(open);
      notices.clear(failed);
      return true;
    } finally {
      relocating.current = false;
    }
  }

  // shortcut: 경로가 키라 이름을 바꾸면 편집기를 다시 마운트해 실행 취소 기록이 사라진다, DocController가 경로를 바꿔 들게 하면 남는다
  async function moveDoc(from: string, to: string) {
    const failed = folderOf(from) === folderOf(to) ? "이름을 바꾸지 못했습니다" : "옮기지 못했습니다";
    if (tabs.includes(to)) {
      notices.fail(failed, `${to}가 이미 탭에 열려 있습니다. 그 탭을 닫고 다시 해 주세요.`);
      return false;
    }
    const kind = list.listing.docs.find((d) => d.path === from)?.kind;
    if (!kind) return false; // 그 사이 목록에서 사라졌다
    try {
      if (await heldByDraft(to)) return false;
    } catch (e) {
      notices.fail(failed, e);
      return false;
    }
    const moved = await relocate(failed, affectedTabs(tabs, from, false), moveItem(from, to, kind), async () => {
      // 탭이 읽기 실패 상태면 저장할 것이 없다고 나와 여기까지 온다. 옮기면 복구본이 옛 이름에 남는다
      if ((await draftOf(from)) !== undefined) throw new Error(`${from}에 저장하지 못한 내용이 남아 있어 옮기지 않았습니다.`);
      await api.moveDoc(from, to);
    }, () => {
      setTabs((open) => open.map((p) => (p === from ? to : p)));
      setActive((a) => (a === from ? to : a));
      editRecent((r) => renameRecent(r, from, to));
    });
    if (moved && from.endsWith(".dbml") && workspace) void relinkMovedErd(from, to, workspace.root);
    return moved;
  }

  // 보드의 연결 표시는 원본 ERD의 경로를 담는다. ERD를 옮기면 작업 폴더의 보드도 고친다 (DESIGN 26.3).
  // 전체 목록이 필요해 큰 폴더에서는 오래 걸린다. 이름 바꾸기가 이것을 기다리지 않게 뒤에서 한다
  async function relinkMovedErd(from: string, to: string, root: string) {
    // 고치는 동안 다른 옮기기를 막는다. A→B를 고치는 중에 B→C로 옮기면 아직 A인 보드를 놓친다
    relocating.current = true;
    relinkingFrom.current = from;
    const failed = `${from}에 이어진 보드의 연결을 고치지 못했습니다`;
    const todo = '그 보드에서 "다시 고르기"로 이어 주세요.';
    try {
      const boards = (await docList.full()).docs.filter((d) => d.kind === "board").map((d) => d.path);
      const skipped = await relinkBoards(boards, latestTabs.current, from, to, root);
      if (skipped.length > 0) notices.fail(failed, `${skipped.join(", ")}. ${todo}`);
    } catch (e) {
      notices.fail(failed, e, `${failed}. ${todo}`);
    } finally {
      relocating.current = false;
      relinkingFrom.current = null;
    }
  }

  function trashItem(path: string, isFolder: boolean) {
    return relocate("휴지통으로 옮기지 못했습니다", affectedTabs(tabs, path, isFolder), removeItem(path), () => api.trash(path), (closed) =>
      setTabs((open) => open.filter((p) => !closed.includes(p))),
    );
  }

  /** 이전 버전으로 되돌린다. 되돌리기 전 내용도 버전으로 남는다 (DESIGN 42). */
  async function restoreVersion(path: string, at: number) {
    const restored = await relocate("이전 버전으로 되돌리지 못했습니다", affectedTabs(tabs, path, false), (listing) => listing, () => api.restoreVersion(path, at), (open) => void reloadTabs(open));
    if (!restored) return;
    openDoc(path);
    notices.tell("되돌렸습니다. 되돌리기 전 내용도 이전 버전에 남아 있습니다.");
  }

  const createCopy = (path: string, text: string, layout: string | null) => createDoc(kindOf(path), `${splitExt(path)[0]} 사본`, text, true, layout);

  async function copyVersion(path: string, at: number) {
    const text = await notices.attempt("이전 버전을 읽지 못했습니다", () => api.readVersion(path, at));
    if (text === null) return;
    const layout = kindOf(path) === "erd" ? await api.readVersion(layoutPathOf(path), at).catch(() => null) : null; // 그때는 위치 파일이 없었을 수 있다
    await createCopy(path, text, layout);
  }

  /** 저장하지 못하는 문서의 지금 내용을 사본으로 만들어 열고, 원래 탭에는 디스크 내용을 보여 준다. */
  const saveAside = (doc: DocController) =>
    notices.attempt("사본으로 저장하지 못했습니다", async () => {
      await doc.flush(); // 쓰던 글자까지 넣는다
      const shown = shownWith(doc);
      if (shown && (await createCopy(shown.path, shown.text, shown.layout))) await leaveToDisk(doc);
    });

  const clearVersions = () =>
    notices.attempt("이전 버전을 지우지 못했습니다", async () => {
      await api.clearVersions();
      notices.tell("모든 작업 폴더의 이전 버전을 지웠습니다. 문서는 그대로입니다.");
    });

  async function createFolder(path: string) {
    const made = await notices.attempt("폴더를 만들지 못했습니다", () => api.createFolder(path).then(() => true));
    if (made) docList.edit(addFolder(path));
    return made ?? false;
  }

  /** 가져오기의 알림. 다음 가져오기를 시작하면 지운다. */
  const setNotice = (text: string) => notices.keep(IMPORT, text); // 문구에 SQL의 일부가 들어 있어 오류 기록에는 적지 않는다

  /** SQL을 DBML로 바꿔 새 문서로 만든다. 열린 문서는 건드리지 않는다 (DESIGN 9). */
  async function importSql(sql: string, source: SqlSource, name: string, signal: AbortSignal) {
    let dbml: string;
    try {
      dbml = await runSql("sqlToDbml", [sql, source], signal);
    } catch (e) {
      if (signal.aborted) return false;
      setNotice(`SQL을 읽지 못했습니다: ${e instanceof Error ? e.message : String(e)}`);
      return false;
    }
    if (!(await createDoc("erd", name, dbml))) return false;
    const lost = /^\/\/ (.+)/.exec(dbml)?.[1]; // 담지 못한 것이 있으면 문서 첫머리에 적혀 있다 (sqlImport.ts)
    if (lost) setNotice(`${lost} 목록은 새 문서 첫머리에 적어 두었습니다.`);
    return true;
  }

  // 닫힌 탭을 가리키면 마지막 탭을, 남은 탭이 없으면 평면도를 보여 준다.
  const shown = active === null || tabs.includes(active) ? active : (tabs[tabs.length - 1] ?? null);
  if (shown !== null) dormant.current.delete(shown);
  const root = workspace?.root;
  useEffect(() => {
    if (root === undefined || shown === null) return;
    settled.current = markOpening(root, shown);
    return settled.current;
  }, [root, shown]);

  // 저장이 멈춘 탭은 탭 제목에 표시한다. 보고 있지 않은 탭이 멈추면 이름을 들어 한 번 알리고, 그 탭을 보거나 풀리면 지운다
  const stopped = useSyncExternalStore(subscribeDocs, () => tabs.filter((path) => tabStatus(path) === "stopped").join("\0"));
  const unsaved = stopped === "" ? [] : stopped.split("\0");
  const seen = useRef<string[]>([]);
  seen.current = unsaved.filter((path) => path === shown || seen.current.includes(path));
  const unseen = unsaved.filter((path) => !seen.current.includes(path)).join(", ");
  useEffect(() => {
    if (unseen === "") notices.clear(UNSEEN);
    else notices.fail(UNSEEN, unseen, `${UNSEEN}: ${unseen}. 저장하지 못하고 있으니 탭을 열어 배너에서 정리해 주세요.`);
  }, [unseen]);

  useEffect(() => {
    if (!workspace || !keepTabs.current) return;
    try {
      localStorage.setItem(tabsKey(workspace.root), JSON.stringify({ tabs, active: shown }));
    } catch (e) {
      console.warn(e);
    }
  }, [workspace, tabs, shown]);
  // shown이 아니라 active를 적는다. 탭을 닫아 저절로 보인 문서는 연 것이 아니다
  useEffect(() => {
    if (active !== null) editRecent((r) => touch(r, active, Date.now()));
  }, [active, editRecent]);
  useEffect(() => {
    if (!focusPanel.current) return;
    focusPanel.current = false;
    const tab = document.querySelector<HTMLElement>(".tab.active .tab-title");
    tab?.focus();
    if (shown === null) return;
    // 화이트보드는 보일 때 새로 띄워 늦게 나타난다. 2초까지 기다리고, 그 사이 다른 곳을 눌렀으면 뺏지 않는다
    let tries = 0;
    const timer = setInterval(() => {
      const editor = document.querySelector<HTMLElement>(".tab-panel:not([hidden]) :is(.cm-content, .drawio-frame, .excalidraw)");
      if (document.activeElement === tab) editor?.focus();
      if (editor || ++tries === 40) clearInterval(timer);
    }, 50);
    return () => clearInterval(timer);
  }, [shown]);

  // 새로 만들기와 문서 찾기는 사이드바가 듣는다
  useEffect(() =>
    onCommand((command) => {
      if (!workspace || command === "quit") return;
      if (command === "save") {
        return void saveAll().then((saved) => {
          // 저장을 멈춘 편집기는 이유를 이미 보여 주고 있다
          if (saved && !(shown !== null && isTabStopped(shown))) notices.tell("저장했습니다. 고친 내용은 자동으로도 저장됩니다.");
        });
      }
      if (command === "sidebar") return showSidebar(!sidebar);
      if (command === "zoomIn" || command === "zoomOut" || command === "zoomReset") return zoomBy(command);
      if (command === "close") return void (shown !== null && closeTab(shown, true));
      const to = tabFor(command, tabs, shown);
      if (to === undefined || to === shown) return;
      focusPanel.current = true;
      selectTab(to);
    }),
  );
  const docs = useMemo(() => byRecency(list.listing.docs, recent), [list.listing.docs, recent]);

  const pickSql = () => notices.attempt("SQL 파일을 읽지 못했습니다", api.importSqlFile);

  async function checkUpdate() {
    const failed = "새 버전을 확인하지 못했습니다";
    try {
      const found = await newerVersion();
      setUpdate(found);
      notices.clear(failed);
      if (!found) notices.tell(`최신 버전입니다(${await getVersion()}).`);
    } catch (e) {
      notices.fail(failed, e, `${failed}. 잠시 뒤 다시 해 보세요. 지금 버전은 ${await getVersion()}입니다. (${e})`);
    }
  }

  // 알림보다 먼저 화면에 있어야 화면 읽기 프로그램이 읽는다. <main>을 어느 화면에서나 둘째 자리에 두어, 첫 화면에서 넘어가도 이 칸이 그대로 남는다
  const bar = (
    <div className="notices" role="status" aria-atomic="false">
      {update && (
        <div className="banner update">
          <span>새 버전이 나왔습니다({update}). 받은 설치 파일을 실행하면 업데이트됩니다.</span>
          <button onClick={() => void notices.attempt("받는 페이지를 열지 못했습니다", api.openDownloadPage)}>받기</button>
          <button onClick={() => ((later.current = update), setUpdate(null))}>나중에</button>
        </div>
      )}
      {told.map((notice) => (
        <div key={notice.id} className={notice.passing ? "notice" : "notice error"}>
          <span>{notice.text}</span>
          {notice.action && <button onClick={notice.action.run}>{notice.action.label}</button>}
          <button className="notice-close" aria-label="알림 닫기" onClick={() => notices.clear(notice.what)}>
            ×
          </button>
        </div>
      ))}
    </div>
  );

  if (workspace === undefined) {
    // 느린 드라이브에서 되살리는 동안 빈 창으로 두지 않는다
    return (
      <div className="layout">
        <aside className="sidebar" />
        <main className="main">
          {bar}
          <p className="pane-message">작업 폴더를 여는 중…</p>
        </main>
      </div>
    );
  }
  if (workspace === null) {
    return (
      <div className="layout wide">
        {null}
        <main className="main">
          {bar}
          <div className="welcome">
            <h1>Daedalus</h1>
            <ul>
              {KINDS.map((kind) => (
                <li key={kind}>
                  <Icon name={kind} className={`kind-${kind}`} />
                  {KIND_LABEL[kind]}
                </li>
              ))}
            </ul>
            <p>작업 폴더를 고르면 그 안의 문서를 보여 줍니다. 새 문서도 그 폴더에 파일로 저장됩니다.</p>
            <button className="primary" onClick={() => void openFolder()}>
              <Icon name="folder" />
              폴더 열기
            </button>
          </div>
        </main>
      </div>
    );
  }

  const tabActions = { saveAside: (doc: DocController) => void saveAside(doc), close: (doc: DocController) => void closeTab(doc.path.replace(/\.layout\.json$/, "")) };

  return (
    <div className={sidebar ? "layout" : "layout wide"}>
      <Sidebar
        key={workspace.root} // 확인 창·선택 폴더 같은 상대 경로 상태를 새 작업 폴더로 넘기지 않는다
        workspace={workspace}
        listing={list.listing}
        reading={list.loading && !list.complete}
        failed={list.failed}
        onRetry={() => docList.refresh()}
        autoCheck={auto}
        onAutoCheck={(on) => (setAutoCheck(on), setAuto(on ? "on" : "off"))}
        onZoom={zoomBy}
        onDiagnostics={() => setDiagnosing(true)}
        docs={docs}
        active={shown}
        query={query}
        onQuery={setQuery}
        newItem={newItem}
        onNewItem={askNew}
        reveal={reveal}
        onShow={() => showSidebar(true)}
        onOpenFolder={() => void openFolder()}
        onCheckUpdate={() => void checkUpdate()}
        onFeedback={() => void notices.attempt("의견 페이지를 열지 못했습니다", api.openFeedbackPage)}
        onLicenses={() => void notices.attempt("라이선스를 열지 못했습니다", api.openLicenses)}
        onLog={openLog}
        onOpen={openDoc}
        onCreate={createDoc}
        onPickSql={pickSql}
        onImportSql={(...args) => (notices.clear(IMPORT), importSql(...args))}
        onCreateFolder={createFolder}
        onMove={moveDoc}
        onTrash={trashItem}
        onCopyVersion={(path, at) => void copyVersion(path, at)}
        onRestoreVersion={(path, at) => void restoreVersion(path, at)}
        onClearVersions={() => void clearVersions()}
        onFolderContents={(path) => notices.attempt("폴더에 든 것을 확인하지 못했습니다", () => api.folderContents(path))}
      />
      <main className="main">
        {bar}
        <Tabs tabs={tabs} active={shown} unsaved={unsaved} sidebar={sidebar} onSidebar={() => showSidebar(!sidebar)} onSelect={selectTab} onClose={(path) => void closeTab(path)}>
          {tabs.map((path) => (
            <SaveState key={path} path={path} hidden={path !== shown} />
          ))}
        </Tabs>
        {/* 보이지 않는 탭도 마운트해 둔다. 그 탭의 대기 중인 저장이 계속 돈다. */}
        {tabs.filter((path) => !dormant.current.has(path)).map((path) => (
          <section key={path} className="tab-panel" hidden={path !== shown}>
            <ErrorBoundary what="이 문서를" retry="문서 다시 열기">
              <TabActions value={tabActions}>
                <DocumentPane path={path} active={path === shown} onCreateBoard={(name, text) => createDoc("board", name, text, true)} />
              </TabActions>
            </ErrorBoundary>
          </section>
        ))}
        {shown === null && (
          <FloorPlan
            key={workspace.root}
            workspace={workspace}
            listing={list.listing}
            docs={docs}
            recent={recent}
            diskTick={diskTick}
            state={list.complete ? "complete" : list.loading ? "reading" : "failed"}
            query={query}
            onOpen={openDoc}
            onCreate={(kind, folder) => askNew({ kind, folder })}
            onImportSql={() => void pickSql().then((file) => file && askNew({ kind: "sql", file, folder: "" }))}
            onReveal={(folder) => {
              showSidebar(true);
              setQuery("");
              setReveal({ folder });
            }}
          />
        )}
      </main>
      {stuck && <QuitDialog docs={stuck} onQuit={() => (settled.current(), void api.quit())} onClose={() => setStuck(null)} />}
      {diagnosing && <DiagnosticsDialog tabs={tabs} docs={list.listing.docs} skipped={list.listing.skipped.length} onClose={() => setDiagnosing(false)} />}
    </div>
  );
}

/** 저장하지 못한 문서가 있는데 끄려 할 때. 복구본에 남긴 내용은 다음에 켤 때 openDrafts가 연다. */
function QuitDialog({ docs, onQuit, onClose }: { docs: { path: string; drafted: boolean }[]; onQuit(): void; onClose(): void }) {
  const lost = docs.length === 0 || docs.some((doc) => !doc.drafted);
  return (
    <Modal role="alertdialog" labelledBy="quit-title" onClose={onClose}>
      <h2 id="quit-title">저장하지 못한 내용이 있습니다</h2>
      {docs.map(({ path, drafted }) => (
        <p key={path} className="modal-path">
          {path}
          {!drafted && " (복구본 없음)"}
        </p>
      ))}
      <p>
        {lost
          ? "복구본도 남기지 못해, 지금 끄면 그 내용은 사라집니다. 문서의 배너에서 먼저 정리해 주세요."
          : "내용은 복구본에 남겨 두었습니다. 지금 끄면 다음에 켤 때 다시 보여 드립니다."}
      </p>
      <div className="modal-actions">
        <button autoFocus onClick={onClose}>
          취소
        </button>
        <button className={lost ? "danger" : undefined} onClick={onQuit}>
          저장하지 않고 끄기
        </button>
      </div>
    </Modal>
  );
}
