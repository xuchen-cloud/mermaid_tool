export type DocumentKind = "empty" | "mermaid-file" | "drawio-file" | "mindmap-file";
export type WindowSessionMode = "workspace" | "temporary-file";

export type WorkspaceNodeType = "file" | "directory";
export type WorkspaceFileType = "mermaid" | "drawio" | "mindmap";
export type WorkspaceSortMode = "name" | "updated" | "created";
export type UiDensity = "compact" | "comfortable";
export type UiLanguage = "zh-CN" | "en";
export type SettingsSectionId =
  | "workspace"
  | "editor-appearance"
  | "diagram-defaults"
  | "ai-connection"
  | "ai-prompts"
  | "ai-skills";
export type StatusTone = "idle" | "success" | "warning" | "error" | "rendering";
export type ExportTarget = "svg" | "png" | "jpeg" | "pptx" | "drawio" | "mindmap";
export type AiMode = "new" | "modify";
export type AiPromptFamily = "mermaid" | "drawio" | "mindmap";
export type AiPromptMode = "default" | "custom";
export type AiTool = "mermaid" | "drawio" | "mindmap";
export type AiExecutionStage = "generate" | "repair";
export type AiExecutionSelectionMode = "manual" | "auto" | "none";
export type AiSkillSource = "builtin" | "local";
export type AiSkillKind = "domain" | "layout" | "notation";
export type AiProviderAdapter = "legacy_text" | "json_actions" | "openai_tools" | "responses_tools";
export type AiProviderRuntimeProfile = "auto" | "text_only" | "structured_json" | "native_tools";
export type AiShellMode = "floating" | "copilot";
export type AiCopilotPanelView = "dialogue" | "versions";
export type AiComposerMode = "default" | "adjust-pending";
export type AiSessionStage =
  | "idle"
  | "drafting"
  | "running"
  | "completed-success"
  | "completed-error";
export type AiTriggerState = "idle" | "running" | "success" | "error";
export type AiPendingArtifactKind = "success" | "repairable-error" | "nonrepairable-error";
export type AiPendingArtifactBaseSource = "document" | "pending-artifact";
export type AiSessionBindingRestoreSource = "none" | "default" | "cache";
export type AiSharedPanelStage =
  | "idle"
  | "thinking"
  | "rendering"
  | "confirm"
  | "failed-repairable"
  | "failed-nonrepairable"
  | "adjust-pending";
export type AiConversationEventType =
  | "run_started"
  | "delta_reasoning"
  | "delta_content"
  | "tool_started"
  | "tool_completed"
  | "tool_failed"
  | "artifact_candidate"
  | "run_completed"
  | "run_failed"
  | "run_cancelled";

export interface WorkspaceNode {
  type: WorkspaceNodeType;
  fileType?: WorkspaceFileType | null;
  name: string;
  path: string;
  updatedAt: number;
  createdAt: number;
  fileCount: number;
  children?: WorkspaceNode[] | null;
}

export interface WorkspaceTreeState {
  rootPath: string | null;
  rootNode: WorkspaceNode | null;
  nodesByPath: Record<string, WorkspaceNode>;
  childrenByPath: Record<string, string[]>;
  loadedPaths: string[];
  expandedPaths: string[];
  selectedPath: string | null;
  openTabs: string[];
  sortMode: WorkspaceSortMode;
  renamingNodePath: string | null;
  renameDraft: string;
  pendingCreate: WorkspacePendingCreateState | null;
  dragState: WorkspaceDragState | null;
}

export interface WorkspacePendingCreateState {
  parentPath: string;
  kind: WorkspaceNodeType;
  fileType?: WorkspaceFileType | null;
  draftName: string;
  tempPath: string;
  createdAt: number;
  updatedAt: number;
}

export interface WorkspaceDropTarget {
  mode: "root" | "inside" | "sibling";
  path: string;
  anchorPath?: string | null;
}

export interface WorkspaceDragState {
  path: string;
  target: WorkspaceDropTarget | null;
  startX?: number;
  startY?: number;
  active?: boolean;
}

