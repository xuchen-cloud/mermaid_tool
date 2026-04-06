use std::sync::OnceLock;

use super::capability::{
    BuiltinShapeLibraryPackFile, BuiltinSkillManifestFile, ShapeLibraryPack, SkillManifest,
};

const BUILTIN_PACKS_JSON: &str =
    include_str!("../../../src/shared/ai-builtins/shape-library-packs.json");
const BUILTIN_SKILLS_JSON: &str =
    include_str!("../../../src/shared/ai-builtins/skill-manifests.json");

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

pub fn builtin_skill_manifests() -> Result<&'static [SkillManifest], String> {
    static BUILTIN_SKILLS: OnceLock<Result<Vec<SkillManifest>, String>> = OnceLock::new();
    BUILTIN_SKILLS
        .get_or_init(|| {
            serde_json::from_str::<BuiltinSkillManifestFile>(BUILTIN_SKILLS_JSON)
                .map(|file| file.skills)
                .map_err(|error| format!("Failed to parse builtin skill manifests: {error}"))
        })
        .as_ref()
        .map(Vec::as_slice)
        .map_err(Clone::clone)
}
