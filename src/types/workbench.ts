export type DocumentKind = "empty" | "mermaid-file" | "drawio-file" | "mindmap-file";
export type WindowSessionMode = "workspace" | "temporary-file";

export type WorkspaceNodeType = "file" | "directory";
export type WorkspaceFileType = "mermaid" | "drawio" | "mindmap";
export type WorkspaceSortMode = "name" | "updated" | "created";
export type UiDensity = "compact" | "comfortable";
export type UiLanguage = "zh-CN" | "en";
export type StatusTone = "idle" | "success" | "warning" | "error" | "rendering";
export type ExportTarget = "svg" | "png" | "jpeg" | "pptx" | "drawio" | "mindmap";
export type AiMode = "new" | "modify";
export type AiPromptFamily = "mermaid" | "drawio" | "mindmap";
export type AiPromptMode = "default" | "custom";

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
  systemPromptTemplate: string;
  userPromptTemplate: string;
  drawioSystemPromptTemplate: string;
  drawioUserPromptTemplate: string;
  mindmapSystemPromptTemplate: string;
  mindmapUserPromptTemplate: string;
  tokenConfigured: boolean;
  runtimeSupported: boolean;
}

export interface SaveAiSettingsPayload {
  enabled: boolean;
  baseUrl: string;
  model: string;
  systemPromptTemplate?: string;
  userPromptTemplate?: string;
  drawioSystemPromptTemplate?: string;
  drawioUserPromptTemplate?: string;
  mindmapSystemPromptTemplate?: string;
  mindmapUserPromptTemplate?: string;
  token?: string;
  clearToken?: boolean;
}

export interface GenerateAiMermaidPayload {
  prompt: string;
  currentCode?: string | null;
  mergeMode?: boolean | null;
  previousCode?: string | null;
  validationError?: string | null;
  requestToken?: number | null;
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
  requestToken?: number | null;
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
  requestToken?: number | null;
}

export interface GenerateAiMindmapResult {
  mindmapMarkdown: string;
  model: string;
}

export interface MermaidInlineAiSession {
  open: boolean;
  mode: AiMode;
  documentPath: string | null;
  documentName: string;
  draft: string;
  prompt: string;
  hasProposal: boolean;
  hasUnacceptedChanges: boolean;
  panelCollapsed: boolean;
  generating: boolean;
  valid: boolean;
  repaired: boolean;
  sourceCode: string;
  streamBuffer: string;
  thinkingText: string;
  hasStreamedContent: boolean;
  error: string;
  statusKey: string;
  statusMessageKey: string;
  lastValidationError: string;
  lastGeneratedDraft: string;
  model: string;
  requestToken: number;
}

export interface DrawioAiSession {
  open: boolean;
  mode: AiMode;
  prompt: string;
  generating: boolean;
  valid: boolean;
  repaired: boolean;
  proposal: string;
  originalXml: string;
  previewApplied: boolean;
  compareShowingOriginal: boolean;
  repairAvailable: boolean;
  thinkingText: string;
  hasStreamedContent: boolean;
  error: string;
  statusKey: string;
  statusMessageKey: string;
  model: string;
  requestToken: number;
}

export interface MindmapAiSession {
  open: boolean;
  mode: AiMode;
  prompt: string;
  generating: boolean;
  valid: boolean;
  repaired: boolean;
  proposal: string;
  originalMarkdown: string;
  originalSource: string;
  previewApplied: boolean;
  compareShowingOriginal: boolean;
  repairAvailable: boolean;
  thinkingText: string;
  hasStreamedContent: boolean;
  error: string;
  statusKey: string;
  statusMessageKey: string;
  model: string;
  requestToken: number;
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
