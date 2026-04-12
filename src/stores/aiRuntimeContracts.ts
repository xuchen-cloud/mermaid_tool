import type {
  AiExecutionStage,
  AiPendingArtifactKind,
  AiPendingArtifactState,
  AiProjectionDecision,
  AiRuntimeFinalizeInput,
  AiRuntimeFinalizeResult,
  AiRuntimePendingBase
} from "@/types/workbench";

export function resolvePendingArtifactKind(valid: boolean, validationError = ""): AiPendingArtifactKind {
  if (valid) {
    return "success";
  }

  return validationError.trim()
    ? "repairable-error"
    : "nonrepairable-error";
}

export function resolveAiRuntimePendingBase(options: {
  pendingArtifact: AiPendingArtifactState | null;
  requestedStage: AiExecutionStage;
}): AiRuntimePendingBase {
  const pendingArtifact = options.pendingArtifact && !options.pendingArtifact.supersededByRunId.trim()
    ? options.pendingArtifact
    : null;

  if (!pendingArtifact) {
    return {
      pendingArtifact: null,
      baseSource: "document",
      effectiveStage: options.requestedStage,
      pendingArtifactKind: "",
      preservePendingSuccess: false
    };
  }

  if (pendingArtifact.kind === "success") {
    return {
      pendingArtifact,
      baseSource: "pending-artifact",
      effectiveStage: options.requestedStage,
      pendingArtifactKind: pendingArtifact.kind,
      preservePendingSuccess: true
    };
  }

  if (pendingArtifact.kind === "repairable-error") {
    return {
      pendingArtifact,
      baseSource: "pending-artifact",
      effectiveStage: "repair",
      pendingArtifactKind: pendingArtifact.kind,
      preservePendingSuccess: false
    };
  }

  return {
    pendingArtifact: null,
    baseSource: "document",
    effectiveStage: options.requestedStage,
    pendingArtifactKind: "",
    preservePendingSuccess: false
  };
}

export function resolveAiProjectionDecision(options: {
  shellMode: AiProjectionDecision["shellMode"];
  open?: boolean;
  panelCollapsed?: boolean;
  valid?: boolean;
}): AiProjectionDecision {
  const resolutionVisible = options.shellMode === "copilot" || !options.panelCollapsed;
  const shouldProjectResult = Boolean(
    options.open &&
    options.valid &&
    resolutionVisible
  );

  return {
    shellMode: options.shellMode,
    resolutionVisible,
    shouldProjectResult,
    projectedInFloating: Boolean(
      options.shellMode === "floating" &&
      options.open &&
      options.valid &&
      !options.panelCollapsed
    )
  };
}

export function buildAiRuntimeFinalizeResult(input: AiRuntimeFinalizeInput): AiRuntimeFinalizeResult {
  const projection = resolveAiProjectionDecision({
    shellMode: input.shellMode,
    open: input.open,
    panelCollapsed: input.panelCollapsed,
    valid: input.valid
  });
  const shouldRestoreSupersededPending = Boolean(
    input.baseSource === "pending-artifact" &&
    input.pendingBaseKind === "success" &&
    !input.valid
  );

  return {
    pendingArtifact: shouldRestoreSupersededPending
      ? null
      : {
          conversationId: input.conversationId,
          kind: resolvePendingArtifactKind(input.valid, input.validationError),
          content: input.content,
          validationError: input.validationError,
          sourceRunId: input.runId,
          sourceVersionId: input.versionId?.trim() ?? "",
          baseSource: input.baseSource,
          projectedInFloating: projection.projectedInFloating,
          supersededByRunId: ""
        },
    projection,
    shouldRestoreSupersededPending
  };
}