export interface DocumentSnapshot {
  name: string;
  path: string | null;
  kind: DocumentKind;
  source: string;
  dirty: boolean;
  lastSavedAt: number | null;
}

export interface EditorSelection {
  start: number;
  end: number;
}

export type MindmapInspectorScope = "none" | "root" | "second" | "node" | "mixed";

export interface MindmapInspectorContext {
  scope: MindmapInspectorScope;
  selectionCount: number;
  hasSelection: boolean;
  hasSingleSelection: boolean;
  canToggleExpand: boolean;
  canFocusNode: boolean;
  hasChildren: boolean;
  isExpanded: boolean;
  titleKey: string;
  helperKey?: string;
}

export interface MindmapInspectorSnapshot {
  context: MindmapInspectorContext;
  layout: string;
  theme: Record<string, any>;
}

export interface PreviewDimensions {
  width: number;
  height: number;
}

export interface PreviewViewportState {
  scale: number;
  fitScale: number;
  autoFit: boolean;
  minScale: number;
  maxScale: number;
  highlightedLines: number[];
  primaryHighlightedLine: number | null;
  activeSourceKey: string | null;
}

export interface PreviewCompareItemState {
  svg: string;
  error: string;
  backgroundColor: string;
  dimensions: PreviewDimensions;
  scale: number;
  fitScale: number;
  autoFit: boolean;
  minScale: number;
  maxScale: number;
}

export interface PreviewCompareState {
  active: boolean;
  layout: "rows" | "columns";
  before: PreviewCompareItemState;
  after: PreviewCompareItemState;
}

export interface PreviewSourceSelection {
  lines: number[];
  primaryLine: number | null;
}

export interface PreviewSourceMapEntry {
  kind: string;
  key?: string;
  from?: string;
  to?: string;
  index?: number;
}

export interface AiRequest {
  prompt: string;
  mode: AiMode;
  currentCode?: string;
  previousCode?: string;
  validationError?: string;
  requestToken: number;
}

export interface AiProposal {
  source: string;
  model: string;
  repaired?: boolean;
  valid?: boolean;
}

export interface ThemeTokens {
  colors: {
    bg: string;
    bgSubtle: string;
    bgMuted: string;
    canvas: string;
    bgHover: string;
    bgActive: string;
    border: string;
    borderStrong: string;
    text: string;
    textMuted: string;
    textSoft: string;
    accent: string;
    danger: string;
    success: string;
  };
  fonts: {
    sans: string;
    serif: string;
    mono: string;
  };
  radii: {
    sm: string;
    md: string;
    lg: string;
    xl: string;
  };
}

export interface StatusDescriptor {
  tone: StatusTone;
  label: string;
  message: string;
}

export interface DesktopFileFilter {
  name: string;
  extensions: string[];
}

export interface WorkspaceSelectionResult {
  canceled: boolean;
  rootPath?: string | null;
  root?: WorkspaceNode | null;
  children?: WorkspaceNode[] | null;
  suggestedFilePath?: string | null;
}

export interface WorkspaceOpenResult {
  rootPath: string;
  root: WorkspaceNode;
  children: WorkspaceNode[];
  suggestedFilePath?: string | null;
}

export interface WorkspaceChildrenResult {
  directoryPath: string;
  children: WorkspaceNode[];
}

export interface WorkspaceEntryResult {
  kind: WorkspaceNodeType;
  path: string;
  fileType?: WorkspaceFileType | null;
}

export interface BasicPathResult {
  path: string;
}

export interface DeleteWorkspaceEntryResult {
  ok: boolean;
  path: string;
  archivedPath: string;
}

export interface OpenTextFileResult {
  canceled: boolean;
  filePath?: string | null;
  text?: string | null;
}

export interface ReadTextFileResult {
  filePath: string;
  text: string;
}

export interface SaveFileResult {
  canceled: boolean;
  filePath?: string | null;
}

export interface RecentWorkspaceEntry {
  rootPath: string;
  label: string;
  lastOpenedAt: number;
}

