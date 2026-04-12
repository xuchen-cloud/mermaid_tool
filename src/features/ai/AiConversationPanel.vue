<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from "vue";
import {
  ArrowDown,
  Bot,
  ChevronDown,
  ChevronUp,
  Copy,
  Link2,
  PanelRight,
  Paperclip,
  RefreshCw,
  RotateCcw,
  Send,
  Undo2,
  Upload,
  X
} from "@lucide/vue";

import Button from "@/ui/components/Button.vue";
import { useAiSessionViewModel } from "@/composables/useAiSessionViewModel";
import { getCurrentLanguage, t } from "@/services/i18n";
import { useAiStore } from "@/stores/ai";
import { useAiComposerStore } from "@/stores/aiComposer";
import { useAiConversationStore } from "@/stores/aiConversation";
import { useAiRuntimeStore } from "@/stores/aiRuntime";
import { useDocumentStore } from "@/stores/document";
import { useUiStore } from "@/stores/ui";
import type {
  AiArtifactVersion,
  AiExecutionPlanSnapshot,
  AiConversationMessage,
  AiCopilotPanelView,
  AiInputSourceSummary,
  AiRun,
  AiShellMode,
  AiToolInvocation,
  DrawioAiSession,
  MermaidInlineAiSession,
  MindmapAiSession
} from "@/types/workbench";

const props = defineProps<{
  mode: "floating" | "dock";
}>();

type SharedPanelStage =
  | "idle"
  | "thinking"
  | "rendering"
  | "confirm"
  | "failed-repairable"
  | "failed-nonrepairable"
  | "adjust-pending";
type ActiveSession = MermaidInlineAiSession | DrawioAiSession | MindmapAiSession;
type ToolInvocationDisplayItem = {
  key: string;
  title: string;
  status: string;
  detail: string;
};

const aiStore = useAiStore();
const composerStore = useAiComposerStore();
const conversationStore = useAiConversationStore();
const runtimeStore = useAiRuntimeStore();
const documentStore = useDocumentStore();
const uiStore = useUiStore();

const fileInputRef = ref<HTMLInputElement | null>(null);
const timelineRef = ref<HTMLElement | null>(null);
const liveBubbleContentRef = ref<HTMLElement | null>(null);
const liveReasoningPreRef = ref<HTMLElement | null>(null);
const liveArtifactPreRef = ref<HTMLElement | null>(null);
const urlDraft = ref("");
const showUrlInput = ref(false);
const copiedTarget = ref("");
const hasUnseenLatest = ref(false);
const liveBubbleStickToBottom = ref(true);
const liveReasoningStickToBottom = ref(true);
const liveArtifactStickToBottom = ref(true);
const expandedBlockState = ref<Record<string, boolean>>({});

const COLLAPSIBLE_LINE_THRESHOLD = 18;
const COLLAPSIBLE_CHAR_THRESHOLD = 1400;
const COLLAPSED_PREVIEW_LINES = 10;
const COLLAPSED_PREVIEW_CHARS = 820;
const MESSAGE_GROUP_WINDOW_MS = 5 * 60 * 1000;

const shellMode = computed<AiShellMode>(() => (props.mode === "dock" ? "copilot" : "floating"));
const { currentSession, currentSessionStage, currentTool, viewModel } = useAiSessionViewModel(shellMode.value);
const scopeKey = computed(() =>
  conversationStore.activeScopeKey ||
  `${conversationStore.activeTool ?? "mermaid"}:${documentStore.snapshot.path || "__temporary__"}`
);
const panelView = computed<AiCopilotPanelView>({
  get() {
    return props.mode === "dock"
      ? uiStore.getAiCopilotPanelView(scopeKey.value)
      : "dialogue";
  },
  set(nextValue) {
    if (props.mode !== "dock") {
      return;
    }
    uiStore.setAiCopilotPanelView(scopeKey.value, nextValue);
  }
});
const activeConversation = computed(() => conversationStore.activeConversation);
const activeMessages = computed(() => conversationStore.activeMessages);
const activeVersions = computed(() => conversationStore.activeVersions);
const activeRunsById = computed<Record<string, AiRun>>(() =>
  Object.fromEntries(
    (conversationStore.activeRuns ?? []).map((run) => [run.id, run])
  ) as Record<string, AiRun>
);
const currentSessionIsMermaid = computed(() => currentTool.value === "mermaid");
const sharedPanelStage = computed<SharedPanelStage>(() => viewModel.value.panelStage);
const sharedStateVisible = computed(() => sharedPanelStage.value !== "idle");
const sharedCompareLabel = computed(() => viewModel.value.compareLabel);
const sharedConfirmMessage = computed(() => viewModel.value.confirmMessage);
const sharedRepairLabel = computed(() => viewModel.value.repairLabel);
const sharedStatusTitle = computed(() => viewModel.value.statusTitle);
const sharedStatusMessage = computed(() => viewModel.value.statusMessage);
const sharedThinkingText = computed(() => viewModel.value.thinkingText);
const sharedStateCodeText = computed(() => viewModel.value.visibleCodeText);
const sharedAdjustmentError = computed(() => viewModel.value.adjustmentError);
const composerEditable = computed(() => viewModel.value.composerEditable);
const promptDisabled = computed(() => Boolean(viewModel.value.promptDisabled || composerStore.inputBusy));
const canManageInputs = computed(() => viewModel.value.canManageInputs);
const visibleMessages = computed(() =>
  activeMessages.value.filter((message) => message.role !== "system" || message.text.trim() !== "closed_without_apply")
);
const drawioRunStatusById = computed<Record<string, string>>(() => {
  const statusById: Record<string, string> = {};

  for (const run of activeConversation.value?.runs ?? []) {
    if (run.id) {
      statusById[run.id] = run.status ?? "";
    }
  }

  return statusById;
});
const drawioPreviewAttachmentByRunId = computed<Record<string, AiConversationMessage["attachments"][number]>>(() => {
  const attachmentByRunId: Record<string, AiConversationMessage["attachments"][number]> = {};

  for (const message of activeMessages.value) {
    if (!message.runId) {
      continue;
    }

    const previewAttachment = getMessagePreviewAttachment(message);
    if (previewAttachment) {
      attachmentByRunId[message.runId] = previewAttachment;
    }
  }

  return attachmentByRunId;
});
const titleText = computed(() =>
  documentStore.snapshot.name || activeConversation.value?.conversation.title || t("ai.copilot.defaultTitle")
);
const subtitleText = computed(() => {
  if (documentStore.snapshot.kind === "drawio-file") {
    return t("ai.copilot.subtitle.drawio");
  }
  if (documentStore.snapshot.kind === "mindmap-file") {
    return t("ai.copilot.subtitle.mindmap");
  }
  return t("ai.copilot.subtitle.mermaid");
});
const canRun = computed(() =>
  aiStore.isConfigured &&
  Boolean(conversationStore.activeConversationId) &&
  Boolean(composerStore.prompt.trim() || composerStore.inputSources.length) &&
  !runtimeStore.activeRuntime.pending &&
  composerEditable.value &&
  !composerStore.inputBusy &&
  !currentSession.value?.generating
);
const liveRunVisible = computed(() => {
  const status = runtimeStore.activeRuntime.status;
  return runtimeStore.activeRuntime.pending ||
    runtimeStore.activeRuntime.finalizing ||
    status === "failed" ||
    status === "cancelled";
});
const liveRunText = computed(() =>
  runtimeStore.activeRuntime.content || runtimeStore.activeRuntime.artifact || ""
);
const liveRunError = computed(() =>
  runtimeStore.activeRuntime.validationError || runtimeStore.activeRuntime.error || ""
);
const liveToolInvocations = computed(() => runtimeStore.activeRuntime.toolInvocations ?? []);
const liveToolDisplayItems = computed(() => buildToolInvocationDisplayItems(liveToolInvocations.value));
const liveExecutionPlan = computed<AiExecutionPlanSnapshot | null>(() => {
  if (runtimeStore.activeRuntime.executionPlan) {
    return runtimeStore.activeRuntime.executionPlan;
  }

  return normalizeExecutionPlanSnapshot(
    activeRunsById.value[runtimeStore.activeRuntime.runId]?.executionPlanSnapshot ?? null
  );
});
const liveExecutionReasons = computed(() => formatExecutionReasons(liveExecutionPlan.value));
const liveExecutionVisible = computed(() => Boolean(liveExecutionPlan.value || liveToolInvocations.value.length));
const liveStepsTitle = computed(() =>
  liveExecutionPlan.value ? t("ai.copilot.plan.title") : t("ai.copilot.tools.title")
);
const liveExecutionReasonSummary = computed(() =>
  truncateInlinePreview(liveExecutionReasons.value.join(" · "), 180)
);
const liveReasoningText = computed(() => {
  const runtimeReasoning = runtimeStore.activeRuntime.reasoning.trim();
  if (runtimeReasoning) {
    return runtimeReasoning;
  }

  if (sharedPanelStage.value === "thinking") {
    return sharedThinkingText.value;
  }

  return "";
});
const liveArtifactText = computed(() => {
  if (liveRunText.value.trim()) {
    return liveRunText.value;
  }

  if (
    (sharedPanelStage.value === "rendering" ||
      sharedPanelStage.value === "failed-repairable" ||
      sharedPanelStage.value === "failed-nonrepairable") &&
    sharedStateCodeText.value.trim()
  ) {
    return sharedStateCodeText.value;
  }

  return "";
});
const previewNotice = computed(() => {
  if (runtimeStore.activeRuntime.pending && aiStore.activePendingArtifact?.kind === "success") {
    return t("ai.copilot.notice.refining");
  }

  return "";
});
const autoScrollEnabled = computed(() => uiStore.getAiCopilotAutoScroll(scopeKey.value));
const versionCountLabel = computed(() => formatVersionCount(activeVersions.value.length));
const dockViewStatusLabel = computed(() =>
  panelView.value === "versions" ? versionCountLabel.value : t("ai.copilot.status.liveThread")
);
const dialogueSignature = computed(() =>
  [
    conversationStore.activeConversationId,
    visibleMessages.value.map((message) => `${message.id}:${message.text.length}:${message.error.length}`).join("|"),
    runtimeStore.activeRuntime.runId,
    runtimeStore.activeRuntime.pending ? "1" : "0",
    runtimeStore.activeRuntime.finalizing ? "1" : "0",
    runtimeStore.activeRuntime.status,
    liveToolInvocations.value.length,
    liveReasoningText.value.length,
    liveArtifactText.value.length,
    liveRunError.value.length,
    sharedPanelStage.value,
    sharedStatusMessage.value.length,
    sharedAdjustmentError.value.length,
    panelView.value
  ].join("::")
);

