// 코딩 에이전트에 MCP 서버를 연결하는 명령을 보여 준다(DESIGN 40). 다른 프로그램의 설정이라 앱이 대신 실행하지 않는다.
import { useEffect, useState } from "react";
import { api } from "../api";
import { Modal } from "./Modal";

const AGENTS: [string, string][] = [
  ["Claude Code", "claude mcp add --scope user daedalus"],
  ["Codex", "codex mcp add daedalus"],
];

export function McpDialog({ onClose }: { onClose(): void }) {
  const [server, setServer] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  useEffect(() => void api.mcpServerPath().then(setServer, (e) => setMessage(String(e))), []);

  return (
    <Modal className="mcp" labelledBy="mcp-title" onClose={onClose} onBackdrop={onClose}>
      <h2 id="mcp-title">코딩 에이전트 연결</h2>
      <p>코딩 에이전트가 이 앱의 문서를 읽고 고치고 SQL을 만들 수 있게 합니다. 쓰는 에이전트의 명령을 복사해 터미널에서 한 번 실행하세요. Node 22 이상이 필요합니다.</p>
      {server !== null &&
        AGENTS.map(([name, add]) => {
          const command = `${add} -- node "${server}"`;
          return (
            <section key={name}>
              <h3>{name}</h3>
              <code>{command}</code>
              <button
                aria-label={`${name} 명령 복사`}
                onClick={() => void navigator.clipboard.writeText(command).then(() => setMessage(`${name} 명령을 복사했습니다.`), (e) => setMessage(`복사하지 못했습니다: ${e}`))}
              >
                복사
              </button>
            </section>
          );
        })}
      <p>에이전트를 실행한 폴더의 문서를 다룹니다. 앱이 꺼져 있어도 됩니다.</p>
      <div className="modal-actions">
        <span role="status">{message}</span>
        <button autoFocus onClick={onClose}>
          닫기
        </button>
      </div>
    </Modal>
  );
}
