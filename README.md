# Daedalus

인터넷 없이 내 Mac에서 쓰는 1인용 앱입니다. DBML로 ERD를 그리고, Excalidraw 화이트보드와 draw.io 그림을 편집합니다. 모든 내용은 고른 작업 폴더에 일반 파일로 저장합니다. 설계와 결과는 [DESIGN.md](DESIGN.md)에 있습니다.

```bash
pnpm install                                   # 처음 한 번
pnpm tauri dev                                 # 개발 실행
pnpm test                                      # 프런트엔드 테스트
cargo test --manifest-path src-tauri/Cargo.toml # Rust 테스트
pnpm tauri build --bundles app                 # 배포 빌드
```

첫 실행이나 빌드 때 draw.io 편집기를 받으므로 그때만 네트워크가 필요합니다.
설치는 앱을 끈 뒤 `src-tauri/target/release/bundle/macos/Daedalus.app`을 `/Applications`로 복사합니다.
