import { runDrawioSharedOrchestration } from "@/services/aiDrawioOrchestration";
import type {
  AiArtifactVersion,
  AiRun,
  CapabilityPlanSnapshot
} from "@/types/workbench";

function createRun(
  id: string,
  stage: "generate" | "repair"
): AiRun {
  return {
    id,
    conversationId: "conversation-1",
    userMessageId: "message-1",
    assistantMessageId: "message-2",
    tool: "drawio",
    providerHost: "example.test",
    model: "mock-model",
    stage,
    shellMode: "copilot",
    status: "completed",
    requestMeta: null,
    promptTemplateSnapshot: null,
    executionPlanSnapshot: null,
    validationErrors: null,
    partialOutput: "",
    reasoningOutput: "",
    artifactCandidate: "",
    repairAttempted: stage === "repair",
    artifactApplied: false,
    error: "",
    createdAt: 1,
    updatedAt: 1,
    completedAt: 1
  };
}

function createVersion(
  id: string,
  runId: string,
  overrides: Partial<AiArtifactVersion> = {}
): AiArtifactVersion {
  return {
    id,
    conversationId: "conversation-1",
    runId,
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

function createCapabilityPlan(): CapabilityPlanSnapshot {
  return {
    capabilityPlanId: "plan-1",
    snapshotHash: "hash-1",
    tool: "drawio",
    action: "update",
    stage: "generate",
    selectionMode: "manual",
    selectedPackageIds: ["aws-architecture"],
    selectedPrimaryPackageIds: ["aws-architecture"],
    selectedAuxiliaryPackageIds: [],
    selectedLibraryIds: ["aws4"],
    reason: [],
    compiledProtocolProfile: "drawio-v1-guardrails",
    compiledPromptProfileVersion: "skill-package-registry-v1",
    createdAt: 1
  };
}

describe("aiDrawioOrchestration", () => {
  it("finalizes once and skips repair when the initial artifact validates", async () => {
    const validateArtifact = vi.fn(async () => ({
      valid: true,
      message: "",
      canonicalXml: "<mxfile><diagram id=\"valid\"/></mxfile>",
      validationDetails: {
        failureStage: null,
        repairTriggeredByValidator: false,
        issueCount: 0,
        issueReasons: [],
        selectedLibraries: ["aws4"]
      }
    }));
    const finalizeArtifact = vi.fn(async ({ runId, canonicalContent }) =>
      createVersion(`version-${runId}`, runId, {
        canonicalContent,
        valid: true
      })
    );
    const startRepair = vi.fn();

    const result = await runDrawioSharedOrchestration({
      capabilityPlan: createCapabilityPlan(),
      conversationId: "conversation-1",
      initialRun: createRun("run-generate", "generate"),
      initialProposal: "<mxfile><diagram id=\"candidate\"/></mxfile>",
      validateArtifact,
      finalizeArtifact,
      startRepair
    });

    expect(result.repaired).toBe(false);
    expect(result.initial.version.id).toBe("version-run-generate");
    expect(result.final.version.id).toBe("version-run-generate");
    expect(result.repairDiagnostics).toBeNull();
    expect(finalizeArtifact).toHaveBeenCalledTimes(1);
    expect(startRepair).not.toHaveBeenCalled();
  });

  it("reuses the shared lifecycle for validator-triggered repair runs", async () => {
    const validateArtifact = vi
      .fn()
      .mockResolvedValueOnce({
        valid: false,
        message: "Only registered AWS tokens are allowed.",
        canonicalXml: "<mxfile><diagram id=\"invalid\"/></mxfile>",
        validationDetails: {
          failureStage: "semantic",
          repairTriggeredByValidator: true,
          issueCount: 1,
          issueReasons: ["library-not-selected"],
          selectedLibraries: ["aws4"]
        }
      })
      .mockResolvedValueOnce({
        valid: true,
        message: "",
        canonicalXml: "<mxfile><diagram id=\"repaired\"/></mxfile>",
        validationDetails: {
          failureStage: null,
          repairTriggeredByValidator: false,
          issueCount: 0,
          issueReasons: [],
          selectedLibraries: ["aws4"]
        }
      });
    const finalizeArtifact = vi
      .fn()
      .mockResolvedValueOnce(createVersion("version-generate", "run-generate", { valid: false }))
      .mockResolvedValueOnce(createVersion("version-repair", "run-repair", { valid: true }));
    const startRepair = vi.fn(async ({ previousXml, validationError, validatorFailureStage }) => ({
      run: createRun("run-repair", "repair"),
      proposal: `<mxfile repaired-from="${previousXml.length}" stage="${validatorFailureStage}" note="${validationError}"/>`
    }));

    const result = await runDrawioSharedOrchestration({
      capabilityPlan: createCapabilityPlan(),
      conversationId: "conversation-1",
      initialRun: createRun("run-generate", "generate"),
      initialProposal: "<mxfile><diagram id=\"candidate\"/></mxfile>",
      validateArtifact,
      finalizeArtifact,
      startRepair
    });

    expect(result.repaired).toBe(true);
    expect(result.initial.validation.valid).toBe(false);
    expect(result.final.validation.valid).toBe(true);
    expect(result.final.run.id).toBe("run-repair");
    expect(result.repairDiagnostics).toEqual({
      triggeredByValidator: true,
      validatorFailureStage: "semantic"
    });
    expect(startRepair).toHaveBeenCalledWith({
      previousXml: "<mxfile><diagram id=\"candidate\"/></mxfile>",
      validationError: "Only registered AWS tokens are allowed.",
      validatorFailureStage: "semantic"
    });
    expect(finalizeArtifact).toHaveBeenCalledTimes(2);
  });
});
