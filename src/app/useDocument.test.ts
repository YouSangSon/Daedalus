import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SaveResult } from "../api";
import { DocController, type DocState } from "./useDocument";

// Rust save_doc의 충돌 규칙(DESIGN 6.1)을 따르는 메모리 디스크.
function memoryDisk(text: string | null) {
  let n = 0;
  const disk = {
    file: text === null ? null : { text, version: "v0" },
    saves: [] as string[],
    gate: null as Promise<void> | null, // 설정하면 저장이 이 약속이 풀릴 때까지 멈춘다
    readGate: null as Promise<void> | null,
    failNext: false,
    failRead: false,
    editOutside(next: string | null) {
      disk.file = next === null ? null : { text: next, version: `outside${++n}` };
    },
    store: {
      readDoc: async () => {
        await disk.readGate;
        if (disk.failRead) throw new Error("UTF-8이 아님");
        return disk.file && { ...disk.file };
      },
      saveDoc: async (_path: string, next: string, base: string | null): Promise<SaveResult> => {
        await disk.gate;
        if (disk.failNext) {
          disk.failNext = false;
          throw new Error("디스크 가득 참");
        }
        const current = disk.file?.version ?? null;
        if (current !== base) return { status: "conflict", diskVersion: current };
        disk.file = { text: next, version: `v${++n}` };
        disk.saves.push(next);
        return { status: "saved", version: disk.file.version };
      },
    },
  };
  return disk;
}

async function opened(text: string | null) {
  const disk = memoryDisk(text);
  const doc = new DocController("a.dbml", disk.store, 500);
  await doc.load();
  return { disk, doc };
}

const problemOf = (state: DocState) => (state.status === "open" ? state.problem : "not open");

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe("자동 저장", () => {
  it("입력이 0.5초 멈춘 뒤 마지막 내용을 한 번만 저장한다", async () => {
    const { disk, doc } = await opened("");
    doc.schedule("T");
    await vi.advanceTimersByTimeAsync(300);
    doc.schedule("Ta");
    doc.schedule("Tab");
    await vi.advanceTimersByTimeAsync(499);
    expect(disk.saves).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(disk.saves).toEqual(["Tab"]);
    expect(doc.hasUnsaved).toBe(false);
  });

  it("함수로 넘긴 내용은 저장하는 순간에 마지막 것만 한 번 만든다", async () => {
    const { disk, doc } = await opened("");
    const built: string[] = [];
    const later = (text: string) => () => (built.push(text), text);
    doc.schedule(later("a"));
    doc.schedule(later("ab"));
    expect(doc.hasUnsaved).toBe(true);
    await vi.advanceTimersByTimeAsync(500);
    expect(built).toEqual(["ab"]);
    expect(disk.saves).toEqual(["ab"]);
  });

  it("flush는 기다리지 않고 바로 저장한다", async () => {
    const { disk, doc } = await opened("");
    doc.schedule("Table users {}");
    await doc.flush();
    expect(disk.file?.text).toBe("Table users {}");
    expect(doc.hasUnsaved).toBe(false);
  });

  it("저장 중에 들어온 입력은 그 저장이 끝난 뒤 이어서 저장한다", async () => {
    const { disk, doc } = await opened("");
    let release!: () => void;
    disk.gate = new Promise((r) => (release = r));
    doc.schedule("a");
    const first = doc.flush();
    doc.schedule("ab");
    const second = doc.flush();
    release();
    await Promise.all([first, second]);
    expect(disk.saves).toEqual(["a", "ab"]);
    expect(disk.file?.text).toBe("ab");
  });

  it("없던 파일은 첫 저장에서 만든다", async () => {
    const { disk, doc } = await opened(null);
    expect(doc.getState()).toMatchObject({ status: "open", initial: null });
    doc.schedule("{}");
    await doc.flush();
    expect(disk.file?.text).toBe("{}");
  });

  it("함수가 내용을 만들다 실패해도 저장 실패로 보이고 다음 입력 때 다시 시도한다", async () => {
    const { disk, doc } = await opened("");
    doc.schedule(() => {
      throw new Error("too big");
    });
    await doc.flush();
    expect(problemOf(doc.getState())).toMatchObject({ kind: "saveFailed" });
    expect(doc.hasUnsaved).toBe(true);
    doc.schedule("x");
    await vi.advanceTimersByTimeAsync(500);
    expect(disk.file?.text).toBe("x");
  });

  it("저장이 실패하면 내용을 잃지 않고 다음 입력 때 다시 시도한다", async () => {
    const { disk, doc } = await opened("");
    disk.failNext = true;
    doc.schedule("x");
    await doc.flush();
    expect(problemOf(doc.getState())).toMatchObject({ kind: "saveFailed" });
    expect(doc.hasUnsaved).toBe(true);
    doc.schedule("xy");
    await vi.advanceTimersByTimeAsync(500);
    expect(disk.file?.text).toBe("xy");
    expect(problemOf(doc.getState())).toBeNull();
  });
});

