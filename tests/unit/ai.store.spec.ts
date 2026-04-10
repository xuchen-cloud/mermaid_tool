import { flushPromises } from "@vue/test-utils";
import { nextTick } from "vue";
import { createPinia, setActivePinia } from "pinia";

  const {
    mockLoadAiSettings,
    mockSaveAiSettings,
    mockTestAiConnection,
    mockPrepareAiBinarySources,
    mockPrepareAiUrlSource,
    mockReleaseAiInputSources,
    mockGenerateAiMermaidStream,
    mockGenerateAiDrawioStream,
    mockGenerateAiMindmapStream,
    mockListAiShapeLibraryPacks,
    mockListAiSkills,
    mockCreateAiSkillPackage,
    mockImportAiSkillPackage,
    mockRemoveAiSkill,
    mockSetAiSkillEnabled,
    mockResolveAiExecutionPlan,
    mockValidateAiDrawioArtifact,
    mockValidateAiDrawioSemantics,
    mockListAiConversations,
    mockCreateAiConversation,
    mockSetAiConversationActive,
    mockRenameAiConversation,
    mockArchiveAiConversation,
    mockGetAiConversation,
    mockAppendAiMessage,
    mockStartAiRun,
    mockCancelAiRun,
    mockFinalizeAiArtifact,
    mockRestoreAiVersion,
    resetConversationServiceState,
    mockRenderMermaidSvg,
    mockListenToDesktopEvent,
    streamEventHandler
} = vi.hoisted(() => {
  let currentStreamHandler:
    | ((event: { payload?: unknown }) => void)
    | null = null;
  let conversationSequence = 0;
  let messageSequence = 0;
  let runSequence = 0;
  let versionSequence = 0;
  let timestamp = 1_700_000_000_000;
  let conversationsById: Record<string, any> = {};
  let scopeConversationIds: Record<string, string[]> = {};
  let inputSourceIdsByMessageId: Record<string, string[]> = {};

  const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  const createSkillPackage = (enabled = true, source: "builtin" | "local" = "local") => ({
    schemaVersion: 1,
    id: "aws-architecture",
    tool: "drawio",
    name: "AWS Architecture",
    title: "AWS Architecture",
    version: "1.0.0",
    description: "AWS draw.io helper",
    enabled,
    triggers: {
      keywords: ["aws"],
      intents: ["cloud"],
      mode: ["new", "modify"],
      inputSources: [],
      priority: 100
    },
    match: {
      keywords: ["aws"],
      intents: ["cloud"],
      mode: ["new", "modify"],
      inputSources: [],
      priority: 100
    },
    guidance: {
      generate: [],
      repair: []
    },
    promptFragments: {
      generate: [],
      repair: []
    },
    libraries: ["aws4"],
    libraryRefs: ["aws4"],
    rules: [],
    protocolRules: [],
    output: {
      preferVisibleLabels: true,
      fallbackToStandardShapes: true
    },
    outputPolicy: {
      preferVisibleLabels: true,
      fallbackToStandardShapes: true
    },
    examples: [],
    source,
    readOnly: source === "builtin",
    format: "agent-skill-v1",
      entryFile: "SKILL.md"
  });
  const createSource = (overrides: Record<string, unknown> = {}) => ({
    id: "default",
    name: "Default Source",
    baseUrl: "https://example.test/v1",
    model: "mock-model",
    runtimeProfile: "auto",
    tokenConfigured: true,
    runtimeDiagnostics: null,
    ...overrides
  });
  const nextTimestamp = () => ++timestamp;
  const buildScopeKey = (tool: string, filePath: string) => `${tool}:${filePath}`;
  const touchConversation = (conversationId: string) => {
    const detail = conversationsById[conversationId];
    if (!detail) {
      return;
    }

    detail.conversation.updatedAt = nextTimestamp();
  };
  const ensureConversation = (conversationId: string) => {
    const detail = conversationsById[conversationId];
    if (!detail) {
      throw new Error(`Unknown conversation: ${conversationId}`);
    }

    return detail;
  };
  const resetConversationServiceState = () => {
    conversationSequence = 0;
    messageSequence = 0;
    runSequence = 0;
    versionSequence = 0;
    timestamp = 1_700_000_000_000;
    conversationsById = {};
    scopeConversationIds = {};
    inputSourceIdsByMessageId = {};
  };

  return {
    mockLoadAiSettings: vi.fn(async () => ({
      enabled: true,
      activeSourceId: "default",
      sources: [createSource()],
      baseUrl: "https://example.test/v1",
      model: "mock-model",
      runtimeProfile: "auto",
      systemPromptTemplate: "system",
      userPromptTemplate: "user",
      drawioSystemPromptTemplate: "drawio-system",
      drawioUserPromptTemplate: "drawio-user",
      mindmapSystemPromptTemplate: "mindmap-system",
      mindmapUserPromptTemplate: "mindmap-user",
      tokenConfigured: true,
      runtimeSupported: true
    })),
    mockSaveAiSettings: vi.fn(async (draft: Record<string, unknown>) => ({
      enabled: Boolean(draft.enabled),
      activeSourceId: String(draft.activeSourceId ?? "default"),
      sources: Array.isArray(draft.sources)
        ? draft.sources.map((source: Record<string, unknown>) => createSource({
            id: String(source.id ?? "default"),
            name: String(source.name ?? "Default Source"),
            baseUrl: String(source.baseUrl ?? ""),
            model: String(source.model ?? ""),
            runtimeProfile: String(source.runtimeProfile ?? "auto"),
            tokenConfigured: !draft.clearToken
          }))
        : [createSource()],
      baseUrl: String(draft.baseUrl ?? ""),
      model: String(draft.model ?? ""),
      runtimeProfile: String(draft.runtimeProfile ?? "auto"),
      systemPromptTemplate: String(draft.systemPromptTemplate ?? ""),
      userPromptTemplate: String(draft.userPromptTemplate ?? ""),
      drawioSystemPromptTemplate: String(draft.drawioSystemPromptTemplate ?? ""),
      drawioUserPromptTemplate: String(draft.drawioUserPromptTemplate ?? ""),
      mindmapSystemPromptTemplate: String(draft.mindmapSystemPromptTemplate ?? ""),
      mindmapUserPromptTemplate: String(draft.mindmapUserPromptTemplate ?? ""),
      tokenConfigured: !draft.clearToken,
      runtimeSupported: true
    })),
    mockTestAiConnection: vi.fn(async () => ({
      ok: true,
      model: "mock-model",
      endpointHost: "example.test",
      message: "ok"
    })),
    mockPrepareAiBinarySources: vi.fn(async () => ({
      sources: [],
      errors: []
    })),
    mockPrepareAiUrlSource: vi.fn(async ({ url }: { url: string }) => ({
      id: "url-source-1",
      kind: "url",
      name: url,
      mimeType: "text/html",
      charCount: 128,
      sourceUri: url,
      previewDataUrl: null
    })),
    mockReleaseAiInputSources: vi.fn(async () => true),
    mockGenerateAiMermaidStream: vi.fn(async () => ({
      mermaidText: "flowchart TD\n  A[Start] --> B[End]",
      model: "mock-model"
    })),
    mockGenerateAiDrawioStream: vi.fn(async () => ({
      drawioXml: "<mxfile><diagram id=\"page-1\" name=\"Page-1\"><mxGraphModel><root><mxCell id=\"0\"/><mxCell id=\"1\" parent=\"0\"/><mxCell id=\"2\" value=\"A\" vertex=\"1\" parent=\"1\"><mxGeometry x=\"40\" y=\"40\" width=\"120\" height=\"60\" as=\"geometry\"/></mxCell></root></mxGraphModel></diagram></mxfile>",
      model: "mock-model"
    })),
    mockGenerateAiMindmapStream: vi.fn(async () => ({
      mindmapMarkdown: "# Generated Root\n- Child node",
      model: "mock-model"
    })),
    mockListAiShapeLibraryPacks: vi.fn(async () => []),
    mockListAiSkills: vi.fn(async () => []),
    mockCreateAiSkillPackage: vi.fn(async () => createSkillPackage(true, "local")),
    mockImportAiSkillPackage: vi.fn(async () => createSkillPackage(true, "local")),
    mockRemoveAiSkill: vi.fn(async () => true),
    mockSetAiSkillEnabled: vi.fn(async ({ enabled }: { enabled: boolean }) => createSkillPackage(enabled, "local")),
    mockResolveAiExecutionPlan: vi.fn(async ({
      tool,
      action,
      executionStage
    }: {
      tool: string;
      action?: string | null;
      executionStage?: string | null;
    }) => ({
      capabilityPlanId: `${tool}-plan-1`,
      executionPlanId: `${tool}-plan-1`,
      snapshotHash: `${tool}-hash-1`,
      tool,
      action: executionStage === "repair" ? "repair" : action ?? "create",
      stage: executionStage === "repair" ? "repair" : "generate",
      selectionMode: "none",
      selectedPackageIds: [],
      selectedPrimaryPackageIds: [],
      selectedAuxiliaryPackageIds: [],
      selectedSkillIds: [],
      selectedPrimarySkillIds: [],
      selectedAuxiliarySkillIds: [],
      selectedLibraryIds: [],
      reason: [],
      compiledProtocolProfile: `${tool}-v1`,
      compiledPromptProfileVersion: "skill-package-registry-v1",
      createdAt: Date.now(),
      selectedPrimaryPackages: [],
      selectedAuxiliaryPackages: [],
      selectedPackages: [],
      selectedPrimarySkills: [],
      selectedAuxiliarySkills: [],
      selectedSkills: [],
      selectedLibraries: []
    })),
    mockValidateAiDrawioSemantics: vi.fn(async ({
      capabilityPlan,
      executionPlan
    }: {
      capabilityPlan?: { selectedLibraryIds?: string[] } | null;
      executionPlan?: { selectedLibraryIds?: string[] } | null;
    }) => ({
      valid: true,
      issues: [],
      repairMessage: "",
      selectedLibraries: capabilityPlan?.selectedLibraryIds ?? executionPlan?.selectedLibraryIds ?? []
    })),
    mockValidateAiDrawioArtifact: vi.fn(async ({
      xml,
      capabilityPlan,
      executionPlan
    }: {
      xml: string;
      capabilityPlan?: { selectedLibraryIds?: string[] } | null;
      executionPlan?: { selectedLibraryIds?: string[] } | null;
    }) => ({
      valid: !xml.includes("<broken/>") && !xml.includes("<stillBroken/>"),
      canonicalXml: xml,
      issues: xml.includes("<broken/>") || xml.includes("<stillBroken/>")
        ? [{
            stage: "structure",
            cellId: "",
            key: "diagram",
            value: "",
            packId: null,
            reason: "empty-diagram",
            allowedValues: [],
            fallbackValues: [],
            legalCandidates: []
          }]
        : [],
      repairMessage: xml.includes("<broken/>") || xml.includes("<stillBroken/>")
        ? "The previous draw.io draft still resolves to an empty diagram. Restore a non-empty graph with visible shapes or connectors and keep the XML loadable by draw.io."
        : "",
      failureStage: xml.includes("<broken/>") || xml.includes("<stillBroken/>") ? "structure" : null,
      selectedLibraries:
        capabilityPlan?.selectedLibraryIds ?? executionPlan?.selectedLibraryIds ?? []
    })),
    mockListAiConversations: vi.fn(async ({ filePath, tool }: { filePath: string; tool: string }) => {
      const scopeKey = buildScopeKey(tool, filePath);
      const conversationIds = scopeConversationIds[scopeKey] ?? [];
      return clone(
        conversationIds
          .map((conversationId) => conversationsById[conversationId]?.conversation)
          .filter(Boolean)
      );
    }),
    mockCreateAiConversation: vi.fn(async ({
      filePath,
      documentKind,
      tool,
      title
    }: {
      filePath: string;
      documentKind: string;
      tool: string;
      title?: string | null;
    }) => {
      const conversationId = `conversation-${++conversationSequence}`;
      const scopeKey = buildScopeKey(tool, filePath);
      const summary = {
        id: conversationId,
        title: title?.trim() || `${tool} chat`,
        tool,
        documentKind,
        filePath,
        active: true,
        archived: false,
        createdAt: nextTimestamp(),
        updatedAt: nextTimestamp(),
        lastMessageAt: null
      };

      for (const siblingId of scopeConversationIds[scopeKey] ?? []) {
        if (conversationsById[siblingId]) {
          conversationsById[siblingId].conversation.active = false;
        }
      }

      conversationsById[conversationId] = {
        conversation: summary,
        messages: [],
        runs: [],
        versions: []
      };
      scopeConversationIds[scopeKey] = [...(scopeConversationIds[scopeKey] ?? []), conversationId];
      return clone(summary);
    }),
    mockSetAiConversationActive: vi.fn(async ({ conversationId }: { conversationId: string }) => {
      const detail = ensureConversation(conversationId);
      const scopeKey = buildScopeKey(detail.conversation.tool, detail.conversation.filePath);
      for (const siblingId of scopeConversationIds[scopeKey] ?? []) {
        if (conversationsById[siblingId]) {
          conversationsById[siblingId].conversation.active = siblingId === conversationId;
        }
      }
      touchConversation(conversationId);
      return clone(detail.conversation);
    }),
    mockRenameAiConversation: vi.fn(async ({ conversationId, title }: { conversationId: string; title: string }) => {
      const detail = ensureConversation(conversationId);
      detail.conversation.title = title;
      touchConversation(conversationId);
      return clone(detail.conversation);
    }),
    mockArchiveAiConversation: vi.fn(async ({ conversationId }: { conversationId: string }) => {
      const detail = ensureConversation(conversationId);
      detail.conversation.archived = true;
      touchConversation(conversationId);
      return clone(detail.conversation);
    }),
    mockGetAiConversation: vi.fn(async ({ conversationId }: { conversationId: string }) => {
      return clone(ensureConversation(conversationId));
    }),
    mockAppendAiMessage: vi.fn(async ({
      conversationId,
      role,
      text,
      inputSourceIds
    }: {
      conversationId: string;
      role?: "system" | "user" | "assistant" | null;
      text: string;
      inputSourceIds?: string[] | null;
    }) => {
      const detail = ensureConversation(conversationId);
      const messageId = `message-${++messageSequence}`;
      const nextInputSourceIds = [...(inputSourceIds ?? [])];
      inputSourceIdsByMessageId[messageId] = nextInputSourceIds;
      const message = {
        id: messageId,
        conversationId,
        role: role ?? "user",
        text,
        reasoning: "",
        error: "",
        attachments: nextInputSourceIds.map((sourceId) => ({
          id: `attachment-${sourceId}`,
          messageId,
          kind: "text",
          name: sourceId,
          mimeType: "text/plain",
          sourceUri: null,
          charCount: null,
          sha256: sourceId,
          filePath: "",
          createdAt: nextTimestamp()
        })),
        createdAt: nextTimestamp()
      };
      detail.messages = [...detail.messages, message];
      detail.conversation.lastMessageAt = message.createdAt;
      touchConversation(conversationId);
      return clone(message);
    }),
    mockStartAiRun: vi.fn(async ({
      conversationId,
      userMessageId,
      action,
      mergeMode,
      currentContent,
      previousContent,
      validationError,
      shellMode,
      capabilityPlanId,
      capabilitySnapshotHash,
      executionPlanId,
      executionSnapshotHash,
      executionStage,
      validatorFailureStage,
      repairTriggeredByValidator
    }: {
      conversationId: string;
      userMessageId: string;
      action?: string | null;
      mergeMode?: boolean | null;
      currentContent?: string | null;
      previousContent?: string | null;
      validationError?: string | null;
      shellMode?: string | null;
      capabilityPlanId?: string | null;
      capabilitySnapshotHash?: string | null;
      executionPlanId?: string | null;
      executionSnapshotHash?: string | null;
      executionStage?: string | null;
      validatorFailureStage?: string | null;
      repairTriggeredByValidator?: boolean | null;
    }) => {
      const detail = ensureConversation(conversationId);
      const userMessage = detail.messages.find((entry: { id: string }) => entry.id === userMessageId);
      const requestToken = runSequence + 1;
      let artifactCandidate = "";
      let model = "mock-model";
      const resolvedCapabilityPlanId = capabilityPlanId ?? executionPlanId ?? null;
      const resolvedCapabilitySnapshotHash =
        capabilitySnapshotHash ?? executionSnapshotHash ?? null;

      if (detail.conversation.tool === "drawio") {
        const result = await mockGenerateAiDrawioStream({
          prompt: userMessage?.text ?? "",
          action: action ?? null,
          currentXml: currentContent ?? null,
          mergeMode,
          previousXml: previousContent ?? null,
          validationError: validationError ?? null,
          inputSourceIds: [...(inputSourceIdsByMessageId[userMessageId] ?? [])],
          requestToken,
          capabilityPlanId: resolvedCapabilityPlanId,
          capabilitySnapshotHash: resolvedCapabilitySnapshotHash,
          executionStage: executionStage ?? null
        });
        artifactCandidate = result.drawioXml;
        model = result.model;
      } else if (detail.conversation.tool === "mindmap") {
        const result = await mockGenerateAiMindmapStream({
          prompt: userMessage?.text ?? "",
          action: action ?? null,
          currentMarkdown: currentContent ?? null,
          mergeMode,
          previousMarkdown: previousContent ?? null,
          validationError: validationError ?? null,
          inputSourceIds: [...(inputSourceIdsByMessageId[userMessageId] ?? [])],
          requestToken,
          capabilityPlanId: resolvedCapabilityPlanId,
          capabilitySnapshotHash: resolvedCapabilitySnapshotHash,
          executionStage: executionStage ?? null
        });
        artifactCandidate = result.mindmapMarkdown;
        model = result.model;
      } else {
        const result = await mockGenerateAiMermaidStream({
          prompt: userMessage?.text ?? "",
          action: action ?? null,
          currentCode: currentContent ?? null,
          mergeMode,
          previousCode: previousContent ?? null,
          validationError: validationError ?? null,
          inputSourceIds: [...(inputSourceIdsByMessageId[userMessageId] ?? [])],
          requestToken,
          capabilityPlanId: resolvedCapabilityPlanId,
          capabilitySnapshotHash: resolvedCapabilitySnapshotHash,
          executionStage: executionStage ?? null
        });
        artifactCandidate = result.mermaidText;
        model = result.model;
      }

      const runId = `run-${++runSequence}`;
      const run = {
        id: runId,
        conversationId,
        userMessageId,
        assistantMessageId: null,
        tool: detail.conversation.tool,
        providerHost: "example.test",
        model,
        stage: executionStage ?? "generate",
        shellMode: shellMode ?? "floating",
        status: "completed",
        requestMeta: {
          action: action ?? (executionStage === "repair" ? "repair" : mergeMode ? "update" : "create"),
          validatorFailureStage: validatorFailureStage ?? null,
          repairTriggeredByValidator: repairTriggeredByValidator ?? false
        },
        promptTemplateSnapshot: null,
        executionPlanSnapshot: resolvedCapabilityPlanId
          ? {
              capabilityPlanId: resolvedCapabilityPlanId,
              executionPlanId: resolvedCapabilityPlanId,
              snapshotHash: resolvedCapabilitySnapshotHash ?? null
            }
          : null,
        validationErrors: null,
        partialOutput: artifactCandidate,
        reasoningOutput: "",
        artifactCandidate,
        repairAttempted: executionStage === "repair",
        artifactApplied: false,
        error: "",
        createdAt: nextTimestamp(),
        updatedAt: nextTimestamp(),
        completedAt: nextTimestamp()
      };
      detail.runs = [...detail.runs.filter((entry: { id: string }) => entry.id !== runId), run];
      touchConversation(conversationId);
      return clone(run);
    }),
    mockCancelAiRun: vi.fn(async ({ runId }: { runId: string }) => {
      for (const detail of Object.values(conversationsById)) {
        const run = detail.runs.find((entry: { id: string }) => entry.id === runId);
        if (run) {
          run.status = "cancelled";
          run.updatedAt = nextTimestamp();
          run.completedAt = nextTimestamp();
          touchConversation(detail.conversation.id);
          break;
        }
      }
      return true;
    }),
    mockFinalizeAiArtifact: vi.fn(async ({
      conversationId,
      runId,
      content,
      canonicalContent,
      valid,
      validationError,
      validationDetails,
      apply
    }: {
      conversationId: string;
      runId: string;
      content: string;
      canonicalContent?: string | null;
      valid: boolean;
      validationError?: string | null;
      validationDetails?: {
        failureStage?: string | null;
        repairTriggeredByValidator?: boolean | null;
        issueCount?: number | null;
        issueReasons?: string[] | null;
        selectedLibraries?: string[] | null;
      } | null;
      apply?: boolean | null;
    }) => {
      const detail = ensureConversation(conversationId);
      const version = {
        id: `version-${++versionSequence}`,
        conversationId,
        runId,
        tool: detail.conversation.tool,
        content,
        canonicalContent: canonicalContent ?? content,
        valid,
        validationError: validationError ?? "",
        validationSummary: validationDetails
          ? {
              valid,
              failureStage: validationDetails?.failureStage ?? null,
              issueCount: validationDetails?.issueCount ?? 0,
              issueReasons: validationDetails?.issueReasons ?? [],
              selectedLibraries: validationDetails?.selectedLibraries ?? [],
              repairTriggeredByValidator: validationDetails?.repairTriggeredByValidator ?? false,
              repairedAfterRetry: detail.runs.find((entry: { id: string }) => entry.id === runId)?.stage === "repair"
            }
          : null,
        applied: Boolean(apply),
        createdAt: nextTimestamp()
      };
      detail.versions = [version, ...detail.versions];
      const run = detail.runs.find((entry: { id: string }) => entry.id === runId);
      if (run) {
        run.artifactApplied = Boolean(apply);
        run.updatedAt = nextTimestamp();
      }
      touchConversation(conversationId);
      return clone(version);
    }),
    mockRestoreAiVersion: vi.fn(async ({ versionId }: { versionId: string }) => {
      for (const detail of Object.values(conversationsById)) {
        const version = detail.versions.find((entry: { id: string }) => entry.id === versionId);
        if (version) {
          return { version: clone(version) };
        }
      }

      throw new Error(`Unknown version: ${versionId}`);
    }),
    mockRenderMermaidSvg: vi.fn(async (source: string) => {
      if (source.includes("INVALID")) {
        throw new Error("Parse failed");
      }

      const escapedSource = source
        .replaceAll("&", "&amp;")
        .replaceAll("\"", "&quot;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;");

      return {
        svg: `<svg viewBox="0 0 100 100" data-source="${escapedSource}"></svg>`,
        previewBackground: "#fbfbfa"
      };
    }),
    mockListenToDesktopEvent: vi.fn(async (_eventName: string, handler: (event: { payload?: unknown }) => void) => {
      currentStreamHandler = handler;
      return () => {
        currentStreamHandler = null;
      };
    }),
    resetConversationServiceState,
    streamEventHandler: () => currentStreamHandler
  };
});

