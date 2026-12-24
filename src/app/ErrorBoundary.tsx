// 화면을 그리다 난 오류를 가둔다 (DESIGN 41). 없으면 문서 하나의 오류가 앱 전체를 빈 화면으로 만든다.
import { Component, type ErrorInfo, type ReactNode } from "react";
import { api } from "../api";
import { logError } from "./logError";

/** what은 "이 문서를"처럼 조사까지 적는다. retry는 다시 그리는 단추의 이름, onRetry가 없으면 그 자리에서 다시 그린다. */
export class ErrorBoundary extends Component<{ what: string; retry: string; onRetry?(): void; children: ReactNode }, { error: unknown }> {
  state: { error: unknown } = { error: null };
  static getDerivedStateFromError = (error: unknown) => ({ error: error ?? new Error("알 수 없는 오류") });

  componentDidCatch(error: unknown, info: ErrorInfo) {
    logError(`${this.props.what} 그리지 못했습니다`, error, info.componentStack ?? "");
  }

  render() {
    if (this.state.error === null) return this.props.children;
    return (
      <div className="pane-message error" role="alert">
        <p>
          {this.props.what} 그리다 문제가 생겼습니다: {String(this.state.error)}
        </p>
        <p>저장한 파일은 그대로입니다. 같은 일이 되풀이되면 오류 기록과 함께 의견을 보내 주세요.</p>
        <button onClick={this.props.onRetry ?? (() => this.setState({ error: null }))}>{this.props.retry}</button>{" "}
        <button onClick={() => void api.openLog().catch(console.warn)}>오류 기록 열기</button>
      </div>
    );
  }
}
