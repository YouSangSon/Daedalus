// 문서 1개의 읽기, 자동 저장, 충돌 상태 (DESIGN 8.1·8.2).
import { useEffect, useState, useSyncExternalStore } from "react";
import { api, type DocSnapshot, type Draft, type SaveResult } from "../api";
import { logError } from "./logError";

export type SyncProblem =
  // diskVersion이 null: 디스크에서 파일이 사라짐. 자동 저장을 멈춘다. recoveredAt: 지난번에 남긴 복구본을 연 것이고, 그 복구본을 쓴 시각(ms)이다
  | { kind: "conflict"; diskVersion: string | null; recoveredAt?: number; draftFailed?: boolean }
  | { kind: "saveFailed"; message: string; draftFailed?: boolean }; // 다음 입력이나 flush에서 다시 시도한다

export type DocState =
  | { status: "loading" }
  | { status: "loadFailed"; message: string }
  // initial이 null이면 파일이 없다. revision이 바뀌면 편집기를 새로 마운트한다.
  | { status: "open"; initial: string | null; revision: number; problem: SyncProblem | null };

export interface DocStore {
  readDoc(path: string): Promise<DocSnapshot | null>;
  saveDoc(path: string, text: string, baseVersion: string | null, root?: string, replacing?: boolean): Promise<SaveResult>;
  // 디스크에 쓰지 못한 입력의 복구본 (DESIGN 31.2)
  readDraft(path: string): Promise<Draft | null>;
  saveDraft(path: string, text: string): Promise<void>;
  clearDraft(path: string): Promise<void>;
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
  private replacing = false; // 다음 저장이 사용자가 본 적 없는 디스크 내용을 덮는다
  private frozen = false; // 파일을 옮기거나 지우는 동안과 그 뒤. 옛 경로에 저장하지 않는다 (DESIGN 26.1)
  private draft: string | null = null; // 복구본 파일에 든 내용. null이면 없다
  private draftTimer: ReturnType<typeof setTimeout> | undefined;
  private draftWork: Promise<void> = Promise.resolve(); // 복구본 쓰기와 지우기를 한 줄로 세운다
  private listeners = new Set<() => void>();
  /** 편집기가 아직 schedule하지 않은 입력(쓰던 글자)을 마무리해 넘기게 한다. 저장하기 전에 부른다. */
  settle: (() => Promise<void>) | null = null;
  /** 편집기가 원본을 지키려고 저장을 멈췄다. 이유는 편집기가 보여 준다. */
  stopped = false;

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

  /** 디스크에서 연다. 지난번에 저장하지 못한 복구본이 있으면 그것을 충돌 상태로 열어 사용자가 고르게 한다. */
  async load() {
    await this.leaveOpen();
    const draft = await this.store.readDraft(this.path).catch((e) => (console.warn("복구본을 읽지 못했습니다", e), null));
    this.draft = draft?.text ?? null;
    const snapshot = await this.readDisk();
    if (snapshot === undefined) return;
    if (draft !== null && draft.text !== snapshot?.text) {
      return this.adopt(draft.text, snapshot?.version ?? null, draft.savedAt);
    }
    this.adoptDisk(snapshot);
    await this.dropDraft();
  }

