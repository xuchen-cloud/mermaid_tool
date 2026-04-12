import { describe, expect, it } from "vitest";

import {
  buildAiRuntimeFinalizeResult,
  resolveAiProjectionDecision,
  resolveAiRuntimePendingBase
} from "@/stores/aiRuntimeContracts";

describe("aiRuntime contracts", () => {
  it("uses a pending success artifact as the next run base without forcing repair", () => {
    const pendingBase = resolveAiRuntimePendingBase({
      requestedStage: "generate",
      pendingArtifact: {
        conversationId: "conversation-1",
        kind: "success",
        content: "flowchart TD\n  A --> Pending",
        validationError: "",
        sourceRunId: "run-1",
        sourceVersionId: "version-1",
        baseSource: "document",
        projectedInFloating: false,
        supersededByRunId: ""
      }
    });

    expect(pendingBase.baseSource).toBe("pending-artifact");
    expect(pendingBase.effectiveStage).toBe("generate");
    expect(pendingBase.pendingArtifactKind).toBe("success");
    expect(pendingBase.preservePendingSuccess).toBe(true);
  });

  it("forces repair when the active pending artifact is repairable", () => {
    const pendingBase = resolveAiRuntimePendingBase({
      requestedStage: "generate",
      pendingArtifact: {
        conversationId: "conversation-2",
        kind: "repairable-error",
        content: "flowchart TD\n  INVALID",
        validationError: "Parse failed",
        sourceRunId: "run-2",
        sourceVersionId: "version-2",
        baseSource: "document",
        projectedInFloating: false,
        supersededByRunId: ""
      }
    });

    expect(pendingBase.baseSource).toBe("pending-artifact");
    expect(pendingBase.effectiveStage).toBe("repair");
    expect(pendingBase.pendingArtifactKind).toBe("repairable-error");
    expect(pendingBase.preservePendingSuccess).toBe(false);
  });

  it("restores the superseded pending success when a rerun finalizes invalid output", () => {
    const finalizeResult = buildAiRuntimeFinalizeResult({
      conversationId: "conversation-3",
      runId: "run-3",
      versionId: "version-3",
      scopeKey: "drawio-file:/ws/runtime.drawio",
      tool: "drawio",
      shellMode: "copilot",
      open: true,
      panelCollapsed: true,
      valid: false,
      content: "<mxfile><broken/></mxfile>",
      validationError: "Validation failed",
      baseSource: "pending-artifact",
      pendingBaseKind: "success"
    });

    expect(finalizeResult.shouldRestoreSupersededPending).toBe(true);
    expect(finalizeResult.pendingArtifact).toBeNull();
    expect(finalizeResult.projection.shouldProjectResult).toBe(false);
  });

  it("marks floating finalizations as projected only when the result stays visible", () => {
    const projection = resolveAiProjectionDecision({
      shellMode: "floating",
      open: true,
      panelCollapsed: false,
      valid: true
    });

    expect(projection.resolutionVisible).toBe(true);
    expect(projection.shouldProjectResult).toBe(true);
    expect(projection.projectedInFloating).toBe(true);
  });
});
