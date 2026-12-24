fn main() {
    // 화면을 빌드하기 전에도 cargo test가 되게 한다. 배포 빌드는 pnpm build가 먼저 채운다
    for dir in ["../dist", "../dist-mcp", "../dist-licenses"] {
        std::fs::create_dir_all(dir).expect("빌드 결과 폴더를 만들지 못했습니다");
    }
    tauri_build::build()
}
