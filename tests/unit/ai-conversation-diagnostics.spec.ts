import {
  buildAiConversationValidationReport,
  extractAiArtifactValidationSummary,
  extractAiRuntimeDiagnostics
} from "@/services/aiConversationDiagnostics";
import type { AiArtifactVersion } from "@/types/workbench";

function createVersion(
  overrides: Partial<AiArtifactVersion> = {}
): AiArtifactVersion {
  return {
    id: "version-1",
    conversationId: "conversation-1",
    runId: "run-1",
    tool: "drawio",
    content: "<mxfile/>",
    canonicalContent: "<mxfile/>",
    valid: true,
    validationError: "",
    validationSummary: null,
    applied: false,
    createdAt: 1,
    ...overrides
  };
}

describe("aiConversationDiagnostics", () => {
  it("normalizes validation summaries from stored artifact versions", () => {
    const summary = extractAiArtifactValidationSummary(
      createVersion({
        valid: false,
        validationSummary: {
          valid: false,
          failureStage: "style",
          issueCount: 0,
          issueReasons: [" style-key-not-supported ", "external-image-url-not-supported", "style-key-not-supported"],
          selectedLibraries: [" aws4 ", "aws4", "gcp2"],
          repairTriggeredByValidator: 1 as unknown as boolean,
          repairedAfterRetry: 0 as unknown as boolean
        }
      })
    );

    expect(summary).toEqual({
      valid: false,
      failureStage: "style",
      issueCount: 0,
      issueReasons: [
        "external-image-url-not-supported",
        "style-key-not-supported"
      ],
      selectedLibraries: ["aws4", "gcp2"],
      repairTriggeredByValidator: true,
      repairedAfterRetry: false
    });
  });

  it("builds a stable conversation validation report from mixed version history", () => {
    const report = buildAiConversationValidationReport("conversation-1", "drawio", [
      createVersion({
        id: "version-1",
        createdAt: 100,
        valid: true
      }),
      createVersion({
        id: "version-2",
        createdAt: 200,
        valid: false,
        validationSummary: {
          valid: false,
          failureStage: "style",
          issueCount: 2,
          issueReasons: [
            "external-image-url-not-supported",
            "style-key-not-supported"
          ],
          selectedLibraries: [],
          repairTriggeredByValidator: false,
          repairedAfterRetry: false
        }
      }),
      createVersion({
        id: "version-3",
        createdAt: 300,
        valid: false,
        validationSummary: {
          valid: false,
          failureStage: "semantic",
          issueCount: 1,
          issueReasons: ["library-not-selected"],
          selectedLibraries: ["aws4"],
          repairTriggeredByValidator: true,
          repairedAfterRetry: true
        }
      }),
      createVersion({
        id: "version-4",
        createdAt: 400,
        valid: true,
        validationSummary: {
          valid: true,
          failureStage: null,
          issueCount: 0,
          issueReasons: [],
          selectedLibraries: ["aws4"],
          repairTriggeredByValidator: false,
          repairedAfterRetry: true
        }
      })
    ]);

    expect(report).toEqual({
      conversationId: "conversation-1",
      tool: "drawio",
      totalVersions: 4,
      versionsWithValidationSummary: 3,
      legacyVersionsWithoutValidationSummary: 1,
      validVersions: 2,
      invalidVersions: 2,
      repairTriggeredVersions: 1,
      repairedAfterRetryVersions: 2,
      latestVersionId: "version-4",
      latestInvalidVersionId: "version-3",
      latestFailureStage: "semantic",
      failureStageCounts: {
        structure: 0,
        style: 1,
        semantic: 1
      },
      issueReasonCounts: [
        { key: "external-image-url-not-supported", count: 1 },
        { key: "library-not-selected", count: 1 },
        { key: "style-key-not-supported", count: 1 }
      ],
      selectedLibraryCounts: [{ key: "aws4", count: 2 }]
    });
  });

  it("extracts truthful runtime diagnostics from run request metadata", () => {
    expect(
      extractAiRuntimeDiagnostics({
        requestMeta: {
          requestedRuntimeProfile: "structured_json",
          runtimeProfile: "text_only",
          providerAdapter: "legacy_text",
          runtimeFallbackReason: "  Provider only supports text responses for this model.  "
        }
      } as any)
    ).toEqual({
      requestedRuntimeProfile: "structured_json",
      effectiveRuntimeProfile: "text_only",
      providerAdapter: "legacy_text",
      runtimeFallbackReason: "Provider only supports text responses for this model."
    });
  });

  it("ignores incomplete runtime metadata so the UI does not invent diagnostics", () => {
    expect(
      extractAiRuntimeDiagnostics({
        requestMeta: {
          requestedRuntimeProfile: "auto",
          runtimeProfile: "mystery_mode",
          providerAdapter: "legacy_text"
        }
      } as any)
    ).toBeNull();
  });
});
