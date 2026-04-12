import { computed, ref, watch } from "vue";
import { defineStore } from "pinia";

import { releaseAiInputSources } from "@/services/aiService";
import { useDocumentStore } from "@/stores/document";
import {
  createDefaultDrawioSession,
  createDefaultMermaidSession,
  createDefaultMindmapSession,
  TEMP_DRAWIO_SESSION_KEY,
  TEMP_MINDMAP_SESSION_KEY,
  TEMP_MERMAID_SESSION_KEY
} from "@/stores/aiShared";
import type {
  AiSessionBindingSnapshot,
  AiShellMode,
  AiTool,
  AiPendingArtifactState,
  DocumentKind,
  DocumentSnapshot,
  DrawioAiSession,
  MermaidInlineAiSession,
  MindmapAiSession
} from "@/types/workbench";

export type AiSessionKind = "mermaid" | "drawio" | "mindmap";
export type ActiveInputSession = MermaidInlineAiSession | DrawioAiSession | MindmapAiSession;
export type InputTarget = {
  kind: AiSessionKind;
  key: string;
};
export type ConversationTargetStage = "generate" | "repair";
export type ConversationTarget = {
  kind: AiSessionKind;
  key: string;
  stage: ConversationTargetStage;
};

function resolveAiToolFromSessionKind(kind: AiSessionKind): AiTool {
  if (kind === "drawio") {
    return "drawio";
  }

  if (kind === "mindmap") {
    return "mindmap";
  }

  return "mermaid";
}

function buildAiSessionKind(kind: DocumentKind): AiSessionKind | null {
  if (kind === "drawio-file") {
    return "drawio";
  }

  if (kind === "mindmap-file") {
    return "mindmap";
  }

  if (kind === "mermaid-file" || kind === "empty") {
    return "mermaid";
  }

  return null;
}

export function buildAiSessionKey(kind: DocumentKind, path: string | null) {
  if (kind === "mermaid-file" || kind === "empty") {
    return path ? `mermaid-file:${path}` : TEMP_MERMAID_SESSION_KEY;
  }

  if (kind === "drawio-file") {
    return path ? `drawio-file:${path}` : TEMP_DRAWIO_SESSION_KEY;
  }

  if (kind === "mindmap-file") {
    return path ? `mindmap-file:${path}` : TEMP_MINDMAP_SESSION_KEY;
  }

  return null;
}

export function buildAiShellScopeKey(kind: DocumentKind, path: string | null) {
  const sessionKey = buildAiSessionKey(kind, path);
  return sessionKey ?? `${kind}:${path || "__temporary__"}`;
}

function shouldPersistMermaidSession(session: MermaidInlineAiSession) {
  return Boolean(
    session.open ||
      session.prompt.trim() ||
      session.inputSources.length ||
      session.inputBusy ||
      session.inputError.trim() ||
      session.generating ||
      session.hasProposal ||
      session.requiresResolution
  );
}

function shouldPersistDrawioSession(session: DrawioAiSession) {
  return Boolean(
    session.open ||
      session.prompt.trim() ||
      session.inputSources.length ||
      session.inputBusy ||
      session.inputError.trim() ||
      session.generating ||
      session.proposal.trim() ||
      session.previewApplied ||
      session.requiresResolution
  );
}

function shouldPersistMindmapSession(session: MindmapAiSession) {
  return Boolean(
    session.open ||
      session.prompt.trim() ||
      session.inputSources.length ||
      session.inputBusy ||
      session.inputError.trim() ||
      session.generating ||
      session.proposal.trim() ||
      session.previewApplied ||
      session.requiresResolution
  );
}

function isRepairableProposalFailure(proposal: string, error: string) {
  return Boolean(String(proposal ?? "").trim() && String(error ?? "").trim());
}

export function resolveMermaidSessionStage(session: MermaidInlineAiSession) {
  if (session.generating) {
    return "running" as const;
  }

  if (
    session.requestToken > 0 &&
    !session.generating &&
    session.valid &&
    session.hasProposal
  ) {
    return "completed-success" as const;
  }

  if (
    session.requestToken > 0 &&
    !session.generating &&
    !session.valid &&
    Boolean(
      session.error.trim() ||
      session.lastValidationError.trim() ||
      session.lastGeneratedDraft.trim()
    )
  ) {
    return "completed-error" as const;
  }

  if (
    session.prompt.trim() ||
    session.hasProposal ||
    session.inputSources.length ||
    session.inputBusy ||
    session.inputError.trim()
  ) {
    return "drafting" as const;
  }

  return "idle" as const;
}

