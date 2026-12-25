# Daedalus 설계

Daedalus는 인터넷 없이 내 Mac에서 실행하는 1인용 데스크탑 앱입니다. 두 가지 일을 합니다.

- **ERD 편집**: DBML 텍스트를 쓰면 오른쪽에 ERD(테이블 관계도)가 바로 그려집니다. dbdiagram.io와 같은 흐름입니다.
- **화이트보드**: Excalidraw 화이트보드에서 손그림 느낌으로 그립니다.
- **draw.io 편집**: 공식 draw.io 편집기로 순서도·구성도를 그립니다(M5).

모든 내용은 내가 고른 작업 폴더에 일반 파일로 저장합니다. 같은 파일을 dbdiagram.io, excalidraw.com, diagrams.net에서도 열 수 있습니다.

- 상태: M0 점검, M1 셸과 저장(2026-12-13), M2 ERD 편집(2026-12-14), M3 ERD 가져오기·내보내기(2026-12-14), M4 화이트보드(2026-12-14), M5 draw.io(2026-12-14), P2 화이트보드로 복사(2026-12-14), M7 파일 관리(2026-12-15), M8 ERD 표시 보강(2026-12-15), M9 화이트보드 연결 유지(2026-12-15), M10 마이그레이션 SQL(2026-12-15) 완료. 화이트보드의 Excalidraw를 정식판 0.18.1에서 master 빌드로 올렸습니다(2026-12-14). M6 빌드(2026-12-14)는 일부 완료로 닫았습니다. Wi-Fi를 끈 확인과 사람 손이 필요한 메뉴 확인이 남았습니다. 결과는 [17절](#17-m0-점검-결과-2026-12-13), [18절](#18-m1-결과-2026-12-13), [19절](#19-m2-결과-2026-12-14), [20절](#20-m3-결과-2026-12-14), [21절](#21-m4-결과-2026-12-14), [22절](#22-m5-결과-2026-12-14), [23절](#23-m6-결과-2026-12-14), [24절](#24-p2-결과-2026-12-14), [25절](#25-excalidraw-올림-결과-2026-12-14), [27절](#27-m7-결과-2026-12-15), [28절](#28-m8-결과-2026-12-15), [29절](#29-m9-결과-2026-12-15), [30절](#30-m10-결과-2026-12-15)에 있습니다.
- 다음 작업: **4단계**(M11 큰 작업 폴더 → M12 입력 보호 → M13 작은 결함 → M6 남은 확인) 중 M11·M12·M13을 2026-12-22에 구현해 설치했습니다([31절](#31-4단계-설계-2026-12-22-제안)). M11과 M12는 설치한 앱에서도 확인했습니다. M13도 설치한 앱에서 확인했고, 이어서 SQL 내보내기의 이스케이프를 고쳤습니다([31.3](#313-m13-작은-결함)). 남은 것은 M6 확인입니다. 이어서 **5단계**로 Windows 지원 코드(M14)와 MCP 서버(M15)를 만들었습니다([32절](#32-5단계-windows와-mcp-2026-12-22)). Windows PC에서 빌드하고 확인하는 일이 남았습니다. 화면도 새 시안으로 바꿨습니다([33절](#33-화면-개편-2026-12-22)). 단축키도 두 운영체제에 맞춰 넣었습니다([34절](#34-단축키-2026-12-22)). 어두운 화면과 충돌 배너가 남았습니다.
- 이전 단계: 3단계(M7 파일 관리 → M8 ERD 표시 보강 → M9 화이트보드 연결 유지 → M10 마이그레이션 SQL)를 2026-12-15에 설계했습니다([26절](#26-3단계-설계-2026-12-15)). M7~M10을 마쳐 3단계 구현이 끝났습니다. M6의 남은 확인([15절](#15-미확인-사항)의 Wi-Fi를 끈 실행, draw.io 내보내기·인쇄, 오른쪽 클릭 메뉴)은 사람 손으로 나중에 하고, 끝나면 M6를 완료로 바꿉니다. draw.io는 2026-12-14에 추가 요청을 받아, 추천안(공식 편집기 내장, 템플릿 제외, `.drawio` 자동 저장, PDF·인쇄 제외, M5로 넣고 빌드를 M6으로)대로 합의했습니다.

## 1. 합의한 결정

| # | 결정 | 이유 |
| --- | --- | --- |
| Q1 | 기존 앱을 띄우지 않고 공개 라이브러리를 조합해 직접 만든다 | dbdiagram의 핵심인 "텍스트로 편집하면 그림이 따라오는" 흐름을 기존 공개 앱(drawDB, ChartDB)은 README 기준으로 제공하지 않는다 |
| Q2 | dbdiagram 기능은 아래 [범위](#2-범위)의 MVP만 넣는다 | 대부분을 `@dbml/core`가 이미 처리한다 |
| Q3 | 1인용, 완전 오프라인. 협업·공유·로그인 없음. 예외는 하루에 한 번 하는 새 버전 확인뿐이고, 끌 수 있다([35절](#35-새-버전-알림-2026-12-23)) | 협업을 넣으면 동기화 서버와 충돌 해결이 필요해 규모가 몇 배로 커진다 |
| Q4 | 데스크탑 껍데기는 Tauri 2 | 앱 크기가 작고, 프런트엔드가 일반 웹 코드라서 나중에 Electron으로 바꾸기 쉽다 |
| Q5 | DB 없이 작업 폴더에 일반 파일로 저장한다. 0.5초 뒤 자동 저장하고, 원자적으로 쓴다 | Git으로 이력을 관리할 수 있고 다른 도구와 형식이 같다 |
| Q6 | MVP에서는 ERD와 화이트보드를 탭으로만 나눈다. 2단계에 ERD를 화이트보드로 한 방향 복사한다. 3단계에서 복사한 보드를 "갱신" 버튼으로 이어 간다(Q12) | 실시간 연동은 어느 쪽이 원본인지 정하는 문제가 생긴다 |
| Q7 | 내 Mac 전용으로 빌드한다. 코드 서명·공증 없음 | 서명과 공증에는 유료 Apple 개발자 계정이 필요하다 |
| Q8 | 위치는 `toy-projects/Daedalus` | 미궁을 설계한 신화 속 장인의 이름에서 따왔다 |
| Q9 | 3단계는 파일 관리(M7) → ERD 표시 보강(M8) → 화이트보드 연결 유지(M9) → 마이그레이션 SQL(M10) 순서로 만든다 (2026-12-15) | 연결 유지가 이름 바꾸기와 그룹·메모에 기댄다. 마이그레이션은 다른 기능과 무관하지만 가장 크다 |
| Q10 | 파일 관리: 이름 바꾸기, 끌어서 다른 폴더로 옮기기, 휴지통으로 삭제(폴더는 확인 뒤 통째로), 폴더 트리와 새 폴더 | 삭제를 휴지통으로 해 되돌릴 수 있게 한다 |
| Q11 | ERD 표시: TableGroup 상자, 메모(sticky note), 관계선의 색·이름·규칙, DiagramView 보기 전환. 다이어그램에서는 위치·크기만 고치고, 보기들은 위치 하나를 함께 쓴다 | DBML 텍스트가 원본이라는 [4.2](#42-형태-비교-erd-화면-상태의-원본)의 규칙을 지킨다 |
| Q12 | 보드 연결: ERD → 보드 한 방향, 보드의 "ERD에서 갱신" 버튼으로만 갱신한다. 사람이 바꾼 모양은 지키고 내용만 맞춘다. ERD에서 사라진 표는 지우되 실행 취소할 수 있다. 그룹·메모도 복사한다. 앱에서 ERD 이름을 바꾸면 보드의 연결도 고친다 | Q6의 원본 문제를 "내용은 ERD가, 모양은 사람이 가진다"로 나눠 푼다. 그리는 중에 보드가 바뀌지 않게 자동 갱신은 하지 않는다 |
| Q13 | 마이그레이션 SQL: 기준은 Git 커밋(최근 목록에서 고름) 또는 다른 `.dbml`, 비교 대상은 저장 전 내용까지 포함한 편집기 내용이다. 네 방언 모두. 데이터를 잃는 문은 주석으로 내고 RENAME은 후보만 제안한다. 네 DB 모두 Docker로 실행해 검증한다 | `@dbml/core`에 스키마 비교 기능이 없어 직접 만든다. 이름 바꾸기를 짐작해 실행하면, 틀렸을 때 엉뚱한 컬럼이 바뀐다 |

## 2. 범위

### MVP에 넣는 기능

**작업 폴더**
- 폴더를 열고, 앱을 다시 켜면 마지막 폴더를 자동으로 연다.
- 사이드바에 `.dbml`, `.excalidraw`, `.drawio` 파일 목록을 보여 준다.
- 새 ERD, 새 화이트보드, 새 draw.io 문서를 만든다.
- 문서를 탭으로 여러 개 연다.

**ERD**
- DBML 편집기: 문법 색상, 오류가 난 줄 표시
- 입력하는 대로 ERD를 다시 그린다.
- 테이블을 드래그하면 위치를 저장한다. 자동 정렬 버튼이 있다.
- SQL DDL 가져오기: PostgreSQL, MySQL, SQL Server 등 `@dbml/core`가 지원하는 형식
- 내보내기: SQL DDL(PostgreSQL, MySQL, SQL Server, Oracle), PNG, SVG

**화이트보드**
- Excalidraw의 그리기 기능 전체
- `.excalidraw` 파일로 저장하고 불러온다.
- PNG, SVG로 내보낸다.
- `.excalidrawlib` 라이브러리 파일을 가져온다.

**draw.io** (M5)
- 공식 draw.io 편집기의 그리기 기능(도형 라이브러리, 연결선, 여러 페이지, 레이어)
- `.drawio` 파일로 저장하고 불러온다.
- draw.io 메뉴로 PNG, SVG 등으로 내보낸다.

**저장**
- 자동 저장한다. 앱 밖에서 파일이 바뀌었으면 감지해서 알린다.
- 앱을 닫기 전에 저장하지 않은 내용을 먼저 저장한다.

### 넣지 않는 기능

- 실제 DB에 접속해 스키마를 읽어 오기
- dbdocs 같은 문서 사이트, 공유 링크
- 버전 히스토리는 Git으로 대신하기로 했다가 2026-12-25에 넣었다([42절](#42-이전-버전-2026-12-25))
- 실시간 협업, 로그인
- Excalidraw 온라인 라이브러리 찾아보기(오프라인이라 쓸 수 없다)
- draw.io의 템플릿, 수식(LaTeX), PlantUML 삽입, PDF·인쇄, 클라우드 저장소. 메뉴에서 숨긴다([10.1절](#101-drawio)). Mermaid 삽입은 된다
- ~~DBML의 `TableGroup` 배경 표시, `DiagramView` 필터, 최상위 메모(sticky note) 표시~~ 3단계 M8에서 넣는다
- ~~앱 안에서 파일 이름 바꾸기·삭제~~ 3단계 M7에서 넣는다. 폴더 이름 바꾸기·옮기기는 여전히 Finder에서 한다
- 다른 Mac 배포, 자동 업데이트. Windows는 5단계 M14에서 다룬다

### 2단계

- ERD를 화이트보드로 복사: 테이블은 이름표가 붙은 상자로, 관계는 화살표로 바꿔 새 `.excalidraw` 파일을 만든다. 복사한 뒤에는 두 문서가 서로 연결되지 않는다. (3단계 M9에서 연결을 이어 간다)

### 3단계

2026-12-15에 설계했습니다. 형태는 [26절](#26-3단계-설계-2026-12-15)에 있습니다.

- **M7 파일 관리**: 사이드바 폴더 트리, 문서 이름 바꾸기, 끌어서 다른 폴더로 옮기기, 문서·폴더를 휴지통으로, 새 폴더, 고른 폴더에 새 문서 만들기
- **M8 ERD 표시 보강**: TableGroup 상자, 메모(sticky note), 관계선의 색과 이름·`ON DELETE`·`ON UPDATE`·메모, DiagramView 보기 전환
- **M9 화이트보드 연결 유지**: 복사한 보드의 "ERD에서 갱신" 버튼, ERD 이름을 바꿀 때 보드 연결 고치기, 그룹·메모 복사
- **M10 마이그레이션 SQL**: 기준(Git 커밋 또는 다른 `.dbml`)과 지금 편집기 내용을 비교해 PostgreSQL·MySQL·SQL Server·Oracle의 ALTER 문을 만든다

3단계에도 넣지 않는 것:
- 다이어그램에서 글·색·그룹 소속 고치기. 텍스트에서만 고친다(Q11)
- 보기마다 다른 위치
- 보드의 변경을 ERD로 반영하기, 자동 갱신
- 마이그레이션을 DB에 실행하기, 마이그레이션 번호·이력 관리(Flyway 같은 도구가 맡는다)

## 3. 기술 구성

버전은 2026-12-13에 npm 레지스트리에서 확인했습니다.

| 역할 | 선택 | 버전·라이선스 | 고른 이유 |
| --- | --- | --- | --- |
| 데스크탑 껍데기 | Tauri 2 | `tauri` 크레이트 2.12.7, `@tauri-apps/api` **~2.12.5로 고정**, `@tauri-apps/cli` 2.13.1, Apache-2.0/MIT | macOS 내장 WebKit을 써서 앱이 작다. Rust는 이미 설치되어 있다. 설치된 Rust 1.93과 호환되는 `tauri` 크레이트 최신판이 2.12.7이다. `tauri build`는 크레이트와 npm `@tauri-apps/api`의 마이너 버전이 다르면 멈추므로 npm 쪽을 2.12에 고정한다. Rust를 올리면 둘을 함께 올린다 |
| UI | React + TypeScript + Vite | Excalidraw가 React 17·18·19를 지원 | Excalidraw가 React 컴포넌트다 |
| 화이트보드 | `@excalidraw/excalidraw` | **`0.18.0-0d9da45`로 고정**(npm `next` 태그, 2026-12-12 master 빌드), MIT | excalidraw.com과 같은 편집기다. 정식판 0.18.1에는 excalidraw.com이 저장하는 `cardinality_*` 머리가 없어 master 빌드를 쓴다([25절](#25-excalidraw-올림-결과-2026-12-14)). 정식판에 들어오면 정식판으로 옮긴다. 올릴 때는 excalidraw.com 왕복, SVG 글꼴 내장, `public/fonts` 경로, 미니맵, 바뀐 API를 다시 확인한다(M4, 25절) |
| draw.io 편집기 | jgraph/drawio 릴리스 `draw.war` | **v32.8.3으로 고정**(2026-12-08 릴리스, SHA-256 고정), Apache-2.0 (M5에서 추가) | diagrams.net과 같은 편집기를 embed 모드로 띄운다. npm에는 빌드된 웹앱이 없어 릴리스 파일을 `scripts/fetch-drawio.sh`로 받는다. maxGraph는 그래프 라이브러리뿐이라 편집기 화면을 다시 만들어야 한다. 올릴 때는 [10.1절](#101-drawio)의 nonce·읽기 실패 감지·내보내기를 다시 확인한다 |
| DBML 파싱(화면) | `@dbml/parse` | **13.1.1로 고정**, Apache-2.0 | `@dbml/core`가 안에서 쓰는 DBML 컴파일러다. 입력할 때마다 도는 파서 Worker가 490KB다. `@dbml/core`로 파싱하면 SQL 방언 파서(ANTLR)까지 들어가 Worker가 15.7MB가 된다(M2 측정). `@dbml/core`를 올릴 때 같은 버전으로 맞춘다 |
| SQL 가져오기·내보내기 | `@dbml/core` | **13.1.1로 고정**, Apache-2.0 (M3에서 추가) | SQL→DBML 가져오기, DBML→SQL 내보내기를 제공한다. 15.8MB 청크라 그 기능을 처음 쓸 때 동적 `import()`로 불러온다. `@dbml/parse`와 같은 버전으로 맞추고, 올릴 때는 `parse.reference.test.ts`로 두 파서의 결과를 비교한다 |
| ERD 캔버스 | `@xyflow/react`(React Flow) | 13.1.0, MIT | 노드 드래그, 확대·이동, 사용자 정의 노드를 제공한다 |
| 자동 정렬 | `elkjs` | 0.12.2, EPL-2.0 또는 GPL-3.0 | 노드의 특정 지점(열 단위 연결점)을 고려해 배치할 수 있다. `dagre`는 더 가볍지만 이 기능이 없다. M2는 연결점 없이 테이블 단위 선만 넘긴다([8.4](#84-dbml에서-erd까지)). 개인용 빌드라 EPL의 배포 조건은 걸리지 않는다 |
| DBML 편집기 | CodeMirror 6 | `codemirror` 6.0.2, `@codemirror/view` 6.44.3, `state` 6.7.6, `language` 6.13.1, `lint` 6.9.8, MIT | Monaco보다 훨씬 가볍고, 작은 토크나이저로 DBML 문법 색상을 넣을 수 있다 |
| ERD 이미지 내보내기 | `html-to-image` | **1.11.11로 고정**, MIT | React Flow 공식 예제의 방식이다. M0에서 1.11.13은 WebKit에서 관계선과 라벨 글자를 빠뜨렸고, 1.11.11은 정상이었다. 올릴 때는 ERD PNG에 관계선이 남는지 다시 확인한다 |
| 테스트 | Vitest(프런트엔드), `cargo test`(Rust) | | |

상태 관리 라이브러리는 쓰지 않습니다. 앱 상태가 작업 폴더, 열린 탭, 문서별 저장 상태뿐이라 React 내장 상태로 충분합니다.

## 4. 구조

```mermaid
flowchart LR
  subgraph WebView["WebView: React + TypeScript"]
    App["App 셸<br/>사이드바 · 탭"]
    ERD["ErdEditor<br/>CodeMirror + React Flow"]
    Board["BoardEditor<br/>Excalidraw"]
    UD["useDocument<br/>자동 저장 · 충돌 상태"]
    API["api.ts<br/>Rust 명령 호출"]
    App --> ERD
    App --> Board
    ERD --> UD
    Board --> UD
    UD --> API
  end
  subgraph Core["Tauri 코어: Rust"]
    WS["workspace.rs<br/>작업 폴더 · 경로 검증 · 읽기 · 저장"]
    DLG["dialogs.rs<br/>폴더 선택 · 가져오기 · 내보내기"]
  end
  API -- "invoke (IPC)" --> WS
  API -- "invoke (IPC)" --> DLG
  WS --> Disk[("작업 폴더<br/>.dbml · .dbml.layout.json · .excalidraw")]
  DLG --> Out[("사용자가 대화상자에서 고른 경로<br/>.sql · .png · .svg")]
```

### 4.1 형태 비교: 파일 저장 규칙을 누가 가지는가

**형태 A: 프런트엔드 중심.** Tauri 공식 `fs`·`dialog` 플러그인을 써서 TypeScript가 파일을 직접 읽고 씁니다. Rust 코드는 거의 없습니다.

**형태 B: Rust 문서 서비스.** Rust가 작업 폴더 경로, 경로 검증, 충돌 검사, 원자적 쓰기를 맡습니다. TypeScript는 `save_doc(경로, 내용, 기준 버전)` 하나만 부르고 결과(저장됨 또는 충돌)를 받습니다.

| 기준 | A: 프런트엔드 중심 | B: Rust 문서 서비스 |
| --- | --- | --- |
| 저장 한 번의 호출 | 상태 확인 → 임시 파일 쓰기 → 이름 바꾸기로 IPC 3~4회. 중간에 실패한 상태를 TypeScript가 처리해야 한다 | `save_doc` 1회. 실패 처리가 Rust 한 곳에 있다 |
| 마지막 작업 폴더 기억 | `fs` 접근 범위를 재시작 후에도 유지하려면 `persisted-scope` 플러그인이 필요하다. 아니면 `$HOME/**`처럼 넓은 범위를 열어야 한다 | Rust가 설정 파일에 경로를 저장한다. 접근 범위 설정이 필요 없다 |
| 쓰기 가능한 범위 | 플러그인 범위 설정에 따른다 | 작업 폴더 안, 또는 사용자가 방금 네이티브 대화상자에서 고른 경로뿐이다 |
| 테스트 | 실제 앱에서만 확인할 수 있다 | 임시 폴더를 쓰는 `cargo test`로 충돌·원자성 규칙을 확인한다 |
| 비용 | Rust 코드가 거의 없다 | Rust 코드 약 150줄 |

**B를 고릅니다.** 저장 규칙은 데이터 손실과 직결됩니다. 그래서 한 곳에 두고 테스트로 확인할 수 있어야 합니다. 디스크 상태(작업 폴더, 파일 버전)는 Rust가, 편집 중인 내용은 프런트엔드가 가지므로 상태마다 주인이 하나입니다.

### 4.2 형태 비교: ERD 화면 상태의 원본

- **C: 텍스트와 위치가 원본.** 테이블 구조는 DBML 텍스트가, 테이블 위치는 레이아웃 파일이 원본입니다. React Flow의 노드와 선은 이 둘로 매번 계산합니다.
- **D: React Flow 상태가 원본.** 노드 상태를 따로 들고 DBML 텍스트와 양방향으로 맞춥니다.

**C를 고릅니다.** D는 텍스트를 고칠 때와 노드를 고칠 때 서로를 갱신해야 해서 동기화 버그가 생기기 쉽습니다. MVP에는 다이어그램에서 테이블을 추가하거나 이름을 바꾸는 기능이 없으므로 양방향일 필요가 없습니다.

### 4.3 상태의 주인

| 상태 | 주인 | 저장 위치 |
| --- | --- | --- |
| 작업 폴더 경로 | Rust `WorkspaceState` | `app_config_dir()/settings.json` |
| 파일 내용과 버전 | 디스크 (Rust가 읽고 쓴다) | 작업 폴더 |
| 문서별 기준 버전, 저장 대기, 충돌 여부 | `useDocument` 훅 | 메모리 |
| ERD 테이블 구조 | DBML 텍스트 (CodeMirror 상태) | `*.dbml` |
| ERD 테이블 위치, 화면 확대·이동 | `ErdEditor`의 위치 상태 | `*.dbml.layout.json` |
| 화이트보드 장면 | Excalidraw 내부 상태 | `*.excalidraw` |
| Excalidraw 라이브러리 | Excalidraw (`useHandleLibrary`) | WebView localStorage |
| ERD 메모 위치·크기 (M8) | `ErdEditor`의 위치 상태 | `*.dbml.layout.json`의 `notes` |
| ERD 그룹 상자 위치·크기 (M8) | 없음. 속한 테이블 위치에서 매번 계산 | 저장하지 않음 |
| 고른 DiagramView (M8) | `ErdEditor` | 메모리 |
| 보드 요소와 ERD의 연결 (M9) | 요소마다 `customData.daedalus` | `*.excalidraw` |
| 사이드바 폴더 펼침 (M7) | `Sidebar` | 메모리 |
| 최근에 연 문서 (33절) | `recentDocs.ts` | localStorage, 작업 폴더별 |
| 열린 탭 목록 | `App` | 메모리 (재시작하면 비어 있다) |

## 5. 파일 형식

작업 폴더 예시:

```text
my-workspace/
├── orders.dbml               # 순수 DBML. dbdiagram.io에 그대로 붙여 넣을 수 있다
├── orders.dbml.layout.json   # orders.dbml의 테이블 위치 (사이드바에는 표시하지 않는다)
└── sketches/
    ├── checkout-flow.excalidraw   # excalidraw.com과 같은 형식
    └── infra.drawio               # diagrams.net과 같은 형식(mxfile XML)
```

`*.dbml.layout.json`:

```json
{
  "version": 1,
  "tables": {
    "public.users": { "x": 120, "y": 80 },
    "public.orders": { "x": 480, "y": 80 }
  },
  "viewport": { "x": 0, "y": 0, "zoom": 1 }
}
```

- 키는 `스키마.테이블`입니다. 스키마를 적지 않은 테이블은 `public`입니다.
- DBML 문법에는 위치를 적을 자리가 없습니다. 2026-12-13에 DBML 문서에서 확인했으며, `DiagramView`는 테이블을 걸러 보여 주는 문법이고 위치를 저장하지 않습니다. 그래서 파일을 따로 둡니다.
- 텍스트에서 사라진 테이블의 위치도 지우지 않습니다. `users`를 고치려고 잠깐 `use`로 지웠다가 다시 쓰면, 원래 위치로 돌아와야 하기 때문입니다. 남은 항목은 자동 정렬을 실행할 때만 정리합니다.
- 레이아웃 파일이 없으면 처음 저장할 때 만듭니다.
- 3단계(M8)에서 메모 위치를 넣으며 `version` 2가 생깁니다. 메모 위치가 없으면 1 그대로 씁니다([26.2](#262-m8-erd-표시-보강)).

`*.excalidraw`는 Excalidraw의 `serializeAsJSON(elements, appState, files, "local")` 결과를 그대로 씁니다. 붙여 넣은 이미지는 excalidraw.com과 같은 방식으로 data URL 형태로 파일 안에 들어갑니다. 3단계(M9)부터 ERD에서 복사한 요소에는 `customData.daedalus`가 붙습니다([26.3](#263-m9-화이트보드-연결-유지)).

`*.drawio`는 draw.io가 자동 저장 메시지로 넘긴 `mxfile` XML을 그대로 씁니다. 압축하지 않은 XML이라 Git diff로 읽을 수 있습니다. 그림 사본이 든 `.drawio.png`·`.drawio.svg`는 내보낸 이미지로 보고 사이드바에 넣지 않습니다.

## 6. Rust 명령 계약

`src-tauri/src/`에 파일 세 개를 둡니다. 3단계에서 `workspace.rs`에 파일 관리 명령이 더해지고(M7) `git.rs`가 생깁니다(M10). 그 명령은 [26.1](#261-m7-파일-관리)과 [26.4](#264-m10-마이그레이션-sql)에 있습니다.

- `lib.rs`: 앱 시작, 명령 등록, 메뉴(직접 만든 Quit과 Edit), `quit`·`cancel_quit` 명령. 외부 URL로의 내비게이션 차단은 외부 링크가 처음 생기는 M4에서 넣는다
- `workspace.rs`: 작업 폴더 상태, 경로 검증, 목록, 읽기, 저장
- `dialogs.rs`: 폴더 선택(M1), 가져오기·내보내기 대화상자(M3)

```rust
#[derive(Serialize)]
pub struct Workspace { pub root: String, pub name: String }

#[derive(Serialize)]
#[serde(rename_all = "lowercase")]
pub enum DocKind { Erd, Board, Drawio }

#[derive(Serialize)]
pub struct DocEntry { pub path: String /* 작업 폴더 기준 상대 경로 */, pub kind: DocKind }

#[derive(Serialize)]
pub struct DocSnapshot { pub text: String, pub version: String }

#[derive(Serialize)]
#[serde(tag = "status", rename_all = "lowercase", rename_all_fields = "camelCase")] // diskVersion
pub enum SaveResult {
    Saved { version: String },
    Conflict { disk_version: Option<String> }, // None: 디스크에서 파일이 사라짐
}

// workspace.rs
#[tauri::command] fn restore_workspace(state) -> Result<Option<Workspace>, String>;
#[tauri::command] fn list_docs(state) -> Result<Vec<DocEntry>, String>;
#[tauri::command] fn read_doc(state, path: String) -> Result<Option<DocSnapshot>, String>; // None: 파일 없음
#[tauri::command] fn save_doc(state, path: String, text: String, base_version: Option<String>)
    -> Result<SaveResult, String>;

// dialogs.rs: 대화상자는 Rust가 띄운다. 프런트엔드는 임의의 경로를 넘기지 못한다.
#[tauri::command] fn pick_workspace(app, state) -> Result<Option<Workspace>, String>;
#[tauri::command] fn import_sql_file(app) -> Result<Option<ImportedFile>, String>;
    // ImportedFile { name: 확장자를 뺀 파일 이름, text }. 취소하면 None. 경로는 넘기지 않는다
#[tauri::command] fn export_file(app, request: tauri::ipc::Request<'_>)
    -> Result<Option<String>, String>; // 본문: raw 바이트, 헤더 x-name: 퍼센트 인코딩한 제안 파일 이름. 저장한 경로, 취소하면 None

// lib.rs
#[tauri::command] fn quit(app);        // 프런트엔드가 저장을 끝낸 뒤 부른다 (8.3)
#[tauri::command] fn cancel_quit(state); // 저장하지 못한 문서가 있어 종료를 취소한다. 대기 중인 5초 강제 종료가 무효가 된다
```

### 6.1 규칙

**버전.** `"{수정 시각(ns)}-{파일 크기}"` 형식의 문자열입니다. 프런트엔드는 이 값을 해석하지 않고 그대로 돌려줍니다.

**`save_doc` 충돌 규칙.**

| 기준 버전 | 디스크 상태 | 결과 |
| --- | --- | --- |
| `Some(v)` | 현재 버전이 `v` | 쓰고 `Saved` |
| `Some(v)` | 현재 버전이 `v`가 아님 | 쓰지 않고 `Conflict { Some(현재) }` |
| `Some(v)` | 파일 없음 | 쓰지 않고 `Conflict { None }` |
| `None` | 파일 없음 | 새로 만들고 `Saved` |
| `None` | 파일 있음 | 쓰지 않고 `Conflict { Some(현재) }` (새 파일이 기존 파일을 덮지 않게) |

버전 확인과 쓰기 사이에 다른 프로그램이 끼어들 여지는 남습니다. 1인용 앱이라 이 간격은 허용합니다. 앱 안의 저장끼리는 `WorkspaceState` 잠금으로 줄을 세웁니다. 읽기와 목록은 잠금을 쥐지 않습니다. 큰 폴더를 훑는 동안 저장이 밀리지 않게 하기 위해서이고, 저장이 rename으로 끝나므로 읽기가 반쯤 쓴 파일을 보지 않습니다.

**원자적 쓰기.** 같은 폴더에 `.~{이름}.{pid}.tmp`를 쓰고, `fsync` 후 원래 이름으로 `rename`합니다. 같은 볼륨 안의 `rename`은 원자적이라, 쓰는 도중에 앱이 죽어도 원본은 이전 내용 그대로 남습니다. `rename` 뒤에는 폴더도 `fsync`합니다. 그래야 직후에 전원이 꺼져도 바뀐 이름이 디스크에 남습니다. 폴더 `fsync`가 실패해도 저장 성공으로 돌려줍니다. 실패로 돌려주면 디스크는 바뀌었는데 앱은 옛 버전을 들고 있어, 다음 저장이 스스로와 충돌하기 때문입니다. 쓰기가 실패하면 임시 파일을 지웁니다. 기존 파일의 권한은 새 파일로 옮깁니다. macOS에서는 확장 속성(Finder 태그), ACL, 만든 시각도 옮깁니다. 하드 링크는 rename으로 끊깁니다(알려진 한계).

**경로 검증.** 프런트엔드가 넘긴 경로는 모두 신뢰 경계를 넘는 입력으로 보고 검사합니다.
- 절대 경로와 `..` 경로 구성요소를 거부합니다.
- 확장자는 `.dbml`, `.dbml.layout.json`, `.excalidraw`, `.drawio`만 허용합니다.
- 검사를 통과하면 `작업 폴더 + 상대 경로`로 바꿉니다.
- 문서 자체가 심볼릭 링크면 목록에서 빼고 읽기·저장도 거부합니다. 저장의 rename이 링크를 일반 파일로 바꿔, 원본과 조용히 갈라지기 때문입니다. 중간 폴더의 링크도 따라가지 않습니다(2026-12-22 변경). 목록은 원래 링크 폴더를 보여 주지 않고, 작업 폴더에 받은 남의 저장소에 폴더 밖을 가리키는 링크가 들어 있을 수 있기 때문입니다.

**목록.** 하위 폴더까지 훑되, 점(`.`)으로 시작하는 폴더와 `node_modules`는 건너뜁니다. `.dbml`, `.excalidraw`, `.drawio`만 경로순으로 돌려줍니다. 3단계(M7)에서 폴더 목록을 함께 돌려줍니다([26.1](#261-m7-파일-관리)).

**큰 바이너리.** `Vec<u8>`을 쓰면 JSON 숫자 배열로 전달되어 큰 PNG에서 느립니다. 그래서 `export_file`은 처음부터 raw 요청 본문(`tauri::ipc::Request`)으로 받습니다. 프런트엔드는 `invoke("export_file", bytes, { headers: { "x-name": encodeURIComponent(이름) } })`로 부릅니다. 헤더 값은 ASCII만 되므로 한글 이름을 인코딩하고 Rust가 되돌립니다. `ipc://` 요청이 한 번 실패하면 Tauri가 postMessage로 바꿔 바이트를 JSON 숫자 배열로 보내므로, 그 형식도 받습니다. M0에서 PNG 225KB와 SVG 707KB를 이 방식으로 저장했습니다.

**가져오기·내보내기 파일.** 둘 다 macOS 기본 대화상자에서 사용자가 고른 경로만 씁니다. 작업 폴더 밖이어도 됩니다.
- `export_file`: 쓰는 경로는 저장 대화상자의 결과뿐입니다. `x-name`은 이름 칸의 기본값으로만 쓰고, 경로 구성요소가 들어 있으면 파일 이름만 남깁니다. 덮어쓰기는 대화상자가 먼저 묻습니다.
- `import_sql_file`: `.sql` 필터를 Rust에 고정합니다. 10MB까지만 읽어(크기는 실제로 읽은 양으로 판단) 바이트로 넘깁니다. 글자로 바꾸는 일은 `sqlText.ts`가 합니다. UTF-8, SSMS가 쓰는 UTF-16, CP949를 읽고 앞의 BOM을 뗍니다. BOM이 남으면 PostgreSQL·MySQL 파서가 보이지 않는 문자에서 문법 오류를 냅니다.

## 7. 프런트엔드 구조

```text
src/
├── main.tsx              진입점. window.EXCALIDRAW_ASSET_PATH = "/"
├── api.ts                Rust 명령을 타입으로 감싼 유일한 모듈
├── app/
│   ├── App.tsx           작업 폴더, 사이드바, 탭
│   ├── Sidebar.tsx
│   ├── Tabs.tsx
│   ├── DocumentPane.tsx  확장자별 편집기 (.dbml은 ErdEditor, .drawio는 DrawioEditor, 나머지는 BoardEditor)
│   ├── DocStatus.tsx     불러오는 중·읽기 실패 화면, 충돌·저장 실패 배너
│   └── useDocument.ts    문서 1개의 읽기, 자동 저장, 충돌 상태 (DocController와 탭별 열린 문서 목록)
├── erd/
│   ├── ErdEditor.tsx     왼쪽 DBML 편집기, 오른쪽 다이어그램. 문서 두 개(.dbml, .dbml.layout.json)를 연다
│   ├── ErdDiagram.tsx    위치 상태, 새 테이블 배치, 자동 정렬, React Flow
│   ├── DbmlEditor.tsx    CodeMirror 6, 문법 색상, 오류 표시
│   ├── dbmlLanguage.ts   DBML 토크나이저 (StreamLanguage)
│   ├── model.ts          ErdModel 타입
│   ├── parse.ts          DBML 텍스트 → ErdModel 또는 오류 목록 (순수 함수)
│   ├── parse.worker.ts   parse.ts를 Web Worker에서 실행
│   ├── parseClient.ts    Worker 요청·응답 (parseInWorker)
│   ├── layout.ts         저장된 위치 병합, 새 테이블 배치, ELK 자동 정렬
│   ├── flow.ts           ErdModel + 위치 → React Flow 노드·선 (순수 함수)
│   ├── TableNode.tsx
│   ├── RefEdge.tsx
│   ├── sqlCore.ts        SQL 가져오기·내보내기 (@dbml/core)
│   ├── sql.worker.ts     sqlCore.ts와 마이그레이션을 Web Worker에서 실행
│   ├── sqlClient.ts      Worker 요청·취소 (runSql)
│   └── exportErd.ts      SQL 형식 목록, PNG·SVG
├── board/
│   ├── BoardEditor.tsx   Excalidraw 불러오기·저장·내보내기
│   └── boardFile.ts      .excalidraw 읽기 검사
├── drawio/
│   ├── DrawioEditor.tsx  draw.io iframe과 embed 메시지(열기·자동 저장·내보내기)
│   └── drawioFile.ts     열기 전 검사, 내보낸 내용 → 바이트
└── bridge/
    └── erdToBoard.ts     (2단계) ErdModel → Excalidraw 요소
public/fonts/             Excalidraw 폰트 복사본. 스크립트가 복사하며 Git에 넣지 않는다
public/drawio/            draw.io 편집기. scripts/fetch-drawio.sh가 받으며 Git에 넣지 않는다
```

DBML 컴파일러(`@dbml/parse`)의 모델 구조는 `parse.ts`만 압니다. 나머지 코드는 `ErdModel`만 봅니다. 라이브러리가 바뀌어도 고칠 곳이 한 곳입니다.

### 7.1 핵심 타입과 시그니처

```ts
// api.ts
export type DocKind = "erd" | "board" | "drawio";
export interface DocEntry { path: string; kind: DocKind }
export interface DocSnapshot { text: string; version: string }
export type SaveResult =
  | { status: "saved"; version: string }
  | { status: "conflict"; diskVersion: string | null };

// app/useDocument.ts
// 충돌 중에도 편집기는 화면에 남아야 한다(내 입력을 잃지 않게). 그래서 충돌을 "열린 문서의 동기화 문제"로 둔다.
export type SyncProblem =
  | { kind: "conflict"; diskVersion: string | null } // 자동 저장을 멈춘다. null: 디스크에서 사라짐
  | { kind: "saveFailed"; message: string };          // 다음 입력이나 flush에서 다시 시도한다
export type DocState =
  | { status: "loading" }
  | { status: "loadFailed"; message: string }
  | { status: "open"; initial: string | null; revision: number; problem: SyncProblem | null }; // initial null: 파일 없음

export class DocController {          // React와 떼어 둔 상태 기계. Vitest로 검사한다
  schedule(text: string): void;       // 0.5초 디바운스 후 저장
  flush(): Promise<void>;             // 대기 중인 저장을 즉시 실행 (탭 닫기, 앱 종료)
  reloadFromDisk(): Promise<void>;    // 충돌 해결: 디스크 내용 사용
  overwriteDisk(): Promise<void>;     // 충돌 해결: 내 내용으로 덮어쓰기
  checkDisk(): Promise<void>;         // 포커스를 받을 때 앱 밖 변경 확인 (8.2)
  readonly hasUnsaved: boolean;
}
// tab: 문서가 속한 탭. ERD 탭은 텍스트와 위치 파일 두 문서를 같은 탭으로 연다
export function useDocument(path: string, tab?: string): { state: DocState; doc: DocController };
// 앱 전체에 걸친 일(종료, 포커스, 탭 닫기)을 위해 열린 문서를 탭과 함께 모은다.
export function flushTab(tab: string): Promise<void[]>;
export function isTabUnsaved(tab: string): boolean;
export function flushAll(): Promise<void[]>;
export function unsavedTabs(): string[];
export function checkAllDocs(): void;

// erd/model.ts
export type TableId = string; // "schema.table"
export interface ErdColumn {
  name: string; type: string;
  pk: boolean; notNull: boolean; unique: boolean; increment: boolean;
  note?: string;
}
export interface ErdTable {
  id: TableId; schema: string; name: string;
  headerColor?: string; note?: string;
  columns: ErdColumn[];
}
export type Cardinality = "1" | "0..1" | "*" | "0..*"; // DBML 기호를 그대로 쓴다. 관계선 라벨도 이 값이다
export interface ErdRefEnd { table: TableId; columns: string[]; cardinality: Cardinality }
export interface ErdRef { id: string; ends: [ErdRefEnd, ErdRefEnd] }
export interface ErdModel { tables: ErdTable[]; refs: ErdRef[] }

// erd/parse.ts
export interface DbmlDiagnostic {
  from: { line: number; column: number };
  to: { line: number; column: number };
  message: string;
}
export type ParseResult =
  | { ok: true; model: ErdModel }
  | { ok: false; diagnostics: DbmlDiagnostic[] };
export function parseDbml(text: string): ParseResult;

// erd/layout.ts
export interface XY { x: number; y: number }
export interface Size { width: number; height: number }
export interface LayoutFile { version: 1; tables: Record<TableId, XY>; viewport?: XY & { zoom: number } }
export const EMPTY_LAYOUT: LayoutFile;
// 없거나 빈 파일은 EMPTY_LAYOUT. 읽을 수 없으면(JSON이 아님, 병합 충돌 표시, version ≠ 1) null. 유한한 좌표와 zoom > 0만 받는다
export function parseLayout(text: string | null): LayoutFile | null;
export function serializeLayout(layout: LayoutFile): string;    // 키 정렬, 정수 좌표. Git diff가 작게
export function estimateSize(table: ErdTable): Size;            // React Flow가 재기 전 크기 추정
export function placeNewTables(model: ErdModel, saved: Record<TableId, XY>, sizes: Record<TableId, Size>): Record<TableId, XY>;
export function autoLayout(model: ErdModel, sizes: Record<TableId, Size>): Promise<Record<TableId, XY>>;

// erd/flow.ts
export function toFlow(model: ErdModel, positions: Record<TableId, XY>): { nodes: TableFlowNode[]; edges: RefFlowEdge[] };
// 내용이 같은 노드·선은 이전 객체를 돌려준다. React Flow가 같은 객체는 다시 재거나 그리지 않는다
export function keepUnchanged<T extends { id: string }>(prev: T[], next: T[], same: (a: T, b: T) => boolean): T[];

// erd/exportErd.ts
export type SqlDialect = "postgres" | "mysql" | "mssql" | "oracle";
export type SqlSource = SqlDialect | "snowflake";
// erd/sqlCore.ts (@dbml/core는 처음 쓸 때 동적 import). 화면은 runSql로 Worker에서 부른다
export function dbmlToSql(dbml: string, dialect: SqlDialect): Promise<string>;
export function sqlToDbml(sql: string, source: SqlSource): Promise<string>; // 테이블이 없으면 오류
export function renderErdImage(viewport: HTMLElement, bounds: Rect, kind: "png" | "svg"): Promise<Uint8Array>;
// 오류는 "n번째 줄: 문구" 한 줄로 바꾸고 200자에서 자른다(ANTLR 오류는 기대 토큰 목록이 수백 개다)

// erd/parseClient.ts
export function parseInWorker(text: string): Promise<ParseResult>; // Worker가 죽으면 오류 결과로 끝내고 다음 요청에 새로 띄운다
```

## 8. 주요 흐름

### 8.1 자동 저장과 충돌

```mermaid
sequenceDiagram
  participant E as 편집기
  participant D as useDocument
  participant R as save_doc (Rust)
  participant F as 디스크
  E->>D: schedule(text)
  Note over D: 0.5초 동안 추가 입력이 없으면 저장 (쉬지 않아도 0.8초마다, 43.2절)
  D->>R: save_doc(path, text, baseVersion)
  R->>F: 현재 버전 읽기
  alt 현재 버전 = baseVersion
    R->>F: 임시 파일 쓰기 → fsync → 버전 다시 확인 → rename
    R-->>D: saved(newVersion)
    D->>D: baseVersion = newVersion
  else 다름 (앱 밖에서 수정됨)
    R-->>D: conflict(diskVersion)
    D->>E: 충돌 배너 표시
    Note over E: "디스크 내용 불러오기" 또는 "내 내용으로 덮어쓰기"
  end
```

- 저장은 문서마다 한 번에 하나만 실행합니다. 저장 중에 들어온 입력은 다음 저장으로 넘깁니다.
- 충돌 상태에서는 자동 저장을 멈춥니다. 사용자가 고르기 전에는 디스크를 건드리지 않습니다.

### 8.2 앱 밖에서 바뀐 파일

- 앱 창이 다시 포커스를 받으면, 열린 문서마다 `read_doc`으로 디스크 버전을 확인합니다.
- 디스크가 바뀌었고 저장하지 않은 입력이 없으면, 보이던 내용을 이전 버전에 남긴 뒤 조용히 다시 불러옵니다([43.2](#432-저장과-앱-밖에서-바뀐-내용)). 이때 `revision`을 올려 편집기를 새로 마운트합니다. 실행 취소 기록은 사라집니다.
- 디스크가 바뀌었는데 저장하지 않은 입력이 있으면 충돌 배너를 띄웁니다.
- 사이드바 목록도 이때 새로 읽습니다.

파일 감시자(Rust `notify`)는 MVP에 넣지 않습니다. 포커스 확인과 저장 시점의 충돌 검사만으로도 덮어쓰기를 막을 수 있습니다.

### 8.3 앱 종료와 탭 닫기

종료 경로는 세 가지이고, 모두 열린 문서를 `flush()`한 뒤에 끝나야 합니다. 동작은 M0에서 확인했습니다.

| 경로 | 처리 |
| --- | --- |
| 탭 닫기 | 그 탭에 속한 문서(ERD는 텍스트와 위치 파일)를 모두 `flush()`한 뒤 탭을 없앤다 |
| 창 닫기 버튼 | `onCloseRequested` 처리기에서 모두 `flush()`한다. Tauri는 처리기의 비동기 작업이 끝날 때까지 기다린 뒤 창을 없앤다. 창을 없애려면 capability에 `core:window:allow-destroy`가 있어야 한다. 없으면 처리기가 끝난 뒤 오류가 나고 창이 닫히지 않는다 |
| Cmd+Q | Tauri 기본 메뉴의 Quit은 `CloseRequested`·`ExitRequested` 없이 곧바로 `Exit`한다. 그래서 기본 메뉴를 쓰지 않는다. 직접 만든 Quit 메뉴(`CmdOrCtrl+Q`)가 `flush-and-quit` 이벤트를 보낸다. 프런트엔드는 받자마자 `cancel_quit`으로 응답해 5초 강제 종료를 끄고, 모두 `flush()`한 뒤 `quit` 명령을 부른다. 강제 종료는 프런트엔드가 응답하지 못할 때만 돈다. 응답부터 하는 이유는 저장이 5초보다 오래 걸릴 때 강제 종료가 그 저장을 끊지 않게 하기 위해서다(M1 독립 검토). 저장이 끝나지 않으면 저장하지 않고 끌지 묻는다([43.2](#432-저장과-앱-밖에서-바뀐-내용)) |
| Dock의 "종료", 로그아웃·재시동 | **저장 없이 곧바로 끝난다(M1 실측).** tao 0.37.3(이 프로젝트의 `Cargo.lock`, 0.38.0도 같음)의 macOS 앱 델리게이트에는 `applicationShouldTerminate:`가 없고 `applicationWillTerminate:`에서 바로 `Exit`한다. 사람이 Dock 메뉴를 고르는 데는 0.5초보다 오래 걸리므로 보통은 자동 저장이 먼저 끝난다. 잃는 것은 충돌을 해결하지 않은 채 남은 내 입력이다. 디스크 파일은 깨지지 않는다([14절](#14-위험과-대안)) **M12부터 저장하지 못한 내용은 복구본으로 남아 다음 실행에 다시 열린다([31.2](#312-m12-입력-보호)). 마지막 1초 안의 입력만 잃는다.** |

탭 닫기와 종료는 `flush()`를 최대 세 번 반복합니다. 텍스트를 저장하는 사이 파싱이 끝나 위치 파일에 새 저장이 생길 수 있기 때문입니다(M2 독립 검토).

저장하지 못한 문서(충돌, 저장 실패, 끝나지 않는 저장)가 있으면 바로 끄지 않고, 문서 이름과 함께 저장하지 않고 끌지 묻습니다([43.2](#432-저장과-앱-밖에서-바뀐-내용)). 창 닫기는 `event.preventDefault()`로 막고, Quit 메뉴는 `cancel_quit`으로 5초 강제 종료를 취소합니다. 그 문서 탭을 보여 줍니다. 폴더를 바꿀 때도 같은 확인을 거친 뒤, 탭을 모두 닫고 나서 대화상자를 엽니다. 열린 문서가 새 폴더의 같은 상대 경로에 저장되지 않게 하기 위해서입니다.

기본 메뉴를 바꾸면 Edit 메뉴도 직접 넣어야 합니다(실행 취소, 다시 실행, 잘라내기, 복사, 붙여넣기, 모두 선택). macOS WebView는 Edit 메뉴를 통해 Cmd+C/V를 처리하기 때문입니다.

### 8.4 DBML에서 ERD까지

1. 입력이 멈추고 0.25초 뒤 Web Worker에서 `parseDbml`을 실행합니다. 테이블 200개(1,800줄)에서 파싱이 약 100ms 걸려(M2 측정) 메인 스레드에서 돌리면 입력이 끊기기 때문입니다. 늦게 도착한 이전 요청의 결과는 버립니다.
2. 성공하면 `ErdModel`을 바꿉니다. 실패하면 마지막으로 성공한 다이어그램을 그대로 두고, 오류를 CodeMirror lint 표시와 편집기 아래 한 줄 요약으로 보여 줍니다. 다이어그램 위에는 "마지막으로 성공한 그림"이라는 표시가 붙습니다. `@dbml/parse`는 TablePartial(`~이름`)을 테이블에 합치지 않으므로 `parse.ts`가 열, 인덱스, 머리글 색, partial 열의 인라인 관계를 합칩니다.
3. 위치를 정합니다.
   - 위치 파일을 읽을 수 없으면(병합 충돌 표시, JSON 오류, 다른 `version`) 다이어그램 대신 안내를 띄웁니다. "새로 배치해 덮어쓰기"를 누르기 전에는 저장하지 않습니다. 없거나 빈 파일은 빈 배치로 읽습니다. 열기만 해도 자동 정렬 결과가 사람이 정한 배치를 덮던 문제를 막습니다(M2 독립 검토).
   - 모델의 테이블 중 위치가 있는 것이 하나도 없으면 ELK로 전체를 정렬합니다.
   - 위치가 없는 새 테이블만 있으면, 기존 테이블 묶음 아래에 줄지어 놓습니다. 기존 배치는 움직이지 않습니다.
   - 이렇게 정한 위치는 바로 레이아웃 파일에 저장합니다. 텍스트에서 사라진 테이블의 위치는 지우지 않고 남겨 둡니다. 잠깐 지웠다 되살린 테이블이 제자리로 돌아오게 하기 위해서입니다. 자동 정렬 버튼을 누를 때 정리합니다.
   - 이 규칙은 모델이 바뀔 때와 위치가 바뀔 때 모두 돕니다. 정렬 되돌리기가 정렬 뒤 추가한 테이블의 위치를 지워도 다시 놓입니다.
4. `toFlow`로 노드와 선을 만들고, `keepUnchanged`로 바뀌지 않은 테이블과 선은 이전 객체를 그대로 넘깁니다. 한 글자 고칠 때마다 200개 노드를 모두 다시 그리면 메인 스레드가 한 번에 73ms 막혔고, 객체를 재사용하자 12~15ms가 되었습니다(M2 측정).
5. 드래그가 끝나거나, 화살표 키로 테이블을 옮기거나, 화면을 옮기면 위치 상태를 바꾸고 레이아웃 파일을 `useDocument`로 자동 저장합니다. 화살표 키 이동에서는 React Flow가 `onNodeDragStop`을 부르지 않으므로 `dragging: false`인 위치 변경을 저장 신호로 씁니다. 위치 파일을 다시 읽어 다이어그램이 새로 마운트되면, 옛 인스턴스의 늦은 저장(끝나지 않은 정렬, 화면 이동 끝 이벤트)은 버립니다.

텍스트와 위치는 문서를 따로 엽니다(`useDocument(path)`, `useDocument(path + ".layout.json", path)`). 버전과 충돌 배너도 따로 가집니다. 한쪽을 디스크에서 다시 읽어도 다른 쪽 상태는 그대로입니다. 두 문서는 같은 탭에 속해, 탭을 닫거나 앱을 끌 때 함께 저장됩니다.

**자동 정렬 버튼**은 ELK로 모든 위치를 다시 계산합니다. 정렬과 손으로 옮긴 것은 모두 여러 단계로 되돌리고 다시 할 수 있습니다([43.6절](#436-큰-erd와-키보드)). ELK에는 React Flow가 측정한 실제 노드 크기를 넘기고, 아직 재지 못한 노드는 열 수로 추정합니다. ELK는 처음 열 때와 버튼을 누를 때만 돌고, Worker에서 계산합니다. M2에서는 테이블 200개가 46~124ms라 메인 스레드에 두었지만, 관계가 얽히면 200개도 1.3~3.0초가 걸렸습니다([43.6절](#436-큰-erd와-키보드)). ELK에는 열 단위 연결점(포트) 없이 테이블 사이 선만 넘깁니다. 결과가 읽기 어려워지면 포트를 넘깁니다.

## 9. ERD 렌더링

- **테이블 노드**: 머리글에 테이블 이름과 `headerColor`가 들어갑니다. 스키마가 `public`이 아니면 `스키마.테이블`로 씁니다. 행마다 열 이름, 타입, PK·NOT NULL·UNIQUE 표시가 있습니다. 테이블 메모는 마우스를 올리면 보입니다.
- **연결점**: 각 열의 왼쪽과 오른쪽에 연결점(handle)을 둡니다. 관계선은 테이블이 아니라 열과 열을 잇습니다.
- **관계선**: 두 테이블의 가로 위치를 비교해 가까운 쪽 연결점을 고릅니다. 양 끝에 DBML 관계 기호(`1`, `0..1`, `*`, `0..*`)를 그대로 붙입니다. 까마귀발 표기는 넣지 않습니다.
- **enum**: 별도 노드로 그리지 않고 열 타입 이름으로만 보여 줍니다.
- **테마**: 컴퓨터의 밝기 설정을 따릅니다. 내보낸 이미지는 늘 밝은 색입니다([37절](#37-어두운-화면-2026-12-23)). 오른쪽 아래 React Flow 링크는 `proOptions.hideAttribution`으로 숨깁니다. 누르면 WebView가 외부 페이지로 이동하기 때문입니다(MIT 라이선스라 숨겨도 된다).
- **이미지 내보내기**: React Flow 예제와 같은 방식입니다. `getNodesBounds`로 모든 노드의 범위를 잡고, 그 다이어그램의 `.react-flow__viewport`를 40px 여백만큼 옮겨 `html-to-image`의 `toSvg`로 그립니다. 화면 이동·확대와 무관하게 전체가 담깁니다. 글꼴은 시스템 글꼴이라 받아 오지 않습니다(`skipFonts`).
  - **흰 바탕**: SVG 맨 앞에 그림 전체를 덮는 흰 사각형을 넣습니다. `html-to-image`의 `backgroundColor`는 옮긴(translate) 요소 자체에 칠해져, 옮긴 만큼 가장자리가 투명하게 남았습니다(M3, 테이블 200개 PNG의 위·왼쪽 29px). PNG도 이 SVG로 그리므로 함께 해결됩니다.
  - **보이지 않는 요소 제외**: 연결점(`opacity: 0`)과 관계선의 클릭 영역은 그림에서 뺍니다. `html-to-image`는 요소마다 계산된 스타일 395개를 모두 복사해 요소 하나가 SVG에서 약 9KB가 됩니다(WKWebView 측정). 테이블 200개면 이 둘만으로 요소가 약 2,400개 늘어납니다.
  - **PNG**: SVG data URL을 `<img>`로 불러 캔버스에 그립니다. 배율은 2배, 단 픽셀 수가 6,400만을 넘으면 낮춥니다. `html-to-image`의 `toBlob`을 쓰지 않는 이유는 둘입니다. SVG를 한 번 더 만들고, 그리기 실패를 `Event` 그대로 넘겨 "[object Event]"가 보였습니다.
  - **PNG 한계**: WKWebView는 약 64MB가 넘는 data URL을 `<img>`로 불러오지 못합니다(53.5MB 성공, 66.8MB 실패). Blob URL은 크기 제한이 없지만, foreignObject SVG를 Blob URL로 그린 캔버스는 오염되어 `toBlob`이 SecurityError를 냅니다(data URL은 괜찮음). 그래서 그보다 큰 다이어그램은 PNG 대신 SVG를 권하는 안내를 띄웁니다. 캔버스 크기 자체는 2900×21900까지 됐습니다.
  - **패딩 단위**: M0에서 `padding 0.1`을 줬는데도 양 끝 테이블이 잘렸습니다. 원인은 M2에서 찾았습니다. React Flow 13(`@xyflow/system` 1.0)은 숫자 padding을 픽셀로 읽어 `Math.floor(0.1)`, 곧 0px가 됩니다. `"40px"`나 `"10%"`처럼 단위를 붙여 씁니다. `fitView`도 같습니다.
- **SQL**
  - 내보내기: `exporter.export(text, "postgres" | "mysql" | "mssql" | "oracle")`. 다이어그램 도구막대에서 방언을 고릅니다. 파싱에 성공한 상태에서만 누를 수 있고, 저장을 기다리지 않고 편집기의 지금 텍스트를 씁니다. 기본 파일 이름은 `문서이름.sql`입니다.
  - 가져오기: `importer.import(sql, 형식)`. 사이드바의 "SQL 가져오기"가 파일을 고르게 한 뒤 형식(PostgreSQL 기본, MySQL, SQL Server, Oracle, Snowflake)과 새 문서 이름(SQL 파일 이름이 기본값)을 받습니다. 현재 문서를 덮지 않고 새 `.dbml`을 만듭니다. 같은 이름이 있으면 `save_doc` 충돌 규칙으로 거부합니다. 오류나 테이블이 없는 SQL(`importer`가 빈 문자열을 돌려줌)은 알림으로 보여 주고 폼을 열어 둡니다.

## 10. 화이트보드

```tsx
// src/board/BoardEditor.tsx (M4, Excalidraw 올림에서 고침)
// 보이는 탭에서만 띄운다. initial은 처음엔 파일을 복원해 삭제된 요소를 뺀 장면, 탭에 돌아오면 떠날 때의 장면(화면 위치 포함)
const savedKey = useRef(sceneKey(initial.elements, initial.appState, initial.files));

<Excalidraw
  initialData={initial}
  onExcalidrawAPI={setBoard}
  onChange={(elements, appState, files) => {
    const live = elements.filter((e) => !e.isDeleted); // 삭제된 요소는 파일에도, 탭에 돌아올 장면에도 넣지 않는다
    // onChange는 선택·스크롤에도 불린다. 파일에 남는 것이 바뀌었을 때만 저장한다.
    const key = sceneKey(elements, appState, files); // hashElementsVersion + 배경색·격자 + 파일 수
    if (key === savedKey.current) return;
    savedKey.current = key;
    doc.schedule(() => serializeAsJSON(live, appState, files, "local")); // 저장하는 순간에 한 번만 직렬화
  }}
  onLinkOpen={(element, event) => event.preventDefault() /* 요소 링크만 setViewport로 따라간다 */}
  UIOptions={{ canvasActions: { loadScene: false, saveToActiveFile: false, export: false, saveAsImage: false } }}
>
  <MainMenu>{/* 검색, 도움말, 캔버스 지우기, 배경색. 소셜 링크·협업 항목은 뺀다 */}</MainMenu>
</Excalidraw>
```

- **읽기와 저장**:
  - `parseBoard`(`boardFile.ts`)는 빈 파일을 빈 보드로 엽니다. JSON이 아니거나 `type`이 `excalidraw`가 아니면 null을 돌려줍니다.
  - 그다음 `restoreElements`·`restoreAppState`가 복원합니다. 요소 형식이 틀리면(`elements: [null]`, 점이 없는 선) 예외를 던지고, 이 버전이 모르는 요소 종류는 조용히 버립니다. 75,000px를 넘는 선·화살표처럼 다루지 못하는 요소는 삭제 표시합니다. 그래서 예외를 잡고, 지워지지 않았던 요소가 버려지거나 새로 삭제 표시되면 열지 않습니다. 그대로 열면 다음 저장에서 그 요소가 사라지기 때문입니다. 빈 글자와 크기 0인 도형은 Excalidraw가 원래 지우는 것이라 세지 않습니다.
  - 복원할 때 보이지 않는 요소를 삭제 표시하고(`deleteInvisibleElements`), 삭제된 요소는 편집기에 넘기지 않습니다. 이 Excalidraw는 띄울 때마다 크기 0인 도형의 버전을 올리므로, 넘기면 파일을 열기만 해도 저장됩니다(25절).
  - 열지 않는 파일은 편집기 대신 이유를 보여 주고, 덮어쓰지 않습니다. 보드는 다시 만들 수 없기 때문입니다. 앱 밖에서 고치고 돌아오면 다시 읽습니다.
  - `serializeAsJSON(..., "local")`은 appState 중 배경색, 격자 설정, 다중 선택 잠금만 남깁니다. 변경 키는 요소 해시와 배경색·격자 설정을 봅니다. 다중 선택 잠금은 요소의 `locked`·`groupIds`도 함께 바꾸므로 요소 해시로 잡힙니다. 파일을 열기만 하고 고치지 않으면 저장하지 않습니다.
  - 이 Excalidraw의 `serializeAsJSON`은 삭제한 요소도 `isDeleted`로 남깁니다. 지운 내용이 파일에 남지 않게 저장할 때 삭제된 요소를 뺍니다. 그래서 파일은 0.18.1 때와 같습니다.
  - `useDocument.schedule`은 문자열 대신 함수도 받습니다. 그리는 동안 `onChange`가 계속 오므로, 직렬화는 디바운스가 끝나 저장하는 순간에 마지막 장면으로 한 번만 합니다. 함수가 실패하면 저장 실패 배너로 보여 주고 다음 입력에서 다시 시도합니다.
- **보이는 탭에서만 띄우기**(M4 검토): Excalidraw는 확인 대화상자 상태를 모듈 전역 저장소에 두고 `keyup`을 `document`에서 받습니다. 그래서 보드 탭 여러 개를 모두 띄워 두면, 한 보드에서 "캔버스 초기화"를 눌렀을 때 숨은 보드도 각자 확인 대화상자를 띄우고, 확인하면 다른 보드가 지워질 수 있습니다. 숨은 보드가 다른 탭의 키 입력에 반응해 파일을 다시 쓰기도 합니다. 그래서 `<Excalidraw>`는 보이는 탭에서만 띄웁니다. `useDocument`는 계속 살아 있어 대기 중인 저장은 그대로 돕니다. 탭을 떠날 때의 장면과 화면 위치(스크롤·확대)는 `BoardEditor`가 기억했다가 돌아오면 넘깁니다. 대가로 탭을 오가면 그 보드의 실행 취소 기록이 사라집니다.
- **링크**: Excalidraw는 `/`로 시작하는 링크를 같은 창(`_self`)으로 엽니다. 앱 주소 안이라 이동 차단을 통과하고, 앱이 다시 로드되면서 탭과 저장하지 않은 내용이 사라집니다. `onLinkOpen`에서 모든 링크 이동을 막고, 보드 안 요소 링크만 `setViewport`로 따라갑니다. 다른 링크는 "링크는 앱 안에서 열지 않습니다"를 보여 줍니다. 웹사이트로 가는 단추(도움말의 링크 4개, 라이브러리 찾기)는 `App.css`에서 숨깁니다. 도움말 링크는 창의 초점을 받는 자리라 `display: none`을 쓰면 Esc로 닫히지 않아 높이만 접습니다.

- **폰트**: Excalidraw는 기본적으로 CDN에서 폰트를 받습니다.
  - `node_modules/@excalidraw/excalidraw/dist/prod/fonts` **폴더째로** `public/fonts`에 복사합니다. Excalidraw는 `EXCALIDRAW_ASSET_PATH` 기준으로 `./fonts/<글꼴>/...` 경로를 요청하므로, 설치 문서의 "폴더 내용을 복사" 표현과 달리 `fonts` 폴더가 있어야 합니다.
  - `window.EXCALIDRAW_ASSET_PATH = "/"`는 Excalidraw 모듈보다 먼저 실행되는 별도 모듈(`assetPath.ts`)에서 설정하고, `main.tsx`가 가장 먼저 import합니다. CSP 때문에 인라인 스크립트로는 넣을 수 없습니다.
  - 복사는 `dev`·`build` 스크립트 앞에 `copy-fonts`를 붙여서 합니다. pnpm은 `pre*` 스크립트를 기본으로 실행하지 않을 수 있기 때문입니다.
  - Excalidraw는 로컬 주소 뒤에 `esm.sh` CDN 대체 주소를 늘 덧붙입니다. CSP가 이 주소를 막으므로, 앱을 시작할 때 `font-src` 위반 보고가 약 230건 생깁니다. 실제 요청은 나가지 않고, 손글씨 폰트와 한글 폰트는 로컬에서 로드됩니다(M0). 진단 로그는 이 알려진 위반을 걸러야 진짜 위반이 묻히지 않습니다.
  - `public/fonts`는 복사본이라 `.gitignore`에 넣었습니다(13MB).
  - **SVG 내보내기의 글꼴**(M4): Excalidraw는 SVG에 글꼴을 넣으려고 `fetch`로 글꼴 파일을 받습니다. 그래서 CSP `connect-src`에 `'self'`가 필요합니다. 그다음 쓰인 글자만 남기는 축소(subsetting)를 wasm으로 하는데, 이 글루 코드가 `new Function(...)`을 써서 `'unsafe-eval'`이 있어야 돕니다. `'wasm-unsafe-eval'`만으로는 부족했습니다. 임의 JS 실행을 열지 않기로 하고 축소를 포기했습니다. Excalidraw는 축소에 실패하면 글꼴 파일을 통째로 넣습니다. 한글이 들어간 작은 보드의 SVG가 약 446KB였습니다(Xiaolai 조각 5개, 각 약 80KB). 외부 주소는 0개였습니다. Excalidraw를 올리고 워커 청크를 고친 뒤에는 축소가 워커에서 됩니다. Tauri는 `.html` 응답에만 CSP 헤더를 붙이므로 워커 스크립트는 CSP 밖에서 돕니다. 그곳의 `new Function`은 Emscripten 접착 코드가 wasm 심볼 이름(`[a-zA-Z0-9_$]`로 거름)으로 함수 이름을 붙일 때만 쓰고, 보드 내용은 글자 코드로만 넘어갑니다. 페이지 CSP에는 여전히 `'unsafe-eval'`이 없습니다(25절).
- **내장 메뉴 끄기**: 열기·저장·내보내기 메뉴는 브라우저 다운로드와 파일 API를 씁니다. WebView에서는 제대로 동작하지 않을 수 있어 `UIOptions`로 끕니다. 대신 상단 도구막대에 "PNG 내보내기"와 "SVG 내보내기"를 둡니다. 둘 다 `exportScene` 결과를 `export_file`로 저장합니다. SVG는 `outerHTML`이 줄바꿈 없는 공백을 XML에 없는 `&nbsp;`로 쓰므로 U+00A0으로 바꿔 저장합니다. Excalidraw의 `serializeSvg`와 같은 처리입니다.
- **미니맵**(Excalidraw 올림): 이 Excalidraw는 아래 도구막대에 미니맵 버튼이 있습니다. 0.18.1에는 없던 기능입니다. 백그라운드 화면 제어로 확인할 때 켜도 빈 칸만 보여 한때 `ui={{ disabled: { minimap: true } }}`로 껐다가, 원인을 확인하고 다시 켰습니다. 빈 칸은 앱 결함이 아니라 확인 조건 탓이었습니다. 창이 보이지 않으면 WebKit이 `requestAnimationFrame`을 멈추는데, 미니맵은 rAF로만 그립니다. 본 캔버스는 rAF 없이 그려져 정상으로 보였습니다. 앱 빌드에서 미니맵 워커가 앱 진입 파일을 불러와 실패하던 문제는 아래 "워커 청크"로 고쳤습니다(25절).
- **워커 청크**(Excalidraw 올림): Excalidraw의 워커 파일(미니맵, 글꼴 축소)은 자기 주소로 워커를 띄웁니다. 이 파일들이 Excalidraw 본체와 함께 쓰는 작은 도우미(`chunk-SRAX5OIU` esbuild 보조 함수, `chunk-A66AFZZU` 환경 값)를 rolldown이 앱 진입 파일에 합치면, 워커가 앱 전체를 실행하다 `document` 오류로 멈춥니다. `vite.config.ts`의 `build.rolldownOptions.output.codeSplitting.groups`로 두 도우미를 `excalidraw-worker-shared` 청크로 뗍니다. 같은 파일의 `workersStayOffEntry` 플러그인은 `*-worker.chunk-*` 파일이 앱 진입 파일을 (간접으로라도) 불러오면 빌드를 멈춥니다. Excalidraw를 올려 청크 이름이 바뀌면 이 검사가 먼저 알려 줍니다.
- **라이브러리**: Excalidraw 라이브러리 패널의 가져오기(`.excalidrawlib` 파일 선택)를 그대로 쓰고, `useHandleLibrary`로 localStorage(`daedalus.excalidraw.library`)에 보관합니다.
  - 라이브러리는 문서가 아니라 앱 전체의 것입니다. Excalidraw는 저장 직전에 목록을 다시 읽고 바뀐 항목만 반영하므로, 보드 탭 여러 개가 서로의 추가를 지우지 않습니다.
  - 다른 탭에서 추가한 항목은 이 탭을 다시 열어야 보입니다. 즉시 동기화가 필요해지면 `storage` 이벤트로 `updateLibrary`를 부릅니다.
  - 패널의 "라이브러리 둘러보기"는 외부 사이트를 새 창으로 엽니다. 새 창은 열리지 않습니다([11절](#11-오프라인과-보안)).
- **2단계 복사**: `erdToBoard`가 테이블 상자와 화살표를 Excalidraw 요소 골격(skeleton)으로 만듭니다. `convertToExcalidrawElements`로 요소를 만들어 새 `.excalidraw` 파일로 저장합니다. 화살표는 열이 아니라 테이블 단위로 잇습니다.
  - 파일은 `.dbml`과 같은 폴더에 `<이름>.excalidraw`로 만듭니다. 같은 이름이 있으면 `<이름> 2`, `<이름> 3`…으로 넘어갑니다. 기준 버전 없이 저장하면 있는 파일을 덮어쓰지 않는 계약([6절](#6-rust-명령-계약))에 기댑니다.
  - `convertToExcalidrawElements`는 화살표를 상자에 묶기만 하고 위치는 계산하지 않습니다. 그래서 `erdToBoard`가 화살표 끝점을 상자 테두리 위에 직접 정합니다.
  - 자기 참조 관계는 상자 윗면의 고리로 그리고, 상자·이름표와 한 그룹으로 묶습니다. Excalidraw는 상자를 옮길 때 묶인 화살표의 끝점만 옮겨, 꺾인 고리가 일그러지기 때문입니다.

### 10.1 draw.io

```tsx
// src/drawio/DrawioEditor.tsx (M5). 탭마다 iframe 하나. 메시지는 JSON 문자열이고, e.source가 이 탭의 iframe일 때만 받는다.
// 탭이 처음 보일 때 띄운다(숨은 탭에서 다시 읽으면 보일 때까지 기다린다).
<iframe src="/drawio/index.html?embed=1&proto=json&spin=1&stealth=1&lockdown=1&pwa=0&plugins=0&math=0&noSaveBtn=1&noExitBtn=1&saveAndExit=0&suppressNewWindows=1&lang=ko" />
// init     → EditorUi.prototype.handleError를 감싼 뒤 {action:"load", xml, title, autosave:1, exportProtocol:1}
//            두 번째 init(iframe이 스스로 다시 로드됨)이면 저장을 멈춘다
// load     → 그 사이 handleError가 불리지 않았을 때만 저장을 허용한다
// autosave → doc.schedule(xml)   (save도 같다)
// export   → export_file(exportBytes(data), 문서 이름 + 확장자)
// openLink → "링크는 앱 안에서 열지 않습니다" (draw.io가 링크를 연 뒤에 보내는 통지)
```

- **편집기 받기**: jgraph/drawio 릴리스의 `draw.war`(v32.8.3, 54.5MB)를 `scripts/fetch-drawio.sh`가 받아 SHA-256을 확인하고 `public/drawio`에 풉니다.
  - embed 모드에서 쓰지 않는 것은 빼고 풉니다. 서버 설정, 템플릿, 수식(math4), 플러그인, 개발용 소스, 뷰어, Mermaid·PlantUML, 클라우드 연동, 한국어 외 언어 파일, 다른 페이지, 서비스 워커입니다. 146MB가 47MB가 됩니다.
  - `dev`·`build`가 먼저 실행하고, `public/drawio/VERSION`이 같으면 건너뜁니다. 그래서 네트워크는 처음 빌드할 때만 필요합니다. `public/fonts`처럼 `.gitignore`에 넣었습니다.
- **nonce 문제와 CSP**: Tauri는 빌드할 때 HTML 안의 `<style>`에 nonce를 달고, 그 nonce를 CSP `style-src`에 넣습니다. CSP에 nonce가 있으면 브라우저는 `'unsafe-inline'`을 무시하므로 draw.io가 쓰는 style 속성이 막힙니다(tauri-codegen·tauri-utils 소스 확인).
  - draw.io `index.html`의 인라인 `<style>` 하나를 `styles/daedalus-splash.css`로 빼서 nonce가 생기지 않게 했습니다. 스크립트는 원래 `src`로만 불러옵니다. 인라인 `<style>`이나 `<script>`가 남으면 받기 스크립트가 실패합니다.
  - 그래서 CSP는 바꾸지 않았습니다. draw.io도 `'unsafe-eval'` 없이 돕니다(drawio-desktop의 CSP와 같음). M5에서 실제 앱에 진단 코드를 넣어 열기·편집·탭 전환·새 문서 동안 CSP 위반과 JS 오류가 0건임을 확인했습니다.
  - `math=0`은 수식 스크립트를 받지 않게 합니다. `pwa=0`은 서비스 워커를 끕니다. `stealth=1`·`lockdown=1`은 클라우드 연동과 외부 이미지 주소를 끕니다. 남은 외부 요청은 CSP가 막습니다.
- **같은 출처 iframe**(M5부터 0.1.6까지): draw.io를 앱과 같은 출처에서 띄워, 그 안의 스크립트도 앱의 명령을 부를 수 있었습니다. 다음 버전부터 다른 출처로 떼어 놓았습니다. 방법과 이유는 [43.3절](#433-drawio를-다른-출처에-떼어-놓기)에 있습니다. 아래에서 앱이 draw.io 함수를 감싼다고 한 일은 이제 그 창 안에서 도는 `src/drawio/frame.ts`가 합니다.
- **링크**(M5 검토): draw.io는 링크를 먼저 열고 나서 `openLink`를 보냅니다. 그래서 앱의 안내만으로는 막지 못합니다.
  - 잠긴 셀이나 보기 모드에서 상대 경로 링크를 누르면 draw.io는 `_top`으로 엽니다. `tauri://localhost`의 다른 경로라 이동 차단을 통과하고, 앱 전체가 다시 로드되어 탭과 저장 대기 내용이 사라집니다. `suppressNewWindows=1`을 주면 draw.io가 `window.open`(새 창, `_top`, `_parent`)을 부르지 않습니다. 대가로 draw.io 대화상자의 "새 창에서 열기" 항목이 사라집니다. 어차피 새 창은 열리지 않습니다.
  - `target="_self"` 링크는 iframe 자신을 옮깁니다. draw.io 화면으로는 만들 수 없고, 라벨 HTML이나 속성을 손으로 써야 생깁니다. 편집기 주소로 가면 두 번째 `init`이 오는데, 처음 받은 내용을 다시 넣으면 그 뒤 저장이 낡은 내용으로 디스크를 덮습니다. 그래서 저장을 멈추고 탭을 다시 열라고 안내합니다. 다른 주소로 가면 Tauri가 없는 경로에 앱 `index.html`을 돌려줘 앱이 iframe 안에서 다시 뜹니다. 그 앱도 종료 이벤트를 받아 바깥 앱이 저장을 끝내기 전에 앱을 끌 수 있습니다. 그래서 `main.tsx`는 프레임 안에서는 앱을 시작하지 않습니다.
- **탭마다 iframe 하나**: 탭을 숨겨도 iframe은 살아 있습니다. iframe마다 JS 실행 공간이 따로라, Excalidraw와 달리 숨은 편집기가 다른 탭의 동작에 반응하지 않습니다. 탭을 오가도 실행 취소 기록이 남습니다(M5 확인). 대가로 draw.io 탭마다 편집기를 따로 띄워 메모리를 씁니다(재지 않음). 앱 밖에서 바뀐 파일을 다시 읽으면 `revision`이 바뀌어 iframe을 새로 띄웁니다.
  - 외부 변경 확인은 창이 포커스를 받을 때 열린 문서 전부에 돕니다. 그래서 숨은 탭의 편집기도 다시 뜰 수 있습니다. draw.io는 열고 나서 `window.focus()`를 부르므로, 숨은 편집기가 포커스를 가져가 보이는 탭에 치던 키 입력(붙여넣기, 전체 선택 후 지우기)을 받을 수 있습니다(검토 지적, 실제로 포커스가 옮겨지는지는 확인하지 않음). 그래서 iframe은 탭이 보일 때 띄웁니다.
- **읽기와 저장**:
  - 열기 전에 `drawioProblem`(`drawioFile.ts`)이 XML인지, 뿌리 요소가 `mxfile`·`mxGraphModel`인지 봅니다. 아니면 편집기 대신 이유를 보여 주고 덮어쓰지 않습니다. 빈 파일은 새 그림으로 엽니다.
  - draw.io는 읽다 실패한 파일도 빈 그림으로 열고 `load`를 보낸 뒤 자동 저장을 켭니다. 그 위에 그리면 원본이 빈 그림으로 바뀝니다(M5에서 실제로 덮어써짐을 확인). 페이지를 남기고 내용만 버리는 경우도 있어(압축이 깨진 페이지), 저장된 XML로는 실패를 구별하기 어렵습니다.
  - 실패는 오류 대화상자를 띄우는 `EditorUi.prototype.handleError` 호출로 드러납니다. 그래서 `init`을 받으면 이 함수를 감싸, 열기를 요청한 뒤 `load`가 오기 전에 불렸으면 저장하지 않고 안내를 띄웁니다. 이 안내는 내보내기·링크 안내가 덮지 않도록 따로 표시합니다. draw.io 내부 이름에 기대므로, 그 함수가 없는 버전이면 파일을 열지 않습니다(안전한 쪽으로 실패).
  - 이 감지는 처음 보이는 페이지에만 듭니다(M5 검토). draw.io는 나머지 페이지를 고를 때 읽는데, 첫 요소가 `mxGraphModel`이 아닌 페이지는 오류 없이 빈 페이지로 바꾸고 그대로 저장합니다. 그래서 `drawioProblem`이 압축하지 않은 페이지마다 첫 요소를 미리 봅니다. 압축이 깨진 페이지는 고를 때 예외가 나고 원래 페이지가 남습니다(소스 확인). 압축이 풀린 뒤 그림이 아닌 페이지는 보지 않습니다. 그런 파일은 손이나 다른 도구로 만들어야 생깁니다.
  - draw.io는 내용이 바뀌었을 때만 `autosave`를 보냅니다. 그래서 열기만 하면 저장하지 않습니다. 저장 형식은 draw.io가 만든 압축하지 않은 `mxfile` XML입니다.
  - 새 문서는 diagrams.net의 빈 그림과 같은 구조의 `mxfile`로 만듭니다.
- **내보내기**: draw.io 자체 메뉴 "파일 > 다른 형식으로 내보내기"를 씁니다.
  - `load`에 `exportProtocol: 1`을 주면 draw.io가 파일을 직접 내려받지 않고 `export` 메시지로 내용을 넘깁니다. PNG 같은 이미지는 base64 data URI로, SVG·XML·HTML은 글자 그대로 옵니다(draw.io `saveData`). `exportBytes`가 바이트로 바꿔 `export_file`로 저장합니다. 변환이 실패해도 "내보내지 못했습니다"를 보입니다.
  - embed 모드의 draw.io는 파일 이름을 몰라 `.drawio.png`처럼 확장자만 보냅니다. 그래서 문서 이름을 앞에 붙입니다. 기본값은 그림 사본이 든 PNG·SVG라 draw.io에서 다시 열 수 있습니다.
- **숨긴 것**: 인쇄·PDF(새 창이 있어야 하는데 앱이 막는다), PlantUML(받지 않는 파일이 있어야 한다), 구석의 GitHub 단추. 2026-12-23에 메뉴 항목을 하나씩 실행해 오류로 끝나는 것을 찾았습니다. 이름은 `HIDDEN_ACTIONS`에 있습니다.
- **도움말**: 공개 배포판이 꺼 둔 단축키 창을 켭니다. 끄면 막힌 링크로 갑니다. 버전 항목은 draw.io의 버전이라 이 앱의 버전으로 보여서 숨깁니다.
- **사람 모양(Actor)**: 선만 눌려서 다리 사이를 두 번 누르면 글자 대신 도형 고르기 창이 떴습니다. `shapePointerEvents`로 네모 칸 전체를 누를 수 있게 합니다. 틀과 스윔레인은 안쪽 도형을 골라야 해서 그대로 둡니다.

## 11. 오프라인과 보안

- **CSP(콘텐츠 보안 정책)로 외부 요청을 막습니다.** `tauri.conf.json`의 `app.security.csp` 초안은 다음과 같습니다. 실수로 CDN을 부르는 코드가 생기면 화면이 아니라 콘솔에 오류로 바로 드러납니다.

  ```text
  default-src 'self'; img-src 'self' data: blob:; font-src 'self' data:;
  style-src 'self' 'unsafe-inline'; worker-src 'self' blob:;
  connect-src 'self' ipc: http://ipc.localhost
  ```

  2026-12-23에 새 버전 확인용 GitHub 주소 하나를 `connect-src`에 더했습니다([35절](#35-새-버전-알림-2026-12-23)).

  M5에서 draw.io를 넣을 때 CSP는 바꾸지 않았습니다. Tauri가 인라인 `<style>`에 다는 nonce 때문에 `'unsafe-inline'`이 꺼지는 문제는 draw.io의 인라인 스타일을 파일로 빼서 피했습니다([10.1절](#101-drawio)).

  M0에서 `connect-src 'self'` 없이 확인한 동작은 Excalidraw 그리기, 텍스트 입력, 이미지 붙여넣기, 화이트보드 PNG 내보내기, ERD PNG·SVG 내보내기입니다. 이 중 위반은 위 폰트 대체 주소뿐이었습니다. M4에서 Excalidraw SVG 내보내기가 같은 출처의 글꼴 파일을 `fetch`하느라 막혀 `'self'`를 더했습니다. 앱 자신의 자산만 열리고 외부 주소는 그대로 막힙니다. `'unsafe-eval'`은 넣지 않습니다([10절](#10-화이트보드) SVG 글꼴). 라이브러리 가져오기는 위반 없이 동작했습니다.
- **외부 페이지로 이동하지 않습니다.**
  - Rust 플러그인(`navigation-guard`)의 `on_navigation`이 `is_app_url`(`lib.rs`)에 맞지 않는 이동을 막습니다. 하위 프레임 이동과 다운로드도 이 검사를 거칩니다. 허용하는 주소는 셋입니다. `tauri://localhost`, `tauri dev`로 띄울 때만 `http://localhost:1420`(devUrl), 그리고 `about:blank`입니다.
  - `tauri://localhost`의 다른 경로로 가는 이동은 막지 않습니다. 이 경우 앱이 다시 로드됩니다. Excalidraw 링크는 화면에서 막습니다([10절](#10-화이트보드)). draw.io 링크는 `suppressNewWindows`로 막고, 앱은 프레임 안에서 시작하지 않습니다([10.1절](#101-drawio)). WebView 오른쪽 클릭 메뉴의 "Reload"는 [15절](#15-미확인-사항)에 남아 있습니다.
  - 새 창(`window.open`, `target=_blank`)은 따로 막지 않아도 열리지 않습니다. wry는 새 창 처리기가 없으면 요청을 거절하고, Tauri는 기본으로 처리기를 두지 않습니다(소스 확인). Excalidraw의 외부 링크와 "라이브러리 둘러보기"가 이 경로입니다.
- **권한을 최소화합니다.** 프런트엔드에는 `fs`, `shell`, `http` 플러그인 권한을 주지 않습니다. 대화상자도 Rust가 띄웁니다. 그래서 프런트엔드가 파일을 쓸 수 있는 곳은 작업 폴더 안과, 사용자가 방금 대화상자에서 고른 경로뿐입니다.
- **3단계에서 늘어나는 권한.** 파일 옮기기·휴지통(M7)도 작업 폴더 안의 검증한 경로에만 합니다. 마이그레이션(M10)에서 Rust가 `git`을 실행합니다. 정해진 경로의 git만, 셸 없이 인자 배열로, 읽기 명령(`rev-parse`, `log`, `cat-file`)만 부릅니다. 커밋 해시와 경로는 Rust가 다시 검사합니다([26.4](#264-m10-마이그레이션-sql)). 프런트엔드가 임의의 명령을 실행할 길은 여전히 없습니다.
- **경로 검증**은 [6.1](#61-규칙)에 따릅니다.

## 12. 테스트와 검증

| 대상 | 방법 | 확인할 동작 |
| --- | --- | --- |
| `useDocument.ts` (`DocController`) | Vitest + 메모리 디스크 | 디바운스 후 한 번 저장, flush 즉시 저장, 저장 중 입력은 이어서 저장, 충돌 시 디스크 보존·자동 저장 중지, 덮어쓰기·디스크 불러오기, 삭제된 파일, 저장 실패 후 재시도, 포커스 확인, 함수로 넘긴 내용은 저장하는 순간에 마지막 것만 한 번 만듦, 그 함수가 실패하면 저장 실패로 보이고 다시 시도 |
| `boardFile.ts` | Vitest | 빈 파일은 빈 보드, excalidraw.com 형식을 읽음, 병합 충돌 표시·배열·라이브러리 파일·형식이 틀린 `elements`·`appState`는 null |
| `drawioFile.ts` (`exportBytes`) | Vitest | base64 data URI(PNG)는 원래 바이트, 글자 그대로인 SVG는 UTF-8. `drawioProblem`(XML 오류, 그림이 아닌 뿌리, 그림이 아닌 페이지)은 DOMParser가 필요해 Vitest(node) 대신 실제 앱에서 확인한다 |
| `lib.rs` (`is_app_url`) | `cargo test` | `tauri://localhost`와 `about:blank`만 허용, devUrl은 `tauri dev`에서만(배포 빌드 조건으로도 검사). 외부 https, 다른 포트·호스트, `file:`, `data:`, `about:srcdoc` 거부 |
| `workspace.rs` | `cargo test` + 임시 폴더(테스트가 끝나면 지운다) | `..`·절대 경로·허용하지 않는 확장자(`.drawio.svg`·`.drawio.png` 포함) 거부. `.drawio`는 draw.io 문서로 목록에 나옴. 충돌 규칙 표의 다섯 경우. 저장 후 임시 파일이 남지 않음. 충돌일 때 디스크 내용이 그대로임 |
| `parse.ts` | Vitest | 정상 DBML에서 테이블·열·관계·카디널리티 추출. 복합 PK. 스키마 없는 테이블은 `public`. 빈 텍스트. 잘못된 DBML과 없는 테이블 참조에서 오류의 줄·칸 위치. TablePartial 병합과 partial 인라인 관계가 직접 쓴 관계와 같음 |
| `layout.ts` | Vitest | 형식이 틀린 항목 거부, 읽을 수 없는 파일(병합 충돌 표시, 다른 버전)은 null, BOM 허용, 저장 형식 왕복. 저장된 위치는 그대로 유지. 새 테이블은 기존 테이블과 겹치지 않는 곳에 배치. ELK 결과가 겹치지 않음 |
| `flow.ts` | Vitest | 관계선이 올바른 열 연결점과 가까운 쪽을 고름. 자기 참조. 위치 없는 테이블 제외. 내용이 같은 노드·선은 이전 객체 유지 |
| `parse.reference.test.ts` | Vitest | 같은 DBML을 `parse.ts`와 `@dbml/core`의 `Parser`로 읽어 화면에 쓰는 정보(테이블·열·표시·메모·색·관계와 카디널리티)가 같음. 스키마, 복합 키, TablePartial, 별칭, enum, 다대다, 복합 관계, TableGroup |
| `sqlCore.ts` | Vitest | PostgreSQL로 내보낸 뒤 다시 가져오면 테이블·열·관계가 같음. DBML·SQL 오류가 줄 번호가 붙은 한 줄이 됨. 테이블 없는 SQL은 오류 |
| `dialogs.rs` | `cargo test` + 임시 폴더 | 가져올 파일의 상한 초과 거부 |
| `erdToBoard.ts` (P2) | Vitest | 배치된 테이블마다 이름표 상자(public이 아닌 스키마는 이름에 붙음), 관계마다 양 끝이 상자 테두리에 닿고 묶인 화살표. 위치 없는 테이블과 그 관계는 빠짐. 같은 두 테이블 사이 관계와 자기 참조 고리가 많아도 상자 테두리 안에서 시작함. 자기 참조가 있는 테이블만 상자·이름표·고리가 한 그룹. 관계 양 끝의 머리는 카디널리티를 따르고, 없어도 되는 쪽은 0이 붙은 머리. 변환 뒤의 실제 묶임(`startBinding`)은 캔버스가 필요해 앱에서 확인한다 |
| 실제 앱 | `pnpm tauri dev`에서 마일스톤별 시나리오 | 아래 각 마일스톤의 완료 조건 |
| 오프라인 | CSP 위반 콘솔 확인, Wi-Fi를 끄고 전체 시나리오 1회 | 외부 요청 0건, 모든 기능 동작 |
| 3단계 (M7~M10) | [26절](#26-3단계-설계-2026-12-15) 각 항의 "검증" | 파일 관리 명령의 `cargo test`, 그룹·메모·보기·위치 파일 v2·보드 갱신·스키마 비교의 Vitest, 마이그레이션 SQL의 Docker 왕복(네 DB) |

macOS의 WKWebView에는 WebDriver가 없어 `tauri-driver`로 E2E를 자동화할 수 없는 것으로 알고 있습니다(미확인). 그래서 실제 앱 확인은 사람이 직접 하거나 화면 제어 도구로 합니다. 로직은 최대한 순수 함수로 빼서 Vitest로 덮습니다.

M0에서 알게 된 실제 앱 확인 요령입니다.
- **빌드**: CSP와 자산 경로가 배포본과 같아야 하므로 `pnpm tauri build --debug --bundles app`으로 만든 앱을 실행합니다. 개발 서버(`tauri dev`)와는 CSP 동작이 다릅니다. 첫 Rust 빌드는 약 40초, 이후 증분 빌드는 약 7초 걸렸습니다.
- **로그**: 프런트엔드 로그와 창 수명 이벤트를 Rust stdout 한 곳에 시간순으로 모으면 순서를 판정할 수 있습니다.
- **외부 요청 판정**: `tauri://` 자산은 `performance` 리소스 기록에 나타나지 않습니다. 외부 요청은 CSP 위반 이벤트로 판정합니다.
- **화면 제어**: 백그라운드 화면 제어로는 캔버스 드래그의 포인터 이동이 WebView에 전달되지 않습니다. 그래서 그리기를 확인할 때는 전체 화면 제어가 필요합니다. React Flow의 테이블 드래그는 백그라운드에서도 됩니다(M2).
- **성능 측정**(M2): 다른 창에 가려진 창에서는 WebKit이 타이머와 `requestAnimationFrame`을 늦추거나 멈춥니다. 오류 표시가 1초쯤 늦고, Worker 파싱도 메인 스레드가 바쁠 때 7~10배 느려졌습니다. 그래서 rAF로 잰 시간은 믿을 수 없습니다. 반영 비용은 결과를 넘긴 뒤 `MessageChannel` 핑 사이 간격의 최댓값(메인 스레드가 한 번에 막힌 시간)으로 쟀습니다. 사람이 느끼는 끊김은 창을 앞에 둔 상태에서 다시 봐야 합니다. Excalidraw 미니맵처럼 rAF로만 그리는 것은 가려진 창에서 아예 그려지지 않습니다(25절).
- **키 입력**: 백그라운드로 보낸 Cmd+Z는 편집 메뉴에도 CodeMirror에도 닿지 않습니다. 실행 취소는 편집 메뉴로 확인합니다. 메뉴의 Undo는 WebKit의 `historyUndo` 입력 이벤트로 CodeMirror 실행 취소를 부릅니다.
- **저장 대화상자**(M3): 백그라운드 화면 제어는 열기 대화상자(목록 보기)에서 파일을 고르고 "Open"을 누를 수 있습니다. 저장 대화상자는 열 보기라 대상 폴더를 읽지 못해 "Save" 클릭과 이름 입력을 막습니다. 저장 확인에는 전체 화면 제어나 사람 손이 필요합니다. M3에서는 사람이 "Save"만 누르고, 셸에서 파일이 생기기를 기다렸다가 바로 내용을 확인했습니다. 내보내기는 PNG·SVG를 다 만든 뒤에 저장 대화상자를 열므로, 대화상자가 뜨면 생성은 성공한 것입니다.
- **Excalidraw 화면 제어**(M4): 백그라운드로는 캔버스 드래그로 도형을 만들 수 없고, 텍스트 입력도 곧바로 닫힙니다. 도구막대·속성 패널 버튼, 라이브러리 패널, 라이브러리 항목 넣기처럼 DOM 버튼은 동작합니다. 그래서 M4는 라이브러리 항목으로 도형을 넣고, 텍스트는 앱 밖에서 파일에 넣은 뒤 다시 열어 확인했습니다. 색 버튼을 눌러 앱이 다시 저장하게 했습니다.
- **excalidraw.com 왕복**(M4): 브라우저 자동화로 excalidraw.com 캔버스에 파일 `drop` 이벤트를 보내 열고, 장면은 `localStorage["excalidraw"]`로 확인합니다. Excalidraw+ 자동 이동 쿠키가 있으면 `/`가 app.excalidraw.com 로그인으로 넘어가므로 `/?아무값`으로 엽니다. 저장은 `showSaveFilePicker`를 지우면 일반 다운로드(Cmd+S)로 받을 수 있습니다.
- **Excalidraw 이동**(P2): 백그라운드로는 캔버스 드래그가 안 되지만, 도형을 클릭해 선택한 뒤 Shift+화살표 키를 보내면 옮길 수 있습니다. 묶인 화살표가 따라오는지 이렇게 확인합니다.
- **시험 폴더 위치**(P2): 새로 빌드한 디버그 앱에 `~/Documents` 아래 폴더를 열게 하자 목록 읽기가 끝나지 않았습니다. `sample`로 보니 `list_docs`가 `open`에서 멈춰 있었습니다. macOS의 문서 폴더 접근 허락을 기다린 것으로 봅니다(추정). 그동안 사이드바는 "파일이 없습니다"를 보였습니다. 시험 폴더는 세션 임시 폴더에 둡니다.
- **draw.io 확인**(M5): draw.io 메뉴는 드롭다운이라 백그라운드 화면 제어가 누르지 않습니다. 사이드바의 도형 클릭(도형 넣기), 도구막대 버튼(실행 취소), 오류 대화상자의 "확인"은 됩니다. 메뉴가 필요한 내보내기는 사람이 누릅니다. 앱을 빌드하기 전에는 `public/drawio`를 같은 CSP 헤더로 내보내는 작은 정적 서버와 호스트 페이지를 브라우저로 열어, 빠진 파일·CSP 위반·embed 메시지(`init`·`load`·`autosave`·`export`)를 빠르게 확인할 수 있습니다. 빠진 파일은 정적 서버에서만 404로 보입니다. Tauri는 없는 경로에 앱 `index.html`을 돌려줍니다.
- **WebKit 동작 실험**(M3): `WKWebView`를 띄우는 Swift 스크립트 한 장으로 앱 밖에서 같은 엔진의 동작(이미지 로드 한계, 캔버스 오염, 계산 스타일 크기)을 잴 수 있습니다. 앱에 시험용 코드를 넣지 않아도 됩니다. 앱 화면 전체가 필요하면, 빌드 결과를 `WKURLSchemeHandler`로 `tauri://localhost`에 띄우고 페이지 시작 전 스크립트로 `window.__TAURI_INTERNALS__.invoke`를 가짜로 바꿉니다. 앱이 부르는 명령은 `restore_workspace`·`list_docs`·`read_doc`·`save_doc`뿐입니다. 창을 투명하게, 마우스를 받지 않게 두면 사용자 화면을 가리지 않고, `inactiveSchedulingPolicy`와 창 위치로 가려진 창도 흉내 낼 수 있습니다(Excalidraw 올림).

## 13. 마일스톤

각 단계는 확인 가능한 상태로 끝냅니다. 다음 단계는 이전 단계의 완료 조건을 통과한 뒤 시작합니다.

| 단계 | 내용 | 완료 조건 |
| --- | --- | --- |
| **M0 스파이크** (완료, [17절](#17-m0-점검-결과-2026-12-13)) | Tauri + React 템플릿에 Excalidraw와 React Flow를 띄워 위험 항목만 확인한다. 결과 코드는 버려도 된다 | ① WKWebView에서 Excalidraw로 도형·텍스트를 그리고, 이미지를 붙여 넣을 수 있다 ② CSP를 켠 상태에서 폰트가 로컬에서 로드되고 외부 요청이 0건이다 ③ React Flow 화면을 `html-to-image`로 PNG로 저장했을 때 글자가 빠지지 않는다 ④ `onCloseRequested`에서 비동기 작업이 끝난 뒤 창이 닫힌다 |
| **M1 셸과 저장** (완료, [18절](#18-m1-결과-2026-12-13)) | Rust 명령, 사이드바, 탭, `useDocument` | `cargo test` 통과. 폴더를 열고 재시작하면 같은 폴더가 열린다. 앱 밖에서 파일을 고친 뒤 앱에서 입력하면 충돌 배너가 뜨고 디스크 내용이 보존된다 |
| **M2 ERD 편집** (완료, [19절](#19-m2-결과-2026-12-14)) | DBML 편집기, 파싱, 렌더링, 위치 저장, 자동 정렬 | Vitest 통과. 테이블 5개, 관계 4개 예제가 그려진다. 드래그한 위치가 재시작 후에도 유지된다. 오류 줄이 표시되고 마지막 다이어그램이 유지된다. 테이블 200개 예제에서 입력이 눈에 띄게 끊기지 않는다 |
| **M3 ERD 가져오기·내보내기** (완료, [20절](#20-m3-결과-2026-12-14)) | SQL 가져오기·내보내기, PNG·SVG | PostgreSQL DDL을 가져와 새 `.dbml`이 생긴다. 내보낸 SQL을 `psql`로 실행해 테이블이 만들어진다. PNG·SVG에 모든 테이블이 담긴다 |
| **M4 화이트보드** (완료, [21절](#21-m4-결과-2026-12-14)) | Excalidraw 불러오기·저장·내보내기·라이브러리 | 저장한 `.excalidraw`가 excalidraw.com에서 열리고, 반대로도 열린다. PNG·SVG 내보내기가 동작한다. 가져온 라이브러리가 재시작 후에도 남아 있다 |
| **M5 draw.io** (완료, [22절](#22-m5-결과-2026-12-14)) | 공식 draw.io 편집기 내장, `.drawio` 열기·자동 저장·내보내기 | 새 `.drawio`를 만들고 고치면 자동 저장되고, 앱을 다시 켜도 그대로 열린다. draw.io가 읽지 못하는 파일은 덮어쓰지 않는다. draw.io 메뉴로 PNG·SVG를 내보낼 수 있다. CSP를 넓히지 않고 위반이 0건이다 |
| **M6 빌드** (일부 완료, [23절](#23-m6-결과-2026-12-14)) | `pnpm tauri build`로 `.app` 생성 | `/Applications`에 복사한 `.app`이 Wi-Fi를 끈 상태에서 M1~M5 시나리오를 통과한다 |
| **P2 화이트보드로 복사** (완료, [24절](#24-p2-결과-2026-12-14)) | `erdToBoard` | ERD에서 "화이트보드로 복사"를 누르면 새 `.excalidraw`가 열리고, 상자와 화살표를 자유롭게 고칠 수 있다 |
| **M7 파일 관리** (완료, [27절](#27-m7-결과-2026-12-15)) | 폴더 트리, 이름 바꾸기, 끌어서 옮기기, 휴지통, 새 폴더 | `cargo test` 통과. ERD 이름을 바꾸면 위치 파일이 따라가고, 열린 탭이 새 이름으로 다시 열린다. 문서를 끌어 다른 폴더로 옮길 수 있다. 문서와 폴더가 Finder 휴지통에 들어간다. 새 폴더 안에 새 문서를 만들 수 있다. 충돌이 남은 탭의 문서는 옮기거나 지우지 않는다 |
| **M8 ERD 표시 보강** (완료, [28절](#28-m8-결과-2026-12-15)) | 그룹 상자, 메모, 관계선 색·설명, DiagramView | Vitest 통과. 그룹 상자를 끌면 속한 테이블이 함께 움직이고 재시작 뒤에도 남는다. 메모를 옮기고 크기를 바꾼 것이 남는다. 메모가 없는 기존 위치 파일은 열고 고쳐도 version 1로 남는다. 보기를 고르면 그 보기의 테이블만 보이고 PNG에도 그것만 담긴다 |
| **M9 화이트보드 연결 유지** (완료, [29절](#29-m9-결과-2026-12-15)) | 연결 표시, "ERD에서 갱신", 원본 경로 고치기 | Vitest 통과. 복사한 보드에서 상자를 옮기고 색을 바꾼 뒤, ERD에 테이블을 더하고 지우고 갱신하면 옮긴 위치와 바꾼 색은 그대로이고 상자 구성은 ERD와 같다. 실행 취소 한 번에 갱신 전으로 돌아간다. 앱에서 ERD 이름을 바꾼 뒤에도 갱신된다 |
| **M10 마이그레이션 SQL** (완료, [30절](#30-m10-결과-2026-12-15)) | 스키마 비교, 네 방언 SQL, Git·파일 기준 | Vitest 통과. 고정 쌍 전부가 네 방언 모두 Docker 왕복에서 주석 그대로의 SQL이 오류 없이 돌고, 손실 문까지 실행한 결과가 같은 카탈로그가 된다. 지원하지 않는 변경은 경고만 나온다. Git 저장소인 작업 폴더에서 커밋을 기준으로 고를 수 있고, 저장소가 아니면 Git 항목이 꺼진다. 데이터를 잃는 문은 주석으로 나온다 |
| **M11 큰 작업 폴더** (완료 2026-12-22, [31.1](#311-m11-큰-작업-폴더)) | 목록을 기다리지 않고 문서 열기, 두 단계 목록, 겹치지 않는 훑기 | 31.1의 완료 조건 |
| **M12 입력 보호** (완료 2026-12-22, [31.2](#312-m12-입력-보호)) | 저장하지 못한 입력의 복구본 | 31.2의 완료 조건 |
| **M13 작은 결함** (완료, [31.3](#313-m13-작은-결함)) | BOM, PostgreSQL `bit(n)`, 마이그레이션 SQL의 따옴표·줄바꿈, 표 이름을 바꿀 때 위치 | Vitest·`cargo test` 통과, 네 방언 왕복 통과 |
| **M14 Windows 지원** (코드만 고침, [32.1](#321-windows-지원)) | 저장·복구본·휴지통·git·빌드의 macOS 전용 부분 | 32.1의 "Windows PC에서 확인할 것"을 모두 통과 |
| **M15 MCP 서버** (완료 2026-12-22, [32.2](#322-mcp-서버)) | 코딩 에이전트용 읽기, 저장, 검사, SQL | Vitest 통과, 공식 MCP 클라이언트로 도구 호출 |

## 14. 위험과 대안

| 위험 | 영향 | 확인 시점 | 대안 |
| --- | --- | --- | --- |
| ~~WKWebView에서 Excalidraw 일부 동작이 Chrome과 다름~~ | 화이트보드 품질 | M0 해소 | 그리기, 한글 텍스트, 이미지 붙여넣기, PNG 내보내기가 동작했다. 펜·트랙패드 압력 입력은 확인하지 않았다 |
| ~~`html-to-image`가 WebKit에서 SVG를 빠뜨림~~ | ERD 이미지 내보내기 | M0 해소 | 1.11.13에서 실제로 관계선이 빠졌다. 1.11.11로 고정해 해결했다. 다시 생기면 `ErdModel`과 위치로 SVG를 직접 만든다 |
| ~~종료 직전 저장을 기다리지 않음~~ | 종료 직전 0.5초 이내 입력 손실 | M0 해소 | 창 닫기는 `onCloseRequested`가 기다린다. Cmd+Q는 기본 메뉴가 저장을 건너뛰므로 직접 만든 Quit 메뉴로 해결했다 ([8.3](#83-앱-종료와-탭-닫기)) |
| ~~Excalidraw가 제안한 CSP에서 일부 막힘~~ | 기능 일부 동작 안 함 | M4 해소 | SVG 내보내기만 막혀 `connect-src 'self'`를 더했다. 외부 주소는 허용하지 않았다. 라이브러리 가져오기는 위반 없이 동작했다 |
| draw.io 내부 함수(`EditorUi.prototype.handleError`)로 읽기 실패를 감지함 | draw.io를 올렸을 때 이름이 바뀌면 draw.io 파일이 열리지 않음 | M5, 수용 | 안전한 쪽으로 실패하도록 했다(열지 않음). 올릴 때 깨진 파일로 다시 확인한다([10.1절](#101-drawio)) |
| draw.io 라벨을 입력하는 도중 탭을 닫거나 앱을 끔 | 입력 중인 라벨 글자 손실 | M5 검토, 수용 | draw.io는 라벨 입력을 마칠 때 모델을 바꾸므로 그 전에는 `autosave`가 오지 않고 앱이 저장할 것도 없다(`mxCellEditor.blurEnabled=false`, 소스 확인). 바깥을 누르거나 Enter로 마치면 바로 저장된다. 필요해지면 탭을 닫기 전에 draw.io에 편집 종료를 요청한다 |
| draw.io 편집기가 앱을 47MB 키움 | 디버그 앱 62MB | M5, 수용 | 템플릿·수식·Mermaid·PlantUML을 뺐다. 더 줄이려면 쓰지 않는 도형 이미지(`img`, `images`)를 고른다 |
| 라이브러리를 localStorage에 둠 | WebKit의 출처당 약 5MB를 넘으면 라이브러리 저장 실패(Excalidraw가 오류를 띄우고 이전 목록 유지) | M4 검토, 수용 | 큰 아이콘 라이브러리를 여럿 넣을 때만 닿는다. 그렇게 쓰게 되면 Rust 쪽 앱 데이터 파일로 옮긴다 |
| 탭을 오가면 보드의 실행 취소 기록이 사라짐 | 다른 탭에 다녀온 뒤 이전 편집을 되돌릴 수 없음 | M4 검토, 수용 | 숨은 보드가 다른 보드를 지우는 문제를 막는 대가다(10절). 필요해지면 Excalidraw 인스턴스마다 저장소를 분리하는 방법을 찾는다 |
| ~~Excalidraw SVG가 글꼴을 통째로 품음~~ | 한글이 든 작은 보드도 SVG가 수백 KB | M4 확인, Excalidraw 올림 뒤 해소 | 글자 축소가 워커에서 돌게 되어 시험 장치의 한글 보드 SVG가 592,960바이트에서 20,004바이트가 됐다(25절) |
| 워커는 CSP 밖에서 돈다 | 워커 안에서는 `eval`·외부 요청이 막히지 않는다 | Excalidraw 올림 확인, 수용(2026-12-14 사용자 결정) | Tauri가 `.html`에만 CSP를 붙인다. 글꼴 축소 워커의 `new Function`은 번들 wasm의 함수 이름(`[a-zA-Z0-9_$]`로 거름)만 다루고, 보드 내용은 글자 코드로만 넘어간다. 워커에는 DOM이 없고, Tauri 2.12.7은 IPC 메시지마다 페이지에만 주입하는 `__TAURI_INVOKE_KEY__`를 검사하므로 워커는 파일 명령을 부를 수 없다. 워커를 막으면 SVG가 약 590KB로 돌아갈 뿐 막히는 위험이 거의 없어 그대로 둔다. 남는 위험은 외부 요청이다. 워커에는 `connect-src`도 적용되지 않으므로 Excalidraw를 올릴 때마다 워커 파일을 확인한다(아래 master 빌드 행). 워커가 외부 문자열을 코드로 다루게 되면 다시 본다 |
| Dock의 "종료", 로그아웃·재시동은 직접 만든 Quit 메뉴를 거치지 않음(M1 실측) | 충돌을 해결하지 않은 내 입력, 또는 종료 직전 0.5초 이내 입력 손실. 디스크 파일은 깨지지 않는다 | M1 확인, 후속 | AppleScript로 Apple 종료 이벤트를 보내자 충돌 중인데도 앱이 바로 꺼졌다. 해결하려면 tao의 앱 델리게이트에 `applicationShouldTerminate:`를 런타임에 더해 `NSTerminateLater`를 돌려주고, 저장이 끝나면 `replyToApplicationShouldTerminate:`로 답해야 한다. unsafe Objective-C 코드가 들어가므로 따로 진행한다. 4단계에서는 이 방법 대신 복구본을 제안했다([31.2](#312-m12-입력-보호)). 창 포커스를 잃을 때 저장하는 방법은 이 경로에 도움이 되지 않는다. 사람 손으로는 0.5초 안에 Dock 종료를 할 수 없어 대기 중인 저장은 이미 끝나 있고, 충돌 중인 내용은 포커스와 무관하게 저장하지 않기 때문이다 **M12부터 저장하지 못한 내용은 복구본으로 남아 다음 실행에 다시 열린다([31.2](#312-m12-입력-보호)). 마지막 1초 안의 입력만 잃는다.** |
| React 19와 Radix 일부 패키지의 peer 범위 불일치(`react-dom` 16.8~18 선언) | Excalidraw 팝오버·메뉴 오동작 | M0 관찰 | M0에서는 메뉴와 속성 패널이 정상 동작했고 JS 오류가 없었다. 문제가 생기면 React 18로 내린다 |
| 작업 폴더가 크면 목록 읽기가 1분 가까이 걸리거나 넘음 | 새 문서를 만들어도 편집기가 열리지 않고, 사이드바가 비어 보임 | 2026-12-22 실제 사용에서 확인, M11 | 목록을 기다리지 않고 연다([31.1](#311-m11-큰-작업-폴더)). 그 전에는 문서만 든 작은 폴더를 작업 폴더로 연다 |
| 큰 스키마(수백 테이블)에서 파싱·정렬 지연 | 입력할 때 끊김 | M2 일부 해소 | 파싱은 Worker로 옮겼고, 바뀌지 않은 노드는 다시 그리지 않는다. 테이블 200개에서 한 번 반영할 때 메인 스레드가 12~15ms 막혔다. ELK는 처음 열 때와 버튼에서만 메인 스레드로 돈다(46~124ms). 창을 앞에 둔 상태의 연속 입력은 확인하지 못했다([19절](#19-m2-결과-2026-12-14)) |
| 테이블 이름을 바꾸면 위치를 잃음 | 그 테이블만 새 위치로 이동 | M13에서 줄임 | 표 하나의 이름만 바뀌고 열 이름이 같으면 위치를 넘긴다. 둘 이상 바뀌거나 열도 함께 바뀌면 새 자리에 놓는다 |
| ~~`@dbml/core` 오류 객체 구조가 예상과 다름~~ | 오류 줄 표시 | M2 해소 | `@dbml/parse`의 오류는 `diagnostic`(문구)과 `nodeOrToken.startPos`·`endPos`(0부터 센 줄·칸)를 준다. `parse.ts`가 1부터 센 줄·칸으로 바꾼다 |
| `@dbml/parse`는 `@dbml/core`의 내부 패키지에 가깝다 | 올릴 때 API가 바뀔 수 있음 | M2 | 버전을 고정하고, 쓰는 곳은 `parse.ts` 한 곳이다. 바뀌면 `@dbml/core`의 `Parser.parse(text, "dbmlv2")`로 돌아가고 Worker 크기(15.7MB)를 감수한다 |
| 따옴표 이름에 점을 쓰면 테이블 id가 겹침(`Table a."b.c"`와 `Table "a.b".c`가 둘 다 `a.b.c`) | 두 테이블이 노드와 위치를 공유 | M2 검토, 수용 | 이런 이름을 쓰는 스키마가 생기면 id를 스키마와 이름의 쌍으로 바꾼다. 위치 파일 키 형식도 함께 바뀐다 |
| ERD PNG가 WKWebView의 data URL 한계(약 64MB)를 넘음 | 큰 다이어그램을 PNG로 못 내보냄. SVG는 됨 | M3 확인, 수용 | 보이지 않는 요소를 빼자 테이블 200개 예제도 PNG 생성이 끝났다. 더 크면 안내 문구가 SVG를 권한다. 필요해지면 영역을 나눠 각각 그린 뒤 한 캔버스에 이어 붙인다 |
| UTF-8 BOM이 붙은 `.dbml` | 1행 1열 오류로 그림이 비어 있음 | M13에서 해결 | `read_doc_at`이 읽을 때 뗀다. 고쳐서 저장하면 파일에서도 빠진다 |
| 테이블 수가 많고 가지가 넓은 관계에서 자동 정렬이 세로로 길어짐 | 화면에 맞추면 글자가 안 보임 | M2 관찰 | 테이블 200개 이진 트리에서 ELK `layered`(오른쪽 방향) 결과가 세로 약 25,000px였다. 필요해지면 방향이나 알고리즘을 바꾼다 |
| ~~excalidraw.com(최신)과 앱에 든 Excalidraw 0.18.1의 버전 차이~~ | excalidraw.com이 까마귀발 머리 이름을 `crowfoot_*`에서 `cardinality_*`로 바꿔 저장한다. 앱은 그 이름을 몰라 보통 화살표로 그린다 | P2 확인, Excalidraw 올림에서 해소 | 앱도 `cardinality_*`를 그린다. 예전 `crowfoot_*` 보드는 읽을 때 새 이름으로 바뀌고, 고쳐서 저장하면 새 이름으로 저장된다 |
| 화이트보드가 정식판이 아닌 master 빌드(`0.18.0-0d9da45`)에 기댐 | 정식판보다 버그가 있을 수 있다. 다음 빌드에서 API가 예고 없이 바뀐다. 이번에도 `restore`·`exportToBlob`·`scrollToContent`가 사라졌다 | Excalidraw 올림, 수용 | 버전을 정확히 고정했다. 정식판에 `cardinality_*`가 들어오면 정식판으로 옮긴다. 올릴 때는 25절의 확인을 다시 하고, 두 가지를 더 본다. 빌드가 `workersStayOffEntry`로 멈추면 `vite.config.ts`의 도우미 그룹을 새 청크 이름으로 고친다. 빌드된 `*-worker.chunk-*`와 그 파일이 불러오는 청크에 `fetch`·`XMLHttpRequest`·`http(s)://` 주소가 새로 생겼는지 본다(워커는 CSP 밖이라 외부 요청이 막히지 않는다). `0.18.0-0d9da45` 기준: 미니맵 쪽(`minimap-worker`, `chunk-TLY2GM7R`)은 0개다. 글꼴 축소 쪽 `chunk-TLUEWKHD`에는 Emscripten wasm 로더의 `fetch` 2개·`XMLHttpRequest` 3개가 있지만 wasm이 `data:` 주소로 들어 있어 밖으로 나가지 않고, 주소 1개는 라이선스 주석이다. 환경 값 `chunk-A66AFZZU`의 주소 9개는 값일 뿐 요청이 아니다 |
| 앱을 0.18.1로 되돌림 | 새 앱으로 저장한 보드의 화살표 묶음 형식(`mode`·`fixedPoint`)을 0.18.1이 읽지 못할 수 있다(추정, 확인 안 함). `cardinality_*` 머리는 보통 화살표로 보인다 | Excalidraw 올림, 수용 | 되돌리지 않는다. 되돌려야 하면 먼저 새 앱으로 저장한 보드 하나를 열어 본다 |
| 이름 바꾸기·옮기기 뒤 열린 탭을 다시 마운트 | 그 문서의 실행 취소 기록이 사라짐 | M7 설계, 수용 | 이름 바꾸기는 드물다. 필요해지면 `DocController`가 경로를 바꿔 들게 한다 |
| 같은 파일을 다른 문자열로 연 탭 | Finder에서 `Orders.dbml`을 `orders.dbml`로 바꾼 뒤 사이드바에서 옮기거나 지우면, 옛 이름의 탭은 영향받는 탭에서 빠져 저장·멈춤을 거치지 않는다. 늦은 저장은 충돌 배너로 드러나지만, 한 번도 저장하지 않은 위치 파일은 옛 경로에 고아로 생길 수 있다 | M7 검토, 수용 | 앱 밖에서 이름을 바꾼 직후에 앱에서 다시 옮기는 드문 순서다. 필요해지면 포커스 때 탭 경로를 목록 경로에 맞춘다 |
| 옮기기의 확인과 `rename` 사이 간격 | 그 사이에 다른 프로그램이 같은 이름의 파일을 만들면 덮어쓴다 | M7 설계, 수용 | `save_doc`과 같은 1인용 허용이다. 필요해지면 macOS `renamex_np(RENAME_EXCL)`로 원자적으로 막는다 |
| 위치 파일 version 2 | 3단계 전의 앱이 메모가 든 위치 파일을 읽지 못함 | M8 설계, 수용 | 메모가 없으면 version 1로 써서 영향을 메모를 쓴 파일로 한정한다. 예전 앱은 덮어쓰기 전에 묻는다 |
| DiagramView 해석이 dbdiagram과 다름 | 같은 보기에서 dbdiagram.io와 다른 테이블이 보임 | M8 첫 단계 | 파서 값 여덟 경우에 맞춘 규칙을 `parse.ts` 한 곳에 둔다. dbdiagram.io와 맞춰 보고 다르면 거기서 고친다([26.2](#262-m8-erd-표시-보강)) |
| 보드 갱신이 사람이 바꾼 것을 덮음 | 손으로 다듬은 보드의 모양 손실 | M9 설계, 대응 | 바꾸는 것(메모·이름표 글, 화살표 머리)과 두는 것(위치, 크기, 색, 선, 글꼴)을 순수 함수 `planSync` 한 곳에 두고 Vitest로 덮는다. "있어야 할 요소"를 ERD 위치 파일 없이 만든다. 지울 것이 있으면 먼저 묻고, 실행 취소 한 번에 되돌아간다 |
| 보드 관계 키에 컬럼 이름이 들어감 | 외래키 컬럼 이름만 바꿔도 갱신이 화살표를 지우고 새로 만들어, 그 화살표의 꺾임·색을 잃음 | M9 설계, 수용 | 키는 ERD에서 그 관계를 가리키는 유일한 안정된 값이다. 표 이름 바꾸기와 같은 한계로 둔다 |
| 보드에서 지운 연결 요소가 갱신 때 다시 생김 | 일부러 지운 표 상자가 돌아옴 | M9 설계, 수용 | 보드에 "지운 것" 기록을 두지 않는다. 일부만 원하면 DiagramView로 복사한다. ERD에서 테이블 이름을 바꾸면 보드에서도 지우고 새로 만든다(테이블 이름 바꾸기 행과 같은 한계) |
| ERD 이름 바꾸기가 모든 보드를 읽음 | 보드가 많고 크면 이름 바꾸기가 느림 | M9 설계, 수용 | 옛 경로 문자열이 없는 파일은 해석하지 않는다. 느려지면 연결 목록 파일을 따로 둔다 |
| 이름 없는 제약을 지우는 방언별 블록 | 3단계에서 가장 크고 틀리기 쉬운 코드. 틀리면 마이그레이션이 중간에 멈춘다 | M10 | 네 DB에서 Docker 왕복 시험을 관문으로 둔다. DBML에서 관계와 인덱스에 이름을 붙이면 이 블록이 필요 없다 |
| 내보내기 규칙(타입 이름, enum 표현)을 마이그레이션 쪽에 다시 씀 | `@dbml/core`를 올리면 둘이 어긋남 | M10 | Docker 왕복이 어긋남을 잡는다. `@dbml/core`를 올릴 때 이 시험을 다시 돈다. 새 테이블은 내보내기 결과를 재사용할 수 있는지 본다 |
| 마이그레이션 기준이 실제 DB와 다름 | 기준 DBML대로 만들지 않은 DB에서는 ALTER가 실패하거나 다른 결과를 냄 | M10 설계, 수용 | 앱은 DB에 접속하지 않아 실제 DB 상태를 모른다. 결과 SQL 머리말에 기준을 적고, 실행 전 검토는 사람이 한다 |
| SVG 내보내기의 기본 크기 | `exportScene`의 SVG는 배율 1로 만든다. 예전 SVG는 화면 배율만큼 컸을 수 있다(검토 지적, 크기 비교는 안 함) | Excalidraw 올림, 수용 | 벡터라 확대해도 깨지지 않는다. 문서에 넣을 때 크기가 달라 보이면 넣는 쪽에서 크기를 정한다 |

## 15. 미확인 사항

구현 전에 확인할 것만 적습니다.

- Wi-Fi를 끈 상태에서 `/Applications`의 배포 앱이 M1~M5와 P2를 통과하는지(설치된 앱은 Excalidraw를 올린 빌드다). M6에서는 Wi-Fi를 켠 채 2초 간격 연결 감시로만 봤다 (사람 손으로 확인)
- 배포(release) 빌드에서 WebView 오른쪽 클릭 메뉴에 "Reload"가 남는지. 남으면 충돌 중인 내용이 저장 없이 사라진다 (백그라운드 제어로는 오른쪽 클릭 메뉴를 열 수 없어 사람 손으로 확인)
- draw.io 탭 여러 개를 열었을 때의 메모리
- draw.io 메뉴로 PNG·SVG를 내보내는 것을 앱에서 확인하지 않았다. 네트워크 없이 되는지도 모른다. 브라우저 사전 확인에서는 동작했다 (사람 손으로 확인)
- 네트워크·외장 볼륨에서의 저장. macOS의 `sync_all`은 `F_FULLFSYNC`를 쓰는 것으로 알고 있어, 지원하지 않는 볼륨에서는 모든 저장이 실패로 보일 수 있다. 수정 시각 해상도가 낮은 볼륨에서는 같은 크기의 외부 수정을 놓친다
- `tauri-driver`가 macOS를 지원하지 않는지
- 미니맵을 켠 앱을 앞에 띄운 채 본 적은 없다. 같은 빌드를 시스템 WKWebView에 띄워 확인했다(25절)
- ~~(M7) WKWebView에서 사이드바의 HTML 끌어 놓기가 Tauri 기본 설정(`dragDropEnabled`)과 함께 동작하는지, 백그라운드 화면 제어로 끌기를 확인할 수 있는지.~~ 백그라운드 끌기로는 반응하지 않아 포인터 이벤트로 바꿨고, 백그라운드 끌기로 동작을 확인했다([27절](#27-m7-결과-2026-12-15))
- (M7) `NSFileManager`로 휴지통에 보낸 항목을 Finder의 "되돌려 놓기"로 되돌릴 수 있는지. 휴지통에 들어간 것은 Finder에서 봤다. Finder가 뒤에 있으면 "파일" 메뉴에 "되돌려 놓기"가 나오지 않아 시험하지 못했다 (사람 손으로 확인). 안 되면 휴지통에서 끌어내야 한다
- ~~(M8) dbdiagram.io가 DiagramView를 [26.2](#262-m8-erd-표시-보강)의 규칙대로 그리는지. 같은 DBML을 넣어 맞춘다~~ dbdiagram.io는 보기 전환을 유료 플랜에서만 열어 맞춰 보지 못했다. DBML 문서의 설명과 파서 값으로 대신 맞췄다([28절](#28-m8-결과-2026-12-15)). dbdiagram.io가 실제로 같은 표를 그리는지는 여전히 모른다
- (M9) excalidraw.com에서 열었다 저장한 보드에 `customData`가 남는지. 이 Mac의 두 브라우저 모두 excalidraw.com을 Excalidraw+ 로그인 화면으로 보내, 계정 상태를 건드리지 않으려고 확인하지 않았다([29절](#29-m9-결과-2026-12-15)). 앱 안에서는 보드를 다시 열어도(`restoreElements`) 남았다
- ~~(M9) 바뀐 글 요소의 크기를 다시 재는 공개 API가 있는지~~ 없다. `restoreElements`의 `refreshDimensions`로 다시 재고 상자 높이를 늘린다([29절](#29-m9-결과-2026-12-15))
- ~~(M10) Apple Silicon의 Docker에서 SQL Server 2022(Rosetta)와 Oracle Free 이미지가 뜨는지, 시험 한 번에 얼마나 걸리는지~~ Oracle Free는 Podman에서 떴다. SQL Server는 Podman(libkrun, qemu 에뮬레이션)에서 Segmentation fault로 죽어 Docker Desktop의 Rosetta로 띄웠다. 컨테이너를 띄워 둔 채 네 방언을 함께 돌려, 방언마다 고정 쌍 31개에 약 3분 걸렸다(주석 그대로 실행한 뒤의 카탈로그 읽기 포함). 첫 기동 시간은 재지 않았다([30절](#30-m10-결과-2026-12-15))
- (M10) 새 테이블만 남긴 모델을 `ModelExporter.export`에 넘겨 `CREATE TABLE`을 재사용할 수 있는지. 시험하지 않고 방언마다 `CREATE TABLE`을 직접 썼다. 내보내기와 어긋나면 Docker 왕복이 잡는다

## 16. 조건이 바뀌면 달라질 점

| 조건 | 바뀌는 설계 |
| --- | --- |
| 다른 사람과 함께 편집해야 함 | 파일 저장 모델을 CRDT(예: Yjs)와 동기화 서버로 다시 설계한다. 지금 구조를 확장해서는 해결되지 않는다 |
| 다른 Mac에도 배포 | Apple 서명·공증, Tauri updater를 추가한다 |
| 수백 개 테이블이 일상 | ELK도 Worker로 옮기고, 화면 밖 노드를 그리지 않는 설정(`onlyRenderVisibleElements`)을 확인한다. 파싱은 M2에서 이미 Worker로 옮겼다 |
| VS Code 등에서 같은 파일을 자주 동시에 편집 | Rust `notify` 파일 감시자를 추가해 포커스 확인 없이 바로 반영한다 |
| Linux 지원 | WebKitGTK에서 M0 항목을 다시 확인하고 휴지통을 만든다. Windows는 [32.1](#321-windows-지원)에서 시작했다 |
| 작업 폴더를 Git으로 관리하지 않음 | 마이그레이션은 "다른 `.dbml`" 기준만 쓴다. 기준점을 앱이 저장하는 방법은 그때 다시 본다 |
| 보드의 변경을 ERD에도 반영해야 함 | 원본이 둘이 되어 [4.2](#42-형태-비교-erd-화면-상태의-원본)의 형태 D 문제로 돌아간다. 병합 규칙을 새로 설계해야 한다 |
| 마이그레이션을 실제 DB에 적용 | DB 접속, 비밀 저장, 트랜잭션과 되돌리기가 필요하다. 앱이 하기보다 Flyway·Liquibase 같은 도구에 SQL을 넘긴다 |

## 17. M0 점검 결과 (2026-12-13)

점검 코드는 `spike-m0/`에 두었던 버려도 되는 코드입니다. M1 뼈대를 만들 때 `create-tauri-app --force`가 폴더를 비우면서 `spike-m0/`의 소스와 `out/` 로그·이미지가 함께 지워졌습니다(2026-12-13). 아래 근거의 로그 인용은 지워지기 전 이 세션에서 읽은 내용이고, ERD 비교 PNG 두 장은 채팅으로 전달한 사본만 남아 있습니다. 앱은 `pnpm tauri build --debug --bundles app`으로 만든 디버그 앱 번들을 실행했고, 이 Mac(macOS 15, WKWebView)에서 확인했습니다.

| 항목 | 결과 | 근거 |
| --- | --- | --- |
| ① Excalidraw 그리기·텍스트·이미지 붙여넣기 | 통과 | 사각형, `Daedalus 123 한글` 텍스트, 클립보드 PNG 붙여넣기 후 로그 `BOARD elements=[rectangle,text,image files=1]`. 화면에서 손글씨 폰트와 한글 확인 |
| ② CSP 아래 로컬 폰트, 외부 요청 0건 | 통과(조건부) | `Excalifont:loaded`, `Xiaolai:loaded`, `error=0`. CSP 위반은 시작 시 `esm.sh` 폰트 대체 주소 230건뿐이고, 그리기와 내보내기 중에는 0건 늘었다. 외부 주소는 CSP가 막으므로 요청이 나갈 수 없다 |
| ③ ERD PNG에 글자가 빠지지 않음 | 1.11.13 실패 → 1.11.11 통과 | 1.11.13: 글자는 정상, 관계선과 라벨 글자가 사라짐(채팅으로 전달한 `erd-1.11.13.png`). 버전만 바꾼 1.11.11: 관계선과 `1 : *` 라벨 정상(채팅으로 전달한 `erd.png`). 양 끝 테이블 잘림은 남음 |
| ④ 종료 전 비동기 저장 | 창 닫기 통과, Cmd+Q는 메뉴 교체 후 통과 | 창 닫기: `CloseRequested → 처리기 1.5초 → Destroyed → Exit`. 단, `core:window:allow-destroy`가 없으면 창이 안 닫힘(1차 실행 로그). Cmd+Q 기본 메뉴: `Exit`만 찍히고 처리기 실행 안 됨(3차 실행 로그). 직접 만든 Quit 메뉴: `flush-and-quit → 1.5초 → quit → Exit`(4차 실행 로그) |

이 결과로 바뀐 설계는 3절(`html-to-image` 고정), 6절(raw 본문, `quit` 명령), 8.3절(종료 경로), 9절(밝은 테마), 10절(폰트 복사 경로), 11절(CSP 확인 범위), 12절(확인 요령), 14·15절입니다. Tauri(WebKit)를 Electron으로 바꿀 이유는 찾지 못했습니다. 남은 빈틈은 Dock 종료·로그아웃 경로의 저장입니다(14절).

## 18. M1 결과 (2026-12-13)

M1 코드는 이 폴더의 `src-tauri/`와 `src/`에 있습니다. 앱은 `pnpm tauri build --debug --bundles app`으로 만든 디버그 앱 번들을 실행했고, 임시 작업 폴더에서 확인했습니다.

| 완료 조건·항목 | 결과 | 근거 |
| --- | --- | --- |
| `cargo test` | 통과 | 10개: 경로 거부, 충돌 규칙 다섯 경우, 임시 파일 없음, 목록 필터, 심볼릭 링크 거부, 권한 유지 |
| `pnpm test` (Vitest) | 통과 | `DocController` 14개 |
| 폴더를 열고 재시작하면 같은 폴더가 열린다 | 통과 | 대화상자로 폴더를 연 뒤 `settings.json`에 `lastWorkspace`가 기록되고, 다시 실행하자 같은 목록이 바로 보였다 |
| 앱 밖에서 고친 뒤 입력하면 충돌 배너가 뜨고 디스크 내용이 보존된다 | 통과 | 배너가 뜬 뒤 디스크에는 앱 밖에서 쓴 내용만 있었다. "내 내용으로 덮어쓰기"를 누르자 내 내용이 디스크에 쓰였다 |
| 사이드바 목록 | 통과 | `.dbml`, `.excalidraw`만 보이고 숨김 폴더, `node_modules`, `notes.txt`, 레이아웃 파일은 빠졌다 |
| 포커스 복귀 시 재로드 | 통과 | 저장 대기가 없을 때 앱 밖에서 고치고 다른 앱으로 갔다 오자, 편집기가 디스크 내용으로 바뀌었다 |
| 입력 직후 Cmd+Q, 창 닫기 버튼 | 통과 | 입력하고 곧바로 종료해도 마지막 입력이 디스크에 있었다. 종료 코드 0, 강제 종료 메시지 없음 |
| 충돌 중 Cmd+Q | 종료 취소 | 앱이 꺼지지 않고 알림을 띄웠다. 7초 뒤에도 살아 있어 5초 강제 종료가 취소된 것을 확인했다 |
| 새 ERD 만들기 | 통과 | 이름을 넣자 `inventory.dbml`이 생기고 탭으로 열렸다 |
| Dock 종료·로그아웃 경로 | 저장 없이 종료(알려진 한계) | 충돌 중에 AppleScript로 Apple 종료 이벤트를 보내자 앱이 바로 꺼지고 내 입력이 사라졌다. 디스크는 앱 밖 내용 그대로였다. Dock 메뉴 자체는 누르지 않았고, Dock과 로그아웃이 같은 이벤트를 보낸다는 것은 macOS 동작에 대한 추정이다 |
| 독립 검토(Fable, 읽기 전용) | 반영 | 평소 조건에서 데이터를 잃거나 남의 수정을 덮는 순서는 없음. 반영한 지적: 5초 강제 종료가 오래 걸리는 저장을 끊음(응답 먼저로 변경), 읽기·목록이 저장 잠금을 쥠, 저장 실패·재로드 실패 뒤 탭 닫기·종료가 모두 막힘(재로드가 내 변경을 먼저 버리고 불러오는 중 상태로 바뀜), 불러오는 중 덮어쓰기 경쟁, 심볼릭 링크 문서가 저장 후 일반 파일이 됨, 탭 닫기의 낡은 목록 |
| 검토 반영 후 재확인 | 통과 | 충돌 중 Quit 메뉴 → 7초 뒤에도 앱 유지·디스크 보존. "디스크 내용 불러오기" 후 입력 직후 Cmd+Q → 마지막 입력 저장, 종료 코드 0. 심볼릭 링크 문서가 목록에 없음 |

확인하지 않은 것: 외부 링크 차단(M4로 미룸), 배포(release) 빌드, 하위 폴더에 새 문서 만들기, 5초 넘게 걸리는 저장 중 종료(코드 순서로만 판단), 앱 밖에서 문서가 삭제된 뒤의 화면(저장 안 한 입력이 없으면 8.2대로 빈 편집기로 바뀐다. M2에서 이대로 두기로 했다. [19절](#19-m2-결과-2026-12-14)).

## 19. M2 결과 (2026-12-14)

M2 코드는 `src/erd/`와 `src/app/`에 있습니다. 앱은 `pnpm tauri build --debug --bundles app`으로 만든 디버그 앱 번들을 실행했고, 임시 작업 폴더에서 확인했습니다. 창은 다른 앱 뒤에 둔 채 화면 제어 도구로 조작했습니다.

| 완료 조건·항목 | 결과 | 근거 |
| --- | --- | --- |
| `pnpm test` (Vitest) | 통과 | 31개: `DocController` 14, `parse.ts` 6, `layout.ts` 6, `flow.ts` 5 |
| 테이블 5개, 관계 4개 예제가 그려진다 | 통과 | shop 예제(users, categories, products, orders, order_items)에 관계 4개와 양 끝 표시(`1`, `*`)가 그려졌다 |
| 드래그한 위치가 재시작 후에도 유지된다 | 통과 | users를 끌자 위치 파일에 `{44,517}`이 쓰였다. Quit 메뉴로 끄고 다시 열어도 같은 자리였다 |
| 오류 줄이 표시되고 마지막 다이어그램이 유지된다 | 통과 | `Ref: users.id > nowhere.id`를 넣자 lint 표시, "36번째 줄: Table 'nowhere' does not exist in Schema 'public'" 요약, "마지막으로 성공한 그림" 표시가 떴고 다이어그램은 그대로였다 |
| 테이블 200개 예제에서 입력이 눈에 띄게 끊기지 않는다 | 조건부 통과 | 1,800줄 예제. Worker 파싱 88~100ms. 반영할 때 메인 스레드가 한 번에 막힌 최장 시간은 메모 수정 12ms, 관계가 걸린 열 삭제의 실행 취소 15ms, 다시 실행 14ms였다. 처음 열 때는 97~106ms였다. 모두 창을 뒤에 둔 상태의 측정이고, 한 글자씩 연속 입력할 때 이상값(최장 104~237ms)이 두 번 나왔다. 창을 앞에 둔 연속 입력은 확인하지 못했다(12절 성능 측정) |
| 새 테이블 배치, 자동 정렬, 정렬 되돌리기 | 통과 | reviews를 추가하자 기존 묶음 아래에 놓이고 저장됐다. 자동 정렬 뒤 되돌리기를 누르자 위치 파일이 정렬 전과 똑같아졌다 |
| 파서 교체 | 반영 | `@dbml/core`를 쓰면 SQL 파서까지 실려 Worker 번들이 15.7MB였다. 그 안의 DBML 컴파일러 `@dbml/parse`만 쓰자 490KB가 됐다 |
| 반영 비용 줄이기 | 반영 | 한 글자 고칠 때마다 노드 200개를 새 객체로 넘기면 73ms 막혔다. `keepUnchanged`로 바뀌지 않은 노드와 선을 재사용하자 12~15ms가 됐다 |
| 독립 검토(Fable, 읽기 전용) | 반영 | high 등급 없음. 반영한 지적은 일곱 가지다. 읽을 수 없는 위치 파일이 열기만 해도 자동 정렬 결과로 덮임. TablePartial의 열과 관계가 빠짐(파서 교체의 부수 효과). 정렬 되돌리기 뒤 새 테이블이 사라짐. 새로 마운트된 뒤 옛 다이어그램이 늦게 저장함. 종료 직전 파생 저장 때문에 종료가 거부됨. 화살표 키로 옮긴 위치가 저장되지 않음. Worker 오류 때 옛 Worker를 끝내지 않음. 반영하지 않은 것은 점이 든 따옴표 이름의 id 겹침과 BOM이 붙은 `.dbml`이다(14절) |
| 검토 반영 후 재확인 | 통과 | 병합 충돌 표시가 남은 위치 파일을 열자 안내가 떴고, 파일 내용은 그대로였다(SHA-1 같음). "새로 배치해 덮어쓰기"를 누르자 새 배치가 쓰였다. TablePartial 예제에서 partial의 열, 머리글 색, 인라인 관계가 그려졌다. 드래그(y 36→302)와 화살표 키 이동(+10, +20)이 저장됐다. 자동 정렬 → 테이블 추가 → 정렬 되돌리기 뒤 새 테이블이 다시 놓였다. 종료 코드 0 |

M2에서 정한 것: 앱 밖에서 문서가 삭제되면, 저장하지 않은 입력이 없을 때 빈 편집기로 바뀌는 8.2 동작을 그대로 둡니다. Finder에서 지운 것은 사용자의 의도이고, 되살리기는 Git이나 휴지통이 맡습니다. (2026-12-25에 바꿨습니다. 보던 내용을 그대로 두고 [닫기]와 [되살리기]를 보여 줍니다. [43.2](#432-저장과-앱-밖에서-바뀐-내용))

확인하지 않은 것: 창을 앞에 둔 연속 입력(전체 화면 제어가 필요해 하지 않음), 배포(release) 빌드, 외부 링크 차단(M4), CodeMirror에 Cmd+Z를 직접 누르는 경우(뒤에 둔 창에는 키가 닿지 않아 편집 메뉴의 실행 취소로 확인), ELK가 도는 도중 테이블을 추가하는 경우(코드 순서로만 판단).

## 20. M3 결과 (2026-12-14)

M3 코드는 `src/erd/exportErd.ts`, `src-tauri/src/dialogs.rs`, 도구막대(`ErdDiagram.tsx`)와 사이드바 가져오기 폼(`Sidebar.tsx`)에 있습니다. 디버그 앱 번들을 임시 작업 폴더로 실행했고, 창은 다른 앱 뒤에 둔 채 백그라운드 화면 제어로 조작했습니다. `psql`은 Podman의 `postgres:18.1-alpine` 임시 컨테이너에서 실행했습니다.

| 완료 조건·항목 | 결과 | 근거 |
| --- | --- | --- |
| `pnpm test`, `cargo test` | 통과 | Vitest 39개(`DocController` 14, `parse.ts` 6, `layout.ts` 6, `flow.ts` 5, 기준 비교 4, `exportErd.ts` 4), Rust 11개 |
| PostgreSQL DDL을 가져와 새 `.dbml`이 생긴다 | 통과 | `billing` 스키마 DDL(테이블 3개, `REFERENCES`와 `CONSTRAINT ... FOREIGN KEY ... ON DELETE CASCADE`, 복합 PK, `COMMENT ON TABLE`)을 가져오자 `billing.dbml`이 생기고 테이블 3개, 관계 2개가 그려졌다. 복합 PK, `[delete: cascade]`, 메모 '청구서'가 남았다 |
| 내보낸 SQL을 `psql`로 실행해 테이블이 만들어진다 | 통과 | shop 예제를 PostgreSQL로 내보낸 파일을 `psql -v ON_ERROR_STOP=1`로 실행했다. 종료 코드 0, 테이블 5개, PK 5개(복합 PK 포함), FK 4개 |
| PNG·SVG에 모든 테이블이 담긴다 | 통과 | shop: PNG 1930×796(2배율)에서 테이블 5개, 관계선 4개, 양 끝 표시를 눈으로 확인. SVG(937KB)는 노드 5개, 관계선 4개, 테이블 이름 5개가 들어 있고, 원래 크기(965×398)로 그려 보니 같은 그림이었다. 테이블 200개: SVG(48.5MB, 2717×20823)에 노드 200개, 관계선 199개, 서로 다른 테이블 이름 200개. PNG(2890×22147, 6,400만 픽셀 상한으로 배율 1.06)에서 머리글 색 덩어리가 200개였고 모든 픽셀이 불투명했다. 저장 대화상자의 "Save"는 사람이 눌렀다(12절) |
| 테이블 200개 PNG | 원인 확인 후 반영 | 처음에는 "내보내지 못했습니다: [object Event]"로 실패했다. WKWebView 실험으로 원인을 좁혔다. data URL은 53.5MB까지 불러오고 66.8MB에서 실패했고, 이미지 크기(3000×40000)는 원인이 아니었다. Blob URL은 캔버스를 오염시켜 대안이 되지 못했다. 보이지 않는 요소를 빼고 PNG를 직접 그리게 바꾸자 생성이 끝났다(9절) |
| 테이블 200개 PNG의 투명한 가장자리 | 원인 확인 후 반영 | 저장한 PNG의 위·왼쪽 29px가 완전히 투명했다(알파 0). shop은 0px였다. 배경색이 다이어그램을 옮기는 요소에 칠해져, 범위 시작점이 여백(40px)보다 안쪽이면 옮긴 만큼 바탕이 비었다. SVG 맨 앞에 흰 사각형을 넣자 같은 예제의 PNG가 모두 불투명해졌다(9절) |
| 기준 비교(`@dbml/core`) | 차이 1건 반영 | M2의 남은 질문이었다. 같은 이름의 열이 partial과 테이블에 모두 있으면 `@dbml/core`는 이긴 정의가 나온 자리에 열을 둔다. `parse.ts`는 처음 나온 자리에 두고 있어 맞췄다. 검토자가 추가 사례 16개를 더 비교했고 모두 같았다 |
| 오류 안내 | 통과 | 2행에 문법 오류가 있는 SQL은 "SQL을 읽지 못했습니다: 2번째 줄: mismatched input ','…" 알림을 띄우고 폼을 열어 두며 파일을 만들지 않았다. BOM이 붙은 SQL은 그대로 가져와졌다 |
| 독립 검토(Fable, 읽기 전용) | 반영 | 막는 결함은 없었다. 쓰는 경로는 저장 대화상자 결과뿐이고, 가져오기는 기존 문서를 덮지 못하며(`save_doc` 충돌 규칙), 대화상자에 교착 위험이 없다는 판단이었다. 반영한 지적은 여섯 가지다. 가져온 SQL의 BOM, "[object Event]" 문구, 가져오기 중복 제출, IPC 대체 경로의 본문 형식, 크기를 실제로 읽은 양으로 판단, `.sql` 필터를 Rust에 고정 |

M3에서 정한 것:
- 가져오기·내보내기는 작업 폴더 밖의 파일도 다룹니다. 경로는 macOS 대화상자에서 사용자가 고른 것만 쓰고, 프런트엔드에는 경로를 넘기지 않습니다(가져오기).
- 다이어그램이 너무 커 PNG를 만들 수 없으면 SVG를 권합니다. 영역을 나눠 그리는 방식은 필요해질 때 넣습니다(14절).

확인하지 않은 것: MySQL·SQL Server·Oracle로 내보낸 SQL을 각 DB에서 실행하는 것, Snowflake 가져오기, IPC 대체 경로(재현하지 않고 코드로만 반영), 큰 다이어그램을 그리는 동안 메인 스레드가 멈춘 시간과 그사이 종료하는 경우(검토자 지적. 5초 넘게 멈추면 강제 종료 경로를 탄다).

## 21. M4 결과 (2026-12-14)

M4 코드는 `src/board/BoardEditor.tsx`, `src/board/boardFile.ts`, `useDocument.ts`(함수로 넘기는 저장), `src/assetPath.ts`, `src-tauri/src/lib.rs`(이동 차단), `tauri.conf.json`(CSP)에 있습니다. 디버그 앱 번들을 임시 작업 폴더로 실행했고, 창은 다른 앱 뒤에 둔 채 백그라운드 화면 제어로 조작했습니다. 저장 대화상자의 "Save"는 사람이 눌렀습니다(12절). excalidraw.com 쪽은 브라우저 자동화로 확인했습니다.

| 완료 조건·항목 | 결과 | 근거 |
| --- | --- | --- |
| `pnpm test`, `cargo test` | 통과 | Vitest 44개(M3의 39개에 `boardFile.ts` 3개, `DocController` 2개 추가), Rust 12개(`is_app_url` 1개 추가) |
| 저장한 `.excalidraw`가 excalidraw.com에서 열린다 | 통과 | Daedalus가 저장한 보드(빨간 테두리 사각형, 한글이 섞인 텍스트)를 excalidraw.com 캔버스에 넣자 같은 그림이 그려졌다. 요소 id, 색, 위치, 텍스트, 너비가 모두 같았다 |
| excalidraw.com에서 저장한 파일이 Daedalus에서 열린다 | 통과 | excalidraw.com에서 타원과 텍스트 "from excalidraw.com 엑스칼리드로"를 더해 저장했다(3,776바이트). 이 파일은 0.18.1에 없는 appState 키(`lockedMultiSelections`)를 담고 있었다. Daedalus에서 요소 4개가 모두 그려졌고, 열기만 해서는 파일이 바뀌지 않았다 |
| PNG 내보내기 | 통과 | 282×162, 모든 픽셀 불투명, 흰 배경, 채우기·테두리·글자색이 화면과 같았다 |
| SVG 내보내기 | 원인 확인 후 반영 | 처음에는 글꼴 `fetch`가 CSP `connect-src`에 막혀 "Failed to fetch font family"가 났다. `'self'`를 더하자 445,718바이트 SVG가 나왔다. `@font-face` 6개가 모두 `data:font/woff2`이고 외부 주소는 0개, 텍스트가 들어 있었다. 글자 축소는 `'unsafe-eval'`이 필요해 포기했다. `'wasm-unsafe-eval'`을 더한 빌드도 같은 위반이 나 되돌렸다(10절) |
| 가져온 라이브러리가 재시작 후에도 남는다 | 통과 | 라이브러리 패널에서 `.excalidrawlib`를 골라 가져왔다. WKWebView 파일 선택창이 동작했다. 항목을 보드에 넣은 뒤 앱을 껐다 켜자 항목과 보드 내용이 그대로였다 |
| 고치지 않으면 저장하지 않는다 | 통과 | 보드를 다시 열거나 탭을 오가도 파일 수정 시각이 그대로였다. 색을 바꾸자 저장됐고, 남은 appState는 배경색과 격자 설정 4개였다 |
| 앱 밖에서 고친 파일 | 통과 | 파일에 텍스트를 넣고 탭을 다시 열자 텍스트가 보였다 |
| 독립 검토(Fable, 읽기 전용) | 반영 | 보드 하나의 저장 경로(첫 `onChange`, 다시 읽기, 늦은 저장, 충돌)와 새 창 거절, `connect-src 'self'`의 범위는 문제없다는 판단이었다. 중요 지적 1건: 보드 탭 여러 개가 떠 있으면 "캔버스 초기화"가 숨은 보드를 지울 수 있음. 반영한 작은 지적은 숨은 보드가 키 입력에 반응, 형식이 틀린 보드가 앱 전체를 비움, 함수 저장이 실패하면 탭 닫기가 막힘, `/` 링크가 앱을 다시 로드, 모르는 요소가 조용히 사라짐, 새로 받은 저장소에서 `copy-fonts` 실패, 배포 조건을 검사하지 못하는 테스트, 라이브러리 주석이다. localStorage 용량은 위험 표에 수용으로 적었다 |
| 보드 탭 여러 개와 캔버스 초기화 | 통과(수정 후) | 보드 두 개와 ERD를 연 상태. m4 보드의 배경색을 바꾸자 m4만 저장됐다. ERD 탭에 다녀와도 바뀐 배경색과 화면 위치가 그대로였다. m4에서 캔버스 초기화를 확인하자 m4만 비었고, 다른 보드 파일은 요소 4개와 수정 시각이 그대로였다. 수정 전 동작은 재현하지 않았다(검토자의 소스 추적) |
| 열면 안 되는 보드 파일 | 통과(수정 후) | `elements: [null]` 파일은 "요소를 읽을 수 없습니다(null is not an object…)", 모르는 요소 종류가 든 파일은 "읽지 못하는 요소가 1개 있어 열지 않습니다"를 보였다. 다른 탭은 그대로 동작했고 두 파일 모두 바뀌지 않았다 |

M4에서 정한 것:
- SVG는 글꼴을 통째로 품습니다. 임의 JS 실행(`'unsafe-eval'`)을 열지 않는 쪽을 골랐습니다(14절).
- 라이브러리는 작업 폴더가 아니라 앱(localStorage)에 둡니다. 어느 폴더를 열어도 같은 라이브러리를 씁니다.
- Excalidraw 기본 메뉴에서 열기·저장·내보내기와 소셜·협업 항목을 뺐습니다. 저장은 자동 저장이, 내보내기는 도구막대가 맡습니다.

확인하지 않은 것: 외부 링크, `/` 링크, 요소 링크, "라이브러리 둘러보기"를 앱에서 실제로 누르는 것(캔버스 클릭이 백그라운드로 전달되지 않음. 소스와 단위 테스트로만 확인), 이미지가 들어간 보드의 왕복, 여러 보드 탭에서 라이브러리를 동시에 고치는 경우, 큰 보드의 성능, Wi-Fi를 끈 상태(M6, 원래 M5였으나 draw.io가 M5가 되어 밀림).

## 22. M5 결과 (2026-12-14)

M5 코드는 `src/drawio/DrawioEditor.tsx`, `src/drawio/drawioFile.ts`, `scripts/fetch-drawio.sh`, `src-tauri/src/workspace.rs`(`.drawio` 인식), `App.tsx`(새 문서 틀), `Sidebar.tsx`, `DocumentPane.tsx`에 있습니다. 먼저 브라우저로 사전 확인을 했습니다. `public/drawio`를 앱과 같은 CSP 헤더로 내보내는 정적 서버를 띄우고, 호스트 페이지를 브라우저 자동화로 열었습니다. 그다음 진단 코드(CSP 위반·JS 오류 표시)를 넣은 디버그 앱 번들(62MB)을 임시 작업 폴더로 실행했습니다. 창은 다른 앱 뒤에 둔 채 백그라운드 화면 제어로 조작했고, 진단 코드는 확인 뒤 지웠습니다.

| 완료 조건·항목 | 결과 | 근거 |
| --- | --- | --- |
| `pnpm test`, `cargo test` | 통과 | Vitest 46개(M4의 44개에 `exportBytes` 2개 추가), Rust 12개(`.drawio` 인식과 `.drawio.svg`·`.drawio.png` 거부를 기존 테스트에 추가). `tsc --noEmit` 통과 |
| CSP를 넓히지 않고 위반 0건 | 통과 | 처음 설계 단계에서 Tauri 소스를 읽어 인라인 `<style>`의 nonce 문제를 찾았고, 스타일을 파일로 빼서 피했다(10.1절). 앱에서 draw.io가 한국어 화면으로 그려졌고, 열기·편집·탭 전환·새 문서 동안 진단 코드에 CSP 위반과 JS 오류가 0건이었다. 브라우저 사전 확인에서도 요청 18개가 모두 200이었고 위반이 없었다 |
| 열기만 하면 저장하지 않는다 | 통과 | `infra.drawio`를 열고 탭을 오가도 수정 시각이 그대로였다 |
| 고치면 자동 저장된다 | 통과 | 사이드바 도형을 넣자 저장됐다(셀 6개, 한글 라벨 그대로). id 없는 페이지(`<diagram name="no-id">`)도 저장됐다. draw.io가 페이지 id를 `0`으로 채웠다 |
| 새 `.drawio`를 만든다 | 통과 | "새 draw.io"로 `새 그림.drawio`(148바이트, 빈 `mxfile`)가 생기고 바로 열렸다 |
| 탭을 오가도 실행 취소가 남는다 | 통과 | 도형을 넣고 다른 탭에 다녀온 뒤 실행 취소를 누르자 도형이 사라지고 그 상태가 저장됐다 |
| 읽지 못하는 파일을 덮어쓰지 않는다 | 원인 확인 후 반영 | 처음 구현은 draw.io의 `load` 메시지를 성공으로 보았다. 앱에서 깨진 XML 파일에 도형을 넣자 원본이 빈 그림과 그 도형으로 바뀌었다. 열기 전 검사(XML·뿌리 요소)를 넣자 깨진 XML과 `<svg/>`는 막혔다. 하지만 압축이 깨진 페이지는 페이지 id가 남아 다시 덮어써졌다. 마지막으로 `handleError` 감지를 넣은 뒤에는 오류 대화상자를 닫고 도형을 넣어도 파일이 그대로였다. 덮어써진 시험 파일은 매번 복원했다 |
| draw.io 메뉴로 PNG·SVG 내보내기 | 앱에서는 확인하지 않음 | 브라우저 사전 확인에서 "파일 > 다른 형식으로 내보내기"가 PNG는 base64 data URI로, SVG는 글자 그대로 `export` 메시지를 보냈다. 파일 이름은 `.drawio.png`처럼 확장자뿐이었다. 앱에서는 draw.io의 드롭다운 메뉴를 백그라운드로 열 수 없어 M6에서 사람 손으로 확인한다 |
| `fetch-drawio` | 통과 | 빈 상태에서 3.2초 걸렸고, 결과가 확인에 쓴 폴더와 바이트 단위로 같았다. 같은 버전이 있으면 바로 끝난다. 다른 폴더에서 실행해도 저장소의 `public/drawio`에만 풀렸다. 사후 검사는 인라인 `<style>`, 인라인 `<script>`, 잘린 파일을 실패로 잡았다(시험 파일 세 개) |
| 독립 검토(Fable, 읽기 전용) | 반영 | 첫 페이지의 읽기 실패 감지, `init`·`load` 순서, 메시지 출처 검사, Rust 쪽은 문제없다는 판단이었다. 중간 지적 2건: 잠긴 셀의 상대 링크가 `_top`으로 열려 앱 전체가 다시 로드됨, 뒤 페이지가 그림이 아니면 오류 없이 빈 페이지로 저장됨. 반영한 작은 지적은 iframe이 스스로 다시 로드될 때 낡은 내용으로 덮음, 저장 중지 안내가 다른 안내에 덮임, 내보내기 변환 예외가 안내 없이 사라짐, 숨은 탭 편집기가 포커스를 가져갈 수 있음, 받기 스크립트의 실행 위치와 사후 검사다. 라벨 입력 중 종료는 위험 표에 수용으로 적었다. 검토가 사용하지 않는다고 지적한 퍼센트 인코딩 data URI 처리는 지웠다 |
| 그림이 아닌 뒤 페이지 | 통과(수정 후) | 첫 페이지는 정상이고 둘째 페이지가 `<root>`로 시작하는 파일이 `"둘째" 페이지가 draw.io 그림이 아님(<root>)`을 보이고 편집기를 띄우지 않았다. 파일 해시가 그대로였다 |
| 잠긴 셀의 상대 링크 | 통과(수정 후) | 링크를 누르자 "링크는 앱 안에서 열지 않습니다: docs/spec.html"만 보였고 앱이 다시 로드되지 않았다(탭 두 개 유지). 수정 전 동작은 재현하지 않았다(검토자의 소스 추적) |
| 수정 뒤 기존 동작 | 통과 | 진단 코드를 뺀 최종 디버그 앱에서 `infra.drawio`에 도형을 넣자 저장됐다(한글 라벨 그대로). `garbage.drawio`는 오류 대화상자를 닫고 도형을 넣어도 해시와 수정 시각이 그대로였고, 저장 중지 안내가 남아 있었다 |

M5에서 정한 것:
- 공식 편집기를 같은 출처 iframe으로 내장하고, CSP와 이동 차단은 그대로 둡니다(10.1절). nonce 문제는 draw.io의 인라인 스타일을 파일로 빼서 피했습니다. Tauri 설정 `dangerousDisableAssetCspModification: ["style-src"]`로 nonce 주입만 끄는 방법도 소스상 가능하지만 시험하지 않았습니다.
- draw.io 내부 함수(`handleError`)로 읽기 실패를 감지합니다. 공개 메시지만으로는 실패를 알 수 없었습니다.
- 템플릿, 수식, Mermaid·PlantUML, PDF·인쇄는 넣지 않습니다. 앱 크기는 47MB 늘었습니다.
- 파일은 압축하지 않은 `.drawio` XML이고, 다른 문서와 같은 자동 저장 규칙을 따릅니다. 이미지는 draw.io 메뉴로 내보냅니다.

확인하지 않은 것: 앱에서의 PNG·SVG 내보내기, PDF·인쇄·도움말 메뉴를 눌렀을 때의 동작, `target="_self"` 링크와 프레임 안 시작 차단(백그라운드 클릭이 링크 대신 셀을 골라 소스로만 확인), 숨은 탭에서 다시 읽을 때 포커스가 실제로 옮겨지는지와 보일 때 띄우기, 편집 직후 탭 닫기·종료(draw.io는 바뀔 때마다 바로 `autosave`를 보내고, 그 뒤는 다른 문서와 같은 `useDocument` 경로), 앱 밖에서 고친 `.drawio` 다시 읽기, draw.io 탭 여러 개의 메모리, 큰 그림의 성능, Wi-Fi를 끈 상태(M6).

## 23. M6 결과 (2026-12-14)

M6는 일부 완료로 닫았습니다(2026-12-14, 사용자 결정). 배포 앱을 만들어 `/Applications`에 설치하고, Wi-Fi를 켠 채 백그라운드 화면 제어로 M1~M5의 주요 시나리오를 확인했습니다. 완료 조건인 Wi-Fi를 끈 상태의 확인과, 사람 손이 필요한 메뉴 확인은 하지 않았습니다. 남은 확인은 [15절](#15-미확인-사항)에 있습니다.

| 항목 | 결과 | 근거 |
| --- | --- | --- |
| 배포 빌드 | 통과 | `pnpm tauri build --bundles app`이 2분 34초 걸렸고 종료 코드 0이었다. `.app`은 37.6 MiB(arm64)다. `/Applications/Daedalus.app`에 `ditto`로 복사했다 |
| 서명 | 확인 | 링커가 붙인 임시 서명(adhoc)만 있어 `spctl --assess`는 거부한다("code has no resources but signature indicates they must be present"). 이 Mac에서 빌드해 격리 속성(`com.apple.quarantine`)이 없으므로 실행에는 문제가 없었다 |
| 시작(M1) | 통과 | 설정에 적힌 마지막 작업 폴더가 열렸다 |
| ERD(M2) | 통과 | 테이블 5개·관계 4개가 그려졌다. 드래그한 위치가 `.layout.json`에 저장됐다. 열이 없는 테이블을 입력하자 "32번째 줄: A Table must have at least one column"과 마지막 성공 그림 안내가 나왔다 |
| 앱 밖 수정(M1) | 통과 | 파일 끝에 한 줄을 더한 뒤 앱에서 입력하자 충돌 안내가 나왔고 파일 해시가 그대로였다. "디스크 내용 불러오기"로 바깥 내용을 읽었다 |
| 다시 불러온 DBML 편집기의 줄 번호 | 가려진 창에서 어긋남(원인 추정) | 디스크 내용을 불러온 뒤 줄 번호가 내용보다 촘촘하게 그려졌다. 다시 불러오면 편집기를 새로 만드는데, 가려진 창에서는 WebKit이 `requestAnimationFrame`을 늦추거나 멈춰([12절](#12-테스트와-검증)) 편집기가 줄 높이를 재지 못한 것으로 본다. 앞에 보이는 창에서는 확인하지 않았다 |
| 화이트보드(M4) | 통과 | 한글 텍스트가 든 보드가 그려졌다. 캔버스 배경색을 바꾸자 저장됐다. 캔버스 드래그는 백그라운드로 전달되지 않아 도형은 그리지 못했다(M4와 같음) |
| draw.io(M5) | 통과 | 편집기가 한국어 메뉴로 떴다. 타원을 넣자 저장됐고 한글 라벨이 그대로였다. 읽지 못하는 파일은 오류 대화상자와 저장 중지 안내를 보였고, 도형을 넣어도 해시와 수정 시각이 그대로였다 |
| 종료 직전 입력 | 통과 | DBML에 한 줄을 입력하고 바로 창을 닫자 그 줄이 저장됐다 |
| 외부 연결 | 없음(표본 감시) | 앱과 그 WebKit 네트워크 프로세스의 소켓을 2초마다 `lsof`로 봤다. 약 3분 30초 동안(ERD·화이트보드·draw.io 사용 포함) 루프백이 아닌 연결은 0개였다. 2초보다 짧은 연결은 놓칠 수 있다 |

M6에서 정한 것:
- M6를 일부 완료로 닫았습니다. 배포 빌드는 디버그 빌드와 같은 프런트엔드 코드를 쓰므로, ERD·화이트보드 내보내기와 SQL·라이브러리 가져오기는 M3·M4 결과를 그대로 씁니다.
- 서명하지 않습니다. 이 Mac에서 빌드해 쓰는 동안은 격리 속성이 붙지 않습니다. 다른 Mac에서 쓰게 되면 [16절](#16-조건이-바뀌면-달라질-점)대로 서명·공증을 넣습니다.

확인하지 않은 것: Wi-Fi를 끈 상태의 실행(완료 조건), 앱에서의 draw.io PNG·SVG 내보내기, draw.io의 PDF·인쇄·도움말 메뉴, 배포 빌드의 오른쪽 클릭 메뉴, 배포 빌드에서의 ERD·화이트보드 내보내기와 SQL·라이브러리 가져오기(M3·M4 결과로 대신함), 큰 문서의 성능과 draw.io 탭 여러 개의 메모리.

## 24. P2 결과 (2026-12-14)

P2를 완료했습니다. ERD 도구막대에 "화이트보드로 복사" 버튼을 넣었습니다. 누르면 `.dbml`과 같은 폴더에 새 `.excalidraw`가 생기고 새 탭으로 열립니다. 디버그 앱(`pnpm tauri build --debug --bundles app`)에서 백그라운드 화면 제어로 확인했습니다.

| 항목 | 결과 | 근거 |
| --- | --- | --- |
| 테스트 | 통과 | Vitest 51개(이 중 `erdToBoard` 5개), `tsc --noEmit` 오류 없음. 검토 뒤 더한 테스트는 고치기 전 계산으로 되돌리면 실패하는 것을 확인했다 |
| 복사 | 통과 | `shop.dbml`(테이블 5개·관계 4개)에서 누르자 `shop.excalidraw`가 새 탭으로 열렸다. 상자 5개와 화살표 4개가 생겼고, 화살표 끝 8개가 모두 상자에 묶였다. 이름표와 까마귀발 머리가 그려졌다 |
| 상자 옮기기 | 통과 | 상자를 선택해 Shift+아래 화살표 키로 옮기자 묶인 화살표가 따라왔고 파일에 저장됐다 |
| 덮어쓰지 않음 | 통과 | 한 번 더 누르자 `shop 2.excalidraw`가 새로 생겼다 |
| 하위 폴더·스키마 | 통과 | `sub/org.dbml`에서 `sub/org.excalidraw`가 생겼다. public이 아닌 테이블은 `audit.logs`처럼 스키마가 이름표에 붙었다 |
| 자기 참조·평행 관계 | 통과(고친 뒤) | 처음에는 고리를 오른쪽 면에 그려, 같은 면에서 나가는 화살표와 겹쳤다. 고리를 윗면으로 옮겼다. 같은 두 테이블 사이 관계 2개는 16px 벌어져 그려졌다 |
| 자기 참조 테이블 옮기기 | 통과(고친 뒤) | 상자를 옮기자 고리의 양 끝만 따라오고 꺾인 부분은 제자리에 남았다. 상자·이름표·고리를 한 그룹으로 묶은 뒤에는 고리 모양 그대로 함께 움직였다 |
| 도구막대 | 통과(고친 뒤) | 버튼이 늘어 좁은 폭에서 버튼 글자가 두 줄로 쪼개졌다. 글자를 쪼개지 않고 버튼을 다음 줄로 넘기게 했다 |
| 독립 검토 | 상·중 0건, 하 4건 반영 | Opus 검토. 덮어쓰기 차단(Rust 저장이 기준 버전 없이 들어오면 있는 파일에 충돌을 돌려줌), id를 새로 만든 뒤에도 화살표 묶임 유지, NaN이 생기지 않음을 확인했다. 하 4건은 같은 두 테이블 사이 관계가 5개 이상이면 화살표가 상자 밖에서 시작, 고리가 3개 이상이면 상자 밖으로 나감, 자기 참조 상자를 옮기면 고리가 일그러짐, 배치된 테이블이 없으면 빈 보드가 생김이다. 넷 다 고쳤다 |
| 배포 앱 | 통과 | `pnpm tauri build --bundles app`(종료 코드 0, 37.6 MiB)으로 다시 만들어 `/Applications/Daedalus.app`을 바꿨다. 배포 앱에서도 `shop`·`sub/org` 복사가 디버그 앱과 같게 됐다 |
| 배치 전 버튼 | 통과 | 위치 파일이 없는 테이블 200개 문서를 열자, 자동 정렬이 도는 동안 "화이트보드로 복사"만 꺼져 있었고 정렬이 끝나자 켜졌다 |
| 테이블 200개 | 통과 | 상자 200개, 화살표 199개(양끝 모두 묶임), 파일 590KB. 누른 뒤 1.2초 안에 파일이 생겼다(화면 제어 도구의 지연을 포함한 상한, 가려진 창) |
| 그룹 안 편집 | 통과 | 자기 참조 상자를 두 번 더블클릭하자 그룹 안으로 들어가 상자만 선택됐다. 옮기자 상자와 이름표만 움직였고 다른 테이블로 가는 화살표는 따라왔다. 고리는 끝점만 따라와 일그러졌다(그룹 밖에서 옮긴 것과 같은 Excalidraw 동작) |
| excalidraw.com | 통과 | 복사한 `org.excalidraw`를 excalidraw.com 캔버스에 떨어뜨리자 상자·이름표·고리·평행 화살표가 그대로 그려졌다. 화살표 8개 끝 모두 묶였고 그룹도 남았다. 머리 이름은 `cardinality_*`로 바뀌어 저장됐다([14절](#14-위험과-대안)). 확인 뒤 excalidraw.com 캔버스를 다시 비웠다(원래 비어 있었음) |
| 반대 방향 | 확인 | `cardinality_*` 머리를 쓴 보드를 앱에서 열면 멈추지 않고 보통 화살표로 그린다. 배경색을 바꿔 저장해도 머리 이름은 그대로 남았다 |

P2에서 정한 것:
- 상자는 ERD 노드와 같은 너비·중심에 두고 높이는 60입니다. 열은 옮기지 않습니다([2절](#2-범위)의 "이름표가 붙은 상자").
- 화살표 머리는 `1`이면 `cardinality_one`, `0..1`이면 `cardinality_zero_or_one`, `*`이면 `cardinality_many`, `0..*`이면 `cardinality_zero_or_many`입니다(Excalidraw 올림에서 바꿈, 25절). DBML의 `*`에는 반드시 있어야 하는지가 없으므로 "1 이상"이 아니라 그냥 "여럿"으로 그립니다. 처음 P2에서는 `crowfoot_one`·`crowfoot_many`만 있어 `0..`(없어도 됨)을 구분하지 않았습니다.
- 같은 두 테이블 사이 관계는 16px씩 벌립니다. 관계가 많으면 상자 높이 안에 들도록 간격을 줄입니다.
- 자기 참조 고리는 상자와 한 그룹입니다. 그래서 그 상자만 고치려면 더블클릭으로 그룹 안에 들어가야 합니다. 꺾인 화살표(elbow)는 쓰지 않았습니다. 변환 단계에서 경로를 계산하지 않고, 자기 자신에 묶인 경우의 동작을 확인하지 못했습니다.
- DBML에 오류가 있으면 마지막으로 성공한 그림을 복사합니다. PNG·SVG 내보내기와 같습니다.
- 같은 이름의 파일이 100개를 넘으면 더 찾지 않고 "파일이 이미 있습니다"를 알립니다.
- ~~excalidraw.com이 바꾼 머리 이름(`cardinality_*`)은 맞추지 않습니다.~~ Excalidraw를 올려 앱도 `cardinality_*`를 씁니다(25절).

확인하지 않은 것: Wi-Fi를 끈 상태의 복사(M6의 남은 확인에 포함), 앞에 띄운 창에서의 복사 시간, 두 상자의 중심이 정확히 같을 때(길이 0인 화살표가 된다).

## 25. Excalidraw 올림 결과 (2026-12-14)

화이트보드의 Excalidraw를 정식판 0.18.1에서 `0.18.0-0d9da45`로 올렸습니다. 이 버전은 npm `next` 태그가 가리키는 2026-12-12 master 빌드입니다. 정식판 최신은 이미 쓰던 0.18.1이었습니다. excalidraw.com이 저장하는 `cardinality_*` 머리는 master 빌드에만 있어서, 사용자가 master 빌드 고정과 `0..1`·`0..*` 구분을 골랐습니다. 디버그 앱과 배포 앱에서 백그라운드 화면 제어로 확인했습니다.

바뀐 API와 앱에서 고친 곳:

| 0.18.1 | 새 빌드 | 앱에서 고친 곳 |
| --- | --- | --- |
| `restore` | 없음 | `restoreElements`와 `restoreAppState`를 직접 부른다. 0.18.1의 `restore`도 이 둘을 불렀다 |
| `exportToBlob`·`exportToSvg` | `exportScene({ type })` | PNG·SVG 내보내기. SVG의 `&nbsp;`는 U+00A0으로 바꾼다 |
| `excalidrawAPI` 속성 | `onExcalidrawAPI` | 이름만 바꿨다 |
| `scrollToContent` | `setViewport({ target })` | 요소 링크 따라가기. 기본 `fit`이 예전 화면 맞춤과 같다 |
| `ExcalidrawElementSkeleton`(패키지 최상위) | `@excalidraw/excalidraw/element/transform` | import 경로 |
| `crowfoot_one`·`crowfoot_many` | `cardinality_*` 6종 | P2 화살표 머리. 예전 이름은 읽을 때 새 이름으로 바뀐다(`normalizeArrowhead`) |

파일 동작이 바뀐 곳:
- 새 편집기는 띄울 때 `initialData`를 다시 복원하면서 보이지 않는 요소(크기 0인 도형, 빈 글자 등)를 삭제 표시합니다. 크기 0인 도형은 띄울 때마다 버전이 올라, 그대로면 보드를 열기만 해도 저장됐습니다(재현함). 앱이 먼저 같은 옵션으로 복원하고, 삭제된 요소를 빼서 넘깁니다.
- 새 `serializeAsJSON`은 삭제한 요소를 파일에 남깁니다. 앱은 저장할 때 빼서 0.18.1 때와 같은 파일을 씁니다.
- 75,000px를 넘는 선·화살표는 새로 삭제 표시됩니다. 열지 않는 조건에 넣었습니다.
- appState에 `lockedMultiSelections`(다중 선택 잠금)가 더 저장됩니다. 탭을 오갈 때도 넘깁니다.

| 항목 | 결과 | 근거 |
| --- | --- | --- |
| 테스트·타입 | 통과 | Vitest 52개(없어도 되는 쪽 머리 테스트 1개 추가), `tsc --noEmit` 오류 없음 |
| 예전 보드 | 통과 | `crowfoot_*` 보드가 까마귀발로 그려졌고, 열기만 해서는 파일이 바뀌지 않았다. 상자를 옮기자 머리가 `cardinality_one`·`cardinality_many`로 저장됐다 |
| 새 머리 | 통과 | `cardinality_zero_or_one`을 쓴 보드가 0이 붙은 머리로 그려졌다 |
| 화이트보드로 복사 | 통과 | `shop.dbml`(users–orders `>`, orders–coupons `>?`)을 복사하자 상자 3개, 이름표 3개, 화살표 2개가 생겼다. 머리는 `cardinality_one`→`cardinality_many`, `cardinality_many`→`cardinality_zero_or_one`이고 양 끝이 모두 묶였다 |
| 링크 | 통과 | 요소 링크 아이콘을 누르자 3000,2000에 있는 대상 상자로 화면이 옮겨졌다(기본 `fit`) |
| 라이브러리 | 통과 | 항목을 넣자 localStorage `daedalus.excalidraw.library`에 저장됐다(2,742바이트) |
| PNG | 통과 | 778×80, 흰 배경, 손글씨 글꼴, 새 머리(10,842바이트) |
| SVG | 통과 | `xmllint` 통과, `&nbsp;` 0개. Excalifont 글꼴 1개가 data URL로 들어갔고 외부 주소는 없었다(39,224바이트). Quick Look 미리보기도 맞게 그렸다 |
| 열기만 하면 저장하지 않음 | 통과(고친 뒤) | 크기 0인 상자와 빈 글자가 든 보드를 열자, 처음에는 둘이 삭제 표시로 저장됐다. 고친 뒤에는 열어도 해시가 그대로였다. 상자 하나를 지우자 남은 요소만 저장됐다 |
| 읽지 못하는 요소 | 통과 | 모르는 요소 종류, 80,000px 선, 크기 0인 "hello" 글자가 든 보드는 각각 "읽지 못하거나 지우는 요소가 1개 있어 열지 않습니다"를 보였고 파일은 그대로였다 |
| excalidraw.com 왕복 | 통과 | 앱이 만든 `shop.excalidraw`를 excalidraw.com 캔버스에 떨어뜨리자 요소 8개, 양 끝 묶임, 0이 붙은 머리, 손글씨 글꼴이 그대로 그려졌다. excalidraw.com에서 타원을 더한 장면(요소 9개)을 파일로 만들어 앱에서 열자 그대로 그려졌고, 열기만 해서는 파일이 바뀌지 않았다. 파일은 저장 메뉴 대신 `localStorage`의 요소와 appState로 만들었다. 로그인 흔적이 있는 브라우저 두 곳은 app.excalidraw.com 로그인으로 넘어가, 깨끗한 Playwright 브라우저를 썼다 |
| 미니맵 | 켬(한때 껐다가 원인 확인 뒤 다시 켬) | 백그라운드로 띄운 앱에서 미니맵을 켜면 빈 칸만 보였다. 원인은 창이 보이지 않아 WebKit이 `requestAnimationFrame`을 멈춘 것이다. 미니맵은 원소 보내기와 그리기를 모두 rAF로 한다. 시험용 빌드(미니맵을 켠 것)를 `tauri://` 스킴 처리기와 가짜 Tauri 호출로 시스템 WKWebView에 띄워 쟀다. 창이 보이면 토글 뒤 0.4초 안에 그려졌다(3번 모두). 화면 밖 창에서는 10초 동안 rAF 0회, 미니맵 빈 칸, 본 캔버스는 정상이었고, 창을 화면 안으로 옮기자 0.5초 안에 그려졌다. 따로, 미니맵 워커는 모든 경우에 `document` 오류로 실패했다. 패키지에서는 작은 공용 도우미(`chunk-SRAX5OIU`)만 불러오는데, 앱 빌드가 그 도우미를 앱 진입 파일(`index-*.js`, 4MB)에 합쳐 워커가 앱 전체를 실행하기 때문이다. 워커 오류 뒤 약 130ms 만에 메인 스레드 대체 경로가 그리므로 빈 칸의 원인은 아니다. 워커 청크를 고친 뒤에는 워커 오류와 그림판 교체 없이 워커가 그렸다(3번 모두, 토글 뒤 약 0.1초) |
| 워커 청크 | 통과(고친 뒤) | `workersStayOffEntry`만 넣은 빌드는 "`minimap-worker.chunk-B2ZuMLdL.js`가 앱 진입 파일 `index-DAmKtymd.js`을 불러옵니다"로 멈췄다. 도우미 그룹을 더하자 통과했다. 두 워커 파일은 `excalidraw-worker-shared`(2,174바이트)와 `rolldown-runtime`만 불러오고, 둘 다 `document`·`window`를 쓰지 않는다. 같은 빌드를 WKWebView에 띄워 워커 파일을 직접 실행하자 둘 다 오류가 없었다. 일부러 `document`를 건드린 대조 워커는 오류가 기록됐다 |
| SVG 글꼴 축소 | 통과(시험 장치) | 한글 글자가 든 보드를 앱의 "SVG 내보내기"로 내보내 `export_file`에 넘어온 바이트를 쟀다. 워커 사용 20,004바이트, 글꼴 축소 워커를 막은 실행(메인 스레드 대체) 592,960바이트, 둘 다 `@font-face` 8개. Tauri 2.12.7의 `manager/mod.rs`는 `.html`에만 CSP를 붙이므로 실제 앱의 워커도 같은 조건이다 |
| 독립 검토 | 중 1건과 하 여러 건 반영 | Fable 검토. 중 1건은 열지 않는 조건이 75,000px 선과 크기 0인 글자를 놓친 것이었다. 하는 탭을 오갈 때 `lockedMultiSelections`가 사라짐, 탭에 돌아올 때 쓸데없는 저장, 링크의 `fit`, 낡은 문서였다. 모두 고쳤다. id가 겹치는 요소와 모르는 종류가 함께 있는 파일은 놓친다(코드에 shortcut 주석) |
| 배포 앱 | 통과 | `pnpm tauri build --bundles app`(종료 코드 0, 37.37 MiB)으로 `/Applications/Daedalus.app`을 바꿨다. shop 보드와 excalidraw.com에서 온 보드가 그려졌다 |

확인하지 않은 것: Wi-Fi를 끈 실행(M6의 남은 확인), 앱 안에서 그리기 도구로 새 도형 그리기(백그라운드로는 캔버스 드래그가 안 됨, M4와 같음), 다중 선택을 잠근 뒤 탭을 오가도 잠금이 남는지, 실제 앱에서 한글 보드의 SVG 크기(시험 장치에서는 워커로 줄여 20KB), 미니맵을 켠 앱을 앞에 띄운 채 보기, excalidraw.com의 저장 메뉴로 받은 파일, 앱을 0.18.1로 되돌렸을 때 새 보드를 읽는지, SVG 기본 크기가 예전과 다른지.

## 26. 3단계 설계 (2026-12-15)

3단계는 네 기능을 M7~M10으로 나눠 이 순서로 만듭니다. 무엇을 할지는 [1절](#1-합의한-결정)의 Q9~Q13에서 사용자가 정했습니다. 이 절에는 그 결정을 구현할 형태(명령, 파일 형식, 규칙)를 적습니다. 형태는 에이전트가 결정에 맞춰 정했고, 독립 검토(Fable)를 받아 고쳤습니다([26.5](#265-독립-검토)).

| 단계 | 기능 | 앞 단계에 기대는 것 |
| --- | --- | --- |
| M7 | 앱 안 파일 관리 | 없음 |
| M8 | ERD 표시 보강 | 없음 |
| M9 | 화이트보드 연결 유지 | M7의 이름 바꾸기(연결 경로를 고친다), M8의 그룹·메모·보기(복사 대상이 된다) |
| M10 | 마이그레이션 SQL | 없음. 가장 커서 마지막에 둔다 |

새로 생기거나 크게 바뀌는 파일입니다.

```text
src-tauri/src/workspace.rs      (바뀜) 폴더 목록, 폴더 만들기, 문서 옮기기, 휴지통          M7
src-tauri/src/git.rs            (새)   커밋 목록, 커밋의 파일 내용                         M10
src/app/Sidebar.tsx             (바뀜) 폴더 트리, 항목 메뉴, 끌어 놓기                      M7
src/app/fileOps.ts              (새)   영향받는 탭 찾기, 경로·이름 계산(순수 함수)            M7
src/erd/model.ts, parse.ts      (바뀜) 그룹, 메모, 보기, 관계 설정                          M8
src/erd/layout.ts               (바뀜) 위치 파일 version 2, ELK 묶음 노드                   M8
src/erd/GroupNode.tsx, NoteNode.tsx (새)                                                  M8
src/bridge/erdToBoard.ts        (바뀜) 그룹·메모·보기, 연결 표시, 화살표 방향 고정            M9
src/bridge/boardSync.ts         (새)   갱신 계획(순수 함수), 원본 경로 고치기                M9
src/erd/migrate/                (새)   snapshot.ts, diff.ts, sql/*.ts, fixtures/            M10
scripts/migration-check.mjs     (새)   Docker 왕복 시험                                     M10
```

### 26.1 M7 파일 관리

**하는 일**
- 사이드바를 폴더 트리로 바꿉니다. 폴더는 펼치고 접을 수 있고, 펼친 상태는 메모리에만 둡니다.
- 문서 이름을 바꿉니다. 이름 칸에서는 확장자를 뺀 부분만 고칩니다.
- 문서를 끌어 다른 폴더나 맨 위 단계에 놓으면 옮깁니다.
- 문서와 폴더를 휴지통으로 보냅니다. 앱 안의 확인 창을 거칩니다. 네이티브 대화상자를 쓰지 않는 이유는 둘입니다. 프런트엔드에는 대화상자 권한이 없고, 네이티브 창이 닫힐 때의 포커스 이벤트가 `checkAllDocs`를 삭제와 겹쳐 돌리기 때문입니다.
- 새 폴더를 만듭니다. 새 문서와 SQL 가져오기 결과는 사이드바에서 고른 폴더에 만듭니다. 문서를 골랐으면 그 문서가 있는 폴더입니다.
- 항목마다 `⋯` 버튼과 오른쪽 클릭이 같은 메뉴를 엽니다. 문서 메뉴는 이름 바꾸기와 휴지통으로 보내기이고, 폴더 메뉴는 새 ERD·새 화이트보드·새 draw.io·새 폴더와 휴지통으로 보내기입니다. `⋯` 버튼을 두는 이유는 오른쪽 클릭 메뉴를 백그라운드 화면 제어로 열 수 없어서입니다([15절](#15-미확인-사항)). `⋯` 버튼은 늘 보입니다. 마우스를 올려야 보이게 하면 백그라운드 화면 제어로 누를 수 없습니다(M7 구현 때 바꿈, [27절](#27-m7-결과-2026-12-15)).

**하지 않는 일**
- 폴더 이름 바꾸기·옮기기: 그 안의 열린 탭과 보드 연결을 한꺼번에 고쳐야 합니다. 필요해지면 `move_doc`을 폴더로 넓힙니다.
- 확장자 바꾸기, 복제, 휴지통에서 되돌리기: 되돌리기는 Finder에서 합니다.

**Rust 명령.** `workspace.rs`에 둡니다. 경로 검증과 저장 잠금을 함께 쓰기 때문입니다.

```rust
#[derive(Serialize)]
pub struct Listing { pub docs: Vec<DocEntry>, pub folders: Vec<String> }
#[derive(Serialize)]
pub struct FolderContents { pub docs: u32, pub others: u32, pub capped: bool }

#[tauri::command] fn list_docs(state) -> Result<Listing, String>;   // 바뀜: folders를 더한다
#[tauri::command] fn create_folder(state, path: String) -> Result<(), String>;
#[tauri::command] fn move_doc(state, from: String, to: String) -> Result<(), String>; // 이름 바꾸기와 옮기기
#[tauri::command] fn folder_contents(state, path: String) -> Result<FolderContents, String>;
#[tauri::command] fn trash(state, path: String) -> Result<(), String>; // 문서(ERD는 위치 파일까지) 또는 폴더
```

규칙
- **폴더 목록.** 두 가지 폴더만 돌려줍니다. 하나는 하위 어딘가에 문서가 들어 있는 폴더이고, 다른 하나는 점으로 시작하지 않는 항목이 하나도 없는 폴더(빈 폴더)입니다. 목록에 든 폴더를 품은 폴더도 넣습니다. 그래야 빈 폴더만 든 폴더를 골라 그 안에 새 문서를 만들 수 있습니다(M7 검토 때 더함). 코드 저장소를 작업 폴더로 열어도 `src/components` 같은 폴더로 트리가 차지 않게 하고, 방금 만든 빈 폴더는 Finder가 `.DS_Store`를 만든 뒤에도 보이게 하기 위해서입니다. 건너뛰는 폴더(점으로 시작하는 폴더, `node_modules`, 링크)와 깊이 8 제한은 문서 목록과 같습니다.
- **새 명령의 경로 검증.** 문서 경로 규칙([6.1](#61-규칙))에 세 가지를 더합니다.
  - 폴더 경로는 확장자 검사 대신 빈 경로, 점으로 시작하는 구성요소, `node_modules`를 거부합니다. 그래서 작업 폴더 자체와 `.git`은 만들거나 지울 수 없습니다. 폴더 경로는 실제 폴더여야 합니다.
  - `create_folder`, `move_doc`, `trash`는 경로의 어느 구성요소도 링크가 아니어야 합니다(`symlink_metadata`로 검사). 읽기·저장과 달리 중간 폴더 링크도 따라가지 않습니다. 통째로 옮기거나 지우는 명령이 링크를 따라 작업 폴더 밖에 손대지 않게 하기 위해서입니다.
  - `move_doc`의 `from`은 일반 파일이어야 합니다.
- **`create_folder`.** 부모 폴더가 있어야 하고 한 단계만 만듭니다. 이미 있으면 오류입니다.
- **`move_doc`.**
  - `from`과 `to`는 문서 경로이고 확장자가 같아야 합니다. `.dbml.layout.json`은 직접 옮기지 못합니다.
  - `to`가 들어갈 폴더는 이미 있어야 합니다.
  - `to`가 이미 있으면 거부합니다. 대소문자만 바꾸는 경우(`Orders.dbml` → `orders.dbml`)는 APFS에서 같은 파일이므로, 장치·inode 번호가 `from`과 같으면 허용합니다. 한글 정규화(NFC/NFD)만 다른 이름도 같은 규칙으로 허용됩니다.
  - `.dbml`이면 위치 파일도 함께 옮깁니다. 옮기기 전에 두 대상 이름이 모두 비어 있는지 봅니다. 위치 파일 대상도 원래 위치 파일과 inode가 같으면 비어 있는 것으로 봅니다. 지운 ERD의 위치 파일(사이드바에 보이지 않음)이 대상 자리에 남아 있으면 거부하고, 오류에 그 파일 이름을 넣습니다. 새 ERD가 남의 배치를 물려받지 않게 하기 위해서입니다.
  - 위치 파일 이동이 실패하면 먼저 옮긴 `.dbml`을 되돌립니다. 되돌림까지 실패하면 두 파일의 지금 경로를 오류에 적습니다.
  - `rename`은 파일의 수정 시각을 바꾸지 않습니다. 그래서 버전 문자열도 그대로입니다.
  - 확인과 `rename` 사이의 간격은 `save_doc`과 같은 이유로 허용합니다. 앱 안의 저장과는 `WorkspaceState` 잠금으로 줄을 세웁니다.
- **`trash`.** macOS `NSFileManager`의 `trashItemAtURL`로 보냅니다. 이 함수의 바인딩이 든 `objc2-foundation` 0.3.2는 Tauri가 이미 쓰는 크레이트입니다(`Cargo.lock` 확인). 그래서 새 크레이트를 받지 않고 기능(`NSFileManager`, `NSURL`)만 켭니다. 바인딩이 safe 함수라 unsafe 코드도 없습니다. `.dbml`이면 `.dbml`을 먼저 보내고 위치 파일을 보냅니다. 위치 파일만 실패하면 남은 위치 파일 이름을 오류에 적습니다. `.dbml`은 이미 휴지통에 있어 되돌릴 수 있습니다.
- **`folder_contents`.** 폴더 안의 일반 파일을 모두 셉니다. 숨은 파일도 세고, 링크는 따라가지 않습니다. 1만 개에서 멈추고 `capped`를 켭니다. 확인 창은 "문서 3개와 다른 파일 12개를 휴지통으로 보냅니다"처럼 씁니다.

**프런트엔드 흐름.** 이름 바꾸기·옮기기·삭제에 공통이고, `App.tsx`의 `relocate`가 이 순서를 가집니다. `fileOps.ts`에는 경로 계산과 영향받는 탭 고르기 같은 순수 함수만 둡니다.
1. 영향받는 탭을 찾습니다. 문서면 그 문서의 탭, 폴더면 경로가 `폴더/`로 시작하는 탭 전부입니다. 옮기기·이름 바꾸기에서 `to`가 이미 탭에 열려 있으면 거부합니다. 밖에서 지워진 문서의 탭이 남아 있을 때 탭과 열린 문서의 키가 겹치기 때문입니다.
2. 그 탭들을 `flushTab`합니다. 충돌이나 저장 실패가 남은 탭이 있으면 멈추고 그 탭을 보여 줍니다. 해결하지 않은 내용이 옛 경로에 묶여 있기 때문입니다.
3. 그 탭들의 `DocController`를 멈춥니다(`freezeTabs`). 대기 타이머를 끄고, 진행 중인 저장을 기다리고, 이후 저장을 거부합니다. 멈추는 사이에 새 입력이 들어왔으면 멈춤을 풀고 2처럼 그 탭을 보여 줍니다.
4. Rust 명령을 부릅니다. 실패하면 멈춤을 풀고(`thawTabs`) 오류를 알립니다. 멈춘 동안 들어온 입력은 풀 때 저장됩니다.
5. 이름 바꾸기·옮기기면 탭의 경로를 새 경로로 바꿉니다. 편집기는 경로를 키로 다시 마운트되어 새 경로에서 읽습니다. 삭제면 탭을 닫습니다. 멈춘 컨트롤러는 편집기가 내려갈 때 열린 문서 목록에서 빠집니다. 멈춤을 `useDocument`의 정리 함수에 넣지 않는 이유는 React StrictMode가 정리 함수를 두 번 돌려 살아 있는 문서를 멈추기 때문입니다.
6. 목록을 새로 읽습니다.

다시 마운트하므로 그 문서의 실행 취소 기록은 사라집니다. 코드에 `shortcut: 이름을 바꾸면 실행 취소 기록이 사라진다, DocController가 경로를 바꿔 들게 하면 남는다`로 남깁니다.

3에서 Rust 명령 전에 멈추는 이유가 있습니다. 기준 버전이 있는 문서는 옛 경로로 늦게 저장해도 `save_doc`이 충돌(`diskVersion: null`)을 돌려주고 파일을 되살리지 않습니다([6.1](#61-규칙)의 충돌 규칙). 그러나 한 번도 저장하지 않은 문서(SQL을 가져온 직후 자동 정렬이 끝나기 전의 위치 파일)는 기준 버전이 없습니다. 그래서 늦은 저장이 옛 경로에 새 파일을 만듭니다. 처음 설계는 명령이 끝난 뒤 컨트롤러를 닫았습니다. 그러면 명령이 도는 동안 시작된 저장이 잠금을 기다렸다가 옮긴 뒤에 옛 경로로 들어갑니다. 명령 전에 멈추면 이 틈이 없습니다(M7 구현 때 바꿈).

**끌어 놓기.** 포인터 이벤트로 직접 만듭니다. 문서 줄에서 누른 뒤 5px 넘게 움직이면 끌기로 보고, 놓은 자리의 가장 가까운 `data-drop` 요소가 놓을 곳입니다. 폴더 줄은 그 폴더, 문서 줄은 그 문서가 있는 폴더, 트리의 빈 곳은 맨 위 단계입니다. 같은 폴더에 놓으면 아무 일도 하지 않습니다. 처음 설계는 HTML 끌어 놓기(`draggable`, `dragover`, `drop`)였습니다. 디버그 앱에서 백그라운드 화면 제어로 끌자 아무 일도 일어나지 않아 바꿨습니다([27절](#27-m7-결과-2026-12-15)). 사람 손의 마우스로도 안 되는지는 확인하지 않았습니다. 포인터 이벤트는 앱 밖에서 끌어온 파일을 받지 않으므로 그 경우를 따로 막을 필요도 없습니다. 놓는 이벤트를 놓쳐도 남은 끌기가 다음 클릭을 옮기기로 만들지 않게, 누를 때마다 창의 캡처 단계에서 끌기 상태를 먼저 지웁니다. `e.buttons`로 판단하지 않는 이유는 백그라운드 화면 제어의 끌기에서 그 값이 0으로 와 끌기가 바로 취소됐기 때문입니다.

**검증**
- `cargo test`(임시 폴더)
  - 폴더 목록 규칙. `.DS_Store`만 든 폴더가 나오는지 봅니다.
  - 경로 거부: 빈 경로, `.git`, `..`, `node_modules`, 중간 폴더 링크
  - `create_folder`, `folder_contents`
  - `move_doc`
    - 위치 파일이 함께 감
    - 대상이 있으면 거부
    - 대상 위치 파일만 있어도 거부하고, 오류에 그 이름이 있음
    - 위치 파일이 있는 ERD의 대소문자만 바꾸기
    - 버전 유지
    - ~~되돌림: `to`는 255바이트 안이고 `to + ".layout.json"`은 넘는 이름으로 위치 파일 이동을 실패시킨 뒤, `.dbml`이 옛 경로에 그대로인지 봅니다.~~ 이 이름은 옮기기 전 검사(대상 위치 파일 이름 확인)에서 먼저 거부되어 되돌림까지 가지 않습니다. 그 테스트는 아무것도 옮겨지지 않았는지 봅니다. 되돌림은 원래 위치 파일을 잠가(`chflags uchg`) 둘째 `rename`만 실패하게 해서 봅니다.
  - `trash`는 실제 휴지통에 넣으므로 `cargo test`에서 빼고 앱에서 확인합니다.
- Vitest
  - 경로 목록을 트리로 만들기
  - 영향받는 탭 고르기
  - 이름 검사(빈 이름, `/`, 점으로 시작)
  - 멈춘 `DocController`가 저장하지 않음, 진행 중인 저장을 기다림, 풀면 멈춘 동안의 입력을 저장함
- 앱: [13절](#13-마일스톤)의 M7 완료 조건.

### 26.2 M8 ERD 표시 보강

**모델.** `parse.ts`가 `@dbml/parse`의 `tableGroups`, `notes`, `diagramViews`, 관계 설정을 읽어 `ErdModel`에 넣습니다. 화면 코드는 지금처럼 `ErdModel`만 봅니다.

```ts
// erd/model.ts (더하거나 바뀌는 부분)
export interface ErdRef {
  id: string; ends: [ErdRefEnd, ErdRefEnd];
  name?: string; color?: string; onDelete?: string; onUpdate?: string; note?: string;
}
export interface ErdGroup { name: string /* DBML에 쓴 이름 */; tables: TableId[]; color?: string; note?: string }
export interface ErdNote { name: string; content: string; color?: string } // 최상위 메모(sticky note). color "none"은 바탕 없음
export interface ErdView { name: string; tables: TableId[]; notes: string[] } // parse.ts가 아래 규칙으로 풀어 둔 결과
export interface ErdModel { tables: ErdTable[]; refs: ErdRef[]; groups: ErdGroup[]; notes: ErdNote[]; views: ErdView[] }
```

- DBML은 표 하나를 두 그룹에 넣으면 오류를 냅니다(2026-12-15 확인). 그래서 그룹 상자끼리는 겹치지 않습니다.
- DBML은 테이블·그룹·메모가 같은 이름(`billing`)을 쓰는 것을 허용합니다(검토에서 실행 확인). 그래서 React Flow 노드 id에 종류를 붙입니다. 테이블은 지금처럼 테이블 id를 쓰고, 그룹은 `group:<이름>`, 메모는 `note:<이름>`입니다. 위치 변경 처리기는 노드 종류로 나눠 처리합니다. 지금 처리기는 옮겨진 노드를 모두 테이블 위치로 저장하므로 그대로 두면 그룹·메모 위치가 테이블 자리에 섞입니다.

**보기(DiagramView)**
- 도구막대에 "보기" 선택을 둡니다. 기본은 "전체"이고, DBML에 적힌 보기가 그 뒤에 나옵니다. 고른 보기는 탭 메모리에만 둡니다.
- 보기에 무엇이 보이는지는 `parse.ts`가 정합니다. `@dbml/parse`가 돌려주는 `visibleEntities` 값을 여덟 가지 보기로 확인했습니다(2026-12-15). 검토에서 일곱 가지 조합을 더 돌려 아래 규칙과 맞음을 확인했습니다.

  | DBML | `tables` | `tableGroups` | `schemas` | `stickyNotes` |
  | --- | --- | --- | --- | --- |
  | `Tables { users }` | `[users]` | `[]` | `[]` | `null` |
  | `Tables { users } TableGroups { g }` | `[users]` | `[g]` | `[]` | `null` |
  | `Tables { * }` | `[]` | `[]` | `[]` | `null` |
  | `TableGroups { g }` 또는 `TableGroups { * }` | `[]` | `[g]` (별표도 목록으로 풀림) | `[]` | `null` |
  | `Schemas { public }` | `[]` | `[]` | `[public]` | `null` |
  | `Notes { todo }` | `null` | `null` | `null` | `[todo]` |
  | `Tables { users } Notes { * }` | `[users]` | `[]` | `[]` | `[]` |
  | 빈 보기 `{}` | `null` | `null` | `null` | `null` |

  `[]`가 늘 "전부"라면 `Tables { users }`도 모든 표를 보여야 합니다. 그렇게 읽을 수 없으므로 표는 다음 규칙으로 풉니다.
  - 세 칸(`tables`, `tableGroups`, `schemas`)이 모두 `null`이면 표가 없습니다.
  - 세 칸이 모두 `[]`이면 표 전부입니다.
  - 그 밖에는 목록이 든 칸만 합칩니다. 적은 표 ∪ 적은 그룹의 표 ∪ 적은 스키마의 표입니다. `[]`인 칸은 보태지 않습니다.
  - 메모는 `null`이면 없음, `[]`이면 전부, 목록이면 그것입니다.
  - 그룹이 하나도 없는 DBML의 `TableGroups { * }`는 세 칸이 모두 `[]`가 되어 표 전부로 풀립니다. 쓸 일이 거의 없어 그대로 둡니다.

  dbdiagram.io는 보기 전환을 유료 플랜에서만 열어 맞춰 보지 못했습니다. 대신 DBML 문서의 DiagramView 설명과 맞춰 봤습니다. 문서는 별표를 "그 칸 전부"로, 여러 칸을 합집합으로, 빈 보기를 "아무것도 없음"으로 설명합니다. 파서는 `Tables`나 `Schemas`에 별표가 하나라도 있으면 세 칸을 모두 `[]`로 주므로, 다른 칸과 섞어도 표 전부가 됩니다(2026-12-15, [28절](#28-m8-결과-2026-12-15)).
- 양 끝 표가 모두 보이는 관계만 그립니다. 그룹 상자는 보이는 표가 하나라도 있는 그룹만, 보이는 표만 감싸서 그립니다.
- 숨은 표의 위치는 그대로 둡니다. 보기들은 위치 하나를 함께 씁니다(Q11).
- 자동 정렬은 보기와 관계없이 표 전부를 정렬합니다. 보기 안에서는 정렬 뒤 보이는 것에 화면을 맞춥니다.
- PNG·SVG 내보내기와 화이트보드 복사는 보이는 것만 담습니다. SQL 내보내기와 마이그레이션은 보기와 관계없이 스키마 전부를 씁니다. SQL은 그림이 아니기 때문입니다.

**그룹 상자**
- React Flow 노드(`type: "tableGroup"`)로 그리고 표보다 뒤(`zIndex`)에 둡니다.
- 위치와 크기는 저장하지 않습니다. 속한 표들을 감싸는 사각형(여백 24px, 위쪽에 이름표 자리 28px)을 매번 계산합니다. 표 크기는 React Flow가 잰 값을 쓰고, 아직 재지 못했으면 `estimateSize`를 씁니다.
- 색은 DBML `color`이고 없으면 회색입니다. 테두리는 그 색, 바탕은 그 색을 옅게(불투명도 0.12) 칠합니다. 이름표에 그룹 이름을 쓰고, 마우스를 올리면 `note`를 보여 줍니다.
- 끌기 손잡이는 이름표뿐입니다. 바탕은 포인터를 받지 않습니다. 큰 그룹 바탕 위에서 화면을 옮기려다 그룹 전체가 움직이지 않게 하기 위해서입니다.
- 이름표를 끌면 상자 자신의 위치 변경은 버리고, 같은 거리만큼 속한 표들을 옮깁니다. 보기 안에서도 숨은 표까지 함께 옮깁니다. 아니면 "전체" 보기에서 그룹이 찢어집니다. 끌기가 끝나면 표 위치를 저장합니다.
- 그룹 상자는 선택되지 않습니다(구현에서 바꿈, [28절](#28-m8-결과-2026-12-15)). 끌기 거리는 끌기 전 위치에서 재므로, 선택한 표와 함께 끌려도 같은 위치가 다시 쓰일 뿐 두 배로 움직이지 않습니다. ERD의 끌기에는 실행 취소가 없습니다.
- 그룹에 속한 새 표도 지금 규칙대로 기존 배치 전체의 아래에 놓습니다. 그래서 그룹 상자가 아래로 늘어나 다른 표를 덮을 수 있습니다. 코드에 `shortcut: 그룹의 새 표를 기존 배치 아래에 놓아 그룹 상자가 늘어난다, 불편하면 그룹 옆 빈자리를 찾는 배치를 더한다`로 남깁니다. 자동 정렬을 누르면 정리됩니다.
- 자동 정렬은 그룹을 ELK의 묶음 노드(compound node)로 넘겨 같은 그룹의 표를 모읍니다. ELK는 묶음 안 노드의 좌표를 부모 기준으로 돌려주므로 절대 좌표로 바꿉니다. 그룹을 넘는 선을 함께 정렬하려면 `elk.hierarchyHandling: INCLUDE_CHILDREN`을 씁니다.
- 손으로 옮기다 보면 다른 표가 그룹 상자 안에 들어갈 수 있습니다. 막지 않습니다.

**메모(sticky note)**
- React Flow 노드(`type: "stickyNote"`)로 그립니다. React Flow `NodeResizer`로 크기를 바꿀 수 있고, 최소 크기는 120×60입니다.
- 글은 공백과 줄바꿈을 그대로 보여 주고 마크다운은 해석하지 않습니다. 글이 길면 노드 안에서 스크롤합니다.
- 색은 DBML `color`이고 없으면 연한 노랑입니다. `none`이면 바탕 없이 테두리만 그립니다.
- 위치와 크기는 위치 파일의 `notes`에 저장합니다(아래). 위치가 없는 메모는 새 표처럼 기존 배치 아래에 놓고 200×120으로 시작합니다.
- 자동 정렬은 메모를 옮기지 않습니다. 메모는 사람이 의미를 두고 놓은 자리이기 때문입니다.

**관계선**
- `color`가 있으면 선 색으로 씁니다.
- 이름, `ON DELETE`·`ON UPDATE`, `note` 중 하나라도 있으면 선에 마우스를 올릴 때 작은 설명 상자를 띄웁니다. 선 위에 늘 쓰지 않는 이유는 표가 많으면 글자가 선과 표를 덮기 때문입니다.
- 첫 열끼리만 잇는 지금 방식과 카디널리티 라벨은 그대로 둡니다.

**위치 파일 version 2**

```json
{
  "version": 2,
  "tables": { "public.users": { "x": 120, "y": 80 } },
  "notes": { "todo": { "x": 480, "y": 400, "width": 200, "height": 120 } },
  "viewport": { "x": 0, "y": 0, "zoom": 1 }
}
```

- 메모 위치가 하나도 없으면 지금처럼 `version: 1`로 씁니다. 메모 위치가 처음 생길 때 2가 됩니다. 그래서 메모를 쓰지 않는 기존 위치 파일은 한 글자도 바뀌지 않습니다.
- 버전을 올리는 이유가 있습니다. 지금 앱은 위치 파일을 저장할 때 모르는 최상위 키를 버립니다. `notes`를 version 1 파일에 넣으면 예전 앱이 메모 위치를 조용히 지웁니다. 2로 올리면 예전 앱은 읽기를 거부하고 "새로 배치해 덮어쓰기"를 묻습니다. 대가는 그 버튼을 누르면 표 위치까지 잃는다는 것입니다. 버전을 올리지 않는 쪽은 메모 위치만 조용히 잃습니다. 둘 다 예전 빌드를 다시 쓸 때만 생기는 일이라, 조용한 손실보다 묻는 쪽을 골랐습니다.
- `parseLayout`은 1과 2를 모두 읽습니다. 1은 `notes`가 빈 상태로 읽습니다. 메모리에서는 늘 `notes`를 가지고, 저장할 때 버전을 정합니다.
- 메모의 키는 메모 이름입니다. 이름을 바꾸면 위치를 잃습니다. 표와 같은 규칙입니다.

```ts
// erd/layout.ts (바뀌는 부분)
export interface LayoutFile { tables: Record<TableId, XY>; notes: Record<string, XY & Size>; viewport?: XY & { zoom: number } }
export function parseLayout(text: string | null): LayoutFile | null; // version 1, 2만 읽는다
export function serializeLayout(layout: LayoutFile): string;        // notes가 비었으면 version 1, 아니면 2
```

**검증**
- Vitest `parse.ts`: 그룹, 메모, 보기 규칙(위 표의 여덟 경우와 그룹 없는 `TableGroups { * }`), 관계의 이름·색·삭제 규칙을 읽음. `parse.reference.test.ts`에 그룹 색, 메모 색, 관계 색과 규칙을 `@dbml/core`와 비교하는 항목을 더합니다.
- Vitest `layout.ts`: version 1 읽기, 메모가 없으면 version 1로 씀, 있으면 2, 3은 거부.
- Vitest `flow.ts`: 그룹 상자 사각형, 같은 이름의 테이블·그룹·메모가 다른 노드 id를 가짐, 보기에서 숨은 표와 그 관계를 뺌, 보이는 표만 감싸는 그룹 상자.
- 앱: [13절](#13-마일스톤)의 M8 완료 조건.

### 26.3 M9 화이트보드 연결 유지

**연결 표시**
- 복사로 만든 요소마다 `customData.daedalus = { source, view?, key }`를 붙입니다.
  - `source`: 원본 `.dbml`의 작업 폴더 기준 경로
  - `view`: 복사할 때 고른 보기 이름. 갱신도 같은 보기로 합니다.
  - `key`: ERD의 무엇에서 왔는지. `table:public.users`(표 상자), `ref:…`(관계 화살표), `group:billing`(그룹 바탕), `group-label:billing`(그룹 이름표 글), `note:todo`(메모 상자)
  - 관계의 키는 양 끝을 `public.orders(user_id)`처럼 써서 정렬한 뒤 `~`로 잇습니다. DBML에서 `a > b`를 `b < a`로 고쳐 써도 같은 화살표로 봅니다. 양 끝이 같은 관계는 방향과 관계없이 DBML 파서가 오류로 막으므로(검토에서 실행 확인) 키가 겹치지 않습니다.
  - 키에 컬럼 이름이 들어가므로, 외래키 컬럼 이름만 바꿔도 갱신 때 화살표를 새로 만듭니다([14절](#14-위험과-대안)).
  - 상자 안 이름표 글(상자에 묶인 텍스트)에는 붙이지 않습니다. 상자의 `boundElements`로 찾습니다.
- Excalidraw는 `restoreElements`, `serializeAsJSON`, `convertToExcalidrawElements`에서 `customData`를 지킵니다(2026-12-15, `0.18.0-0d9da45` 소스 확인). excalidraw.com을 거친 뒤에도 남는지는 M9에서 확인합니다(확인하지 못함, [15절](#15-미확인-사항)).
- 보드 전체의 연결 정보는 따로 두지 않습니다. Excalidraw가 `appState`의 모르는 키를 저장하지 않기 때문입니다. 연결된 요소들의 `source`가 곧 보드의 연결입니다. 연결된 요소를 다른 보드에 붙여 넣으면 그 보드도 연결됩니다.
- P2로 이미 만든 보드에는 이 표시가 없어 연결되지 않습니다. 연결하려면 다시 복사합니다.

**`erdToBoard`의 변화**
- 입력으로 그룹, 메모, 보기를 받습니다.
- 그룹은 바탕 사각형과 왼쪽 위 이름표 글로 만들고, 요소 배열 맨 앞(가장 아래에 그려지는 쪽)에 둡니다. Excalidraw 그룹(`groupIds`)으로는 묶지 않습니다. 묶으면 표 하나를 고칠 때마다 더블클릭으로 그룹 안에 들어가야 합니다.
- 메모는 색 사각형 안에 글을 묶어 만듭니다.
- 관계 화살표는 키에서 정렬한 끝 순서대로 만듭니다(시작 = 키의 첫 끝). 지금처럼 DBML에 쓴 순서를 따르면, `a > b`를 `b < a`로 고쳐 쓸 때 키는 같은데 시작과 끝이 뒤집혀 갱신이 머리를 반대로 붙입니다.
- 모든 요소에 연결 표시를 붙입니다.

**갱신**
- 보드 도구막대에 "ERD에서 갱신" 버튼을 둡니다. 연결된 요소가 있을 때만 보입니다.
- 맞추는 단위는 `(source, view)`입니다. 한 보드에 같은 원본의 다른 보기에서 온 요소가 섞여 있어도 서로를 지우지 않습니다. 단위가 여럿이면 계획을 이어 붙여 `updateScene`을 한 번만 부릅니다. 실행 취소 한 번에 모두 되돌아가게 하기 위해서입니다.
- 원본을 읽습니다. 원본 ERD가 탭에 열려 있으면 편집기의 지금 텍스트를, 아니면 디스크의 `.dbml`을 씁니다. 파싱에 실패하면 갱신하지 않고 오류를 알립니다. 복사와 달리 보드 쪽에는 "마지막으로 성공한 그림"이 없기 때문입니다. 연결의 `view`가 DBML에 없으면(지우거나 이름을 바꿈) 이것도 갱신하지 않고 알립니다. 빈 보기로 풀면 연결 요소가 전부 지워지기 때문입니다. 표도 메모도 없는 ERD(빈 파일 등)도 같은 이유로 갱신하지 않습니다. 열린 ERD 탭은 디스크에서 사라진 문서의 빈 텍스트를 내주지 않아, 이 경우는 "원본 없음"이 됩니다(M9 검토, [29절](#29-m9-결과-2026-12-15)).
- "있어야 할 요소"는 모델과 보기로만 만듭니다. ERD 위치 파일은 읽지 않습니다. 위치 파일이 없거나 읽을 수 없을 때 `erdToBoard`가 표를 빼서, 연결 요소가 전부 "보드에만 있음"으로 지워지는 일을 막기 위해서입니다. `erdToBoard`에 넘기는 사각형은 이렇게 정합니다.
  - 보드에 이미 있는 상자는 그 상자의 지금 사각형입니다.
  - 새 상자는 보드의 모든 요소를 감싸는 사각형 바로 아래에 한 줄로 놓은 자리입니다. 크기는 `estimateSize`로 정하고, 메모는 200×120입니다.
  - 그래서 새 화살표의 끝점이 보드에 있는 상자의 테두리에 맞습니다.
- 보드에서 같은 단위의 요소와 키로 맞춥니다. 같은 키의 요소가 여럿이면(사람이 복제함) 모두 "보드와 ERD에 모두 있음"으로 다룹니다.

  | 경우 | 처리 |
  | --- | --- |
  | 보드와 ERD에 모두 있음 | 위치, 크기, 색, 선, 글꼴, 각도, 잠금은 보드의 것을 둡니다. 바꾸는 것은 메모 글, 그룹 이름표 글, 화살표 머리(카디널리티)뿐입니다. 글은 `originalText`로 비교합니다. 상자 너비를 바꾸면 줄바꿈된 `text`가 늘 달라 "바뀜"으로 잘못 보기 때문입니다 |
  | ERD에만 있음 | 새로 만듭니다. 새 화살표는 묶음 id를 보드 상자의 id로 바꾸고, 그 상자의 `boundElements`에도 더합니다. 새 그룹 바탕은 요소 배열 맨 앞에 넣습니다 |
  | 보드에만 있음(ERD에서 사라짐) | 지웁니다. 상자에 묶인 이름표 글과, 그 상자에 묶인 연결된 화살표도 함께 지웁니다. 사람이 그려 그 상자에 묶은 화살표는 지우지 않고 묶음만 풉니다 |
  | 연결 표시가 없는 요소 | 건드리지 않습니다 |

- 지울 요소가 있으면 적용하기 전에 개수를 보여 주고 확인을 받습니다. 실행 취소 기록은 탭을 오가면 사라지므로([14절](#14-위험과-대안)) 실행 취소만 믿지 않습니다. 확인한 뒤 다시 계산한 삭제 개수가 다르면 다시 묻습니다.
- 표의 키는 표 이름이므로, ERD에서 표 이름을 바꾸면 보드에서는 옛 상자를 지우고 새 상자를 만듭니다. 그 표 하나의 보드 배치를 잃습니다. ERD 위치 파일의 같은 한계([14절](#14-위험과-대안))를 따릅니다.
- 보드에서 지운 표 상자도 갱신하면 다시 생깁니다. 보드는 "사람이 일부러 지운 것"과 "아직 없는 것"을 구별하지 못합니다. 일부 표만 두고 싶으면 DiagramView로 보기를 만들어 그 보기로 복사합니다.
- ERD에서 바뀐 색(머리글 색, 메모 색, 그룹 색)은 보드로 옮기지 않습니다. 색은 처음 복사할 때만 씁니다. 보드에서 사람이 바꾼 색과 구별할 수 없기 때문입니다.
- 그룹 바탕의 크기는 다시 계산하지 않습니다(모양이기 때문). 새 표가 그룹에 들어와도 아래 빈 곳에 놓이므로 바탕 밖에 있게 됩니다. 결과 알림에 이를 적습니다.
- 바뀐 요소는 `newElementWith`로 `version`을 올리고 `id`는 그대로 둡니다. 전체 배열을 `updateScene({ elements, captureUpdate: CaptureUpdateAction.IMMEDIATELY })`로 한 번에 넣습니다. 그래서 같은 탭에 있는 동안은 실행 취소 한 번에 갱신 전체가 되돌아갑니다. 저장은 기존 자동 저장이 합니다.
- 메모 글이 길어지면 상자보다 커질 수 있습니다. 글 요소의 크기를 다시 재는 공개 API가 있는지 M9 첫 단계에서 봅니다. 없으면 글이 바뀐 글 요소만 새로 만들어 같은 상자에 다시 묶습니다. (M9 결과: 공개 API는 없어 `restoreElements`로 다시 잽니다. [29절](#29-m9-결과-2026-12-15))
- 끝나면 "요소 2개 추가, 1개 삭제, 3개 바뀜"처럼 알립니다. 바뀐 것이 없으면 "이미 ERD와 같습니다"를 알립니다.

```ts
// bridge/erdToBoard.ts
export interface BoardLink { source: string; view?: string; key: string }
export function erdToBoard(model: ErdModel, rects: Record<TableId, Rect>, notes: Record<string, Rect>,
  link: { source: string; view?: string }): ExcalidrawElementSkeleton[];

// bridge/boardSync.ts (순수 함수. 캔버스가 필요 없어 Vitest로 덮는다)
export interface SyncReport { added: number; removed: number; changed: number }
export function planSync(scene: readonly ExcalidrawElement[], desired: readonly ExcalidrawElement[],
  unit: { source: string; view?: string }): { elements: readonly ExcalidrawElement[]; report: SyncReport }; // 바뀐 것이 없으면 scene을 그대로 돌려준다
// 요소의 customData.daedalus.source만 바꾼다. 바꿀 것이 없으면 null
export function relinkSource<T extends { customData?: Record<string, unknown> }>(elements: readonly T[], from: string, to: string): T[] | null;
```

**바뀜 표시**
- 보드 탭을 보여 줄 때와 창이 포커스를 받을 때 갱신을 미리 계산합니다. 적용하지는 않고, 바뀔 것이 있으면 버튼에 점을 붙입니다.
- 보드에 해시나 버전 값을 저장하지 않습니다. 저장하면 갱신할 때마다 연결된 요소 전부의 `version`이 바뀌어 Git diff가 커집니다.
- 미리 계산에는 파싱이 필요합니다. 기존 파서 Worker를 씁니다(표 200개에서 약 100ms). Worker는 요청마다 id로 응답을 나누므로 ERD 편집기와 함께 써도 됩니다.

**원본 경로가 바뀔 때**
- 앱에서 `.dbml`의 이름을 바꾸거나 옮기면(`move_doc` 성공 뒤), 작업 폴더의 `.excalidraw`를 모두 훑어 `source`가 옛 경로인 요소를 새 경로로 고칩니다.
  - 파일 내용에 옛 경로 문자열(JSON으로 쓴 형태)이 없으면 해석하지 않고 건너뜁니다. 이미지가 든 큰 보드를 매번 해석하지 않기 위해서입니다. `\uXXXX`로 저장된 파일은 이 검사에 걸리지 않아 건너뛰어집니다. 그 보드는 "다시 고르기"로 잇습니다.
  - 열리지 않은 보드: `read_doc` → JSON 해석 → 요소의 `customData.daedalus.source`만 `relinkSource`로 바꿈 → `save_doc(기준 버전)` 순서입니다. `restoreElements`·`serializeAsJSON`을 거치지 않습니다. 거치면 이 앱이 못 읽는 요소가 사라질 수 있기 때문입니다. 충돌이면 그 보드는 건너뛰고 알립니다.
  - 탭에 열린 보드: 먼저 `flush`합니다. 그 뒤에도 저장하지 못한 내용이 있으면(충돌, 저장 실패) 고치지 않고 건너뛰고 알립니다. `reloadFromDisk()`가 그 내용을 버리기 때문입니다. 깨끗하면 위와 같이 디스크를 고친 뒤 `reloadFromDisk()`로 다시 엽니다. 메모리의 장면이 나중에 저장되면서 디스크의 고침을 덮거나 충돌 배너를 띄우지 않게 하기 위해서입니다. 그 보드의 실행 취소 기록은 사라집니다.
- 원본을 찾지 못하면 버튼 자리에 "원본 ERD를 찾을 수 없습니다"와 "다시 고르기"를 보여 줍니다. Finder에서 이름을 바꾸거나 지운 경우, 앱에서 휴지통으로 보낸 경우, 위에서 건너뛴 보드가 여기에 해당합니다. 고른 `.dbml`로 그 원본의 연결 요소를 장면 안에서 모두 바꿉니다(`newElementWith`로 버전을 올림). 이 바꿈도 실행 취소할 수 있습니다.

**검증**
- Vitest `boardSync.ts`
  - 표의 네 경우
  - 사람이 옮긴 위치와 바꾼 색이 남음
  - 관계 방향을 바꿔 써도 같은 화살표이고 머리가 그대로임
  - 사람이 그린 화살표는 묶음만 풀림
  - 다른 보기에서 온 요소를 지우지 않음
  - 복제한 요소
  - 상자 너비만 바꾼 메모는 "바뀜"이 아님
  - 바뀐 것이 없으면 같은 배열
  - `relinkSource`
- Vitest `erdToBoard.ts`: 그룹 바탕·이름표, 메모, 보기에 따른 제외, 정렬한 끝 순서의 화살표, 모든 요소의 연결 표시.
- 앱: [13절](#13-마일스톤)의 M9 완료 조건. 연결 표시가 excalidraw.com 왕복 뒤에도 남는지 봅니다. 위치 파일을 지운 ERD로 갱신해도 연결 요소가 지워지지 않는지 봅니다.

### 26.4 M10 마이그레이션 SQL

**흐름**
1. ERD 도구막대의 "마이그레이션"을 누르면 창이 열립니다. DBML 파싱에 성공한 상태에서만 누를 수 있습니다.
2. 기준을 고릅니다.
   - **Git 커밋**: 이 파일을 지금 경로에서 바꾼 최근 커밋 50개를 날짜, 메시지, 짧은 해시로 보여 줍니다. 기본은 맨 위(마지막으로 커밋한 내용)입니다. 작업 폴더가 Git 저장소가 아니거나 git을 찾지 못하면 이 항목을 끄고 이유를 씁니다. 커밋이 없으면 "이 파일의 커밋이 없습니다"를 보여 줍니다.
   - **다른 `.dbml`**: 작업 폴더의 다른 ERD 목록에서 고릅니다.
3. 방언을 고릅니다. PostgreSQL, MySQL, SQL Server, Oracle입니다.
4. "기준 → 지금 편집기 내용"의 SQL을 만들어 창에 읽기 전용으로 보여 줍니다. "SQL 저장…"은 기존 `export_file` 저장 대화상자를 엽니다(기본 이름 `<문서>-migration.sql`). "복사"는 클립보드에 넣습니다.

결과 SQL은 작업 폴더 문서가 아닙니다(`.sql`은 사이드바에 나오지 않음). 그래서 SQL 내보내기처럼 대화상자로 저장합니다.

**Rust 명령.** `git.rs`(새 파일)에 둡니다.

```rust
#[derive(Serialize)]
pub struct Commit { pub hash: String, pub date: String /* ISO 8601 */, pub subject: String }
#[derive(Serialize)]
#[serde(tag = "status", rename_all = "camelCase")]
pub enum GitLog { Ok { commits: Vec<Commit> }, NotRepo, NoGit }

#[tauri::command] fn git_log(state, path: String) -> Result<GitLog, String>;
#[tauri::command] fn git_file(state, commit: String, path: String) -> Result<String, String>;
```

규칙
- **git 찾기.** 정해진 경로에서만 찾습니다. `/opt/homebrew/bin/git`, `/usr/local/bin/git`, `/Library/Developer/CommandLineTools/usr/bin/git`, `/Applications/Xcode.app/Contents/Developer/usr/bin/git` 순서입니다. Finder에서 띄운 앱은 셸의 `PATH`를 받지 않기 때문입니다. `/usr/bin/git`은 부르지 않습니다. 명령줄 도구가 없는 Mac에서는 설치 창을 띄우는 껍데기이기 때문입니다.
- **실행.** 셸을 거치지 않고 인자 배열로 실행합니다(`std::process::Command`). 작업 폴더는 `-C`로 넘깁니다. 환경에 `GIT_TERMINAL_PROMPT=0`과 `GIT_NO_LAZY_FETCH=1`을 줍니다. 부분 클론 저장소에서 빠진 객체를 읽을 때 git이 네트워크로 받으러 가지 않게 하기 위해서입니다.
- **`git_log`.** `git -C <작업 폴더> log -n 50 --no-show-signature --format=<구분 문자로 나눈 해시·날짜·제목> -- <경로>`
  - 경로는 `resolve`를 통과한 `.dbml`이고 `--` 뒤에 둡니다.
  - `--no-show-signature`: 사용자가 `log.showSignature`를 켰을 때 gpg 출력이 섞이지 않게 합니다.
  - `--follow`는 쓰지 않습니다. 쓰면 커밋마다 그때의 경로를 git 출력에서 읽어야 합니다. 그러면 따옴표로 감싼 한글 경로(`core.quotePath`), 경로가 없는 병합 커밋, 프런트엔드를 거쳐 돌아온 경로의 재검사까지 다뤄야 합니다. 대가로 앱 안에서 이름을 바꾸기 전의 커밋은 목록에 나오지 않습니다. 코드에 `shortcut: 이름을 바꾸기 전의 커밋은 보이지 않는다, 필요해지면 --follow와 커밋별 경로를 더한다`로 남깁니다.
  - `rev-parse --is-inside-work-tree`가 실패하고 `.git`도 없으면 `NotRepo`입니다. `.git`이 있는데 실패하면 git이 거절한 이유(소유자가 다름, 설정이 깨짐)를 오류로 알립니다. 저장소가 있는데 없다고 하면 엉뚱한 기준을 고르게 됩니다.
- **`git_file`.** `git -C <작업 폴더> cat-file blob <commit>:./<경로>`
  - `commit`은 16진수 40자(SHA-1)나 64자(SHA-256)만 받습니다.
  - 경로는 `git_log`와 같이 `resolve`를 통과한 `.dbml`입니다. `./`로 시작하므로 git이 작업 폴더 기준으로 풉니다. 작업 폴더가 저장소의 하위 폴더여도 됩니다.
  - 그 커밋에 파일이 없으면 "그 커밋에는 이 파일이 없습니다"를 돌려줍니다.
  - `show` 대신 `cat-file blob`을 쓰는 이유: textconv 같은 변환 설정을 거치지 않고 저장된 바이트를 그대로 줍니다.
  - 10MB까지 받고, UTF-8이 아니면 거부하고, BOM을 뗍니다.
- 두 명령 모두 읽기만 합니다. 저장소를 바꾸는 명령은 부르지 않습니다.
- 10초 안에 끝나지 않으면 git과 git이 띄운 프로세스를 끝내고 알립니다. `GIT_*` 환경 변수는 지우고, 저장소 설정에 적힌 명령(fsmonitor, 훅, textconv)은 돌지 않게 부릅니다.

**비교**
- 두 DBML을 `@dbml/core`의 `Parser.parse(text, "dbmlv2")`와 `normalize()`로 읽습니다. 화면용 `ErdModel`에는 타입 세부, 기본값, 인덱스, enum 값이 없기 때문입니다. `@dbml/core`는 SQL 내보내기처럼 처음 쓸 때 불러옵니다. 비교는 버튼을 누를 때만 메인 스레드에서 합니다.
- 정규화 모델을 비교용 스냅숏으로 바꾸고(`snapshot.ts`), 변경 목록을 만든 뒤(`diff.ts`), 방언별로 SQL을 씁니다(`sql/*.ts`). 변경 목록은 방언과 무관합니다.
- 컬럼의 `unique`와 인덱스의 `unique`는 같은 "유니크 인덱스"로, 컬럼의 `pk`와 `indexes`의 `[pk]`는 같은 "기본키"로 맞춰 놓고 비교합니다. 같은 제약을 다르게 적었다고 바뀐 것으로 보지 않게 하기 위해서입니다.
- **딸린 제약 넓히기.** `diff.ts`는 바뀌지 않은 제약도 다음 경우에는 지우고 다시 만드는 변경으로 넓힙니다. 그 가운데 실제로 막히는 방언에서만 문을 내는 일은 `sql/plan.ts`가 합니다([43.4절](#434-마이그레이션이-중간에-멈추던-것)).
  - 타입이 바뀌는 컬럼에 걸린 외래키(어느 쪽 끝이든), 인덱스, 유니크, 기본키
  - 지우거나 바꾸는 기본키·유니크를 참조하는 외래키

  MySQL은 외래키가 걸린 컬럼의 타입 변경을 거부하고, SQL Server는 키·인덱스가 기대는 컬럼의 `ALTER COLUMN`을 거부하고, PostgreSQL도 외래키가 참조하는 기본키를 지우지 못하기 때문입니다. 처음에는 모든 방언에서 같게 냈지만, 큰 테이블에서 인덱스를 까닭 없이 다시 만들게 되어 바꿨습니다.
- **지원하지 않는 변경.** 어떤 방언에서 ALTER로 할 수 없는 변경은 경고 주석으로만 냅니다. PostgreSQL의 enum 값 빼기와, SQL Server·Oracle에서 기존 컬럼을 자동 증가로 바꾸기가 여기에 듭니다. 구현하며 찾는 것도 더합니다. `Change`에 그 이유를 적고, Docker 왕복은 그 쌍을 비교에서 빼고 경고가 나오는지만 봅니다.

```ts
// erd/migrate/diff.ts
export type Change = (
  | { op: "createSchema"; schema: string }
  | { op: "createEnum"; enum: EnumSnap } | { op: "alterEnum"; from: EnumSnap; to: EnumSnap } | { op: "dropEnum"; enum: EnumSnap }
  | { op: "createTable"; table: TableSnap } | { op: "dropTable"; table: TableSnap }
  | { op: "addColumn"; table: TableId; column: ColumnSnap } | { op: "dropColumn"; table: TableId; column: ColumnSnap }
  | { op: "alterColumn"; table: TableId; from: ColumnSnap; to: ColumnSnap } // 타입, NOT NULL, 기본값, 자동 증가, 주석 중 바뀐 것
  | { op: "addPrimaryKey" | "dropPrimaryKey"; table: TableId; columns: string[] }
  | { op: "addIndex" | "dropIndex"; table: TableId; index: IndexSnap }       // 유니크 포함
  | { op: "addCheck" | "dropCheck"; table: TableId; check: CheckSnap }
  | { op: "addForeignKey" | "dropForeignKey"; fk: ForeignKeySnap }           // 바뀐 외래키는 지우고 다시 만든다
  | { op: "setTableComment"; table: TableId; from?: string; to?: string }
) & { unsupported?: string; becauseOf?: string /* 지워지는 컬럼·표 때문에 지우는 제약이면 그 대상 */ };
export interface RenameHint { kind: "table" | "column"; table?: TableId; from: string; to: string }
export function diffSchemas(before: SchemaSnap, after: SchemaSnap): { changes: Change[]; renames: RenameHint[] };

// erd/migrate/sql/index.ts
// includeDestructive는 시험용이다. 데이터를 잃는 문을 주석 없이 낸다. RENAME 후보는 그대로 주석이다
export function migrationSql(diff: { changes: Change[]; renames: RenameHint[] }, dialect: SqlDialect,
  header: MigrationHeader, options?: { includeDestructive?: boolean }): string;
```

**RENAME 후보**
- 같은 표에서 사라진 컬럼과 생긴 컬럼이 타입이 같고, 그 타입의 사라진 컬럼과 생긴 컬럼이 각각 하나씩일 때만 후보로 냅니다. 여럿이면 짝을 짐작하지 않습니다.
- 표는 사라진 표와 생긴 표의 컬럼 이름과 타입이 모두 같을 때 후보로 냅니다.
- 짝을 못 찾은 사라진 표와 새 표가 함께 있으면, 짝을 짐작하지 않고 경고 목록에서 "이름을 바꾼 표가 있다면 이 SQL은 데이터를 옮기지 않는다"고 알립니다(2026-12-22 추가). 정말로 지우고 새로 만든 경우에도 나옵니다.
- 후보는 실행되지 않는 주석입니다. 생긴 컬럼의 `ADD COLUMN` 옆에 "이름을 바꾼 것이라면, 이 ADD와 아래 지우기 단계의 주석 처리된 DROP 대신 다음을 실행하세요: `ALTER TABLE … RENAME COLUMN …`"처럼 씁니다.

**출력 순서**
1. 머리말: 원본 파일, 기준(커밋 해시·날짜·메시지 또는 파일 경로), 방언, 만든 시각. 트랜잭션 안내 한 줄(아래).
2. 경고 목록(모두 주석)
   - 지워지는 표, 컬럼, enum, enum 값
   - RENAME 후보
   - 지원하지 않는 변경
   - 데이터가 있으면 실패할 수 있는 문: 기본값 없이 NOT NULL을 더하거나 거는 문, 유니크 더하기, 타입 바꾸기
3. 본문
   1. 외래키 지우기
   2. 인덱스·유니크·CHECK·기본키 지우기
   3. 스키마 만들기, enum 만들기·바꾸기
   4. 표 만들기
   5. 컬럼 더하기
   6. 컬럼 고치기
   7. (주석) 컬럼 지우기, 표 지우기, enum 지우기
   8. 기본키·인덱스·유니크·CHECK 만들기
   9. 외래키 만들기
   10. 주석(note) 바꾸기
4. 바뀐 것이 없으면 "바뀐 것이 없습니다" 한 줄만 씁니다.

- 기본키는 지우기(2)와 만들기(8)로 나눕니다. 한 단계로 두면, 기본키를 `id`에서 `uuid`로 옮길 때 `id`의 `DROP NOT NULL`(6)이 먼저 나와 PostgreSQL이 "기본키의 컬럼"이라며 거부합니다.
- 데이터를 잃는 문(7)은 실행 순서상 제자리에 주석으로 둡니다. 경고는 맨 위에 모으지만, 문 자체는 외래키와 인덱스를 지운 뒤에 있어야 주석만 풀었을 때 그대로 실행되기 때문입니다.
- 지워지는 컬럼·표 때문에만 지우는 제약(`becauseOf`)도 같은 경고 번호를 단 주석으로 제자리(1, 2)에 둡니다. 실행 문으로 내면 주석을 풀지 않은 채 실행했을 때 남기로 한 컬럼에서 유니크·외래키(SQL Server는 기본값 제약)만 사라집니다.
- 외래키를 맨 먼저 지우고 맨 나중에 만드는 이유: 그 사이의 컬럼·키 변경이 외래키에 막히지 않게 하기 위해서입니다.
- 트랜잭션(`BEGIN`·`COMMIT`)은 넣지 않습니다. MySQL과 Oracle의 DDL은 어차피 문마다 확정되고, PostgreSQL에서 `ALTER TYPE … ADD VALUE`로 더한 값은 같은 트랜잭션 안에서 쓸 수 없습니다. 대신 머리말에 "중간에 멈추면 앞의 문은 이미 적용되어 있다. PostgreSQL은 enum 값을 더하지 않는 마이그레이션이면 BEGIN·COMMIT으로 감싸 실행할 수 있다"를 적습니다.

**이름 없는 제약**
- DBML에 이름이 있는 외래키(`Ref 이름:`)와 인덱스(`[name: …]`)는 그 이름으로 지웁니다.
- 이름이 없으면 DB가 지은 이름을 알아야 합니다. 내보내기가 이름 없이 만들기 때문입니다. 2026-12-15에 확인한 내보내기 결과는 이렇습니다. 이름 없는 `Ref`는 `ADD FOREIGN KEY`로, 컬럼 `unique`는 `UNIQUE`로, SQL Server·Oracle의 enum은 이름 없는 `CHECK`로 나갑니다. PostgreSQL에는 이름 규칙(`orders_coupon_id_fkey`)이 있지만 63자에서 자르고 겹치면 번호를 붙입니다. SQL Server와 Oracle은 무작위입니다.
- 그래서 이름 없는 제약을 지울 때는 카탈로그로 이름을 찾아 지우는 블록을 냅니다.
  - PostgreSQL: `DO` 블록, `pg_constraint`
  - MySQL: `information_schema`로 문장을 만들어 `PREPARE`·`EXECUTE`
  - SQL Server: 변수와 `EXEC`, `sys.foreign_keys`·`sys.key_constraints`·`sys.check_constraints`·`sys.default_constraints`. SQL Server는 컬럼 기본값도 이름 있는 제약이라 같은 방법으로 지웁니다.
  - Oracle: 기본키는 `DROP PRIMARY KEY`, 유니크는 `DROP UNIQUE (열)`로 이름 없이 지웁니다. 외래키와 CHECK만 PL/SQL 블록으로 `user_constraints`에서 찾습니다. Oracle은 NOT NULL도 CHECK와 같은 종류(`C`)로 저장하므로, enum CHECK를 찾을 때 NOT NULL 제약이 함께 걸리지 않게 조건을 좁힙니다.
- 이 블록은 3단계에서 가장 크고 틀리기 쉬운 코드입니다. Docker 왕복 시험(아래)이 관문입니다.

**방언별 표기**
- 정답의 기준은 같은 방언의 `@dbml/core` 내보내기입니다. "기준 DBML을 내보내 만든 DB에 마이그레이션을 실행한 결과"가 "지금 DBML을 내보내 만든 DB"와 같아야 합니다.
- 그래서 타입 이름(예: `varchar`를 MySQL은 `varchar(255)`로, SQL Server는 `nvarchar(255)`로), enum 표현(PostgreSQL `CREATE TYPE`, MySQL 컬럼의 `ENUM(…)`, SQL Server·Oracle 컬럼의 `CHECK (… IN (…))`), 자동 증가 표기를 내보내기 코드(`lib/export/*Exporter.mjs`)와 같게 씁니다.
- 새 표의 `CREATE TABLE`은 내보내기 결과를 재사용할 수 있는지 M10 첫 단계에서 봅니다. 새 표만 남긴 모델을 `ModelExporter.export`에 넘기는 방법입니다. 되면 표 만들기 코드를 따로 쓰지 않습니다.
- 컬럼 고치기
  - PostgreSQL: `ALTER COLUMN … TYPE`, `SET`·`DROP NOT NULL`, `SET`·`DROP DEFAULT`를 따로 씁니다.
  - MySQL: 새 정의 전체로 `MODIFY COLUMN`을 한 번 씁니다. 컬럼 주석도 이 정의에 들어갑니다. `UNIQUE`·`PRIMARY KEY`는 정의에 다시 쓰지 않습니다. 다시 쓰면 인덱스가 겹쳐 생깁니다.
  - SQL Server: `ALTER COLUMN 타입 [NOT] NULL`과 기본값 제약을 따로 씁니다. 문마다 내보내기처럼 `GO`로 나눕니다.
  - Oracle: `MODIFY (…)`를 씁니다.
- MySQL은 외래키를 지워도 그 외래키 때문에 자동으로 만든 인덱스가 남습니다. 남은 외래키나 인덱스가 쓰지 않으면 그 인덱스도 지웁니다. 아니면 새로 만든 DB와 카탈로그가 다릅니다.
- 주석(note) 바꾸기: PostgreSQL·Oracle은 `COMMENT ON`, MySQL은 표 주석에 `ALTER TABLE … COMMENT`와 컬럼의 `MODIFY`, SQL Server는 `sp_addextendedproperty`·`sp_updateextendedproperty`·`sp_dropextendedproperty`를 씁니다.
- enum 값 빼기는 데이터를 잃을 수 있어 주석입니다. PostgreSQL은 지원하지 않는 변경입니다(위).
- 방언은 PostgreSQL → MySQL → SQL Server → Oracle 순서로 만듭니다. 한 방언이 고정 쌍 전부에서 Docker 왕복을 통과해야 다음 방언으로 넘어갑니다.

**검증**
- Vitest `diff.ts`
  - 변경 종류마다 기준·지금 DBML 쌍(`src/erd/migrate/fixtures/`)에서 변경 목록이 맞음
  - 같은 스키마는 변경 0개
  - RENAME 후보 규칙(하나씩일 때만)
  - 딸린 제약 넓히기
  - 네 방언 모두 데이터를 잃는 문과 `becauseOf` 제약이 주석 안에 있음
- 고정 쌍에는 변경 종류마다 하나씩에 더해 다음을 넣습니다.
  - 기본키 옮기기
  - 기본키·외래키·인덱스에 걸린 컬럼의 타입 바꾸기
  - 외래키가 참조하는 유니크 바꾸기
  - 지원하지 않는 변경
- Docker 왕복(`scripts/migration-check.mjs`, 느려서 Vitest 기본 실행에는 넣지 않음): 방언마다 컨테이너를 하나 띄우고, 고정 쌍마다 다음을 합니다.
  1. 기준 DBML을 내보낸 SQL로 DB A를, 지금 DBML을 내보낸 SQL로 DB B를 만든다. 두 카탈로그가 다른지 먼저 본다. 같으면 추출기가 그 변경을 보지 못한다는 뜻이라 실패로 친다.
  2. 사용자가 받는 그대로의 마이그레이션 SQL(주석 그대로)을 A의 복사본에 실행해 오류가 없는지 본다.
  3. `includeDestructive`로 만든 SQL을 A에 실행한다.
  4. A와 B의 카탈로그를 같은 형식으로 뽑아 비교한다.
     - 비교 항목: 표, 컬럼의 타입·NULL 허용·기본값·자동 증가, 기본키·유니크·인덱스의 열, 외래키의 열·대상·`ON DELETE`·`ON UPDATE`·PostgreSQL의 `DEFERRABLE`, CHECK 식(SQL Server·Oracle의 enum 포함), enum 값, 주석
     - DB가 지은 제약 이름은 비교하지 않습니다. DBML에 이름이 있는 제약·인덱스는 이름도 비교합니다.
- 고정 쌍의 DB는 비어 있습니다. 그래서 데이터가 있으면 실패할 수 있는 문은 이 시험으로 걸러지지 않습니다. 경고 목록이 그것을 사람에게 알립니다.
- 이미지는 `postgres:17`, `mysql:8.4`, `mcr.microsoft.com/mssql/server:2022-latest`(Apple Silicon에서는 Rosetta 에뮬레이션), `gvenzl/oracle-free`입니다. 받기 전에 크기를 알리고 사용자 승인을 받습니다. 시험이 끝나면 이 시험이 만든 컨테이너와 볼륨을 지웁니다. 이미지를 지울지는 묻습니다.
- Docker는 시험에만 씁니다. 앱은 DB에 접속하지 않습니다([2절](#2-범위)의 넣지 않는 기능).
- 앱: [13절](#13-마일스톤)의 M10 완료 조건.

### 26.5 독립 검토

2026-12-15에 Fable 독립 검토를 받았습니다(읽기 전용, 상 3건·중 9건·하 여러 건). 모두 이 절에 반영했습니다. 상·중은 아래 표에 적고, 하(경로 검사 세 가지, 휴지통 오류 문장, 열리지 않은 보드의 JSON만 고치기, `originalText` 비교, git 환경 변수, SQL Server `GO`, Oracle의 이름 없는 지우기 등)는 해당 항에 바로 넣었습니다. 검토가 함께 짚은 6절·7.1의 `.drawio` 누락(M6 때 생긴 문서 어긋남)도 고쳤습니다.

| 구분 | 지적 | 반영 |
| --- | --- | --- |
| 상 | 충돌 중인 열린 보드를 경로 고치기가 `reloadFromDisk`로 다시 열면 내 편집이 사라짐 | flush 뒤에도 저장하지 못한 내용이 있으면 건너뛰고 "다시 고르기"로 잇는다 |
| 상 | 갱신이 ERD 위치 파일로 "있어야 할 요소"를 만들어, 위치 파일이 없으면 연결 요소가 전부 지워짐. 보기가 사라지거나 다른 보기 요소가 섞여도 같음 | 위치 파일을 쓰지 않고 모델과 보기로만 만든다. 보기가 없으면 멈춘다. 맞추는 단위를 `(source, view)`로. 지우기 전에 확인 |
| 상 | 마이그레이션 출력 순서(기본키 한 단계, 바뀐 제약만 지우기)가 기본키 옮기기와 키 컬럼 타입 바꾸기에서 DB에 거부됨 | 기본키를 지우기·만들기로 나누고, 딸린 제약을 `diff.ts`에서 넓힌다. 고정 쌍 추가 |
| 중 | 한 번도 저장하지 않은 위치 파일은 옛 경로로 늦게 저장되면 새로 생김 | 옮긴 뒤 옛 `DocController`를 닫는다 |
| 중 | `.DS_Store`가 생긴 빈 폴더가 목록에서 사라짐, 위치 파일이 있는 ERD의 대소문자만 바꾸기가 거부됨 | "빈 폴더"를 점으로 시작하지 않는 항목 기준으로, 위치 파일 대상에도 inode 규칙 |
| 중 | 관계 방향을 바꿔 쓰면 갱신이 머리를 뒤집음, 보드에서 옮긴 상자에 새 화살표가 떠 있음 | 정렬한 끝 순서로 화살표를 만들고, 보드 상자의 지금 사각형으로 끝점을 계산 |
| 중 | `--name-only`의 한글 경로가 따옴표로 나와 Git 기준이 막힘 | `--follow`를 빼고 `<commit>:./<경로>`로 읽는다(검토가 제안한 작은 대안) |
| 중 | Docker 왕복이 사용자가 받는 SQL을 실행하지 않고, 지원하지 않는 변경과 비교 항목 누락이 있음 | 그대로 실행 단계, 시험용 옵션, 사전 차이 확인, 비교 항목과 이름 비교 추가 |
| 중 | 주석을 풀지 않아도 지워지는 컬럼의 제약은 사라짐 | `becauseOf` 제약도 주석으로 |
| 중 | 테이블·그룹·메모의 같은 이름이 노드 id에서 겹치고, 위치 처리기가 모든 노드를 테이블로 저장함. 그룹과 표를 함께 끌면 두 배로 움직임 | 노드 id에 종류를 붙이고, 처리기를 종류로 나누고, 한 번만 옮긴다. 손잡이는 이름표 |
| 중 | 설계가 기댄 `placeNewTables`의 겹침 검사가 코드에 없음 | 지금 규칙(전체 아래)을 그대로 쓰고 shortcut으로 남긴다 |

## 27. M7 결과 (2026-12-15)

M7의 기능을 모두 만들었습니다. 사이드바가 폴더 트리가 되었고, 이름 바꾸기·끌어 옮기기·휴지통·새 폴더를 앱 안에서 합니다. 디버그 앱(`pnpm tauri build --debug --bundles app`)을 시험용 작업 폴더로 띄워 백그라운드 화면 제어로 확인했습니다. Finder의 "되돌려 놓기"만 확인하지 못했습니다.

| 항목 | 결과 | 근거 |
| --- | --- | --- |
| 테스트 | 통과 | `cargo test` 25개(새 13개). 이 Mac의 APFS에서 대소문자만 바꾸기와 한글 정규화(NFD→NFC)만 바꾸기, 위치 파일을 잠가 만든 되돌림을 포함한다. `cargo check` 경고 없음. Vitest 61개(새 9개: 멈춤 3개, `fileOps` 6개), `tsc --noEmit` 오류 없음 |
| 폴더 트리 | 통과 | 문서가 든 폴더와 빈 폴더(`empty`)가 보였다 |
| 이름 바꾸기 | 통과 | 탭에 열린 `orders.dbml`을 `sales`로 바꾸자 탭 이름이 바뀌고 위치 파일이 따라갔다. `.dbml`의 수정 시각은 그대로였다 |
| 대소문자만 바꾸기 | 통과 | `Billing.dbml`을 `billing`으로 바꾸자 위치 파일도 `billing.dbml.layout.json`이 됐다 |
| `⋯` 버튼 | 통과(고친 뒤) | 처음에는 마우스를 올려야 보여 백그라운드 클릭으로 누를 수 없었다. 늘 보이게 바꿨다. 오른쪽 클릭은 백그라운드 제어가 거부해 확인하지 않았다 |
| 끌어 옮기기 | 통과(바꾼 뒤) | HTML 끌어 놓기는 백그라운드 끌기에 반응하지 않았다. 놓을 곳 표시도 옮기기도 없었다. 포인터 이벤트로 바꾸자 열린 `sales.dbml`이 `shop`으로, 다시 맨 위로 옮겨졌다. 끌기 직전에 입력한 줄이 저장돼 있었고 위치 파일이 함께 갔다 |
| 새 폴더·새 문서 | 통과 | `shop` 메뉴의 "새 폴더"로 `shop/2027 계획`(한글·공백 이름)을 만들자 그 폴더가 선택됐고, "새 ERD"가 그 안에 생겼다 |
| 휴지통 | 통과 | `m7-trash-test.dbml`(위치 파일과 함께)과, 안의 문서를 탭에 연 `m7-trash-test-folder`를 확인 창을 거쳐 보냈다. 디스크에서 사라졌고 열린 탭이 닫혔다. Finder 휴지통 창에서 세 항목을 봤다. 셸은 macOS 권한(TCC) 때문에 `~/.Trash`를 읽지 못한다 |
| 폴더 확인 창 | 통과 | "문서 1개와 다른 파일 2개"가 나왔다. 문서, `readme.txt`, 문서를 열 때 생긴 위치 파일이다 |
| 저장하지 못한 탭 | 통과 | 작업 폴더를 읽기 전용으로 바꿔 저장 실패를 만든 뒤 이름을 바꾸자 "저장하지 못한 내용이 있어 멈췄습니다"가 나왔고 파일 이름은 그대로였다. 권한을 되돌리자 다음 입력이 저장됐다 |
| 되돌려 놓기 | 미확인 | Finder가 뒤에 있으면 "파일" 메뉴에 "되돌려 놓기"가 나오지 않는다. 오른쪽 클릭 메뉴도 백그라운드로 열 수 없다 |
| 독립 검토 | 상 0건, 중 2건·하 7건 중 8건 반영 | Fable 읽기 전용 검토. 문서를 잃거나 덮어쓰거나 작업 폴더 밖을 건드리는 순서는 찾지 못했다. 중 2건: 빈 폴더만 든 폴더가 목록에서 빠져 새 문서가 맨 위에 생김, 옮기기가 겹치면 둘째의 실패가 첫째가 멈춘 옛 문서를 풂. 하: 놓는 이벤트를 놓치면 남은 끌기가 다음 클릭을 옮기기로 만듦, NFC/NFD 테스트 없음, 실패 뒤 목록을 새로 읽지 않음, `.dbml`을 옮긴 뒤의 메타데이터 조회 오류가 되돌리지 않고 나감, 작업 폴더를 바꿔도 사이드바 상태가 남음, 되돌림 테스트 없음. 모두 고쳤다. 같은 파일을 다른 문자열로 연 탭은 수용했다([14절](#14-위험과-대안)) |
| 검토 뒤 앱 확인 | 통과 | 빈 폴더 `empty` 안에 빈 폴더 `q1`을 만든 뒤 `empty` 메뉴의 "새 ERD"가 "empty/ 안에 만듭니다"로 `empty/plan.dbml`을 만들었다. 이름 칸에서 Enter를 두 번 눌러도 이름이 한 번 바뀌고 오류 알림이 없었다(둘째 Enter가 실제로 겹쳤는지는 화면으로 구별하지 못함). 끌기와 클릭으로 열기가 그대로 됐다 |

M7에서 정한 것:
- 옮기기·삭제 전에 영향받는 탭의 저장을 멈춥니다. 설계는 Rust 명령이 끝난 뒤 옛 컨트롤러를 닫았습니다. 그러면 명령이 도는 동안 시작된 저장이 잠금을 기다렸다가 옮긴 뒤 옛 경로로 들어가, 기준 버전이 없는 문서는 옛 경로에 다시 생깁니다. 멈추면 그 틈이 없고, 명령이 실패하면 풀어서 멈춘 동안의 입력을 저장합니다([26.1](#261-m7-파일-관리)).
- 끌어 놓기는 포인터 이벤트로 만들었습니다([26.1](#261-m7-파일-관리)).
- 순서는 `App.tsx`의 `relocate`가 가지고, `fileOps.ts`에는 순수 함수만 둡니다. 순서가 탭 상태와 알림을 다루므로 `App`에 두는 편이 상태를 넘기는 코드가 적습니다.
- 문서 메뉴에는 새 문서 항목이 없습니다. 새 문서는 폴더 메뉴와 위쪽 버튼으로 만들고, 고른 폴더에 생깁니다.
- 폴더 확인 창은 위치 파일도 "다른 파일"로 셉니다. Finder에서 보이는 파일 수와 같게 하기 위해서입니다.
- 위치 파일 이동이 실패할 때의 되돌림은 원래 위치 파일을 잠가(`chflags uchg`) 시험합니다. 설계의 긴 이름 방법은 옮기기 전 검사에서 먼저 거부되어 되돌림까지 가지 않습니다.
- 옮기기·삭제는 한 번에 하나만 돕니다. 겹친 호출은 아무것도 하지 않고 끝납니다.

확인하지 않은 것: Finder "되돌려 놓기", 오른쪽 클릭 메뉴, 사람 손 마우스의 끌기, draw.io 화면(iframe) 위에서 놓았을 때, 배포 빌드(`/Applications`의 앱은 M7 전 빌드 그대로).

## 28. M8 결과 (2026-12-15)

M8의 기능을 모두 만들었습니다. ERD에 그룹 상자, 메모, 관계선의 색과 설명, 보기 선택이 생겼습니다. 디버그 앱을 시험용 작업 폴더로 띄워 백그라운드 화면 제어로 확인했습니다. 관계선 설명 상자는 마우스를 올려야 떠서 확인하지 못했고, dbdiagram.io와의 대조는 문서 대조로 대신했습니다.

| 항목 | 결과 | 근거 |
| --- | --- | --- |
| 테스트 | 통과 | Vitest 88개(새 27개). `@dbml/parse`의 보기 값 12가지, 같은 이름의 테이블·그룹·메모, 위치 파일 version 1·2·3, 위치 변경 분류를 포함한다. `tsc --noEmit` 오류 없음. 그룹 자동 정렬 테스트는 묶음 노드를 끄면 실패하는 것을 확인했다 |
| 그룹 상자 | 통과 | `billing`(초록)과 `shop`(회색)이 옅은 바탕과 이름표로 보였다. `billing` 이름표를 끌자 속한 두 표만 같은 거리(+70, −222)로 옮겨져 저장됐고 다른 표는 그대로였다 |
| 메모 | 통과 | `todo`(하늘색), `plain`(바탕 없이 테두리), `long`(줄바꿈 그대로)이 보였다. `todo`를 옮기고 200×120에서 259×182로 키운 값이 `notes`에 저장됐고 파일이 version 2가 됐다 |
| 관계선 | 색 통과, 설명 미확인 | `fk_invoice_user`가 빨간 선으로 보였다. 설명 상자는 마우스를 올려야 떠서 백그라운드 제어로 보지 못했다 |
| version 1 유지 | 통과 | 메모가 없는 `old.dbml`에서 표를 옮긴 뒤에도 위치 파일은 version 1이고 `notes` 키가 없었다 |
| 재시작 | 통과 | 앱을 끄기 전후 위치 파일이 같았고, 다시 열자 그룹과 메모가 같은 자리에 있었다 |
| 보기 | 통과 | `money` 보기(`TableGroups { billing }`, `Notes { todo }`)에서 billing 표 둘과 `todo`만 보였다. 화이트보드 복사에도 표 둘과 관계 하나만 들어갔다 |
| PNG | 통과 | `money` 보기에서 내보낸 PNG에 billing 그룹, 표 둘, `todo`만 있었다. `users`와 빨간 선은 없었다 |
| dbdiagram.io 대조 | 대신 확인 | dbdiagram.io는 보기 전환을 유료 플랜에서만 연다. 가입·결제는 하지 않았다. DBML 문서의 DiagramView 설명과 파서 값을 맞춰 봤고 규칙이 맞았다. 별표를 섞은 두 경우를 테스트에 더했다 |
| 독립 검토 | 상 0건, 낮음~중간 1건·낮음 2건·테스트 공백 1건 반영 | Fable 읽기 전용 검토. 정상 경로에서 위치를 잃거나 다른 맵에 섞는 결함은 없었다. 낮음~중간: 메모 이름이 `constructor`·`toString`이면 Object의 속성으로 읽혀 위치 파일에 `null` 좌표가 쓰였다(테스트로 재현). 낮음: 끄는 동안 텍스트에서 사라진 그룹·메모의 위치가 `tables`에 쓰임, 스키마만 다른 같은 이름의 메모가 한 노드로 겹침. 테스트 공백: 위치 변경 분류가 React 콜백 안에만 있었다. 넷 다 고쳤다 |
| 검토 뒤 앱 확인 | 통과 | 다시 빌드한 앱에서 그룹 이름표를 끌자 두 표만 (+24, +36), 표 하나를 끌자 그 표만, 메모를 끌자 크기는 그대로 위치만 저장됐다. `tables`에 `group:`·`note:` 키가 없었다 |

M8에서 정한 것:
- 그룹 상자는 노드 상태에 두지 않고, 그릴 때마다 지금 그려진 표 노드에서 계산합니다. 끄는 중인 표를 상자가 바로 따라갑니다.
- 그룹 끌기 거리는 끌기 전에 저장된 위치로 그린 상자에서 잽니다. 이벤트가 몰려도 거리가 쌓이지 않고, 같은 변경이 두 번 와도 같은 위치가 쓰입니다.
- 그룹 상자는 선택되지 않습니다(`selectable: false`, `zIndex: -1`). React Flow는 선택한 노드를 1000 위로 올리므로, 선택된 상자가 표를 덮습니다. 설계의 "상자와 표가 함께 선택된 채 끌기" 처리는 필요 없어졌습니다([26.2](#262-m8-erd-표시-보강)).
- 위치 변경 분류는 `flow.ts`의 순수 함수 `positionUpdates`가 맡습니다. 지금 배치에 없는 id는 버립니다.
- 메모 위치는 자기 속성만 읽습니다(`layout.ts`의 `own`). 메모 키는 DBML 이름 그대로라 `constructor` 같은 이름이 들어올 수 있습니다. 테이블 id는 늘 `.`이 있어 해당하지 않습니다.
- 스키마만 다른 같은 이름의 메모(`Note a.todo`, `Note b.todo`)는 첫 것만 씁니다. 파서가 스키마 없이 같은 이름으로 줍니다. `parse.ts`에 `shortcut:` 주석으로 남겼습니다.
- 보기 선택은 DBML에 보기가 있을 때만 보입니다. 보기를 고르면 보이는 것에 화면을 맞춥니다.
- 위치가 없는 새 표는 메모도 피해 아래에 놓습니다.
- 관계선 설명은 SVG `<title>`로 답니다. 투명한 굵은 선에 달아 선 근처에 마우스를 올리면 뜹니다.

남긴 것(검토가 짚었고 고치지 않음):
- 정렬 되돌리기는 정렬을 시작할 때의 위치로 돌아갑니다. ELK가 도는 동안 표를 끌면 그 이동도 되돌립니다. 정렬 되돌리기를 만든 M2부터의 동작이라 M8에서 건드리지 않았습니다.
- DBML에서 지운 메모의 위치는 위치 파일에 남고, 파일은 version 2로 남습니다. 손실은 없습니다.
- DBML에 메모가 이미 있는 문서의 version 1 파일은 열기만 해도 메모 자리가 생겨 version 2가 됩니다. 설계대로입니다.
- 크기 조정과 끌기를 `dragging` 값의 유무로 구별하는 것은 React Flow 13.1.0의 내부 동작입니다. React Flow를 올릴 때 다시 확인합니다.

확인하지 않은 것: 관계선 설명 상자, `long` 메모 안의 스크롤, `people`·`billing_schema` 보기의 화면(테스트로만 확인), SVG 내보내기, 사람 손 마우스의 끌기와 크기 조정, 배포 빌드(`/Applications`의 앱은 M8 전 빌드 그대로).

## 29. M9 결과 (2026-12-15)

M9의 기능을 모두 만들었습니다. 복사한 보드의 요소에 연결 표시가 붙습니다. "ERD에서 갱신"은 사람이 바꾼 위치와 색을 두고, ERD에서 더하고 지운 것과 메모 글·화살표 머리만 반영합니다. 앱에서 ERD 이름을 바꾸면 열린 보드의 연결도 고칩니다. 디버그 앱을 시험용 작업 폴더로 띄워 백그라운드 화면 제어로 확인했습니다. excalidraw.com 왕복은 확인하지 못했습니다.

| 항목 | 결과 | 근거 |
| --- | --- | --- |
| 테스트 | 통과 | Vitest 106개(새 18개). 맞추기의 네 경우, 복제한 요소, 다른 보기, 사람이 그린 화살표의 묶음 풀기, 방향을 뒤집어 쓴 관계, 빈 ERD 거절을 포함한다. `tsc --noEmit` 오류 없음. 글 비교를 `text`로 바꾸기, 새 화살표 다시 묶기 빼기, 보기 무시, 끝 묶음 풀기 빼기, 끝 정렬 빼기를 하나씩 넣으면 각각 테스트가 실패했다 |
| 연결 표시 | 통과 | 복사한 보드의 그룹 바탕·이름표, 표 상자 4개, 메모, 화살표 2개에 `customData.daedalus`가 붙었다. 상자 안 이름표 글에는 없었다. 그룹 바탕은 요소 배열 맨 앞에 있었다 |
| 갱신 | 통과 | orders 상자를 (+25, +15) 옮기고 바탕색을 `#ffc9c9`로 바꿨다. 백그라운드 제어로는 색 고르기 창을 열 수 없어, 색은 보드 탭을 닫고 파일의 값을 바꿔 넣었다. DBML에서 billing.plans를 지우고 shipments(orders 참조)를 더하고 메모 글을 두 줄로 바꿨다. 갱신을 누르자 "1개 지움" 확인 뒤 "요소 2개 추가, 1개 삭제, 1개 바뀜"이 됐다. orders의 위치와 색은 그대로였고 상자 구성은 ERD와 같았다. 새 화살표는 보드에 있던 orders 상자에 묶였고, 끊긴 묶음은 없었다 |
| 실행 취소 | 통과 | 보드의 실행 취소 버튼 한 번에 갱신 전 파일과 같아졌다. 다른 값은 메모 이름표 글의 측정 너비(106→115) 하나다. 글은 같고, Excalidraw가 실행 취소 때 다시 잰 값이다. Cmd+Z는 백그라운드 제어의 키가 보드에 닿지 않아 확인하지 못했다 |
| 이름 바꾸기 | 통과 | 보드 탭을 연 채 사이드바에서 `shop.dbml`을 `store.dbml`로 바꾸자 열린 보드의 연결 9개가 `erd/store.dbml`이 됐고, 갱신이 그대로 동작했다 |
| 위치 파일 없음 | 통과 | `store.dbml.layout.json`을 치우고 갱신하자 "이미 ERD와 같습니다."였다 |
| 원본 없음·다시 고르기 | 통과 | 앱 밖에서 `.dbml`을 옮기자 "원본 ERD를 찾을 수 없습니다"와 "다시 고르기"가 보였다. 목록에서 고르자 연결 10개가 새 경로로 바뀌어 저장됐다 |
| 열 때 미리 계산 | 앱에서 찾아 고침 | 원본이 없거나 ERD가 바뀐 보드를 열어도 안내와 점이 뜨지 않았다. Excalidraw API가 파일의 장면보다 먼저 생겨, 미리 계산이 빈 장면을 보고 끝났다. "연결 있음" 값을 `onChange`가 정하게 하고, 그 값이 바뀔 때 다시 계산한다. 다시 빌드한 앱에서는 열자마자 안내가 떴고, 닫힌 사이 ERD에 표를 더한 보드를 열자 점이 떴다 |
| excalidraw.com 왕복 | 확인 못 함 | 이 Mac의 ego 브라우저와 앱 내장 브라우저 모두 excalidraw.com을 Excalidraw+ 로그인 화면으로 보냈다. 계정 상태를 건드리지 않으려고 쿠키를 지우거나 로그인하지 않았다. 앱 안에서는 보드를 닫았다 다시 열어도(`restoreElements`) 연결 표시가 남았다 |
| 독립 검토 | 높음 1건, 낮음 4건, 사소함 1건 반영 | Fable 읽기 전용 검토. 높음: 원본이 비면 "원본 없음" 대신 "연결 요소 전부 지우기" 확인이 떴다. ERD 탭이 열린 채 원본이 앱 밖에서 사라지면 탭이 빈 텍스트를 지금 텍스트로 내줬고, 0바이트 원본도 같았다. 0바이트 경로는 앱에서 "10개 지움" 확인으로 재현했다. 낮음: 확인한 개수와 다시 계산한 삭제 개수가 다를 수 있음, 이름 바꾸기 뒤 연결 고치기가 옮기기 잠금 밖에서 돎, 무관한 열린 보드를 "고치지 못함"으로 알림, 갱신 예외가 알림 없이 끝남. 사소함: 자기 참조 화살표가 상자의 `boundElements`에 두 번 들어감 |
| 검토 뒤 앱 확인 | 통과 | 다시 빌드한 앱에서 0바이트 원본으로 갱신하자 "표도 메모도 없어 갱신하지 않았습니다"였고 연결 요소 10개가 그대로였다. 원본을 되돌리자 표 하나가 더해졌다. 보드를 연 채 이름을 바꾸자 연결 11개가 새 경로가 됐다 |

M9에서 정한 것:
- 갱신 계획(`planSync`)은 Excalidraw에서 타입만 가져옵니다. Vitest(Node)에서 `@excalidraw/excalidraw`를 불러오면 CommonJS 이름 내보내기 오류로 실패하기 때문입니다. 버전 올리기는 `newElementWith`와 같은 규칙으로 직접 합니다.
- 바뀐 글의 크기는 앱 쪽(`syncBoard.ts`의 `fitTexts`)에서 `restoreElements(…, { refreshDimensions: true })`로 다시 잽니다. 글 크기를 재는 공개 함수가 없습니다. 글이 상자보다 커지면 상자 높이만 늘립니다.
- 키가 같은 요소가 여럿이면 배열에서 첫 요소의 사각형을 새 화살표의 끝점 계산에 씁니다.
- 복사와 갱신이 같은 상자 크기를 씁니다(`boxOf`: 표 사각형의 세로 가운데, 높이 60).
- 열린 ERD 탭은 디스크에서 읽은 뒤에만 지금 텍스트를 내줍니다. 디스크에서 사라진 문서는 내주지 않습니다.
- 표도 메모도 없는 ERD(빈 파일, 빈 보기)로는 갱신하지 않습니다. 보기가 없을 때와 같은 이유입니다. ERD의 표를 모두 지운 뒤 보드도 비우려면 보드에서 지웁니다.
- 삭제 확인은 확인한 개수와 다시 계산한 개수가 같을 때만 적용합니다.
- 이름 바꾸기 뒤 보드 연결을 고치는 동안 다른 옮기기와 지우기를 막습니다.

남긴 것(검토가 짚었고 고치지 않음):
- 메모 글이 비거나, 빈 메모에 글이 생기면 갱신하지 않습니다. `convertToExcalidrawElements`가 빈 글로는 이름표를 만들지 않아 맞출 글 요소가 없습니다.
- 열린 보드의 연결을 고치는 동안(보드 하나를 읽고 쓰는 짧은 시간) 그 보드에 그린 것은 다시 읽을 때 버려집니다.
- "ERD에서 갱신"을 누른 직후에는 키 입력이 보드 밖에 있어 Cmd+Z가 닿지 않을 수 있습니다. Excalidraw의 공개 API에 포커스 함수가 없습니다. 실행 취소 버튼은 동작합니다.
- 그룹 이름표 글은 키에 이름이 들어 있어, 글 갱신은 사람이 고친 이름표를 되돌릴 때만 일어납니다. 설계대로입니다.

확인하지 않은 것: excalidraw.com 왕복, Cmd+Z, 열린 ERD 탭의 저장 전 텍스트로 갱신하는 경로, ERD 탭이 열린 채 원본이 앱 밖에서 사라지는 경로(창 포커스가 필요해 0바이트 경로로 대신 재현), 사람 손 마우스의 끌기와 색 고르기, 배포 빌드(`/Applications`의 앱은 M9 전 빌드 그대로).

## 30. M10 결과 (2026-12-15)

M10의 기능을 모두 만들었습니다. ERD 도구막대의 "마이그레이션"을 누르면 창이 열립니다. 기준(이 파일의 Git 커밋이나 다른 `.dbml`)에서 지금 편집기 내용으로 가는 SQL을 PostgreSQL, MySQL, SQL Server, Oracle로 보여 줍니다. 데이터를 잃는 문은 번호 붙은 주석으로 나옵니다. 고정 쌍 31개로 네 DB의 Docker 왕복을 통과했고, 디버그 앱을 시험용 작업 폴더로 띄워 백그라운드 화면 제어로 확인했습니다. 독립 검토(Fable)가 찾은 문제를 고친 뒤 시험과 왕복을 다시 돌렸습니다.

| 항목 | 결과 | 근거 |
| --- | --- | --- |
| 테스트 | 통과 | 마이그레이션 Vitest 105개(검토 반영 뒤). 스냅숏, 고정 쌍마다 "같은 스키마끼리는 0건"과 "다르면 1건 이상", RENAME 후보(하나씩일 때만, 실행하지 않는 주석), 딸린 제약 넓히기(타입이 바뀐 컬럼의 기본키·유니크·인덱스·외래키, 지우는 유니크를 참조하는 외래키), 네 방언의 손실 문 주석과 `includeDestructive`, 지워지는 컬럼에 딸린 인덱스·CHECK의 같은 번호 주석, 지원하지 않는 변경의 경고, 머리말을 포함한다. `becauseOf`로 주석에 묶는 연결을 끊으면 8개가 실패했다. 검토 반영 뒤에는 PostgreSQL 타입 바꾸기의 USING, 같은 이름 재정의와 식 인덱스의 주석, 대소문자·따옴표 이름 찾기, 여러 줄 식, DO 블록 인용, Oracle `SET DEFINE OFF`를 더했다. 경고 문구를 한 줄로 만드는 처리와 USING 수정을 되돌리면 6개가 실패했다. `tsc --noEmit` 오류 없음 |
| `cargo test` | 통과 | 29개(`GIT_ALLOW_PROTOCOL=none`을 더한 뒤 다시 돌림). git 시험 4개: 정해진 경로만 쓰고 `/usr/bin/git`이 아님, `.dbml`만 git에 넘김, 16진수 40자·64자만 커밋 해시, 실제 저장소에서 커밋 목록·옛 내용·BOM 떼기 |
| Docker 왕복 | 통과 | 고정 쌍 31개를 방언마다 돌렸다. 기준과 지금의 카탈로그가 먼저 다르고, 주석 그대로의 SQL이 오류 없이 돌고, 그 뒤에도 지워질 표·컬럼과 거기 걸린 인덱스·키·CHECK·외래키의 카탈로그 줄이 기준 그대로 남고, `includeDestructive` SQL을 돌린 카탈로그가 지금 DBML로 만든 DB와 같았다. PostgreSQL(postgres:18.1-alpine) 30쌍 같음, 1쌍 지원하지 않음(enum 값 빼기). MySQL(mysql:8.4) 26쌍 같음, 5쌍 건너뜀. Oracle(gvenzl/oracle-free:slim, 26ai Free) 22쌍 같음, 8쌍 건너뜀, 1쌍 지원하지 않음(있는 컬럼을 자동 증가로). SQL Server(2022, Docker Desktop의 Rosetta) 28쌍 같음, 1쌍 건너뜀, 2쌍 지원하지 않음(자동 증가 더하기·떼기). 지원하지 않는 쌍은 경고만 나오고 실행되는 문이 없었다. ADD COLUMN 렌더를 일부러 망가뜨리자 검사기가 컬럼 차이로 실패했다. 같은 이름 재정의의 주석을 끄자 PostgreSQL에서, enum 컬럼의 CHECK 묶음 주석을 끄자 Oracle에서 새 검사가 실패했다 |
| 건너뛴 쌍 | 내보내기 한계 | `@dbml/core`의 SQL 내보내기가 그 방언에서 기준 DB부터 만들지 못하는 쌍만 고정 쌍 머리말(`// dialects:`)로 뺐다. 식 인덱스(`drop-column-expr-index`)는 PostgreSQL에서만 만들어진다. 같은 변경은 변형 쌍(`-named`, `-plain`, `-quoted`)이 그 방언에서 확인한다. MySQL: 따옴표 CHECK 식. Oracle: 이름 없는 인덱스(ORA-00953), 유니크 인덱스를 참조하는 외래키(ORA-02270), 따옴표 없는 CHECK 식(대문자 이름으로 풀림) |
| 앱: Git 저장소 | 통과 | 커밋 2개를 쌓은 시험 저장소에서 이 파일의 커밋이 날짜·메시지·짧은 해시로 나왔고 맨 위가 골라져 있었다. 머리말 기준에 전체 해시가 들어갔다. 작업 사본에서 지운 `legacy`는 경고 `[1] (지움)`과 `-- [1] ALTER TABLE "users" DROP COLUMN "legacy";` 주석으로 나왔다. 더 오래된 커밋을 고르자 `email` 더하기가 새로 나왔다 |
| 앱: 커밋 없는 파일 | 통과 | 저장소에 없는 `other.dbml`에서는 Git 칸이 "이 파일의 커밋이 없습니다"로 꺼지고, 기준이 다른 `.dbml`로 넘어갔다 |
| 앱: 저장소 아님 | 통과 | Git 칸이 "작업 폴더가 Git 저장소가 아닙니다"로 꺼지고, 다른 `.dbml`을 기준으로 SQL이 나왔다 |
| SQL Server 동적 실행 | 왕복에서 찾아 고침 | 찾은 제약 이름으로 지우는 문이 10쌍에서 "Incorrect syntax near 'QUOTENAME'"으로 실패했다. `EXEC (…)`의 괄호 안에는 함수 호출을 쓸 수 없다. 문을 `@s` 변수에 먼저 만들고 `EXEC (@s)`로 바꿨다 |
| SQL Server의 NULL 허용 바꾸기 | 왕복에서 찾아 고침 | 타입은 그대로 두고 NOT NULL만 걸어도, 인덱스·유니크·외래키·CHECK가 걸린 컬럼은 `ALTER COLUMN`이 Msg 5074로 실패했다. 다른 세 방언은 통과했다. 이런 컬럼의 키와 CHECK를 지우고 다시 만드는 변경을 비교 단계에서 `forAlterColumn` 표시와 함께 내고, SQL Server만 쓴다. 고정 쌍 `null-on-keyed`, `null-on-checked`, `null-on-checked-quoted`를 더했다 |
| 독립 검토 | 지적 반영 | Fable 검토가 실제 DB로 증명한 문제를 고쳤다. ① PostgreSQL 타입 바꾸기의 `USING c::varchar(5)`가 긴 값을 오류 없이 잘랐다(`'abcdefghij-long-value'`→`'abcde'`). 길이만 바뀌면 USING을 쓰지 않고, 다른 타입에서 오면 길이를 뺀 타입(char는 text)으로 캐스트해 새 길이를 대입 변환이 검사하게 했다. ② 지워지는 컬럼을 쓰던 것이 주석에서 빠지는 네 경우: 식 인덱스, 같은 이름으로 다시 정의한 유니크·CHECK(지우기와 새 정의 모두 주석), 대문자나 따옴표·공백이 있는 이름, SQL Server·Oracle에서 enum 컬럼을 지우면서 이름 없는 CHECK를 바꿀 때(그 묶음이 enum CHECK까지 지운다). ③ 경고 문구와 이름 바꾸기 안내가 여러 줄 식에서 주석 밖으로 새어 나왔고, 주석은 `\r`을 줄로 보지 않았다. PostgreSQL `RAISE` 문구는 `'`와 `%`를 풀어 쓰지 않았고, DO 블록의 `$$`가 이름과 겹칠 수 있었다. ④ 검사기가 주석 그대로 실행한 뒤 카탈로그를 보지 않았다. ⑤ Oracle 검사가 기본값 대소문자와 외래키 `DEFERRABLE`을 비교하지 않았다. ⑥ git 2.45 미만은 `GIT_NO_LAZY_FETCH`를 몰라 `GIT_ALLOW_PROTOCOL=none`을 더했다. 고치다 PostgreSQL에서 enum 지우기가 그 enum을 쓰는 컬럼 지우기보다 먼저 나오는 것도 찾아 순서를 바꿨다 |
| 검토 뒤 재확인 | 통과 | Vitest 105개, `tsc`, `cargo test` 29개, 네 방언 Docker 왕복 31쌍을 다시 돌렸다. 타입 줄이기를 네 DB에 실제 값으로 넣어 봤다. 긴 문자열 줄이기는 네 DB 모두 실패로 멈췄다. 소수 자릿수 줄이기는 PostgreSQL·MySQL·SQL Server가 반올림하고(12.35→12.4) Oracle은 ORA-01440으로 멈췄다. 경고 문구를 이 결과에 맞췄다 |
| 앱: 방언·복사·저장 | 통과 | 최종 코드로 다시 빌드한 디버그 앱에서 확인했다. 방언 칸은 백그라운드 클릭으로 열 수 없어, 칸에 키보드 초점을 두고 방언 이름을 입력해 골랐다. MySQL·Oracle·SQL Server로 바꿀 때마다 SQL이 그 방언으로 바뀌었다. 길이만 줄인 컬럼은 PostgreSQL에서 USING 없이 나왔고, 주석에 `&`가 있는 Oracle 결과는 첫 줄이 `SET DEFINE OFF`였다. "복사"를 누르자 클립보드에 SQL Server SQL 33줄이 들어갔다. "SQL 저장…"으로 저장한 파일은 복사한 내용과 같았다(만든 시각 줄 제외) |
| 배포 앱 | 통과 | `pnpm tauri build --bundles app`(종료 코드 0, 37.46 MiB)으로 `/Applications/Daedalus.app`을 바꿨다. 배포 앱에서 마이그레이션 창이 열리고, 다른 `.dbml`을 기준으로 지운 컬럼이 `-- [1]` 주석으로 나왔다 |
| 배포 앱: 오류 중 버튼 | 통과 | 열린 DBML 끝에 열 없는 `Table broken {}`를 넣자 "A Table must have at least one column" 오류가 나고 "SQL 내보내기"와 "마이그레이션" 버튼이 흐려졌다. 버튼을 눌러도 창이 열리지 않았다. 컴파일러 단계마다 오류를 하나씩 더 넣어도 같았다: 모르는 글자 `$`("Unexpected token"), 끝이 빠진 `Ref: users.id >`("Unexpected EOF"), 없는 표를 가리키는 `Ref`("Table 'nope' does not exist"), 잘못된 설정 `[delete: nope]`, 같은 이름의 표 `users`. 열을 넣어 오류를 고치자 두 버튼이 다시 켜졌고, 마이그레이션 창의 SQL에 고친 내용(`CREATE TABLE "broken"`)이 들어갔다. 입력 뒤 파싱이 끝나기 전(0.25초 지연과 파싱 시간)에는 버튼이 아직 켜져 있다. 화면 제어의 한 동작이 0.25초보다 길어, 파싱이 느린 1.2 MB 파일(Enum 2,000개)로 그 틈을 넓혀 `$`를 넣자마자 눌렀다. 창은 열렸고 SQL 대신 "지금 DBML을 읽지 못했습니다. 7번째 줄: Unexpected token '$'"가 나왔으며 "SQL 저장…"과 "복사"는 꺼져 있었다 |
| 배포 앱: 본문을 못 읽을 때 | 고친 뒤 통과 | 위치 파일만 열리고 본문 문서가 아직 열리지 않았거나 읽기에 실패하면, 다이어그램이 "테이블 0"으로 그려지고 "마이그레이션" 버튼이 켜져 있다. 이때 편집기 텍스트(`latestText`)는 빈 문자열이라 창이 빈 DBML을 '지금'으로 쓴다. 읽는 중의 틈은 화면 제어로 맞추기에 너무 짧아, 커밋한 본문 끝에 UTF-8이 아닌 바이트를 붙여 읽기 실패 상태로 붙잡았다. 본문 칸에 "읽지 못했습니다: stream did not contain valid UTF-8"이 나온 채 버튼을 누르자, 창이 마지막 커밋을 기준으로 users·orders 표를 지우는 SQL(데이터를 잃는 문은 주석)을 만들었고 "SQL 저장…"과 "복사"가 켜져 있었다. 디스크의 파일은 바뀌지 않았다. 2026-12-16에 보드 갱신이 쓰는 `onDisk`(본문이 열렸고 디스크에 있다)가 거짓이면 버튼을 끄도록 고치고(`ErdEditor`·`ErdDiagram`), 릴리스를 다시 빌드해 설치했다. 같은 읽기 실패 상태에서 버튼이 흐려졌고 눌러도 창이 열리지 않았다. 파일을 고쳐 "다시 읽기"를 누르자 다시 켜졌고, 커밋 뒤 표를 더한 파일에서는 창이 `CREATE TABLE "extra"`만 보여 주었다. "새 ERD"로 만든 빈 문서는 빈 파일을 먼저 쓰고 열어 버튼이 켜져 있었다 |

### M10에서 정한 것

- 기준은 이 파일의 Git 커밋이나 작업 폴더의 다른 `.dbml`이다. Git은 정해진 경로의 실행 파일만 쓰고, 커밋 해시와 `.dbml` 경로를 검사한 뒤 넘긴다.
- 데이터를 잃는 문은 실행되지 않는 번호 주석이다. 그 문 때문에 함께 지워야 하는 인덱스·키·CHECK·외래키는 같은 번호에 묶는다(`becauseOf`). `includeDestructive`는 시험에만 쓰고 화면에 두지 않는다.
- 방언마다 자동 증가 지원이 다르다. PostgreSQL은 더하기·떼기, MySQL은 둘 다, SQL Server는 둘 다 지원하지 않음, Oracle은 떼기만 한다.
- 검사기는 기준 DB 위에서 주석 그대로 실행해도 지워질 것이 그대로 남는지, 주석을 다 풀면 지금 DB와 같아지는지를 본다.

### 남긴 것

- SQL Server에서 컬럼을 지우면서 다른 컬럼에 NOT NULL을 걸면, CHECK 묶음은 주석이지만 `ALTER COLUMN … NOT NULL`은 실행되어 실패할 수 있다. 데이터는 잃지 않는다.
- 이름 없는 CHECK 바꾸기는 그 표의 이름 없는 CHECK를 모두 지우고 다시 만든다. DB에만 있는 CHECK도 지워진다.
- 이름 없는 인덱스·유니크를 찾는 문은 같은 컬럼의 이름 있는 인덱스를 빼지 않는다.
- PostgreSQL에서 다른 타입을 `bit(n)`으로 바꾸면 넘치는 비트가 잘리던 문제는 M13에서 고쳤다([31.3](#313-m13-작은-결함)).
- 내보내기 한계: SQL Server 주석을 N 없는 문자열로 써서 시험 DB를 UTF-8 정렬로 띄웠다. Oracle은 이름 없는 일반 인덱스를 지원하지 않는 변경으로 둔다. PostgreSQL은 enum 값 빼기를 지원하지 않는 변경으로 둔다.
- MySQL의 `MODIFY COLUMN`은 DBML에 없는 문자셋·정렬·ON UPDATE를 기본값으로 돌린다. 머리말에 안내만 한다.
- 디스크에서 사라진 `.dbml`을 열린 탭에서 다시 입력해 저장해도, 다시 읽기 전까지는 "마이그레이션" 버튼이 꺼져 있다. 보드 갱신의 원본 텍스트도 같은 조건이라 함께 다시 읽기 전까지 쓰이지 않는다(코드로만 확인).

### 확인하지 않은 것

- 없음.

## 31. 4단계 설계 (2026-12-22, 제안)

4단계는 새 기능이 아니라 **이미 만든 기능을 실제 폴더에서 믿고 쓰게 하는 일**입니다. 2~30절의 미확인·한계 항목과 코드의 `shortcut:` 주석을 모두 모으고, 코드와 실행으로 확인해 골랐습니다. M11은 2026-12-22에 구현했습니다. M12부터는 구현하지 않았고 사용자가 확정하지 않았습니다.

| 순서 | 단계 | 푸는 문제 | 크기 |
| --- | --- | --- | --- |
| 1 | **M11 큰 작업 폴더** | 새 문서를 만들어도 편집기가 열리지 않는다(2026-12-22 실제 사용에서 발생) | 작음 |
| 2 | **M12 입력 보호** | 저장하지 못한 입력이 메모리에만 있어 Dock 종료·새로고침·비정상 종료 때 사라진다 | 중간 |
| 3 | **M13 작은 결함** | BOM, `bit(n)` 잘림, 표 이름을 바꾸면 위치를 잃음 | 작음 |
| 4 | **M6 남은 확인** | 사람 손이 필요한 메뉴와 Wi-Fi를 끈 실행 | 사람이 약 15분(추정) |

2026-12-22에 이 폴더를 로컬 Git 저장소로 만들고, M11을 고치기 전 상태를 첫 커밋으로 남겼습니다. 로컬 저장소는 디스크 고장을 막지 못합니다. 원격에 올릴지는 따로 정합니다.

### 31.1 M11 큰 작업 폴더

**원인.** `createDoc`은 파일을 쓴 뒤 `await refreshDocs()`로 폴더 전체 목록을 다 읽고 나서 `openDoc`을 부릅니다. 목록은 깊이 8까지 모든 폴더를 훑습니다. 실제로 쓰는 큰 작업 폴더에서는 앱의 `list_docs_at`을 그대로 떼어 돌려도 50초 안에 끝나지 않았습니다. 같은 규칙의 다른 측정에서는 50초 동안 폴더 25,830개와 항목 255,277개를 봤고, 그 절반 이상이 `worktrees`였습니다. 끝까지 걸리는 시간은 재지 않았습니다.

**재현.** 배포본의 `dist`를 WKWebView에 띄우고 목록 응답만 늦췄습니다. 목록이 바로 오면 편집기가 열렸습니다. 20초 늦추면 9초 뒤에도 "왼쪽에서 문서를 고르세요"가 그대로였고, 디스크에는 148바이트 새 파일만 있었습니다. draw.io 자체는 도형 클릭, 끌어 놓기, 글자 입력이 모두 저장됐습니다.

같은 원인의 다른 증상(코드로 확인):
- 다 읽기 전에도 사이드바가 "파일이 없습니다"라고 말합니다.
- 창이 포커스를 받을 때마다 앞의 훑기가 끝나지 않아도 새 훑기를 시작합니다. `list_docs`는 `async` 명령 안에서 디스크를 기다리므로, 겹치면 저장·읽기 명령이 쓸 실행 스레드까지 차지할 수 있습니다(추정, 재현하지 않음).
- 옮기기·휴지통도 목록을 기다린 뒤에야 끝납니다. 읽을 수 없는 하위 폴더가 하나만 있어도 목록 전체가 실패합니다.

**바꾸는 것**

| 곳 | 내용 |
| --- | --- |
| `App.tsx` | 새 문서·새 폴더·옮기기·휴지통은 목록을 기다리지 않는다. 문서를 먼저 열고 목록은 뒤에서 읽는다 |
| `docList.ts` | 훑기는 한 번에 하나만 돈다. 도는 중에 또 부르면 끝난 뒤 한 번만 더 돈다. 작업 폴더가 바뀌면 옛 폴더의 결과를 버린다 |
| `docList.ts` | 앱이 만든 변경은 목록에 바로 반영하고, 훑기가 끝나면 그 결과에 다시 얹는다. 변경 전에 지나간 폴더의 옛 모습이 되살아나지 않는다 |
| `list_docs(max_depth)` | 작업 폴더를 열 때만 깊이 2까지 먼저 보여 주고 깊이 8까지 이어서 읽는다. 그 뒤의 새로 고침은 깊이 8만 읽는다 |
| `workspace.rs` | 훑기를 `spawn_blocking`으로 옮긴다. 읽을 수 없는 하위 폴더는 건너뛴다. 작업 폴더 자체를 읽지 못하면 지금처럼 오류다 |
| `Sidebar.tsx` | 전체 목록을 읽는 동안 "읽는 중…"을 보인다. "파일이 없습니다"는 다 읽은 뒤에만 보인다 |

ERD를 옮긴 뒤 보드 연결을 고치는 `relinkBoards`는 전체 목록이 필요합니다. 얕은 목록을 쓰면 깊은 보드를 놓치므로 전체 목록을 쓰되, 이름 바꾸기 뒤에서 합니다. 처음 훑기가 끝나지 않았으면 끝나기를 기다립니다.
- 그동안 다른 옮기기와 삭제, 옛 이름으로 새 ERD 만들기는 안내와 함께 막습니다. 큰 폴더에서는 폴더를 연 직후 ERD를 옮겼을 때만 1분 넘게 막힐 수 있습니다.
- 고치는 사이 그 보드에 그린 것이 있으면 다시 읽지 않고 충돌 배너로 넘깁니다.
- 그 사이 다른 작업 폴더를 열면 그만둡니다. `save_doc`이 옮길 때의 작업 폴더와 지금 폴더를 비교합니다.
- 한 번 다 읽은 뒤 앱 밖에서 생긴 보드는 다음 새로 고침 전이면 놓칠 수 있습니다. 그 보드에서 "다시 고르기"로 잇습니다.

깊이 2를 고른 근거: 이 폴더의 문서 3개가 모두 깊이 2 안에 있었고, 거기까지 3.2초 걸렸습니다.

**고르지 않은 방법**
- `worktrees`, `target` 같은 이름을 건너뛰기: 사람이 문서를 둔 폴더가 말없이 빠집니다. 새 문서가 안 열리는 원인도 그대로입니다.
- 최대 깊이만 줄이기: 지금 보이던 깊은 문서가 사라집니다.
- 파일 감시자와 목록 캐시: 한 번 훑는 비용은 그대로이고 맞춰야 할 상태가 늘어납니다. 두 단계 읽기로도 불편하면 다시 봅니다.

**완료 조건**
- 목록 응답을 20초 늦춘 시험 장치에서 새 문서 세 종류가 각각 1초 안에 열린다.
- 그 폴더에서 만든 문서가 바로 열리고, 고친 내용이 저장된다.
- 목록을 읽는 동안 포커스를 다섯 번 바꿔도 훑기가 겹치지 않는다(Vitest).
- 권한 없는 하위 폴더가 있어도 나머지 목록이 나온다(`cargo test`).

**결과 (2026-12-22)**
- 시험 장치(배포본 `dist`, 목록 20초 지연): draw.io·ERD·보드를 만든 뒤 1초 시점에 모두 편집기가 열려 있었습니다.
- 앱의 목록 코드로 그 폴더를 읽으면 깊이 2가 0.8초, 깊이 8이 63초였습니다. 문서 3개는 깊이 2에서 모두 나왔습니다. 앞선 읽기로 디스크 캐시가 데워진 값입니다.
- 독립 검토가 결함 5건을 찾아 모두 고쳤습니다. 가장 큰 것은 늦게 도는 연결 고치기가 그리던 보드의 입력을 버리는 경로입니다. 고치는 사이 도형을 그리면 충돌 배너로 넘어가는 것을 시험 장치에서 확인했습니다.
- Vitest 218개, `cargo test` 32개가 통과했습니다.
- 설치한 앱으로 그 폴더를 열어 draw.io 문서를 새로 만들었습니다. 전체 훑기가 도는 동안 탭이 열렸고, 넣은 사각형이 파일에 저장됐습니다. 창이 가려진 상태라 편집기가 뜨는 시간은 재지 못했습니다.
- 확인하지 못한 것: 폴더 선택 도중 연결을 고치는 순서(`root` 비교)도 실행해 보지 않았습니다.

### 31.2 M12 입력 보호

**문제.** 충돌이나 저장 실패 상태의 입력은 `DocController.pending`, 곧 메모리에만 있습니다. Dock 종료, 로그아웃, 화면 다시 로드, 비정상 종료 중 무엇이 와도 사라집니다.

| 방법 | 막는 것 | 판단 |
| --- | --- | --- |
| A. `applicationShouldTerminate:`를 런타임에 더함([14절](#14-위험과-대안)의 기존 후보) | Dock 종료, 로그아웃 | 다시 로드와 비정상 종료는 못 막는다. unsafe 코드가 들어가고, 충돌이 남으면 로그아웃을 막게 된다 |
| **B. 저장하지 못한 입력을 복구본 파일로 남김** | 위 네 경로 모두 | **채택(2026-12-22).** 종료 신호를 가로채지 않아도 되고, 이미 있는 원자적 쓰기를 쓴다 |

B를 하면 14절의 Dock 종료 후속(A)은 하지 않습니다. 정상 상태에서 마지막 0.5초 안에 친 입력은 B로도 남지 않습니다. 이 손실은 받아들입니다. (쉬지 않고 입력하면 저장이 계속 밀려 이 말이 틀렸습니다. 이제 0.8초마다 저장합니다. [43.2](#432-저장과-앱-밖에서-바뀐-내용))

**계약**

```rust
// 앱 데이터 폴더의 recovery/<문서의 절대 경로>에 원문 그대로 둔다. recovery 폴더는 0700이다.
// 작업 폴더와 사용자의 Git에는 흔적을 남기지 않는다. 앱이 못 열어도 Finder에서 꺼내 볼 수 있다.
save_draft(path, text)              // resolve로 경로 검사, write_atomic 재사용
read_draft(path) -> Option<{ text, savedAt }>
clear_draft(path)                   // 없으면 성공
list_drafts() -> Vec<String>        // 지금 작업 폴더 아래의 문서 경로만
```

- **쓰는 때**: 문제 상태(`conflict`, `saveFailed`)에 들어갈 때 바로 쓰고, 충돌 중에는 입력이 0.5초 멈출 때마다 다시 씁니다. 저장 실패 중의 입력은 0.5초 뒤 저장을 다시 시도하고, 또 실패하면 그때 씁니다. 정상 저장에서는 부르지 않습니다. Cmd+Q나 탭 닫기가 막힐 때도 기다리지 않고 바로 씁니다.
- **다시 저장할 때**: 복구본이 있으면 `복구본을 저장할 내용으로 갱신 → 문서 저장 → 복구본 삭제` 순서를 지킵니다. 갱신하지 않으면 저장과 삭제 사이에 꺼졌을 때 낡은 복구본이 새 디스크 위에 다시 뜹니다.
- **지우는 때**: 저장에 성공한 뒤, 또는 "디스크 내용 불러오기"로 디스크를 실제로 읽은 뒤입니다. 읽기에 실패하면 남겨 둡니다. 보드 연결 고치기처럼 앱이 스스로 다시 읽을 때는 지우지 않고 다시 보여 줍니다.
- **순서**: 쓰기와 지우기는 문서마다 한 줄로 세웁니다. 쓰기는 차례가 왔을 때의 상태를 보고, 이미 해결됐으면 아무것도 하지 않습니다. 늦은 쓰기가 지운 복구본을 되살리지 않습니다.
- **되살리는 때**: 문서를 열 때마다 복구본이 있는지 봅니다. 작업 폴더를 열면 `list_drafts`의 문서를 탭으로 엽니다. 위치 파일의 복구본은 그 `.dbml` 탭으로 엽니다.
  - 복구본이 디스크와 같으면 지우고 평소처럼 엽니다. 저장 직후, 지우기 전에 꺼진 경우입니다.
  - 다르면 복구본을 편집기에 넣고 충돌 상태(`recovered`)로 시작합니다. 버튼은 기존 두 개를 그대로 씁니다. 사용자가 고르기 전에는 디스크를 건드리지 않습니다. ERD의 자동 배치도 그동안은 위치 파일을 쓰지 않습니다. 배너에 복구본과 디스크 파일의 시각을 함께 보여, 디스크가 더 새것이면 알 수 있게 합니다.
  - 한계: 정리하기 전에 끈 표의 위치는 메모리에만 있습니다. 그 상태에서 다시 꺼지면 본문은 남고 위치는 사라집니다. 그사이 위치 파일을 다시 읽었으면 붙들어 둔 위치를 버립니다.
  - 디스크 문서를 읽지 못하면 읽기 실패를 보이고 복구본이 남아 있다고 알립니다. "다시 읽기"는 복구본부터 다시 봅니다.
- **이름이 겹칠 때**: 복구본이 남은 이름으로는 새 문서를 만들거나 다른 문서를 옮기지 않고, 그 탭을 열어 먼저 정리하게 합니다. 복구본 탭이 열려 있으면 휴지통과 옮기기도 막힙니다. 읽지 못한 문서는 휴지통에 넣을 수 있고, 그 복구본은 "디스크에 파일이 없음"으로 다시 나타납니다.
- **실패**: 복구본을 쓰지 못하면 배너에 "복구본도 남기지 못했습니다"를 덧붙입니다. 지우지 못하면 다음 저장 성공 때 다시 지웁니다.
- **기준 버전을 담지 않는 이유**: 되살린 내용은 언제나 사용자가 고르게 하므로, 디스크가 그 사이 바뀌었는지와 관계없이 동작이 같습니다.

Cmd+Q, 창 닫기, 탭 닫기가 저장하지 못한 문서에서 멈추는 동작은 바꾸지 않습니다. 오른쪽 클릭 메뉴의 "Reload"는 글자 입력 칸 밖에서 메뉴를 막아 없앱니다. draw.io iframe에도 같은 처리를 합니다.

**완료 조건**
- Vitest(메모리 디스크): 충돌 중 입력 → 새 컨트롤러로 다시 열기 → 입력이 보이고 디스크는 그대로다. 덮어쓰기·불러오기 뒤 복구본이 없다. 늦은 쓰기가 지운 복구본을 되살리지 않는다.
- `cargo test`: 작업 폴더 밖 경로 거부, 다른 작업 폴더의 복구본이 목록에 섞이지 않음(하위 폴더를 작업 폴더로 열었던 것은 같은 파일이라 보인다), `recovery` 폴더 권한 0700.
- 배포 앱: ERD·보드·draw.io를 각각 충돌 상태로 두고 Apple 종료 이벤트와 `kill -9`로 끈 뒤, 다시 켜면 내용이 보인다.
- 데이터 무결성에 걸린 변경이므로 구현 전 이 계약을, 구현 뒤 diff를 `claude-reviewer`로 검토한다.

**결과(2026-12-22, 완료)**

| 확인 | 결과 |
| --- | --- |
| Vitest 231개, `tsc`, `cargo test` 35개 | 통과 |
| 설치한 앱: ERD 저장 실패 중 입력 → `kill -9` → 다시 켬 | 입력한 줄이 되살아났고 디스크는 그대로다 |
| 설치한 앱: 되살아난 충돌 상태에서 이어 입력 → Apple 종료 이벤트 → 다시 켬 | 이어 쓴 글까지 복구본에 남았고, 탭이 다시 열렸다 |
| 설치한 앱: draw.io 저장 실패 중 도형 옮김 → Apple 종료 이벤트 → 다시 켬 | 옮긴 위치로 열렸고, 배너가 디스크 쪽이 더 새것이라고 알렸다 |
| 설치한 앱: 보드 복구본 열기와 덮어쓰기 | 도형이 되살아났다. 덮어쓰자 디스크에 저장되고 복구본이 지워졌다 |

- 앱에서 확인하지 않은 것: 보드에 직접 그려 복구본을 만드는 것(복구본 파일을 넣어 확인했다), 오른쪽 클릭 메뉴가 막히는 것, 붙들어 둔 ERD 위치의 처리(코드 검토만 했다), 실제 로그아웃. 오른쪽 클릭은 M6의 손 확인에 넣는다.
- 구현 전 검토가 찾은 6건 가운데 가장 큰 것은 저장 성공과 복구본 삭제 사이에 꺼지면 낡은 복구본이 최신 디스크 위에 뜨는 것이었다. 구현 뒤 검토는 붙들어 둔 옛 위치가 더 새 위치 파일을 덮는 것을 찾았다. 둘 다 고쳤다.

### 31.3 M13 작은 결함

| 결함 | 확인한 것 | 고치는 법 |
| --- | --- | --- |
| BOM이 붙은 `.dbml` | 그림, SQL 내보내기, 마이그레이션이 모두 `1번째 줄: Unexpected token`으로 실패한다 | `read_doc_at`에서 한 번 뗀다. SQL 가져오기와 Git 기준은 이미 떼고 있다. 열기만 하면 파일은 그대로이고, 고쳐서 저장하면 BOM이 빠진다 |
| PostgreSQL `bit(n)` | `varchar`·`varbit`의 `10110011`이 `bit(4)`에서 오류 없이 `1011`이 되고, `int` 179는 `0011`이 된다(postgres:18.1). 경고는 "넘으면 실패"라고 말한다 | 문자열과 비트 타입은 `::varbit`으로 캐스트한다. 같은 값에서 `bit string length 8 does not match type bit(4)`로 멈추고, 맞는 값은 들어가는 것을 확인했다. 정수에서 오면 데이터를 잃는 문으로 보고 번호 주석으로 낸다. 고정 쌍을 더해 PostgreSQL 왕복만 다시 돈다 |
| 마이그레이션 SQL의 따옴표 | MySQL 8.4에서 이름이 `` x`, DROP COLUMN `b ``인 인덱스를 지우면 인덱스는 남고 컬럼 `b`가 지워졌다. Oracle에서는 노트의 `/` 다음 줄이 SQL*Plus 명령으로 실행됐다(`HOST`면 셸 명령이다). 빈 줄, 줄 끝의 `;`·`-`, `#` 줄은 노트를 깨거나 바꿨다 | MySQL은 `REPLACE`로 백틱을 두 번 쓴다. Oracle은 줄바꿈이 든 문을 통째로 `EXECUTE IMMEDIATE` 문자열로 실행하고 줄바꿈은 `CHR(10)`으로 쓴다. 값만 바꾸는 처음 안은 `COMMENT ON`이 리터럴만 받아(ORA-03048) 쓸 수 없었다 |
| 표 이름을 바꾸면 위치를 잃음 | 새 이름은 새 표로 보고 맨 아래에 놓는다. 이름을 치다 0.25초 멈출 때마다 일어난다(코드 확인) | 직전 성공 모델과 비교해 사라진 표와 생긴 표가 하나씩이고 컬럼 이름 목록이 같으면 위치를 넘긴다. 새 이름의 위치가 이미 있으면 그것을 쓴다. `layout.ts`의 순수 함수로 두고 Vitest로 덮는다. 둘 이상 바뀌면 지금처럼 새 자리에 놓는다 |

보드의 상자는 표 이름이 키라서 위치 넘기기가 적용되지 않습니다([26.3](#263-m9-화이트보드-연결-유지)의 한계 그대로).

**결과 (2026-12-22).** 표의 다섯 줄을 모두 구현했습니다.

- 검사: Vitest 258개, `cargo test` 36개, tsc를 통과했습니다.
- 왕복: PostgreSQL·MySQL·Oracle은 33쌍, SQL Server는 새 쌍 `text-newline`을 최종 코드로 통과했습니다. SQL Server의 나머지 쌍은 Oracle과 PostgreSQL 코드를 마지막으로 다듬기 전에 통과했고, 그 뒤 SQL Server가 쓰는 코드는 바뀌지 않았습니다.
- 악성 입력: 표·컬럼 이름, 노트, 기본값, enum 값에 `/`와 명령 줄을 넣고 Oracle에서 만들기, 바꾸기, 되돌리기, 지우기를 실행했습니다. 명령은 실행되지 않았고 노트는 원문대로 저장됐습니다. MySQL에서는 악성 이름의 인덱스·외래키·CHECK만 지워지고 컬럼은 남았습니다.
- SQL Server의 `sqlcmd`는 문자열 안의 `GO`·`!!` 줄을 명령으로 읽지 않아 고치지 않았습니다.
- 독립 검토가 감싼 Oracle 문이 한 줄로 길어지는 문제를 찾았습니다. SQL*Plus는 4,999자를 넘는 줄을 버립니다. 줄바꿈마다 문자열 밖에서 줄을 나눠 고쳤습니다.
- 위치 넘기기: 파일 쪽을 흉내 낸 헤드리스 Chromium에서, 한 글자씩 멈추며 이름을 바꾸고 실행 취소해도 표가 제자리에 있었습니다. 설치한 앱에서도 BOM이 붙은 파일을 열어 이름을 바꿨습니다. 위치가 새 이름으로 넘어갔고, 저장한 파일에서 BOM이 빠졌습니다.

남은 한계는 다음과 같습니다.

- 정수를 `bit(n)`으로 바꾸는 문은 주석이지만, 그 컬럼의 새 CHECK·외래키는 주석이 아니라서 실패할 수 있습니다. 경고에 적습니다.
- SQL Server의 정수→`bit`는 주석이 아닙니다. 0이 아닌 값이 오류 없이 1이 되는 것으로 알고 있고, DB에서 확인하지 않았습니다.
- CHECK·기본값·인덱스 식은 DBML에 적은 SQL을 그대로 씁니다. 문을 벗어나는 식은 [43.1](#431-sql에-섞이는-문과-postgresql-타입)에서 막았습니다.
- 이름을 바꾸고 열도 바꾼 뒤 0.25초 안에 여러 단계를 실행 취소하면 위치를 잃습니다.

**SQL 내보내기 이스케이프 (2026-12-22, M13에 이어서).** SQL은 `@dbml/core`가 만들고, `dbmlToSql`이 앞뒤를 막습니다. 따옴표 친 값이 SQL이나 명령이 되지 않게 하는 것이 기준이고, 백틱으로 적은 식과 컬럼 타입은 사용자가 쓴 SQL로 봅니다. 이 마지막 기준은 [43.1](#431-sql에-섞이는-문과-postgresql-타입)에서 바꿨습니다.

| 새던 곳 | 처리 |
| --- | --- |
| Oracle 노트·기본값·예시 데이터의 줄바꿈 | 그 문만 `EXECUTE IMMEDIATE` 블록으로 감싼다. `&`가 있으면 맨 앞에 `SET DEFINE OFF`를 둔다 |
| 이름을 감싸는 따옴표가 이름 안에 있음 | 내보내지 않고 이유를 알린다 |
| 숫자 컬럼의 예시 데이터, Oracle·SQL Server의 이진 컬럼 | 숫자·16진수가 아니면 내보내지 않는다 |
| 인덱스 종류(`type: "btree; …"`), 마이그레이션도 같음 | 낱말만 받는다 |
| PostgreSQL 컬럼 타입 자리의 enum 이름 | 특수 문자가 있으면 따옴표로 감싼다. `"user-status"`도 이제 동작한다 |

- Oracle SQL*Plus에서 악성 문서를 실행했습니다. 고치기 전에는 `HOST` 명령이 실제로 돌았고, 고친 뒤에는 돌지 않았으며 노트와 값이 원문대로 저장됐습니다. Oracle 왕복과 PostgreSQL의 enum 이름도 확인했습니다. MySQL과 SQL Server에서는 새로 실행하지 않았습니다.
- 고정 예시 전체를 네 방언으로 내보낸 결과는 264건 중 263건이 고치기 전과 같습니다. 나머지 하나는 줄바꿈이 든 Oracle 예시입니다.
- 한계: 한 문이 32,767바이트를 넘고 줄바꿈이 있으면 Oracle이 오류로 멈춥니다. SQL Server의 `sqlcmd`는 문자열 안의 `$(이름)`을 변수로 바꾸는 것으로 알고 있으나 확인하지 않았습니다. 마이그레이션 SQL도 같습니다. 숫자 컬럼에 `$1.50`이나 `1_000`처럼 적은 예시 데이터는 이제 막힙니다.

### 31.4 M6 남은 확인 (사람 손)

M11과 M12를 넣은 배포 앱으로 한 번에 합니다. 원본이 아닌 시험 폴더에서 합니다.

| 할 일 | 기대 | 다르면 |
| --- | --- | --- |
| Wi-Fi를 끄고 앱을 켜 ERD·보드·draw.io를 하나씩 만들고 고친 뒤 다시 켠다 | 모두 남아 있다 | M6 미완료, 외부 요청을 찾는다 |
| draw.io "파일 > 다른 형식으로 내보내기"에서 PNG와 SVG | 저장 대화상자가 뜨고 파일이 열린다 | `export` 메시지 처리를 고친다 |
| 빈 곳을 오른쪽 클릭한다 | "Reload"가 없다 | 메뉴 차단을 고친다 |
| ERD 표 끌기, 메모 크기 조정, 관계선에 마우스 올리기, Cmd+Z | 움직이고, 설명이 뜨고, 되돌아간다 | 결함으로 적는다 |
| Finder 휴지통에서 문서를 "되돌려 놓기" | 제자리로 돌아간다 | 안내 문구만 고친다 |

통과하면 M6을 완료로 바꿉니다. excalidraw.com 왕복(`customData`)은 그 사이트를 함께 쓸 때만 확인합니다.

### 31.5 하지 않는 것

| 항목 | 이유와 다시 볼 조건 |
| --- | --- |
| 큰 DBML 성능 | 1.2MB 파일이 가려진 앱에서 약 30초, Node에서 3.6초였다. 가려진 창은 WebKit이 늦추므로 앞에 띄운 값을 모른다. 실제 파일에서 느리면 재고 나서 설계한다 |
| 화면 컴포넌트 시험 도구, CI | 1인용이고 저장 로직은 이미 Vitest로 덮는다. 화면 연결 결함이 한 번 더 나오면 이번에 쓴 WKWebView 시험 장치를 `scripts/`에 넣는다 |
| 이동 확인과 `rename` 사이 간격, 다른 대소문자로 연 탭, 네트워크 볼륨 | 드물다. 네트워크 볼륨의 저장 실패는 M12의 복구본이 받는다 |
| 탭을 오갈 때 보드 실행 취소, draw.io 입력 중인 라벨, PNG 64MB, 라이브러리 5MB, 점이 든 따옴표 이름 | [14절](#14-위험과-대안)에서 받아들인 한계 그대로다 |
| 마이그레이션의 나머지 한계([30절](#30-m10-결과-2026-12-15)) | PostgreSQL `bit(n)`은 M13에서 고쳤고, SQL Server의 정수→`bit`가 남아 있다([31.3](#313-m13-작은-결함)). 나머지는 실패로 멈추거나 머리말에 안내한다. 단 이름 없는 CHECK 바꾸기는 DB에만 있는 CHECK도 지우므로 실행 전에 사람이 봐야 한다 |
| 의존성 올리기 | `nanoid` 알림 7건은 0.1.6에서 `pnpm.overrides`로 올려 없앴다([41절](#41-운영-수준-보강-2026-12-24)) |
| 새 기능 | 정하지 않는다. M13 뒤 2주쯤 실제로 쓰면서 막힌 일을 적고 그 목록으로 5단계를 정한다 |

### 31.6 정할 것

1. ~~M12를 B(복구본)로 할지.~~ B로 했습니다(2026-12-22).
2. Git 원격(비공개 저장소)에 올릴지. 올리지 않으면 디스크 고장 때 소스를 잃는다.

## 32. 5단계: Windows와 MCP (2026-12-22)

다른 사람이 Windows PC에서 써 볼 수 있게 하고, 코딩 에이전트가 문서를 다룰 수 있게 합니다. 둘 다 사용자가 요청했습니다.

### 32.1 Windows 지원

상태(2026-12-23): GitHub Actions의 Windows Server에서 `cargo test`, `pnpm test`, 설치 파일 빌드, 조용한 설치, 첫 화면과 ERD 열기, 새 버전 확인까지 통과했습니다(`.github/workflows/windows.yml`). **사람이 쓰는 Windows PC에서는 아직 써 보지 않았습니다.**

| 부분 | macOS와 다른 점 |
| --- | --- |
| 저장 | 폴더 fsync를 하지 않는다. 다른 프로그램이 파일을 잠깐 쥐고 있어 바꿔 넣기가 거절되면 50ms 간격으로 다섯 번 더 해 본다 |
| 경로 | 화면과는 언제나 `/`로 주고받는다. Windows가 다른 파일로 푸는 이름(`a:b`, 끝의 점·공백, `CON` 등)과 `\`를 거부한다 |
| 복구본 | 드라이브와 서버 이름을 인코딩해 폴더 이름으로 쓴다(`D:` → `D%3A`). 그대로 붙이면 복구본이 원본을 덮는다 |
| 휴지통 | `SHFileOperationW`. 휴지통이 없는 드라이브에서는 영구 삭제 전에 Windows가 묻는다 |
| git | Git for Windows의 기본 설치 위치만 본다. PATH를 쓰면 작업 폴더의 `git.exe`를 실행할 수 있다 |
| 앱 주소 | `http://tauri.localhost`를 허용한다 |
| 끌어 놓기 | `tauri.windows.conf.json`에서 `dragDropEnabled`를 끈다. 켜 두면 Excalidraw 라이브러리 항목을 끌어 놓지 못하는 것으로 알고 있다 |
| 화면 | 편집 메뉴를 두지 않는다. F5와 Ctrl+R 새로고침을 막는다. 저장하지 않은 입력이 사라지기 때문이다 |

Windows PC에서 확인할 것:

- 저장, 앱 밖에서 고친 파일과의 충돌, 강제 종료 뒤 복구본, 휴지통, 이름 바꾸기
- 세 편집기 열기와 저장, 복사와 붙여넣기, 새로고침 차단, Git 커밋과 비교

### 32.2 MCP 서버

`mcp/server.mjs`는 앱에 붙지 않고 같은 파일을 다루는 별도 프로그램입니다. 표준 입출력으로 통신하고 네트워크를 열지 않습니다.

| 도구 | 하는 일 |
| --- | --- |
| `list_documents` | 문서 목록 |
| `read_document`, `save_document` | 내용과 버전 읽기, 버전이 그대로일 때만 저장 |
| `check_document` | 앱이 열 수 있는 내용인지 검사. DBML은 오류의 줄과 칸을 알려 준다 |
| `export_sql`, `import_sql` | DBML과 SQL 바꾸기 |
| `migration_sql` | Git 커밋이나 다른 `.dbml`에서 지금으로 바꾸는 SQL. 데이터를 잃는 문은 앱과 같이 주석이다 |

| 선택 | 이유 | 고르지 않은 것 |
| --- | --- | --- |
| 별도 Node 프로그램 | SQL·마이그레이션·DBML 검사가 TypeScript라 그대로 부른다. 앱이 꺼져 있어도 된다 | 앱 안의 서버: 앱을 켜 두어야 하고 포트와 인증이 필요하다. Rust 실행 파일: SQL 변환을 다시 만들어야 한다 |
| 파일로만 만난다 | 앱이 이미 외부 변경과 충돌을 처리한다([8.2](#82-앱-밖에서-바뀐-파일)) | 화면 조작 도구 |
| 프로토콜을 직접 구현 | 필요한 요청이 네 가지다. 공식 SDK 클라이언트 1.32.2로 연결을 확인했다 | 공식 SDK: 도구를 원격으로 열거나 알림이 필요해지면 바꾼다 |
| 옮기기와 지우기는 넣지 않음 | 되돌리기 어렵고, 에이전트가 파일을 직접 다룰 수 있다 | |

한계:

- 앱은 창이 다시 포커스를 받을 때 바뀐 내용을 읽습니다. 앱을 보고 있는 동안에는 바로 바뀌지 않습니다.
- 앱과 서버 모두 바꿔 넣기 직전에 버전을 다시 확인합니다. 그 확인과 rename 사이에 상대가 저장하면 덮습니다. 처음에는 앱이 쓰기와 fsync 전에만 확인해 틈이 몇 밀리초였고, 독립 검토가 찾아 고쳤습니다.
- 에이전트가 테이블 이름을 바꾸면 위치 파일의 키도 함께 바꿔야 자리가 남습니다. 서버가 안내합니다.
- 테이블 이름과 컬럼을 함께 바꾸면 `migration_sql`이 짝을 찾지 못합니다(26.4절의 후보 규칙). SQL의 경고 목록이 이를 알리고, 도구 설명이 에이전트에게 `RENAME`으로 고쳐 쓰라고 안내합니다.
- 받는 사람에게도 Node가 필요합니다. 서버 파일은 설치 파일에 들어 있습니다([40절](#40-mcp를-앱에-함께-넣기-2026-12-23)).

실제 사용 시험(2026-12-22, macOS):

| 시험 | 결과 |
| --- | --- |
| Claude Code(Opus 5.6)에 도구 이름 없이 ERD 수정과 마이그레이션 요청 | 스스로 읽기 → 버전을 붙여 저장 → `migration_sql`을 불렀고 위치 파일의 키도 바꿨다. 이름 변경은 SQL을 직접 `RENAME`으로 고쳤다. 고친 SQL을 DB에서 실행하지는 않았다 |
| 같은 방법으로 화이트보드와 draw.io 그림 요청 | 두 파일 모두 앱에서 상자, 글자, 화살표가 보인다 |
| 앱이 저장한 뒤 에이전트가 옛 버전으로 저장 | 거부했다 |
| 앱에 입력하는 동안 에이전트가 40초와 60초 반복 저장 | 에이전트 저장 64번(49번, 15번)이 모두 남았다. 앱 저장은 2번 성공했고, 나머지는 충돌 배너를 띄우고 입력을 화면에 남겼다 |

앱이 저장에 성공한 횟수가 적어, 이 시험으로 확인과 rename 사이의 틈이 없다고 볼 수는 없습니다.

## 33. 화면 개편 (2026-12-22)

사용자가 화면이 별로라고 해 시안([docs/ui-mockup.html](docs/ui-mockup.html))을 만들었고, 승인을 받아 밝은 화면부터 앱에 넣었습니다. 어두운 화면과 충돌 배너는 별도 단계입니다.

### 33.1 바뀐 것

| 부분 | 내용 |
| --- | --- |
| 첫 화면 | 작업 폴더를 평면도로 그린다. 폴더는 방, 문서는 도면이다. 마지막으로 연 문서에 "여기서 이어 하기"를 적는다. 문서를 연 뒤에도 "평면도" 탭으로 돌아온다 |
| 사이드바 | "새로 만들기" 메뉴 하나로 모으고, 문서 찾기와 "다른 폴더로 옮기기"를 더했다. 하위 폴더가 하나뿐인 폴더는 한 줄로 묶는다. 방향키로 움직인다 |
| ERD 도구 줄 | 한 줄로 줄이고 SQL·PNG·SVG를 "내보내기"에 모았다. 좁으면 기호만 남긴다 |
| 색 | `App.css` 맨 위에 이름으로 모았다. 어두운 화면의 값도 같은 줄에 있다(37절) |

### 33.2 정한 것

| 선택 | 이유 | 고르지 않은 것 |
| --- | --- | --- |
| 방은 경로 순으로 놓고, 최근 순서는 방 안에서만 쓴다 | 문서를 열 때마다 방이 자리를 옮기면 위치를 외울 수 없다 | 최근에 쓴 방을 앞으로 |
| 다 들어가지 않으면 최근에 쓴 방만 그리고 나머지는 이름만 모은다 | 방이 작아지면 도면 이름을 읽을 수 없다. 이때는 어느 방이 남는지가 최근 순서에 따라 바뀐다 | 방을 계속 줄이기 |
| 최근 기록은 앱의 localStorage에 작업 폴더별로 200개까지 둔다 | 문서가 아니라 이 컴퓨터의 사용 기록이다. 잃어도 문서는 그대로다 | 작업 폴더의 파일: Git에 섞인다 |
| ERD 미리보기만 실제 내용으로 그린다 | 위치 파일과 파서가 이미 있어 싸다. 자동 정렬 전이라 위치가 없으면 기호를 둔다 | 화이트보드와 draw.io 미리보기: 편집기를 통째로 불러야 한다 |
| 최근에 연 문서를 빨간 실로 잇던 것을 뺐다 | 사용자가 무슨 선인지 물었다. ERD 앱이라 문서끼리 관계가 있는 것처럼 읽히고, 필요한 정보는 "여기서 이어 하기"에 있다 | 선에 설명 붙이기 |
| 배치 계산(`planLayout.ts`)을 그리기와 나눈다 | 창 크기와 문서 수를 바꿔 가며 겹침을 시험할 수 있다 | |

내보낸 ERD 그림에도 새 테이블 색이 들어갑니다. 화면에 계산된 스타일을 그대로 복사하기 때문입니다([9절](#9-erd-렌더링)).

줄 번호가 본문과 어긋나 보인 것은 가려진 창을 찍은 화면이었습니다. 화면 갱신이 멈춘 동안 CodeMirror의 줄 번호가 재기 전 높이(14px)로 남고, 본문은 18.2px입니다. Chromium에서 갱신을 멈춰 같은 어긋남을 만들었고, 다시 풀자 바로 맞았습니다. macOS 앱에서도 가려진 창에서 어긋났고, 편집기를 누르자 다시 맞았습니다. 코드는 고치지 않았습니다.

### 33.3 확인한 것

| 검사 | 결과 |
| --- | --- |
| 타입 검사, Vitest | 통과(294개, 새 테스트 18개). 평면도는 창 크기 5가지와 문서 구성 6가지에서 겹침과 넘침을 본다 |
| Chromium, 파일을 흉내 낸 환경 | 만들기, 이름 바꾸기, 옮기기, 끌어 놓기, 휴지통, SQL 가져오기, 찾기, SQL·PNG 내보내기, 좁은 창(900×610) |
| macOS 앱, 시험 폴더 | 문서 열기, 방향키 이동, 옮기기(위치 파일 포함), 이름 바꾸기, 새 ERD, 평면도 미리보기, 내보내기 메뉴와 PNG 저장 창 |
| 독립 검토 | 문서를 잃는 경로는 없었다. 지적 8건 중 7건을 고쳤고, 7번(미리보기)은 저장 전 내용이 남는 문제만 고쳤다. 가장 눈에 띄는 것은 탭을 닫기만 해도 최근 순서가 뒤집히던 문제다 |

남은 한계:

- 앱에서 PNG 파일을 끝까지 저장하지는 못했다. 백그라운드 화면 제어가 저장 확인을 막는다. 그림 모양은 Chromium에서 봤다.
- 표를 새로 쓰고 0.25초 안에 평면도로 가면, 그 표가 미리보기에서 빠진다. 다음에 평면도를 열면 나온다.
- 미리보기와 편집기가 파싱 Worker 하나를 함께 쓴다. 큰 DBML이 많은 폴더에서 바로 연 ERD가 늦게 그려지면 Worker를 나눈다.
- 백그라운드 앱에서는 초점이 떠난 뒤에도 찾기 칸의 파란 테두리가 남아 보였다. 활성 창처럼 동작하는 WKWebView에서 같은 CSS 규칙은 바로 풀렸다. 앱을 앞에 띄운 채로는 보지 않았다.
- Windows와 실제 한글 입력기로는 확인하지 않았다.

## 34. 단축키 (2026-12-22)

`src/app/shortcuts.ts`가 단축키를 한곳에서 정합니다. 화면의 표시와 "단축키 보기" 창도 이 파일의 이름을 씁니다.

### 34.1 목록

| 동작 | Mac | Windows |
| --- | --- | --- |
| 새로 만들기 메뉴 | ⌘N | Ctrl+N |
| 문서 찾기 | ⌘P | Ctrl+P |
| 지금 저장 | ⌘S | Ctrl+S |
| 탭 닫기 | ⌘W | Ctrl+W |
| 다음 탭, 이전 탭 | ⌃Tab, ⌃⇧Tab | Ctrl+Tab, Ctrl+Shift+Tab |
| 평면도, 앞에서부터 순서대로, 마지막 탭 | ⌘1, ⌘2~⌘8, ⌘9 | Ctrl+1, Ctrl+2~Ctrl+8, Ctrl+9 |
| 목록에서 이름 바꾸기(문서만) | F2 | F2 |
| 목록에서 휴지통으로(확인 창이 뜬다) | ⌘⌫ | Delete |
| 왼쪽 목록 접기와 펼치기 | ⌘\ | Ctrl+\ |
| 화면 확대, 축소, 원래 크기(그림 편집기 안에서는 그림을 확대한다) | ⌘+, ⌘-, ⌘0 | Ctrl++, Ctrl+-, Ctrl+0 |
| 종료 | ⌘Q | Ctrl+Q |
| 가리기, 최소화, 전체 화면 | ⌘H, ⌘M, ⌃⌘F | 운영체제가 처리 |

### 34.2 정한 것

| 선택 | 이유 | 고르지 않은 것 |
| --- | --- | --- |
| 화면(JS)이 키를 듣는다 | 메뉴에 두면 Windows에서 편집기보다 먼저 키를 가로챈다. 두 운영체제가 같은 코드를 쓴다 | Tauri 메뉴의 단축키 |
| draw.io iframe에도 같은 함수를 단다 | iframe 안에서 누른 키는 바깥 창으로 오지 않는다 | |
| Mac에서는 ⌘만 듣는다(⌃Tab은 예외) | ⌃P, ⌃N은 macOS와 CodeMirror의 줄 이동이다 | ⌘와 ⌃를 모두 듣기 |
| 글자를 먼저 보고, 영문자가 아니면 자판의 자리로 본다 | 한글 입력 중에는 글자가 "ㅔ"나 "Process"로 온다. 자판 배열이 다르면 글자가 맞다 | |
| 할 일이 없어도 키를 막는다 | 두면 WebView2가 인쇄나 페이지 저장 창을 띄운다 | |
| 창이나 메뉴가 떠 있으면 아무 일도 하지 않는다 | 뒤의 탭이 말없이 바뀐다 | |

### 34.3 함께 고친 것

- **draw.io 도형에 글자를 쓰는 중에 탭을 닫으면 그 글자가 사라졌다.** 마우스로 닫아도 같았다. draw.io는 글자를 다 쓴 뒤에야 autosave를 보내는데, 앱은 그 전에 저장할 것이 없다고 보았다. 이제 저장하기 전에 `DocController.settle`이 draw.io에 글자를 마무리하게 하고, 그 메시지가 도착할 때까지 기다린다. 앱 종료, 이름 바꾸기, 옮기기도 같은 길을 지난다.
- draw.io 탭을 떠났다가 돌아오면 그림이 화면 밖으로 밀려 빈 종이만 보였다. `display: none`이면 iframe 크기가 0이 되어 스크롤 위치가 사라진다. 이제 크기를 유지한 채 감춘다.
- Mac 메뉴에 가리기, 최소화, 전체 화면을 되돌렸다. 메뉴를 직접 만들면서 빠져 있었다.
- 도형에 글자를 쓰는 중에 앱 밖에서 파일이 바뀌면, 쓰던 글자를 버리지 않고 충돌 배너를 띄운다.

### 34.4 검토와 반복 시험에서 나온 것

글자를 마무리하는 `stopEditing`은 도형을 고른 채 초점을 draw.io로 가져간다. 그 상태에서 친 글자는 도형의 글자를 통째로 바꾼다. 검토에서 두 가지, 그 뒤 반복 시험에서 한 가지를 재현하고 고쳤다.

| 상황 | 고치기 전 | 지금 |
| --- | --- | --- |
| "one"을 쓰고 저장한 뒤 " two"를 이어 쓴다 | "two"만 남는다 | 끝에서 이어 써 "one two"가 된다 |
| 글자를 쓰다 다른 탭으로 옮겨 그곳에서 쓴다 | 새 글자가 도형에 들어간다 | 도형 선택을 풀고 초점을 원래 자리로 돌려준다 |
| 글자를 쓰다 ⌘1로 평면도에 갔다가 돌아와 더블클릭하고 쓴다 | 때때로(12~16번 중 4~5번) 글자가 들어가지 않는다 | 초점을 먼저 옮기고 저장한다(`selectTab`의 `flushSync`). 떠난 탭에서 글자 편집을 다시 열지 않는다. 20번 모두 통과 |

읽지 못해 저장을 멈춘 draw.io 탭에서는 "저장했습니다"를 띄우지 않는다. NumLock을 끈 숫자패드(End, 화살표)는 탭을 옮기지 않는다.

### 34.5 확인한 것

Mac에서는 배포용 화면을 WKWebView에 띄우고 실제 키 이벤트를 보내 글자 쓰기, 저장, 탭 옮기기, 닫기를 이어서 확인했다. 실제 앱에서는 Mac 메뉴, 화면 표시, draw.io 탭이 열린 채 종료되는 것까지 봤다.

### 34.6 확인하지 못한 것

- Windows PC에서는 눌러 보지 못했다. Chromium에서 Windows로 흉내 내어 확인했다.
- 한글 글자를 조합하는 중에 저장이나 탭 닫기를 누르는 경우. Windows에서는 keydown이 두 번 올 수 있어, 탭이 두 개 닫히지 않는지 봐야 한다.
- 실제 앱에 키를 직접 눌러 보지 못했다. 시험 중 다른 창의 비밀번호 칸이 입력을 막고 있었다.
- 다른 창에 완전히 가려진 채 앱을 열면 창이 검거나 희게만 찍힐 때가 있다(세 번). 세 번째에 살펴보니 창은 100% 가려져 있었고, 사이드바와 버튼은 접근성 목록에 이미 있었다. WebKit이 가려진 창을 그리지 않은 것으로 본다. 창을 앞으로 가져와 바로 그려지는지는 확인하지 않았다.

## 35. 새 버전 알림 (2026-12-23)

다른 사람이 설치해 쓰면 고친 버전이 나온 것을 알 방법이 없어 넣었습니다. 저장소를 공개하기로 한 것은 사용자의 결정입니다.

- 하루에 한 번 `api.github.com`의 최신 릴리스 번호를 읽습니다. 지금 버전보다 높으면 위에 배너를 띄웁니다. 마지막으로 읽은 번호를 기억해, 그날 앱을 다시 켜도 묻지 않고 알립니다.
- 메뉴의 "새 버전 자동 확인"이나 환경 변수 `DAEDALUS_DISABLE_UPDATE_CHECK=1`로 끄면 요청이 하나도 나가지 않습니다. 직접 누른 "업데이트 확인"은 그대로 됩니다. Mac에서 Finder로 켠 앱은 셸의 환경 변수를 받지 않으므로 `launchctl setenv`로 둡니다.
- GitHub이 403이나 429로 답하면 답에 적힌 시각까지, 인터넷이 없으면 한 시간 동안 다시 묻지 않습니다.
- "받기"는 릴리스 페이지를 기본 브라우저로 엽니다. 주소는 Rust(`open_download_page`)에 고정해, 화면이 다른 주소를 열게 할 수 없습니다.
- CSP에는 그 주소 하나만 엽니다. 문서 내용은 보내지 않습니다. GitHub에는 IP 주소와 브라우저 정보가 보입니다.
- 인터넷이 없거나 응답이 이상하면 조용히 넘어갑니다. 메뉴의 "업데이트 확인"을 누르면 실패도 알립니다. GitHub은 같은 인터넷 주소에서 한 시간에 60번까지만 답합니다. 시험판(prerelease)은 최신 릴리스로 치지 않습니다.

| 방법 | 고르지 않은 이유 |
| --- | --- |
| 앱 안에서 내려받아 설치(Tauri updater) | 서명 열쇠를 만들고 잃어버리지 않게 보관해야 한다. 열쇠를 잃으면 이미 설치한 앱은 업데이트할 수 없다. 사용자가 늘면 다시 본다 |
| 비공개 저장소에서 확인 | 앱에 접속 토큰을 넣어야 하고, 넣으면 누구나 꺼낼 수 있다 |

새 버전을 낼 때는 `package.json`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`의 버전을 함께 올리고, 같은 번호의 태그(`v0.1.1`)로 릴리스를 만듭니다.

## 36. 화면 다듬기 (2026-12-23)

문서 9개가 든 폴더와 오류, 빈 문서, 좁은 창을 화면으로 찍어 불편한 곳부터 고쳤습니다. 평면도 배치(33절)는 그대로입니다.

| 불편한 점 | 바꾼 것 |
| --- | --- |
| 이어 할 문서의 빨간 테두리가 오류로 보인다 | 파란색으로 바꿨다. 빨강은 오류와 삭제에만 쓴다 |
| 화이트보드가 영어이고 내보내기 모양이 ERD와 다르다 | Excalidraw를 한국어로 띄우고, 내보내기를 ERD와 같은 메뉴로 맞췄다 |
| 관계선이 흐려 따라가기 어렵다 | 기본 색을 진하게 하고, 마우스를 올린 표의 선을 굵은 파란색으로 그린다. 선택이 아니라 마우스로 한 것은 내보낸 그림에 남지 않게 하기 위해서다 |
| DBML 오류 안내가 잘리고, 그림이 없으면 빈 화면뿐이다 | 안내를 짧게 하고 빈 화면에 할 일을 적는다. "그 줄로 가기"가 오류 줄로 옮긴다 |
| 새 ERD에서 무엇을 쓸지 모른다 | 편집기에 예시를 흐리게 보인다. 파일에는 저장되지 않는다 |
| 편집기 폭과 왼쪽 목록이 고정이다 | 경계를 끌거나 방향키로 옮긴다. 목록은 ⌘\(Ctrl+\)로 접는다. ⌘B는 draw.io의 굵게라 쓰지 않았다. 둘 다 이 기기에만 기억한다 |
| 한국어 Windows에서 DBML과 표가 거친 비트맵 글꼴로 나온다 | 고정폭 글꼴 목록에 Consolas를 넣었다 |

탭은 가운데 단추로도 닫히고, 고른 탭이 줄 밖에 있으면 보이는 곳으로 옮깁니다. 테이블이 한두 개일 때 처음 확대를 1.25배까지만 합니다.

### 36.1 함께 고친 멈춤

**⌃Tab(Ctrl+Tab)으로 탭을 옮기면 앱이 멈췄습니다.** 단축키는 등록된 함수를 `Set.forEach`로 부릅니다. App은 그릴 때마다 그 함수를 다시 등록하고, `selectTab`의 `flushSync`는 함수가 끝나기 전에 화면을 다시 그립니다. `forEach`는 도는 중에 추가된 것도 방문하므로 끝나지 않았습니다. 이제 사본을 돌고, 회귀 테스트와 Windows 설치 시험에 Ctrl+Tab을 넣었습니다.

어두운 화면은 [37절](#37-어두운-화면-2026-12-23)에서 했습니다.

## 37. 어두운 화면 (2026-12-23)

처음에는 컴퓨터의 밝기 설정을 따르고, 앱을 켠 채 설정을 바꿔도 바로 바뀝니다. 왼쪽 위 폴더 메뉴에서 "컴퓨터 설정대로, 밝게, 어둡게"를 고를 수 있습니다.

고른 값은 `theme.ts`가 `localStorage`에 두고 Tauri의 `setTheme`으로 창의 밝기를 바꿉니다. 그러면 웹 화면의 `prefers-color-scheme`이 따라 바뀌어 아래 표의 화면은 고치지 않아도 됩니다. 켤 때는 화면이 뜬 뒤에 바꾸므로, 컴퓨터 설정과 다르게 골랐으면 잠깐 다른 밝기가 보일 수 있습니다.

| 곳 | 방법 |
| --- | --- |
| 앱, ERD | `App.css`의 색 이름마다 `light-dark(밝은 색, 어두운 색)`을 쓴다. 쓰는 곳은 고치지 않았다 |
| DBML 편집기 | 문법 색도 같은 이름을 쓴다. 커서와 풍선 도움말은 CodeMirror의 `darkTheme`을 켠다 |
| 화이트보드 | Excalidraw의 `theme`에 설정을 넘긴다. Excalidraw가 도형 색을 뒤집어 보여 주며, 파일의 색은 그대로다 |
| draw.io | 주소의 `dark=auto`. 파일의 색은 그대로다 |

### 37.1 내보낸 그림은 늘 밝다

그림은 흰 문서에 붙이는 일이 많고, 보는 사람의 설정에 따라 같은 ERD가 다른 그림이 되면 안 됩니다.

- **ERD**: `html-to-image`는 화면에서 계산된 색을 복사합니다. 창 밖에 복사본을 만들어 `color-scheme: light`를 주고 그것을 그립니다. 화면을 잠깐 밝게 바꾸는 방법은 번쩍여서 쓰지 않았습니다.
- **화이트보드**: Excalidraw의 기본값이 밝은 그림입니다.
- **draw.io**: 내보내기 대화상자의 첫 선택을 밝게 둡니다. 사용자가 바꿀 수 있습니다.

**`vite.config.ts`의 `cssTarget`을 낮추면 안 됩니다.** 기본값에서는 빌드 도구가 `light-dark()`를 변수로 바꾸는데, 그러면 색이 문서 맨 위에서 정해져 복사본만 밝게 할 수 없습니다. 개발 서버에서는 드러나지 않습니다. 대신 Safari 17.5, Chromium 123보다 오래된 WebView에서는 색이 나오지 않습니다.

색 이름은 요소마다 SVG에 복사되므로 완성된 SVG에서 뺍니다. 작은 ERD에서 641KB가 459KB로 줄어(WebKit), PNG 한계에 더 늦게 닿습니다.

### 37.2 확인한 것

배포용 빌드를 Chromium과 Mac의 WebKit에서 돌렸습니다. 이전 버전, 밝은 화면, 어두운 화면에서 내보낸 ERD의 PNG가 바이트까지 같습니다. 화이트보드의 SVG도 같습니다(Chromium). 문서를 연 채 밝기를 바꿔도 문서를 저장하지 않습니다. 글자와 바탕의 대비는 어두운 화면에서 4.5 이상입니다. draw.io에서 실제로 내보낸 파일은 보지 않았습니다.

0.1.1을 Windows Server에 설치한 앱에서도 색이 맞고, Mac에 설치한 앱에서 평면도와 draw.io가 어둡게 나옵니다. 켜 둔 0.1.0은 다시 켰을 때 0.1.1이 나왔다고 알렸습니다.

## 38. 점검에서 찾은 것 고치기 (2026-12-23)

| 문제 | 고친 것 |
| --- | --- |
| 보드에 `.excalidraw` 파일을 끌어 놓으면 지금 보드가 말없이 바뀌고 저장된다 | 놓은 자리에 더한다. Excalidraw에는 이 설정이 없어, Shift를 누르고 놓은 것처럼 넘긴다 |
| "다른 폴더 열기"를 취소하면 열린 탭이 모두 닫힌다 | 취소하면 되돌린다. 고르기 전에 닫는 순서는 그대로다. 열린 문서가 새 폴더의 같은 경로에 저장되는 일을 막기 때문이다 |
| 이름을 바꾸다 다른 곳을 누르면 입력이 버려진다 | 적용한다. 다른 앱으로 옮긴 것이면 입력 칸을 그대로 둔다. 이름이 바뀌면 편집기를 새로 띄우므로, 편집기를 누른 첫 클릭은 이름을 적용하는 데만 쓴다 |
| 창에서 글을 누르면 Esc가 듣지 않고, Tab이 창 뒤로 나간다 | 창 세 곳을 브라우저의 모달 `<dialog>`로 바꿨다(`Modal.tsx`) |
| 눈에 보이지 않는 요소 하나 때문에 보드가 열리지 않는다 | 점이 모자란 선은 너비·높이로 채워서 열고, 저장된 선택 영역과 id가 없는 요소도 막지 않는다. 정말 잃는 요소가 있으면 종류를 알리고, 원본을 둔 채 그 요소를 뺀 사본을 열 수 있다 |
| UTF-16과 CP949로 저장한 SQL을 가져오지 못한다 | 웹 화면의 `TextDecoder`로 읽는다. 브라우저에 CP949 표가 있어 의존성을 더하지 않았다 |
| 앱을 다시 켜면 열린 탭이 사라진다 | 작업 폴더마다 이 기기에 기억한다. 사라진 문서는 빼고, 보지 않은 탭은 누를 때 연다 |

## 39. 업데이트 알림과 의견 보내기 (2026-12-23)

Windows에서 업데이트 알림이 뜨지 않는다는 말을 듣고 찾은 것입니다.

| 문제 | 고친 것 |
| --- | --- |
| 켤 때 한 번만 확인해, 켜 둔 사이에 나온 버전을 알리지 않는다 | 한 시간마다 다시 확인한다. "나중에"를 누른 버전은 앱을 다시 켤 때까지 띄우지 않는다 |
| 작업 폴더를 고르기 전 첫 화면에는 알림이 없다 | 첫 화면에도 띄운다 |
| 확인하지 못해도 알 방법이 없다 | 폴더 메뉴의 "업데이트 확인"이 지금 버전과 결과를 알린다 |

의견은 GitHub Issues로 받습니다(사용자 결정). 폴더 메뉴의 "의견 보내기"가 `.github/ISSUE_TEMPLATE/feedback.yml` 양식을 기본 브라우저로 엽니다. 앱은 버전과 운영체제만 채우고, 보내는 일은 사람이 브라우저에서 합니다. 저장소가 공개라 양식 맨 위에 그 사실을 적었습니다.

## 40. MCP를 앱에 함께 넣기 (2026-12-23)

앱을 설치한 사람이 이 저장소를 받지 않아도 MCP를 쓸 수 있게 합니다.

- `pnpm build`가 `mcp/server.mjs`와 의존성을 `dist-mcp/daedalus-mcp.mjs` 하나로 묶고(`vite.mcp.config.ts`), 앱의 리소스 `mcp/`로 들어갑니다. 앱을 업데이트하면 서버도 바뀌고 경로는 그대로라 다시 연결하지 않아도 됩니다.
- 폴더 메뉴의 "코딩 에이전트 연결"이 설치된 경로를 넣은 연결 명령을 보여 줍니다.

| 고르지 않은 것 | 이유 |
| --- | --- |
| 설치할 때 에이전트에 저절로 연결 | 다른 프로그램의 설정을 말없이 바꾼다. 어느 에이전트를 쓰는지도 알 수 없다 |
| Node까지 넣은 실행 파일 | 설치 파일이 수십 MB 커진다. Node가 없는 사람이 쓰게 되면 다시 본다 |

## 41. 운영 수준 보강 (2026-12-24)

0.1.6에서 "혼자 쓰는 시제품"과 "남에게 맡길 수 있는 앱"의 차이를 메웠습니다. 전체 코드를 따로 감사해 나온 문제도 함께 고쳤습니다.

### 41.1 고친 결함

"재현"은 고치기 전 버전과 새 버전에 같은 조작을 해 비교했다는 뜻입니다(브라우저에서 앱 화면만 띄움).

| 문제 | 원인 | 고친 것 | 확인 |
| --- | --- | --- | --- |
| 보드 파일 하나가 앱 전체를 빈 화면으로 만들고, 다시 켜도 되풀이된다 | 다른 도구가 `getAppState()`를 통째로 적으면 `collaborators`가 `{}`가 되고 Excalidraw가 그리다 멈춘다 | 파일의 `appState`에서 저장 대상 다섯 가지만 읽는다(`savedState`) | 재현 |
| 문서 하나를 그리다 난 오류가 앱을 빈 화면으로 만든다 | React는 잡지 않은 오류가 나면 화면 전체를 내린다 | 문서마다 오류 경계를 둔다. 다른 탭은 그대로 쓰고, 그 문서는 다시 열 수 있다 | 화면 시험 |
| INSERT가 든 SQL 덤프를 가져오면 앱이 몇 분 멈춘다. MySQL은 21KB에 CPU 7초가 걸렸다 | `@dbml/core`의 동기 변환을 메인 스레드에서 했다 | 가져오기, 내보내기, 마이그레이션을 Worker 하나로 옮겼다(`sqlClient.ts`). 취소하면 Worker를 끝낸다 | 재현 |
| 화면이 멈추면 X를 눌러도 창이 닫히지 않는다 | 닫기를 화면의 처리기가 맡는데, 강제 종료는 메뉴의 "종료"에만 있었다 | X에도 같은 5초 대기를 건다 | Mac 시험 앱 |
| Git 브랜치를 바꾸고 돌아오면 새 브랜치의 위치 파일에 옛 테이블이 들어간다 | 텍스트와 위치 파일을 따로 다시 읽어, 그 사이 옛 모델로 자리를 정했다 | 한 탭의 파일을 함께 반영하고, 지금 텍스트를 읽은 모델로만 자리를 정한다. 저장하지 못한 내용이 있어 충돌로 멈춘 문서는 예외다. 이때는 내가 쓴 표를 그려야 하므로 새 위치 파일에 그 표의 자리가 더해질 수 있다 | 재현 |
| ERD와 위치 파일을 밖에서 함께 지우면 위치 파일이 되살아난다 | 위와 같다 | 위와 같다 | 재현 |
| CRLF로 된 `.dbml`은 한 글자만 고쳐도 모든 줄이 바뀐다 | CodeMirror가 줄바꿈 종류를 버린다 | 파일이 쓰던 줄바꿈으로 저장한다 | 재현 |
| Windows의 Git 저장소에서 스키마가 같아도 마이그레이션에 주석 변경이 나온다 | 작업 파일은 CRLF, 커밋은 LF다 | 줄바꿈을 맞춘 뒤 비교한다 | 테스트 |
| 충돌 배너의 "디스크 내용 불러오기"가 확인 없이 내 내용을 지운다 | 되돌릴 수 없는데 묻지 않았다 | "내 내용을 버릴까요?"를 먼저 묻는다 | 화면 시험 |

SQL 변환을 빠르게 하지는 않았습니다. INSERT를 정규식으로 빼면 문자열 안의 `;`에서 잘못 끊을 수 있어, 멈추지 않고 취소할 수 있게만 했습니다.

### 41.2 더한 것

- **오류 기록**: 잡지 못한 오류와 저장 실패를 이 컴퓨터의 파일에만 남깁니다. 밖으로 보내지 않습니다. 폴더 메뉴의 "오류 기록 열기"로 봅니다. 오류 문구에 문서 이름이나 내용 일부가 들어갈 수 있으므로 의견을 보낼 때 확인합니다. 1MB가 넘으면 `daedalus.old.log`로 옮기고 새로 씁니다.
  - Windows: `%LOCALAPPDATA%\com.daedalus.desktop\logs\daedalus.log`
  - Mac: `~/Library/Logs/com.daedalus.desktop/daedalus.log`
- **한 번만 켜기(Windows)**: 두 번 켜면 이미 켜진 창을 보여 줍니다. 두 앱이 같은 복구본과 탭 기록을 고치지 않게 합니다. Mac은 운영체제가 막습니다.
- **Ctrl+Q(Windows)**: 메뉴 단축키는 편집기에 초점이 있으면 듣지 않을 수 있어(코드로만 판단) 화면도 듣습니다.
- **라이선스 고지**: `pnpm build`가 앱에 든 오픈소스의 고지를 모아 설치 파일에 넣습니다. 폴더 메뉴의 "오픈소스 라이선스"로 봅니다.
- **의존성**: `pnpm audit --prod`가 알리는 문제가 없습니다. CI가 확인합니다.
- **Windows CI**: 지난 릴리스 위에 설치, 설치된 버전, 두 번 켜기, 멈춘 화면 닫기를 더했습니다.

### 41.3 하지 않은 것

| 하지 않은 것 | 이유 |
| --- | --- |
| 코드 서명 | 유료 인증서가 필요하다. 없으면 Windows가 설치할 때 "알 수 없는 게시자"를 보여 준다 |
| 자동 업데이트 | 서명 키를 만들고 지켜야 한다. 지금은 새 버전을 알리고 받는 페이지를 연다(35절) |
| 저장소 라이선스 | 소유자가 정할 일이다. 없으면 다른 사람이 코드를 쓸 수 없다 |
| 밖에서 지운 문서 알림 | 19절에서 빈 편집기로 두기로 했다. 에이전트가 파일을 지우는 일이 늘면 배너를 다시 검토한다 |

## 42. 이전 버전 (2026-12-25)

처음에는 버전 히스토리를 Git으로 대신한다고 정했습니다(2절). 그런데 Git만으로는 아래처럼 내용을 잃는 것을 막지 못합니다.

1. ERD에서 전체를 골라 지운다. 0.5초 뒤 자동 저장이 빈 파일을 쓴다.
2. 탭을 닫는다. 편집기의 실행 취소 기록이 사라진다.
3. 다시 열면 빈 문서다. 앱은 커밋을 만들지 않고, 작업 폴더가 Git 저장소가 아닐 수도 있어 돌아갈 곳이 없다.

그래서 저장이 덮어쓰기 전 내용을 앱 데이터 폴더에 남기고, 문서 메뉴의 "이전 버전"에서 되돌리거나 사본으로 엽니다.

### 42.1 정한 것

| 정한 것 | 이유 |
| --- | --- |
| 작업 폴더가 아니라 앱 데이터 폴더의 `history/<문서의 절대 경로>/<시각>/`에 둔다 | 작업 폴더에 두면 Git과 다른 도구에 보인다. Obsidian의 [File recovery](https://obsidian.md/help/plugins/file-recovery)도 볼트 밖에 둔다 |
| ERD는 텍스트와 위치 파일을 한 벌로 남긴다 | 따로 되돌리면 표의 자리가 맞지 않는다 |
| 계속 고치는 동안에는 1분에 하나, 20초 넘게 그대로 있던 내용은 언제나 남긴다 | 1분 간격만 두면 "붙여 넣고 30초 뒤 모두 지우기"에서 붙여 넣은 내용이 남지 않는다 |
| 다른 프로그램이 쓴 내용을 "내 내용으로 덮어쓰기"로 덮을 때는 언제나 남기고, 남기지 못하면 덮지 않는다 | 편집기에 연 적이 없어 실행 취소로도 돌아갈 수 없다 |
| 한 시간까지는 모두, 하루까지는 한 시간에 하나, 30일까지는 하루에 하나 둔다. 시간과 날마다 **가장 새것**을 남긴다. 문서 하나에 100MB를 넘기지 않는다 | 오래된 것은 정확한 순간보다 그날의 상태가 필요하다. Obsidian은 7일, [JetBrains](https://www.jetbrains.com/help/idea/local-history.html)는 일한 날 5일이다. 처음에는 가장 오래된 것을 남겼는데, 금요일 저녁에 지우고 껐다면 월요일에는 그날 아침 내용만 남았다 |
| 4분의 1 넘게 줄기 직전의 내용은 간격과 관계없이 남기고, 30일 동안 솎아 내지 않는다. 목록에 "크게 줄기 전"으로 보인다 | 지운 뒤에도 계속 고치면 그 시간의 가장 새것은 지운 뒤의 내용이다. Emacs도 [크게 줄면 자동 저장을 멈춘다](https://www.gnu.org/software/emacs/manual/html_node/emacs/Auto-Save-Files.html). 기준값 4분의 1은 이 앱이 정했다. 한 번에 지운 것과 조금씩 지운 것을 모두 본다 |
| 100MB를 넘으면 가장 새것, 크게 줄기 전의 것, 나머지 새것 순서로 남긴다 | 되돌리려고 찾을 가능성이 큰 순서다 |
| 되돌리기 전 내용도 버전으로 남기고, 되돌릴지 다시 묻지 않는다 | 되돌린 것을 다시 되돌릴 수 있다 |
| 버전을 남기지 못해도 자동 저장은 하고, 이유를 문서 위에 알린다. 되돌리기는 지금 내용을 남기지 못하면 하지 않는다 | 저장이 막히면 더 많이 잃는다. 조용히 실패하면 되돌리려 할 때에야 버전이 없는 것을 안다. 되돌리기는 급하지 않다 |
| 되돌리기는 텍스트와 위치 파일이 모두 성공하거나 둘 다 그대로다 | 텍스트만 돌아오면 표의 자리가 맞지 않는다 |
| 되돌리기 전에 지금 내용과 비교해 볼 수 있다 | 시각만 보고는 어느 것인지 알 수 없다 |
| 문서 하나, 또는 모든 작업 폴더의 이전 버전을 앱에서 지울 수 있다 | 문서에서 비밀을 지웠는데 이전 버전에 남아 있으면 지울 길이 필요하다 |
| 코딩 에이전트의 `save_document`도 같은 자리에 남긴다 | 에이전트가 고친 것도 앱에서 되돌린다 |

### 42.2 알아 둘 것

- 앱 밖에서(Finder, 탐색기, Git) 이름을 바꾸거나 옮긴 문서의 버전은 옛 경로에 남습니다. 앱에서 옮기면 함께 옮깁니다.
- 지운 문서의 내용도 30일까지 남습니다. 같은 이름의 문서를 다시 만들면 그 버전이 보입니다.
- 앱이 열어 보지 않은 문서를 다른 편집기로 고친 것은 남기지 않습니다. 앱에 보이던 내용은 남깁니다([43.2](#432-저장과-앱-밖에서-바뀐-내용)).
- 폴더는 이 컴퓨터의 사용자만 읽을 수 있습니다(Mac 0700, Windows는 사용자 폴더의 권한).
- 상한은 문서마다 100MB입니다. 모든 문서를 합친 상한은 없고, 30일이 지나면 저절로 줄어듭니다.
- 하루의 경계는 UTC라 한국에서는 오전 9시입니다. 남는 개수에는 영향이 없습니다.
- 크게 줄었는지는 파일 크기로만 봅니다. 그림이 대부분인 보드에서 도형만 모두 지운 것은 놓칩니다.

### 42.3 확인한 것

- 고치기 전 버전에서 위의 세 단계로 내용을 잃는 것을 재현했습니다. 새 버전은 탭을 닫은 뒤에도 되돌리고, 위치 파일도 함께 돌아오며, 되돌린 뒤 자동 저장이 이어집니다(브라우저에서 화면만 띄운 시험).
- 보관 규칙, 솎아 내기, 옮기기, 되돌리기 실패는 Rust 테스트가, 에이전트의 저장은 `mcp/server.test.mjs`가 봅니다.
- 처음 규칙으로는 10분마다 고치다 지운 날의 지우기 직전 내용이 사흘 뒤에 남지 않는 것을 시험으로 재현한 뒤 규칙을 바꿨습니다.

## 43. 기업이 믿고 쓰기 위한 보강 (2026-12-25~)

공개 기준과 같은 분야 제품을 조사해 [docs/enterprise-readiness.md](docs/enterprise-readiness.md)에 기준, 상태, 증거를 적습니다. 이 절에는 고치면서 정한 것과 이유만 남깁니다.

### 43.1 SQL에 섞이는 문과 PostgreSQL 타입

**문제.** 컬럼 타입과 백틱 식은 만드는 SQL에 그대로 들어갔습니다. 남에게 받은 문서에 `` `1); DROP TABLE victim; --` `` 같은 기본값이 있으면 네 방언의 전체 내보내기와 마이그레이션 모두에서 `DROP`이 살아 있는 문으로 나왔습니다. 사용자가 SQL을 다 읽고 실행한다고 볼 수 없습니다.

| 정한 것 | 이유 |
| --- | --- |
| 조각이 제자리를 벗어나면 SQL을 만들지 않고 어디의 무엇인지 알린다(`migrate/fragments.ts`) | 감싸거나 지워서 고치면 사용자가 적은 뜻이 바뀐다 |
| 막는 것: 따옴표 밖의 `;`·`--`·`/*`·`\`, 짝이 맞지 않는 괄호, 닫히지 않은 따옴표. MySQL은 `#`, PostgreSQL·MySQL은 이름 밖의 `$`(달러 인용), Oracle은 `q'…'` | 문을 끝내거나, 주석을 열거나, 명령이 된다. `mysql`과 `psql`은 줄 중간의 `\!`도 실행한다. PostgreSQL 15까지는 `1e5$$…$$`처럼 숫자 바로 뒤에서도 달러 인용이 열린다 |
| MySQL과 SQL Server는 따옴표 밖의 줄바꿈을 빈칸으로 바꾼다 | `sqlcmd`는 줄 첫머리의 `GO`·`:r`·`!!`를, `mysql -G`는 `clear`·`go`·`system`을 문 중간에서도 읽는다. MariaDB 10.5에서 `clear`와 `go`로 다른 테이블이 지워지는 것을 확인했다. 명령 이름을 나열해 막으면 빠진 이름이 남고, `source`라는 컬럼으로 시작하는 줄까지 막힌다. PostgreSQL은 줄을 바꿔 적은 두 문자열만 하나로 이으므로 바꾸지 않는다 |
| 타입에는 괄호 밖 쉼표도, SQL Server에서는 문을 시작하는 낱말도 막는다 | 타입은 괄호로 감싸지 않는다. T-SQL은 `;` 없이 문이 이어진다 |
| 역슬래시가 문자열 끝을 감추는지는 정하지 않고 막는다(MySQL, PostgreSQL `E'…'`와 그 뒤의 문자열) | `sql_mode`에 따라 문자열이 거기서 닫히기도 하고 이어지기도 한다. PostgreSQL은 줄을 바꿔 이어 쓴 문자열도 앞의 `E` 규칙으로 읽는다 |
| 문서 어디든 NUL 문자가 있으면 만들지 않는다 | `psql`이 NUL에서 줄을 잘라 닫는 따옴표가 사라진다. 노트에 `\0`을 적은 문서로 만든 SQL이 PostgreSQL 16에서 다른 테이블을 지우는 것을 확인했다 |
| 마이그레이션은 지금 문서만 본다 | 기준 문서의 식은 SQL에 쓰지 않는다. 옛 커밋에 그런 식이 있다고 비교를 막으면 안 된다 |

**같이 찾은 것.** PostgreSQL에서 `VARCHAR(255)`처럼 대문자로 적은 타입이 `"VARCHAR(255)"`라는 이름으로 나와 실행되지 않았습니다. DDL을 가져오면 대문자가 그대로 남으므로 가져와서 다시 내보내기만 해도 깨집니다. 마이그레이션은 `"user-status"` 같은 enum 이름을 감싸지 않았고, `extensions.vector(3)`의 스키마를 두 번 썼습니다. 내보내기는 `@dbml/core`의 규칙을, 마이그레이션은 그것을 베낀 규칙을 따로 갖고 있어 생긴 차이입니다. 이제 `pgType` 하나를 함께 씁니다. `int8` 자동 증가가 4바이트 `SERIAL`이 되던 것도 `BIGINT`로 고쳤습니다.

**확인.** PostgreSQL 16에서 고정 쌍 35개의 왕복이 모두 같고, 별칭·확장·시각 타입 22개를 담은 문서가 실행됩니다. MySQL·SQL Server·Oracle은 단위 테스트로만 봤습니다.

### 43.2 저장과 앱 밖에서 바뀐 내용

**문제.** 저장이 어긋났을 때 사용자의 글이 사라지거나, 사라질 쪽을 고르게 하는 자리가 여럿 있었습니다. 모두 감사에서 재현했습니다.

- 앱 밖에서 문서가 바뀌면 보이던 내용이 말없이 사라졌습니다. 에이전트가 테이블 300개를 1개로 줄여도 앱에서 돌아갈 길이 없었습니다.
- 충돌하면 고를 것이 "디스크 내용"과 "내 내용"뿐이라, 어느 쪽을 골라도 다른 쪽이 사라졌습니다.
- 저장에 실패하면 단추가 "내 변경 버리고 디스크 내용 불러오기" 하나였습니다. 원인을 없애고 돌아와도 다시 저장하지 않았습니다.
- 네트워크 드라이브가 끊기면 저장이 오류 없이 멈춥니다. 화면에는 아무 표시가 없고, 복구본도 남지 않고, 앱을 끌 수도 없었습니다.
- 쉬지 않고 입력하면 0.5초 대기가 계속 밀려 저장이 한 번도 일어나지 않았습니다.

| 정한 것 | 이유 |
| --- | --- |
| 말없이 다시 읽기 전에 보이던 내용을 이전 버전에 남긴다. 남기지 못하면 다시 읽지 않고 충돌로 알린다 | 고친 것이 없어도 앱에 보이던 내용이 유일한 사본일 수 있다. 디스크에는 이미 다른 글이 있어 저장할 때처럼 읽어서 남길 수 없다 |
| 수정 시각만 바뀌었으면 다시 읽지 않는다 | `touch`나 `git stash` 뒤 `pop`에도 편집기를 새로 만들면 실행 취소 기록이 사라진다 |
| 충돌에서는 비교, 사본으로 저장, 디스크 내용, 내 내용 가운데 고른다. 덮는 쪽은 언제나 이전 버전에 남는다 | 비교하지 않고는 고를 수 없고, 사본으로 저장하면 둘 다 남는다 |
| 사본은 문서, 위치 파일 순서로 쓰고, 문서를 쓰지 못하면 원래 탭을 그대로 둔다. 원래 탭을 디스크 내용으로 바꾸기 전에 보이던 글과 위치를 이전 버전에도 남긴다 | 사본을 쓰지 못했는데 원래 탭을 바꾸면 그 글이 사라진다. 위치 파일만 쓰지 못한 때도 옛 배치를 되찾을 수 있다 |
| 앱 밖에서 지워진 문서는 내용을 그대로 두고 "닫기"와 "되살리기"를 보인다 | 빈 편집기로 바뀌면 지워진 것인지 앱의 잘못인지 알 수 없다 |
| 저장에 실패하면 이유와 할 일을 알리고 30초마다, 창으로 돌아올 때 다시 시도한다 | 공간을 비우고 돌아왔을 때 사용자가 할 일이 없어야 한다 |
| 저장이 5초 넘게 끝나지 않으면 알리고 복구본을 남긴다. 실패로 다루지 않고 계속 기다린다 | 늦게 성공한 저장과 새 저장이 서로 충돌한다 |
| 저장하지 못한 채 끄려 하면 문서 이름을 보이고 "저장하지 않고 끄기"를 묻는다 | 예전에는 끌 수 없었다. 강제로 끄게 만드는 것보다 묻는 편이 낫다 |
| 0.5초 쉬면 저장하고, 쉬지 않아도 0.8초마다 저장한다. 내용을 만드는 데 오래 걸리는 큰 보드는 그만큼 늦춘다 | 갑자기 꺼져도 잃는 입력을 1초 안으로 둔다. 1초는 이 앱이 정한 값이다 |

**남은 것.** draw.io 그림은 비교 창에서 그리지 못해 사본을 열어 나란히 봅니다. draw.io에서 글자를 고치는 중에는 편집을 끝낼 때까지 내용이 앱으로 오지 않아, 그동안의 글자는 저장되지 않습니다.

**확인.** 화면만 띄운 브라우저 시험 9가지(충돌, 비교, 사본, 덮어쓰기, 저장 실패, 끝나지 않는 저장, 앱 밖에서 지움, 이전 버전 실패, 끄기)와 `useDocument.test.ts`가 봅니다. 실제 앱과 Windows에서는 아직 확인하지 않았습니다.

### 43.3 draw.io를 다른 출처에 떼어 놓기

**문제.** draw.io를 앱과 같은 출처의 iframe으로 띄워, 그 안에서 스크립트가 한 번이라도 돌면 문서 읽기, 저장, 휴지통 같은 앱의 명령을 모두 부를 수 있었습니다. 라벨의 HTML은 DOMPurify가 거르지만, 거르기 하나에 작업 폴더 전체를 맡긴 셈입니다. 같은 구조의 다른 앱이 이렇게 뚫린 적이 있습니다.

| 정한 것 | 이유 |
| --- | --- |
| `drawio` 프로토콜로 앱과 다른 출처에서 띄운다. macOS는 `drawio://localhost`, Windows는 `http://drawio.sandbox.localhost`다 | 출처가 다르면 브라우저가 앱의 `window`와 명령을 막는다. `sandbox`에 `allow-scripts allow-same-origin`을 함께 주는 것은 같은 출처에서 격리가 아니다 |
| 프로토콜은 `/drawio/` 아래만, HTML은 첫 화면 하나만 준다. 앱의 출처로는 `/drawio/`를 열지 않는다 | 앱의 화면을 그 출처에서 띄우거나 draw.io를 앱의 출처에서 띄우면 격리가 풀린다 |
| 앱이 하던 고치기는 `frame.ts`를 draw.io의 첫 스크립트로 끼워 안에서 한다. 앱과는 정해진 메시지로만 이야기한다 | 바깥에서는 만질 수 없다 |
| draw.io의 설정과 스크래치 패드는 앱이 대신 보관한다. 이름이 `.drawio-`로 시작하는 설정과 스크래치 패드만 받는다 | 다른 출처의 iframe은 저장소를 쓰지 못한다. 앱의 기록(열린 탭)은 draw.io가 읽거나 고칠 수 없다. 자리를 그대로 써서 0.1.6에서 쓰던 것이 이어진다 |

`isolation.test.ts`가 두 출처의 CSP와 주소를 봅니다. Mac의 실제 앱에서 격리, 자동 저장, 닫을 때 저장, 저장 실패 배너, 어두운 화면을 확인했습니다. Windows는 확인하지 않았습니다.

### 43.4 마이그레이션이 중간에 멈추던 것

만든 SQL이 DB에서 멈추면 앞의 문만 적용된 채 남습니다. MySQL과 Oracle은 DDL을 되돌리지 못합니다. 그래서 무엇을 실행하고 무엇을 주석으로 둘지를 `sql/plan.ts` 한곳에서 정합니다.

- 지우기를 주석으로 두었을 때 다른 실행문을 막는 제약은 먼저 지우고 경고에 적습니다. 테이블과 데이터는 남습니다. 거꾸로, 주석으로 둔 문을 먼저 실행해야 하는 문은 같은 번호의 주석으로 둡니다.
- MySQL의 자동 증가 컬럼은 키 없이 남는 순간을 거부하므로(1075), 컬럼과 키를 한 `ALTER`로 묶습니다.
- 오류 없이 값을 깎는 타입 바꾸기(시각을 날짜로, 소수를 정수로, `nvarchar`를 `varchar`로)는 데이터를 잃는 문으로 보고 주석으로 냅니다. 넘치는 값에서 멈추는 짝은 실행문으로 둡니다.
- PostgreSQL에서 자동 증가를 더할 때 번호를 있는 값 다음으로 맞춥니다. 그러지 않으면 다음 `INSERT`가 기본키와 겹칩니다.

PostgreSQL 16과 MariaDB 10.5에서 고정 쌍을 실제로 실행해 결과를 견주었습니다. MySQL 8.4, SQL Server, Oracle에서는 실행하지 못했고 공식 문서의 규칙을 따랐습니다. 남은 것: SQL Server의 `N'…'` 문자열, `CREATE SCHEMA`, `bit` 기본값 `true`·`false`.

### 43.5 SQL 가져오기가 말없이 버리던 것

`@dbml/core`는 모르는 절을 건너뛰고, `INSERT` 값의 부호까지 버렸습니다. 가져온 문서가 원본과 다른데 알 길이 없었습니다. 이제 값, 기본값, CHECK, 인덱스, 자동 증가는 원문에서 다시 읽어 모델을 고칩니다(`sqlImport.ts`). DBML에 담을 수 없는 것(뷰, 트리거, 권한, 생성 컬럼의 식 등)은 이름을 모아 문서 첫머리에 주석으로 적습니다. 숫자는 JavaScript의 정밀도를 넘어도 원문 그대로 읽습니다(`exactDbml.ts`).

부분 테이블(`TablePartial`)을 지나치게 펼치는 문서는 몇 줄로 화면을 멈출 수 있어, 펼친 컬럼과 관계의 수에 상한을 두었습니다.

### 43.6 큰 ERD와 키보드

| 정한 것 | 이유 |
| --- | --- |
| 자동 정렬을 Worker에서 계산한다 | 관계가 얽히면 테이블 200개에 1.3~3.0초, 700개에 13.2초가 걸렸고 그동안 입력과 저장이 멈췄다 |
| 배치를 여러 단계 되돌리고 다시 한다. 편집기 밖에서 누른 ⌘Z는 그림에만 듣는다 | 한 번만 되돌릴 수 있었고, 그림을 되돌리려다 보이지 않는 글이 바뀌었다 |
| 테이블 찾기(⌘F)와 옮기기·크기 단추를 둔다 | 끌기로만 할 수 있는 일이 남으면 WCAG 2.2의 2.5.7을 지키지 못한다 |
| 찾느라 움직인 화면은 위치 파일에 저장하지 않는다 | 찾기만 했는데 파일이 바뀌면 Git에 변경이 생긴다 |

### 43.7 앱의 틀

| 정한 것 | 이유 |
| --- | --- |
| 오류 알림은 사용자가 닫거나 문제가 풀릴 때까지 남긴다. 저장이 멈춘 문서는 탭에 "저장 안 됨"을 붙인다 | 8초 뒤 사라져, 보지 못한 저장 실패가 있었다. 가려진 탭의 실패는 아예 보이지 않았다 |
| 문서를 연 뒤 15초 동안 표시를 남긴다. 다음에 켤 때 표시가 있으면 그 문서만 열지 않고 이름을 알린다(`opening.ts`) | 문서 하나가 화면을 멈추게 하면, 억지로 끄고 다시 켜도 같은 탭을 되살려 또 멈췄다. 멈춘 화면에서는 타이머도 돌지 않아 표시가 남는다. 15초 뒤에 멈추는 문서는 한 번 더 멈춘 뒤에 걸린다 |
| 작업 폴더를 찾지 못하면 이유와 "다시 확인"을 보인다. 읽다 실패하면 전에 읽은 목록을 두고 "다시 읽기"를 보인다. 권한이 없어 뺀 폴더는 이름을 알린다 | 빈 목록으로 보이면 문서가 지워진 줄 안다 |
| 쓸 수 없는 파일은 열 때 읽기 전용이라고 알린다 | 고친 뒤에야 저장하지 못한다고 하면 늦다 |
| 화면 확대는 앱이 정한 여덟 단계로 하고 기억한다 | 웹뷰의 확대 단축키는 배율을 기억하지 않는다. 창은 640×420보다 작아지지 않는다 |
| 창, 메뉴, 탭을 닫거나 문서를 지우면 초점을 연 단추나 다음 항목으로 옮긴다 | 초점이 화면 맨 앞으로 돌아가면 키보드로 쓰는 사람은 자리를 잃는다 |
| 탭은 `role="tab"` 대신 `nav`와 `aria-current`로 나타낸다 | 닫기 단추가 섞인 줄은 WAI-ARIA의 탭 모양(방향키로 오가기)과 맞지 않는다 |
| "진단 정보"는 버전, 화면 크기, 설정, 문서 수만 담고 복사하기 전에 보여 준다 | 저장소가 공개라 이름이나 경로가 섞이면 안 된다 |
| SQL 가져오기의 오류 문구는 오류 기록에 적지 않는다 | 문구에 사용자의 SQL이 들어 있다 |

`src/app`의 단위 테스트와 화면만 띄운 브라우저 시험이 봅니다.

**남은 것.** 폴더 고르기를 취소하면 ERD의 배치 되돌리기 기록이 사라집니다. 탭을 다시 만들지 않게 하려면 저장과 닫기의 순서를 바꿔야 해서 이번에는 두었습니다.

### 43.8 앱과 MCP가 함께 쓰는 파일

| 정한 것 | 이유 |
| --- | --- |
| 바꿔 넣기 직전에 문서 옆에 `.~이름.lock`을 만들고, "그대로인지 확인하고 rename하기"가 끝나면 지운다. 앱(`ReplaceLock`)과 MCP(`lockReplace`)가 같은 이름을 쓴다 | 확인과 rename 사이에 다른 쪽이 저장하면 둘 다 "저장됨"으로 답하고 한쪽이 사라진다. 두 프로세스를 함께 돌려 재현했다. 저장 전체가 아니라 이 구간만 묶어 느린 디스크에서도 서로 기다리지 않는다 |
| 잠금이 2초 넘게 있으면 치우고 이어 간다. 만들지 못하면 잠금 없이 저장한다 | 죽은 프로세스 때문에 저장이 막히면 더 많이 잃는다 |
| 임시 파일은 `.~이름.<pid>.tmp`다. 하루 지난 것은 앱이 목록을 읽을 때 지운다 | OneDrive와 Dropbox가 올리지 않는 모양이다. 문서 이름이 든 우리 모양만 지운다 |
| Windows의 이전 버전과 복구본은 `%LOCALAPPDATA%`에 둔다. 0.1.6까지 `%APPDATA%`에 두던 것은 켤 때 옮긴다 | 로밍 폴더에 두면 문서의 사본이 회사 서버나 다른 PC로 복사될 수 있다 |
| 온라인에만 있는 파일은 평면도에서 미리 보지 않는다 | 읽으면 내려받는다 |

`index.html`에는 `<style>`을 적지 않습니다. 오래된 웹뷰 안내를 그렇게 넣었다가, 설치본에서만 편집기의 스타일이 막혔습니다([10.1절](#101-drawio)의 nonce 문제). 실제 앱을 띄워 CSP 위반을 세다가 찾았고, 지금은 `isolation.test.ts`가 봅니다.
