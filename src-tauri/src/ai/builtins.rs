use std::sync::OnceLock;

use super::capability::{BuiltinShapeLibraryPackFile, ShapeLibraryPack};

const BUILTIN_PACKS_JSON: &str =
    include_str!("../../../src/shared/ai-builtins/shape-library-packs.json");

pub fn builtin_shape_library_packs() -> Result<&'static [ShapeLibraryPack], String> {
    static BUILTIN_PACKS: OnceLock<Result<Vec<ShapeLibraryPack>, String>> = OnceLock::new();
    BUILTIN_PACKS
        .get_or_init(|| {
            serde_json::from_str::<BuiltinShapeLibraryPackFile>(BUILTIN_PACKS_JSON)
                .map(|file| file.packs)
                .map_err(|error| format!("Failed to parse builtin shape library packs: {error}"))
        })
        .as_ref()
        .map(Vec::as_slice)
        .map_err(Clone::clone)
}
