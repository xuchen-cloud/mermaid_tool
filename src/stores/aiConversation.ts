import { computed, ref, watch } from "vue";
import { defineStore } from "pinia";

import {
  archiveAiConversation,
  createAiConversation,
  getAiConversation,
  listAiConversations,
  renameAiConversation,
  restoreAiVersion,
  setAiConversationActive
} from "@/services/aiConversationService";
import { buildAiConversationValidationReport } from "@/services/aiConversationDiagnostics";
import {
  loadAiActiveConversationMap,
  saveAiActiveConversationMap
} from "@/services/storage";
import { useDocumentStore } from "@/stores/document";
import type {
  AiArtifactVersion,
  AiConversationDetail,
  AiConversationMessage,
  AiConversationSummary,
  AiTool,
  DocumentKind
} from "@/types/workbench";

function resolveToolFromDocumentKind(kind: DocumentKind): AiTool | null {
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

function buildConversationScopeKey(tool: AiTool | null, path: string | null) {
  if (!tool) {
    return "";
  }

  return `${tool}:${path || "__temporary__"}`;
}

function isUnavailableDesktopApiError(error: unknown) {
  if (!(error instanceof Error)) {
    return false;
  }

  return error.message.includes("Desktop API is unavailable");
}

export const useAiConversationStore = defineStore("aiConversation", () => {
  const documentStore = useDocumentStore();
  const conversationLists = ref<Record<string, AiConversationSummary[]>>({});
  const conversationDetails = ref<Record<string, AiConversationDetail>>({});
  const activeConversationMap = ref<Record<string, string>>(loadAiActiveConversationMap());
  const loadingLists = ref<Record<string, boolean>>({});
  const loadingConversationId = ref("");

  const activeTool = computed<AiTool | null>(() =>
    resolveToolFromDocumentKind(documentStore.snapshot.kind)
  );
  const activeScopeKey = computed(() =>
    buildConversationScopeKey(activeTool.value, documentStore.snapshot.path)
  );
  const activeConversationId = computed(() => activeConversationMap.value[activeScopeKey.value] ?? "");
  const activeConversationSummaries = computed(() =>
    conversationLists.value[activeScopeKey.value] ?? []
  );
  const activeConversation = computed(() => {
    const conversationId = activeConversationId.value;
    return conversationId ? conversationDetails.value[conversationId] ?? null : null;
  });
  const activeMessages = computed(() => activeConversation.value?.messages ?? []);
  const activeRuns = computed(() => activeConversation.value?.runs ?? []);
  const activeVersions = computed(() => activeConversation.value?.versions ?? []);
  const activeValidationReport = computed(() => {
    const detail = activeConversation.value;
    if (!detail) {
      return null;
    }

    return buildAiConversationValidationReport(
      detail.conversation.id,
      detail.conversation.tool,
      detail.versions
    );
  });
  const supported = computed(() => Boolean(activeTool.value));

  function persistActiveConversationMap() {
    saveAiActiveConversationMap(activeConversationMap.value);
  }

  function rememberActiveConversation(scopeKey: string, conversationId: string) {
    activeConversationMap.value = {
      ...activeConversationMap.value,
      [scopeKey]: conversationId
    };
    persistActiveConversationMap();
  }

  async function refreshConversationDetail(conversationId: string) {
    if (!conversationId) {
      return null;
    }

    loadingConversationId.value = conversationId;
    try {
      const detail = await getAiConversation({ conversationId });
      conversationDetails.value = {
        ...conversationDetails.value,
        [conversationId]: detail
      };
      return detail;
    } finally {
      if (loadingConversationId.value === conversationId) {
        loadingConversationId.value = "";
      }
    }
  }

  async function ensureActiveFileConversations(force = false) {
    if (!supported.value || !activeTool.value || !activeScopeKey.value) {
      return null;
    }

    if (!force && loadingLists.value[activeScopeKey.value]) {
      return null;
    }

    loadingLists.value = {
      ...loadingLists.value,
      [activeScopeKey.value]: true
    };

    try {
      let conversations = await listAiConversations({
        filePath: documentStore.snapshot.path || "__temporary__",
        tool: activeTool.value
      });

      if (!conversations.length) {
        const created = await createAiConversation({
          filePath: documentStore.snapshot.path || "__temporary__",
          documentKind: documentStore.snapshot.kind,
          tool: activeTool.value,
          title: documentStore.snapshot.name || `${activeTool.value} chat`
        });
        conversations = [created];
      }

      conversationLists.value = {
        ...conversationLists.value,
        [activeScopeKey.value]: conversations
      };

      const preferredConversationId = activeConversationMap.value[activeScopeKey.value];
      const resolvedActiveConversation =
        conversations.find((conversation) => conversation.id === preferredConversationId) ??
        conversations.find((conversation) => conversation.active) ??
        conversations[0] ??
        null;

      if (!resolvedActiveConversation) {
        return null;
      }

      if (!resolvedActiveConversation.active) {
        await setAiConversationActive({ conversationId: resolvedActiveConversation.id });
      }

      rememberActiveConversation(activeScopeKey.value, resolvedActiveConversation.id);
      return await refreshConversationDetail(resolvedActiveConversation.id);
    } finally {
      loadingLists.value = {
        ...loadingLists.value,
        [activeScopeKey.value]: false
      };
    }
  }

  async function createConversationForActiveFile(title = "") {
    if (!supported.value || !activeTool.value || !activeScopeKey.value) {
      return null;
    }

    const conversation = await createAiConversation({
      filePath: documentStore.snapshot.path || "__temporary__",
      documentKind: documentStore.snapshot.kind,
      tool: activeTool.value,
      title: title.trim() || documentStore.snapshot.name || `${activeTool.value} chat`
    });
    await ensureActiveFileConversations(true);
    rememberActiveConversation(activeScopeKey.value, conversation.id);
    return await refreshConversationDetail(conversation.id);
  }

  async function activateConversation(conversationId: string) {
    if (!supported.value || !activeScopeKey.value) {
      return null;
    }

    await setAiConversationActive({ conversationId });
    rememberActiveConversation(activeScopeKey.value, conversationId);
    await ensureActiveFileConversations(true);
    return await refreshConversationDetail(conversationId);
  }

  async function renameConversationTitle(conversationId: string, title: string) {
    const updated = await renameAiConversation({ conversationId, title });
    await ensureActiveFileConversations(true);
    return updated;
  }

  async function archiveConversationById(conversationId: string) {
    await archiveAiConversation({ conversationId });
    await ensureActiveFileConversations(true);
  }

  async function refreshActiveConversation() {
    if (!activeConversationId.value) {
      return await ensureActiveFileConversations(true);
    }

    return await refreshConversationDetail(activeConversationId.value);
  }

  async function restoreVersion(versionId: string) {
    const result = await restoreAiVersion({ versionId });
    await refreshActiveConversation();
    return result.version;
  }

  function upsertConversationDetail(detail: AiConversationDetail) {
    conversationDetails.value = {
      ...conversationDetails.value,
      [detail.conversation.id]: detail
    };
  }

  function getConversationDetailById(conversationId: string) {
    return conversationDetails.value[conversationId] ?? null;
  }

  function getConversationSummaryById(conversationId: string) {
    const directDetail = conversationDetails.value[conversationId];
    if (directDetail) {
      return directDetail.conversation;
    }

    for (const list of Object.values(conversationLists.value)) {
      const match = list.find((conversation) => conversation.id === conversationId);
      if (match) {
        return match;
      }
    }

    return null;
  }

  function prependOptimisticVersion(version: AiArtifactVersion) {
    const conversationId = version.conversationId;
    const currentDetail = conversationDetails.value[conversationId];
    if (!currentDetail) {
      return;
    }

    conversationDetails.value = {
      ...conversationDetails.value,
      [conversationId]: {
        ...currentDetail,
        versions: [version, ...currentDetail.versions.filter((entry) => entry.id !== version.id)]
      }
    };
  }

  function upsertConversationMessage(message: AiConversationMessage) {
    const currentDetail = conversationDetails.value[message.conversationId];
    if (!currentDetail) {
      return;
    }

    conversationDetails.value = {
      ...conversationDetails.value,
      [message.conversationId]: {
        ...currentDetail,
        messages: currentDetail.messages.some((entry) => entry.id === message.id)
          ? currentDetail.messages.map((entry) => (entry.id === message.id ? message : entry))
          : [...currentDetail.messages, message]
      }
    };
  }

  watch(
    () => [documentStore.snapshot.kind, documentStore.snapshot.path],
    () => {
      void ensureActiveFileConversations().catch((error) => {
        if (isUnavailableDesktopApiError(error)) {
          return null;
        }

        console.error("ensureActiveFileConversations failed", error);
        return null;
      });
    },
    { immediate: true }
  );

  return {
    supported,
    activeTool,
    activeScopeKey,
    activeConversationId,
    activeConversationSummaries,
    activeConversation,
    activeMessages,
    activeRuns,
    activeVersions,
    activeValidationReport,
    loadingConversationId,
    ensureActiveFileConversations,
    createConversationForActiveFile,
    activateConversation,
    renameConversationTitle,
    archiveConversationById,
    refreshActiveConversation,
    refreshConversationDetail,
    restoreVersion,
    upsertConversationDetail,
    upsertConversationMessage,
    getConversationDetailById,
    getConversationSummaryById,
    prependOptimisticVersion
  };
});
