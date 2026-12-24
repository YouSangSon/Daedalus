import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SaveResult } from "../api";
import { checkDocs, DocController, type DocState } from "./useDocument";

// Rust save_doc의 충돌 규칙(DESIGN 6.1)을 따르는 메모리 디스크.
function memoryDisk(text: string | null) {
  let n = 0;
  const disk = {
    file: text === null ? null : { text, version: "v0" },
    saves: [] as string[],
    replaced: [] as string[], // 이전 버전에 꼭 남기라고 하며 덮은 디스크 내용
    gate: null as Promise<void> | null, // 설정하면 저장이 이 약속이 풀릴 때까지 멈춘다
    readGate: null as Promise<void> | null,
    failNext: false,
    failRead: false,
    draft: null as string | null,
    draftLog: [] as string[], // 복구본 쓰기와 지우기의 순서
    draftGate: null as Promise<void> | null,
    failDraft: false,
    editOutside(next: string | null) {
      disk.file = next === null ? null : { text: next, version: `outside${++n}` };
    },
    store: {
      readDoc: async () => {
        await disk.readGate;
        if (disk.failRead) throw new Error("UTF-8이 아님");
        return disk.file && { ...disk.file };
      },
      saveDoc: async (_path: string, next: string, base: string | null, _root?: string, replacing?: boolean): Promise<SaveResult> => {
        await disk.gate;
        if (disk.failNext) {
          disk.failNext = false;
          throw new Error("디스크 가득 참");
        }
        const current = disk.file?.version ?? null;
        if (current !== base) return { status: "conflict", diskVersion: current };
        if (replacing && disk.file) disk.replaced.push(disk.file.text);
        disk.file = { text: next, version: `v${++n}` };
        disk.saves.push(next);
        disk.draftLog.push(`저장 ${next}`);
        return { status: "saved", version: disk.file.version };
      },
      readDraft: async () => (disk.draft === null ? null : { text: disk.draft, savedAt: 1000 }),
      saveDraft: async (_path: string, text: string) => {
        await disk.draftGate;
        if (disk.failDraft) throw new Error("앱 데이터 폴더에 쓸 수 없음");
        disk.draft = text;
        disk.draftLog.push(`복구본 ${text}`);
      },
      clearDraft: async () => {
        disk.draft = null;
        disk.draftLog.push("지움");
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

  it("쓰던 글자가 있을 때 밖에서 파일이 바뀌면 말없이 다시 읽지 않고 충돌로 보여 준다", async () => {
    const { disk, doc } = await opened("a");
    doc.settle = async () => doc.schedule("쓰던 글자");
    disk.editOutside("밖에서 고침");
    await doc.checkDisk();
    expect(doc.getState()).toMatchObject({ status: "open", problem: { kind: "conflict" } });
    await vi.advanceTimersByTimeAsync(0);
    expect(disk.draft).toBe("쓰던 글자");
  });

  it("저장하기 전에 편집기가 쓰던 글자를 넘겨받는다", async () => {
    const { disk, doc } = await opened("a");
    doc.settle = async () => doc.schedule("쓰던 글자");
    await doc.flush();
    expect(disk.saves).toEqual(["쓰던 글자"]);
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
    doc.schedule("mine 3");
    await doc.flush();
    expect(disk.replaced).toEqual(["theirs"]); // 덮은 디스크 내용만 이전 버전에 꼭 남기게 한다
  });

  it("덮어쓰기가 한 번 실패해도 다음 저장이 디스크 내용을 이전 버전에 남기게 한다", async () => {
    const { disk, doc } = await opened("orig");
    disk.editOutside("theirs");
    doc.schedule("mine");
    await doc.flush();
    disk.failNext = true;
    await doc.overwriteDisk();
    expect(problemOf(doc.getState())).toMatchObject({ kind: "saveFailed" });
    await doc.flush();
    expect([disk.file?.text, disk.replaced]).toEqual(["mine", ["theirs"]]);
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

  it("포커스 확인: 한 탭의 문서들은 다 읽은 뒤 함께 바꾼다", async () => {
    const [text, layout] = [await opened("audit"), await opened("audit 위치")];
    text.disk.editOutside("main");
    layout.disk.editOutside("main 위치");
    let release!: () => void;
    text.disk.readGate = new Promise((r) => (release = r)); // 텍스트가 늦게 읽힌다
    const checking = checkDocs([text.doc, layout.doc]);
    await vi.advanceTimersByTimeAsync(0);
    expect(layout.doc.getState()).toMatchObject({ initial: "audit 위치" });
    release();
    await checking;
    expect(text.doc.getState()).toMatchObject({ initial: "main" });
    expect(layout.doc.getState()).toMatchObject({ initial: "main 위치" });
  });

  it("포커스 확인: 하나를 읽지 못해도 나머지는 바꾼다", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const [text, layout] = [await opened("a"), await opened("b")];
    text.disk.editOutside("새 a");
    layout.disk.failRead = true;
    await checkDocs([text.doc, layout.doc]);
    expect(text.doc.getState()).toMatchObject({ initial: "새 a" });
    expect(layout.doc.getState()).toMatchObject({ initial: "b" });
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

describe("복구본", () => {
  /** 앱이 꺼졌다 다시 켜진 것처럼 같은 디스크를 새로 연다. */
  async function reopened(disk: ReturnType<typeof memoryDisk>) {
    const doc = new DocController("a.dbml", disk.store, 500);
    await doc.load();
    return doc;
  }
  async function conflicted() {
    const { disk, doc } = await opened("처음");
    doc.schedule("내 것");
    disk.editOutside("밖에서");
    await vi.advanceTimersByTimeAsync(500);
    expect(problemOf(doc.getState())).toMatchObject({ kind: "conflict" });
    return { disk, doc };
  }

  it("평소 저장에서는 복구본을 만들지 않는다", async () => {
    const { disk, doc } = await opened("");
    doc.schedule("a");
    await doc.flush();
    expect(disk.draftLog).toEqual(["저장 a"]);
  });

  it("충돌 중 입력이 꺼진 뒤에도 남고, 고르기 전에는 디스크를 건드리지 않는다", async () => {
    const { disk, doc } = await conflicted();
    expect(disk.draft).toBe("내 것");
    doc.schedule("내 것 더");
    await vi.advanceTimersByTimeAsync(500);
    const next = await reopened(disk);
    expect(next.getState()).toMatchObject({ initial: "내 것 더", problem: { kind: "conflict", recoveredAt: 1000 } });
    expect(next.hasUnsaved).toBe(true);
    await next.flush();
    expect(disk.file?.text).toBe("밖에서");
  });

  it("충돌 중 0.5초 안에 종료를 시도해도 마지막 입력이 남는다", async () => {
    const { disk, doc } = await conflicted();
    doc.schedule("마지막");
    await doc.flush();
    expect(disk.draft).toBe("마지막");
  });

  it("창이 포커스를 받아 충돌을 알게 됐을 때도 바로 남긴다", async () => {
    const { disk, doc } = await opened("처음");
    doc.schedule("내 것");
    disk.editOutside("밖에서");
    await doc.checkDisk();
    await vi.advanceTimersByTimeAsync(0);
    expect(disk.draft).toBe("내 것");
  });

  it("되살린 내용으로 덮어쓰면 디스크에 쓰고 복구본을 지운다", async () => {
    const { disk } = await conflicted();
    const next = await reopened(disk);
    await next.overwriteDisk();
    expect(disk.file?.text).toBe("내 것");
    expect(disk.draft).toBeNull();
    expect(problemOf(next.getState())).toBeNull();
  });

  it("디스크에서 사라진 문서의 복구본은 덮어쓰기로 다시 만든다", async () => {
    const { disk } = await conflicted();
    disk.editOutside(null);
    const next = await reopened(disk);
    expect(problemOf(next.getState())).toMatchObject({ diskVersion: null, recoveredAt: 1000 });
    await next.overwriteDisk();
    expect(disk.file?.text).toBe("내 것");
  });

  it("디스크 내용을 고르면 복구본을 지우고, 읽지 못하면 남긴다", async () => {
    const { disk, doc } = await conflicted();
    disk.failRead = true;
    await doc.reloadFromDisk();
    expect(disk.draft).toBe("내 것");
    expect(doc.getState()).toMatchObject({ status: "loadFailed", message: expect.stringContaining("복구본에 남아") });
    disk.failRead = false;
    await doc.load(); // "다시 읽기"는 복구본부터 다시 보여 준다
    expect(doc.getState()).toMatchObject({ initial: "내 것", problem: { recoveredAt: 1000 } });
    await doc.reloadFromDisk();
    expect(doc.getState()).toMatchObject({ initial: "밖에서", problem: null });
    expect(disk.draft).toBeNull();
  });

  it("디스크와 같은 복구본은 지우고 평소처럼 연다", async () => {
    const disk = memoryDisk("같음");
    disk.draft = "같음";
    const doc = await reopened(disk);
    expect(problemOf(doc.getState())).toBeNull();
    expect(disk.draft).toBeNull();
  });

  it("다시 저장할 때 복구본을 새 내용으로 맞춘 뒤 저장하고 지운다. 사이에 꺼져도 낡은 내용이 돌아오지 않는다", async () => {
    const { disk, doc } = await opened("");
    disk.failNext = true;
    doc.schedule("옛것");
    await vi.advanceTimersByTimeAsync(500);
    expect(problemOf(doc.getState())).toMatchObject({ kind: "saveFailed" });
    doc.schedule("새것");
    await vi.advanceTimersByTimeAsync(500);
    expect(disk.draftLog).toEqual(["복구본 옛것", "복구본 새것", "저장 새것", "지움"]);
  });

  it("늦게 끝난 복구본 쓰기가 저장 뒤에 되살아나지 않는다", async () => {
    const { disk, doc } = await opened("");
    let release!: () => void;
    disk.draftGate = new Promise((r) => (release = r));
    disk.failNext = true;
    doc.schedule("a");
    await vi.advanceTimersByTimeAsync(500); // 저장 실패 → 복구본 쓰기가 멈춰 있다
    doc.schedule("ab");
    await vi.advanceTimersByTimeAsync(500);
    release();
    await vi.advanceTimersByTimeAsync(0);
    expect(disk.file?.text).toBe("ab");
    expect(disk.draft).toBeNull();
  });

  it("복구본을 쓰는 중에 디스크 내용을 골라도 되살아나지 않는다", async () => {
    const { disk, doc } = await conflicted();
    let release!: () => void;
    disk.draftGate = new Promise((r) => (release = r));
    doc.schedule("늦은 입력");
    await vi.advanceTimersByTimeAsync(500);
    const reload = doc.reloadFromDisk();
    release();
    await reload;
    expect(disk.draft).toBeNull();
    expect(doc.getState()).toMatchObject({ initial: "밖에서", problem: null });
  });

  it("되살린 내용의 덮어쓰기가 다시 충돌해도 최신 입력이 남는다", async () => {
    const { disk } = await conflicted();
    const next = await reopened(disk);
    next.schedule("고친 것");
    disk.editOutside("또 밖에서");
    await next.overwriteDisk();
    await vi.advanceTimersByTimeAsync(500);
    expect(disk.file?.text).toBe("또 밖에서");
    expect((await reopened(disk)).getState()).toMatchObject({ initial: "고친 것", problem: { kind: "conflict" } });
  });

  it("복구본을 쓰지 못하면 알리고, 저장과 다음 복구본은 막지 않는다", async () => {
    const { disk, doc } = await opened("처음");
    disk.failDraft = true;
    doc.schedule(() => "내 것");
    disk.editOutside("밖에서");
    await vi.advanceTimersByTimeAsync(500);
    expect(problemOf(doc.getState())).toMatchObject({ kind: "conflict", draftFailed: true });
    disk.failDraft = false;
    doc.schedule("내 것 더");
    await vi.advanceTimersByTimeAsync(500);
    expect(problemOf(doc.getState())).toMatchObject({ draftFailed: false });
    expect(disk.draft).toBe("내 것 더");
  });
});