onMounted(() => {
  void runtimeStore.ensureEventListener();
  void conversationStore.ensureActiveFileConversations();
});

function formatTimestamp(timestamp?: number | null) {
  if (!timestamp) {
    return "";
  }

  try {
    return new Intl.DateTimeFormat(getCurrentLanguage(), {
      month: "numeric",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit"
    }).format(new Date(timestamp));
  } catch {
    return "";
  }
}

function formatMessageTimestamp(timestamp?: number | null) {
  if (!timestamp) {
    return "";
  }

  try {
    const date = new Date(timestamp);
    const now = new Date();
    const sameDay = date.toDateString() === now.toDateString();

    return new Intl.DateTimeFormat(getCurrentLanguage(), sameDay
      ? {
          hour: "2-digit",
          minute: "2-digit"
        }
      : {
          month: "numeric",
          day: "numeric",
          hour: "2-digit",
          minute: "2-digit"
        }).format(date);
  } catch {
    return "";
  }
}

function resolveSourceKindLabel(source: AiInputSourceSummary) {
  if (source.kind === "image") {
    return t("ai.input.kind.image");
  }

  if (source.kind === "pdf") {
    return t("ai.input.kind.pdf");
  }

  if (source.kind === "url") {
    return t("ai.input.kind.url");
  }

  return t("ai.input.kind.text");
}

function resolveSourceDetail(source: AiInputSourceSummary) {
  if (source.sourceUri) {
    return source.sourceUri;
  }
  if (typeof source.charCount === "number" && Number.isFinite(source.charCount)) {
    return t("ai.input.charCount", { count: source.charCount });
  }
  return resolveSourceKindLabel(source);
}

function isNearBottom(element: HTMLElement, threshold = 40) {
  return element.scrollHeight - element.scrollTop - element.clientHeight <= threshold;
}

function handleTimelineScroll() {
  if (!timelineRef.value) {
    return;
  }

  const shouldFollow = isNearBottom(timelineRef.value, 56);
  uiStore.setAiCopilotAutoScroll(scopeKey.value, shouldFollow);
  if (shouldFollow) {
    hasUnseenLatest.value = false;
  }
}

function handleLiveBubbleScroll() {
  if (!liveBubbleContentRef.value) {
    return;
  }

  liveBubbleStickToBottom.value = isNearBottom(liveBubbleContentRef.value, 12);
}

function handleLivePreScroll(target: "reasoning" | "artifact") {
  const element = target === "reasoning" ? liveReasoningPreRef.value : liveArtifactPreRef.value;
  if (!element) {
    return;
  }

  const shouldStick = isNearBottom(element, 12);
  if (target === "reasoning") {
    liveReasoningStickToBottom.value = shouldStick;
    return;
  }

  liveArtifactStickToBottom.value = shouldStick;
}

function scrollElementToBottom(element: HTMLElement | null) {
  if (!element) {
    return;
  }

  element.scrollTop = element.scrollHeight;
}

function syncLiveCardScrollPositions() {
  if (liveBubbleStickToBottom.value) {
    scrollElementToBottom(liveBubbleContentRef.value);
  }
  if (liveReasoningStickToBottom.value) {
    scrollElementToBottom(liveReasoningPreRef.value);
  }
  if (liveArtifactStickToBottom.value) {
    scrollElementToBottom(liveArtifactPreRef.value);
  }
}

async function scrollDialogueToLatest() {
  await nextTick();
  if (timelineRef.value) {
    timelineRef.value.scrollTop = timelineRef.value.scrollHeight;
  }
  scrollElementToBottom(liveBubbleContentRef.value);
  scrollElementToBottom(liveReasoningPreRef.value);
  scrollElementToBottom(liveArtifactPreRef.value);
  uiStore.setAiCopilotAutoScroll(scopeKey.value, true);
  liveBubbleStickToBottom.value = true;
  liveReasoningStickToBottom.value = true;
  liveArtifactStickToBottom.value = true;
  hasUnseenLatest.value = false;
}

function formatSystemMessage(message: AiConversationMessage) {
  const text = message.text.trim();
  if (text.startsWith("based_on_version ")) {
    const versionId = text.split(/\s+/)[1] ?? "";
    return t("ai.copilot.system.restoredVersion", { versionId: versionId.slice(-6) });
  }
  if (text === "artifact_applied") {
    return t("ai.copilot.system.artifactApplied");
  }
  return text.replaceAll("_", " ");
}

function normalizeExecutionPlanSnapshot(snapshot: Record<string, unknown> | null | undefined) {
  if (!snapshot || typeof snapshot !== "object" || typeof snapshot.executionPlanId !== "string") {
    return null;
  }

  return snapshot as unknown as AiExecutionPlanSnapshot;
}

function getRunRecord(runId?: string | null) {
  if (!runId) {
    return null;
  }

  return activeRunsById.value[runId] ?? null;
}

function getMessageExecutionPlan(message: AiConversationMessage) {
  return normalizeExecutionPlanSnapshot(getRunRecord(message.runId)?.executionPlanSnapshot ?? null);
}

function normalizeToolInvocations(value: unknown) {
  if (!Array.isArray(value)) {
    return [] as AiToolInvocation[];
  }

  return value.filter((entry) => {
    return entry && typeof entry === "object" && typeof (entry as AiToolInvocation).tool === "string";
  }) as AiToolInvocation[];
}

function getMessageToolInvocations(message: AiConversationMessage) {
  const requestMeta = getRunRecord(message.runId)?.requestMeta;
  if (!requestMeta || typeof requestMeta !== "object") {
    return [] as AiToolInvocation[];
  }

  return normalizeToolInvocations((requestMeta as Record<string, unknown>).toolInvocations);
}

function getMessageToolDisplayItems(message: AiConversationMessage) {
  return buildToolInvocationDisplayItems(getMessageToolInvocations(message));
}

function formatExecutionSelectionMode(plan: AiExecutionPlanSnapshot | null) {
  if (!plan) {
    return "";
  }

  return t(`drawio.ai.plan.selectionMode.${plan.selectionMode ?? "none"}`);
}

function resolveSkillTitles(skillIds: string[]) {
  const byId = new Map(aiStore.aiSkills.map((skill) => [skill.id, skill.title]));
  return skillIds.map((skillId) => byId.get(skillId) || `/${skillId}`);
}

function resolveLibraryTitles(libraryIds: string[]) {
  const byId = new Map(
    aiStore.shapeLibraryPacks.map((pack) => [pack.id, pack.aliases[0] || pack.id])
  );
  return libraryIds.map((libraryId) => byId.get(libraryId) || libraryId);
}

function formatExecutionReasons(plan: AiExecutionPlanSnapshot | null) {
  return (plan?.reason ?? [])
    .map((entry) => String(entry?.value ?? "").trim())
    .filter(Boolean);
}

