// 문서 1개의 읽기, 자동 저장, 충돌 상태 (DESIGN 8.1·8.2).
import { useEffect, useState, useSyncExternalStore } from "react";
import { api, type DocSnapshot, type Draft, type SaveResult } from "../api";
import { logError } from "./logError";

export type SyncProblem = { draftFailed?: boolean } & (
  // 디스크에 내가 모르는 내용이 있거나(diskVersion이 null이면 파일이 사라졌다) 지난번에 남긴 복구본을 열었다(recoveredAt: 그 복구본을 쓴 시각, ms).
  // 자동 저장을 멈추고 사용자가 고르게 한다. unkept: 고친 것은 없지만, 보이는 내용을 이전 버전에 남기지 못해 다시 읽지 않은 이유
  | { kind: "conflict"; diskVersion: string | null; recoveredAt?: number; unkept?: string }
  | { kind: "saveFailed"; message: string } // 다음 입력, 창 포커스, 30초마다 다시 시도한다
  | { kind: "slow" } // 저장이 끝나지 않는다. 끝나면 이어서 저장한다
  | { kind: "unkept"; message: string } // 저장은 했지만 덮은 내용을 이전 버전에 남기지 못했다
);

export type DocState =
  | { status: "loading" }
  | { status: "loadFailed"; message: string }
  // initial이 null이면 파일이 없다. revision이 바뀌면 편집기를 새로 마운트한다.
  | { status: "open"; initial: string | null; revision: number; problem: SyncProblem | null; readOnly?: boolean };

/** saved는 디스크에 쓴 뒤에만 나온다. stopped: 사용자가 봐야 하는 이유로 저장하지 못하고 있다 */
export type SaveStatus = "saved" | "saving" | "stopped";

export interface DocStore {
  readDoc(path: string): Promise<DocSnapshot | null>;
  saveDoc(path: string, text: string, baseVersion: string | null, root?: string, replacing?: boolean): Promise<SaveResult>;
  /** 디스크에 없는 내용을 이전 버전에 남긴다 (DESIGN 43.2). layout: ERD의 위치 파일 */
  keepVersion(path: string, text: string, layout: string | null): Promise<void>;
  // 디스크에 쓰지 못한 입력의 복구본 (DESIGN 31.2)
  readDraft(path: string): Promise<Draft | null>;
  saveDraft(path: string, text: string): Promise<void>;
  clearDraft(path: string): Promise<void>;
}

export const SAVE_DELAY_MS = 500;
const MAX_WAIT_MS = 800; // 쉬지 않고 입력해도 이만큼 지나면 저장한다. 갑자기 꺼져도 잃는 입력이 1초를 넘지 않게 한다
const SLOW_MS = 5000; // 저장이 이보다 오래 걸리면 알린다. 네트워크 드라이브가 끊기면 오류도 없이 멈춰 있기도 하다
const RETRY_MS = 30_000;

// 함수로 넘기면 저장하는 순간에 한 번만 만든다. 화이트보드처럼 변경마다 직렬화하기에는 큰 문서용이다.
type Pending = string | (() => string);

/** 디스크에서 찾은 변경. stop이면 편집기를 그대로 두고 충돌로 알린다. */
interface DiskChange {
  gone: boolean;
  apply(stop: boolean, unkept?: string): void;
}