export interface WindowWorkspaceContextPayload {
  windowLabel: string;
  workspaceRoot?: string | null;
  openTabs: string[];
  activeFilePath?: string | null;
}

export interface PendingExternalOpenPayload {
  sourcePath: string;
  fileType: WorkspaceFileType;
  source: string;
}

export interface WorkspaceFileOpenRequest {
  filePath: string;
}

export interface AiSettingsSnapshot {
  enabled: boolean;
  baseUrl: string;
  model: string;
  runtimeProfile: AiProviderRuntimeProfile;
  systemPromptTemplate: string;
  userPromptTemplate: string;
  drawioSystemPromptTemplate: string;
  drawioUserPromptTemplate: string;
  mindmapSystemPromptTemplate: string;
  mindmapUserPromptTemplate: string;
  debugLoggingEnabled: boolean;
  debugLogDir: string;
  tokenConfigured: boolean;
  runtimeSupported: boolean;
}

export type AiInputSourceKind = "image" | "pdf" | "text" | "url";

export interface AiInputSourceSummary {
  id: string;
  kind: AiInputSourceKind;
  name: string;
  mimeType?: string | null;
  charCount?: number | null;
  sourceUri?: string | null;
  previewDataUrl?: string | null;
}

export interface AiBinarySourceUploadItem {
  name: string;
  mimeType?: string | null;
  buffer: ArrayBuffer | Uint8Array;
}

export interface PrepareAiBinarySourcesPayload {
  items: AiBinarySourceUploadItem[];
}

export interface PrepareAiBinarySourcesResult {
  sources: AiInputSourceSummary[];
  errors: string[];
}

export interface PrepareAiUrlSourcePayload {
  url: string;
}

export interface ReleaseAiInputSourcesPayload {
  sourceIds: string[];
}

export interface SaveAiSettingsPayload {
  enabled: boolean;
  baseUrl: string;
  model: string;
  runtimeProfile?: AiProviderRuntimeProfile | null;
  systemPromptTemplate?: string;
  userPromptTemplate?: string;
  drawioSystemPromptTemplate?: string;
  drawioUserPromptTemplate?: string;
  mindmapSystemPromptTemplate?: string;
  mindmapUserPromptTemplate?: string;
  debugLoggingEnabled?: boolean;
  token?: string;
  clearToken?: boolean;
}

export interface AiProviderCapabilities {
  imageInput: boolean;
  jsonSchema: boolean;
  nativeToolCalling: boolean;
  responsesApi: boolean;
}

export interface ShapeLibraryCoverageMetadata {
  vendorCount: number;
  runtimeAllowedCount: number;
  curationDelta: number;
  lastExtractedAt?: string | null;
}

export interface ShapeLibraryPack {
  id: string;
  tool: AiTool;
  syntaxKind: string;
  vendorRevision: string;
  aliases: string[];
  searchTags: string[];
  stylePrefixes: string[];
  allowedShapes: string[];
  allowedParams: Record<string, string[]>;
  usageTemplates: string[];
  degradeTo: string[];
  snippetTemplates: {
    generate?: string;
    repair?: string;
  };
  assetRefs: string[];
  coverageMetadata?: ShapeLibraryCoverageMetadata | null;
}

export interface AiShapeLibraryMatchItem {
  kind: string;
  key?: string | null;
  value: string;
  score: number;
}

export interface GetAiShapeLibraryDetailPayload {
  packId: string;
  query?: string | null;
  limit?: number | null;
}

export interface GetAiShapeLibraryDetailResult {
  pack: ShapeLibraryPack;
  query: string;
  matches: AiShapeLibraryMatchItem[];
  usageTemplates: string[];
}

export interface AiSemanticValidationIssue {
  cellId: string;
  key: string;
  value: string;
  packId: string;
  reason: string;
  allowedValues: string[];
  fallbackValues: string[];
  legalCandidates: string[];
}

export interface AiSemanticValidationResult {
  valid: boolean;
  issues: AiSemanticValidationIssue[];
  repairMessage: string;
  selectedLibraries: string[];
}