function truncateInlinePreview(text: string, maxLength = 140) {
  const normalized = String(text ?? "").trim();
  if (!normalized || normalized.length <= maxLength) {
    return normalized;
  }

  return `${normalized.slice(0, Math.max(0, maxLength - 1)).trimEnd()}…`;
}

function summarizeObjectEntries(value: Record<string, unknown> | null | undefined, label: string) {
  if (!value || !Object.keys(value).length) {
    return "";
  }

  const preview = Object.entries(value)
    .slice(0, 3)
    .map(([key, entry]) => `${key}: ${formatToolValue(entry)}`)
    .join(" · ");
  const suffix = Object.keys(value).length > 3 ? " …" : "";
  return `${label}: ${preview}${suffix}`;
}

function formatToolValue(value: unknown) {
  if (Array.isArray(value)) {
    return value.length
      ? t("ai.copilot.tools.items", { count: value.length })
      : t("ai.copilot.tools.empty");
  }

  if (value && typeof value === "object") {
    return t("ai.copilot.tools.fields", {
      count: Object.keys(value as Record<string, unknown>).length
    });
  }

  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed.length > 80 ? `${trimmed.slice(0, 77)}…` : trimmed;
  }

  if (value == null) {
    return t("ai.copilot.tools.empty");
  }

  return String(value);
}

function formatToolInvocationName(tool: string) {
  return String(tool ?? "")
    .trim()
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ");
}

function normalizeToolInvocationName(tool: string) {
  return formatToolInvocationName(tool).toLowerCase();
}

function formatToolInvocationStatus(status: string) {
  const normalizedStatus = String(status ?? "").trim().toLowerCase();
  if (normalizedStatus.includes("fail")) {
    return t("ai.copilot.tools.status.failed");
  }
  if (normalizedStatus.includes("complete")) {
    return t("ai.copilot.tools.status.completed");
  }
  return t("ai.copilot.tools.status.started");
}

function isLookupShapeLibraryInvocation(invocation: AiToolInvocation) {
  return normalizeToolInvocationName(invocation.tool) === "lookup shape library";
}

function resolveCombinedToolInvocationStatus(invocations: AiToolInvocation[]) {
  const statuses = invocations.map((invocation) => String(invocation.status ?? "").trim().toLowerCase());
  if (statuses.some((status) => status.includes("fail"))) {
    return "failed";
  }

  if (statuses.some((status) => !status.includes("complete"))) {
    return "started";
  }

  return "completed";
}

function formatToolInvocationSummary(invocation: AiToolInvocation) {
  return [
    invocation.reason,
    summarizeObjectEntries(invocation.arguments ?? null, t("ai.copilot.tools.args")),
    summarizeObjectEntries(invocation.result ?? null, t("ai.copilot.tools.result")),
    invocation.error ? `${t("ai.copilot.tools.error")}: ${invocation.error}` : ""
  ]
    .filter(Boolean)
    .join(" · ");
}

function resolveToolInvocationTone(status: string) {
  const normalizedStatus = String(status ?? "").trim().toLowerCase();
  if (normalizedStatus.includes("fail")) {
    return "text-danger border-[color:color-mix(in_srgb,var(--color-danger)_18%,var(--color-border))] bg-[color:color-mix(in_srgb,var(--color-danger)_8%,var(--color-bg))]";
  }
  if (normalizedStatus.includes("completed")) {
    return "text-success border-[color:color-mix(in_srgb,var(--color-success)_18%,var(--color-border))] bg-[color:color-mix(in_srgb,var(--color-success)_8%,var(--color-bg))]";
  }
  return "text-accent border-[color:color-mix(in_srgb,var(--color-accent)_18%,var(--color-border))] bg-[color:color-mix(in_srgb,var(--color-accent)_8%,var(--color-bg))]";
}

function buildToolInvocationDisplayItems(invocations: AiToolInvocation[]) {
  const items: ToolInvocationDisplayItem[] = [];
  let mergedLookupRendered = false;

  invocations.forEach((invocation, index) => {
    if (isLookupShapeLibraryInvocation(invocation)) {
      if (mergedLookupRendered) {
        return;
      }

      const groupedInvocations = invocations.filter(isLookupShapeLibraryInvocation);
      items.push({
        key: `lookup-shape-library:${groupedInvocations.length}:${index}`,
        title: formatToolInvocationName(invocation.tool),
        status: resolveCombinedToolInvocationStatus(groupedInvocations),
        detail: ""
      });
      mergedLookupRendered = true;
      return;
    }

    items.push({
      key: `tool:${invocation.tool}:${invocation.status}:${index}`,
      title: formatToolInvocationName(invocation.tool),
      status: invocation.status,
      detail: formatToolInvocationSummary(invocation)
    });
  });

  return items;
}

function isSystemMessage(message: AiConversationMessage) {
  return message.role === "system";
}

function isUserMessage(message: AiConversationMessage) {
  return message.role === "user";
}

function areMessagesGrouped(previous?: AiConversationMessage | null, next?: AiConversationMessage | null) {
  if (!previous || !next) {
    return false;
  }

  if (previous.role !== next.role || isSystemMessage(previous) || isSystemMessage(next)) {
    return false;
  }

  if (!previous.createdAt || !next.createdAt) {
    return true;
  }

  return Math.abs(next.createdAt - previous.createdAt) <= MESSAGE_GROUP_WINDOW_MS;
}

function isGroupedWithPrevious(index: number) {
  return areMessagesGrouped(visibleMessages.value[index - 1], visibleMessages.value[index]);
}

function isGroupedWithNext(index: number) {
  return areMessagesGrouped(visibleMessages.value[index], visibleMessages.value[index + 1]);
}

function shouldShowMessageTimestamp(index: number) {
  return !isGroupedWithNext(index);
}

function getAssistantTitle() {
  if (conversationStore.activeTool === "drawio") {
    return t("ai.copilot.assistant.drawio");
  }
  if (conversationStore.activeTool === "mindmap") {
    return t("ai.copilot.assistant.mindmap");
  }
  return t("ai.copilot.assistant.mermaid");
}

function getVersionBody(version: AiArtifactVersion) {
  return version.validationError || version.canonicalContent || version.content;
}

function isDrawioAssistantXmlMessage(message: AiConversationMessage | null | undefined) {
  if (!message || message.role !== "assistant" || currentTool.value !== "drawio") {
    return false;
  }

  return /^<mxfile\b/i.test(String(message.text ?? "").trimStart());
}

function isSuccessfulDrawioPreviewStatus(status?: string | null) {
  const normalizedStatus = String(status ?? "").trim().toLowerCase();
  return normalizedStatus !== "failed" &&
    normalizedStatus !== "cancelled" &&
    normalizedStatus !== "completed-error";
}

function canShowMessagePreview(message: AiConversationMessage) {
  if (!isDrawioAssistantXmlMessage(message) || String(message.error ?? "").trim()) {
    return false;
  }

  if (!message.runId) {
    return true;
  }

  return isSuccessfulDrawioPreviewStatus(drawioRunStatusById.value[message.runId]);
}

function getMessagePreviewAttachment(message: AiConversationMessage) {
  if (!canShowMessagePreview(message)) {
    return null;
  }

  return message.attachments.find((attachment) => attachment.kind === "image" && attachment.previewDataUrl) ?? null;
}

function getStoredDrawioPreviewAttachment(message: AiConversationMessage) {
  if (!isDrawioAssistantXmlMessage(message)) {
    return null;
  }

  return message.attachments.find((attachment) => attachment.kind === "image" && attachment.previewDataUrl) ?? null;
}

function getMessageSupplementaryAttachments(message: AiConversationMessage) {
  const previewAttachment = getStoredDrawioPreviewAttachment(message);
  return previewAttachment
    ? message.attachments.filter((attachment) => attachment.id !== previewAttachment.id)
    : message.attachments;
}

function getVersionPreviewAttachment(version: AiArtifactVersion) {
  if (!version.valid || !version.runId) {
    return null;
  }

  return drawioPreviewAttachmentByRunId.value[version.runId] ?? null;
}

function countLines(text: string) {
  if (!text) {
    return 0;
  }

  return text.split(/\r?\n/).length;
}

function formatCompactCount(value: number) {
  if (value >= 1000) {
    const compact = value >= 10000 ? Math.round(value / 1000) : Number((value / 1000).toFixed(1));
    return `${compact}`.replace(/\.0$/, "") + "k";
  }

  return `${value}`;
}

function formatLineCount(value: number) {
  return t(
    value === 1 ? "ai.copilot.content.line.one" : "ai.copilot.content.line.other",
    { count: formatCompactCount(value) }
  );
}

function formatVersionCount(value: number) {
  return t(
    value === 1 ? "ai.copilot.versions.count.one" : "ai.copilot.versions.count.other",
    { count: value }
  );
}

function formatAttachedSourceCount(value: number) {
  return t(
    value === 1 ? "ai.copilot.sourceCount.one" : "ai.copilot.sourceCount.other",
    { count: value }
  );
}

