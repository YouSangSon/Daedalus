// 사이드바 파일 관리의 순수한 부분: 폴더 트리, 이름 검사, 경로 계산, 영향받는 탭 (DESIGN 26.1).
import type { DocEntry, DocKind, Listing } from "../api";

const DOC_EXTS = [".dbml", ".excalidraw", ".drawio"];

export interface FolderNode {
  path: string; // 작업 폴더 기준. 맨 위는 ""
  name: string;
  folders: FolderNode[];
  docs: DocEntry[];
}

export const baseName = (path: string) => path.slice(path.lastIndexOf("/") + 1);
export const folderOf = (path: string) => path.slice(0, Math.max(path.lastIndexOf("/"), 0));
export const joinPath = (folder: string, name: string) => (folder ? `${folder}/${name}` : name);

/** "orders.dbml" → ["orders", ".dbml"] */
export function splitExt(name: string): [string, string] {
  const ext = DOC_EXTS.find((e) => name.endsWith(e)) ?? "";
  return [name.slice(0, name.length - ext.length), ext];
}

export const kindOf = (path: string): DocKind => (path.endsWith(".dbml") ? "erd" : path.endsWith(".drawio") ? "drawio" : "board");

/** 폴더의 윗폴더들과 자신. "a/b" → ["a", "a/b"] */
export const withParents = (folder: string) => folder.split("/").flatMap((_, i, parts) => (folder ? [parts.slice(0, i + 1).join("/")] : []));

/** 문서 찾기. macOS는 한글 이름을 자모로 풀어 둘 수 있어 같은 꼴로 맞춰 견준다. */
const plain = (s: string) => s.normalize("NFC").toLowerCase();
export const matches = (path: string, query: string) => plain(path).includes(plain(query.trim()));

export const renamedPath = (path: string, stem: string) => joinPath(folderOf(path), stem + splitExt(baseName(path))[1]);
export const movedPath = (path: string, folder: string) => joinPath(folder, baseName(path));

/** 새 이름(확장자 제외)의 문제. 없으면 null. */
export function nameProblem(name: string): string | null {
  if (name === "") return "이름을 입력해 주세요";
  if (name.includes("/")) return "이름에 /를 쓸 수 없습니다";
  if (name.startsWith(".")) return "이름은 점(.)으로 시작할 수 없습니다";
  return null;
}

/** 옮기거나 지우면 영향받는 탭. 폴더면 그 아래의 탭 전부다. */
export const affectedTabs = (tabs: string[], path: string, isFolder: boolean) =>
  tabs.filter((tab) => (isFolder ? tab.startsWith(`${path}/`) : tab === path));

export function buildTree({ docs, folders }: Listing): FolderNode {
  const root: FolderNode = { path: "", name: "", folders: [], docs: [] };
  const nodes = new Map([["", root]]);
  const nodeOf = (path: string): FolderNode => {
    let node = nodes.get(path);
    if (!node) {
      node = { path, name: baseName(path), folders: [], docs: [] };
      nodes.set(path, node);
      nodeOf(folderOf(path)).folders.push(node);
    }
    return node;
  };
  [...folders].sort().forEach(nodeOf);
  for (const doc of docs) nodeOf(folderOf(doc.path)).docs.push(doc);
  return root;
}

export const allFolders = (node: FolderNode): string[] => [node.path, ...node.folders.flatMap(allFolders)];
export const allDocs = (node: FolderNode): DocEntry[] => [...node.docs, ...node.folders.flatMap(allDocs)];

export type SidebarRow =
  | { type: "folder"; path: string; label: string; depth: number; open: boolean; count: number }
  | { type: "doc"; doc: DocEntry; depth: number };

/** 사이드바에 보일 줄. 하위 폴더가 하나뿐인 폴더는 그 하위 폴더와 한 줄로 묶고, 줄은 맨 안쪽 폴더를 가리킨다. */
export function sidebarRows(node: FolderNode, open: ReadonlySet<string>, depth = 0): SidebarRow[] {
  return [
    ...node.folders.flatMap((folder): SidebarRow[] => {
      let inner = folder;
      let label = folder.name;
      while (inner.docs.length === 0 && inner.folders.length === 1) {
        inner = inner.folders[0];
        label += `/${inner.name}`;
      }
      const isOpen = open.has(inner.path);
      const row = { type: "folder" as const, path: inner.path, label, depth, open: isOpen, count: allDocs(inner).length };
      return isOpen ? [row, ...sidebarRows(inner, open, depth + 1)] : [row];
    }),
    ...node.docs.map((doc) => ({ type: "doc" as const, doc, depth })),
  ];
}