export class DocController {
  private state: DocState = { status: "loading" };
  private base: string | null = null; // 마지막으로 확인한 디스크 버전
  private disk: string | null = null; // 그 버전의 내용
  private pending: Pending | null = null; // 아직 디스크에 없는 최신 내용
  private writing: Pending | null = null; // 지금 쓰는 내용
  private waitingSince: number | null = null; // 디스크에도 복구본에도 없는 입력이 처음 생긴 시각
  private buildMs = 0; // 내용을 만드는 데 걸린 시간
  private initial: string | null = null;
  private revision = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private retryTimer: ReturnType<typeof setTimeout> | undefined;
  private saving: Promise<void> | null = null;
  private waited: Promise<void> = Promise.resolve(); // 저장이 끝나거나 너무 오래 걸린다고 알리면 풀린다
  private release = () => {};
  private readOnly = false; // 디스크의 파일을 쓸 수 없다
  private replacing = false; // 다음 저장이 사용자가 본 적 없는 디스크 내용을 덮는다
  private leaving = false; // 디스크 내용을 불러오려고 내 내용을 남기는 중
  private frozen = false; // 파일을 옮기거나 지우는 동안과 그 뒤. 옛 경로에 저장하지 않는다 (DESIGN 26.1)
  private draft: string | null = null; // 복구본 파일에 든 내용. null이면 없다
  private draftWork: Promise<void> = Promise.resolve(); // 복구본 쓰기와 지우기를 한 줄로 세운다
  private halted = false;
  private quiet: string | null = null; // 사용자가 닫은 안내. 저장마다 다시 띄우지 않는다
  private listeners = new Set<() => void>();
  /** 편집기가 아직 schedule하지 않은 입력(쓰던 글자)을 마무리해 넘기게 한다. 저장하기 전에 부른다. */
  settle: (() => Promise<void>) | null = null;

  constructor(
    readonly path: string,
    readonly store: DocStore = api,
    private delayMs = SAVE_DELAY_MS,
  ) {}

