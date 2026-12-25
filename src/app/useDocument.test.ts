import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, type SaveResult } from "../api";
import { checkDocs, DocController, sameProblem, type DocState } from "./useDocument";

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
    kept: [] as [string, string | null][], // 이전 버전에 남긴 문서와 위치
    failKeep: false,
    historyError: null as string | null, // 저장은 되지만 덮은 내용을 남기지 못한다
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
        return { status: "saved", version: disk.file.version, historyError: disk.historyError };
      },
      keepVersion: async (_path: string, text: string, layout: string | null) => {
        if (disk.failKeep) throw new Error("앱 데이터 폴더에 쓸 수 없음");
        disk.kept.push([text, layout]);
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

async function opened(text: string | null, path = "a.dbml") {
  const disk = memoryDisk(text);
  const doc = new DocController(path, disk.store, 500);
  await doc.load();
  return { disk, doc };
}

const problemOf = (state: DocState) => (state.status === "open" ? state.problem : "not open");

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

it("쓸 수 없는 파일이면 고치기 전에 알 수 있다", async () => {
  const disk = memoryDisk("Table a {}");
  const doc = new DocController("a.dbml", { ...disk.store, readDoc: async () => ({ text: "Table a {}", version: "v0", readOnly: true }) });
  await doc.load();
  expect(doc.getState()).toMatchObject({ status: "open", problem: null, readOnly: true });
});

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

  it("쉬지 않고 입력해도 1초 안에 저장한다", async () => {
    const { disk, doc } = await opened("");
    for (let i = 0; i < 30; i++) {
      doc.schedule(`글자 ${i}`);
      await vi.advanceTimersByTimeAsync(100);
      expect(i - Number(disk.file?.text.split(" ")[1] ?? 0), "0.1초마다 하나씩 쓴 글자가 밀린 개수").toBeLessThan(10);
    }
    expect(disk.saves.length).toBeLessThan(6); // 글자마다 저장하지는 않는다
  });

  it("만드는 데 오래 걸리는 그림은 쉬지 않고 고치는 동안 덜 자주 만든다", async () => {
    const { disk, doc } = await opened("");
    const heavy = () => (vi.setSystemTime(Date.now() + 200), "큰 그림");
    doc.schedule(heavy);
    await doc.flush();
    for (let i = 0; i < 38; i++) {
      doc.schedule(heavy);
      await vi.advanceTimersByTimeAsync(100);
    }
    expect(disk.saves.length).toBe(1);
    await vi.advanceTimersByTimeAsync(500);
    expect(disk.saves.length).toBe(2);
  });

  it("저장 상태는 디스크에 쓴 뒤에만 저장됨이 된다", async () => {
    const { disk, doc } = await opened("");
    const seen: string[] = [];
    doc.subscribe(() => seen[seen.length - 1] !== doc.getStatus() && seen.push(doc.getStatus()));
    let release!: () => void;
    disk.gate = new Promise((r) => (release = r));
    doc.schedule("a");
    await vi.advanceTimersByTimeAsync(600);
    expect([doc.hasUnsaved, seen]).toEqual([true, ["saving"]]); // 쓰는 중이다
    release();
    await vi.advanceTimersByTimeAsync(0);
    expect(seen).toEqual(["saving", "saved"]);
    disk.failNext = true;
    doc.schedule("b");
    await doc.flush();
    expect(doc.getStatus()).toBe("stopped");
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
    await checkDocs([doc]);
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

describe("저장이 막힐 때", () => {
  it("실패하면 30초마다, 그리고 창으로 돌아올 때 다시 저장하고 같은 실패를 거듭 기록하지 않는다", async () => {
    const log = vi.spyOn(api, "logError").mockResolvedValue();
    const { disk, doc } = await opened("");
    doc.schedule("x");
    for (let i = 0; i < 3; i++) {
      disk.failNext = true;
      await vi.advanceTimersByTimeAsync(30_000);
      expect(problemOf(doc.getState())).toMatchObject({ kind: "saveFailed" });
    }
    expect(log).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(30_000);
    expect([disk.saves, problemOf(doc.getState()), disk.draft]).toEqual([["x"], null, null]);
    disk.failNext = true;
    doc.schedule("xy");
    await doc.flush();
    await checkDocs([doc]);
    await vi.advanceTimersByTimeAsync(0);
    expect(disk.saves).toEqual(["x", "xy"]);
    log.mockRestore();
  });

  it("끝나지 않는 저장은 알리고 복구본을 남기며 탭 닫기와 종료를 붙잡지 않는다", async () => {
    const log = vi.spyOn(api, "logError").mockResolvedValue();
    const { disk, doc } = await opened("처음");
    let release!: () => void;
    disk.gate = new Promise((r) => (release = r));
    doc.schedule("쓰는 중");
    let flushed = false;
    const flushing = doc.flush().then(() => (flushed = true));
    await vi.advanceTimersByTimeAsync(4900);
    expect([flushed, problemOf(doc.getState())]).toEqual([false, null]);
    await vi.advanceTimersByTimeAsync(200);
    await flushing;
    expect(problemOf(doc.getState())).toMatchObject({ kind: "slow" });
    expect([doc.hasUnsaved, doc.drafted, disk.draft]).toEqual([true, true, "쓰는 중"]);
    doc.schedule("그 뒤에 쓴 것");
    await vi.advanceTimersByTimeAsync(500);
    expect(disk.draft).toBe("그 뒤에 쓴 것");
    await doc.flush(); // 또 기다리지 않는다
    release();
    await vi.advanceTimersByTimeAsync(0);
    expect([disk.saves, disk.draft, problemOf(doc.getState()), doc.hasUnsaved]).toEqual([["쓰는 중", "그 뒤에 쓴 것"], null, null, false]);
    log.mockRestore();
  });

  it("저장은 했지만 이전 버전에 남기지 못하면 알리고, 저장은 이어서 한다", async () => {
    const { disk, doc } = await opened("");
    disk.historyError = "앱 데이터 폴더에 쓸 수 없음";
    doc.schedule("a");
    await doc.flush();
    const told = doc.getState();
    expect(problemOf(told)).toEqual({ kind: "unkept", message: "앱 데이터 폴더에 쓸 수 없음" });
    expect([doc.getStatus(), doc.hasUnsaved]).toEqual(["saved", false]);
    doc.schedule("ab");
    await doc.flush();
    expect(doc.getState()).toBe(told); // 같은 안내를 저장마다 다시 그리지 않는다
    disk.historyError = null;
    doc.schedule("abc");
    await doc.flush();
    expect([disk.saves, problemOf(doc.getState()), disk.draftLog]).toEqual([["a", "ab", "abc"], null, ["저장 a", "저장 ab", "저장 abc"]]);
  });

  it("닫은 안내는 같은 이유로 다시 띄우지 않고, 풀렸다가 다시 나거나 이유가 달라지면 띄운다", async () => {
    const { disk, doc } = await opened("a");
    const save = async (text: string, why: string | null) => {
      disk.historyError = why;
      doc.schedule(text);
      await vi.advanceTimersByTimeAsync(500);
      return problemOf(doc.getState());
    };
    expect(await save("b", "이유 1")).toMatchObject({ kind: "unkept", message: "이유 1" });
    doc.dismiss("이유 1");
    expect(problemOf(doc.getState())).toBeNull();
    expect(await save("c", "이유 1")).toBeNull();
    expect(await save("d", "이유 2")).toMatchObject({ kind: "unkept", message: "이유 2" });
    doc.dismiss("이유 2");
    expect(await save("e", null)).toBeNull();
    expect(await save("f", "이유 2")).toMatchObject({ kind: "unkept", message: "이유 2" });
    expect(disk.file?.text).toBe("f");
  });

  it("본문과 위치 파일이 같은 이유로 막히면 한 문제로 본다", async () => {
    const [text, layout] = [await opened("a"), await opened("{}", "a.dbml.layout.json")];
    const fail = async ({ disk, doc }: typeof text) => {
      disk.failNext = true;
      doc.schedule("x");
      await vi.advanceTimersByTimeAsync(500);
    };
    expect(sameProblem(text.doc, layout.doc)).toBe(true); // 둘 다 문제가 없다
    await fail(text);
    expect(sameProblem(text.doc, layout.doc)).toBe(false);
    await fail(layout);
    expect(sameProblem(text.doc, layout.doc)).toBe(true);
    layout.disk.failDraft = true; // 복구본은 한쪽만 남기지 못했다
    layout.doc.schedule("y");
    layout.disk.failNext = true;
    await vi.advanceTimersByTimeAsync(500);
    expect(sameProblem(text.doc, layout.doc)).toBe(false);
  });

  it("썼는데 실패했다고 한 저장은 충돌로 보지 않는다", async () => {
    const log = vi.spyOn(api, "logError").mockResolvedValue();
    const { disk, doc } = await opened("처음");
    disk.failNext = true;
    doc.schedule("내 것");
    await doc.flush();
    disk.editOutside("내 것"); // 이름을 바꾼 뒤의 단계에서 실패했다
    doc.retry();
    await vi.advanceTimersByTimeAsync(0);
    expect([problemOf(doc.getState()), doc.hasUnsaved]).toEqual([null, false]);
    log.mockRestore();
  });
});

describe("앱 밖에서 바뀐 파일", () => {
  it("수정 시각만 바뀐 파일은 다시 열지도 충돌로 보지도 않는다", async () => {
    const { disk, doc } = await opened("orig");
    const before = doc.getState();
    disk.editOutside("orig"); // touch
    await checkDocs([doc]);
    expect([doc.getState(), disk.kept]).toEqual([before, []]);
    doc.schedule("mine");
    disk.editOutside("orig");
    await checkDocs([doc]);
    expect(problemOf(doc.getState())).toBeNull();
    disk.editOutside("orig"); // 확인과 저장 사이에 또 바뀌었다
    await doc.flush();
    expect([disk.saves, doc.getState()]).toEqual([["mine"], before]);
    disk.editOutside("mine"); // 저장한 내용도 같은 내용으로 알아본다
    doc.schedule("mine 2");
    await doc.flush();
    expect([disk.saves, doc.getState()]).toEqual([["mine", "mine 2"], before]);
  });

  it("다시 읽기 전에 편집기가 들고 있던 내용을 이전 버전에 남긴다. 남기지 못하면 다시 읽지 않고 알린다", async () => {
    const { disk, doc } = await opened("orig");
    disk.editOutside("theirs");
    disk.failKeep = true;
    await checkDocs([doc]);
    expect(doc.getState()).toMatchObject({ initial: "orig", revision: 1, problem: { kind: "conflict", unkept: expect.stringContaining("쓸 수 없음") } });
    expect(doc.hasUnsaved).toBe(false); // 탭은 닫을 수 있다
    disk.failKeep = false;
    await checkDocs([doc]); // 다시 남길 수 있게 되면 스스로 풀린다
    expect([doc.getState(), disk.kept]).toEqual([{ status: "open", initial: "theirs", revision: 2, problem: null }, [["orig", null]]]);
  });

  it("밖에서 지워지면 보이던 내용을 두고 알린다. 되살리거나, 파일이 돌아오면 스스로 풀린다", async () => {
    const { disk, doc } = await opened("orig");
    const file = disk.file;
    disk.editOutside(null);
    await checkDocs([doc]);
    const gone = doc.getState();
    expect(gone).toMatchObject({ initial: "orig", revision: 1, problem: { kind: "conflict", diskVersion: null } });
    expect([doc.gone, doc.hasUnsaved, disk.kept]).toEqual([true, false, [["orig", null]]]);
    await checkDocs([doc]);
    expect([doc.getState() === gone, disk.kept.length]).toEqual([true, 1]); // 창을 누를 때마다 다시 남기지 않는다
    disk.file = file; // 휴지통에서 되돌렸다
    await checkDocs([doc]);
    expect(doc.getState()).toMatchObject({ revision: 1, problem: null });
    disk.editOutside(null);
    await checkDocs([doc]);
    await doc.overwriteDisk();
    expect([disk.file?.text, problemOf(doc.getState())]).toEqual(["orig", null]);
    disk.editOutside(null);
    await checkDocs([doc]);
    await doc.abandon();
    doc.schedule("늦은 입력");
    await vi.advanceTimersByTimeAsync(1000);
    expect([disk.file, disk.draft]).toEqual([null, null]); // 버린 문서를 되살리지 않는다
  });

  it("ERD의 텍스트와 위치는 한 쌍으로 남긴다. 위치만 사라지면 새로 배치하고, 함께 사라지면 둘 다 둔다", async () => {
    const pair = async () => ({ text: await opened("T"), layout: await opened("자리", "a.dbml.layout.json") });
    const one = await pair();
    one.text.disk.editOutside("T2");
    one.layout.disk.editOutside(null);
    await checkDocs([one.text.doc, one.layout.doc]);
    expect([one.text.disk.kept, one.layout.disk.kept]).toEqual([[["T", "자리"]], []]);
    expect([one.text.doc.getState(), one.layout.doc.getState()]).toMatchObject([{ initial: "T2", problem: null }, { initial: null, problem: null }]);
    const both = await pair();
    both.text.disk.editOutside(null);
    both.layout.disk.editOutside(null);
    await checkDocs([both.layout.doc, both.text.doc]);
    expect(both.layout.disk.kept).toEqual([["T", "자리"]]);
    expect([both.text.doc.gone, both.layout.doc.gone]).toEqual([true, true]);
  });

  it("디스크 내용을 고르면 내 내용을 먼저 남긴다. 남기지 못하면 버리지 않고, 그래도 버리라고 하면 버린다", async () => {
    const { disk, doc } = await opened("orig");
    disk.editOutside("theirs");
    doc.schedule("mine");
    await doc.flush();
    disk.failKeep = true;
    await expect(doc.reloadFromDisk()).rejects.toThrow("쓸 수 없음");
    expect([doc.hasUnsaved, problemOf(doc.getState())]).toMatchObject([true, { kind: "conflict" }]);
    await doc.reloadFromDisk(true);
    expect([doc.getState(), doc.hasUnsaved]).toMatchObject([{ initial: "theirs", problem: null }, false]);
    disk.failKeep = false;
    disk.editOutside("theirs 2");
    doc.schedule("mine 2");
    await doc.flush();
    await doc.reloadFromDisk();
    expect([disk.kept, doc.getState()]).toMatchObject([[["mine 2", null]], { initial: "theirs 2" }]);
  });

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
    await checkDocs([doc]);
    expect(doc.getState()).toMatchObject({ initial: "orig", revision: 1 });
    disk.editOutside("theirs");
    await checkDocs([doc]);
    expect(doc.getState()).toMatchObject({ initial: "theirs", revision: 2, problem: null });
  });

  it("포커스 확인: 저장 안 한 입력이 있으면 충돌로 멈추고 디스크를 건드리지 않는다", async () => {
    const { disk, doc } = await opened("orig");
    doc.schedule("mine");
    disk.editOutside("theirs");
    await checkDocs([doc]);
    expect(problemOf(doc.getState())).toMatchObject({ kind: "conflict" });
    await vi.advanceTimersByTimeAsync(1000);
    expect(disk.file?.text).toBe("theirs");
  });

  it("포커스 확인: 한 탭의 문서들은 다 읽은 뒤 함께 바꾼다", async () => {
    const [text, layout] = [await opened("audit"), await opened("audit 위치", "a.dbml.layout.json")];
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
    const [text, layout] = [await opened("a"), await opened("b", "a.dbml.layout.json")];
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
    await checkDocs([doc]);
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
