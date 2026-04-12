import {
  buildAiDrawioRequestPayload,
  buildAiMindmapRequestPayload,
  buildAiRequestPayload,
  normalizeAiDrawioXmlProposal,
  sanitizeAiMermaidText,
  sanitizeAiMindmapMarkdown
} from "@/ai-utils.js";
import type {
  DrawioAiSession,
  GenerateAiDrawioPayload,
  GenerateAiMermaidPayload,
  GenerateAiMindmapPayload,
  MermaidInlineAiSession,
  MindmapAiSession
} from "@/types/workbench";

import type {
  AiDriverBuildPayloadOptions,
  AiDriverValidationResult,
  AiToolDriver
} from "@/ai-drivers/types";

type ValidationHandler = (content: string) => Promise<AiDriverValidationResult> | AiDriverValidationResult;
type PreviewHandler = (content: string) => Promise<void> | void;
type CaptureHandler = () => Promise<string> | string;

function normalizeRequestMode(mode: "new" | "modify", currentContent: string): "new" | "merge" {
  return mode === "modify" && Boolean(currentContent.trim()) ? "merge" : "new";
}

export function createMermaidDriver(options: {
  captureCurrent: CaptureHandler;
  validateProposal: ValidationHandler;
  projectPreview: PreviewHandler;
  applyProposal: PreviewHandler;
  restoreOriginalIfNeeded: PreviewHandler;
}): AiToolDriver<MermaidInlineAiSession, GenerateAiMermaidPayload> {
  return {
    tool: "mermaid",
    captureCurrent: options.captureCurrent,
    buildGeneratePayload(payloadOptions: AiDriverBuildPayloadOptions) {
      return buildAiRequestPayload({
        prompt: payloadOptions.prompt,
        mode: normalizeRequestMode(payloadOptions.mode, payloadOptions.currentContent),
        currentCode: payloadOptions.currentContent,
        previousCode: payloadOptions.previousContent,
        validationError: payloadOptions.validationError,
        inputSourceIds: payloadOptions.inputSourceIds,
        requestToken: payloadOptions.requestToken,
        executionPlanId: payloadOptions.executionPlan?.executionPlanId,
        executionSnapshotHash: payloadOptions.executionPlan?.snapshotHash,
        executionStage: payloadOptions.executionStage,
        debugTraceId: payloadOptions.debugTraceId
      });
    },
    sanitizeResult(result: string) {
      return sanitizeAiMermaidText(result);
    },
    validateProposal: options.validateProposal,
    projectPreview: options.projectPreview,
    applyProposal: options.applyProposal,
    restoreOriginalIfNeeded: options.restoreOriginalIfNeeded,
    canRepair(session) {
      return Boolean(
        !session.generating &&
          session.hasProposal &&
          !session.valid &&
          (session.lastValidationError || session.error)
      );
    }
  };
}

export function createDrawioDriver(options: {
  captureCurrent: CaptureHandler;
  validateProposal: ValidationHandler;
  projectPreview: PreviewHandler;
  applyProposal: PreviewHandler;
  restoreOriginalIfNeeded: PreviewHandler;
}): AiToolDriver<DrawioAiSession, GenerateAiDrawioPayload> {
  return {
    tool: "drawio",
    captureCurrent: options.captureCurrent,
    buildGeneratePayload(payloadOptions: AiDriverBuildPayloadOptions) {
      return buildAiDrawioRequestPayload({
        prompt: payloadOptions.prompt,
        mode: normalizeRequestMode(payloadOptions.mode, payloadOptions.currentContent),
        currentXml: payloadOptions.currentContent,
        previousXml: payloadOptions.previousContent,
        validationError: payloadOptions.validationError,
        inputSourceIds: payloadOptions.inputSourceIds,
        requestToken: payloadOptions.requestToken,
        executionPlanId: payloadOptions.executionPlan?.executionPlanId,
        executionSnapshotHash: payloadOptions.executionPlan?.snapshotHash,
        executionStage: payloadOptions.executionStage,
        debugTraceId: payloadOptions.debugTraceId
      });
    },
    sanitizeResult(result: string) {
      return normalizeAiDrawioXmlProposal(result);
    },
    validateProposal: options.validateProposal,
    projectPreview: options.projectPreview,
    applyProposal: options.applyProposal,
    restoreOriginalIfNeeded: options.restoreOriginalIfNeeded,
    canRepair(session) {
      return Boolean(
        !session.generating &&
          session.repairAvailable &&
          session.proposal.trim() &&
          session.error.trim()
      );
    }
  };
}

export function createMindmapDriver(options: {
  captureCurrent: CaptureHandler;
  validateProposal: ValidationHandler;
  projectPreview: PreviewHandler;
  applyProposal: PreviewHandler;
  restoreOriginalIfNeeded: PreviewHandler;
}): AiToolDriver<MindmapAiSession, GenerateAiMindmapPayload> {
  return {
    tool: "mindmap",
    captureCurrent: options.captureCurrent,
    buildGeneratePayload(payloadOptions: AiDriverBuildPayloadOptions) {
      return buildAiMindmapRequestPayload({
        prompt: payloadOptions.prompt,
        mode: normalizeRequestMode(payloadOptions.mode, payloadOptions.currentContent),
        currentMarkdown: payloadOptions.currentContent,
        previousMarkdown: payloadOptions.previousContent,
        validationError: payloadOptions.validationError,
        inputSourceIds: payloadOptions.inputSourceIds,
        requestToken: payloadOptions.requestToken,
        executionPlanId: payloadOptions.executionPlan?.executionPlanId,
        executionSnapshotHash: payloadOptions.executionPlan?.snapshotHash,
        executionStage: payloadOptions.executionStage,
        debugTraceId: payloadOptions.debugTraceId
      });
    },
    sanitizeResult(result: string) {
      return sanitizeAiMindmapMarkdown(result);
    },
    validateProposal: options.validateProposal,
    projectPreview: options.projectPreview,
    applyProposal: options.applyProposal,
    restoreOriginalIfNeeded: options.restoreOriginalIfNeeded,
    canRepair(session) {
      return Boolean(
        !session.generating &&
          session.repairAvailable &&
          session.proposal.trim() &&
          session.error.trim()
      );
    }
  };
}
