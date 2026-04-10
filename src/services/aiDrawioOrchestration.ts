import type {
  AiArtifactFailureStage,
  AiArtifactVersion,
  AiRun,
  CapabilityPlanSnapshot
} from "@/types/workbench";
import {
  runAiArtifactOrchestration,
  type AiArtifactOrchestrationResult,
  type AiArtifactLifecycleStageResult,
  type AiArtifactValidationResult,
  type ArtifactValidationDetails
} from "@/services/aiArtifactOrchestration";

export type DrawioArtifactValidationDetails = ArtifactValidationDetails;

export type DrawioArtifactValidationResult = AiArtifactValidationResult & {
  canonicalXml: string;
};

export type DrawioLifecycleStageResult =
  AiArtifactLifecycleStageResult<DrawioArtifactValidationResult>;

export type DrawioSharedOrchestrationResult =
  AiArtifactOrchestrationResult<DrawioArtifactValidationResult>;

type FinalizeArtifactInput = {
  conversationId: string;
  runId: string;
  content: string;
  canonicalContent: string;
  valid: boolean;
  validationError: string;
  validationDetails?: DrawioArtifactValidationDetails | null;
};

type StartRepairInput = {
  previousXml: string;
  validationError: string;
  validatorFailureStage?: AiArtifactFailureStage | null;
};

export async function runDrawioSharedOrchestration(options: {
  capabilityPlan: CapabilityPlanSnapshot | null;
  conversationId: string;
  initialRun: AiRun;
  initialProposal: string;
  validateArtifact: (
    proposal: string,
    capabilityPlan: CapabilityPlanSnapshot | null
  ) => Promise<DrawioArtifactValidationResult>;
  finalizeArtifact: (input: FinalizeArtifactInput) => Promise<AiArtifactVersion>;
  startRepair?: (input: StartRepairInput) => Promise<{
    run: AiRun;
    proposal: string;
  }>;
}): Promise<DrawioSharedOrchestrationResult> {
  const result = await runAiArtifactOrchestration({
    capabilityPlan: options.capabilityPlan,
    conversationId: options.conversationId,
    initialRun: options.initialRun,
    initialProposal: options.initialProposal,
    validateArtifact: async (proposal, capabilityPlan) => {
      const validation = await options.validateArtifact(proposal, capabilityPlan);
      return {
        ...validation,
        canonicalContent: validation.canonicalXml
      };
    },
    finalizeArtifact: options.finalizeArtifact,
    startRepair: options.startRepair
      ? async ({ previousContent, validationError, validatorFailureStage }) =>
        options.startRepair?.({
          previousXml: previousContent,
          validationError,
          validatorFailureStage
        }) as Promise<{ run: AiRun; proposal: string; }>
      : undefined
  });

  return {
    ...result,
    initial: {
      ...result.initial,
      validation: {
        ...result.initial.validation,
        canonicalXml: result.initial.validation.canonicalContent
      }
    },
    final: {
      ...result.final,
      validation: {
        ...result.final.validation,
        canonicalXml: result.final.validation.canonicalContent
      }
    }
  };
}