  schedule(text: Pending) {
    this.pending = text;
    if (!this.canSave()) {
      // 충돌 중에는 디스크를 건드리지 않고 복구본만 남긴다
      clearTimeout(this.draftTimer);
      this.draftTimer = setTimeout(() => void this.keepDraft(), this.delayMs);
      return;
    }
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.drain(), this.delayMs);
  }

  /** 대기 중인 저장을 즉시 실행한다 (탭 닫기, 앱 종료). */
  async flush() {
    if (this.settle) await this.settle(); // 없을 때는 기다리지 않는다. 한 박자 늦으면 바로 뒤의 freeze가 이 저장을 놓친다
    clearTimeout(this.timer);
    await this.drain();
    if (this.pending !== null) await this.keepDraft(); // 종료가 막힌 뒤 Dock으로 끄더라도 마지막 입력이 남게 한다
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

  /** 내 변경과 복구본을 버리고 디스크 내용을 쓴다. 사용자가 고를 때만 부른다. 디스크를 읽지 못하면 복구본은 남긴다. */
  async reloadFromDisk() {
    await this.leaveOpen();
    const snapshot = await this.readDisk();
    if (snapshot === undefined) return;
    this.adoptDisk(snapshot);
    await this.dropDraft();
  }

  async overwriteDisk() {
    if (this.state.status !== "open" || this.state.problem?.kind !== "conflict") return;
    this.base = this.state.problem.diskVersion; // 사용자가 본 디스크 버전 위에 쓴다. 그 사이 또 바뀌면 다시 충돌한다
    this.replacing = true;
    this.setOpen(null);
    await this.drain();
  }

  /** 창이 포커스를 받을 때 앱 밖에서 바뀌었는지 확인한다 (DESIGN 8.2). */
  async checkDisk() {
    (await this.readChange())?.();
  }

  /** 디스크에서 바뀐 내용을 읽고, 그것을 반영하는 함수를 돌려준다. 여러 문서를 한 번에 반영하려고 나눴다. */
  async readChange(): Promise<(() => void) | undefined> {
    if (!this.canSave() || this.saving) return;
    const base = this.base;
    const snapshot = await this.store.readDoc(this.path);
    // 읽는 동안 우리 저장이 시작됐거나 끝났으면 이 결과는 낡았다.
    const outdated = () => this.base !== base || this.saving !== null || !this.canSave();
    if (outdated()) return;
    const diskVersion = snapshot?.version ?? null;
    if (diskVersion === base) return;
    if (this.settle) await this.settle(); // 쓰던 글자가 있으면 말없이 다시 읽지 않고 충돌로 보여 준다
    return () => {
      if (outdated()) return;
      if (this.pending !== null) {
        clearTimeout(this.timer);
        this.setOpen({ kind: "conflict", diskVersion });
        void this.keepDraft();
      } else {
        this.adoptDisk(snapshot);
      }
    };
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
        await this.refreshDraft(text);
        if (this.state.status !== "open") return;
        result = await this.store.saveDoc(this.path, text, this.base, undefined, this.replacing);
      } catch (e) {
        if (this.state.status !== "open") return; // 그 사이 디스크 내용으로 바꾸기로 했다
        this.pending ??= next;
        this.setOpen({ kind: "saveFailed", message: String(e) });
        logError(`${this.path}를 저장하지 못했습니다`, e);
        void this.keepDraft();
        return;
      }
      if (this.state.status !== "open") return;
      if (result.status === "conflict") {
        this.pending ??= text;
        this.setOpen({ kind: "conflict", diskVersion: result.diskVersion });
        void this.keepDraft();
        return;
      }
      this.base = result.version;
      this.replacing = false;
      if (this.state.status === "open" && this.state.problem) this.setOpen(null);
      await this.dropDraft();
    }
  }

  /** 다시 읽기 전: 읽는 동안 덮어쓰기를 받지 않고, 진행 중인 저장과 복구본 쓰기가 끝난 뒤의 디스크를 읽게 한다. */
  private async leaveOpen() {
    clearTimeout(this.timer);
    clearTimeout(this.draftTimer);
    this.pending = null;
    this.set({ status: "loading" });
    await this.saving;
    await this.draftWork;
  }

  /** 읽지 못하면 그 상태로 바꾸고 undefined를 돌려준다. */
  private async readDisk() {
    try {
      return await this.store.readDoc(this.path);
    } catch (e) {
      const kept = this.draft === null ? "" : " (저장하지 못했던 내용은 복구본에 남아 있습니다)";
      this.set({ status: "loadFailed", message: String(e) + kept });
      return undefined;
    }
  }

  // 복구본 일은 한 줄로 세우고, 차례가 왔을 때의 상태를 본다. 늦은 쓰기가 지운 복구본을 되살리지 않는다.
  // 한 단계의 실패가 뒤의 단계를 막지 않게 각자 잡는다.
  private queueDraft(work: () => Promise<void>) {
    return (this.draftWork = this.draftWork.then(work));
  }

  /** 디스크에 쓰지 못한 지금 내용을 복구본에 남긴다. 실패하면 배너로 알린다. */
  private keepDraft() {
    return this.queueDraft(async () => {
      if (this.pending === null || this.state.status !== "open" || !this.state.problem) return;
      let draftFailed = false;
      try {
        const text = typeof this.pending === "function" ? this.pending() : this.pending;
        if (text !== this.draft) {
          await this.store.saveDraft(this.path, text);
          this.draft = text;
        }
      } catch (e) {
        console.warn("복구본을 남기지 못했습니다", e);
        draftFailed = true;
      }
      const { state } = this;
      if (state.status === "open" && state.problem && (state.problem.draftFailed ?? false) !== draftFailed) {
        this.setOpen({ ...state.problem, draftFailed });
      }
    });
  }

  /** 복구본이 있으면 저장할 내용으로 먼저 맞춘다. 저장한 뒤 지우기 전에 꺼져도, 낡은 복구본이 새 디스크 위에 다시 나타나지 않는다. */
  private refreshDraft(text: string) {
    return this.queueDraft(async () => {
      if (this.draft === null || this.draft === text) return;
      try {
        await this.store.saveDraft(this.path, text);
        this.draft = text;
      } catch (e) {
        console.warn("복구본을 갱신하지 못했습니다", e);
      }
    });
  }

  private dropDraft() {
    return this.queueDraft(async () => {
      if (this.draft === null) return;
      try {
        await this.store.clearDraft(this.path);
        this.draft = null;
      } catch (e) {
        console.warn("복구본을 지우지 못했습니다", e); // 다음 저장이 성공할 때 다시 지운다
      }
    });
  }

  private adoptDisk(snapshot: DocSnapshot | null) {
    this.adopt(snapshot?.text ?? null, snapshot?.version ?? null);
  }

  /** recoveredAt이 있으면 text는 복구본이다. 디스크에 없는 내용이므로 충돌로 연다. */
  private adopt(text: string | null, version: string | null, recoveredAt?: number) {
    this.base = version;
    this.replacing = false;
    this.pending = recoveredAt === undefined ? null : text;
    this.initial = text;
    this.revision += 1;
    this.setOpen(recoveredAt === undefined ? null : { kind: "conflict", diskVersion: version, recoveredAt });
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
export const isTabStopped = (tab: string) => docsOf(tab).some((doc) => doc.stopped);
export const flushAll = () => flushDocs(() => [...openDocs.values()].map((e) => e.doc));
export const unsavedTabs = () => [...new Set([...openDocs.values()].filter((e) => e.doc.hasUnsaved).map((e) => e.tab))];
/** 한 탭의 문서들은 함께 반영한다. ERD의 텍스트와 위치 파일을 따로 바꾸면 그 사이 옛 테이블을 새 위치 파일에 놓는다. */
export const checkDocs = async (docs: DocController[]) => {
  const changes = await Promise.all(docs.map((doc) => doc.readChange().catch(console.warn)));
  changes.forEach((apply) => apply?.());
};
export const checkAllDocs = () => new Set([...openDocs.values()].map((e) => e.tab)).forEach((tab) => void checkDocs(docsOf(tab)));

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
/** 복구본은 버리지 않는다. 멈춘 탭이 고친 디스크 내용을 다시 읽고 다시 저장하게 한다. 그 탭의 실행 취소 기록은 사라진다. */
export const reloadTabs = (tabs: string[]) =>
  Promise.all(tabs.flatMap(docsOf).map(async (doc) => {
    await doc.load();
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
