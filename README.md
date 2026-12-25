# Daedalus

인터넷 없이 내 컴퓨터에서 쓰는 1인용 앱입니다. 새 버전이 있는지만 하루에 한 번 GitHub에 묻고, 인터넷이 없으면 그냥 넘어갑니다. DBML로 ERD를 그리고, Excalidraw 화이트보드와 draw.io 그림을 편집합니다. 모든 내용은 고른 작업 폴더에 일반 파일로 저장합니다. 설계와 결과는 [DESIGN.md](DESIGN.md)에, 버전마다 바뀐 점은 [CHANGELOG.md](CHANGELOG.md)에 있습니다.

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

Mac은 ⌘, Windows는 Ctrl을 씁니다. 앱에서는 왼쪽 위 폴더 이름을 눌러 "단축키 보기"로 볼 수 있습니다. 같은 메뉴에서 화면 밝기(컴퓨터 설정대로, 밝게, 어둡게)와 크기도 고릅니다.

새 버전은 앱이 하루에 한 번 확인해 알립니다. 같은 메뉴에서 바로 확인하거나 확인하지 않게 끌 수 있습니다. 불편한 점은 "의견 보내기"로 남깁니다. GitHub 계정이 필요하고, 올린 글은 공개됩니다.

| 동작 | Mac | Windows |
| --- | --- | --- |
| 새로 만들기 / 문서 찾기 | ⌘N / ⌘P | Ctrl+N / Ctrl+P |
| 지금 저장 / 탭 닫기 | ⌘S / ⌘W | Ctrl+S / Ctrl+W |
| 다음 탭 / 이전 탭 | ⌃Tab / ⌃⇧Tab | Ctrl+Tab / Ctrl+Shift+Tab |
| 평면도 / 순서대로 / 마지막 탭 | ⌘1 / ⌘2~⌘8 / ⌘9 | Ctrl+1 / Ctrl+2~8 / Ctrl+9 |
| 왼쪽 목록 접기와 펼치기 | ⌘\ | Ctrl+\ |
| 화면 확대 / 축소 / 원래 크기 | ⌘+ / ⌘- / ⌘0 | Ctrl++ / Ctrl+- / Ctrl+0 |
| 목록에서 이름 바꾸기 / 휴지통 | F2 / ⌘⌫ | F2 / Delete |

## 실수로 지운 내용 되돌리기

문서는 0.5초 뒤에 저절로 저장되므로, 저장하기 전 내용을 따로 남겨 둡니다. 왼쪽 목록에서 문서를 오른쪽 클릭해 "이전 버전"을 고르면 지금 내용과 비교하고, 그때의 내용으로 되돌리거나 사본으로 열 수 있습니다. 코딩 에이전트나 다른 프로그램이 고친 것도, 앱에서 보고 있던 문서라면 되돌릴 수 있습니다.

30일 동안 이 컴퓨터에만 두고, 문서 하나에 100MB를 넘기지 않습니다. 최근 한 시간은 자세히, 오래된 것은 드문드문 남습니다. 내용이 크게 줄기 직전의 것은 30일 동안 모두 남습니다.

문서를 지워도 이전 버전은 30일까지 남고, 같은 자리에 같은 이름으로 문서를 다시 만들면 그 버전이 보입니다. 비밀이 들어간 내용을 바로 없애야 하면 "이전 버전" 창의 "모두 지우기"를 누르거나, 작업 폴더 메뉴의 "이전 버전 모두 지우기"로 모든 작업 폴더의 것을 지웁니다. 저장되는 자리는 아래와 같습니다. 문서의 전체 경로로 구분하므로, 앱 밖에서 폴더를 옮기거나 이름을 바꾸면 이어지지 않습니다.

- Mac: `~/Library/Application Support/com.daedalus.desktop/history`
- Windows: `%LOCALAPPDATA%\com.daedalus.desktop\history`

## Windows에 설치하기

