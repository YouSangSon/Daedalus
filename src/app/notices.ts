// 화면 위쪽의 알림. 실패는 사용자가 닫거나 같은 일이 될 때까지 남기고 오류 기록에도 적는다. 스스로 사라지는 것은 성공과 안내뿐이다.
import { logError } from "./logError";

export interface Notice {
  id: number; // 같은 실패가 되풀이돼도 새로 그려, 화면 읽기 프로그램이 다시 읽게 한다
  what: string; // 하던 일. 일마다 하나만 둔다
  text: string;
  passing: boolean;
  action?: Action;
}

/** 알림에서 바로 할 수 있는 일 */
export interface Action {
  label: string;
  run(): void;
}

export const PASSING_MS = 8000;

export class Notices {
  private state: Notice[] = [];
  private made = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private listeners = new Set<() => void>();

  constructor(private log: (what: string, error: unknown) => void = logError) {}

  getState = () => this.state;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  /** 성공과 안내. 하나만 두고 잠시 뒤 지운다. */
  tell(text: string) {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.clear(text), PASSING_MS);
    this.add({ what: text, text, passing: true }, (n) => !n.passing);
  }

  /** what은 "이름을 바꾸지 못했습니다"처럼 적는다. text를 주면 그대로 보인다. */
  fail(what: string, error: unknown, text = `${what}: ${error instanceof Error ? error.message : String(error)}`, action?: Action) {
    this.log(what, error);
    this.keep(what, text, action);
  }

  /** 사용자가 닫을 때까지 두는 안내. 오류 기록에는 적지 않는다. */
  keep(what: string, text: string, action?: Action) {
    this.add({ what, text, passing: false, action }, (n) => n.what !== what);
  }

  /** 일이 실패하면 알리고 null을 돌려준다. 되면 앞서 그 일이 실패한 알림을 지운다. */
  async attempt<T>(what: string, work: () => Promise<T>) {
    try {
      const result = await work();
      this.clear(what);
      return result;
    } catch (e) {
      this.fail(what, e);
      return null;
    }
  }

  /** what이 없으면 모두 지운다. */
  clear(what?: string) {
    this.set(this.state.filter((n) => what !== undefined && n.what !== what));
  }

  private add(notice: Omit<Notice, "id">, stays: (n: Notice) => boolean) {
    this.set([...this.state.filter(stays), { ...notice, id: ++this.made }]);
  }

  private set(state: Notice[]) {
    this.state = state;
    this.listeners.forEach((listener) => listener());
  }
}

export const notices = new Notices();