  getState = () => this.state;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };
  get hasUnsaved() {
    return this.pending !== null || this.writing !== null;
  }
  get problem() {
    return this.state.status === "open" ? this.state.problem : null;
  }
  /** 디스크에서 사라졌다 */
  get gone() {
    return this.problem?.kind === "conflict" && this.problem.diskVersion === null;
  }
  /** 저장하지 못한 내용이 복구본에 있다. 지금 꺼도 다음에 되살릴 수 있다 */
  get drafted() {
    return this.draft !== null && !this.problem?.draftFailed;
  }
  /** 편집기가 원본을 지키려고 저장을 멈췄다. 이유는 편집기가 보여 준다. */
  get stopped() {
    return this.halted;
  }
  set stopped(stopped: boolean) {
    this.halted = stopped;
    this.notify();
  }
  getStatus = (): SaveStatus => {
    if (this.halted || (this.problem && this.problem.kind !== "unkept")) return "stopped";
    return this.hasUnsaved ? "saving" : "saved";
  };
  /** 편집기가 보여 주는 내용. 디스크에도 없고 고치지도 않았으면 null */
  shown() {
    const content = this.pending ?? this.writing ?? this.disk;
    return typeof content === "function" ? content() : content;
  }

  /** 디스크에서 연다. 지난번에 저장하지 못한 복구본이 있으면 그것을 충돌 상태로 열어 사용자가 고르게 한다. */
  async load() {
    await this.leaveOpen();
    const draft = await this.store.readDraft(this.path).catch((e) => (console.warn("복구본을 읽지 못했습니다", e), null));
    this.draft = draft?.text ?? null;
    const snapshot = await this.readDisk();
    if (snapshot === undefined) return;
    if (draft !== null && draft.text !== snapshot?.text) return this.adopt(snapshot, draft);
    this.adopt(snapshot);
    await this.dropDraft();
  }

  schedule(text: Pending) {
    this.pending = text;
    this.waitingSince ??= Date.now();
    this.notify();
    // 만드는 데 오래 걸리는 큰 그림은 그만큼 덜 자주 쓴다
    const latest = this.waitingSince + Math.max(MAX_WAIT_MS, 20 * this.buildMs);
    clearTimeout(this.timer);
    this.timer = setTimeout(
      // 충돌 중에는 디스크를 건드리지 않고 복구본만 남긴다. 저장이 멈춰 있을 때도 그렇다
      () => void (this.canSave() && this.problem?.kind !== "slow" ? this.drain() : this.keepDraft()),
      Math.min(this.delayMs, Math.max(0, latest - Date.now())),
    );
  }

  /** 대기 중인 저장을 즉시 실행한다 (탭 닫기, 앱 종료). 끝나지 않는 저장은 기다리지 않는다. */
  async flush() {
    if (this.settle) await this.settle(); // 없을 때는 기다리지 않는다. 한 박자 늦으면 바로 뒤의 freeze가 이 저장을 놓친다
    clearTimeout(this.timer);
    await this.drain();
    if (this.hasUnsaved) await this.keepDraft(); // 종료가 막힌 뒤 Dock으로 끄더라도 마지막 입력이 남게 한다
  }

  /** 저장에 실패해 있으면 다시 해 본다. */
  async retry() {
    if (this.problem?.kind === "saveFailed") await this.drain();
  }

  /** 이전 버전에 남기지 못했다는 안내를 닫는다. 이유가 달라지거나 풀렸다가 다시 나면 또 알린다. */
  dismiss(message: string) {
    this.quiet = message;
    if (this.problem?.kind === "unkept" && this.problem.message === message) this.setOpen(null);
  }

  /** 다음 저장이 덮는 디스크 내용을 간격과 관계없이 이전 버전에 남기게 한다. */
  keepNext() {
    this.replacing = true;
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

  /**
   * 내 변경과 복구본을 버리고 디스크 내용을 쓴다. 사용자가 고를 때만 부른다. 디스크를 읽지 못하면 복구본은 남긴다.
   * 버리기 전에 내 내용을 이전 버전에 남긴다. 남기지 못하면 버리지 않고 던진다. force면 그래도 버린다.
   */
  async reloadFromDisk(force = false) {
    if (this.leaving) return;
    this.leaving = true; // 남기는 사이에 누른 덮어쓰기를 받지 않는다
    try {
      if (!force) await keepShown(peersOf(this));
      await this.leaveOpen();
    } finally {
      this.leaving = false;
    }
    const snapshot = await this.readDisk();
    if (snapshot === undefined) return;
    this.adopt(snapshot);
    await this.dropDraft();
  }

  /** 내 내용을 디스크에 쓴다. 밖에서 지워진 문서는 이것으로 되살린다. */
  async overwriteDisk() {
    if (this.leaving || this.problem?.kind !== "conflict") return;
    this.pending ??= this.disk; // 고친 것이 없어도 보이는 내용을 쓴다
    this.base = this.problem.diskVersion; // 사용자가 본 디스크 버전 위에 쓴다. 그 사이 또 바뀌면 다시 충돌한다
    this.replacing = true;
    this.setOpen(null);
    await this.drain();
  }

  /** 탭을 닫기 전에 저장하지 않은 내용과 복구본을 버린다. */
  async abandon() {
    this.frozen = true;
    clearTimeout(this.timer);
    this.pending = null;
    await this.draftWork;
    await this.dropDraft();
  }

  /** 디스크에서 바뀐 내용을 읽고, 그것을 반영하는 함수를 돌려준다. 여러 문서를 한 번에 반영하려고 나눴다. */
  async readChange(): Promise<DiskChange | undefined> {
    // 고친 것이 없는 충돌(밖에서 지워졌거나 이전 버전에 남기지 못했다)은 그 사이 풀렸는지 다시 본다
    const watching = () => !this.frozen && !this.leaving && this.saving === null && this.state.status === "open" && (this.problem?.kind !== "conflict" || this.pending === null);
    if (!watching()) return;
    const base = this.base;
    const snapshot = await this.store.readDoc(this.path);
    // 읽는 동안 우리 저장이 시작됐거나 끝났으면 이 결과는 낡았다.
    const outdated = () => this.base !== base || !watching();
    if (outdated()) return;
    const diskVersion = snapshot?.version ?? null;
    const told = this.problem?.kind === "conflict" ? this.problem : null;
    if (snapshot !== null && snapshot.text === this.disk) {
      this.base = diskVersion; // 수정 시각만 바뀌었다(touch, git stash 뒤 pop). 실행 취소 기록을 지킨다
      if (told) this.setOpen(null);
      return;
    }
    if (diskVersion === base || (told && told.diskVersion === diskVersion && told.unkept === undefined)) return;
    if (this.settle) await this.settle(); // 쓰던 글자가 있으면 말없이 다시 읽지 않고 충돌로 보여 준다
    return {
      gone: snapshot === null,
      apply: (stop, unkept) => {
        if (outdated()) return;
        if (this.pending === null && !stop) return this.adopt(snapshot);
        clearTimeout(this.timer);
        this.setOpen({ kind: "conflict", diskVersion, ...(this.pending === null && unkept !== undefined && { unkept }) });
        void this.keepDraft();
      },
    };
  }

  private canSave() {
    return !this.frozen && this.state.status === "open" && this.problem?.kind !== "conflict";
  }

  // 저장은 문서마다 한 번에 하나만 돈다. 저장 중에 들어온 입력은 같은 루프의 다음 회차가 저장한다.
  private drain() {
    if (this.saving === null) {
      this.waited = new Promise((release) => (this.release = release));
      this.saving = this.saveLoop().finally(() => {
        this.saving = null;
        this.release();
        this.notify();
      });
    }
    return this.waited;
  }

  private async saveLoop() {
    while (this.pending !== null && this.canSave()) {
      const next = this.pending;
      this.pending = null;
      this.writing = next;
      this.waitingSince = null;
      const slow = setTimeout(() => this.tellSlow(), SLOW_MS);
      let text: string;
      let result: SaveResult;
      try {
        // 함수로 넘긴 내용을 만들다 실패해도 저장 실패로 보여 준다. 아니면 탭 닫기·종료가 말없이 막힌다.
        const started = Date.now();
        text = typeof next === "function" ? next() : next;
        this.buildMs = Date.now() - started;
        await this.refreshDraft(text);
        if (this.state.status !== "open") return;
        result = await this.write(text);
      } catch (e) {
        if (this.state.status !== "open") return; // 그 사이 디스크 내용으로 바꾸기로 했다
        this.pending ??= next;
        this.failed(String(e), e);
        return;
      } finally {
        clearTimeout(slow);
        this.writing = null;
      }
      if (this.state.status !== "open") return;
      if (result.status === "conflict") {
        this.pending ??= text;
        this.setOpen({ kind: "conflict", diskVersion: result.diskVersion });
        void this.keepDraft();
        return;
      }
      this.base = result.version;
      this.disk = text;
      this.replacing = false;
      this.toldUnkept(result.historyError ?? null);
      await this.dropDraft();
    }
  }

  /** 디스크 버전이 다르다고 하면 내용을 본다. 수정 시각만 바뀌었으면 그 위에 다시 쓰고, 이미 내 내용이면 저장한 것으로 친다. */
  private async write(text: string): Promise<SaveResult> {
    for (let tries = 1; ; tries++) {
      const result = await this.store.saveDoc(this.path, text, this.base, undefined, this.replacing);
      if (result.status === "saved" || result.diskVersion === null || tries === 3) return result;
      const now = await this.store.readDoc(this.path);
      if (now?.text === text) return { status: "saved", version: now.version };
      if (now === null || now.text !== this.disk) return { status: "conflict", diskVersion: now?.version ?? null };
      this.base = now.version;
    }
  }

  /** 저장은 됐다. 덮은 내용을 이전 버전에 남겼는지(null이면 남겼다)만 보여 준다. */
  private toldUnkept(message: string | null) {
    if (message !== this.quiet) this.quiet = null;
    const next = message === this.quiet ? null : message;
    const now = this.problem?.kind === "unkept" ? this.problem.message : null;
    if (next !== null && next !== now) {
      this.setOpen({ kind: "unkept", message: next });
      logError(`${this.path}의 고치기 전 내용을 이전 버전에 남기지 못했습니다`, next);
    } else if (next === null && this.problem) this.setOpen(null);
  }

  private failed(message: string, cause: unknown) {
    // 같은 실패를 되풀이하는 동안 배너와 기록을 늘리지 않는다
    if (this.problem?.kind !== "saveFailed" || this.problem.message !== message) {
      this.setOpen({ kind: "saveFailed", message });
      logError(`${this.path}를 저장하지 못했습니다`, cause);
    }
    clearTimeout(this.retryTimer);
    this.retryTimer = setTimeout(() => void this.retry(), RETRY_MS);
    void this.keepDraft();
  }

  private tellSlow() {
    if (this.state.status === "open") {
      this.setOpen({ kind: "slow" });
      logError(`${this.path}의 저장이 ${SLOW_MS / 1000}초 넘게 끝나지 않습니다`, null);
      void this.keepDraft();
    }
    this.release();
  }

  /** 다시 읽기 전: 읽는 동안 덮어쓰기를 받지 않고, 진행 중인 저장과 복구본 쓰기가 끝난 뒤의 디스크를 읽게 한다. */
  private async leaveOpen() {
    clearTimeout(this.timer);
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
      const content = this.pending ?? this.writing;
      if (content === null || this.frozen || !this.problem || this.problem.kind === "unkept") return;
      this.waitingSince = null;
      let draftFailed = false;
      try {
        const text = typeof content === "function" ? content() : content;
        if (text !== this.draft) {
          await this.store.saveDraft(this.path, text);
          this.draft = text;
        }
      } catch (e) {
        console.warn("복구본을 남기지 못했습니다", e);
        draftFailed = true;
      }
      if (this.problem && (this.problem.draftFailed ?? false) !== draftFailed) this.setOpen({ ...this.problem, draftFailed });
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

  /** draft를 주면 디스크에 없는 그 내용을 충돌로 연다. */
  private adopt(snapshot: DocSnapshot | null, draft?: Draft) {
    this.base = snapshot?.version ?? null;
    this.disk = snapshot?.text ?? null;
    this.readOnly = snapshot?.readOnly ?? false;
    this.replacing = false;
    this.pending = draft?.text ?? null;
    this.initial = draft?.text ?? this.disk;
    this.revision += 1;
    this.setOpen(draft ? { kind: "conflict", diskVersion: this.base, recoveredAt: draft.savedAt } : null);
  }

  private setOpen(problem: SyncProblem | null) {
    this.set({ status: "open", initial: this.initial, revision: this.revision, problem, ...(this.readOnly && { readOnly: true }) });
  }

  private set(state: DocState) {
    this.state = state;
    this.notify();
  }

  private notify() {
    this.listeners.forEach((listener) => listener());
    docListeners.forEach((listener) => listener());
  }
}

// 앱 종료, 포커스, 탭 닫기는 여러 문서에 걸친 일이라 열린 문서를 모아 둔다.
// 탭 하나가 문서 여러 개를 열 수 있어(ERD는 텍스트와 위치 파일), 문서마다 속한 탭을 기억한다.
const openDocs = new Map<string, { doc: DocController; tab: string }>();
const docsOf = (tab: string) => [...openDocs.values()].filter((e) => e.tab === tab).map((e) => e.doc);
const peersOf = (doc: DocController) => (openDocs.has(doc.path) ? docsOf(openDocs.get(doc.path)!.tab) : [doc]);
const isLayout = (doc: DocController) => doc.path.endsWith(".layout.json");

const docListeners = new Set<() => void>(); // 어느 문서든 상태가 바뀌면 부른다
export const subscribeDocs = (listener: () => void) => {
  docListeners.add(listener);
  return () => void docListeners.delete(listener);
};
/** 탭의 저장 상태. 문서가 여럿이면 가장 나쁜 것 */
export const tabStatus = (tab: string): SaveStatus => {
  const all = docsOf(tab).map((doc) => doc.getStatus());
  return all.includes("stopped") ? "stopped" : all.includes("saving") ? "saving" : "saved";
};

export interface Shown {
  path: string;
  text: string;
  layout: string | null;
}
/** 편집기가 보여 주는 내용. ERD의 텍스트와 위치 파일은 어느 쪽에서 불러도 한 쌍이다. */
function shownIn(docs: DocController[]): Shown | null {
  const main = docs.find((doc) => !isLayout(doc));
  const text = main?.shown() ?? null;
  return main === undefined || text === null ? null : { path: main.path, text, layout: docs.find(isLayout)?.shown() ?? null };
}
async function keepShown(docs: DocController[]) {
  await Promise.all(docs.map((doc) => doc.settle?.())); // 쓰던 글자도 넣는다
  const shown = shownIn(docs);
  if (shown) await docs[0].store.keepVersion(shown.path, shown.text, shown.layout);
}
export const shownWith = (doc: DocController) => shownIn(peersOf(doc));
export const shownAt = (path: string) => (openDocs.has(path) ? shownWith(openDocs.get(path)!.doc) : null);
/** 지금 보이는 내용을 이전 버전에 남긴다. 한 번에 많이 바꾸기 전에 부른다. */
export const keepNow = (doc: DocController) => keepShown(peersOf(doc));
/** 본문과 위치 파일이 같은 이유로 막혔으면 한 번만 알린다. 그래서 아래 두 함수는 탭의 문서들에 함께 듣는다. */
export const sameProblem = (a: DocController, b: DocController) => (a.gone && b.gone) || JSON.stringify(a.problem) === JSON.stringify(b.problem);
export const retryWith = (doc: DocController) => Promise.all(peersOf(doc).map((d) => d.retry()));
export const dismissWith = (doc: DocController, message: string) => peersOf(doc).forEach((d) => d.dismiss(message));
/** 사본을 만들어 둔 뒤, 저장하지 못하던 문서를 디스크 내용으로 되돌린다. 사본에 위치 파일을 쓰지 못했을 수 있어 이전 버전에도 남겨 본다. */
export async function leaveToDisk(doc: DocController) {
  const docs = peersOf(doc);
  await keepShown(docs).catch((e) => console.warn("이전 버전에 남기지 못했습니다", e));
  await Promise.all(docs.filter((d) => d.getStatus() === "stopped").map((d) => d.reloadFromDisk(true)));
}
/** 밖에서 지워진 문서를 다시 만든다. ERD는 위치 파일도 함께 만든다. */
export const revive = (doc: DocController) => Promise.all(peersOf(doc).filter((d) => d.gone).map((d) => d.overwriteDisk()));
/** 밖에서 지워진 문서를 버린다. 보이던 내용은 이전 버전에 남긴다. 남기지 못하면 던지고, force면 그래도 버린다. 부른 뒤 탭을 닫는다. */
export async function abandonTab(doc: DocController, force = false) {
  const docs = peersOf(doc);
  if (!force) await keepShown(docs);
  await Promise.all(docs.map((d) => d.abandon()));
}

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
/** 저장하지 못한 내용이 모두 복구본에 있다 */
export const isTabDrafted = (tab: string) => docsOf(tab).every((doc) => !doc.hasUnsaved || doc.drafted);
/**
 * 창이 포커스를 받을 때 앱 밖에서 바뀌었는지 확인한다 (DESIGN 8.2).
 * 한 탭의 문서들은 함께 반영한다. ERD의 텍스트와 위치 파일을 따로 바꾸면 그 사이 옛 테이블을 새 위치 파일에 놓는다.
 */
export const checkDocs = async (docs: DocController[]) => {
  docs.forEach((doc) => void doc.retry());
  const read = await Promise.all(docs.map(async (doc) => ({ doc, change: await doc.readChange().catch((e) => void console.warn(e)) })));
  const changes = read.flatMap(({ doc, change }) => (change ? [{ doc, ...change }] : []));
  // 다시 읽으면 편집기의 내용과 실행 취소 기록이 사라진다. 디스크에는 이미 다른 내용이 있어 지금 남기지 않으면 되돌릴 수 없다
  let unkept: string | undefined;
  if (changes.some(({ doc }) => !doc.hasUnsaved)) await keepShown(docs).catch((e) => (unkept = String(e)));
  // 위치 파일만 사라졌으면 새로 배치한다. 텍스트도 사라졌으면 함께 되살릴 수 있게 둔다
  const textGone = changes.some(({ doc, gone }) => gone && !isLayout(doc));
  changes.forEach(({ doc, gone, apply }) => apply(unkept !== undefined || (gone && (textGone || !isLayout(doc))), unkept));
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