describe("앱 밖에서 바뀐 파일", () => {
  it("저장할 때 디스크가 바뀌었으면 쓰지 않고 충돌로 멈춘다", async () => {
    const { disk, doc } = await opened("orig");
    disk.editOutside("theirs");
    doc.schedule("mine");
    await vi.advanceTimersByTimeAsync(500);
    expect(problemOf(doc.getState())).toEqual({ kind: "conflict", diskVersion: disk.file?.version });
    doc.schedule("mine 2");
    await vi.advanceTimersByTimeAsync(2000);
    await doc.flush();
    expect(disk.file?.text).toBe("theirs");
    expect(disk.saves).toEqual([]);
    expect(doc.hasUnsaved).toBe(true);
  });

  it("충돌에서 덮어쓰기를 고르면 가장 최근 내 내용을 쓴다", async () => {
    const { disk, doc } = await opened("orig");
    disk.editOutside("theirs");
    doc.schedule("mine");
    await doc.flush();
    doc.schedule("mine 2");
    await doc.overwriteDisk();
    expect(disk.file?.text).toBe("mine 2");
    expect(problemOf(doc.getState())).toBeNull();
    expect(doc.hasUnsaved).toBe(false);
  });

  it("충돌에서 디스크 내용을 고르면 그 내용으로 편집기를 새로 연다", async () => {
    const { disk, doc } = await opened("orig");
    const before = doc.getState();
    disk.editOutside("theirs");
    doc.schedule("mine");
    await doc.flush();
    await doc.reloadFromDisk();
    const after = doc.getState();
    expect(after).toMatchObject({ status: "open", initial: "theirs", problem: null });
    expect(after.status === "open" && before.status === "open" && after.revision > before.revision).toBe(true);
    expect(doc.hasUnsaved).toBe(false);
    expect(disk.file?.text).toBe("theirs");
  });

  it("삭제된 파일에 저장하려 하면 충돌로 멈추고, 덮어쓰기를 고르면 다시 만든다", async () => {
    const { disk, doc } = await opened("orig");
    disk.editOutside(null);
    doc.schedule("mine");
    await doc.flush();
    expect(problemOf(doc.getState())).toEqual({ kind: "conflict", diskVersion: null });
    expect(disk.file).toBeNull();
    await doc.overwriteDisk();
    expect(disk.file?.text).toBe("mine");
  });

  it("포커스 확인: 저장 안 한 입력이 없으면 디스크 내용으로 조용히 바꾼다", async () => {
    const { disk, doc } = await opened("orig");
    await doc.checkDisk();
    expect(doc.getState()).toMatchObject({ initial: "orig", revision: 1 });
    disk.editOutside("theirs");
    await doc.checkDisk();
    expect(doc.getState()).toMatchObject({ initial: "theirs", revision: 2, problem: null });
  });

  it("포커스 확인: 저장 안 한 입력이 있으면 충돌로 멈추고 디스크를 건드리지 않는다", async () => {
    const { disk, doc } = await opened("orig");
    doc.schedule("mine");
    disk.editOutside("theirs");
    await doc.checkDisk();
    expect(problemOf(doc.getState())).toMatchObject({ kind: "conflict" });
    await vi.advanceTimersByTimeAsync(1000);
    expect(disk.file?.text).toBe("theirs");
  });

  it("불러오는 중에 누른 덮어쓰기는 무시한다", async () => {
    const { disk, doc } = await opened("orig");
    disk.editOutside("theirs");
    doc.schedule("mine");
    await doc.flush();
    let release!: () => void;
    disk.readGate = new Promise((r) => (release = r));
    const reloading = doc.reloadFromDisk();
    await doc.overwriteDisk();
    release();
    await reloading;
    expect(disk.file?.text).toBe("theirs");
    expect(doc.getState()).toMatchObject({ status: "open", initial: "theirs", problem: null });
  });
});

describe("막힘에서 빠져나오기", () => {
  it("저장 실패 뒤 디스크 내용을 고르면 내 변경을 버리고 저장 대기가 사라진다", async () => {
    const { disk, doc } = await opened("orig");
    disk.failNext = true;
    doc.schedule("mine");
    await doc.flush();
    await doc.reloadFromDisk();
    expect(doc.hasUnsaved).toBe(false);
    expect(doc.getState()).toMatchObject({ status: "open", initial: "orig", problem: null });
  });

  it("디스크 다시 읽기가 실패해도 저장 대기가 남지 않는다", async () => {
    const { disk, doc } = await opened("orig");
    disk.editOutside("theirs");
    doc.schedule("mine");
    await doc.flush();
    disk.failRead = true;
    await doc.reloadFromDisk();
    expect(doc.getState()).toMatchObject({ status: "loadFailed" });
    expect(doc.hasUnsaved).toBe(false);
    expect(disk.file?.text).toBe("theirs");
  });
});

describe("옮기기·삭제 동안 멈춤 (DESIGN 26.1)", () => {
  it("멈춘 문서는 대기 중이던 저장도, 이후 입력도 디스크에 쓰지 않는다", async () => {
    const { disk, doc } = await opened("");
    doc.schedule("before move");
    await doc.freeze();
    doc.schedule("late layout");
    await vi.advanceTimersByTimeAsync(2000);
    await doc.flush();
    expect(disk.saves).toEqual([]);
  });

  it("멈추기 전에 시작된 저장은 끝날 때까지 기다린다", async () => {
    const { disk, doc } = await opened("");
    let release!: () => void;
    disk.gate = new Promise((r) => (release = r));
    doc.schedule("T");
    const flushing = doc.flush();
    let frozen = false;
    const freezing = doc.freeze().then(() => (frozen = true));
    await vi.advanceTimersByTimeAsync(0);
    expect(frozen).toBe(false);
    release();
    await Promise.all([flushing, freezing]);
    expect(disk.saves).toEqual(["T"]);
  });

  it("다시 풀면 멈춘 동안의 입력을 저장한다", async () => {
    const { disk, doc } = await opened("");
    await doc.freeze();
    doc.schedule("kept");
    doc.thaw();
    await vi.advanceTimersByTimeAsync(500);
    expect(disk.saves).toEqual(["kept"]);
  });
});