1. [Releases](https://github.com/YouSangSon/Daedalus/releases/latest)에서 `Daedalus_…_x64-setup.exe`를 받습니다.
2. 서명하지 않은 파일이므로 실행하기 전에 받은 파일이 맞는지 봅니다. 받은 폴더의 PowerShell에서 아래를 실행해 나온 값이 릴리스 페이지에 적힌 SHA-256과 같아야 합니다. 대문자와 소문자는 가리지 않습니다.

   ```powershell
   Get-FileHash .\Daedalus_*_x64-setup.exe
   ```

3. 파일을 실행합니다. Windows가 "PC 보호" 창을 띄우면 "추가 정보"를 누르고 "실행"을 누릅니다. 서명이 없어 회사 보안 정책이 막을 수 있습니다. 그때는 담당자에게 [회사에서 배포하기](#회사에서-배포하기)를 보여 주세요.

새 버전이 나오면 앱 위쪽에 알림이 뜹니다. 같은 방법으로 받아 실행하면 업데이트됩니다.

[GitHub CLI](https://cli.github.com)에 로그인해 두었으면 이 저장소의 Actions가 만든 파일인지도 확인할 수 있습니다. 해시와 달리, 누가 릴리스 페이지의 파일과 해시를 함께 바꿔도 드러납니다. 0.1.6 다음 버전부터 됩니다.

```powershell
gh attestation verify .\Daedalus_<버전>_x64-setup.exe -R YouSangSon/Daedalus --signer-workflow YouSangSon/Daedalus/.github/workflows/windows.yml
```

## 문제가 생기면

왼쪽 위 폴더 이름을 눌러 "오류 기록 열기"로 기록을 보고, "의견 보내기"로 알려 주세요. 같은 메뉴의 "진단 정보"를 함께 붙이면 원인을 찾기 쉽습니다. 버전과 문서 수만 들어 있고 이름은 없습니다. 기록은 이 컴퓨터에만 남고 저절로 보내지지 않습니다. 저장소가 공개라, 기록을 붙여 넣기 전에 문서 이름이나 내용이 들어 있는지 확인해 주세요. 앱에 든 오픈소스의 라이선스는 같은 메뉴의 "오픈소스 라이선스"에 있습니다.

보안 문제는 공개되는 의견 대신 [SECURITY.md](SECURITY.md)에 적힌 방법으로 알려 주세요.

## 회사에서 배포하기

여러 PC에 설치하거나 보안 검토를 하는 분을 위한 안내입니다. Windows 10과 11의 x64에서 쓰고, WebView2 런타임 123 이상이 필요합니다.

### 설치, 업데이트, 제거

| 하는 일 | 값 |
| --- | --- |
| 설치, 업데이트 | `Daedalus_<버전>_x64-setup.exe /S` |
| 이전 버전으로 되돌리기 | 쓰던 버전의 설치 파일을 같은 방법으로 실행합니다. 지난 파일은 [Releases](https://github.com/YouSangSon/Daedalus/releases)에 있습니다 |
| 제거 | `powershell -Command "Start-Process $env:LOCALAPPDATA\Daedalus\uninstall.exe /S -Wait"` |
| 설치됐는지 보기 | `HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\Daedalus`의 `DisplayVersion`이 설치한 버전과 같은지 |
| 설치의 종료 코드 | 0 성공, 1 사용자가 취소, 2 중단. 제거는 종료 코드로 알 수 없으니 위의 키가 없어졌는지 봅니다 |
| 설치 위치 | `%LOCALAPPDATA%\Daedalus` |

- **쓰는 사람의 계정으로 실행합니다.** 사용자마다 깔리고 관리자 권한이 필요 없습니다. SYSTEM으로 실행하면 그 계정에 깔려 쓰는 사람에게 보이지 않습니다. Intune에서는 설치 동작(Install behavior)을 User로 둡니다.
- 켜져 있는 앱은 닫고 설치합니다. 관리자 권한으로 켠 앱은 닫지 못해 중단됩니다.
- 설치, 되돌리기, 제거는 작업 폴더의 문서를 건드리지 않습니다. 되돌릴 때 달라지는 점은 [CHANGELOG.md](CHANGELOG.md)의 "되돌리기"에 적습니다.
- 앱은 스스로 업데이트하지 않습니다. 새 버전 확인을 끄면(아래) 배포한 버전에 머뭅니다.
- 설치 파일과 앱에 서명이 없습니다. SmartScreen, Smart App Control, AppLocker 같은 정책이 막을 수 있습니다. AppLocker의 기본 규칙은 사용자 폴더의 실행 파일을 허용하지 않습니다. 게시자로는 허용할 수 없으니 해시로 허용하고, 버전마다 새로 등록합니다.
- 0.1.6 다음 버전부터 릴리스마다 `SHA256SUMS`, 구성 요소 목록 `sbom.cdx.json`(CycloneDX), 출처 증명 `….sigstore.json`을 함께 올립니다.

### WebView2가 없는 PC

Windows 11과 대부분의 Windows 10에는 WebView2 런타임이 있습니다. 없으면 설치 파일이 Microsoft에서 받아 깝니다. 인터넷이 안 되는 PC라면 이때 종료 코드 2로 끝나고 앱도 깔리지 않습니다. Microsoft의 [Evergreen Standalone Installer](https://developer.microsoft.com/microsoft-edge/webview2#download-the-webview2-runtime)(x64)를 받아 옮긴 뒤 먼저 설치합니다. 관리자 권한으로 실행하면 모든 사용자에게 깔립니다.

```powershell
.\MicrosoftEdgeWebView2RuntimeInstallerX64.exe /silent /install
```

이 순서는 Microsoft 문서와 설치 스크립트로 확인했고, 인터넷이 끊긴 PC에서는 아직 돌려 보지 못했습니다.

### 연결하는 곳

Daedalus는 사용 기록이나 문서를 수집하지 않습니다. 앱 화면이 연결할 수 있는 주소는 아래 첫 줄 하나로 막아 두었습니다(CSP). 앱과 MCP 서버는 포트를 열지 않고, 프록시는 Windows 설정을 따릅니다.

| 연결하는 곳 | 언제, 왜 | 보내는 것 | 끄는 방법 |
| --- | --- | --- | --- |
| `api.github.com` 443 | 하루에 한 번, "업데이트 확인"을 누를 때. 최신 버전 번호를 읽습니다 | 없음. GitHub에는 IP 주소와 브라우저 정보(User-Agent)가 보입니다 | 왼쪽 위 폴더 메뉴에서 끄거나, 환경 변수 `DAEDALUS_DISABLE_UPDATE_CHECK=1`을 둡니다 |
| `github.com` 443 | "받기"나 "의견 보내기"를 누를 때 기본 브라우저로 엽니다 | "의견 보내기"는 앱 버전과 운영체제 이름을 주소에 넣습니다 | 누르지 않으면 연결하지 않습니다 |
| Microsoft(WebView2 런타임) | 런타임이 스스로 [진단 데이터와 오류 덤프](https://learn.microsoft.com/microsoft-edge/webview2/concepts/data-privacy)를 보내고 [업데이트](https://learn.microsoft.com/deployedge/microsoft-edge-security-endpoints)를 받습니다 | Microsoft 문서를 따릅니다. 오류 덤프에는 그때의 메모리 일부가 들어갑니다 | 선택 진단 데이터는 Windows 설정의 "진단 및 피드백"에서, 업데이트는 [Edge 업데이트 정책](https://learn.microsoft.com/microsoft-edge/webview2/concepts/enterprise)으로 끕니다. 필수 데이터와 오류 덤프는 지금 앱에서 끌 수 없습니다 |

### 작업 폴더 밖에 저장하는 것

| 무엇 | Windows | 얼마나 두나 |
| --- | --- | --- |
| 설정(마지막에 연 작업 폴더의 경로) | `%APPDATA%\com.daedalus.desktop\settings.json` | 지울 때까지 |
| 이전 버전(문서 내용) | `%LOCALAPPDATA%\com.daedalus.desktop\history` | 30일, 문서마다 100MB까지 |
| 복구본(저장하지 못한 문서 내용) | `%LOCALAPPDATA%\com.daedalus.desktop\recovery` | 저장하거나 디스크의 내용을 고를 때까지 |
| 오류 기록(오류 문구, 문서 이름) | `%LOCALAPPDATA%\com.daedalus.desktop\logs` | 1MB가 넘으면 새로 쓰고 바로 앞의 것 하나만 |
| 화면 상태(열어 둔 탭, 최근 문서 이름, 화이트보드 라이브러리)와 웹뷰 캐시 | `%LOCALAPPDATA%\com.daedalus.desktop\EBWebView` | 지울 때까지 |

Mac에서는 `~/Library/Application Support/com.daedalus.desktop`(설정, 이전 버전, 복구본), `~/Library/Logs/com.daedalus.desktop`, `~/Library/WebKit/com.daedalus.desktop`, `~/Library/Caches/com.daedalus.desktop`에 있습니다.

제거해도 이 파일들은 남습니다. 앱을 끄고 폴더를 지우거나, 제거할 때 아래처럼 함께 지웁니다. 복구본에는 아직 저장하지 못한 내용이 있을 수 있습니다.

```
powershell -Command "Start-Process $env:LOCALAPPDATA\Daedalus\uninstall.exe '/S /DELETEAPPDATA' -Wait"
```

## Windows에서 빌드하기

GitHub의 Actions 탭에서 `windows`를 실행하면 테스트를 돌리고 설치 파일을 만듭니다. 만든 파일은 실행 결과의 `installer`에 있습니다. 버전 태그(`v0.1.7`)를 push하면 같은 일을 한 뒤 릴리스 초안까지 만듭니다. 아래는 Windows PC에서 직접 만드는 방법입니다.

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