export function resolveDrawioSessionStage(session: DrawioAiSession) {
  if (session.generating) {
    return "running" as const;
  }

  if (
    session.requestToken > 0 &&
    !session.generating &&
    session.valid &&
    session.previewApplied &&
    session.proposal.trim()
  ) {
    return "completed-success" as const;
  }

  if (
    session.requestToken > 0 &&
    !session.generating &&
    !session.valid &&
    Boolean(session.error.trim() || session.proposal.trim())
  ) {
    return "completed-error" as const;
  }

  if (
    session.prompt.trim() ||
    session.proposal.trim() ||
    session.inputSources.length ||
    session.inputBusy ||
    session.inputError.trim()
  ) {
    return "drafting" as const;
  }

  return "idle" as const;
}

export function resolveMindmapSessionStage(session: MindmapAiSession) {
  if (session.generating) {
    return "running" as const;
  }

  if (
    session.requestToken > 0 &&
    !session.generating &&
    session.valid &&
    session.previewApplied &&
    session.proposal.trim()
  ) {
    return "completed-success" as const;
  }

  if (
    session.requestToken > 0 &&
    !session.generating &&
    !session.valid &&
    Boolean(session.error.trim() || session.proposal.trim())
  ) {
    return "completed-error" as const;
  }

  if (
    session.prompt.trim() ||
    session.proposal.trim() ||
    session.inputSources.length ||
    session.inputBusy ||
    session.inputError.trim()
  ) {
    return "drafting" as const;
  }

  return "idle" as const;
}

export function isResolutionVisible(options: {
  panelCollapsed?: boolean | null;
  shellMode?: AiShellMode | "" | null;
}) {
  return options.shellMode === "copilot" || !options.panelCollapsed;
}

function createMermaidSessionForDocument(snapshot: Pick<DocumentSnapshot, "path" | "name" | "source">) {
  return {
    ...createDefaultMermaidSession(),
    documentPath: snapshot.path,
    documentName: snapshot.name,
    sourceCode: snapshot.source,
    draft: snapshot.source
  };
}

function collectInputSourceIds(
  session:
    | Pick<MermaidInlineAiSession, "inputSources">
    | Pick<DrawioAiSession, "inputSources">
    | Pick<MindmapAiSession, "inputSources">
    | null
) {
  if (!session?.inputSources?.length) {
    return [];
  }

  return session.inputSources
    .map((source) => String(source?.id ?? "").trim())
    .filter(Boolean);
}

