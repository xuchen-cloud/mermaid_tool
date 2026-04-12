import { computed } from "vue";

import { t } from "@/services/i18n";
import { useAiStore } from "@/stores/ai";
import type {
  AiSessionViewModel,
  AiShellMode,
  DrawioAiSession,
  MermaidInlineAiSession,
  MindmapAiSession
} from "@/types/workbench";

type ActiveSession = MermaidInlineAiSession | DrawioAiSession | MindmapAiSession;

function canRepairSession(tool: AiSessionViewModel["currentTool"], session: ActiveSession | null) {
  if (!session) {
    return false;
  }

  if (tool === "mermaid") {
    const mermaidSession = session as MermaidInlineAiSession;
    return Boolean(
      !mermaidSession.generating &&
        mermaidSession.hasProposal &&
        !mermaidSession.valid &&
        (mermaidSession.lastValidationError || mermaidSession.error)
    );
  }

  return Boolean(
    !session.generating &&
      "repairAvailable" in session &&
      session.repairAvailable &&
      "proposal" in session &&
      session.proposal.trim() &&
      session.error.trim()
  );
}

export function buildAiSessionViewModel(options: {
  tool: AiSessionViewModel["currentTool"];
  stage: "idle" | "drafting" | "running" | "completed-success" | "completed-error";
  session: ActiveSession | null;
}): AiSessionViewModel {
  const { tool, stage, session } = options;
  const canRepair = canRepairSession(tool, session);
  const panelStage: AiSessionViewModel["panelStage"] = !session
    ? "idle"
    : session.composerMode === "adjust-pending" && stage === "completed-success"
      ? "adjust-pending"
      : stage === "completed-success"
        ? "confirm"
        : stage === "completed-error"
          ? (canRepair ? "failed-repairable" : "failed-nonrepairable")
          : stage === "running"
            ? (session.thinkingText.trim() && !session.hasStreamedContent ? "thinking" : "rendering")
            : "idle";
  const canCompare = !session
    ? false
    : tool === "mermaid"
      ? Boolean(
          (session as MermaidInlineAiSession).mode === "modify" &&
            session.valid &&
            (session as MermaidInlineAiSession).hasProposal &&
            (session as MermaidInlineAiSession).sourceCode.trim() &&
            (session as MermaidInlineAiSession).draft.trim()
        )
      : Boolean(
          "previewApplied" in session &&
            session.previewApplied &&
            session.valid &&
            "proposal" in session &&
            session.proposal.trim()
        );
  const composerEditable = panelStage === "idle" || panelStage === "adjust-pending";
  const confirmMessage = tool === "drawio"
    ? t("drawio.ai.confirm.message")
    : tool === "mindmap"
      ? t("mindmap.ai.confirm.message")
      : t("ai.confirm.message");
  const repairLabel = tool === "drawio"
    ? t("drawio.ai.failed.repair")
    : tool === "mindmap"
      ? t("mindmap.ai.failed.repair")
      : t("ai.inline.repair");
  const compareLabel = !session
    ? ""
    : tool === "drawio"
      ? t(session.compareShowingOriginal ? "drawio.ai.confirm.showingOriginal" : "drawio.ai.confirm.compare")
      : tool === "mindmap"
        ? t(session.compareShowingOriginal ? "mindmap.ai.confirm.showingOriginal" : "mindmap.ai.confirm.compare")
        : t(session.compareShowingOriginal ? "ai.confirm.showingOriginal" : "ai.confirm.compare");

  return {
    currentTool: tool,
    panelStage,
    canGenerate: Boolean(
      session &&
        (session.prompt.trim() || session.inputSources.length) &&
        !session.generating &&
        !session.inputBusy
    ),
    canRepair,
    canCompare,
    composerEditable,
    promptDisabled: Boolean(!composerEditable || session?.generating),
    canManageInputs: Boolean(
      session &&
        !session.generating &&
        !(
          tool !== "mermaid" &&
          "previewApplied" in session &&
          session.previewApplied &&
          session.composerMode !== "adjust-pending"
        )
    ),
    statusTitle: !session
      ? ""
      : panelStage === "thinking"
        ? t("ai.inline.thinking")
        : t(session.statusKey),
    statusMessage: !session
      ? ""
      : panelStage === "confirm" || panelStage === "adjust-pending"
        ? confirmMessage
        : session.error || t(session.statusMessageKey),
    compareLabel,
    confirmMessage,
    repairLabel,
    visibleCodeText: !session
      ? ""
      : tool === "mermaid"
        ? (session as MermaidInlineAiSession).draft || ""
        : "proposal" in session ? session.proposal || "" : "",
    thinkingText: session?.thinkingText.trim() ?? "",
    adjustmentError: session?.adjustmentError ?? ""
  };
}

export function useAiSessionViewModel(shellMode: AiShellMode) {
  const aiStore = useAiStore();

  const currentSession = computed<ActiveSession | null>(() => aiStore.activeContextualSession as ActiveSession | null);
  const currentSessionStage = computed(() => aiStore.activeContextualSessionStage);
  const currentTool = computed(() => aiStore.activeAiKind ?? "mermaid");

  const viewModel = computed<AiSessionViewModel>(() => ({
    ...buildAiSessionViewModel({
      tool: currentTool.value,
      stage: currentSessionStage.value,
      session: currentSession.value
    })
  }));

  return {
    currentSession,
    currentSessionStage,
    currentTool,
    viewModel
  };
}
