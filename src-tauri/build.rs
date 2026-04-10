fn main() {
    println!("cargo:rerun-if-changed=../skills");
    println!("cargo:rerun-if-changed=../src/shared/ai-builtins/shape-library-packs.json");
    tauri_build::build()
}
