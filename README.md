# Daedalus

인터넷 없이 내 컴퓨터에서 쓰는 1인용 앱입니다. 켤 때 새 버전이 있는지만 GitHub에 묻고, 인터넷이 없으면 그냥 넘어갑니다. DBML로 ERD를 그리고, Excalidraw 화이트보드와 draw.io 그림을 편집합니다. 모든 내용은 고른 작업 폴더에 일반 파일로 저장합니다. 설계와 결과는 [DESIGN.md](DESIGN.md)에 있습니다.

```bash
pnpm install                                   # 처음 한 번
pnpm tauri dev                                 # 개발 실행
pnpm test                                      # 프런트엔드 테스트
cargo test --manifest-path src-tauri/Cargo.toml # Rust 테스트
pnpm tauri build --bundles app                 # 배포 빌드
```

첫 실행이나 빌드 때 draw.io 편집기를 받으므로 그때만 네트워크가 필요합니다.
설치는 앱을 끈 뒤 `src-tauri/target/release/bundle/macos/Daedalus.app`을 `/Applications`로 복사합니다.

## 단축키

Mac은 ⌘, Windows는 Ctrl을 씁니다. 앱에서는 왼쪽 위 폴더 이름을 눌러 "단축키 보기"로 볼 수 있습니다. 같은 메뉴에서 화면 밝기(컴퓨터 설정대로, 밝게, 어둡게)도 고릅니다.

새 버전은 앱이 켤 때와 한 시간마다 확인해 알립니다. 같은 메뉴의 "업데이트 확인"으로 바로 확인할 수 있습니다. 불편한 점은 "의견 보내기"로 남깁니다. GitHub 계정이 필요하고, 올린 글은 공개됩니다.

| 동작 | Mac | Windows |
| --- | --- | --- |
| 새로 만들기 / 문서 찾기 | ⌘N / ⌘P | Ctrl+N / Ctrl+P |
| 지금 저장 / 탭 닫기 | ⌘S / ⌘W | Ctrl+S / Ctrl+W |
| 다음 탭 / 이전 탭 | ⌃Tab / ⌃⇧Tab | Ctrl+Tab / Ctrl+Shift+Tab |
| 평면도 / 순서대로 / 마지막 탭 | ⌘1 / ⌘2~⌘8 / ⌘9 | Ctrl+1 / Ctrl+2~8 / Ctrl+9 |
| 왼쪽 목록 접기와 펼치기 | ⌘\ | Ctrl+\ |
| 목록에서 이름 바꾸기 / 휴지통 | F2 / ⌘⌫ | F2 / Delete |

## 실수로 지운 내용 되돌리기

문서는 0.5초 뒤에 저절로 저장되므로, 저장하기 전 내용을 따로 남겨 둡니다. 왼쪽 목록에서 문서를 오른쪽 클릭해 "이전 버전"을 고르면 지금 내용과 비교하고, 그때의 내용으로 되돌리거나 사본으로 열 수 있습니다. 코딩 에이전트나 다른 프로그램이 고친 것도, 앱에서 보고 있던 문서라면 되돌릴 수 있습니다.

30일 동안 이 컴퓨터에만 두고, 문서 하나에 100MB를 넘기지 않습니다. 최근 한 시간은 자세히, 오래된 것은 드문드문 남습니다. 내용이 크게 줄기 직전의 것은 30일 동안 모두 남습니다.

문서를 지워도 이전 버전은 30일까지 남고, 같은 자리에 같은 이름으로 문서를 다시 만들면 그 버전이 보입니다. 비밀이 들어간 내용을 바로 없애야 하면 "이전 버전" 창의 "모두 지우기"를 누르거나, 작업 폴더 메뉴의 "이전 버전 모두 지우기"로 모든 작업 폴더의 것을 지웁니다. 저장되는 자리는 아래와 같습니다. 문서의 전체 경로로 구분하므로, 앱 밖에서 폴더를 옮기거나 이름을 바꾸면 이어지지 않습니다.

- Mac: `~/Library/Application Support/com.daedalus.desktop/history`
- Windows: `%APPDATA%\com.daedalus.desktop\history`

## Windows에 설치하기

[Releases](https://github.com/YouSangSon/Daedalus/releases/latest)에서 `Daedalus_…_x64-setup.exe`를 받아 실행합니다. 서명하지 않은 파일이라 Windows가 "PC 보호" 창을 띄우면 "추가 정보"를 누르고 "실행"을 누릅니다. 새 버전이 나오면 앱 위쪽에 알림이 뜹니다.

## 문제가 생기면

왼쪽 위 폴더 이름을 눌러 "오류 기록 열기"로 기록을 보고, "의견 보내기"로 알려 주세요. 기록은 이 컴퓨터에만 남고 저절로 보내지지 않습니다. 저장소가 공개라, 기록을 붙여 넣기 전에 문서 이름이나 내용이 들어 있는지 확인해 주세요. 앱에 든 오픈소스의 라이선스는 같은 메뉴의 "오픈소스 라이선스"에 있습니다.

## Windows에서 빌드하기

GitHub의 Actions 탭에서 `windows`를 실행하면 테스트를 돌리고 설치 파일을 만듭니다. 만든 파일은 실행 결과의 `installer`에 있습니다. 아래는 Windows PC에서 직접 만드는 방법입니다.

GitHub의 Windows Server에서 테스트, 빌드, 설치, 첫 화면까지 확인했습니다. 사람이 쓰는 Windows PC에서 남은 확인은 [DESIGN.md 32.1](DESIGN.md#321-windows-지원)에 있습니다.

Node 22.18 이상, pnpm, Rust(MSVC), Visual Studio Build Tools의 "C++를 사용한 데스크톱 개발", Git for Windows가 필요합니다. `sh`를 쓰므로 Git Bash에서 실행합니다.

```bash
pnpm install
cargo test --manifest-path src-tauri/Cargo.toml
pnpm test
pnpm tauri build --bundles nsis                # src-tauri/target/release/bundle/nsis에 설치 파일이 생긴다
```

## 코딩 에이전트에서 쓰기 (MCP)

설치한 앱에는 코딩 에이전트가 문서를 읽고 고치고 SQL을 만들게 해 주는 MCP 서버가 들어 있습니다. 왼쪽 위 폴더 이름을 눌러 "코딩 에이전트 연결"을 고르고, 나온 명령을 터미널에서 한 번 실행하면 연결됩니다. Node 22 이상이 필요하고, 앱이 꺼져 있어도 됩니다.

저장소의 소스로 바로 실행할 수도 있습니다. Node 22.18 이상과 `pnpm install`이 필요합니다.

```bash
claude mcp add --scope user daedalus -- node /절대/경로/Daedalus/mcp/server.mjs
```

에이전트를 실행한 폴더가 작업 폴더입니다. 다른 폴더를 쓰려면 명령 끝에 그 경로를 적습니다. 도구 목록과 저장 규칙은 [DESIGN.md 32.2](DESIGN.md#322-mcp-서버)에 있습니다.
