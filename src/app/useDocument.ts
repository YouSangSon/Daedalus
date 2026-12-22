// 문서 1개의 읽기, 자동 저장, 충돌 상태 (DESIGN 8.1·8.2).
import { useEffect, useState, useSyncExternalStore } from "react";
import { api, type DocSnapshot, type SaveResult } from "../api";

export type SyncProblem =
  | { kind: "conflict"; diskVersion: string | null } // null: 디스크에서 파일이 사라짐. 자동 저장을 멈춘다
  | { kind: "saveFailed"; message: string }; // 다음 입력이나 flush에서 다시 시도한다

export type DocState =
  | { status: "loading" }
  | { status: "loadFailed"; message: string }
  // initial이 null이면 파일이 없다. revision이 바뀌면 편집기를 새로 마운트한다.
  | { status: "open"; initial: string | null; revision: number; problem: SyncProblem | null };

export interface DocStore {
  readDoc(path: string): Promise<DocSnapshot | null>;
  saveDoc(path: string, text: string, baseVersion: string | null): Promise<SaveResult>;
}

export const SAVE_DELAY_MS = 500;

// 함수로 넘기면 저장하는 순간에 한 번만 만든다. 화이트보드처럼 변경마다 직렬화하기에는 큰 문서용이다.
type Pending = string | (() => string);

export class DocController {
  private state: DocState = { status: "loading" };
  private base: string | null = null; // 마지막으로 확인한 디스크 버전
  private pending: Pending | null = null; // 아직 디스크에 없는 최신 내용
  private initial: string | null = null;
  private revision = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private saving: Promise<void> | null = null;
  private frozen = false; // 파일을 옮기거나 지우는 동안과 그 뒤. 옛 경로에 저장하지 않는다 (DESIGN 26.1)
  private listeners = new Set<() => void>();

  constructor(
    readonly path: string,
    private store: DocStore = api,
    private delayMs = SAVE_DELAY_MS,
  ) {}

  getState = () => this.state;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };
  get hasUnsaved() {
    return this.pending !== null;
  }

  load() {
    return this.replaceWithDisk();
  }

  schedule(text: Pending) {
    this.pending = text;
    if (!this.canSave()) return; // 충돌 중에는 내용만 기억하고 디스크는 건드리지 않는다
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.drain(), this.delayMs);
  }

  /** 대기 중인 저장을 즉시 실행한다 (탭 닫기, 앱 종료). */
  flush() {
    clearTimeout(this.timer);
    return this.drain();
  }

  /** 저장을 멈추고 진행 중인 저장이 끝나길 기다린다. 이후 입력은 기억만 한다. */
  async freeze() {
    this.frozen = true;
    clearTimeout(this.timer);
    await this.saving;
  }

  /** 옮기기·삭제가 실패하면 다시 저장한다. */
  thaw() {
    this.frozen = false;
    if (this.pending !== null) this.schedule(this.pending);
  }

  /** 내 변경을 버리고 디스크 내용을 쓴다. 충돌·저장 실패·읽기 실패에서 빠져나오는 길이다. */
  async reloadFromDisk() {
    this.pending = null;
    this.set({ status: "loading" }); // 읽는 동안 덮어쓰기를 받지 않는다
    await this.saving; // 진행 중인 저장이 있으면 끝난 뒤의 디스크를 읽는다
    await this.replaceWithDisk();
  }

  async overwriteDisk() {
    if (this.state.status !== "open" || this.state.problem?.kind !== "conflict") return;
    this.base = this.state.problem.diskVersion; // 사용자가 본 디스크 버전 위에 쓴다. 그 사이 또 바뀌면 다시 충돌한다
    this.setOpen(null);
    await this.drain();
  }

  /** 창이 포커스를 받을 때 앱 밖에서 바뀌었는지 확인한다 (DESIGN 8.2). */
  async checkDisk() {
    if (!this.canSave() || this.saving) return;
    const base = this.base;
    const snapshot = await this.store.readDoc(this.path);
    // 읽는 동안 우리 저장이 시작됐거나 끝났으면 이 결과는 낡았다.
    if (this.base !== base || this.saving || !this.canSave()) return;
    const diskVersion = snapshot?.version ?? null;
    if (diskVersion === base) return;
    if (this.pending !== null) {
      clearTimeout(this.timer);
      this.setOpen({ kind: "conflict", diskVersion });
    } else {
      this.adopt(snapshot);
    }
  }

  private canSave() {
    return !this.frozen && this.state.status === "open" && this.state.problem?.kind !== "conflict";
  }

  // 저장은 문서마다 한 번에 하나만 돈다. 저장 중에 들어온 입력은 같은 루프의 다음 회차가 저장한다.
  private drain() {
    this.saving ??= this.saveLoop().finally(() => {
      this.saving = null;
    });
    return this.saving;
  }

  private async saveLoop() {
    while (this.pending !== null && this.canSave()) {
      const next = this.pending;
      this.pending = null;
      let text: string;
      let result: SaveResult;
      try {
        // 함수로 넘긴 내용을 만들다 실패해도 저장 실패로 보여 준다. 아니면 탭 닫기·종료가 말없이 막힌다.
        text = typeof next === "function" ? next() : next;
        result = await this.store.saveDoc(this.path, text, this.base);
      } catch (e) {
        if (this.state.status !== "open") return; // 그 사이 디스크 내용으로 바꾸기로 했다
        this.pending ??= next;
        this.setOpen({ kind: "saveFailed", message: String(e) });
        return;
      }
      if (this.state.status !== "open") return;
      if (result.status === "conflict") {
        this.pending ??= text;
        this.setOpen({ kind: "conflict", diskVersion: result.diskVersion });
        return;
      }
      this.base = result.version;
      if (this.state.status === "open" && this.state.problem) this.setOpen(null);
    }
  }

  private async replaceWithDisk() {
    clearTimeout(this.timer);
    try {
      this.adopt(await this.store.readDoc(this.path));
    } catch (e) {
      this.set({ status: "loadFailed", message: String(e) });
    }
  }

  private adopt(snapshot: DocSnapshot | null) {
    this.base = snapshot?.version ?? null;
    this.pending = null;
    this.initial = snapshot?.text ?? null;
    this.revision += 1;
    this.setOpen(null);
  }

  private setOpen(problem: SyncProblem | null) {
    this.set({ status: "open", initial: this.initial, revision: this.revision, problem });
  }

  private set(state: DocState) {
    this.state = state;
    this.listeners.forEach((listener) => listener());
  }
}