function describeContent(text: string) {
  const lineCount = countLines(text);
  const charCount = text.length;
  return t("ai.copilot.content.summary", {
    lines: formatLineCount(lineCount),
    chars: t("ai.input.charCount", { count: formatCompactCount(charCount) })
  });
}

function shouldCollapseContent(text: string) {
  return countLines(text) > COLLAPSIBLE_LINE_THRESHOLD || text.length > COLLAPSIBLE_CHAR_THRESHOLD;
}

function getCollapsedPreview(text: string) {
  const normalized = text.replace(/\r\n/g, "\n").trimEnd();
  if (!normalized) {
    return "";
  }

  const lines = normalized.split("\n");
  let preview = lines.slice(0, COLLAPSED_PREVIEW_LINES).join("\n");
  let truncated = lines.length > COLLAPSED_PREVIEW_LINES;

  if (preview.length > COLLAPSED_PREVIEW_CHARS) {
    preview = preview.slice(0, COLLAPSED_PREVIEW_CHARS);
    truncated = true;
  }

  preview = preview.trimEnd();
  return truncated ? `${preview}\n…` : preview;
}

function shouldHideCollapsedPreview(text: string) {
  const normalized = String(text ?? "").trimStart();
  return currentTool.value === "drawio" && /^<mxfile\b/i.test(normalized);
}

function isBlockExpanded(blockKey: string) {
  return Boolean(expandedBlockState.value[blockKey]);
}

function toggleBlockExpanded(blockKey: string) {
  expandedBlockState.value = {
    ...expandedBlockState.value,
    [blockKey]: !expandedBlockState.value[blockKey]
  };
}

function getMessageBlockKey(messageId: string) {
  return `message:${messageId}`;
}

function getVersionBlockKey(versionId: string) {
  return `version:${versionId}`;
}

async function triggerFilePicker() {
  fileInputRef.value?.click();
}

async function onFilesSelected(event: Event) {
  const input = event.target as HTMLInputElement | null;
  if (!input?.files?.length) {
    return;
  }

  await composerStore.addInputFiles(input.files);
  input.value = "";
}

async function addUrl() {
  if (!urlDraft.value.trim()) {
    return;
  }

  await composerStore.addInputUrl(urlDraft.value);
  urlDraft.value = "";
  showUrlInput.value = false;
}

async function send(stage: "generate" | "repair" = "generate") {
  await runtimeStore.startConversationRun(stage, shellMode.value);
}

async function acceptSharedState() {
  await aiStore.acceptActiveContextualSession();
}

async function rejectSharedState() {
  await aiStore.rejectActiveContextualSession();
}

async function repairSharedState() {
  await aiStore.repairActiveContextualSession();
}

function adjustSharedState() {
  aiStore.adjustActiveContextualSession();
}

async function toggleSharedCompare() {
  await aiStore.toggleActiveContextualComparePreview();
}

async function restoreVersion(versionId: string) {
  await runtimeStore.restoreVersion(versionId);
  panelView.value = "dialogue";
  await scrollDialogueToLatest();
}

async function undoRestore() {
  const undone = await runtimeStore.undoLastRestoreForCurrentFile();
  if (undone) {
    await scrollDialogueToLatest();
  }
}

async function copyText(target: string, text: string) {
  if (!text.trim()) {
    return;
  }

  await navigator.clipboard.writeText(text);
  copiedTarget.value = target;
  window.setTimeout(() => {
    if (copiedTarget.value === target) {
      copiedTarget.value = "";
    }
  }, 1400);
}

async function copyVersion(version: AiArtifactVersion) {
  await copyText(`version:${version.id}`, getVersionBody(version));
}

function closeFloating() {
  void aiStore.closeFloatingAiForCurrentFile();
}

function openFloating() {
  void aiStore.switchAiShellForCurrentFile("floating");
}

function closeDock() {
  aiStore.closeDockAiForCurrentFile();
}

watch(
  () => [props.mode, uiStore.aiDockOpen, sharedPanelStage.value],
  ([mode, dockOpen, stage]) => {
    if (mode !== "dock" || !dockOpen || stage === "idle" || panelView.value === "dialogue") {
      return;
    }

    panelView.value = "dialogue";
  },
  { immediate: true }
);

watch(
  () => scopeKey.value,
  () => {
    uiStore.setAiCopilotAutoScroll(scopeKey.value, true);
    hasUnseenLatest.value = false;
    liveBubbleStickToBottom.value = true;
    liveReasoningStickToBottom.value = true;
    liveArtifactStickToBottom.value = true;
    expandedBlockState.value = {};
  },
  { immediate: true }
);

watch(
  dialogueSignature,
  async () => {
    if (panelView.value !== "dialogue") {
      return;
    }

    await nextTick();
    if (autoScrollEnabled.value) {
      await scrollDialogueToLatest();
      return;
    }

    hasUnseenLatest.value = true;
    syncLiveCardScrollPositions();
  }
);

watch(
  () => [
    conversationStore.activeTool,
    conversationStore.activeConversationId,
    activeMessages.value.map((message) => `${message.id}:${message.attachments.length}:${message.text.length}`).join("|")
  ],
  () => {
    if (conversationStore.activeTool !== "drawio" || !conversationStore.activeConversationId) {
      return;
    }

    void runtimeStore.ensureDrawioPreviewAttachmentsForActiveConversation();
  },
  { immediate: true }
);
</script>

