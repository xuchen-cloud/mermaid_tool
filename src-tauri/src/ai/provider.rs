use reqwest::Url;
use serde::Serialize;

use super::capability::{
    AiProviderAdapter, AiProviderCapabilities, AiProviderRuntimeProfile, AiTool,
};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiRuntimeSelection {
    pub provider_adapter: AiProviderAdapter,
    pub runtime_profile: AiProviderRuntimeProfile,
    pub provider_capabilities: AiProviderCapabilities,
    pub tool_protocol_version: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fallback_reason: Option<String>,
}

pub fn detect_provider_capabilities(base_url: &str, model: &str) -> AiProviderCapabilities {
    let normalized_base_url = base_url.trim().to_ascii_lowercase();
    let host = Url::parse(base_url)
        .ok()
        .and_then(|url| url.host_str().map(|value| value.to_ascii_lowercase()))
        .unwrap_or_default();
    let is_openai_host = host == "api.openai.com";
    let looks_openai_compatible = is_openai_host
        || normalized_base_url.ends_with("/v1")
        || normalized_base_url.contains("/v1/");
    let model_lc = model.trim().to_ascii_lowercase();
    let image_input = !model_is_obviously_text_only(&model_lc);

    AiProviderCapabilities {
        image_input,
        json_schema: looks_openai_compatible,
        native_tool_calling: looks_openai_compatible,
        responses_api: is_openai_host,
    }
}

pub fn select_provider_runtime(
    tool: &AiTool,
    requested_profile: AiProviderRuntimeProfile,
    provider_capabilities: AiProviderCapabilities,
    stream: bool,
) -> AiRuntimeSelection {
    let tool_protocol_version = if *tool == AiTool::Drawio {
        "drawio-v1".to_string()
    } else {
        format!("{}-compat-v1", tool.as_str())
    };

    let (runtime_profile, provider_adapter, fallback_reason) = match requested_profile {
        AiProviderRuntimeProfile::Auto | AiProviderRuntimeProfile::TextOnly => (
            AiProviderRuntimeProfile::TextOnly,
            AiProviderAdapter::LegacyText,
            None,
        ),
        AiProviderRuntimeProfile::StructuredJson => (
            AiProviderRuntimeProfile::TextOnly,
            AiProviderAdapter::LegacyText,
            Some(if stream {
                "Structured JSON runtime is not enabled for streaming runs yet."
            } else if !provider_capabilities.json_schema {
                "Provider does not advertise JSON schema support, so FlowDesk fell back to text mode."
            } else {
                "Structured JSON runtime is not enabled in this build yet."
            }
            .to_string()),
        ),
        AiProviderRuntimeProfile::NativeTools => (
            AiProviderRuntimeProfile::TextOnly,
            AiProviderAdapter::LegacyText,
            Some(if stream {
                "Native tool runtime is not enabled for streaming runs yet."
            } else if !provider_capabilities.native_tool_calling {
                "Provider does not advertise native tool calling, so FlowDesk fell back to text mode."
            } else if provider_capabilities.responses_api {
                "Responses tool runtime is not enabled in this build yet."
            } else {
                "Native tool runtime is not enabled in this build yet."
            }
            .to_string()),
        ),
    };

    AiRuntimeSelection {
        provider_adapter,
        runtime_profile,
        provider_capabilities,
        tool_protocol_version,
        fallback_reason,
    }
}

fn model_is_obviously_text_only(model_lc: &str) -> bool {
    let model_lc = model_lc.trim();
    ["text-embedding", "embed", "rerank", "bge-", "gte-", "e5-"]
        .iter()
        .any(|entry| model_lc.contains(entry))
}

#[cfg(test)]
mod tests {
    use super::{detect_provider_capabilities, select_provider_runtime};
    use crate::ai::capability::{AiProviderRuntimeProfile, AiTool};

    #[test]
    fn detects_openai_compatible_runtime_capabilities() {
        let capabilities =
            detect_provider_capabilities("https://api.openai.com/v1", "gpt-4.1-mini");

        assert!(capabilities.image_input);
        assert!(capabilities.json_schema);
        assert!(capabilities.native_tool_calling);
        assert!(capabilities.responses_api);
    }

    #[test]
    fn falls_back_to_legacy_text_until_native_tools_runtime_is_enabled() {
        let capabilities =
            detect_provider_capabilities("https://api.openai.com/v1", "gpt-4.1-mini");
        let selection = select_provider_runtime(
            &AiTool::Drawio,
            AiProviderRuntimeProfile::NativeTools,
            capabilities,
            true,
        );

        assert_eq!(selection.provider_adapter.as_str(), "legacy_text");
        assert_eq!(selection.runtime_profile.as_str(), "text_only");
        assert!(selection.fallback_reason.is_some());
    }
}
