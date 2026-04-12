import type {
  AiExecutionPlanSnapshot,
  AiExecutionStage,
  AiPendingArtifactBaseSource,
  AiTool
} from "@/types/workbench";

export interface AiDriverBuildPayloadOptions {
  prompt: string;
  mode: "new" | "modify";
  currentContent: string;
  previousContent?: string | null;
  validationError?: string | null;
  inputSourceIds?: string[];
  requestToken?: number | null;
  executionPlan?: AiExecutionPlanSnapshot | null;
  executionStage?: AiExecutionStage | null;
  debugTraceId?: string | null;
  baseSource?: AiPendingArtifactBaseSource;
}

export interface AiDriverValidationResult {
  valid: boolean;
  message: string;
  canonicalContent: string;
}

export interface AiToolDriver<TSession, TPayload> {
  tool: AiTool;
  captureCurrent(): Promise<string> | string;
  buildGeneratePayload(options: AiDriverBuildPayloadOptions): TPayload;
  sanitizeResult(result: string): string;
  validateProposal(content: string): Promise<AiDriverValidationResult> | AiDriverValidationResult;
  projectPreview(content: string): Promise<void> | void;
  applyProposal(content: string): Promise<void> | void;
  restoreOriginalIfNeeded(content: string): Promise<void> | void;
  canRepair(session: TSession): boolean;
}