export interface ValidateAiDrawioSemanticsPayload {
  xml: string;
  executionPlan?: AiExecutionPlanSnapshot | null;
  debugTraceId?: string | null;
}

export interface SkillMatchRule {
  keywords: string[];
  intents: string[];
  mode: AiMode[];
  inputSources: AiInputSourceKind[];
  priority: number;
}

export interface SkillPromptFragments {
  generate: string[];
  repair: string[];
}

export interface SkillOutputPolicy {
  preferVisibleLabels?: boolean;
  fallbackToStandardShapes?: boolean;
}

export interface SkillManifest {
  schemaVersion: number;
  id: string;
  tool: AiTool;
  title: string;
  version: string;
  description: string;
  enabled: boolean;
  match: SkillMatchRule;
  kind?: AiSkillKind | null;
  promptFragments: SkillPromptFragments;
  libraryRefs: string[];
  protocolRules: string[];
  outputPolicy: SkillOutputPolicy;
  examples: string[];
}

export interface AiSkillDescriptor extends SkillManifest {
  source: AiSkillSource;
  readOnly: boolean;
}

export interface AiExecutionPlanReasonItem {
  kind: string;
  value: string;
  score?: number;
}

export interface AiExecutionPlanSnapshot {
  executionPlanId: string;
  snapshotHash: string;
  tool: AiTool;
  stage: AiExecutionStage;
  selectionMode: AiExecutionSelectionMode;
  selectedSkillIds: string[];
  selectedPrimarySkillIds: string[];
  selectedAuxiliarySkillIds: string[];
  selectedLibraryIds: string[];
  reason: AiExecutionPlanReasonItem[];
  compiledProtocolProfile: string;
  compiledPromptProfileVersion: string;
  createdAt: number;
}

export interface ResolveAiExecutionPlanPayload {
  tool: AiTool;
  prompt: string;
  mode: AiMode;
  inputSourceIds?: string[] | null;
  manualSkillIds?: string[] | null;
  executionStage?: AiExecutionStage | null;
  debugTraceId?: string | null;
}

export interface ResolveAiExecutionPlanResult extends AiExecutionPlanSnapshot {
  selectedPrimarySkills: AiSkillDescriptor[];
  selectedAuxiliarySkills: AiSkillDescriptor[];
  selectedSkills: AiSkillDescriptor[];
  selectedLibraries: ShapeLibraryPack[];
}

export interface AiToolInvocation {
  tool: string;
  status: string;
  reason?: string | null;
  arguments?: Record<string, unknown> | null;
  result?: Record<string, unknown> | null;
  error?: string | null;
}

export interface ListAiShapeLibraryPacksPayload {
  tool?: AiTool | null;
}

export interface ListAiSkillsPayload {
  tool?: AiTool | null;
}

export interface ImportAiSkillPackagePayload {
  packagePath: string;
}

export interface RemoveAiSkillPayload {
  tool: AiTool;
  skillId: string;
}

export interface SetAiSkillEnabledPayload {
  tool: AiTool;
  skillId: string;
  enabled: boolean;
}

export interface GenerateAiMermaidPayload {
  prompt: string;
  currentCode?: string | null;
  mergeMode?: boolean | null;
  previousCode?: string | null;
  validationError?: string | null;
  inputSourceIds?: string[] | null;
  requestToken?: number | null;
  executionPlanId?: string | null;
  executionSnapshotHash?: string | null;
  executionStage?: AiExecutionStage | null;
  debugTraceId?: string | null;
}

export interface GenerateAiMermaidResult {
  mermaidText: string;
  model: string;
}

export interface GenerateAiDrawioPayload {
  prompt: string;
  currentXml?: string | null;
  mergeMode?: boolean | null;
  previousXml?: string | null;
  validationError?: string | null;
  inputSourceIds?: string[] | null;
  requestToken?: number | null;
  executionPlanId?: string | null;
  executionSnapshotHash?: string | null;
  executionStage?: AiExecutionStage | null;
  debugTraceId?: string | null;
}