vi.mock("@/services/aiService", () => ({
  cloneAiSettings: (value: unknown) => JSON.parse(JSON.stringify(value)),
  loadAiSettings: mockLoadAiSettings,
  saveAiSettings: mockSaveAiSettings,
  testAiConnection: mockTestAiConnection,
  prepareAiBinarySources: mockPrepareAiBinarySources,
  prepareAiUrlSource: mockPrepareAiUrlSource,
  releaseAiInputSources: mockReleaseAiInputSources,
  listAiShapeLibraryPacks: mockListAiShapeLibraryPacks,
  listSkillPackages: mockListAiSkills,
  createSkillPackage: mockCreateAiSkillPackage,
  installSkillPackage: mockImportAiSkillPackage,
  uninstallSkillPackage: mockRemoveAiSkill,
  setSkillPackageEnabled: mockSetAiSkillEnabled,
  resolveCapabilityPlan: mockResolveAiExecutionPlan,
  validateAiDrawioArtifact: mockValidateAiDrawioArtifact,
  validateAiDrawioSemantics: mockValidateAiDrawioSemantics,
  generateAiMermaidStream: mockGenerateAiMermaidStream,
  generateAiDrawioStream: mockGenerateAiDrawioStream,
  generateAiMindmapStream: mockGenerateAiMindmapStream
}));

