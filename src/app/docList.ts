// 작업 폴더의 문서 목록 (DESIGN 31.1). 큰 폴더는 다 훑는 데 1분이 넘을 수 있어, 아무 동작도 훑기를 기다리지 않게 한다.
// 앱이 만든 변경은 목록에 바로 반영하고, 훑기가 끝나면 그 결과 위에 다시 얹는다.
import { api, type DocKind, type Listing } from "../api";

export const SHALLOW_DEPTH = 2; // 처음 열 때 먼저 보여 줄 깊이
export const FULL_DEPTH = 8;

/** 여러 번 얹어도 결과가 같아야 한다. 훑기가 변경 전과 후 중 무엇을 봤는지 알 수 없다. */
export type Edit = (listing: Listing) => Listing;

export const addDoc = (path: string, kind: DocKind): Edit => (listing) => ({
  ...listing,
  docs: [...listing.docs.filter((d) => d.path !== path), { path, kind }].sort((a, b) => (a.path < b.path ? -1 : 1)),
});
export const addFolder = (path: string): Edit => (listing) => ({ ...listing, folders: [...new Set([...listing.folders, path])].sort() });
export const removeItem = (path: string): Edit => ({ docs, folders, skipped }) => {
  const kept = (p: string) => p !== path && !p.startsWith(`${path}/`);
  return { docs: docs.filter((d) => kept(d.path)), folders: folders.filter(kept), skipped: skipped.filter(kept) };
};
export const moveItem = (from: string, to: string, kind: DocKind): Edit => (listing) => addDoc(to, kind)(removeItem(from)(listing));

/** complete: 끝까지 한 번은 읽었다. 그 전의 빈 목록은 "파일 없음"이 아니다. */
export interface DocListState {
  listing: Listing;
  complete: boolean;
  loading: boolean;
  failed: boolean; // 마지막 훑기가 실패했다. 보이는 목록은 그 전의 것이다
}

const EMPTY: DocListState = { listing: { docs: [], folders: [], skipped: [] }, complete: false, loading: false, failed: false };

export class DocList {
  private state = EMPTY;
  private running: Promise<void> | null = null;
  private again = false;
  private edits: Edit[] = []; // 지금 훑기를 시작한 뒤의 변경
  private generation = 0; // 작업 폴더가 바뀌면 옛 폴더의 결과를 버린다
  private listeners = new Set<() => void>();
  onError: (e: unknown) => void = console.warn;

  constructor(private walk: (maxDepth: number) => Promise<Listing> = api.listDocs) {}

  getState = () => this.state;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  /** 작업 폴더를 열었다. 목록을 비우고 처음부터 읽는다. */
  open() {
    this.generation += 1;
    this.again = false;
    this.set(EMPTY);
    this.start();
  }

  /** 앱 밖의 변경을 다시 읽는다. 훑기는 한 번에 하나만 돌고, 도는 중에 여러 번 불러도 끝난 뒤 한 번만 더 돈다. */
  refresh() {
    if (this.running) this.again = true;
    else this.start();
  }

  edit(change: Edit) {
    if (this.running) this.edits.push(change);
    this.set({ ...this.state, listing: change(this.state.listing) });
  }

  /** 전체 목록. 처음 훑는 중이면 끝나기를 기다린다. 끝까지 읽지 못했거나 그 사이 작업 폴더가 바뀌면 실패한다. */
  async full(): Promise<Listing> {
    const generation = this.generation;
    const waiting = () => generation === this.generation && this.state.loading && !this.state.complete;
    if (waiting())
      await new Promise<void>((done) => {
        const off = this.subscribe(() => {
          if (waiting()) return;
          off();
          done();
        });
      });
    if (generation !== this.generation || !this.state.complete) throw new Error("문서 목록을 끝까지 읽지 못했습니다");
    return this.state.listing;
  }

  private start() {
    const run: Promise<void> = this.run(this.generation).finally(() => {
      if (this.running !== run) return; // 그 사이 다른 작업 폴더를 열었다
      this.running = null;
      if (!this.again) return;
      this.again = false;
      this.start();
    });
    this.running = run;
  }

  private async run(generation: number) {
    this.edits = [];
    const read = async (depth: number, complete: boolean) => {
      const found = await this.walk(depth);
      if (generation !== this.generation) return;
      this.set({ listing: this.edits.reduce((l, change) => change(l), found), complete, loading: !complete, failed: false });
    };
    this.set({ ...this.state, loading: true });
    try {
      if (!this.state.complete) await read(SHALLOW_DEPTH, false);
      if (generation === this.generation) await read(FULL_DEPTH, true);
    } catch (e) {
      if (generation !== this.generation) return;
      this.set({ ...this.state, loading: false, failed: true });
      this.onError(e);
    }
  }

  private set(state: DocListState) {
    this.state = state;
    this.listeners.forEach((listener) => listener());
  }
}

export const docList = new DocList();