export interface GenerateAiDrawioResult {
  drawioXml: string;
  model: string;
}

export interface GenerateAiMindmapPayload {
  prompt: string;
  currentMarkdown?: string | null;
  mergeMode?: boolean | null;
  previousMarkdown?: string | null;
  validationError?: string | null;
  inputSourceIds?: string[] | null;
  requestToken?: number | null;
  executionPlanId?: string | null;
  executionSnapshotHash?: string | null;
  executionStage?: AiExecutionStage | null;
  debugTraceId?: string | null;
}

export interface GenerateAiMindmapResult {
  mindmapMarkdown: string;
  model: string;
}

export interface AiConversationSummary {
  id: string;
  title: string;
  tool: AiTool;
  documentKind: string;
  filePath: string;
  active: boolean;
  archived: boolean;
  createdAt: number;
  updatedAt: number;
  lastMessageAt?: number | null;
}

export interface AiAttachment {
  id: string;
  messageId: string;
  kind: AiInputSourceKind;
  name: string;
  mimeType?: string | null;
  sourceUri?: string | null;
  charCount?: number | null;
  previewDataUrl?: string | null;
  sha256: string;
  filePath: string;
  createdAt: number;
}

export interface AiConversationMessage {
  id: string;
  conversationId: string;
  runId?: string | null;
  role: "system" | "user" | "assistant";
  text: string;
  reasoning: string;
  error: string;
  attachments: AiAttachment[];
  createdAt: number;
}

export interface AiRun {
  id: string;
  conversationId: string;
  userMessageId?: string | null;
  assistantMessageId?: string | null;
  tool: AiTool;
  providerHost: string;
  model: string;
  stage: AiExecutionStage | string;
  shellMode: AiShellMode;
  status: string;
  requestMeta?: Record<string, unknown> | null;
  promptTemplateSnapshot?: Record<string, unknown> | null;
  executionPlanSnapshot?: Record<string, unknown> | null;
  validationErrors?: Record<string, unknown> | null;
  partialOutput: string;
  reasoningOutput: string;
  artifactCandidate: string;
  repairAttempted: boolean;
  artifactApplied: boolean;
  error: string;
  createdAt: number;
  updatedAt: number;
  completedAt?: number | null;
}

export interface AiArtifactVersion {
  id: string;
  conversationId: string;
  runId?: string | null;
  tool: AiTool;
  content: string;
  canonicalContent: string;
  valid: boolean;
  validationError: string;
  applied: boolean;
  createdAt: number;
}

export interface AiConversationDetail {
  conversation: AiConversationSummary;
  messages: AiConversationMessage[];
  runs: AiRun[];
  versions: AiArtifactVersion[];
}

export interface AiConversationEvent {
  conversationId: string;
  runId: string;
  sequence: number;
  createdAt: number;
  eventType: AiConversationEventType;
  text?: string | null;
  error?: string | null;
  artifact?: string | null;
  status?: string | null;
  toolInvocation?: AiToolInvocation | null;
}

export interface ListAiConversationsPayload {
  filePath: string;
  tool: AiTool;
  includeArchived?: boolean;
}

export interface CreateAiConversationPayload {
  filePath: string;
  documentKind: string;
  tool: AiTool;
  title?: string | null;
}

export interface SetActiveAiConversationPayload {
  conversationId: string;
}

export interface RenameAiConversationPayload {
  conversationId: string;
  title: string;
}

export interface ArchiveAiConversationPayload {
  conversationId: string;
}

export interface GetAiConversationPayload {
  conversationId: string;
}

export interface AppendAiMessagePayload {
  conversationId: string;
  role?: "system" | "user" | "assistant" | null;
  text: string;
  inputSourceIds?: string[] | null;
}

export interface AttachAiMessageInputSourcesPayload {
  messageId: string;
  inputSourceIds?: string[] | null;
}