export const useAiSessionStore = defineStore("aiSession", () => {
  const documentStore = useDocumentStore();
  const requestSequence = ref(0);
  const mermaidSession = ref<MermaidInlineAiSession>(createDefaultMermaidSession());
  const drawioSession = ref<DrawioAiSession>(createDefaultDrawioSession());
  const mindmapSession = ref<MindmapAiSession>(createDefaultMindmapSession());
  const mermaidSessionCache = ref<Record<string, MermaidInlineAiSession>>({});
  const drawioSessionCache = ref<Record<string, DrawioAiSession>>({});
  const mindmapSessionCache = ref<Record<string, MindmapAiSession>>({});
  const requestTargets = ref<Record<number, { kind: AiSessionKind; key: string }>>({});
  const conversationTargets = ref<Record<string, ConversationTarget>>({});
  const mermaidBoundKey = ref<string | null>(TEMP_MERMAID_SESSION_KEY);
  const drawioBoundKey = ref<string | null>(null);
  const mindmapBoundKey = ref<string | null>(null);
  const activeDocumentKind = ref<DocumentKind>("empty");
  const activeDocumentPath = ref<string | null>(null);
  const activeBindingSnapshot = ref<AiSessionBindingSnapshot>({
    documentKind: "empty",
    documentPath: null,
    activeTool: "mermaid",
    mermaid: {
      key: TEMP_MERMAID_SESSION_KEY,
      restoreSource: "default"
    },
    drawio: {
      key: null,
      restoreSource: "none"
    },
    mindmap: {
      key: null,
      restoreSource: "none"
    }
  });

  const activeAiKind = computed<AiSessionKind | null>(() => buildAiSessionKind(activeDocumentKind.value));

  function setActiveDocument(kind: DocumentKind, path: string | null) {
    activeDocumentKind.value = kind;
    activeDocumentPath.value = path;
  }

  function nextRequestToken() {
    requestSequence.value += 1;
    return requestSequence.value;
  }

  function setMermaidCacheEntry(key: string, session: MermaidInlineAiSession) {
    if (shouldPersistMermaidSession(session)) {
      mermaidSessionCache.value = {
        ...mermaidSessionCache.value,
        [key]: { ...session }
      };
      return;
    }

    if (!(key in mermaidSessionCache.value)) {
      return;
    }

    const nextCache = { ...mermaidSessionCache.value };
    delete nextCache[key];
    mermaidSessionCache.value = nextCache;
  }

  function setDrawioCacheEntry(key: string, session: DrawioAiSession) {
    if (shouldPersistDrawioSession(session)) {
      drawioSessionCache.value = {
        ...drawioSessionCache.value,
        [key]: { ...session }
      };
      return;
    }

    if (!(key in drawioSessionCache.value)) {
      return;
    }

    const nextCache = { ...drawioSessionCache.value };
    delete nextCache[key];
    drawioSessionCache.value = nextCache;
  }

  function setMindmapCacheEntry(key: string, session: MindmapAiSession) {
    if (shouldPersistMindmapSession(session)) {
      mindmapSessionCache.value = {
        ...mindmapSessionCache.value,
        [key]: { ...session }
      };
      return;
    }

    if (!(key in mindmapSessionCache.value)) {
      return;
    }

    const nextCache = { ...mindmapSessionCache.value };
    delete nextCache[key];
    mindmapSessionCache.value = nextCache;
  }

  function getMermaidSessionByKey(key: string | null) {
    if (!key) {
      return null;
    }

    if (mermaidBoundKey.value === key) {
      return mermaidSession.value;
    }

    return mermaidSessionCache.value[key] ?? null;
  }

  function getDrawioSessionByKey(key: string | null) {
    if (!key) {
      return null;
    }

    if (drawioBoundKey.value === key) {
      return drawioSession.value;
    }

    return drawioSessionCache.value[key] ?? null;
  }

  function getMindmapSessionByKey(key: string | null) {
    if (!key) {
      return null;
    }

    if (mindmapBoundKey.value === key) {
      return mindmapSession.value;
    }

    return mindmapSessionCache.value[key] ?? null;
  }

  function getSessionByTarget(target: InputTarget | null): ActiveInputSession | null {
    if (!target) {
      return null;
    }

    if (target.kind === "drawio") {
      return getDrawioSessionByKey(target.key);
    }

    if (target.kind === "mindmap") {
      return getMindmapSessionByKey(target.key);
    }

    return getMermaidSessionByKey(target.key);
  }

  function replaceMermaidSessionForKey(key: string, session: MermaidInlineAiSession) {
    if (mermaidBoundKey.value === key) {
      mermaidSession.value = { ...session };
    }
    setMermaidCacheEntry(key, session);
  }

  function replaceDrawioSessionForKey(key: string, session: DrawioAiSession) {
    if (drawioBoundKey.value === key) {
      drawioSession.value = { ...session };
    }
    setDrawioCacheEntry(key, session);
  }

  function replaceMindmapSessionForKey(key: string, session: MindmapAiSession) {
    if (mindmapBoundKey.value === key) {
      mindmapSession.value = { ...session };
    }
    setMindmapCacheEntry(key, session);
  }

  function updateMermaidSessionForKey(
    key: string,
    updater: (session: MermaidInlineAiSession) => MermaidInlineAiSession | null
  ) {
    const currentSession = getMermaidSessionByKey(key);
    if (!currentSession) {
      return;
    }

    const nextSession = updater({ ...currentSession });
    replaceMermaidSessionForKey(key, nextSession ?? createDefaultMermaidSession());
  }

  function updateDrawioSessionForKey(
    key: string,
    updater: (session: DrawioAiSession) => DrawioAiSession | null
  ) {
    const currentSession = getDrawioSessionByKey(key);
    if (!currentSession) {
      return;
    }

    const nextSession = updater({ ...currentSession });
    replaceDrawioSessionForKey(key, nextSession ?? createDefaultDrawioSession());
  }

  function updateMindmapSessionForKey(
    key: string,
    updater: (session: MindmapAiSession) => MindmapAiSession | null
  ) {
    const currentSession = getMindmapSessionByKey(key);
    if (!currentSession) {
      return;
    }

    const nextSession = updater({ ...currentSession });
    replaceMindmapSessionForKey(key, nextSession ?? createDefaultMindmapSession());
  }

  function updateSessionByTarget(
    target: InputTarget,
    updater: (session: ActiveInputSession) => ActiveInputSession | null
  ) {
    if (target.kind === "drawio") {
      updateDrawioSessionForKey(target.key, (session) =>
        updater(session as ActiveInputSession) as DrawioAiSession | null
      );
      return;
    }

    if (target.kind === "mindmap") {
      updateMindmapSessionForKey(target.key, (session) =>
        updater(session as ActiveInputSession) as MindmapAiSession | null
      );
      return;
    }

    updateMermaidSessionForKey(target.key, (session) =>
      updater(session as ActiveInputSession) as MermaidInlineAiSession | null
    );
  }

  function clearSessionInputState<T extends ActiveInputSession>(session: T): T {
    return {
      ...session,
      inputSources: [],
      inputBusy: false,
      inputDragActive: false,
      inputError: ""
    };
  }

  async function releaseSourceIds(sourceIds: string[]) {
    if (!sourceIds.length) {
      return;
    }

    try {
      await releaseAiInputSources({ sourceIds });
    } catch {
      // Ignore release failures so local session cleanup still completes.
    }
  }

  async function releaseInputSourcesForTarget(target: InputTarget | null) {
    if (!target) {
      return;
    }

    const session = getSessionByTarget(target);
    if (!session) {
      return;
    }

    const sourceIds = collectInputSourceIds(session);
    if (!sourceIds.length && !session.inputBusy && !session.inputError.trim() && !session.inputDragActive) {
      return;
    }

    updateSessionByTarget(target, (currentSession) => clearSessionInputState(currentSession));
    await releaseSourceIds(sourceIds);
  }

  function getActiveInputTarget(): InputTarget | null {
    if (activeAiKind.value === "drawio") {
      return drawioBoundKey.value
        ? {
            kind: "drawio",
            key: drawioBoundKey.value
          }
        : null;
    }

    if (activeAiKind.value === "mindmap") {
      return mindmapBoundKey.value
        ? {
            kind: "mindmap",
            key: mindmapBoundKey.value
          }
        : null;
    }

    if (activeAiKind.value === "mermaid") {
      return {
        kind: "mermaid",
        key: mermaidBoundKey.value ?? TEMP_MERMAID_SESSION_KEY
      };
    }

    return null;
  }

  async function clearActiveInputSources() {
    const target = getActiveInputTarget();
    if (!target) {
      return false;
    }

    await releaseInputSourcesForTarget(target);
    return true;
  }

  function syncMermaidSessionFromPendingArtifact(
    key: string,
    pending: AiPendingArtifactState,
    options: {
      keepOpen?: boolean;
      keepCollapsed?: boolean;
      sourceCode?: string;
      documentPath?: string | null;
      documentName?: string;
    } = {}
  ) {
    const currentSession = getMermaidSessionByKey(key) ?? createDefaultMermaidSession();
    const sourceCode = options.sourceCode ?? currentSession.sourceCode;
    const draft = pending.content.trim() ? pending.content : currentSession.draft;
    replaceMermaidSessionForKey(key, {
      ...currentSession,
      open: options.keepOpen ?? currentSession.open,
      documentPath: options.documentPath ?? currentSession.documentPath,
      documentName: options.documentName ?? currentSession.documentName,
      draft,
      hasProposal: Boolean(draft.trim()),
      hasUnacceptedChanges: Boolean(draft.trim()) && draft !== sourceCode,
      generating: false,
      valid: pending.kind === "success",
      repaired: currentSession.repaired,
      composerMode: "default",
      adjustmentError: "",
      sourceCode,
      compareShowingOriginal: false,
      streamBuffer: "",
      thinkingText: "",
      hasStreamedContent: Boolean(draft.trim()),
      error: pending.kind === "success" ? "" : pending.validationError,
      statusKey: pending.kind === "success" ? "ai.status.valid" : "ai.status.invalid",
      statusMessageKey: pending.kind === "success"
        ? "ai.status.validMessage"
        : "ai.status.invalidMessage",
      requiresResolution: Boolean((options.keepOpen ?? currentSession.open) && !(options.keepCollapsed ?? currentSession.panelCollapsed)),
      lastValidationError: pending.kind === "success" ? "" : pending.validationError,
      lastGeneratedDraft: draft,
      model: currentSession.model,
      requestToken: Math.max(currentSession.requestToken, 1),
      runId: pending.sourceRunId || currentSession.runId,
      conversationId: pending.conversationId || currentSession.conversationId,
      panelCollapsed: options.keepCollapsed ?? currentSession.panelCollapsed
    });
  }

  function syncDrawioSessionFromPendingArtifact(
    key: string,
    pending: AiPendingArtifactState,
    options: {
      keepOpen?: boolean;
      keepCollapsed?: boolean;
      originalXml?: string;
    } = {}
  ) {
    const currentSession = getDrawioSessionByKey(key) ?? createDefaultDrawioSession();
    replaceDrawioSessionForKey(key, {
      ...currentSession,
      open: options.keepOpen ?? currentSession.open,
      generating: false,
      valid: pending.kind === "success",
      repaired: currentSession.repaired,
      composerMode: "default",
      adjustmentError: "",
      proposal: pending.content,
      originalXml: options.originalXml ?? currentSession.originalXml,
      previewApplied: pending.kind === "success",
      previewShowingProposal: Boolean(
        pending.kind === "success" &&
        (options.keepOpen ?? currentSession.open) &&
        !(options.keepCollapsed ?? currentSession.panelCollapsed)
      ),
      compareShowingOriginal: false,
      repairAvailable: pending.kind === "repairable-error",
      thinkingText: "",
      hasStreamedContent: Boolean(pending.content.trim()),
      error: pending.kind === "success" ? "" : pending.validationError,
      statusKey: pending.kind === "success" ? "drawio.ai.status.valid" : "drawio.ai.status.invalid",
      statusMessageKey: pending.kind === "success"
        ? "drawio.ai.status.validMessage"
        : "drawio.ai.status.invalidMessage",
      requiresResolution: Boolean((options.keepOpen ?? currentSession.open) && !(options.keepCollapsed ?? currentSession.panelCollapsed)),
      requestToken: Math.max(currentSession.requestToken, 1),
      runId: pending.sourceRunId || currentSession.runId,
      conversationId: pending.conversationId || currentSession.conversationId,
      panelCollapsed: options.keepCollapsed ?? currentSession.panelCollapsed
    });
  }

  function syncMindmapSessionFromPendingArtifact(
    key: string,
    pending: AiPendingArtifactState,
    options: {
      keepOpen?: boolean;
      keepCollapsed?: boolean;
      originalMarkdown?: string;
      originalSource?: string;
    } = {}
  ) {
    const currentSession = getMindmapSessionByKey(key) ?? createDefaultMindmapSession();
    replaceMindmapSessionForKey(key, {
      ...currentSession,
      open: options.keepOpen ?? currentSession.open,
      generating: false,
      valid: pending.kind === "success",
      repaired: currentSession.repaired,
      composerMode: "default",
      adjustmentError: "",
      proposal: pending.content,
      originalMarkdown: options.originalMarkdown ?? currentSession.originalMarkdown,
      originalSource: options.originalSource ?? currentSession.originalSource,
      previewApplied: pending.kind === "success",
      previewShowingProposal: Boolean(
        pending.kind === "success" &&
        (options.keepOpen ?? currentSession.open) &&
        !(options.keepCollapsed ?? currentSession.panelCollapsed)
      ),
      compareShowingOriginal: false,
      repairAvailable: pending.kind === "repairable-error",
      thinkingText: "",
      hasStreamedContent: Boolean(pending.content.trim()),
      error: pending.kind === "success" ? "" : pending.validationError,
      statusKey: pending.kind === "success" ? "mindmap.ai.status.valid" : "mindmap.ai.status.invalid",
      statusMessageKey: pending.kind === "success"
        ? "mindmap.ai.status.validMessage"
        : "mindmap.ai.status.invalidMessage",
      requiresResolution: Boolean((options.keepOpen ?? currentSession.open) && !(options.keepCollapsed ?? currentSession.panelCollapsed)),
      requestToken: Math.max(currentSession.requestToken, 1),
      runId: pending.sourceRunId || currentSession.runId,
      conversationId: pending.conversationId || currentSession.conversationId,
      panelCollapsed: options.keepCollapsed ?? currentSession.panelCollapsed
    });
  }

  function syncSessionCacheFromPendingArtifact(scopeKey: string, pending: AiPendingArtifactState) {
    if (scopeKey.startsWith("drawio-file:") || scopeKey === TEMP_DRAWIO_SESSION_KEY) {
      syncDrawioSessionFromPendingArtifact(scopeKey, pending);
      return;
    }

    if (scopeKey.startsWith("mindmap-file:") || scopeKey === TEMP_MINDMAP_SESSION_KEY) {
      syncMindmapSessionFromPendingArtifact(scopeKey, pending);
      return;
    }

    syncMermaidSessionFromPendingArtifact(scopeKey, pending);
  }

  function buildBindingEntry(key: string | null, restoreSource: "none" | "default" | "cache") {
    return {
      key,
      restoreSource
    };
  }

  function syncDocumentBinding(snapshot: Pick<DocumentSnapshot, "kind" | "path" | "name" | "source"> = documentStore.snapshot) {
    const previousMermaidTarget = mermaidBoundKey.value
      ? {
          kind: "mermaid" as const,
          key: mermaidBoundKey.value
        }
      : null;
    const previousDrawioTarget = drawioBoundKey.value
      ? {
          kind: "drawio" as const,
          key: drawioBoundKey.value
        }
      : null;
    const previousMindmapTarget = mindmapBoundKey.value
      ? {
          kind: "mindmap" as const,
          key: mindmapBoundKey.value
        }
      : null;
    const mermaidKey =
      snapshot.kind === "mermaid-file" || snapshot.kind === "empty"
        ? buildAiSessionKey(snapshot.kind, snapshot.path)
        : null;
    const drawioKey =
      snapshot.kind === "drawio-file"
        ? buildAiSessionKey(snapshot.kind, snapshot.path)
        : null;
    const mindmapKey =
      snapshot.kind === "mindmap-file"
        ? buildAiSessionKey(snapshot.kind, snapshot.path)
        : null;

    if (previousMermaidTarget?.key && previousMermaidTarget.key !== mermaidKey) {
      void releaseInputSourcesForTarget(previousMermaidTarget);
    }

    if (previousDrawioTarget?.key && previousDrawioTarget.key !== drawioKey) {
      void releaseInputSourcesForTarget(previousDrawioTarget);
    }

    if (previousMindmapTarget?.key && previousMindmapTarget.key !== mindmapKey) {
      void releaseInputSourcesForTarget(previousMindmapTarget);
    }

    setActiveDocument(snapshot.kind, snapshot.path);
    mermaidBoundKey.value = mermaidKey;
    drawioBoundKey.value = drawioKey;
    mindmapBoundKey.value = mindmapKey;

    const mermaidRestoreSource = mermaidKey
      ? (mermaidSessionCache.value[mermaidKey] ? "cache" : "default")
      : "none";
    const drawioRestoreSource = drawioKey
      ? (drawioSessionCache.value[drawioKey] ? "cache" : "default")
      : "none";
    const mindmapRestoreSource = mindmapKey
      ? (mindmapSessionCache.value[mindmapKey] ? "cache" : "default")
      : "none";

    mermaidSession.value = mermaidKey
      ? {
          ...createMermaidSessionForDocument(snapshot),
          ...(mermaidSessionCache.value[mermaidKey] ?? {})
        }
      : createDefaultMermaidSession();
    drawioSession.value = drawioKey
      ? {
          ...createDefaultDrawioSession(),
          ...(drawioSessionCache.value[drawioKey] ?? {})
        }
      : createDefaultDrawioSession();
    mindmapSession.value = mindmapKey
      ? {
          ...createDefaultMindmapSession(),
          ...(mindmapSessionCache.value[mindmapKey] ?? {})
        }
      : createDefaultMindmapSession();

    activeBindingSnapshot.value = {
      documentKind: snapshot.kind,
      documentPath: snapshot.path,
      activeTool: activeAiKind.value ? resolveAiToolFromSessionKind(activeAiKind.value) : null,
      mermaid: buildBindingEntry(mermaidKey, mermaidRestoreSource),
      drawio: buildBindingEntry(drawioKey, drawioRestoreSource),
      mindmap: buildBindingEntry(mindmapKey, mindmapRestoreSource)
    };
  }

  function syncCopilotRunStart(options: {
    scopeKey: string;
    tool: AiTool;
    conversationId: string;
    runId?: string;
    stage: "generate" | "repair";
    pendingArtifact: AiPendingArtifactState | null;
  }) {
    const preservePendingSuccess = options.pendingArtifact?.kind === "success";

    if (options.tool === "drawio") {
      const currentSession = getDrawioSessionByKey(options.scopeKey) ?? createDefaultDrawioSession();
      replaceDrawioSessionForKey(options.scopeKey, {
        ...currentSession,
        conversationId: options.conversationId,
        runId: options.runId ?? currentSession.runId,
        requestToken: Math.max(currentSession.requestToken, 1),
        generating: true,
        valid: preservePendingSuccess ? currentSession.valid : false,
        composerMode: "default",
        adjustmentError: "",
        proposal: preservePendingSuccess ? currentSession.proposal : "",
        previewApplied: preservePendingSuccess ? currentSession.previewApplied : false,
        previewShowingProposal: preservePendingSuccess ? currentSession.previewShowingProposal : false,
        compareShowingOriginal: false,
        repairAvailable: false,
        thinkingText: "",
        hasStreamedContent: preservePendingSuccess ? currentSession.hasStreamedContent : false,
        error: "",
        statusKey: options.stage === "repair"
          ? "drawio.ai.status.repairing"
          : "drawio.ai.status.generating",
        statusMessageKey: options.stage === "repair"
          ? "drawio.ai.status.repairingMessage"
          : "drawio.ai.status.generatingMessage",
        requiresResolution: false
      });
      return;
    }

    if (options.tool === "mindmap") {
      const currentSession = getMindmapSessionByKey(options.scopeKey) ?? createDefaultMindmapSession();
      replaceMindmapSessionForKey(options.scopeKey, {
        ...currentSession,
        conversationId: options.conversationId,
        runId: options.runId ?? currentSession.runId,
        requestToken: Math.max(currentSession.requestToken, 1),
        generating: true,
        valid: preservePendingSuccess ? currentSession.valid : false,
        composerMode: "default",
        adjustmentError: "",
        proposal: preservePendingSuccess ? currentSession.proposal : "",
        previewApplied: preservePendingSuccess ? currentSession.previewApplied : false,
        previewShowingProposal: preservePendingSuccess ? currentSession.previewShowingProposal : false,
        compareShowingOriginal: false,
        repairAvailable: false,
        thinkingText: "",
        hasStreamedContent: preservePendingSuccess ? currentSession.hasStreamedContent : false,
        error: "",
        statusKey: options.stage === "repair"
          ? "mindmap.ai.status.repairing"
          : "mindmap.ai.status.generating",
        statusMessageKey: options.stage === "repair"
          ? "mindmap.ai.status.repairingMessage"
          : "mindmap.ai.status.generatingMessage",
        requiresResolution: false
      });
      return;
    }

    const currentSession = getMermaidSessionByKey(options.scopeKey) ?? createDefaultMermaidSession();
    replaceMermaidSessionForKey(options.scopeKey, {
      ...currentSession,
      conversationId: options.conversationId,
      runId: options.runId ?? currentSession.runId,
      requestToken: Math.max(currentSession.requestToken, 1),
      generating: true,
      valid: preservePendingSuccess ? currentSession.valid : false,
      composerMode: "default",
      adjustmentError: "",
      hasProposal: preservePendingSuccess ? currentSession.hasProposal : false,
      compareShowingOriginal: false,
      streamBuffer: "",
      thinkingText: "",
      hasStreamedContent: preservePendingSuccess ? currentSession.hasStreamedContent : false,
      error: "",
      statusKey: options.stage === "repair" ? "ai.status.repairing" : "ai.status.generating",
      statusMessageKey: options.stage === "repair"
        ? "ai.status.repairingMessage"
        : "ai.status.generatingMessage",
      requiresResolution: false
    });
  }

  function syncCopilotRunFailure(options: {
    scopeKey: string;
    tool: AiTool;
    error: string;
    preservePendingSuccess: boolean;
    shellMode?: AiShellMode | "";
  }) {
    if (options.tool === "drawio") {
      updateDrawioSessionForKey(options.scopeKey, (session) => {
        const resolutionVisible = isResolutionVisible({
          panelCollapsed: session.panelCollapsed,
          shellMode: options.shellMode
        });

        if (options.preservePendingSuccess) {
          return {
            ...session,
            generating: false,
            previewApplied: true,
            previewShowingProposal: resolutionVisible,
            repairAvailable: false,
            composerMode: "adjust-pending",
            adjustmentError: options.error,
            error: "",
            statusKey: "drawio.ai.status.valid",
            statusMessageKey: "drawio.ai.status.validMessage",
            requiresResolution: resolutionVisible
          };
        }

        return {
          ...session,
          generating: false,
          valid: false,
          previewApplied: false,
          previewShowingProposal: false,
          compareShowingOriginal: false,
          repairAvailable: false,
          composerMode: "default",
          adjustmentError: "",
          error: options.error,
          thinkingText: "",
          statusKey: "drawio.ai.status.invalid",
          statusMessageKey: "drawio.ai.status.invalidMessage"
        };
      });
      return;
    }

    if (options.tool === "mindmap") {
      updateMindmapSessionForKey(options.scopeKey, (session) => {
        const resolutionVisible = isResolutionVisible({
          panelCollapsed: session.panelCollapsed,
          shellMode: options.shellMode
        });

        if (options.preservePendingSuccess) {
          return {
            ...session,
            generating: false,
            previewApplied: true,
            previewShowingProposal: resolutionVisible,
            repairAvailable: false,
            composerMode: "adjust-pending",
            adjustmentError: options.error,
            error: "",
            statusKey: "mindmap.ai.status.valid",
            statusMessageKey: "mindmap.ai.status.validMessage",
            requiresResolution: resolutionVisible
          };
        }

        return {
          ...session,
          generating: false,
          valid: false,
          previewApplied: false,
          previewShowingProposal: false,
          compareShowingOriginal: false,
          repairAvailable: false,
          composerMode: "default",
          adjustmentError: "",
          error: options.error,
          thinkingText: "",
          statusKey: "mindmap.ai.status.invalid",
          statusMessageKey: "mindmap.ai.status.invalidMessage"
        };
      });
      return;
    }

    updateMermaidSessionForKey(options.scopeKey, (session) => {
      const resolutionVisible = isResolutionVisible({
        panelCollapsed: session.panelCollapsed,
        shellMode: options.shellMode
      });

      if (options.preservePendingSuccess) {
        return {
          ...session,
          generating: false,
          compareShowingOriginal: false,
          composerMode: "adjust-pending",
          adjustmentError: options.error,
          error: "",
          statusKey: "ai.status.valid",
          statusMessageKey: "ai.status.validMessage",
          lastValidationError: "",
          requiresResolution: resolutionVisible
        };
      }

      return {
        ...session,
        generating: false,
        composerMode: "default",
        adjustmentError: "",
        compareShowingOriginal: false,
        error: options.error,
        statusKey: "ai.status.invalid",
        statusMessageKey: "ai.status.invalidMessage"
      };
    });
  }

  function syncCopilotArtifactFinalizedState(options: {
    scopeKey: string;
    tool: AiTool;
    conversationId: string;
    runId: string;
    content: string;
    valid: boolean;
    validationError: string;
    shellMode?: AiShellMode | "";
  }) {
    if (options.tool === "drawio") {
      let shouldProjectProposal = false;
      updateDrawioSessionForKey(options.scopeKey, (session) => {
        const resolutionVisible = isResolutionVisible({
          panelCollapsed: session.panelCollapsed,
          shellMode: options.shellMode
        });
        shouldProjectProposal = Boolean(options.valid && resolutionVisible);

        return {
          ...session,
          open: true,
          conversationId: options.conversationId,
          runId: options.runId,
          generating: false,
          valid: options.valid,
          composerMode: "default",
          adjustmentError: "",
          proposal: options.content,
          previewApplied: options.valid,
          previewShowingProposal: shouldProjectProposal,
          compareShowingOriginal: false,
          repairAvailable: !options.valid && isRepairableProposalFailure(options.content, options.validationError),
          thinkingText: "",
          hasStreamedContent: Boolean(options.content.trim()),
          error: options.valid ? "" : options.validationError,
          statusKey: options.valid ? "drawio.ai.status.valid" : "drawio.ai.status.invalid",
          statusMessageKey: options.valid
            ? "drawio.ai.status.validMessage"
            : "drawio.ai.status.invalidMessage",
          requiresResolution: resolutionVisible
        };
      });
      return;
    }

    if (options.tool === "mindmap") {
      let shouldProjectProposal = false;
      updateMindmapSessionForKey(options.scopeKey, (session) => {
        const resolutionVisible = isResolutionVisible({
          panelCollapsed: session.panelCollapsed,
          shellMode: options.shellMode
        });
        shouldProjectProposal = Boolean(options.valid && resolutionVisible);

        return {
          ...session,
          open: true,
          conversationId: options.conversationId,
          runId: options.runId,
          generating: false,
          valid: options.valid,
          composerMode: "default",
          adjustmentError: "",
          proposal: options.content,
          previewApplied: options.valid,
          previewShowingProposal: shouldProjectProposal,
          compareShowingOriginal: false,
          repairAvailable: !options.valid && isRepairableProposalFailure(options.content, options.validationError),
          thinkingText: "",
          hasStreamedContent: Boolean(options.content.trim()),
          error: options.valid ? "" : options.validationError,
          statusKey: options.valid ? "mindmap.ai.status.valid" : "mindmap.ai.status.invalid",
          statusMessageKey: options.valid
            ? "mindmap.ai.status.validMessage"
            : "mindmap.ai.status.invalidMessage",
          requiresResolution: resolutionVisible
        };
      });
      return;
    }

    updateMermaidSessionForKey(options.scopeKey, (session) => {
      const resolutionVisible = isResolutionVisible({
        panelCollapsed: session.panelCollapsed,
        shellMode: options.shellMode
      });

      return {
        ...session,
        open: true,
        conversationId: options.conversationId,
        runId: options.runId,
        generating: false,
        valid: options.valid,
        composerMode: "default",
        adjustmentError: "",
        draft: options.content,
        hasProposal: Boolean(options.content.trim()),
        hasUnacceptedChanges: Boolean(options.content.trim()) && options.content !== session.sourceCode,
        compareShowingOriginal: false,
        thinkingText: "",
        hasStreamedContent: Boolean(options.content.trim()),
        error: options.valid ? "" : options.validationError,
        statusKey: options.valid ? "ai.status.valid" : "ai.status.invalid",
        statusMessageKey: options.valid
          ? "ai.status.validMessage"
          : "ai.status.invalidMessage",
        requiresResolution: resolutionVisible,
        lastValidationError: options.valid ? "" : options.validationError,
        lastGeneratedDraft: options.content || session.lastGeneratedDraft
      };
    });
  }

  watch(
    mermaidSession,
    (session) => {
      if (mermaidBoundKey.value) {
        setMermaidCacheEntry(mermaidBoundKey.value, session);
      }
    },
    { deep: true }
  );

  watch(
    drawioSession,
    (session) => {
      if (drawioBoundKey.value) {
        setDrawioCacheEntry(drawioBoundKey.value, session);
      }
    },
    { deep: true }
  );

  watch(
    mindmapSession,
    (session) => {
      if (mindmapBoundKey.value) {
        setMindmapCacheEntry(mindmapBoundKey.value, session);
      }
    },
    { deep: true }
  );

  watch(
    () => [documentStore.snapshot.kind, documentStore.snapshot.path],
    () => {
      syncDocumentBinding(documentStore.snapshot);
    },
    {
      immediate: true
    }
  );

  return {
    requestSequence,
    mermaidSession,
    drawioSession,
    mindmapSession,
    mermaidSessionCache,
    drawioSessionCache,
    mindmapSessionCache,
    requestTargets,
    conversationTargets,
    mermaidBoundKey,
    drawioBoundKey,
    mindmapBoundKey,
    activeDocumentKind,
    activeDocumentPath,
    activeAiKind,
    activeBindingSnapshot,
    setActiveDocument,
    nextRequestToken,
    getSessionByTarget,
    getMermaidSessionByKey,
    getDrawioSessionByKey,
    getMindmapSessionByKey,
    replaceMermaidSessionForKey,
    replaceDrawioSessionForKey,
    replaceMindmapSessionForKey,
    updateSessionByTarget,
    updateMermaidSessionForKey,
    updateDrawioSessionForKey,
    updateMindmapSessionForKey,
    releaseInputSourcesForTarget,
    getActiveInputTarget,
    clearActiveInputSources,
    syncSessionCacheFromPendingArtifact,
    syncDocumentBinding,
    isResolutionVisible,
    syncCopilotRunStart,
    syncCopilotRunFailure,
    syncCopilotArtifactFinalizedState
  };
});