<template>
  <section
    :class="[
      'flex min-h-0 min-w-0 flex-col overflow-hidden bg-[color:color-mix(in_srgb,var(--color-bg-subtle)_70%,var(--color-bg))]',
      props.mode === 'floating'
        ? 'h-[min(78vh,720px)] w-[min(420px,calc(100vw-32px))] rounded-[var(--radius-12)] border border-border shadow-lg'
        : 'h-full w-full'
    ]"
  >
    <header class="border-b border-border bg-[color:color-mix(in_srgb,var(--color-bg-subtle)_88%,var(--color-bg))]">
      <div class="flex items-start justify-between gap-3 px-3 py-2.5">
        <div class="min-w-0">
          <p class="text-caption uppercase tracking-[0.14em] text-text-soft">
            {{ props.mode === "dock" ? t("ai.copilot.title.dock") : t("ai.copilot.title.floating") }}
          </p>
          <p class="truncate text-[15px] font-semibold leading-5 text-text">{{ titleText }}</p>
          <p class="truncate text-[11px] leading-4 text-text-soft">{{ subtitleText }}</p>
        </div>

        <div class="flex shrink-0 items-center gap-2">
          <button
            v-if="props.mode === 'dock'"
            type="button"
            class="inline-flex h-8 w-8 items-center justify-center rounded-[var(--radius-8)] border border-border bg-bg text-text-soft transition-[background-color,color,border-color,box-shadow] duration-160 ease-[var(--ease-soft)] hover:border-border-strong hover:bg-bg-subtle hover:text-text"
            :title="t('ai.copilot.header.openFloating')"
            :aria-label="t('ai.copilot.header.openFloating')"
            @click="openFloating"
          >
            <PanelRight class="h-4 w-4 rotate-180" />
          </button>

          <button
            type="button"
            class="inline-flex h-8 w-8 items-center justify-center rounded-[var(--radius-8)] border border-border bg-bg text-text-soft transition-[background-color,color,border-color,box-shadow] duration-160 ease-[var(--ease-soft)] hover:border-border-strong hover:bg-bg-subtle hover:text-text"
            :title="props.mode === 'dock' ? t('ai.copilot.header.closeDock') : t('common.close')"
            :aria-label="props.mode === 'dock' ? t('ai.copilot.header.closeDock') : t('common.close')"
            @click="props.mode === 'dock' ? closeDock() : closeFloating()"
          >
            <X class="h-4 w-4" />
          </button>
        </div>
      </div>

      <div
        v-if="props.mode === 'dock'"
        class="flex items-center justify-between gap-3 border-t border-[color:color-mix(in_srgb,var(--color-border)_72%,transparent)] px-3 py-2"
      >
        <div
          class="inline-flex items-center rounded-[var(--radius-8)] border border-border bg-[color:color-mix(in_srgb,var(--color-bg)_74%,var(--color-bg-subtle))] p-0.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.72)]"
          role="tablist"
          :aria-label="t('ai.copilot.tabs.aria')"
        >
          <button
            type="button"
            role="tab"
            :aria-selected="panelView === 'dialogue'"
            :class="[
              'inline-flex min-w-[96px] items-center justify-center rounded-[var(--radius-6)] px-3 py-1.5 text-ui font-medium transition-[background-color,color,box-shadow] duration-160 ease-[var(--ease-soft)]',
              panelView === 'dialogue'
                ? 'bg-bg text-text shadow-[0_1px_2px_rgba(15,15,15,0.06)]'
                : 'text-text-soft hover:bg-[color:color-mix(in_srgb,var(--color-bg-hover)_32%,transparent)] hover:text-text'
            ]"
            @click="panelView = 'dialogue'"
          >
            {{ t("ai.copilot.tabs.dialogue") }}
          </button>
          <button
            type="button"
            role="tab"
            :aria-selected="panelView === 'versions'"
            :class="[
              'inline-flex min-w-[96px] items-center justify-center rounded-[var(--radius-6)] px-3 py-1.5 text-ui font-medium transition-[background-color,color,box-shadow] duration-160 ease-[var(--ease-soft)]',
              panelView === 'versions'
                ? 'bg-bg text-text shadow-[0_1px_2px_rgba(15,15,15,0.06)]'
                : 'text-text-soft hover:bg-[color:color-mix(in_srgb,var(--color-bg-hover)_32%,transparent)] hover:text-text'
            ]"
            @click="panelView = 'versions'"
          >
            {{ t("ai.copilot.tabs.versions") }}
          </button>
        </div>

        <span class="shrink-0 rounded-full border border-border bg-bg px-2.5 py-1 text-[11px] text-text-soft">
          {{ dockViewStatusLabel }}
        </span>
      </div>
    </header>

    <div class="flex min-h-0 flex-1 flex-col overflow-hidden">
      <div
        v-if="runtimeStore.activeRestoreUndo"
        class="flex items-center justify-between gap-3 border-b border-[color:color-mix(in_srgb,var(--color-accent)_18%,var(--color-border))] bg-[color:color-mix(in_srgb,var(--color-accent)_6%,var(--color-bg))] px-3 py-2"
      >
        <div class="flex min-w-0 items-center gap-3">
          <div class="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[var(--radius-8)] border border-[color:color-mix(in_srgb,var(--color-accent)_18%,var(--color-border))] bg-bg text-text-soft">
            <Undo2 class="h-4 w-4" />
          </div>
          <div class="min-w-0">
            <p class="truncate text-ui font-medium text-text">{{ t("ai.copilot.undo.title") }}</p>
            <p class="truncate text-[11px] text-text-soft">{{ t("ai.copilot.undo.description") }}</p>
          </div>
        </div>
        <Button
          variant="ghost"
          size="sm"
          @click="undoRestore"
        >
          <Undo2 class="h-4 w-4" />
          {{ t("ai.copilot.undo.action") }}
        </Button>
      </div>

      <div
        v-if="previewNotice"
        class="border-b border-border bg-[color:color-mix(in_srgb,var(--color-warning)_8%,var(--color-bg))] px-3 py-2 text-[12px] leading-5 text-text"
      >
        {{ previewNotice }}
      </div>

      <template v-if="panelView === 'dialogue'">
        <div class="relative min-h-0 flex-1 overflow-hidden">
          <div
            ref="timelineRef"
            class="h-full overflow-y-auto px-3 py-3"
            @scroll="handleTimelineScroll"
          >
            <template v-if="sharedStateVisible || visibleMessages.length || liveRunVisible">
              <template
                v-for="(message, index) in visibleMessages"
                :key="message.id"
              >
                <div
                  v-if="isSystemMessage(message)"
                  class="flex items-center gap-2 py-2"
                >
                  <div class="h-px flex-1 bg-border" />
                  <div class="max-w-[78%] truncate rounded-full border border-border bg-bg px-2.5 py-1 text-[11px] text-text-soft">
                    {{ formatSystemMessage(message) }}
                  </div>
                  <div class="h-px flex-1 bg-border" />
                </div>

                <div
                  v-else
                  :class="[
                    'flex flex-col',
                    isUserMessage(message) ? 'items-end' : 'items-start',
                    index === 0 ? 'mt-0' : (isGroupedWithPrevious(index) ? 'mt-1' : 'mt-3')
                  ]"
                >
                  <article
                    :class="[
                      'max-w-[86%] min-w-0 border px-3 shadow-[0_1px_0_rgba(255,255,255,0.52)]',
                      isUserMessage(message)
                        ? 'rounded-[16px] rounded-tr-[10px] border-[color:color-mix(in_srgb,var(--color-accent)_18%,var(--color-border))] bg-[color:color-mix(in_srgb,var(--color-accent)_6%,var(--color-bg))] py-1.5'
                        : 'rounded-[16px] rounded-tl-[10px] border-border bg-bg py-2.5',
                      isUserMessage(message) && isGroupedWithPrevious(index) ? 'rounded-tr-[6px]' : '',
                      isUserMessage(message) && isGroupedWithNext(index) ? 'rounded-br-[6px]' : '',
                      !isUserMessage(message) && isGroupedWithPrevious(index) ? 'rounded-tl-[6px]' : '',
                      !isUserMessage(message) && isGroupedWithNext(index) ? 'rounded-bl-[6px]' : ''
                    ]"
                  >
                    <p
                      v-if="isUserMessage(message)"
                      class="whitespace-pre-wrap break-words text-[13px] leading-[1.5] text-text"
                    >
                      {{ message.text }}
                    </p>

                    <div
                      v-else
                      class="space-y-2"
                    >
                      <div
                        v-if="getMessageExecutionPlan(message)"
                        class="rounded-[var(--radius-8)] border border-[color:color-mix(in_srgb,var(--color-accent)_14%,var(--color-border))] bg-[color:color-mix(in_srgb,var(--color-accent)_4%,var(--color-bg))] px-3 py-2"
                      >
                        <div class="flex flex-wrap items-center gap-2">
                          <p class="text-[10px] font-medium uppercase tracking-[0.1em] text-text-soft">{{ t("ai.copilot.plan.title") }}</p>
                          <span class="rounded-full border border-border bg-bg px-2 py-0.5 text-[10px] text-text-soft">
                            {{ formatExecutionSelectionMode(getMessageExecutionPlan(message)) }}
                          </span>
                          <span
                            v-if="getMessageExecutionPlan(message)?.stage"
                            class="rounded-full border border-border bg-bg px-2 py-0.5 text-[10px] text-text-soft"
                          >
                            {{ getMessageExecutionPlan(message)?.stage === "repair" ? t("ai.copilot.plan.stageRepair") : t("ai.copilot.plan.stageGenerate") }}
                          </span>
                        </div>
                        <div class="mt-2 flex flex-wrap gap-1.5">
                          <span
                            v-for="skill in resolveSkillTitles(getMessageExecutionPlan(message)?.selectedPrimarySkillIds ?? [])"
                            :key="`message:${message.id}:primary:${skill}`"
                            class="rounded-full border border-border bg-bg px-2 py-0.5 text-[10px] text-text"
                          >
                            {{ t("ai.copilot.plan.primaryLabel") }} {{ skill }}
                          </span>
                          <span
                            v-for="skill in resolveSkillTitles(getMessageExecutionPlan(message)?.selectedAuxiliarySkillIds ?? [])"
                            :key="`message:${message.id}:aux:${skill}`"
                            class="rounded-full border border-border bg-bg px-2 py-0.5 text-[10px] text-text-soft"
                          >
                            {{ t("ai.copilot.plan.auxLabel") }} {{ skill }}
                          </span>
                          <span
                            v-for="library in resolveLibraryTitles(getMessageExecutionPlan(message)?.selectedLibraryIds ?? [])"
                            :key="`message:${message.id}:library:${library}`"
                            class="rounded-full border border-border bg-bg px-2 py-0.5 text-[10px] text-text-soft"
                          >
                            {{ t("ai.copilot.plan.libraryLabel") }} {{ library }}
                          </span>
                        </div>
                        <p
                          v-if="formatExecutionReasons(getMessageExecutionPlan(message)).length"
                          class="mt-2 whitespace-pre-wrap break-words text-[10px] leading-[1.5] text-text-soft"
                        >
                          {{ formatExecutionReasons(getMessageExecutionPlan(message)).join(" · ") }}
                        </p>
                      </div>
                      <div
                        v-if="getMessageToolDisplayItems(message).length"
                        class="space-y-1.5 rounded-[var(--radius-8)] border border-[color:color-mix(in_srgb,var(--color-border)_78%,transparent)] bg-[color:color-mix(in_srgb,var(--color-bg-subtle)_74%,var(--color-bg))] px-2.5 py-2"
                      >
                        <div class="flex items-center justify-between gap-2">
                          <p class="text-[10px] font-medium uppercase tracking-[0.12em] text-text-soft">{{ t("ai.copilot.tools.title") }}</p>
                          <p class="text-[10px] text-text-soft">{{ getMessageToolInvocations(message).length }} {{ t("ai.copilot.tools.stepLabel") }}</p>
                        </div>
                        <div
                          v-for="item in getMessageToolDisplayItems(message)"
                          :key="`message:${message.id}:${item.key}`"
                          data-testid="ai-message-tool-card"
                          class="rounded-[10px] border border-[color:color-mix(in_srgb,var(--color-border)_72%,transparent)] bg-bg px-2 py-1.5"
                        >
                          <div class="flex flex-wrap items-center gap-2">
                            <p class="text-[10px] font-medium text-text">
                              {{ item.title }}
                            </p>
                            <span
                              :class="[
                                'rounded-full border px-1.5 py-0.5 text-[9px] font-medium uppercase tracking-[0.08em]',
                                resolveToolInvocationTone(item.status)
                              ]"
                            >
                              {{ formatToolInvocationStatus(item.status) }}
                            </span>
                          </div>
                          <p
                            v-if="item.detail"
                            class="mt-1 whitespace-pre-wrap break-words text-[10px] leading-[1.5] text-text-soft"
                          >
                            {{ item.detail }}
                          </p>
                        </div>
                      </div>
                      <div
                        v-if="getMessagePreviewAttachment(message)?.previewDataUrl"
                        class="overflow-hidden rounded-[var(--radius-8)] border border-border bg-[color:color-mix(in_srgb,var(--color-bg-subtle)_82%,var(--color-bg))]"
                      >
                        <img
                          :src="getMessagePreviewAttachment(message)?.previewDataUrl || undefined"
                          :alt="getMessagePreviewAttachment(message)?.name || t('ai.copilot.previewImageAlt')"
                          data-testid="ai-message-preview-image"
                          class="max-h-56 w-full object-contain"
                        >
                      </div>
                      <div class="flex items-center justify-between gap-2">
                        <p class="min-w-0 truncate text-[11px] text-text-soft">
                          {{ getAssistantTitle() }} · {{ describeContent(message.text) }}
                        </p>
                        <div class="flex shrink-0 items-center gap-1.5">
                          <button
                            type="button"
                            class="inline-flex h-6 w-6 items-center justify-center rounded-[var(--radius-8)] border border-border bg-bg text-text-soft transition-[background-color,color,border-color] duration-150 ease-[var(--ease-soft)] hover:border-border-strong hover:bg-bg-subtle hover:text-text"
                            :title="copiedTarget === `message:${message.id}` ? t('ai.copied') : t('ai.copilot.action.copyArtifact')"
                            :aria-label="copiedTarget === `message:${message.id}` ? t('ai.copied') : t('ai.copilot.action.copyArtifact')"
                            @click="copyText(`message:${message.id}`, message.text)"
                          >
                            <Copy
                              class="h-3.5 w-3.5"
                              :class="copiedTarget === `message:${message.id}` ? 'text-accent' : ''"
                            />
                          </button>
                          <button
                            v-if="shouldCollapseContent(message.text)"
                            type="button"
                            class="inline-flex h-6 w-6 items-center justify-center rounded-[var(--radius-8)] border border-border bg-bg text-text-soft transition-[background-color,color,border-color] duration-150 ease-[var(--ease-soft)] hover:border-border-strong hover:bg-bg-subtle hover:text-text"
                            :aria-pressed="isBlockExpanded(getMessageBlockKey(message.id))"
                            :title="isBlockExpanded(getMessageBlockKey(message.id)) ? t('ai.copilot.action.collapseArtifact') : t('ai.copilot.action.expandArtifact')"
                            @click="toggleBlockExpanded(getMessageBlockKey(message.id))"
                          >
                            <component
                              :is="isBlockExpanded(getMessageBlockKey(message.id)) ? ChevronUp : ChevronDown"
                              class="h-3.5 w-3.5"
                            />
                          </button>
                        </div>
                      </div>
                      <div
                        v-if="shouldCollapseContent(message.text) && !isBlockExpanded(getMessageBlockKey(message.id)) && !shouldHideCollapsedPreview(message.text)"
                        class="rounded-[var(--radius-8)] border border-border bg-[color:color-mix(in_srgb,var(--color-bg-subtle)_82%,var(--color-bg))]"
                      >
                        <div class="flex items-center justify-between gap-3 border-b border-border px-3 py-2">
                          <p class="text-[11px] font-medium uppercase tracking-[0.08em] text-text-soft">{{ t("ai.copilot.preview.title") }}</p>
                          <p class="text-[11px] text-text-soft">{{ t("ai.copilot.preview.condensed") }}</p>
                        </div>
                        <pre class="whitespace-pre-wrap break-words px-3 py-2.5 font-mono text-[11px] leading-[1.65] text-text">{{ getCollapsedPreview(message.text) }}</pre>
                      </div>
                      <pre
                        v-else-if="!shouldCollapseContent(message.text) || isBlockExpanded(getMessageBlockKey(message.id))"
                        class="scrollbar-subtle max-h-64 overflow-y-auto whitespace-pre-wrap break-words rounded-[var(--radius-8)] border border-border bg-[color:color-mix(in_srgb,var(--color-bg-subtle)_82%,var(--color-bg))] px-3 py-2.5 font-mono text-[11px] leading-[1.65] text-text"
                      >{{ message.text }}</pre>
                    </div>

                    <pre
                      v-if="message.error"
                      class="mt-2 scrollbar-subtle max-h-36 overflow-y-auto whitespace-pre-wrap break-words rounded-[var(--radius-8)] border border-[color:color-mix(in_srgb,var(--color-danger)_16%,var(--color-border))] bg-[color:color-mix(in_srgb,var(--color-danger)_6%,var(--color-bg))] px-3 py-2.5 font-mono text-[11px] leading-[1.65] text-danger"
                    >{{ message.error }}</pre>

                    <div
                      v-if="getMessageSupplementaryAttachments(message).length"
                      class="mt-2.5 flex flex-wrap gap-2"
                    >
                      <span
                        v-for="attachment in getMessageSupplementaryAttachments(message)"
                        :key="attachment.id"
                        class="inline-flex max-w-full items-center gap-1 rounded-full border border-border bg-bg-subtle px-2 py-1 text-[11px] text-text-soft"
                      >
                        <Paperclip class="h-3.5 w-3.5 shrink-0" />
                        <span class="truncate">{{ attachment.name }}</span>
                      </span>
                    </div>
                  </article>

                  <p
                    v-if="shouldShowMessageTimestamp(index) && formatMessageTimestamp(message.createdAt)"
                    class="mt-1 px-1 text-[10px] leading-4 text-text-soft"
                  >
                    {{ formatMessageTimestamp(message.createdAt) }}
                  </p>
                </div>
              </template>

              <div
                v-if="liveRunVisible"
                class="mt-3 flex justify-start"
              >
                <article class="max-w-[86%] min-w-0 rounded-[16px] rounded-tl-[10px] border border-border bg-bg px-3 py-2.5 shadow-[0_1px_0_rgba(255,255,255,0.52)]">
                  <p class="min-w-0 truncate text-[11px] text-text-soft">{{ getAssistantTitle() }}</p>

                  <div
                    ref="liveBubbleContentRef"
                    class="scrollbar-subtle mt-2 max-h-72 space-y-2 overflow-y-auto"
                    @scroll="handleLiveBubbleScroll"
                  >
                    <div
                      v-if="liveExecutionVisible"
                      data-testid="ai-live-steps"
                      class="rounded-[var(--radius-8)] border border-[color:color-mix(in_srgb,var(--color-border)_78%,transparent)] bg-[color:color-mix(in_srgb,var(--color-bg-subtle)_74%,var(--color-bg))] px-2.5 py-2"
                    >
                      <div class="flex flex-wrap items-center gap-2">
                        <p class="text-[10px] font-medium uppercase tracking-[0.1em] text-text-soft">{{ liveStepsTitle }}</p>
                        <span
                          v-if="liveExecutionPlan"
                          class="rounded-full border border-border bg-bg px-2 py-0.5 text-[10px] text-text-soft"
                        >
                          {{ formatExecutionSelectionMode(liveExecutionPlan) }}
                        </span>
                        <span
                          v-if="liveExecutionPlan"
                          class="rounded-full border border-border bg-bg px-2 py-0.5 text-[10px] text-text-soft"
                        >
                          {{ liveExecutionPlan?.stage === "repair" ? t("ai.copilot.plan.stageRepair") : t("ai.copilot.plan.stageGenerate") }}
                        </span>
                        <span
                          v-if="liveToolInvocations.length"
                          class="rounded-full border border-border bg-bg px-2 py-0.5 text-[10px] text-text-soft"
                        >
                          {{ liveToolInvocations.length }} {{ t("ai.copilot.tools.stepLabel") }}
                        </span>
                      </div>
                      <div class="mt-2 flex flex-wrap gap-1.5">
                        <span
                          v-for="item in liveToolDisplayItems"
                          :key="item.key"
                          data-testid="ai-live-tool-chip"
                          class="inline-flex max-w-full items-center gap-1.5 rounded-full border border-border bg-bg px-2 py-0.5 text-[10px]"
                        >
                          <span class="truncate text-text">{{ item.title }}</span>
                          <span
                            :class="[
                              'rounded-full border px-1.5 py-0.5 text-[9px] font-medium uppercase tracking-[0.08em]',
                              resolveToolInvocationTone(item.status)
                            ]"
                          >
                            {{ formatToolInvocationStatus(item.status) }}
                          </span>
                        </span>
                      </div>
                      <p
                        v-if="liveExecutionReasonSummary"
                        class="mt-2 whitespace-pre-wrap break-words text-[10px] leading-[1.5] text-text-soft"
                      >
                        {{ liveExecutionReasonSummary }}
                      </p>
                    </div>
                    <div
                      v-if="liveArtifactText"
                      class="max-w-full rounded-[var(--radius-8)] border border-[color:color-mix(in_srgb,var(--color-border)_78%,transparent)] bg-[color:color-mix(in_srgb,var(--color-bg-subtle)_74%,var(--color-bg))] px-2.5 py-2"
                    >
                      <pre
                        ref="liveArtifactPreRef"
                        data-testid="ai-live-artifact"
                        @scroll="handleLivePreScroll('artifact')"
                        class="scrollbar-subtle max-h-40 overflow-y-auto whitespace-pre-wrap break-words font-mono text-[10px] leading-[1.55] text-text"
                      >{{ liveArtifactText }}</pre>
                    </div>
                    <div
                      v-if="liveReasoningText"
                      class="max-w-[88%] rounded-[var(--radius-8)] border border-[color:color-mix(in_srgb,var(--color-border)_78%,transparent)] bg-[color:color-mix(in_srgb,var(--color-bg-subtle)_74%,var(--color-bg))] px-2.5 py-2"
                    >
                      <pre
                        ref="liveReasoningPreRef"
                        data-testid="ai-live-reasoning"
                        @scroll="handleLivePreScroll('reasoning')"
                        class="scrollbar-subtle max-h-20 overflow-y-auto whitespace-pre-wrap break-words font-mono text-[10px] leading-[1.55] text-text-soft"
                      >{{ liveReasoningText }}</pre>
                    </div>
                    <pre
                      v-if="liveRunError"
                      class="whitespace-pre-wrap break-words rounded-[var(--radius-8)] border border-[color:color-mix(in_srgb,var(--color-danger)_16%,var(--color-border))] bg-[color:color-mix(in_srgb,var(--color-danger)_6%,var(--color-bg))] px-3 py-2.5 font-mono text-[11px] leading-[1.65] text-danger"
                    >{{ liveRunError }}</pre>
                  </div>
                </article>
              </div>

              <article
                v-if="sharedStateVisible"
                data-testid="ai-current-state-card"
                class="mt-2.5 rounded-[12px] border border-[color:color-mix(in_srgb,var(--color-border)_78%,transparent)] bg-[color:color-mix(in_srgb,var(--color-bg-subtle)_68%,var(--color-bg))] px-3 py-2.5"
              >
                <div class="flex flex-wrap items-center justify-between gap-2.5">
                  <div class="flex min-w-0 items-center gap-2">
                    <span
                      :class="[
                        'h-1.5 w-1.5 shrink-0 rounded-full',
                        sharedPanelStage === 'failed-repairable' || sharedPanelStage === 'failed-nonrepairable'
                          ? 'bg-[color:color-mix(in_srgb,var(--color-danger)_78%,transparent)]'
                          : sharedPanelStage === 'confirm' || sharedPanelStage === 'adjust-pending'
                            ? 'bg-accent'
                            : 'bg-[color:color-mix(in_srgb,var(--color-text-soft)_78%,transparent)]'
                      ]"
                    />
                    <p class="truncate text-[11px] font-medium text-text">{{ sharedStatusTitle }}</p>
                    <p
                      v-if="sharedPanelStage === 'failed-repairable' || sharedPanelStage === 'failed-nonrepairable'"
                      class="truncate text-[10px] text-text-soft"
                    >
                      {{ sharedStatusMessage }}
                    </p>
                  </div>
                  <span
                    data-testid="ai-current-state-stage"
                    class="sr-only"
                  >
                    {{ sharedPanelStage }}
                  </span>
                  <div class="flex flex-wrap items-center gap-2">
                    <template v-if="sharedPanelStage === 'thinking' || sharedPanelStage === 'rendering'">
                      <Button
                        variant="ghost"
                        size="sm"
                        @click="rejectSharedState"
                      >
                        {{ t("ai.inline.reject") }}
                      </Button>
                    </template>

                    <template v-else-if="sharedPanelStage === 'confirm'">
                      <Button
                        variant="primary"
                        size="sm"
                        @click="acceptSharedState"
                      >
                        {{ t("ai.inline.accept") }}
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        @click="adjustSharedState"
                      >
                        {{ t("ai.inline.adjust") }}
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        @click="rejectSharedState"
                      >
                        {{ t("ai.inline.cancel") }}
                      </Button>
                      <Button
                        v-if="aiStore.activeContextualCanCompare"
                        :variant="currentSession?.compareShowingOriginal ? 'subtle' : 'ghost'"
                        size="sm"
                        @click="toggleSharedCompare"
                      >
                        {{ sharedCompareLabel }}
                      </Button>
                    </template>

                    <template v-else-if="sharedPanelStage === 'adjust-pending'">
                      <Button
                        variant="secondary"
                        size="sm"
                        @click="acceptSharedState"
                      >
                        {{ t("ai.inline.accept") }}
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        @click="rejectSharedState"
                      >
                        {{ t("ai.inline.cancel") }}
                      </Button>
                      <Button
                        v-if="aiStore.activeContextualCanCompare"
                        :variant="currentSession?.compareShowingOriginal ? 'subtle' : 'ghost'"
                        size="sm"
                        @click="toggleSharedCompare"
                      >
                        {{ sharedCompareLabel }}
                      </Button>
                    </template>

                    <template v-else-if="sharedPanelStage === 'failed-repairable'">
                      <Button
                        variant="primary"
                        size="sm"
                        @click="repairSharedState"
                      >
                        <RefreshCw class="h-4 w-4" />
                        {{ sharedRepairLabel }}
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        @click="rejectSharedState"
                      >
                        {{ t("ai.inline.reject") }}
                      </Button>
                    </template>

                    <template v-else-if="sharedPanelStage === 'failed-nonrepairable'">
                      <Button
                        variant="ghost"
                        size="sm"
                        @click="rejectSharedState"
                      >
                        {{ t("ai.inline.reject") }}
                      </Button>
                    </template>
                  </div>
                </div>

                <div
                  v-if="sharedPanelStage === 'adjust-pending' && sharedAdjustmentError"
                  class="mt-2 rounded-[var(--radius-8)] border border-[color:color-mix(in_srgb,var(--color-danger)_16%,var(--color-border))] bg-[color:color-mix(in_srgb,var(--color-danger)_6%,var(--color-bg))] px-3 py-2 text-ui text-danger"
                >
                  {{ sharedAdjustmentError }}
                </div>
              </article>
            </template>

            <div
              v-else
              class="flex h-full min-h-[220px] items-center justify-center"
            >
              <div class="max-w-sm space-y-2 text-center">
                <Bot class="mx-auto h-5 w-5 text-text-soft" />
                <p class="text-body text-text">{{ t("ai.copilot.empty.title") }}</p>
                <p class="text-ui text-text-soft">{{ t("ai.copilot.empty.description") }}</p>
              </div>
            </div>
          </div>

          <button
            v-if="hasUnseenLatest"
            type="button"
            class="absolute bottom-3 right-3 inline-flex items-center gap-2 rounded-full border border-border bg-bg px-3 py-1.5 text-ui text-text shadow-sm transition hover:bg-bg-hover"
            @click="scrollDialogueToLatest"
          >
            <ArrowDown class="h-4 w-4" />
            {{ t("ai.copilot.action.jumpLatest") }}
          </button>
        </div>

        <div class="border-t border-border bg-[color:color-mix(in_srgb,var(--color-bg-subtle)_88%,var(--color-bg))] px-3 py-3">
          <input
            ref="fileInputRef"
            class="hidden"
            type="file"
            multiple
            accept="image/*,.pdf,.txt,.md,.markdown,.mmd,.drawio,.mindmap,.json,.csv,.yaml,.yml,.xml"
            @change="onFilesSelected"
          >

          <div
            v-if="composerStore.inputSources.length"
            class="mb-2.5 flex flex-wrap gap-2"
          >
            <span
              v-for="source in composerStore.inputSources"
              :key="source.id"
              class="inline-flex max-w-full items-center gap-2 rounded-full border border-border bg-bg px-2 py-1 text-[11px] text-text-soft"
            >
              <Paperclip class="h-3.5 w-3.5 shrink-0" />
              <span class="truncate">{{ source.name }}</span>
              <span class="truncate text-text-disabled">{{ resolveSourceDetail(source) }}</span>
              <button
                type="button"
                class="inline-flex h-5 w-5 items-center justify-center rounded-full text-text-soft transition hover:bg-bg-hover hover:text-text"
                :disabled="!canManageInputs || composerStore.inputBusy"
                @click="composerStore.removeInputSource(source.id)"
              >
                <X class="h-3 w-3" />
              </button>
            </span>
          </div>

          <div
            v-if="showUrlInput"
            class="mb-2.5 flex items-center gap-2 rounded-[var(--radius-8)] border border-border bg-bg px-3 py-2"
          >
            <Link2 class="h-4 w-4 shrink-0 text-text-soft" />
            <input
              v-model="urlDraft"
              type="url"
              class="min-w-0 flex-1 bg-transparent text-ui text-text outline-none placeholder:text-text-disabled"
              :placeholder="t('ai.copilot.urlPlaceholder')"
              @keydown.enter.prevent="addUrl"
            >
            <Button
              variant="ghost"
              size="sm"
              :disabled="!canManageInputs || composerStore.inputBusy || !urlDraft.trim()"
              @click="addUrl"
            >
              {{ t("ai.copilot.urlAdd") }}
            </Button>
          </div>

          <div class="rounded-[var(--radius-10)] border border-border bg-bg px-3 py-2.5">
            <textarea
              :value="composerStore.prompt"
              rows="3"
              class="min-h-[86px] w-full resize-none bg-transparent text-[13px] leading-6 text-text outline-none placeholder:text-text-disabled"
              :disabled="promptDisabled"
              :placeholder="t('ai.copilot.promptPlaceholder')"
              @input="composerStore.setPrompt(($event.target as HTMLTextAreaElement).value)"
            />

            <div
              v-if="composerStore.inputError"
              class="mt-2 rounded-[var(--radius-8)] border border-[color:color-mix(in_srgb,var(--color-danger)_16%,var(--color-border))] bg-[color:color-mix(in_srgb,var(--color-danger)_6%,var(--color-bg))] px-3 py-2 text-ui text-danger"
            >
              {{ composerStore.inputError }}
            </div>

            <div class="mt-2.5 flex flex-wrap items-center gap-2 border-t border-border pt-2.5">
              <Button
                variant="ghost"
                size="sm"
                :disabled="!canManageInputs || composerStore.inputBusy || runtimeStore.activeRuntime.pending"
                @click="triggerFilePicker"
              >
                <Upload class="h-4 w-4" />
                {{ t("ai.input.upload") }}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                :disabled="!canManageInputs || composerStore.inputBusy || runtimeStore.activeRuntime.pending"
                @click="showUrlInput = !showUrlInput"
              >
                <Link2 class="h-4 w-4" />
                URL
              </Button>
              <span
                v-if="composerStore.inputSources.length"
                class="text-[11px] text-text-soft"
              >
                {{ formatAttachedSourceCount(composerStore.inputSources.length) }}
              </span>

              <div class="ml-auto flex items-center gap-2">
                <Button
                  variant="primary"
                  size="sm"
                  :disabled="!canRun"
                  @click="send('generate')"
                >
                  <Send class="h-4 w-4" />
                  {{ t("ai.copilot.send") }}
                </Button>
              </div>
            </div>
          </div>
        </div>
      </template>

      <template v-else>
        <div class="flex min-h-0 flex-1 flex-col overflow-hidden">
          <div class="flex items-center justify-between border-b border-border px-3 py-3">
            <div class="min-w-0">
              <p class="text-ui font-medium text-text">{{ t("ai.copilot.versions.title") }}</p>
              <p class="text-[11px] text-text-soft">{{ t("ai.copilot.versions.description") }}</p>
            </div>
            <span class="shrink-0 rounded-full border border-border bg-bg px-2.5 py-1 text-[11px] text-text-soft">
              {{ versionCountLabel }}
            </span>
          </div>

          <div class="min-h-0 flex-1 space-y-3 overflow-y-auto px-3 py-3">
            <article
              v-for="version in activeVersions"
              :key="version.id"
              class="rounded-[var(--radius-10)] border border-border bg-bg px-3 py-3 shadow-[0_1px_0_rgba(255,255,255,0.52)]"
            >
              <div class="flex items-center justify-between gap-3">
                <div class="min-w-0">
                  <p class="text-ui font-medium text-text">
                    {{ version.valid ? t("ai.copilot.versions.valid") : t("ai.copilot.versions.needsReview") }}
                  </p>
                  <p class="text-[11px] text-text-soft">
                    {{ formatTimestamp(version.createdAt) || version.id.slice(-6) }}
                    <span v-if="version.applied"> · {{ t("ai.copilot.versions.applied") }}</span>
                  </p>
                </div>
                <div class="rounded-full border border-border bg-bg-subtle px-2 py-1 text-[11px] text-text-soft">
                  {{ version.valid ? getAssistantTitle() : t("ai.copilot.versions.validationIssue") }}
                </div>
              </div>

              <div
                v-if="getVersionPreviewAttachment(version)?.previewDataUrl"
                class="mt-2.5 overflow-hidden rounded-[var(--radius-8)] border border-border bg-[color:color-mix(in_srgb,var(--color-bg-subtle)_82%,var(--color-bg))]"
              >
                <img
                  :src="getVersionPreviewAttachment(version)?.previewDataUrl || undefined"
                  :alt="getVersionPreviewAttachment(version)?.name || t('ai.copilot.previewImageAlt')"
                  data-testid="ai-version-preview-image"
                  class="max-h-56 w-full object-contain"
                >
              </div>

              <div class="mt-2.5 rounded-[var(--radius-8)] border border-border bg-[color:color-mix(in_srgb,var(--color-bg-subtle)_82%,var(--color-bg))]">
                <div class="flex items-center justify-between gap-3 border-b border-border px-3 py-2">
                  <div class="min-w-0">
                    <p class="text-[12px] font-medium text-text">
                      {{ version.valid ? getAssistantTitle() : t("ai.copilot.versions.validationIssue") }}
                    </p>
                    <p class="text-[11px] text-text-soft">{{ describeContent(getVersionBody(version)) }}</p>
                  </div>

                  <button
                    v-if="shouldCollapseContent(getVersionBody(version))"
                    type="button"
                    class="inline-flex h-7 shrink-0 items-center justify-center rounded-[var(--radius-8)] border border-border bg-bg px-2 text-[11px] text-text-soft transition-[background-color,color,border-color] duration-150 ease-[var(--ease-soft)] hover:border-border-strong hover:bg-bg-subtle hover:text-text"
                    :aria-pressed="isBlockExpanded(getVersionBlockKey(version.id))"
                    @click="toggleBlockExpanded(getVersionBlockKey(version.id))"
                  >
                    <component
                      :is="isBlockExpanded(getVersionBlockKey(version.id)) ? ChevronUp : ChevronDown"
                      class="mr-1 h-3.5 w-3.5"
                    />
                    {{ isBlockExpanded(getVersionBlockKey(version.id)) ? t("ai.copilot.action.collapse") : t("ai.copilot.action.expand") }}
                  </button>
                </div>

                <pre
                  v-if="shouldCollapseContent(getVersionBody(version)) && !isBlockExpanded(getVersionBlockKey(version.id))"
                  class="whitespace-pre-wrap break-words px-3 py-2.5 font-mono text-[11px] leading-[1.65] text-text"
                >{{ getCollapsedPreview(getVersionBody(version)) }}</pre>
                <pre
                  v-else
                  class="scrollbar-subtle max-h-60 overflow-y-auto whitespace-pre-wrap break-words px-3 py-2.5 font-mono text-[11px] leading-[1.65] text-text"
                >{{ getVersionBody(version) }}</pre>
              </div>

              <div class="mt-2.5 flex flex-wrap items-center gap-2">
                <Button
                  variant="primary"
                  size="sm"
                  @click="restoreVersion(version.id)"
                >
                  <RotateCcw class="h-4 w-4" />
                  {{ t("ai.copilot.versions.restore") }}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  @click="copyVersion(version)"
                >
                  <Copy class="h-4 w-4" />
                  {{ copiedTarget === `version:${version.id}` ? t("ai.copied") : t("ai.copilot.action.copyArtifact") }}
                </Button>
              </div>
            </article>

            <div
              v-if="!activeVersions.length"
              class="flex h-full min-h-[220px] items-center justify-center"
            >
              <div class="max-w-sm space-y-2 text-center">
                <RotateCcw class="mx-auto h-5 w-5 text-text-soft" />
                <p class="text-body text-text">{{ t("ai.copilot.versions.emptyTitle") }}</p>
                <p class="text-ui text-text-soft">{{ t("ai.copilot.versions.emptyDescription") }}</p>
              </div>
            </div>
          </div>
        </div>
      </template>
    </div>
  </section>
</template>