export interface StartAiRunPayload {
  conversationId: string;
  userMessageId: string;
  mergeMode?: boolean | null;
  currentContent?: string | null;
  previousContent?: string | null;
  validationError?: string | null;
  shellMode?: AiShellMode | null;
  runtimeProfileOverride?: AiProviderRuntimeProfile | null;
  executionPlanId?: string | null;
  executionSnapshotHash?: string | null;
  executionStage?: AiExecutionStage | null;
  debugTraceId?: string | null;
}

export interface AppendAiDebugEventPayload {
  traceId: string;
  tool: AiTool;
  stage?: AiExecutionStage | null;
  source?: "frontend" | "backend" | string | null;
  event: string;
  payload?: unknown;
  conversationId?: string | null;
  runId?: string | null;
}

export interface CancelAiRunPayload {
  runId: string;
}

export interface FinalizeAiArtifactPayload {
  conversationId: string;
  runId: string;
  content: string;
  canonicalContent?: string | null;
  valid: boolean;
  validationError?: string | null;
  apply?: boolean | null;
}

export interface ListAiVersionsPayload {
  conversationId: string;
}

export interface RestoreAiVersionPayload {
  versionId: string;
}

export interface RestoreAiVersionResult {
  version: AiArtifactVersion;
}

export interface DeleteAiAttachmentPayload {
  attachmentId: string;
}

export interface AiSessionInputState {
  inputSources: AiInputSourceSummary[];
  inputBusy: boolean;
  inputDragActive: boolean;
  inputError: string;
  manualSkillIds: string[];
  executionPlan: AiExecutionPlanSnapshot | null;
}

export interface AiRunContext {
  conversationId: string;
  runId: string;
  userMessageId: string;
  shellMode?: AiShellMode | "";
  baseSource?: AiPendingArtifactBaseSource;
  pendingArtifactKind?: AiPendingArtifactKind | "";
}

export interface AiRuntimePendingBase {
  pendingArtifact: AiPendingArtifactState | null;
  baseSource: AiPendingArtifactBaseSource;
  effectiveStage: AiExecutionStage;
  pendingArtifactKind: AiPendingArtifactKind | "";
  preservePendingSuccess: boolean;
}

export interface AiProposalState {
  proposalLikeContent?: string;
  previewApplied: boolean;
  previewShowingProposal: boolean;
  compareShowingOriginal: boolean;
  repairAvailable: boolean;
}

export type AiSessionState<TToolState = Record<string, never>> = AiSessionInputState &
  AiRunContext & {
    open: boolean;
    mode: AiMode;
    panelCollapsed: boolean;
    generating: boolean;
    valid: boolean;
    repaired: boolean;
    composerMode: AiComposerMode;
    adjustmentError: string;
    thinkingText: string;
    hasStreamedContent: boolean;
    error: string;
    statusKey: string;
    statusMessageKey: string;
    requiresResolution: boolean;
    model: string;
    requestToken: number;
    debugTraceId: string;
  } & TToolState;

export interface AiPendingArtifactState {
  conversationId: string;
  kind: AiPendingArtifactKind;
  content: string;
  validationError: string;
  sourceRunId: string;
  sourceVersionId: string;
  baseSource: AiPendingArtifactBaseSource;
  projectedInFloating: boolean;
  supersededByRunId: string;
}

export interface AiProjectionDecision {
  shellMode: AiShellMode;
  resolutionVisible: boolean;
  shouldProjectResult: boolean;
  projectedInFloating: boolean;
}

export interface AiRuntimeFinalizeInput {
  conversationId: string;
  runId: string;
  versionId?: string | null;
  scopeKey: string;
  tool: AiTool;
  shellMode: AiShellMode;
  open: boolean;
  panelCollapsed: boolean;
  valid: boolean;
  content: string;
  validationError: string;
  baseSource: AiPendingArtifactBaseSource;
  pendingBaseKind?: AiPendingArtifactKind | "";
}

export interface AiRuntimeFinalizeResult {
  pendingArtifact: AiPendingArtifactState | null;
  projection: AiProjectionDecision;
  shouldRestoreSupersededPending: boolean;
}

