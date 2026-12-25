# 기업이 믿고 쓰기 위한 기준

이 문서는 Daedalus를 회사에서 써도 되는지 판단할 때 볼 기준과 지금 상태를 적습니다. 기준은 공개 표준(OWASP, OpenSSF, NIST, CISA, W3C와 ETSI, Google SRE)과 같은 분야의 제품(draw.io Desktop, VS Code, Obsidian, DataGrip, Atlas, Flyway)에서 골랐습니다. 골라 온 까닭과 고친 방법은 [DESIGN.md 43절](../DESIGN.md)에 있습니다.

2026-12-25에 적었습니다. 0.1.6 다음에 고친 것을 기준으로 하며, 아직 릴리스하지 않았습니다.

| 상태 | 뜻 |
| --- | --- |
| 통과 | 통과 조건을 모두 실행해서 확인했다 |
| 일부 | 일부만 되거나, 되지만 확인하지 못한 환경이 있다. 무엇이 빠졌는지 증거 칸에 적는다 |
| 미달 | 조건을 채우지 못한다 |
| 확인 못 함 | 되는지 안 되는지 모른다 |
| 사용자 결정 | 돈, 계정, 권리가 걸려 저장소 주인이 정한다 |

## 한눈에 보기

| 분야 | 통과 | 일부 | 미달 | 확인 못 함 | 사용자 결정 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 보안 | 7 | 4 | 0 | 0 | 2 |
| 장애 복구 | 2 | 3 | 0 | 1 | 0 |
| 데이터 보존 | 4 | 6 | 0 | 0 | 0 |
| 성능 | 0 | 1 | 0 | 4 | 0 |
| 운영 | 2 | 5 | 0 | 0 | 1 |
| 업그레이드 | 3 | 1 | 0 | 0 | 0 |
| 사용성 | 3 | 5 | 1 | 0 | 0 |
| **모두** | **21** | **25** | **1** | **5** | **3** |

## 1. 보안