// 앱 종료, 포커스, 탭 닫기는 여러 문서에 걸친 일이라 열린 문서를 모아 둔다.
// 탭 하나가 문서 여러 개를 열 수 있어(ERD는 텍스트와 위치 파일), 문서마다 속한 탭을 기억한다.
const openDocs = new Map<string, { doc: DocController; tab: string }>();
const docsOf = (tab: string) => [...openDocs.values()].filter((e) => e.tab === tab).map((e) => e.doc);

// 한 문서를 저장하는 사이 다른 문서에 파생 변경이 생길 수 있다(텍스트를 저장하는 동안 파싱이 끝나 새 테이블 위치가 생긴다).
// 남은 변경이 없을 때까지 몇 번 더 비운다. 충돌 난 문서는 flush가 바로 끝나므로 비용이 없다.
async function flushDocs(docs: () => DocController[]) {
  for (let round = 0; round < 3; round++) {
    await Promise.all(docs().map((doc) => doc.flush()));
    if (!docs().some((doc) => doc.hasUnsaved)) return;
  }
}
export const flushTab = (tab: string) => flushDocs(() => docsOf(tab));
export const isTabUnsaved = (tab: string) => docsOf(tab).some((doc) => doc.hasUnsaved);
export const flushAll = () => flushDocs(() => [...openDocs.values()].map((e) => e.doc));
export const unsavedTabs = () => [...new Set([...openDocs.values()].filter((e) => e.doc.hasUnsaved).map((e) => e.tab))];
export const checkAllDocs = () => openDocs.forEach((e) => void e.doc.checkDisk().catch(console.warn));

/**
 * 파일을 옮기거나 지우기 전에 그 탭들을 저장하고 멈춘다 (DESIGN 26.1).
 * 저장하지 못한 탭이 있으면 아무것도 멈추지 않고 그 탭을 돌려준다. 성공한 뒤에는 멈춘 채로 두고, 탭을 바꾸거나 닫아 언마운트한다.
 */
export async function freezeTabs(tabs: string[]): Promise<string | null> {
  for (const tab of tabs) {
    await flushTab(tab);
    if (isTabUnsaved(tab)) return tab;
  }
  const docs = tabs.flatMap(docsOf);
  await Promise.all(docs.map((doc) => doc.freeze()));
  const dirty = tabs.find(isTabUnsaved); // 저장과 멈춤 사이에 들어온 입력
  if (dirty !== undefined) docs.forEach((doc) => doc.thaw());
  return dirty ?? null;
}
export const thawTabs = (tabs: string[]) => tabs.flatMap(docsOf).forEach((doc) => doc.thaw());
/** 멈춘 탭이 고친 디스크 내용을 다시 읽고 다시 저장하게 한다. 그 탭의 실행 취소 기록은 사라진다. */
export const reloadTabs = (tabs: string[]) =>
  Promise.all(tabs.flatMap(docsOf).map(async (doc) => {
    await doc.reloadFromDisk();
    doc.thaw();
  }));

export function useDocument(path: string, tab = path) {
  const [doc] = useState(() => new DocController(path));
  useEffect(() => {
    openDocs.set(path, { doc, tab });
    void doc.load();
    return () => void openDocs.delete(path);
  }, [doc, path, tab]);
  const state = useSyncExternalStore(doc.subscribe, doc.getState);
  return { state, doc };
}
