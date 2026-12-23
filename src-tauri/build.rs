fn main() {
    // tauri.conf.json의 resources 폴더가 없으면 빌드가 멈춘다. 내용은 pnpm build가 채운다
    std::fs::create_dir_all("../dist-mcp").expect("dist-mcp 폴더를 만들지 못했습니다");
    tauri_build::build()
}