export interface AiSessionBindingEntry {
  key: string | null;
  restoreSource: AiSessionBindingRestoreSource;
}

export interface AiSessionBindingSnapshot {
  documentKind: DocumentKind;
  documentPath: string | null;
  activeTool: AiTool | null;
  mermaid: AiSessionBindingEntry;
  drawio: AiSessionBindingEntry;
  mindmap: AiSessionBindingEntry;
}

export type MermaidInlineAiSession = AiSessionState<{
  documentPath: string | null;
  documentName: string;
  draft: string;
  prompt: string;
  hasProposal: boolean;
  hasUnacceptedChanges: boolean;
  sourceCode: string;
  compareShowingOriginal: boolean;
  streamBuffer: string;
  lastValidationError: string;
  lastGeneratedDraft: string;
}>;

export type DrawioAiSession = AiSessionState<AiProposalState & {
  prompt: string;
  proposal: string;
  originalXml: string;
}>;

export type MindmapAiSession = AiSessionState<AiProposalState & {
  prompt: string;
  proposal: string;
  originalMarkdown: string;
  originalSource: string;
}>;

export interface AiSessionViewModel {
  currentTool: AiTool;
  panelStage: AiSharedPanelStage;
  canGenerate: boolean;
  canRepair: boolean;
  canCompare: boolean;
  composerEditable: boolean;
  promptDisabled: boolean;
  canManageInputs: boolean;
  statusTitle: string;
  statusMessage: string;
  compareLabel: string;
  confirmMessage: string;
  repairLabel: string;
  visibleCodeText: string;
  thinkingText: string;
  adjustmentError: string;
}

export interface TestAiConnectionPayload {
  baseUrl: string;
  model: string;
  token?: string;
  useSavedToken?: boolean;
}

export interface TestAiConnectionResult {
  ok: boolean;
  model: string;
  endpointHost: string;
  message: string;
}

