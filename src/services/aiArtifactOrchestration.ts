import type {
  AiArtifactFailureStage,
  AiArtifactVersion,
  AiRun,
  CapabilityPlanSnapshot
} from "@/types/workbench";

export type ArtifactValidationDetails = {
  failureStage?: AiArtifactFailureStage | null;
  repairTriggeredByValidator: boolean;
  issueCount: number;
  issueReasons: string[];
  selectedLibraries: string[];
};

export type AiArtifactValidationResult<TPreview = unknown> = {
  valid: boolean;
  message: string;
  canonicalContent: string;
  validationDetails?: ArtifactValidationDetails | null;
  previewData?: TPreview;
};

export type AiArtifactLifecycleStageResult<
  TValidation extends AiArtifactValidationResult = AiArtifactValidationResult
> = {
  run: AiRun;
  proposal: string;
  validation: TValidation;
  version: AiArtifactVersion;
};

export type AiArtifactOrchestrationResult<
  TValidation extends AiArtifactValidationResult = AiArtifactValidationResult
> = {
  capabilityPlan: CapabilityPlanSnapshot | null;
  initial: AiArtifactLifecycleStageResult<TValidation>;
  final: AiArtifactLifecycleStageResult<TValidation>;
  repaired: boolean;
  repairDiagnostics: {
    triggeredByValidator: boolean;
    validatorFailureStage?: AiArtifactFailureStage | null;
  } | null;
};

type FinalizeArtifactInput = {
  conversationId: string;
  runId: string;
  content: string;
  canonicalContent: string;
  valid: boolean;
  validationError: string;
  validationDetails?: ArtifactValidationDetails | null;
};

type StartRepairInput = {
  previousContent: string;
  validationError: string;
  validatorFailureStage?: AiArtifactFailureStage | null;
};

export async function runAiArtifactOrchestration<
  TValidation extends AiArtifactValidationResult = AiArtifactValidationResult
>(options: {
  capabilityPlan: CapabilityPlanSnapshot | null;
  conversationId: string;
  initialRun: AiRun;
  initialProposal: string;
  validateArtifact: (
    proposal: string,
    capabilityPlan: CapabilityPlanSnapshot | null
  ) => Promise<TValidation>;
  finalizeArtifact: (input: FinalizeArtifactInput) => Promise<AiArtifactVersion>;
  startRepair?: (input: StartRepairInput) => Promise<{
    run: AiRun;
    proposal: string;
  }>;
}): Promise<AiArtifactOrchestrationResult<TValidation>> {
  const initialValidation = await options.validateArtifact(
    options.initialProposal,
    options.capabilityPlan
  );
  const initialVersion = await options.finalizeArtifact({
    conversationId: options.conversationId,
    runId: options.initialRun.id,
    content: options.initialProposal,
    canonicalContent: initialValidation.canonicalContent || options.initialProposal,
    valid: initialValidation.valid,
    validationError: initialValidation.valid ? "" : initialValidation.message,
    validationDetails: initialValidation.validationDetails ?? null
  });

  const initialStage: AiArtifactLifecycleStageResult<TValidation> = {
    run: options.initialRun,
    proposal: options.initialProposal,
    validation: initialValidation,
    version: initialVersion
  };

  if (initialValidation.valid || !options.startRepair) {
    return {
      capabilityPlan: options.capabilityPlan,
      initial: initialStage,
      final: initialStage,
      repaired: false,
      repairDiagnostics: null
    };
  }

  const repairRun = await options.startRepair({
    previousContent: options.initialProposal,
    validationError: initialValidation.message,
    validatorFailureStage: initialValidation.validationDetails?.failureStage ?? null
  });
  const repairValidation = await options.validateArtifact(
    repairRun.proposal,
    options.capabilityPlan
  );
  const repairVersion = await options.finalizeArtifact({
    conversationId: options.conversationId,
    runId: repairRun.run.id,
    content: repairRun.proposal,
    canonicalContent: repairValidation.canonicalContent || repairRun.proposal,
    valid: repairValidation.valid,
    validationError: repairValidation.valid ? "" : repairValidation.message,
    validationDetails: repairValidation.validationDetails ?? null
  });

  return {
    capabilityPlan: options.capabilityPlan,
    initial: initialStage,
    final: {
      run: repairRun.run,
      proposal: repairRun.proposal,
      validation: repairValidation,
      version: repairVersion
    },
    repaired: true,
    repairDiagnostics: {
      triggeredByValidator: true,
      validatorFailureStage: initialValidation.validationDetails?.failureStage ?? null
    }
  };
}