| 기준 | 통과 조건 | 상태 | 증거와 빠진 것 | 출처 |
| --- | --- | --- | --- | --- |
| draw.io 화면의 격리 | draw.io 화면 안의 스크립트가 앱의 명령(문서 읽기, 저장, 휴지통)을 부르지 못한다. 같은 출처에 `allow-scripts allow-same-origin`을 함께 준 것은 격리로 치지 않는다. | 통과 | 앱과 다른 출처에서 띄운다([DESIGN 43.3](../DESIGN.md)). `isolation.test.ts`, Mac의 실제 앱에서 서로 닿지 않는 것을 확인. Windows 실제 PC는 확인 못 함. | [Tauri GHSA-57fm-592m-34r7](https://github.com/tauri-apps/tauri/security/advisories/GHSA-57fm-592m-34r7)<br>[같은 구조로 뚫린 사례 CVE-2026-82642](https://research.jfrog.com/vulnerabilities/readest-is-vulnerable-to-arbitrary-code-execution-via-unsanitized-iframe-srcdoc-in-the-epub-sanitizer-cve-2026-82642/) |
| 만든 SQL에 숨은 문이 섞이지 않음 | 타입, 기본값, CHECK, 인덱스 식에 문을 끝내거나 주석을 여는 글자가 있으면 SQL을 만들지 않고 위치를 알린다. 경고 없이 실행되는 추가 문은 0건이다. | 일부 | `src/erd/migrate/fragments.ts`와 시험. 분석기에 무작위 입력 18,144개를 넣어 빠져나간 것 0건. PostgreSQL 16과 MariaDB 10.5에서 실행해 확인. MySQL 8.4·SQL Server·Oracle의 실제 서버는 확인 못 함([DESIGN 43.1](../DESIGN.md)). | [OWASP ASVS 5.0 V1 1.1.2·1.2.4·1.3.3](https://raw.githubusercontent.com/OWASP/ASVS/v5.0.0/5.0/en/0x10-V1-Encoding-and-Sanitization.md) |
| 남에게 받은 문서를 열어도 안전함 | 공격 표본을 열고 고르고 내보내도 스크립트 실행 0건, 밖으로 나간 요청 0건, 10초 넘는 멈춤 0건이다. | 일부 | draw.io 라벨 28가지와 링크 9가지, 보드와 DBML 표본에서 스크립트와 요청 0건. 부분 테이블을 지나치게 펼치는 DBML은 상한에서 거절한다. 합친 뒤의 실제 앱에서 표본 전체를 다시 열어 보지는 않았다. | [draw.io GHSA-fqhg-287p-c6vf](https://github.com/jgraph/drawio/security/advisories/GHSA-fqhg-287p-c6vf) |
| 저장소의 Git 설정이 명령을 실행하지 못함 | 앱과 MCP의 모든 git 호출이 `core.fsmonitor`, `core.hooksPath`, `safe.bareRepository`를 고정하고 물려받은 `GIT_*` 변수를 버린다. 거부된 저장소는 이유를 알린다. | 통과 | 명령을 심은 설정으로 불러 실행된 것 0건. `git.rs`와 `mcp/server.test.mjs`의 시험. 거절된 저장소는 이유를 알린다. | [Git gitsecurityboundary](https://git-scm.com/docs/gitsecurityboundary) |
| CSP가 마지막 방어선 | `object-src`, `base-uri`, `form-action`을 막고 `frame-src`를 따로 적는다. 스크립트에 `unsafe-inline`, `unsafe-eval`, `data:`, `blob:`이 없고, 밖으로 연결하는 주소는 하나다. | 통과 | `isolation.test.ts`가 지시어와 주소를 하나씩 맞춰 본다. | [OWASP ASVS 5.0 V3 3.4.3](https://raw.githubusercontent.com/OWASP/ASVS/v5.0.0/5.0/en/0x12-V3-Web-Frontend-Security.md) |
| 크기와 시간의 상한 | 앱과 MCP가 상한을 넘는 문서를 메모리에 읽지 않고 크기와 상한을 알린다. git은 10초 안에 끝나지 않으면 끊는다. | 통과 | 문서는 앱 200MB, MCP 50MB, 옛 커밋의 파일은 10MB. git은 10초. `cargo test`, `mcp/server.test.mjs`. | [OWASP ASVS 5.0 V5 5.1.1·5.2.1](https://raw.githubusercontent.com/OWASP/ASVS/v5.0.0/5.0/en/0x14-V5-File-Handling.md) |
| MCP 서버가 작업 폴더 밖으로 나가지 않음 | 홈이나 드라이브 전체를 작업 폴더로 열지 않는다. `..`, 절대 경로, 링크, 숨김 폴더, 다른 확장자를 거절하고, 있던 파일은 `base_version` 없이 덮지 않는다. | 통과 | `mcp/server.test.mjs`. 홈과 드라이브 전체는 시작할 때 거절한다. | [MCP Local Server Security](https://modelcontextprotocol.io/docs/2026-07-28/tutorials/security/local-server-security.md) |
| 릴리스 작업의 권한과 외부 코드 | 워크플로의 기본 권한은 읽기뿐이고, 모든 액션을 커밋 SHA로 고정하며, `run` 안에 바깥 값을 바로 넣지 않는다. 고정한 것이 낡으면 알린다. | 통과 | `.github/workflows`, `.github/dependabot.yml`. | [GitHub Actions Secure use](https://docs.github.com/en/actions/reference/security/secure-use) |
| 알려진 취약점을 자동으로 찾고 기한 안에 고침 | push와 PR, 매주 npm과 Rust 의존성, draw.io를 취약점 자료와 대조한다. 보통 등급 이상이면 실패한다. 등급별 수정 기한을 적는다. | 통과 | `scripts/vulnerabilities.mjs`와 시험, `check.yml`, 기한은 [SECURITY.md](../SECURITY.md). | [NIST SP 800-218 SSDF v1.1](https://nvlpubs.nist.gov/nistpubs/SpecialPublications/NIST.SP.800-218.pdf)<br>[OWASP ASVS 5.0 V15 15.1.1·15.2.1](https://raw.githubusercontent.com/OWASP/ASVS/v5.0.0/5.0/en/0x24-V15-Secure-Coding-and-Architecture.md) |
| 설치 파일의 출처를 누구나 확인함 | 릴리스마다 SHA-256, 구성 요소 목록(SBOM), 빌드 출처 증명이 있고 `gh attestation verify`가 통과한다. | 일부 | 릴리스 작업에 넣었다. 새 릴리스를 아직 내지 않아 `gh attestation verify`는 해 보지 못했다. 0.1.6까지는 해시도 증명도 없다. | [OpenSSF OSPS Baseline v2026.08.28](https://baseline.openssf.org/versions/2026-08-28)<br>[CISA SBOM 최소 요소 v2.1](https://www.ic3.gov/CSA/2026/260729.pdf) |
| 비공개 신고 창구 | SECURITY.md에 지원하는 버전, 비공개로 알리는 방법, 14일 안의 첫 답, 고친 뒤 알리는 방법이 있다. GitHub의 비공개 신고가 켜져 있다. | 일부 | [SECURITY.md](../SECURITY.md). 신고 단추를 켜는 것은 저장소 설정이라 사용자가 정한다. | [OpenSSF OSPS Baseline v2026.08.28](https://baseline.openssf.org/versions/2026-08-28)<br>[CISA Product Security Bad Practices](https://cisa.gov/resources-tools/resources/product-security-bad-practices) |
| 코드 서명 | 설치 파일, 실행 파일, 제거 프로그램이 같은 게시자 이름으로 서명되고 타임스탬프가 있다. | 사용자 결정 | 인증서를 사야 한다. 그전까지는 README의 해시 확인으로 대신한다. | [SmartScreen reputation](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/smartscreen-reputation)<br>[Tauri Windows Code Signing](https://v2.tauri.app/distribute/sign/windows/) |
| `main`과 공개한 릴리스를 바꿀 수 없음 | `main`은 강제 push와 삭제가 막히고 CI를 통과한 것만 들어간다. 공개한 릴리스의 태그와 파일은 바꿀 수 없다. | 사용자 결정 | 저장소 설정이라 사용자가 정한다. | [OpenSSF OSPS Baseline v2026.08.28](https://baseline.openssf.org/versions/2026-08-28) |

## 2. 장애 복구

| 기준 | 통과 조건 | 상태 | 증거와 빠진 것 | 출처 |
| --- | --- | --- | --- | --- |
| 이전 버전에서 실제로 되돌아감 | 네 형식 모두 저장, 훼손, 되돌리기, 바이트 비교를 자동 시험이 돌린다. ERD는 글과 위치가 함께 돌아가고, 한쪽이 실패하면 둘 다 그대로다. 되돌린 것도 다시 무를 수 있다. | 일부 | `cargo test`의 `history::tests`와 화면 시험이 통과. Windows CI에서는 아직 돌리지 않았다([DESIGN 42](../DESIGN.md)). | [Google SRE 26장](https://sre.google/sre-book/data-integrity/) |
| 네트워크 볼륨에서도 저장됨 | 디스크까지 내려 쓰는 명령을 모르는 볼륨(SMB, WebDAV)에서는 다른 방법으로 저장을 끝낸다. 공간 부족과 입출력 오류는 저장 실패로 두고 원본을 지킨다. | 일부 | 디스크까지 쓰는 명령을 모르는 볼륨에서는 `fsync`로 대신한다. 공간 부족과 빠진 디스크는 이미지 디스크로 시험했다. 실제 SMB 서버에서는 확인 못 함. | [golang/go #64215](https://github.com/golang/go/issues/64215) |
| 저장에 실패해도 원본과 입력이 남음 | 공간 부족, 권한 없음, 접근 차단, 네트워크 끊김에서 원본은 그대로이고 입력은 복구본에 남는다. 화면이 원인과 할 일을 말하고, 원인이 사라지면 저절로 다시 저장한다. | 통과 | `cargo test`, `useDocument.test.ts`, 화면 시험([DESIGN 43.2](../DESIGN.md)). | [Microsoft 제어된 폴더 액세스](https://learn.microsoft.com/en-us/defender-endpoint/controlled-folders) |
| 쓰는 도중 꺼져도 파일이 깨지지 않음 | 연속 저장하는 동안 무작위로 200번 강제 종료해도 문서는 옛 내용이나 새 내용과 바이트가 같다. | 통과 | `killing_the_app_while_it_saves_never_leaves_half_a_document`. 기본은 10번이고, `DAEDALUS_KILLS=200`으로 200번을 돌려 통과했다(Mac). | [SQLite 시험 방법 3.2·3.3](https://www.sqlite.org/testing.html) |
| 로그아웃이나 재시동으로 꺼져도 1초 안의 입력만 잃음 | 입력 중에 로그아웃, Dock 종료, 새 설치 파일 실행으로 꺼져도 종료 1초 전까지의 입력이 문서나 복구본에 있다. | 일부 | 쉬지 않고 입력해도 0.8초마다 저장한다(`useDocument.test.ts`). 운영체제가 끄는 경우를 실제 앱으로 보지는 않았다. draw.io에서 글자를 고치는 중에는 저장되지 않는다. | [Windows Restart Manager](https://learn.microsoft.com/en-us/windows/win32/rstmgr/guidelines-for-applications) |
| OneDrive와 네트워크 드라이브 | OneDrive로 옮겨진 문서 폴더, 연결된 드라이브, `\\서버\공유`에서 10분 연속 저장, 충돌 알림, 강제 종료 뒤 복구가 된다. | 확인 못 함 | Windows PC와 회사 공유 폴더가 필요하다. | [draw.io Desktop #1366](https://github.com/jgraph/drawio-desktop/issues/1366) |

## 3. 데이터 보존

| 기준 | 통과 조건 | 상태 | 증거와 빠진 것 | 출처 |
| --- | --- | --- | --- | --- |
| 자동 저장이 덮은 내용을 남김 | 네 형식 모두 덮기 직전의 내용을 작업 폴더 밖에 남긴다. 한 시간 안은 모두, 하루까지는 시간마다, 30일까지는 날마다 하나를 남긴다. 목록, 미리 보기, 모두 지우기가 있다. Windows에서는 로밍되지 않는 폴더에 둔다. | 일부 | `history::tests`, 화면 시험. Windows에서도 로밍되지 않는 폴더에 두고, 전에 쓰던 자리에서 옮긴다. 옮기는 것을 Windows 실제 PC에서 보지는 않았다. | [Obsidian File recovery](https://obsidian.md/help/plugins/file-recovery) |
| 크게 지우기 직전의 내용을 지킴 | 새 내용이 25% 넘게 줄면 시간 간격과 상관없이 직전 내용을 남기고 30일 동안 솎아 내지 않는다. 금요일 저녁에 지우고 껐어도 월요일에 되찾는다. | 통과 | `history::tests`. 예전 규칙으로는 이 시험이 실패했다. | [GNU Emacs Auto-Save Files](https://www.gnu.org/software/emacs/manual/html_node/emacs/Auto-Save-Files.html) |
| 충돌, 앱 밖의 변경, MCP 저장에서 사라지는 쪽을 남김 | 덮는 쪽과 버리는 쪽이 언제나 이전 버전에 남고, 남기지 못하면 먼저 알린다. 고르기 전에 비교하고 사본으로 저장할 수 있다. | 일부 | `useDocument.test.ts`, 화면 시험. 앱과 MCP가 같은 순간에 저장하면 한쪽을 잃던 것은 함께 쓰는 잠금으로 막았다([DESIGN 43.8](../DESIGN.md)). draw.io 그림은 비교 창에서 그리지 못해 사본을 열어 견준다. | [draw.io Desktop #2382](https://github.com/jgraph/drawio-desktop/issues/2382)<br>[IntelliJ Local History](https://www.jetbrains.com/help/idea/local-history.html) |
| 모르는 형식 버전을 덮지 않음 | 앱과 MCP가 아는 것보다 높은 버전의 파일은 이유를 알리고 바꾸지 않는다. | 일부 | MCP는 위치 파일과 보드를 모두 지킨다. 앱은 위치 파일만 본다(`layout.test.ts`). | [SQLite 파일 형식 1.3.3](https://www.sqlite.org/fileformat2.html) |
| 읽기 전용 파일을 바꾸지 않음 | 읽기 전용 파일을 열면 그렇게 보이고, 글자를 쳐도 원본의 내용과 권한이 그대로다. 사본으로 저장하게 안내한다. MCP도 거절한다. | 통과 | `cargo test`, `mcp/server.test.mjs`, Mac의 실제 앱에서 안내와 저장 거절을 확인. | [draw.io Desktop #654](https://github.com/jgraph/drawio-desktop/issues/654) |
| 수정 시각만 바뀐 파일 | 내용이 같으면 충돌로 알리지 않고, 편집기와 실행 취소 기록을 그대로 둔다. | 통과 | `useDocument.test.ts`. | [VS Code fileService](https://raw.githubusercontent.com/microsoft/vscode/main/src/vs/platform/files/common/fileService.ts) |
| 제약을 지우는 SQL의 경고 | FK, PK, CHECK, 고유 인덱스를 지우는 문마다 무엇이 더는 지켜지지 않는지 네 방언 모두 적는다. 이름 없는 CHECK를 모두 지우는 블록은 주석으로 둔다. | 일부 | 실행문을 막아 먼저 지우는 제약에는 경고를 적는다([DESIGN 43.4](../DESIGN.md)). 네 방언의 모든 문을 이 기준으로 다시 세지는 않았다. | [Atlas Migration Analyzers](https://atlasgo.io/lint/analyzers) |
| 경고가 실제 DB 동작과 같음 | 실패, 채움, 잘림, 값 변화를 방언마다 실제 동작대로 적고, 값을 깎는 타입 변경은 주석으로 둔다. | 일부 | PostgreSQL 16과 MariaDB 10.5에서 값이 든 표로 견주었다. MySQL 8.4, SQL Server, Oracle은 공식 문서만 따랐다. | [MySQL 8.4 ALTER TABLE](https://dev.mysql.com/doc/refman/8.4/en/alter-table.html) |
| 저장해도 파일에 붙여 둔 것이 남음 | macOS에서 Finder 태그, 확장 속성, ACL, 만든 시각이, Windows에서 접근 권한과 이름 붙은 스트림이 저장 앞뒤로 같다. | 일부 | macOS는 `cargo test`와 `mcp/server.test.mjs`로 확인. Windows는 확인 못 함. | [Win32 ReplaceFileW](https://learn.microsoft.com/en-us/windows/win32/api/winbase/nf-winbase-replacefilew)<br>[Apple replaceItemAt](https://developer.apple.com/documentation/foundation/filemanager/replaceitemat(_:withitemat:backupitemname:options:)) |
| 임시 파일이 동기화되거나 쌓이지 않음 | 임시 파일 이름이 `.~`로 시작해 `.tmp`로 끝나고, 남은 것은 하루 뒤에 지운다. 규칙에 맞지 않는 파일은 건드리지 않는다. | 통과 | `only_our_old_leftovers_are_swept`, `mcp/server.test.mjs`. | [Dropbox 동기화되지 않는 파일](https://help.dropbox.com/sync/files-not-syncing) |

## 4. 성능

| 기준 | 통과 조건 | 상태 | 증거와 빠진 것 | 출처 |
| --- | --- | --- | --- | --- |
| 테이블 200개에서 조작이 200ms 안에 보임 | 입력, 클릭, 탭 전환, 선택 100번 가운데 가장 느린 2번을 뺀 최댓값이 200ms 이하이고 500ms를 넘는 것이 없다. | 확인 못 함 | 입력하는 동안의 지연은 재지 않았다. 자동 정렬은 Worker로 옮겨 입력을 막지 않는다. | [web.dev INP](https://web.dev/articles/inp) |
| 테이블 300개와 700개의 측정값 | 고정한 문서로 첫 그림, 입력, 이동과 확대를 릴리스마다 재서 남긴다. 300개는 첫 그림 5초, 입력 멈춤 100ms, 30fps가 목표다. | 확인 못 함 | 자동 정렬만 쟀다. 메인 스레드에서 200개 1.3~3.0초, 700개 13.2초라 Worker로 옮겼다([DESIGN 43.6](../DESIGN.md)). | [drawDB #1177](https://github.com/drawdb-io/drawdb/issues/1177) |
| 켜고 3초 안에 쓸 수 있음 | 켠 뒤 문서 목록을 누를 수 있을 때까지 3초 이하이고, 창이 뜨고 200ms 안에 틀이 보인다. | 확인 못 함 | 기준 PC에서 재지 않았다. | [Microsoft Responsive interactions](https://learn.microsoft.com/en-us/windows/apps/performance/responsive) |
| 오래 걸리는 일의 진행 표시 | 1초를 넘길 수 있는 일은 무엇을 하는지 글로 보인다. 10초를 넘길 수 있는 일은 취소할 수 있다. | 일부 | SQL 가져오기와 마이그레이션은 표시가 있다. 폴더 읽기에는 없다. | [NN/g Response Times](https://www.nngroup.com/articles/response-times-3-important-limits/) |
| 온라인 전용 파일을 내려받지 않음 | OneDrive나 iCloud의 온라인 전용 문서는 목록과 미리 보기만으로 내려받아지지 않는다. | 확인 못 함 | 목록에서 알아보고 미리 보기를 건너뛰게 했다. OneDrive와 iCloud의 실제 파일로 확인하지 못했다. | [Apple TN3150](https://developer.apple.com/documentation/technotes/tn3150-getting-ready-for-data-less-files) |

## 5. 운영

| 기준 | 통과 조건 | 상태 | 증거와 빠진 것 | 출처 |
| --- | --- | --- | --- | --- |
| 오류 기록만으로 무슨 일인지 앎 | 켤 때 앱·운영체제·WebView 버전, 끌 때 종료 줄을 남긴다. 기록 하나는 한 줄이고 문서 내용과 홈 폴더 경로가 없다. 비정상으로 끝났으면 다음에 알린다. | 통과 | `log.rs`의 시험, 실제 앱의 기록에서 시작 줄을 확인. SQL 가져오기의 오류 문구는 적지 않는다. | [OWASP Logging Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html)<br>[OWASP ASVS 5.0 V16](https://raw.githubusercontent.com/OWASP/ASVS/v5.0.0/5.0/en/0x25-V16-Security-Logging-and-Error-Handling.md) |
| 폐쇄망 설치와 통신 목록 | WebView2가 없는 폐쇄망 PC에 설치하는 순서가 있고 그대로 하면 된다. 나가는 요청의 주소, 시점, 보내는 값, 끄는 방법과 작업 폴더 밖에 쓰는 파일을 모두 적는다. | 일부 | [README](../README.md)에 순서, 주소, 파일을 적었다. 폐쇄망 PC에서 그대로 해 보지는 않았다. | [WebView2 Distribution](https://learn.microsoft.com/en-us/microsoft-edge/webview2/concepts/distribution)<br>[draw.io Desktop #2461](https://github.com/jgraph/drawio-desktop/issues/2461) |
| 관리자의 무인 설치와 제거 | 무인 설치·제거 명령, 설치 위치, 탐지 규칙, 종료 코드, 남는 파일을 표로 적고 CI가 그 명령을 그대로 돌린다. | 일부 | README의 표와 `windows.yml`. 바뀐 작업을 아직 돌리지 않았다. | [Microsoft Intune Win32 앱](https://learn.microsoft.com/en-us/intune/app-management/deployment/add-win32) |
| 사용 허가(라이선스) | 저장소와 설치본에 OSI가 승인한 라이선스 전문이 있고 패키지 정보의 값과 같다. | 사용자 결정 | 어떤 라이선스로 할지는 저작권자가 정한다. 지금은 없어서 남이 쓸 권리가 분명하지 않다. | [OpenSSF OSPS Baseline v2026.08.28](https://baseline.openssf.org/versions/2026-08-28) |
| 운영 DB를 막는 문의 경고 | 쓰기를 막거나 표를 다시 쓰는 문마다 무엇이 막히는지와 안전한 방법을 SQL 주석으로 적는다. | 일부 | PostgreSQL은 인덱스와 타입 바꾸기가 쓰기를 막는다고 적는다. 문마다, 방언마다는 아니다. | [Atlas Migration Analyzers](https://atlasgo.io/lint/analyzers) |
| 마이그레이션 SQL의 한계 표시 | 맨 위에 실제 DB를 보지 않았다는 말, 기준 커밋과 두 문서의 SHA-256, 실행 전에 확인하는 방법이 있다. | 일부 | 기준 커밋과 만든 시각은 있다. | [Redgate Drift analysis](https://documentation.red-gate.com/fd/drift-analysis-275218476.html) |
| 사용자가 보고 직접 보내는 진단 정보 | 버전, 배율, 설정, 열린 문서의 종류와 크기를 글로 만들어 보여 주고 복사하게 한다. 문서 이름과 경로는 넣지 않고 앱이 보내지 않는다. | 통과 | 메뉴의 "진단 정보"(`Diagnostics.tsx`와 시험). | [Obsidian Help and support](https://obsidian.md/help/Help%20and%20support) |
| 릴리스 기록과 사후 검토 | 릴리스마다 커밋, 해시, 통과한 시험이 남는다. 문서를 잃는 문제가 생기면 2주 안에 원인과 다시 막는 시험을 적는다. | 일부 | 릴리스 작업과 SECURITY.md의 양식. 새 릴리스를 아직 내지 않았다. | [Google SRE 8장](https://sre.google/sre-book/release-engineering/)<br>[Google SRE 15장](https://sre.google/sre-book/postmortem-culture/) |

## 6. 업그레이드

| 기준 | 통과 조건 | 상태 | 증거와 빠진 것 | 출처 |
| --- | --- | --- | --- | --- |
| 변경 기록과 버전 | CHANGELOG에 릴리스마다 바뀐 점이 있고, 버전을 적은 곳이 하나라도 다르면 CI가 실패한다. | 통과 | [CHANGELOG](../CHANGELOG.md), `scripts/versions.mjs`와 시험. | [Keep a Changelog 1.1.0](https://keepachangelog.com/en/1.1.0/) |
| 앞 버전으로 되돌리기 | 앞 버전 설치 파일을 돌리면 앞 버전이 되고 문서가 그대로다. CI가 매번 이 순서를 돌린다. | 일부 | `windows.yml`의 설치 시험에 넣었다. 아직 돌리지 않았다. | [NIST SSDF v1.2 초안 PS.4.3](https://nvlpubs.nist.gov/nistpubs/SpecialPublications/NIST.SP.800-218r1.ipd.pdf) |
| 새 버전 확인을 끌 수 있음 | 사용자는 메뉴에서, 관리자는 환경 변수 하나로 끈다. 끄면 요청이 0건이다. 자동 확인은 하루 한 번 이하다. | 통과 | `update.test.ts`, README의 환경 변수. | [VS Code Enterprise updates](https://code.visualstudio.com/docs/enterprise/updates)<br>[draw.io Desktop disableUpdate](https://github.com/jgraph/drawio-desktop/blob/dev/doc/COMPANY_CONFIGURATION.md) |
| MCP 최신 명세 | 2026-07-28 명세의 클라이언트와도 연결되고, 그전의 `initialize` 방식도 계속 된다. | 통과 | `mcp/server.test.mjs`가 두 방식을 모두 부른다. | [MCP 2026-07-28 Versioning](https://modelcontextprotocol.io/specification/2026-07-28/basic/versioning.md) |

## 7. 사용성

| 기준 | 통과 조건 | 상태 | 증거와 빠진 것 | 출처 |
| --- | --- | --- | --- | --- |
| 저장 실패와 오류를 놓치지 않음 | 저장 실패, 충돌, 오류 알림은 풀리거나 닫을 때까지 남는다. 보고 있지 않은 탭의 문제도 탭에 보인다. 저장 상태를 글로 볼 수 있다. | 통과 | `notices.test.ts`, `Tabs.test.tsx`, 화면 시험. | [Microsoft InfoBar](https://learn.microsoft.com/en-us/windows/apps/design/controls/infobar) |
| ERD에서 여러 단계 되돌리기 | 이동, 메모 크기, 자동 정렬을 한 조작씩 100단계까지 되돌리고 다시 한다. 단추가 보인다. | 통과 | `src/erd`의 시험과 화면 시험. | [NN/g User Control and Freedom](https://www.nngroup.com/articles/user-control-and-freedom/) |
| 키보드와 보이는 초점 | 마우스 없이 모든 조작을 끝까지 하고, 초점이 있는 곳이 3:1 이상으로 보인다. 끌어야 하는 일에는 누르기만으로 하는 방법이 있다. | 일부 | 테이블을 단추로 옮기고, 창과 메뉴를 닫은 뒤의 초점을 지킨다. 관계선은 Tab과 Enter로만 고른다. 대비 테마는 눈으로 보지 못했다. | [EN 301 549 V4.1.1](https://www.etsi.org/deliver/etsi_en/301500_301599/301549/04.01.01_60/en_301549v040101p.pdf) |
| 화면 읽기 프로그램 | 테이블마다 이름, 열 수, 이어진 테이블을, 관계선마다 두 열과 종류를 한국어로 읽는다. | 일부 | 테이블과 관계선에 한국어 이름을 넣었다. VoiceOver와 NVDA로 직접 들어 보지는 않았다. | [React Flow Accessibility](https://reactflow.dev/learn/advanced-use/accessibility)<br>[EN 301 549 V4.1.1](https://www.etsi.org/deliver/etsi_en/301500_301599/301549/04.01.01_60/en_301549v040101p.pdf) |
| 확대, 대비, 동작 줄이기 | 200%까지 확대해도 잘리지 않는다. 글자 4.5:1, 경계 3:1을 밝은 화면과 어두운 화면에서 지키고, 사용자가 고른 색 위에서도 읽힌다. | 일부 | 200%까지 확대하고 640×420에서 창과 메뉴가 잘리지 않는다. 대비 테마는 확인 못 함. | [EN 301 549 V4.1.1](https://www.etsi.org/deliver/etsi_en/301500_301599/301549/04.01.01_60/en_301549v040101p.pdf) |
| 큰 ERD에서 찾기 | 단축키로 찾기를 열어 테이블과 컬럼을 고르면 그 자리로 간다. 300개 문서에서 후보가 200ms 안에 나온다. | 일부 | ⌘F로 테이블과 컬럼을 찾는다. 300개에서 걸리는 시간은 재지 않았다. | [DataGrip Database diagrams](https://www.jetbrains.com/help/datagrip/creating-diagrams.html) |
| 여러 파일로 나눈 DBML | `use`로 부른 파일까지 읽거나, 아직 지원하지 않는다고 정확히 말한다. 있는 파일을 없다고 하지 않는다. | 통과 | 지원하지 않는다고 말한다(`multiFile.ts`와 시험). | [DBML Module System](https://dbml.dbdiagram.io/syntax/module-system/) |
| 오래된 WebView2 | 필요한 최소 버전을 적고, 그보다 낮으면 깨진 화면 대신 읽을 수 있는 안내를 보인다. | 일부 | `index.html`의 안내. 오래된 웹뷰에서 직접 보지는 않았다. | [WebView2 Versioning](https://learn.microsoft.com/en-us/microsoft-edge/webview2/concepts/versioning) |
| 접근성 적합성 보고서 | VPAT 양식의 보고서에 지원, 부분 지원, 지원 안 함과 근거를 적는다. 화이트보드와 draw.io의 한계도 적는다. | 미달 | 위의 접근성 기준을 먼저 채운다. | [ITI VPAT 2.5Rev](https://www.itic.org/policy/accessibility/vpat) |

## 이어서 할 일

2026-12-25에 여기까지 하고 멈췄습니다. 고칠 때마다 위 표의 상태와 증거를 함께 고칩니다. 위에서부터 영향이 큰 순서입니다.

1. 앱과 MCP가 함께 저장하는 시험을 더 촘촘히 한다. 잠금을 넣은 뒤 잃은 것은 0번이지만, 그때 MCP의 저장은 모두 충돌로 거절됐다. 두 앱 프로세스끼리는 `two_programs_never_both_save_over_each_other`가 본다.
2. 폴더 이름을 앱 밖에서 바꾸면 그 폴더의 복구본을 찾지 못한다. 찾아 주거나 알려 준다.
3. 새 형식 버전의 보드를 앱이 덮지 않게 한다. 지금은 MCP만 막는다.
4. 제약을 지우는 문과 운영 DB를 막는 문의 경고를 네 방언에서 문마다 맞춘다. SQL 머리말에 "실제 DB를 보지 않고 만들었다"고 적는다.
5. 테이블 200개, 300개, 700개에서 입력과 찾기의 지연, 켜는 시간을 잰다.
6. 나쁜 뜻으로 만든 문서 표본을 실제 앱에서 한 번에 다시 연다.
7. VoiceOver로 처음부터 끝까지 써 보고, 접근성 적합성 보고서를 적는다.
8. draw.io 33.x로 올린다. `scripts/versions.mjs`가 새 판을 알린다.

## 사용자가 정할 일

| 할 일 | 알아 둘 것 |
| --- | --- |
| 새 릴리스 | 커밋과 이 문서는 0.1.6에 남아 있는 문제를 설명한다. 고친 설치 파일을 빨리 낸다. |
| 코드 서명 인증서 | Windows는 해마다 내는 인증서가 필요하다. 한국의 개인은 Microsoft의 Artifact Signing을 쓸 수 없다. 서명이 없으면 SmartScreen 경고가 뜨고 회사 보안 정책이 막을 수 있다. |
| 라이선스 | 저장소를 공개했지만 사용 허가가 없다. 고르면 `LICENSE`, `package.json`, `Cargo.toml`, 설치본에 함께 넣는다. |
| GitHub의 비공개 취약점 신고 켜기 | Settings의 Security에서 켠다. SECURITY.md가 이 단추를 안내한다. |
| `main` 보호, 릴리스 불변 설정, 계정의 2단계 인증 | 저장소와 계정 설정이다. |
| PC 전체에 설치하는 판 | 지금은 사용자 폴더(`%LOCALAPPDATA%`)에 설치한다. AppLocker의 기본 규칙은 이 위치의 실행을 막는다. 회사에서 막히면 관리자 권한으로 설치하는 판이 필요하다. |
| WebView2를 넣은 오프라인 설치 파일 | 약 127MB 커진다. 지금은 런타임을 먼저 까는 순서를 안내한다. |
| 실제 MySQL 8.4·SQL Server·Oracle에서 다시 확인 | 시험용 이미지를 지웠다. 다시 받아도 되면 `scripts/migration-check.mjs`로 네 방언을 한 번에 본다. |
| Windows PC에서만 볼 수 있는 것 | OneDrive와 회사 공유 폴더, 저장 뒤의 접근 권한, 강제 종료 뒤 복구, 한글 입력, 대비 테마. |

## 넣지 않은 기준

| 기준 | 이유 |
| --- | --- |
| 로그인, 다중 인증, 사용자별 권한, OAuth, TLS 서버와 쿠키, SSO와 감사 로그 | 계정도 서버도 없다. 혼자 쓰는 PC의 파일만 다루고 파일 권한은 운영체제가 맡는다. |
| 업로드 파일의 격리와 백신 검사, draw.io 서버의 권고 | 업로드를 받는 서버가 없고 draw.io는 정적 파일만 넣는다. |
| 트래픽 지표, SLO, 온콜, 카나리 배포, 사용 통계와 오류 원격 수집 | 수집하지 않는 것이 이 앱의 원칙이다. 이 컴퓨터의 오류 기록과 사용자가 직접 보내는 진단 정보로 대신한다. |
| 실시간 협업, 공유 링크, DB 접속과 마이그레이션 실행, 되돌리기 SQL 자동 생성 | DESIGN 2절의 범위 밖이다. 되돌리기 SQL은 지운 데이터를 살리지 못해 안전하다는 착각을 준다. |
| 파일 변경의 실시간 감시, 작업 폴더 안의 백업 파일, 그림의 자동 병합 | 포커스를 받을 때와 저장 직전에 확인하고 사라지는 쪽을 남기면 잃지 않는다. 폴더 안의 백업은 동기화와 Git을 어지럽힌다. 잘못 합친 그림은 되돌리기 어렵다. |
| 다른 사람의 리뷰 승인, OpenSSF Scorecard 총점, Best Practices 배지, SLSA 3단계 | 개발자가 한 명이라 형식만 맞추게 된다. 쓸모 있는 항목만 골라 위 표에 넣었다. |
| 자동 업데이트의 서명 키, macOS 공증, EV 인증서, MSI, WebView2 고정 버전, WinGet 등록 | 자동으로 설치하지 않고 macOS 판을 배포하지 않는다. EV 인증서는 더는 경고를 바로 없애 주지 않는다. 관리 도구는 exe도 배포한다. |
| 별도의 신뢰 창(Workspace Trust), 코드 난독화, Tauri 격리 패턴 | 폴더 안의 것을 실행하지 않는다. 소스가 공개돼 있다. 격리 패턴은 같은 출처의 프레임이 부른 명령을 가려내지 못한다. |
| MCP의 roots, logging, sampling | 2026-07-28 명세에서 폐기 예정이다. |
| 화이트보드와 draw.io 캔버스 안쪽의 화면 읽기 지원 | 외부 편집기의 코드다. 알려진 한계로 적는다. |
| 유럽 표준에 맞는다는 법적 주장 | 기술 기준으로만 쓴다. |

## 이 프로젝트가 정한 수치

공개 기준에 숫자가 없거나 이 앱에 맞지 않아 직접 정한 것입니다. 근거가 생기면 바꿉니다.

| 수치 | 근거 |
| --- | --- |
| 강제 종료 200번 | SQLite의 방법을 따르되 횟수는 한 번 도는 시간을 보고 정했다 |
| 잃는 입력 1초 | 0.5초 자동 저장에 디스크에 쓰는 시간을 더한 값 |
| 25% 줄면 크게 지운 것 | Emacs의 기준(75%)과 같다 |
| 이전 버전: 한 시간은 모두, 하루는 시간마다, 30일은 날마다. 합쳐서 100MB | Obsidian의 7일보다 길게 잡았다 |
| git 10초, 되돌리기 100단계, 자동 확인 하루 한 번, 임시 파일 하루 | 공개 기준에 숫자가 없어 쓰는 데 지장이 없는 값으로 정했다 |
| 테이블 200개·300개·700개와 목표 시간 | 200ms는 web.dev의 INP, 700개는 drawDB의 신고에서 왔다. 나머지는 이 문서의 제안이다 |
| 취약점 수정 기한 | 악용 중·치명·높음 30일, 보통 60일. ASVS는 기한을 정하라고만 한다 |

## 검사하는 방법

```bash
npx tsc --noEmit
```

```bash
pnpm test
```

```bash
(cd src-tauri && cargo test --locked)
```

```bash
pnpm build
```

```bash
pnpm audit --prod
```

실제 DB에 만든 SQL을 돌려 보는 `scripts/migration-check.mjs`는 Docker가 필요합니다. 설치 파일을 만들고 설치, 실행, 제거까지 보는 시험은 GitHub Actions의 Windows 작업에서 돕니다.