export interface DesktopApi {
  chooseWorkspaceDirectory(options: {
    sortMode?: WorkspaceSortMode;
  }): Promise<WorkspaceSelectionResult>;
  openWorkspace(options: {
    rootPath: string;
    sortMode?: WorkspaceSortMode;
  }): Promise<WorkspaceOpenResult>;
  readWorkspaceChildren(options: {
    directoryPath: string;
    sortMode?: WorkspaceSortMode;
  }): Promise<WorkspaceChildrenResult>;
  createWorkspaceEntry(options: {
    parentPath: string;
    kind: WorkspaceNodeType;
    name?: string;
    fileType?: WorkspaceFileType;
  }): Promise<WorkspaceEntryResult>;
  renameWorkspaceEntry(options: {
    path: string;
    nextName: string;
  }): Promise<BasicPathResult>;
  moveWorkspaceEntry(options: {
    path: string;
    targetParentPath: string;
    rootPath: string;
  }): Promise<BasicPathResult>;
  deleteWorkspaceEntry(options: {
    path: string;
    rootPath: string;
  }): Promise<DeleteWorkspaceEntryResult>;
  readTextFile(options: {
    filePath: string;
  }): Promise<ReadTextFileResult>;
  writeTextFile(options: {
    filePath: string;
    text: string;
  }): Promise<BasicPathResult>;
  saveTextFile(options: {
    defaultPath?: string;
    filters?: DesktopFileFilter[];
    text: string;
  }): Promise<SaveFileResult>;
  openTextFile(options: {
    filters?: DesktopFileFilter[];
  }): Promise<OpenTextFileResult>;
  registerWindowWorkspaceContext(options: WindowWorkspaceContextPayload): Promise<boolean>;
  unregisterWindowContext(options: {
    windowLabel: string;
  }): Promise<boolean>;
  consumePendingExternalOpen(options: {
    windowLabel: string;
  }): Promise<PendingExternalOpenPayload | null>;
  copyFileIntoWorkspace(options: {
    sourcePath: string;
    workspaceRoot: string;
  }): Promise<BasicPathResult>;
  saveBinaryFile(options: {
    defaultPath?: string;
    filters?: DesktopFileFilter[];
    buffer: ArrayBuffer | Uint8Array;
  }): Promise<SaveFileResult>;
  copyImageToClipboard(options: {
    buffer: ArrayBuffer | Uint8Array;
  }): Promise<boolean>;
  prepareAiBinarySources(options: PrepareAiBinarySourcesPayload): Promise<PrepareAiBinarySourcesResult>;
  prepareAiUrlSource(options: PrepareAiUrlSourcePayload): Promise<AiInputSourceSummary>;
  releaseAiInputSources(options: ReleaseAiInputSourcesPayload): Promise<boolean>;
  listAiConversations(options: ListAiConversationsPayload): Promise<AiConversationSummary[]>;
  createAiConversation(options: CreateAiConversationPayload): Promise<AiConversationSummary>;
  setAiConversationActive(options: SetActiveAiConversationPayload): Promise<AiConversationSummary>;
  renameAiConversation(options: RenameAiConversationPayload): Promise<AiConversationSummary>;
  archiveAiConversation(options: ArchiveAiConversationPayload): Promise<AiConversationSummary>;
  getAiConversation(options: GetAiConversationPayload): Promise<AiConversationDetail>;
  appendAiMessage(options: AppendAiMessagePayload): Promise<AiConversationMessage>;
  attachAiMessageInputSources(options: AttachAiMessageInputSourcesPayload): Promise<AiConversationMessage>;
  startAiRun(options: StartAiRunPayload): Promise<AiRun>;
  appendAiDebugEvent(options: AppendAiDebugEventPayload): Promise<boolean>;
  cancelAiRun(options: CancelAiRunPayload): Promise<boolean>;
  finalizeAiArtifact(options: FinalizeAiArtifactPayload): Promise<AiArtifactVersion>;
  listAiVersions(options: ListAiVersionsPayload): Promise<AiArtifactVersion[]>;
  restoreAiVersion(options: RestoreAiVersionPayload): Promise<RestoreAiVersionResult>;
  deleteAiAttachment(options: DeleteAiAttachmentPayload): Promise<boolean>;
  listAiShapeLibraryPacks(options?: ListAiShapeLibraryPacksPayload): Promise<ShapeLibraryPack[]>;
  getAiShapeLibraryDetail(options: GetAiShapeLibraryDetailPayload): Promise<GetAiShapeLibraryDetailResult>;
  listAiSkills(options?: ListAiSkillsPayload): Promise<AiSkillDescriptor[]>;
  importAiSkillPackage(options: ImportAiSkillPackagePayload): Promise<AiSkillDescriptor>;
  removeAiSkill(options: RemoveAiSkillPayload): Promise<boolean>;
  setAiSkillEnabled(options: SetAiSkillEnabledPayload): Promise<AiSkillDescriptor>;
  resolveAiExecutionPlan(options: ResolveAiExecutionPlanPayload): Promise<ResolveAiExecutionPlanResult>;
  validateAiDrawioSemantics(options: ValidateAiDrawioSemanticsPayload): Promise<AiSemanticValidationResult>;
  loadAiSettings(): Promise<AiSettingsSnapshot>;
  saveAiSettings(options: SaveAiSettingsPayload): Promise<AiSettingsSnapshot>;
  generateAiMermaid(options: GenerateAiMermaidPayload): Promise<GenerateAiMermaidResult>;
  generateAiMermaidStream(options: GenerateAiMermaidPayload): Promise<GenerateAiMermaidResult>;
  generateAiDrawio(options: GenerateAiDrawioPayload): Promise<GenerateAiDrawioResult>;
  generateAiDrawioStream(options: GenerateAiDrawioPayload): Promise<GenerateAiDrawioResult>;
  generateAiMindmap(options: GenerateAiMindmapPayload): Promise<GenerateAiMindmapResult>;
  generateAiMindmapStream(options: GenerateAiMindmapPayload): Promise<GenerateAiMindmapResult>;
  testAiConnection(options: TestAiConnectionPayload): Promise<TestAiConnectionResult>;
}
