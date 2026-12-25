// Rust 명령을 타입으로 감싼 유일한 모듈 (DESIGN 6·7.1).
import { invoke } from "@tauri-apps/api/core";
import { decodeSql } from "./erd/sqlText";

export interface Workspace {
  root: string;
  name: string;
}
export type DocKind = "erd" | "board" | "drawio";
export interface DocEntry {
  path: string;
  kind: DocKind;
  /** OneDrive나 iCloud에만 있어, 읽으면 내려받는다 */
  onlineOnly?: boolean;
}
export interface Listing {
  docs: DocEntry[];
  folders: string[]; // 문서가 든 폴더와 빈 폴더 (DESIGN 26.1)
  skipped: string[]; // 권한이 없는 등으로 읽지 못한 폴더
}
export interface FolderContents {
  docs: number;
  others: number;
  capped: boolean; // 1만 개에서 세기를 멈춤
}
export interface DocSnapshot {
  text: string;
  version: string;
  readOnly?: boolean; // 쓸 수 없는 파일. 고쳐도 저장되지 않는다
}
export interface ImportedFile {
  name: string; // 확장자를 뺀 파일 이름
  text: string;
}
/** 저장하지 못한 입력의 복구본. savedAt은 쓴 시각(ms) */
export interface Draft {
  text: string;
  savedAt: number;
}
/** 문서의 이전 버전 (DESIGN 42). at은 그 내용이 바뀌기 직전의 시각(ms) */
export interface Version {
  at: number;
  bytes: number;
  beforeShrink: boolean; // 이 내용 다음에 크게 줄었다
}
export type SaveResult =
  | { status: "saved"; version: string; historyError?: string | null } // historyError: 덮은 내용을 이전 버전에 남기지 못한 이유
  | { status: "conflict"; diskVersion: string | null };
export interface Commit {
  hash: string;
  date: string; // ISO 8601
  subject: string;
}
// 저장소가 아니거나 git이 없으면 Git 기준을 끈다 (DESIGN 26.4)
export type GitLog = { status: "ok"; commits: Commit[] } | { status: "notRepo" } | { status: "noGit" };

export const api = {
  restoreWorkspace: () => invoke<Workspace | null>("restore_workspace"),
  pickWorkspace: () => invoke<Workspace | null>("pick_workspace"),
  listDocs: (maxDepth: number) => invoke<Listing>("list_docs", { maxDepth }),
  createFolder: (path: string) => invoke<void>("create_folder", { path }),
  folderContents: (path: string) => invoke<FolderContents>("folder_contents", { path }),
  moveDoc: (from: string, to: string) => invoke<void>("move_doc", { from, to }),
  trash: (path: string) => invoke<void>("trash", { path }),
  readDoc: (path: string) => invoke<DocSnapshot | null>("read_doc", { path }),
  /** root를 주면 지금 작업 폴더가 그것일 때만 저장한다. replacing: 다른 프로그램이 쓴 내용을 덮으므로 이전 버전에 꼭 남긴다. */
  saveDoc: (path: string, text: string, baseVersion: string | null, root?: string, replacing?: boolean) =>
    invoke<SaveResult>("save_doc", { path, text, baseVersion, root, replacing }),
  saveDraft: (path: string, text: string) => invoke<void>("save_draft", { path, text }),
  readDraft: (path: string) => invoke<Draft | null>("read_draft", { path }),
  clearDraft: (path: string) => invoke<void>("clear_draft", { path }),
  listDrafts: () => invoke<string[]>("list_drafts"),
  listVersions: (path: string) => invoke<Version[]>("list_versions", { path }),
  readVersion: (path: string, at: number) => invoke<string>("read_version", { path, at }),
  restoreVersion: (path: string, at: number) => invoke<void>("restore_version", { path, at }),
  keepVersion: (path: string, text: string, layout: string | null) => invoke<void>("keep_version", { path, text, layout }),
  /** 문서 하나의 이전 버전을 모두 지운다. path가 없으면 모든 작업 폴더의 것을 지운다. */
  clearVersions: (path?: string) => invoke<void>("clear_versions", { path }),
  importSqlFile: async (): Promise<ImportedFile | null> => {
    const file = await invoke<{ name: string; bytes: number[] } | null>("import_sql_file");
    return file && { name: file.name, text: decodeSql(new Uint8Array(file.bytes)) };
  },
  gitLog: (path: string) => invoke<GitLog>("git_log", { path }),
  gitFile: (commit: string, path: string) => invoke<string>("git_file", { commit, path }),
  // 큰 PNG도 JSON 숫자 배열이 되지 않게 raw 본문으로 보낸다(DESIGN 6.1). 헤더 값은 ASCII만 되므로 이름을 인코딩한다.
  exportFile: (bytes: Uint8Array, name: string) =>
    invoke<string | null>("export_file", bytes, { headers: { "x-name": encodeURIComponent(name) } }),
  openDownloadPage: () => invoke<void>("open_download_page"),
  mcpServerPath: () => invoke<string>("mcp_server_path"),
  openFeedbackPage: () => invoke<void>("open_feedback_page"),
  openLicenses: () => invoke<void>("open_licenses"),
  openLog: () => invoke<void>("open_log"),
  /** 관리자가 환경 변수로 새 버전 확인을 껐는지 */
  updateCheckDisabled: () => invoke<boolean>("update_check_disabled"),
  lastRunCrashed: () => invoke<boolean>("last_run_crashed"),
  /** 앱, 운영체제, 웹뷰의 버전 */
  versions: () => invoke<string>("versions"),
  logError: (message: string) => invoke<void>("log_error", { message }),
  quit: () => invoke<void>("quit"),
  cancelQuit: () => invoke<void>("cancel_quit"),
};
