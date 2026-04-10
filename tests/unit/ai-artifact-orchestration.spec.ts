import { runAiArtifactOrchestration } from "@/services/aiArtifactOrchestration";
import type {
  AiArtifactVersion,
  AiRun,
  CapabilityPlanSnapshot
} from "@/types/workbench";

function createRun(id: string, stage: "generate" | "repair"): AiRun {
  return {
    id,
    conversationId: "conversation-1",
    userMessageId: "message-1",
    assistantMessageId: "message-2",
    tool: "mermaid",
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
    tool: "mermaid",
    content: "flowchart TD\n  A --> B",
    canonicalContent: "flowchart TD\n  A --> B",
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
    tool: "mermaid",
    action: "update",
    stage: "generate",
    selectionMode: "auto",
    selectedPackageIds: ["mermaid-agent-core"],
    selectedPrimaryPackageIds: ["mermaid-agent-core"],
    selectedAuxiliaryPackageIds: ["mermaid-tools"],
    selectedLibraryIds: [],
    reason: [],
    compiledProtocolProfile: "mermaid-v1",
    compiledPromptProfileVersion: "skill-package-registry-v1",
    createdAt: 1
  };
}

describe("aiArtifactOrchestration", () => {
  it("finalizes once when the initial artifact validates", async () => {
    const validateArtifact = vi.fn(async () => ({
      valid: true,
      message: "",
      canonicalContent: "flowchart TD\n  A --> B",
      validationDetails: {
        failureStage: null,
        repairTriggeredByValidator: false,
        issueCount: 0,
        issueReasons: [],
        selectedLibraries: []
      }
    }));
    const finalizeArtifact = vi.fn(async ({ runId, canonicalContent }) =>
      createVersion(`version-${runId}`, runId, {
        canonicalContent,
        valid: true
      })
    );
    const startRepair = vi.fn();

    const result = await runAiArtifactOrchestration({
      capabilityPlan: createCapabilityPlan(),
      conversationId: "conversation-1",
      initialRun: createRun("run-generate", "generate"),
      initialProposal: "flowchart TD\n  A --> B",
      validateArtifact,
      finalizeArtifact,
      startRepair
    });

    expect(result.repaired).toBe(false);
    expect(result.final.version.id).toBe("version-run-generate");
    expect(finalizeArtifact).toHaveBeenCalledTimes(1);
    expect(startRepair).not.toHaveBeenCalled();
  });

  it("repairs once after an invalid first validation", async () => {
    const validateArtifact = vi
      .fn()
      .mockResolvedValueOnce({
        valid: false,
        message: "Syntax error",
        canonicalContent: "flowchart TD\n  INVALID",
        validationDetails: {
          failureStage: null,
          repairTriggeredByValidator: true,
          issueCount: 1,
          issueReasons: ["syntax-error"],
          selectedLibraries: []
        }
      })
      .mockResolvedValueOnce({
        valid: true,
        message: "",
        canonicalContent: "flowchart TD\n  A --> B",
        validationDetails: {
          failureStage: null,
          repairTriggeredByValidator: false,
          issueCount: 0,
          issueReasons: [],
          selectedLibraries: []
        }
      });
    const finalizeArtifact = vi
      .fn()
      .mockResolvedValueOnce(createVersion("version-generate", "run-generate", { valid: false }))
      .mockResolvedValueOnce(createVersion("version-repair", "run-repair", { valid: true }));
    const startRepair = vi.fn(async () => ({
      run: createRun("run-repair", "repair"),
      proposal: "flowchart TD\n  A --> B"
    }));

    const result = await runAiArtifactOrchestration({
      capabilityPlan: createCapabilityPlan(),
      conversationId: "conversation-1",
      initialRun: createRun("run-generate", "generate"),
      initialProposal: "flowchart TD\n  INVALID",
      validateArtifact,
      finalizeArtifact,
      startRepair
    });

    expect(result.repaired).toBe(true);
    expect(result.initial.validation.valid).toBe(false);
    expect(result.final.validation.valid).toBe(true);
    expect(result.final.run.id).toBe("run-repair");
    expect(finalizeArtifact).toHaveBeenCalledTimes(2);
  });

  it("persists the repaired attempt even when revalidation still fails", async () => {
    const validateArtifact = vi
      .fn()
      .mockResolvedValueOnce({
        valid: false,
        message: "First failure",
        canonicalContent: "flowchart TD\n  INVALID",
        validationDetails: {
          failureStage: null,
          repairTriggeredByValidator: true,
          issueCount: 1,
          issueReasons: ["syntax-error"],
          selectedLibraries: []
        }
      })
      .mockResolvedValueOnce({
        valid: false,
        message: "Still invalid",
        canonicalContent: "flowchart TD\n  STILL_INVALID",
        validationDetails: {
          failureStage: null,
          repairTriggeredByValidator: true,
          issueCount: 1,
          issueReasons: ["syntax-error"],
          selectedLibraries: []
        }
      });
    const finalizeArtifact = vi
      .fn()
      .mockResolvedValueOnce(createVersion("version-generate", "run-generate", { valid: false }))
      .mockResolvedValueOnce(createVersion("version-repair", "run-repair", { valid: false }));

    const result = await runAiArtifactOrchestration({
      capabilityPlan: createCapabilityPlan(),
      conversationId: "conversation-1",
      initialRun: createRun("run-generate", "generate"),
      initialProposal: "flowchart TD\n  INVALID",
      validateArtifact,
      finalizeArtifact,
      startRepair: async () => ({
        run: createRun("run-repair", "repair"),
        proposal: "flowchart TD\n  STILL_INVALID"
      })
    });

    expect(result.repaired).toBe(true);
    expect(result.final.validation.valid).toBe(false);
    expect(result.final.version.id).toBe("version-repair");
    expect(finalizeArtifact).toHaveBeenCalledTimes(2);
  });
});