vi.mock("@/services/aiConversationService", () => ({
  listAiConversations: mockListAiConversations,
  createAiConversation: mockCreateAiConversation,
  setAiConversationActive: mockSetAiConversationActive,
  renameAiConversation: mockRenameAiConversation,
  archiveAiConversation: mockArchiveAiConversation,
  getAiConversation: mockGetAiConversation,
  appendAiMessage: mockAppendAiMessage,
  startAiRun: mockStartAiRun,
  cancelAiRun: mockCancelAiRun,
  finalizeAiArtifact: mockFinalizeAiArtifact,
  restoreAiVersion: mockRestoreAiVersion
}));

vi.mock("@/services/desktopApi", () => ({
  listenToDesktopEvent: mockListenToDesktopEvent,
  isTauriEnvironment: vi.fn(() => false)
}));

vi.mock("@/services/mermaidRenderer", () => ({
  renderMermaidSvg: mockRenderMermaidSvg,
  extractSvgDimensions: vi.fn(() => ({
    width: 100,
    height: 100
  }))
}));

vi.mock("@/drawio/drawio-host.js", () => ({
  validateDrawioXml: vi.fn(async ({ xml }: { xml: string }) => xml)
}));

vi.mock("@/mindmap/simple-mind-map-host.js", () => ({
  isMeaningfulMindmapDocument: vi.fn((document: any) => Boolean(document?.root)),
  normalizeMindmapDocument: vi.fn((document: any) => document),
  parseMindmapDocumentText: vi.fn((text: string) => JSON.parse(text)),
  parseMindmapMarkdownText: vi.fn((markdown: string) => ({
    root: { text: markdown.replace(/^#\s*/u, "").split("\n")[0] || "Generated Root" },
    markdown
  })),
  serializeMindmapMarkdown: vi.fn((document: any) => `# ${document?.root?.text ?? "Generated Root"}`)
}));

import { useAiStore } from "@/stores/ai";
import { useAiComposerStore } from "@/stores/aiComposer";
import { useAiRuntimeStore } from "@/stores/aiRuntime";
import { useDocumentStore } from "@/stores/document";
import { useEditorStore } from "@/stores/editor";
import { usePreviewStore } from "@/stores/preview";
import { t } from "@/services/i18n";

describe("ai store", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    window.__MERMAID_TOOL_DESKTOP_API__ = {};
    resetConversationServiceState();
    vi.clearAllMocks();
    vi.useRealTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("preserves a pending token draft while saving connection fields and shows a saved-token mask", async () => {
    const aiStore = useAiStore();

    await aiStore.loadSettings();
    aiStore.draftSettings.token = "sk-new-value";
    aiStore.draftSettings.baseUrl = "https://next.example/v1";

    expect(aiStore.hasSavedTokenMask).toBe(false);

    await aiStore.saveConnectionSettings();

    expect(mockSaveAiSettings).toHaveBeenCalledWith(
      expect.objectContaining({
        baseUrl: "https://next.example/v1",
        model: "mock-model"
      })
    );
    expect(mockSaveAiSettings).not.toHaveBeenCalledWith(
      expect.objectContaining({
        token: "sk-new-value"
      })
    );
    expect(aiStore.draftSettings.token).toBe("sk-new-value");
    expect(aiStore.hasSavedTokenMask).toBe(false);
  });

  it("replaces and clears the saved token explicitly", async () => {
    const aiStore = useAiStore();

    await aiStore.loadSettings();

    expect(aiStore.hasSavedTokenMask).toBe(true);

    aiStore.draftSettings.token = "sk-replacement";
    await aiStore.replaceToken();

    expect(mockSaveAiSettings).toHaveBeenLastCalledWith(
      expect.objectContaining({
        token: "sk-replacement",
        clearToken: false
      })
    );
    expect(aiStore.draftSettings.token).toBe("");
    expect(aiStore.settings.tokenConfigured).toBe(true);
    expect(aiStore.hasSavedTokenMask).toBe(true);

    await aiStore.clearToken();

    expect(mockSaveAiSettings).toHaveBeenLastCalledWith(
      expect.objectContaining({
        token: "",
        clearToken: true
      })
    );
    expect(aiStore.settings.tokenConfigured).toBe(false);
    expect(aiStore.hasSavedTokenMask).toBe(false);
  });

  it("closes an active contextual AI session when AI is disabled", async () => {
    const aiStore = useAiStore();
    const documentStore = useDocumentStore();

    await aiStore.loadSettings();
    documentStore.snapshot.kind = "drawio-file";
    documentStore.snapshot.source = "<mxfile/>";

    await aiStore.openDrawioSession("modify");
    expect(aiStore.drawioSession.open).toBe(true);

    aiStore.draftSettings.enabled = false;
    await aiStore.saveConnectionSettings();

    expect(aiStore.drawioSession.open).toBe(false);
    expect(aiStore.settings.enabled).toBe(false);
  });

  it("keeps Mermaid expanded after generate, auto-renders the result, and locks immediately", async () => {
    const aiStore = useAiStore();
    const documentStore = useDocumentStore();
    const previewStore = usePreviewStore();

    await aiStore.loadSettings();
    documentStore.snapshot.kind = "mermaid-file";
    documentStore.snapshot.name = "diagram.mmd";
    documentStore.snapshot.path = "/ws/diagram.mmd";
    documentStore.snapshot.source = "flowchart TD\n  A[Old] --> B[State]";

    await aiStore.openMermaidInline("modify");
    aiStore.mermaidSession.prompt = "Refresh the current flow";

    await aiStore.generateMermaidInline();

    expect(mockGenerateAiMermaidStream).toHaveBeenCalledTimes(1);
    expect(aiStore.mermaidSession.valid).toBe(true);
    expect(aiStore.mermaidSession.panelCollapsed).toBe(false);
    expect(aiStore.activeAiTriggerState).toBe("success");
    expect(aiStore.mermaidSession.requiresResolution).toBe(true);
    expect(previewStore.svg).toContain("A[Start]");

    expect(await aiStore.collapseActiveContextualAiPanel()).toBe(false);

    expect(aiStore.mermaidSession.panelCollapsed).toBe(false);
    expect(aiStore.mermaidSession.requiresResolution).toBe(true);
    expect(previewStore.svg).toContain("A[Start]");

    await aiStore.closeMermaidInline();
    expect(previewStore.svg).toContain("A[Old]");

    expect(aiStore.mermaidSession.open).toBe(false);
    expect(aiStore.activeAiRequiresResolution).toBe(false);
  });

  it("allows Mermaid generation with input sources only and forwards source ids", async () => {
    const aiStore = useAiStore();
    const documentStore = useDocumentStore();

    await aiStore.loadSettings();
    documentStore.snapshot.kind = "mermaid-file";
    documentStore.snapshot.name = "diagram.mmd";
    documentStore.snapshot.path = "/ws/diagram.mmd";
    documentStore.snapshot.source = "flowchart TD\n  A[Old] --> B[State]";

    await aiStore.openMermaidInline("modify");
    aiStore.mermaidSession = {
      ...aiStore.mermaidSession,
      prompt: "",
      inputSources: [
        {
          id: "source-1",
          kind: "image",
          name: "shot.png",
          mimeType: "image/png",
          charCount: null,
          sourceUri: null,
          previewDataUrl: "data:image/png;base64,AAA"
        }
      ]
    };

    await aiStore.generateMermaidInline();

    expect(mockGenerateAiMermaidStream).toHaveBeenCalledWith(
      expect.objectContaining({
        prompt: "",
        inputSourceIds: ["source-1"]
      })
    );
    expect(aiStore.mermaidSession.valid).toBe(true);
  });

  it("releases cached input sources when closing an AI session", async () => {
    const aiStore = useAiStore();
    const documentStore = useDocumentStore();

    await aiStore.loadSettings();
    documentStore.snapshot.kind = "mermaid-file";
    documentStore.snapshot.name = "diagram.mmd";
    documentStore.snapshot.path = "/ws/diagram.mmd";
    documentStore.snapshot.source = "flowchart TD\n  A[Old] --> B[State]";

    await aiStore.openMermaidInline("modify");
    aiStore.mermaidSession = {
      ...aiStore.mermaidSession,
      inputSources: [
        {
          id: "source-1",
          kind: "image",
          name: "shot.png",
          mimeType: "image/png",
          charCount: null,
          sourceUri: null,
          previewDataUrl: "data:image/png;base64,AAA"
        },
        {
          id: "source-2",
          kind: "text",
          name: "notes.md",
          mimeType: "text/markdown",
          charCount: 42,
          sourceUri: null,
          previewDataUrl: null
        }
      ]
    };

    await aiStore.closeMermaidInline();

    expect(mockReleaseAiInputSources).toHaveBeenCalledWith({
      sourceIds: ["source-1", "source-2"]
    });
    expect(aiStore.mermaidSession.inputSources).toEqual([]);
  });

  it("maps protected URL import failures into localized input errors", async () => {
    const aiStore = useAiStore();
    const documentStore = useDocumentStore();

    mockPrepareAiUrlSource.mockRejectedValueOnce(
      new Error(
        "This page is protected by a security verification challenge. Public webpage import cannot access it directly. Upload a PDF, screenshot, or copied text instead."
      )
    );

    documentStore.snapshot.kind = "mermaid-file";
    documentStore.snapshot.path = "/ws/url-import.mmd";
    documentStore.snapshot.name = "url-import.mmd";
    documentStore.snapshot.source = "flowchart TD\n  A[Doc] --> B[Base]";
    await nextTick();

    await aiStore.addActiveInputUrl("https://example.test/protected");

    expect(mockPrepareAiUrlSource).toHaveBeenCalledWith({
      url: "https://example.test/protected"
    });
    expect(aiStore.mermaidSession.inputBusy).toBe(false);
    expect(aiStore.mermaidSession.inputSources).toEqual([]);
    expect(aiStore.mermaidSession.inputError).toBe(t("ai.input.error.urlProtectedPage"));
  });

  it("remembers independent Mermaid AI sessions per file", async () => {
    const aiStore = useAiStore();
    const documentStore = useDocumentStore();

    documentStore.snapshot.kind = "mermaid-file";
    await aiStore.loadSettings();

    documentStore.snapshot.path = "/ws/a.mmd";
    documentStore.snapshot.name = "a.mmd";
    documentStore.snapshot.source = "flowchart TD\n  A[One] --> B[Two]";
    await nextTick();

    await aiStore.openMermaidInline("modify");
    aiStore.mermaidSession = {
      ...aiStore.mermaidSession,
      prompt: "First prompt",
      draft: "flowchart TD\n  A[First] --> B[Two]",
      hasProposal: true,
      hasUnacceptedChanges: true
    };
    await aiStore.collapseMermaidInline();

    documentStore.snapshot.path = "/ws/b.mmd";
    documentStore.snapshot.name = "b.mmd";
    documentStore.snapshot.source = "flowchart TD\n  X[Alpha] --> Y[Beta]";
    await nextTick();

    await aiStore.openMermaidInline("modify");
    aiStore.mermaidSession = {
      ...aiStore.mermaidSession,
      prompt: "Second prompt",
      draft: "flowchart TD\n  X[Second] --> Y[Beta]",
      hasProposal: true,
      hasUnacceptedChanges: true
    };
    await aiStore.collapseMermaidInline();

    documentStore.snapshot.path = "/ws/a.mmd";
    documentStore.snapshot.name = "a.mmd";
    documentStore.snapshot.source = "flowchart TD\n  A[One] --> B[Two]";
    await nextTick();

    expect(aiStore.mermaidSession.open).toBe(true);
    expect(aiStore.mermaidSession.panelCollapsed).toBe(true);
    expect(aiStore.mermaidSession.prompt).toBe("First prompt");
    expect(aiStore.mermaidSession.draft).toContain("A[First]");

    documentStore.snapshot.path = "/ws/b.mmd";
    documentStore.snapshot.name = "b.mmd";
    documentStore.snapshot.source = "flowchart TD\n  X[Alpha] --> Y[Beta]";
    await nextTick();

    expect(aiStore.mermaidSession.prompt).toBe("Second prompt");
    expect(aiStore.mermaidSession.draft).toContain("X[Second]");
  });

  it("toggles Mermaid compare preview only after the completed result is reopened", async () => {
    const aiStore = useAiStore();
    const documentStore = useDocumentStore();
    const previewStore = usePreviewStore();

    await aiStore.loadSettings();
    documentStore.snapshot.kind = "mermaid-file";
    documentStore.snapshot.name = "diagram.mmd";
    documentStore.snapshot.path = "/ws/diagram.mmd";
    documentStore.snapshot.source = "flowchart TD\n  A[Old] --> B[State]";

    await aiStore.openMermaidInline("modify");
    aiStore.mermaidSession.prompt = "Refresh the flow";
    await aiStore.generateMermaidInline();

    expect(aiStore.mermaidDiffModel).not.toBeNull();
    expect(aiStore.mermaidSession.panelCollapsed).toBe(false);
    expect(aiStore.mermaidSession.compareShowingOriginal).toBe(false);
    expect(previewStore.svg).toContain("A[Start]");

    await aiStore.toggleMermaidComparePreview();

    expect(aiStore.mermaidSession.compareShowingOriginal).toBe(true);
    expect(aiStore.mermaidDiffModel).not.toBeNull();
    expect(previewStore.svg).toContain("A[Old]");

    await aiStore.toggleMermaidComparePreview();

    expect(aiStore.mermaidSession.compareShowingOriginal).toBe(false);
    expect(previewStore.svg).toContain("A[Start]");

    await aiStore.closeMermaidInline();
  });

  it("routes late Mermaid results back to the originating file cache without contaminating the current file", async () => {
    const aiStore = useAiStore();
    const documentStore = useDocumentStore();

    await aiStore.loadSettings();
    documentStore.snapshot.kind = "mermaid-file";
    documentStore.snapshot.path = "/ws/a.mmd";
    documentStore.snapshot.name = "a.mmd";
    documentStore.snapshot.source = "flowchart TD\n  A[Old] --> B[State]";

    mockGenerateAiMermaidStream.mockImplementationOnce(async () => {
      await new Promise((resolve) => window.setTimeout(resolve, 0));
      return {
        mermaidText: "flowchart TD\n  A[Late] --> B[Done]",
        model: "mock-model"
      };
    });

    await aiStore.openActiveContextualAi();
    aiStore.mermaidSession.prompt = "Refresh file A";
    const generationPromise = aiStore.generateMermaidInline();
    await Promise.resolve();
    await Promise.resolve();
    expect(await aiStore.prepareActiveContextualAiForNavigation()).toBe(true);

    documentStore.snapshot.path = "/ws/b.mmd";
    documentStore.snapshot.name = "b.mmd";
    documentStore.snapshot.source = "flowchart TD\n  X[Current] --> Y[State]";
    await nextTick();

    await generationPromise;

    expect(aiStore.mermaidSession.prompt).toBe("");
    expect(aiStore.mermaidSession.draft).toBe("flowchart TD\n  X[Current] --> Y[State]");

    documentStore.snapshot.path = "/ws/a.mmd";
    documentStore.snapshot.name = "a.mmd";
    documentStore.snapshot.source = "flowchart TD\n  A[Old] --> B[State]";
    await nextTick();

    expect(aiStore.mermaidSession.prompt).toBe("Refresh file A");
    expect(aiStore.mermaidSession.draft).toContain("A[Late]");
    expect(aiStore.mermaidSession.panelCollapsed).toBe(true);
  });

  it("allows navigation before viewing a completed result, auto-collapses running panels, and blocks after the result is reopened", async () => {
    const aiStore = useAiStore();
    const documentStore = useDocumentStore();

    await aiStore.loadSettings();
    documentStore.snapshot.kind = "mermaid-file";
    documentStore.snapshot.path = "/ws/diagram.mmd";
    documentStore.snapshot.name = "diagram.mmd";
    documentStore.snapshot.source = "flowchart TD\n  A[Old] --> B[State]";

    mockGenerateAiMermaidStream.mockImplementationOnce(async () => {
      await new Promise((resolve) => window.setTimeout(resolve, 0));
      return {
        mermaidText: "flowchart TD\n  A[Ready] --> B[Done]",
        model: "mock-model"
      };
    });

    await aiStore.openActiveContextualAi();
    aiStore.mermaidSession.prompt = "Refresh the flow";
    const generationPromise = aiStore.generateMermaidInline();
    await Promise.resolve();
    await Promise.resolve();

    expect(aiStore.mermaidSession.panelCollapsed).toBe(false);
    expect(await aiStore.prepareActiveContextualAiForNavigation()).toBe(true);
    expect(aiStore.mermaidSession.panelCollapsed).toBe(true);

    await generationPromise;

    expect(await aiStore.prepareActiveContextualAiForNavigation()).toBe(true);

    await aiStore.openActiveContextualAi();
    expect(aiStore.mermaidSession.requiresResolution).toBe(true);
    expect(await aiStore.prepareActiveContextualAiForNavigation()).toBe(false);
  });

  it("offers manual Mermaid repair after repeated invalid generations", async () => {
    const aiStore = useAiStore();
    const documentStore = useDocumentStore();

    await aiStore.loadSettings();
    documentStore.snapshot.kind = "mermaid-file";
    documentStore.snapshot.name = "diagram.mmd";
    documentStore.snapshot.source = "flowchart TD\n  A[Old] --> B[State]";

    mockGenerateAiMermaidStream
      .mockImplementationOnce(async () => ({
        mermaidText: "flowchart TD\n  INVALID first",
        model: "mock-model"
      }))
      .mockImplementationOnce(async () => ({
        mermaidText: "flowchart TD\n  INVALID second",
        model: "mock-model"
      }))
      .mockImplementationOnce(async ({ previousCode, validationError }: { previousCode?: string | null; validationError?: string | null }) => {
        expect(previousCode).toContain("INVALID second");
        expect(validationError).toBe("Parse failed");
        return {
          mermaidText: "flowchart TD\n  A[Recovered] --> B[End]",
          model: "mock-model"
        };
      });

    await aiStore.openMermaidInline("modify");
    aiStore.mermaidSession.prompt = "Fix the flow";

    await aiStore.generateMermaidInline();

    expect(aiStore.mermaidSession.valid).toBe(false);
    expect(aiStore.mermaidSession.lastGeneratedDraft).toContain("INVALID second");
    expect(aiStore.mermaidSession.lastValidationError).toBe("Parse failed");

    await aiStore.repairMermaidInline();

    expect(aiStore.mermaidSession.valid).toBe(true);
    expect(aiStore.mermaidSession.draft).toContain("Recovered");
    expect(mockGenerateAiMermaidStream).toHaveBeenCalledTimes(3);
  });

  it("projects draw.io AI output even after the floating panel is collapsed, then stages the accepted XML for save", async () => {
    const aiStore = useAiStore();
    const documentStore = useDocumentStore();
    const editorStore = useEditorStore();
    const replaceXml = vi.fn(async () => {});
    const stageXmlForSave = vi.fn(async () => {});

    editorStore.registerDrawioHost({
      exportXml: async () => "<mxfile/>",
      replaceXml,
      stageXmlForSave
    });

    await aiStore.loadSettings();
    documentStore.snapshot.kind = "drawio-file";
    documentStore.snapshot.name = "board.drawio";
    documentStore.snapshot.source = "<mxfile/>";

    mockGenerateAiDrawioStream.mockImplementationOnce(async () => {
      await new Promise((resolve) => window.setTimeout(resolve, 0));
      return {
        drawioXml: "<mxfile><diagram id=\"page-1\" name=\"Page-1\"><mxGraphModel><root><mxCell id=\"0\"/><mxCell id=\"1\" parent=\"0\"/><mxCell id=\"2\" value=\"A\" vertex=\"1\" parent=\"1\"><mxGeometry x=\"40\" y=\"40\" width=\"120\" height=\"60\" as=\"geometry\"/></mxCell></root></mxGraphModel></diagram></mxfile>",
        model: "mock-model"
      };
    });

    await aiStore.openActiveContextualAi();
    aiStore.drawioSession.prompt = "Generate a draw.io diagram";
    const generationPromise = aiStore.generateDrawioSession();
    await Promise.resolve();
    await Promise.resolve();

    expect(aiStore.drawioSession.panelCollapsed).toBe(false);
    expect(aiStore.drawioSession.generating).toBe(true);

    replaceXml.mockClear();
    stageXmlForSave.mockClear();

    expect(await aiStore.collapseDrawioSession()).toBe(true);
    expect(aiStore.drawioSession.panelCollapsed).toBe(true);

    replaceXml.mockClear();
    stageXmlForSave.mockClear();

    await generationPromise;

    expect(replaceXml).toHaveBeenCalledWith({
      xml: aiStore.drawioSession.proposal,
      title: "board.drawio"
    });
    expect(aiStore.drawioSession.previewApplied).toBe(true);
    expect(aiStore.drawioSession.previewShowingProposal).toBe(false);
    expect(aiStore.drawioSession.panelCollapsed).toBe(true);
    expect(aiStore.drawioSession.statusKey).toBe("drawio.ai.status.valid");
    expect(aiStore.drawioSession.requiresResolution).toBe(false);

    replaceXml.mockClear();
    await aiStore.openActiveContextualAi();

    expect(replaceXml).toHaveBeenCalledWith({
      xml: aiStore.drawioSession.proposal,
      title: "board.drawio"
    });
    expect(aiStore.drawioSession.previewShowingProposal).toBe(true);
    expect(aiStore.drawioSession.requiresResolution).toBe(true);

    await aiStore.applyDrawioSession();

    expect(stageXmlForSave).toHaveBeenCalledWith(
      expect.stringContaining("<mxfile"),
      "ai-apply"
    );
    expect(aiStore.drawioSession.open).toBe(false);
  });

  it("falls back to creating a new draw.io diagram when modify is requested for an empty document", async () => {
    const aiStore = useAiStore();
    const documentStore = useDocumentStore();
    const editorStore = useEditorStore();

    editorStore.registerDrawioHost({
      exportXml: async () => "<mxfile/>",
      replaceXml: async () => {},
      stageXmlForSave: async () => {}
    });

    await aiStore.loadSettings();
    documentStore.snapshot.kind = "drawio-file";
    documentStore.snapshot.name = "empty.drawio";
    documentStore.snapshot.path = "/ws/empty.drawio";
    documentStore.snapshot.source = "<mxfile/>";

    await aiStore.openDrawioSession("modify");
    aiStore.drawioSession.prompt = "Create a fresh draw.io diagram";

    await aiStore.generateDrawioSession();

    expect(aiStore.drawioSession.error).toBe("");
    expect(aiStore.drawioSession.valid).toBe(true);
    expect(aiStore.drawioSession.mode).toBe("new");
    expect(mockStartAiRun).toHaveBeenLastCalledWith(
      expect.objectContaining({
        action: "create",
        mergeMode: false,
        currentContent: "",
        previousContent: null,
        validationError: null,
        executionStage: "generate"
      })
    );
  });

  it("toggles draw.io compare preview only after reopening the completed result", async () => {
    const originalXml = "<mxfile><diagram id=\"page-1\" name=\"Page-1\"><mxGraphModel><root><mxCell id=\"0\"/><mxCell id=\"1\" parent=\"0\"/><mxCell id=\"2\" value=\"Old\" vertex=\"1\" parent=\"1\"><mxGeometry x=\"20\" y=\"20\" width=\"120\" height=\"60\" as=\"geometry\"/></mxCell></root></mxGraphModel></diagram></mxfile>";
    const aiStore = useAiStore();
    const documentStore = useDocumentStore();
    const editorStore = useEditorStore();
    const replaceXml = vi.fn(async () => {});
    const stageXmlForSave = vi.fn(async () => {});

    editorStore.registerDrawioHost({
      exportXml: async () => originalXml,
      replaceXml,
      stageXmlForSave
    });

    await aiStore.loadSettings();
    documentStore.snapshot.kind = "drawio-file";
    documentStore.snapshot.name = "board.drawio";
    documentStore.snapshot.source = originalXml;

    await aiStore.openDrawioSession("modify");
    aiStore.drawioSession.prompt = "Refresh the diagram";
    await aiStore.generateDrawioSession();
    const previewProposal = aiStore.drawioSession.proposal;

    replaceXml.mockClear();
    expect(aiStore.drawioSession.panelCollapsed).toBe(false);
    expect(aiStore.drawioSession.previewShowingProposal).toBe(true);

    await aiStore.toggleDrawioComparePreview();
    expect(aiStore.drawioSession.compareShowingOriginal).toBe(true);
    expect(replaceXml).toHaveBeenLastCalledWith({
      xml: originalXml,
      title: "board.drawio"
    });

    await aiStore.applyDrawioSession();

    expect(replaceXml).toHaveBeenNthCalledWith(2, {
      xml: previewProposal,
      title: "board.drawio"
    });
    expect(stageXmlForSave).toHaveBeenCalledWith(
      expect.stringContaining("<mxfile"),
      "ai-apply"
    );
  });

  it("offers manual draw.io repair after automatic repair still fails", async () => {
    const originalXml = "<mxfile><diagram id=\"page-1\" name=\"Page-1\"><mxGraphModel><root><mxCell id=\"0\"/><mxCell id=\"1\" parent=\"0\"/><mxCell id=\"2\" value=\"Old\" vertex=\"1\" parent=\"1\"><mxGeometry x=\"20\" y=\"20\" width=\"120\" height=\"60\" as=\"geometry\"/></mxCell></root></mxGraphModel></diagram></mxfile>";
    const aiStore = useAiStore();
    const documentStore = useDocumentStore();
    const editorStore = useEditorStore();
    const replaceXml = vi.fn(async () => {});
    const stageXmlForSave = vi.fn(async () => {});

    editorStore.registerDrawioHost({
      exportXml: async () => originalXml,
      replaceXml,
      stageXmlForSave
    });

    mockGenerateAiDrawioStream
      .mockImplementationOnce(async () => ({
        drawioXml: "<mxfile><broken/></mxfile>",
        model: "mock-model"
      }))
      .mockImplementationOnce(async () => ({
        drawioXml: "<mxfile><stillBroken/></mxfile>",
        model: "mock-model"
      }))
      .mockImplementationOnce(async ({ previousXml, validationError }: { previousXml?: string | null; validationError?: string | null }) => {
        expect(previousXml).toContain("stillBroken");
        expect(validationError).toBe("The previous draw.io draft still resolves to an empty diagram. Restore a non-empty graph with visible shapes or connectors and keep the XML loadable by draw.io.");
        return {
          drawioXml: "<mxfile><diagram id=\"page-2\" name=\"Page-2\"><mxGraphModel><root><mxCell id=\"0\"/><mxCell id=\"1\" parent=\"0\"/><mxCell id=\"2\" value=\"Recovered\" vertex=\"1\" parent=\"1\"><mxGeometry x=\"20\" y=\"20\" width=\"120\" height=\"60\" as=\"geometry\"/></mxCell></root></mxGraphModel></diagram></mxfile>",
          model: "mock-model"
        };
      });

    await aiStore.loadSettings();
    documentStore.snapshot.kind = "drawio-file";
    documentStore.snapshot.name = "board.drawio";
    documentStore.snapshot.source = originalXml;

    await aiStore.openDrawioSession("modify");
    aiStore.drawioSession.prompt = "Fix the diagram";
    await aiStore.generateDrawioSession();

    expect(aiStore.drawioSession.valid).toBe(false);
    expect(aiStore.drawioSession.repairAvailable).toBe(true);
    expect(aiStore.drawioSession.proposal).toContain("stillBroken");

    await aiStore.repairDrawioSession();

    expect(aiStore.drawioSession.valid).toBe(true);
    expect(aiStore.drawioSession.previewApplied).toBe(true);
    expect(mockGenerateAiDrawioStream).toHaveBeenCalledTimes(3);
    expect(mockStartAiRun).toHaveBeenLastCalledWith(
      expect.objectContaining({
        action: "repair",
        validatorFailureStage: "structure",
        repairTriggeredByValidator: true
      })
    );
    expect(mockFinalizeAiArtifact).toHaveBeenLastCalledWith(
      expect.objectContaining({
        canonicalContent: expect.stringContaining("<mxfile"),
        validationDetails: {
          failureStage: null,
          repairTriggeredByValidator: false,
          issueCount: 0,
          issueReasons: [],
          selectedLibraries: []
        }
      })
    );
  });

  it("projects the mindmap AI result immediately when completion happens with the panel expanded, and requires an explicit response before it can be hidden", async () => {
    const aiStore = useAiStore();
    const documentStore = useDocumentStore();
    const editorStore = useEditorStore();
    const replaceDocument = vi.fn();

    editorStore.registerMindmapHost({
      serializeMarkdown: () => "# Existing Root",
      getDocumentData: () => ({ root: { text: "Existing Root" } }),
      replaceDocument,
      serializeDocument: () => JSON.stringify({ root: { text: "Existing Root" } })
    });

    await aiStore.loadSettings();
    documentStore.snapshot.kind = "mindmap-file";
    documentStore.snapshot.name = "map.mindmap";
    documentStore.snapshot.source = JSON.stringify({ root: { text: "Existing Root" } });

    await aiStore.openMindmapSession("modify");
    aiStore.mindmapSession.prompt = "Grow the map";
    await aiStore.generateMindmapSession();

    expect(aiStore.mindmapSession.previewApplied).toBe(true);
    expect(replaceDocument).toHaveBeenCalledWith({
      root: { text: "Generated Root" },
      markdown: "# Generated Root\n- Child node"
    });
    expect(aiStore.mindmapSession.statusKey).toBe("mindmap.ai.status.valid");
    expect(aiStore.mindmapSession.panelCollapsed).toBe(false);
    expect(aiStore.mindmapSession.requiresResolution).toBe(true);

    expect(await aiStore.collapseActiveContextualAiPanel()).toBe(false);
    expect(replaceDocument).toHaveBeenCalledTimes(1);
    expect(aiStore.mindmapSession.open).toBe(true);
    expect(aiStore.mindmapSession.panelCollapsed).toBe(false);
    expect(aiStore.mindmapSession.requiresResolution).toBe(true);

    await aiStore.closeMindmapSession();

    expect(replaceDocument).toHaveBeenNthCalledWith(2, {
      root: { text: "Existing Root" }
    });
    expect(aiStore.mindmapSession.open).toBe(false);
    expect(aiStore.mindmapSession.requiresResolution).toBe(false);
  });

  it("toggles mindmap compare preview only after reopening the completed result", async () => {
    const aiStore = useAiStore();
    const documentStore = useDocumentStore();
    const editorStore = useEditorStore();
    const replaceDocument = vi.fn();

    editorStore.registerMindmapHost({
      serializeMarkdown: () => "# Existing Root",
      getDocumentData: () => ({ root: { text: "Existing Root" } }),
      replaceDocument,
      serializeDocument: () => JSON.stringify({ root: { text: "Existing Root" } })
    });

    await aiStore.loadSettings();
    documentStore.snapshot.kind = "mindmap-file";
    documentStore.snapshot.name = "map.mindmap";
    documentStore.snapshot.source = JSON.stringify({ root: { text: "Existing Root" } });

    await aiStore.openMindmapSession("modify");
    aiStore.mindmapSession.prompt = "Grow the map";
    await aiStore.generateMindmapSession();

    replaceDocument.mockClear();
    expect(aiStore.mindmapSession.panelCollapsed).toBe(false);

    await aiStore.toggleMindmapComparePreview();
    expect(aiStore.mindmapSession.compareShowingOriginal).toBe(true);
    expect(replaceDocument).toHaveBeenLastCalledWith({
      root: { text: "Existing Root" }
    });

    await aiStore.toggleMindmapComparePreview();
    expect(aiStore.mindmapSession.compareShowingOriginal).toBe(false);
    expect(replaceDocument).toHaveBeenLastCalledWith({
      root: { text: "Generated Root" },
      markdown: "# Generated Root\n- Child node"
    });
  });

  it("ignores late mindmap stream updates after the session is abandoned", async () => {
    const aiStore = useAiStore();
    const documentStore = useDocumentStore();
    const editorStore = useEditorStore();
    const replaceDocument = vi.fn();

    editorStore.registerMindmapHost({
      serializeMarkdown: () => "# Existing Root",
      getDocumentData: () => ({ root: { text: "Existing Root" } }),
      replaceDocument,
      serializeDocument: () => JSON.stringify({ root: { text: "Existing Root" } })
    });

    let resolveGeneration: ((value: { mindmapMarkdown: string; model: string }) => void) | null = null;
    mockGenerateAiMindmapStream.mockImplementationOnce(async ({ requestToken }: { requestToken?: number | null }) => {
      return await new Promise((resolve) => {
        resolveGeneration = resolve;
        setTimeout(() => {
          streamEventHandler()?.({
            payload: {
              requestToken,
              kind: "thinking",
              chunk: "late thinking"
            }
          });
        }, 0);
      });
    });

    await aiStore.loadSettings();
    documentStore.snapshot.kind = "mindmap-file";
    documentStore.snapshot.name = "map.mindmap";
    documentStore.snapshot.source = JSON.stringify({ root: { text: "Existing Root" } });

    await aiStore.openMindmapSession("modify");
    aiStore.mindmapSession.prompt = "Grow the map";
    const generationPromise = aiStore.generateMindmapSession();

    await aiStore.closeMindmapSession();

    streamEventHandler()?.({
      payload: {
        requestToken: 1,
        kind: "content",
        chunk: "# Ignored Root\n- Child"
      }
    });
    resolveGeneration?.({
      mindmapMarkdown: "# Generated Root\n- Child node",
      model: "mock-model"
    });

    await generationPromise;

    expect(aiStore.mindmapSession.open).toBe(false);
    expect(aiStore.mindmapSession.proposal).toBe("");
    expect(replaceDocument).not.toHaveBeenCalled();
  });

  it("uses the latest pending success candidate as the Copilot base without forcing accept first", async () => {
    const aiStore = useAiStore();
    const runtimeStore = useAiRuntimeStore();
    const composerStore = useAiComposerStore();
    const documentStore = useDocumentStore();

    await aiStore.loadSettings();
    documentStore.snapshot.kind = "mermaid-file";
    documentStore.snapshot.path = "/ws/copilot-success.mmd";
    documentStore.snapshot.name = "copilot-success.mmd";
    documentStore.snapshot.source = "flowchart TD\n  A[Document] --> B[Base]";
    await nextTick();

    const scopeKey = "mermaid-file:/ws/copilot-success.mmd";
    const pendingContent = "flowchart TD\n  A[Pending] --> B[Candidate]";
    aiStore.upsertPendingArtifactForScope(
      scopeKey,
      aiStore.buildPendingArtifactForResult({
        conversationId: "pending-conversation-1",
        runId: "pending-run-1",
        versionId: "pending-version-1",
        valid: true,
        content: pendingContent,
        validationError: "",
        baseSource: "document",
        projectionState: "proposal"
      })
    );

    composerStore.setPrompt("Tighten the unpublished candidate");
    const run = await runtimeStore.startConversationRun("generate", "copilot");

    expect(run?.id).toBeTruthy();
    expect(mockStartAiRun).toHaveBeenLastCalledWith(
      expect.objectContaining({
        action: "update",
        currentContent: pendingContent,
        previousContent: null,
        validationError: null,
        executionStage: "generate",
        shellMode: "copilot",
        capabilityPlanId: "mermaid-plan-1",
        capabilitySnapshotHash: "mermaid-hash-1"
      })
    );
    expect(mockResolveAiExecutionPlan).toHaveBeenLastCalledWith(
      expect.objectContaining({
        tool: "mermaid",
        executionStage: "generate",
        manualPackageIds: []
      })
    );
    expect(aiStore.mermaidSession.capabilityPlan).toEqual(
      expect.objectContaining({
        capabilityPlanId: "mermaid-plan-1",
        snapshotHash: "mermaid-hash-1"
      })
    );
    expect(aiStore.activePendingArtifact?.supersededByRunId).toBe(run?.id);

    await aiStore.openMermaidInline("modify");

    expect(aiStore.mermaidSession.generating).toBe(true);
    expect(aiStore.mermaidSession.draft).toBe(pendingContent);
    expect(aiStore.mermaidSession.valid).toBe(true);
  });

  it("treats a pending repairable error as a repair run when Copilot sends another message", async () => {
    const aiStore = useAiStore();
    const runtimeStore = useAiRuntimeStore();
    const composerStore = useAiComposerStore();
    const documentStore = useDocumentStore();

    await aiStore.loadSettings();
    documentStore.snapshot.kind = "mermaid-file";
    documentStore.snapshot.path = "/ws/copilot-repair.mmd";
    documentStore.snapshot.name = "copilot-repair.mmd";
    documentStore.snapshot.source = "flowchart TD\n  A[Document] --> B[Base]";
    await nextTick();

    aiStore.upsertPendingArtifactForScope(
      "mermaid-file:/ws/copilot-repair.mmd",
      aiStore.buildPendingArtifactForResult({
        conversationId: "pending-conversation-2",
        runId: "pending-run-2",
        versionId: "pending-version-2",
        valid: false,
        content: "flowchart TD\n  INVALID candidate",
        validationError: "Parse failed",
        baseSource: "document",
        projectionState: "none"
      })
    );

    composerStore.setPrompt("Fix the invalid candidate");
    await runtimeStore.startConversationRun("generate", "copilot");

    expect(mockStartAiRun).toHaveBeenLastCalledWith(
      expect.objectContaining({
        action: "repair",
        currentContent: "flowchart TD\n  A[Document] --> B[Base]",
        previousContent: "flowchart TD\n  INVALID candidate",
        validationError: "Parse failed",
        executionStage: "repair",
        shellMode: "copilot"
      })
    );

    await aiStore.openMermaidInline("modify");

    expect(aiStore.mermaidSession.generating).toBe(true);
    expect(aiStore.mermaidSession.statusKey).toBe("ai.status.repairing");
    expect(aiStore.mermaidSession.composerMode).toBe("default");
  });

  it("syncs a Copilot-started run into shared running state before the run call resolves", async () => {
    const aiStore = useAiStore();
    const runtimeStore = useAiRuntimeStore();
    const composerStore = useAiComposerStore();
    const documentStore = useDocumentStore();

    await aiStore.loadSettings();
    documentStore.snapshot.kind = "mermaid-file";
    documentStore.snapshot.path = "/ws/copilot-live-sync.mmd";
    documentStore.snapshot.name = "copilot-live-sync.mmd";
    documentStore.snapshot.source = "flowchart TD\n  A[Document] --> B[Base]";
    await nextTick();

    let resolveRun: ((value: any) => void) | null = null;
    mockStartAiRun.mockImplementationOnce(() =>
      new Promise((resolve) => {
        resolveRun = resolve;
      })
    );

    composerStore.setPrompt("Start from Copilot and mirror into floating");
    const startPromise = runtimeStore.startConversationRun("generate", "copilot");
    await flushPromises();

    expect(aiStore.mermaidSession.generating).toBe(true);
    expect(aiStore.activeContextualSessionStage).toBe("running");

    await aiStore.switchAiShellForCurrentFile("floating");

    expect(aiStore.mermaidSession.open).toBe(true);
    expect(aiStore.mermaidSession.panelCollapsed).toBe(false);
    expect(aiStore.mermaidSession.generating).toBe(true);

    resolveRun?.({
      id: "run-live-sync-1",
      conversationId: "conversation-1",
      userMessageId: "message-1",
      assistantMessageId: null,
      tool: "mermaid",
      providerHost: "example.test",
      model: "mock-model",
      stage: "generate",
      shellMode: "copilot",
      status: "running",
      requestMeta: {
        action: "update"
      },
      promptTemplateSnapshot: null,
      executionPlanSnapshot: null,
      validationErrors: null,
      partialOutput: "",
      reasoningOutput: "",
      artifactCandidate: "",
      repairAttempted: false,
      artifactApplied: false,
      error: "",
      createdAt: Date.now(),
      updatedAt: Date.now(),
      completedAt: null
    });

    await startPromise;

    expect(aiStore.mermaidSession.runId).toBe("run-live-sync-1");
  });

  it("marks the shared session as failed when a Copilot-started run fails before creation", async () => {
    const aiStore = useAiStore();
    const runtimeStore = useAiRuntimeStore();
    const composerStore = useAiComposerStore();
    const documentStore = useDocumentStore();

    await aiStore.loadSettings();
    documentStore.snapshot.kind = "mermaid-file";
    documentStore.snapshot.path = "/ws/copilot-start-failure.mmd";
    documentStore.snapshot.name = "copilot-start-failure.mmd";
    documentStore.snapshot.source = "flowchart TD\n  A[Document] --> B[Base]";
    await nextTick();

    mockStartAiRun.mockImplementationOnce(async () => {
      throw new Error("Copilot start failed");
    });

    composerStore.setPrompt("Fail before run creation");

    await expect(runtimeStore.startConversationRun("generate", "copilot")).rejects.toThrow("Copilot start failed");

    expect(aiStore.mermaidSession.generating).toBe(false);
    expect(aiStore.mermaidSession.error).toBe("Copilot start failed");
    expect(aiStore.activeContextualSessionStage).toBe("completed-error");
  });

  it("surfaces capability plan failures before a Copilot draw.io run starts", async () => {
    const aiStore = useAiStore();
    const runtimeStore = useAiRuntimeStore();
    const composerStore = useAiComposerStore();
    const documentStore = useDocumentStore();

    await aiStore.loadSettings();
    documentStore.snapshot.kind = "drawio-file";
    documentStore.snapshot.path = "/ws/copilot-drawio-plan-failure.drawio";
    documentStore.snapshot.name = "copilot-drawio-plan-failure.drawio";
    documentStore.snapshot.source = "<mxfile/>";
    await nextTick();

    mockResolveAiExecutionPlan.mockImplementationOnce(async () => {
      throw new Error("Builtin skill package \"drawio-academic-export\" is missing SKILL.md.");
    });

    composerStore.setPrompt("Create a system overview");

    await expect(runtimeStore.startConversationRun("generate", "copilot")).rejects.toThrow(
      "Builtin skill package \"drawio-academic-export\" is missing SKILL.md."
    );

    expect(runtimeStore.activeRuntime.status).toBe("failed");
    expect(runtimeStore.activeRuntime.error).toBe(
      "Builtin skill package \"drawio-academic-export\" is missing SKILL.md."
    );
    expect(aiStore.drawioSession.generating).toBe(false);
    expect(aiStore.drawioSession.error).toBe(
      "Builtin skill package \"drawio-academic-export\" is missing SKILL.md."
    );
  });

  it("passes draw.io manual skills through the Copilot capability resolver and stores the resolved plan", async () => {
    const aiStore = useAiStore();
    const runtimeStore = useAiRuntimeStore();
    const composerStore = useAiComposerStore();
    const documentStore = useDocumentStore();

    await aiStore.loadSettings();
    documentStore.snapshot.kind = "drawio-file";
    documentStore.snapshot.path = "/ws/copilot-drawio-manual-skills.drawio";
    documentStore.snapshot.name = "copilot-drawio-manual-skills.drawio";
    documentStore.snapshot.source = "<mxfile/>";
    await nextTick();

    composerStore.setManualSkills(["aws-architecture"]);
    composerStore.setPrompt("Create a cloud system overview");

    await runtimeStore.startConversationRun("generate", "copilot");

    expect(mockResolveAiExecutionPlan).toHaveBeenLastCalledWith(
      expect.objectContaining({
        tool: "drawio",
        action: "update",
        executionStage: "generate",
        manualPackageIds: ["aws-architecture"]
      })
    );
    expect(aiStore.drawioSession.capabilityPlan).toEqual(
      expect.objectContaining({
        capabilityPlanId: "drawio-plan-1",
        snapshotHash: "drawio-hash-1"
      })
    );
    expect(aiStore.drawioSession.manualPackageIds).toEqual(["aws-architecture"]);
    expect(mockStartAiRun).toHaveBeenLastCalledWith(
      expect.objectContaining({
        capabilityPlanId: "drawio-plan-1",
        capabilitySnapshotHash: "drawio-hash-1"
      })
    );
  });

  it("resolves a mindmap capability plan for Copilot runs and forwards it to the run request", async () => {
    const aiStore = useAiStore();
    const runtimeStore = useAiRuntimeStore();
    const composerStore = useAiComposerStore();
    const documentStore = useDocumentStore();

    await aiStore.loadSettings();
    documentStore.snapshot.kind = "mindmap-file";
    documentStore.snapshot.path = "/ws/copilot-mindmap-plan.mindmap";
    documentStore.snapshot.name = "copilot-mindmap-plan.mindmap";
    documentStore.snapshot.source = "{\"layout\":\"mindMap\",\"root\":{\"data\":{\"text\":\"Project\"},\"children\":[]}}";
    await nextTick();

    composerStore.setPrompt("Break this plan into milestones and risks");

    await runtimeStore.startConversationRun("generate", "copilot");

    expect(mockResolveAiExecutionPlan).toHaveBeenLastCalledWith(
      expect.objectContaining({
        tool: "mindmap",
        executionStage: "generate",
        manualPackageIds: []
      })
    );
    expect(aiStore.mindmapSession.capabilityPlan).toEqual(
      expect.objectContaining({
        capabilityPlanId: "mindmap-plan-1",
        snapshotHash: "mindmap-hash-1"
      })
    );
    expect(mockStartAiRun).toHaveBeenLastCalledWith(
      expect.objectContaining({
        capabilityPlanId: "mindmap-plan-1",
        capabilitySnapshotHash: "mindmap-hash-1"
      })
    );
  });

  it("keeps the previous pending success candidate active when a re-modification fails", async () => {
    const aiStore = useAiStore();
    const documentStore = useDocumentStore();
    const previewStore = usePreviewStore();

    await aiStore.loadSettings();
    documentStore.snapshot.kind = "mermaid-file";
    documentStore.snapshot.path = "/ws/adjust-failure.mmd";
    documentStore.snapshot.name = "adjust-failure.mmd";
    documentStore.snapshot.source = "flowchart TD\n  A[Document] --> B[Base]";
    await nextTick();

    const scopeKey = "mermaid-file:/ws/adjust-failure.mmd";
    const pendingContent = "flowchart TD\n  A[Pending] --> B[Candidate]";
    aiStore.upsertPendingArtifactForScope(
      scopeKey,
      aiStore.buildPendingArtifactForResult({
        conversationId: "pending-conversation-3",
        runId: "pending-run-3",
        versionId: "pending-version-3",
        valid: true,
        content: pendingContent,
        validationError: "",
        baseSource: "document",
        projectionState: "proposal"
      })
    );

    await aiStore.openMermaidInline("modify");
    aiStore.reopenMermaidInlinePrompt();
    aiStore.mermaidSession.prompt = "Break the candidate";

    mockGenerateAiMermaidStream
      .mockImplementationOnce(async () => ({
        mermaidText: "flowchart TD\n  INVALID first",
        model: "mock-model"
      }))
      .mockImplementationOnce(async () => ({
        mermaidText: "flowchart TD\n  INVALID second",
        model: "mock-model"
      }));

    await aiStore.generateMermaidInline();

    expect(aiStore.activePendingArtifact?.content).toBe(pendingContent);
    expect(aiStore.activePendingArtifact?.supersededByRunId).toBe("");
    expect(aiStore.mermaidSession.draft).toBe(pendingContent);
    expect(aiStore.mermaidSession.valid).toBe(true);
    expect(aiStore.mermaidSession.composerMode).toBe("adjust-pending");
    expect(aiStore.mermaidSession.adjustmentError).toBe("Parse failed");
    expect(previewStore.svg).toContain("A[Pending]");
  });

  it("proxies composer state through aiStore for the active contextual session", async () => {
    const aiStore = useAiStore();
    const composerStore = useAiComposerStore();
    const documentStore = useDocumentStore();

    documentStore.snapshot.kind = "drawio-file";
    documentStore.snapshot.path = "/ws/shared-composer.drawio";
    documentStore.snapshot.name = "shared-composer.drawio";
    documentStore.snapshot.source = "<mxfile/>";
    await nextTick();

    composerStore.setPrompt("Shared draw.io draft");
    composerStore.setInputError("Upload failed");

    expect(aiStore.drawioSession.prompt).toBe("Shared draw.io draft");
    expect(aiStore.drawioSession.inputError).toBe("Upload failed");

    aiStore.drawioSession = {
      ...aiStore.drawioSession,
      prompt: "Updated from session cache"
    };
    await nextTick();

    expect(composerStore.prompt).toBe("Updated from session cache");
  });

  it("reopens a shared drafting session after switching back from Copilot to Floating", async () => {
    const aiStore = useAiStore();
    const composerStore = useAiComposerStore();
    const documentStore = useDocumentStore();

    await aiStore.loadSettings();
    documentStore.snapshot.kind = "mermaid-file";
    documentStore.snapshot.path = "/ws/shared-shell.mmd";
    documentStore.snapshot.name = "shared-shell.mmd";
    documentStore.snapshot.source = "flowchart TD\n  A[Doc] --> B[Base]";
    await nextTick();

    await aiStore.switchAiShellForCurrentFile("copilot");
    composerStore.setPrompt("Keep this cross-shell draft");

    expect(aiStore.mermaidSession.open).toBe(false);
    expect(aiStore.activeContextualSessionStage).toBe("drafting");

    await aiStore.switchAiShellForCurrentFile("floating");

    expect(aiStore.mermaidSession.open).toBe(true);
    expect(aiStore.mermaidSession.panelCollapsed).toBe(false);
    expect(aiStore.mermaidSession.prompt).toBe("Keep this cross-shell draft");
    expect(aiStore.activeContextualSessionStage).toBe("drafting");
  });
});
