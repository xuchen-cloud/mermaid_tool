import type {
  AiArtifactFailureStage,
  AiArtifactValidationSummary,
  AiArtifactVersion,
  AiConversationValidationReport,
  AiProviderAdapter,
  AiProviderRuntimeProfile,
  AiRun,
  AiRuntimeDiagnostics,
  AiTool,
  AiValidationFacetCount
} from "@/types/workbench";

function normalizeStringList(values: string[] | null | undefined): string[] {
  const normalized = (values ?? [])
    .map((value) => value.trim())
    .filter(Boolean)
    .sort((left, right) => left.localeCompare(right));

  return normalized.filter((value, index) => index === 0 || value !== normalized[index - 1]);
}

function normalizeFailureStage(
  value: AiArtifactFailureStage | string | null | undefined
): AiArtifactFailureStage | null {
  if (value === "structure" || value === "style" || value === "semantic") {
    return value;
  }

  return null;
}

function sortFacetCounts(counts: Map<string, number>): AiValidationFacetCount[] {
  return [...counts.entries()]
    .map(([key, count]) => ({ key, count }))
    .sort((left, right) => right.count - left.count || left.key.localeCompare(right.key));
}

export function extractAiArtifactValidationSummary(
  version: Pick<AiArtifactVersion, "valid" | "validationSummary">
): AiArtifactValidationSummary | null {
  if (!version.validationSummary) {
    return null;
  }

  const issueReasons = normalizeStringList(version.validationSummary.issueReasons);
  const selectedLibraries = normalizeStringList(version.validationSummary.selectedLibraries);
  const issueCount = Math.max(
    0,
    Number.isFinite(version.validationSummary.issueCount)
      ? Number(version.validationSummary.issueCount)
      : issueReasons.length
  );

  return {
    valid: Boolean(version.validationSummary.valid ?? version.valid),
    failureStage: normalizeFailureStage(version.validationSummary.failureStage),
    issueCount,
    issueReasons,
    selectedLibraries,
    repairTriggeredByValidator: Boolean(
      version.validationSummary.repairTriggeredByValidator
    ),
    repairedAfterRetry: Boolean(version.validationSummary.repairedAfterRetry)
  };
}

function incrementFacetCount(counts: Map<string, number>, values: string[]) {
  for (const value of values) {
    counts.set(value, (counts.get(value) ?? 0) + 1);
  }
}

export function buildAiConversationValidationReport(
  conversationId: string,
  tool: AiTool,
  versions: AiArtifactVersion[]
): AiConversationValidationReport {
  const orderedVersions = [...versions].sort((left, right) => right.createdAt - left.createdAt);
  const issueReasonCounts = new Map<string, number>();
  const selectedLibraryCounts = new Map<string, number>();
  const failureStageCounts = {
    structure: 0,
    style: 0,
    semantic: 0
  };

  let versionsWithValidationSummary = 0;
  let validVersions = 0;
  let invalidVersions = 0;
  let repairTriggeredVersions = 0;
  let repairedAfterRetryVersions = 0;
  let latestInvalidVersionId: string | null = null;
  let latestFailureStage: AiArtifactFailureStage | null = null;

  for (const version of orderedVersions) {
    const summary = extractAiArtifactValidationSummary(version);
    const isValid = summary?.valid ?? version.valid;

    if (summary) {
      versionsWithValidationSummary += 1;
      if (summary.repairTriggeredByValidator) {
        repairTriggeredVersions += 1;
      }
      if (summary.repairedAfterRetry) {
        repairedAfterRetryVersions += 1;
      }
      incrementFacetCount(issueReasonCounts, summary.issueReasons);
      incrementFacetCount(selectedLibraryCounts, summary.selectedLibraries);
      if (!summary.valid && summary.failureStage) {
        failureStageCounts[summary.failureStage] += 1;
      }
    }

    if (isValid) {
      validVersions += 1;
    } else {
      invalidVersions += 1;
      if (!latestInvalidVersionId) {
        latestInvalidVersionId = version.id;
        latestFailureStage = summary?.failureStage ?? null;
      }
    }
  }

  return {
    conversationId,
    tool,
    totalVersions: orderedVersions.length,
    versionsWithValidationSummary,
    legacyVersionsWithoutValidationSummary:
      orderedVersions.length - versionsWithValidationSummary,
    validVersions,
    invalidVersions,
    repairTriggeredVersions,
    repairedAfterRetryVersions,
    latestVersionId: orderedVersions[0]?.id ?? null,
    latestInvalidVersionId,
    latestFailureStage,
    failureStageCounts,
    issueReasonCounts: sortFacetCounts(issueReasonCounts),
    selectedLibraryCounts: sortFacetCounts(selectedLibraryCounts)
  };
}

function isRuntimeProfile(
  value: unknown
): value is AiProviderRuntimeProfile {
  return value === "auto" ||
    value === "text_only" ||
    value === "structured_json" ||
    value === "native_tools";
}

function isProviderAdapter(value: unknown): value is AiProviderAdapter {
  return value === "legacy_text" ||
    value === "json_actions" ||
    value === "openai_tools" ||
    value === "responses_tools";
}

export function extractAiRuntimeDiagnostics(
  run: Pick<AiRun, "requestMeta"> | null | undefined
): AiRuntimeDiagnostics | null {
  const requestMeta = run?.requestMeta;
  if (!requestMeta || typeof requestMeta !== "object") {
    return null;
  }

  const requestedRuntimeProfile = requestMeta.requestedRuntimeProfile;
  const effectiveRuntimeProfile = requestMeta.runtimeProfile;
  const providerAdapter = requestMeta.providerAdapter;

  if (
    !isRuntimeProfile(requestedRuntimeProfile) ||
    !isRuntimeProfile(effectiveRuntimeProfile) ||
    !isProviderAdapter(providerAdapter)
  ) {
    return null;
  }

  const fallbackReason = typeof requestMeta.runtimeFallbackReason === "string"
    ? requestMeta.runtimeFallbackReason.trim()
    : "";

  return {
    requestedRuntimeProfile,
    effectiveRuntimeProfile,
    providerAdapter,
    runtimeFallbackReason: fallbackReason || null
  };
}
