import { listen as listenTauriEvent } from "@tauri-apps/api/event";

import type { DesktopApi } from "@/types/workbench";

const tauriCommandMap = {
  chooseWorkspaceDirectory: "choose_workspace_directory",
  openWorkspace: "open_workspace",
  readWorkspaceChildren: "read_workspace_children",
  createWorkspaceEntry: "create_workspace_entry",
  renameWorkspaceEntry: "rename_workspace_entry",
  moveWorkspaceEntry: "move_workspace_entry",
  deleteWorkspaceEntry: "delete_workspace_entry",
  readTextFile: "read_text_file",
  saveTextFile: "save_text_file",
  writeTextFile: "write_text_file",
  openTextFile: "open_text_file",
  registerWindowWorkspaceContext: "register_window_workspace_context",
  unregisterWindowContext: "unregister_window_context",
  consumePendingExternalOpen: "consume_pending_external_open",
  copyFileIntoWorkspace: "copy_file_into_workspace",
  saveBinaryFile: "save_binary_file",
  copyImageToClipboard: "copy_image_to_clipboard",
  prepareAiBinarySources: "prepare_ai_binary_sources",
  prepareAiUrlSource: "prepare_ai_url_source",
  releaseAiInputSources: "release_ai_input_sources",
  listAiConversations: "list_ai_conversations",
  createAiConversation: "create_ai_conversation",
  setAiConversationActive: "set_ai_conversation_active",
  renameAiConversation: "rename_ai_conversation",
  archiveAiConversation: "archive_ai_conversation",
  getAiConversation: "get_ai_conversation",
  appendAiMessage: "append_ai_message",
  attachAiMessageInputSources: "attach_ai_message_input_sources",
  startAiRun: "start_ai_run",
  cancelAiRun: "cancel_ai_run",
  finalizeAiArtifact: "finalize_ai_artifact",
  listAiVersions: "list_ai_versions",
  restoreAiVersion: "restore_ai_version",
  deleteAiAttachment: "delete_ai_attachment",
  listAiShapeLibraryPacks: "list_ai_shape_library_packs",
  getAiShapeLibraryDetail: "get_ai_shape_library_detail",
  listSkillPackages: "list_skill_packages",
  getWorkspaceCapabilityTrustStatus: "get_workspace_capability_trust_status",
  createSkillPackage: "create_skill_package",
  installSkillPackage: "install_skill_package",
  setWorkspaceCapabilityTrustStatus: "set_workspace_capability_trust_status",
  uninstallSkillPackage: "uninstall_skill_package",
  setSkillPackageEnabled: "set_skill_package_enabled",
  resolveCapabilityPlan: "resolve_capability_plan",
  validateAiDrawioArtifact: "validate_ai_drawio_artifact",
  validateAiDrawioSemantics: "validate_ai_drawio_semantics",
  loadAiSettings: "load_ai_settings",
  saveAiSettings: "save_ai_settings",
  generateAiMermaid: "generate_ai_mermaid",
  generateAiMermaidStream: "generate_ai_mermaid_stream",
  generateAiMindmap: "generate_ai_mindmap",
  generateAiMindmapStream: "generate_ai_mindmap_stream",
  generateAiDrawio: "generate_ai_drawio",
  generateAiDrawioStream: "generate_ai_drawio_stream",
  testAiConnection: "test_ai_connection"
} as const;

const tauriMethodArgShape = {
  chooseWorkspaceDirectory: "options",
  openWorkspace: "options",
  readWorkspaceChildren: "options",
  createWorkspaceEntry: "options",
  renameWorkspaceEntry: "options",
  moveWorkspaceEntry: "options",
  deleteWorkspaceEntry: "options",
  readTextFile: "options",
  saveTextFile: "options",
  writeTextFile: "options",
  openTextFile: "options",
  registerWindowWorkspaceContext: "options",
  unregisterWindowContext: "options",
  consumePendingExternalOpen: "options",
  copyFileIntoWorkspace: "options",
  saveBinaryFile: "options",
  copyImageToClipboard: "options",
  prepareAiBinarySources: "options",
  prepareAiUrlSource: "options",
  releaseAiInputSources: "options",
  listAiConversations: "options",
  createAiConversation: "options",
  setAiConversationActive: "options",
  renameAiConversation: "options",
  archiveAiConversation: "options",
  getAiConversation: "options",
  appendAiMessage: "options",
  attachAiMessageInputSources: "options",
  startAiRun: "options",
  cancelAiRun: "options",
  finalizeAiArtifact: "options",
  listAiVersions: "options",
  restoreAiVersion: "options",
  deleteAiAttachment: "options",
  listAiShapeLibraryPacks: "options",
  getAiShapeLibraryDetail: "options",
  listSkillPackages: "options",
  getWorkspaceCapabilityTrustStatus: "options",
  createSkillPackage: "options",
  installSkillPackage: "options",
  setWorkspaceCapabilityTrustStatus: "options",
  uninstallSkillPackage: "options",
  setSkillPackageEnabled: "options",
  resolveCapabilityPlan: "options",
  validateAiDrawioArtifact: "options",
  validateAiDrawioSemantics: "options",
  loadAiSettings: null,
  saveAiSettings: "options",
  generateAiMermaid: "options",
  generateAiMermaidStream: "options",
  generateAiMindmap: "options",
  generateAiMindmapStream: "options",
  generateAiDrawio: "options",
  generateAiDrawioStream: "options",
  testAiConnection: "options"
} as const;

type DesktopMethod = keyof typeof tauriCommandMap;

declare global {
  interface Window {
    __MERMAID_TOOL_DESKTOP_API__?: Partial<DesktopApi>;
    __TAURI__?: {
      core?: {
        invoke?: (command: string, args?: Record<string, unknown>) => Promise<unknown>;
      };
    };
  }
}

function normalizeBinaryArgs(method: DesktopMethod, args: unknown) {
  if (
    (method === "saveBinaryFile" || method === "copyImageToClipboard") &&
    args &&
    typeof args === "object" &&
    "buffer" in args
  ) {
    const incoming = args as { buffer?: ArrayBuffer | Uint8Array };
    const view =
      incoming.buffer instanceof Uint8Array
        ? incoming.buffer
        : new Uint8Array(incoming.buffer ?? new ArrayBuffer(0));

    return {
      ...incoming,
      bytes: Array.from(view),
      buffer: undefined
    };
  }

  if (
    method === "prepareAiBinarySources" &&
    args &&
    typeof args === "object" &&
    "items" in args
  ) {
    const incoming = args as {
      items?: Array<{
        buffer?: ArrayBuffer | Uint8Array;
      }>;
    };

    return {
      ...incoming,
      items: Array.isArray(incoming.items)
        ? incoming.items.map((item) => {
            const view =
              item?.buffer instanceof Uint8Array
                ? item.buffer
                : new Uint8Array(item?.buffer ?? new ArrayBuffer(0));

            return {
              ...item,
              bytes: Array.from(view),
              buffer: undefined
            };
          })
        : []
    };
  }

  return args;
}

function invokeTauri(method: DesktopMethod, args?: unknown) {
  const command = tauriCommandMap[method];
  const invoke = window.__TAURI__?.core?.invoke;

  if (typeof invoke !== "function") {
    throw new Error("Desktop API is unavailable. Restart the app in Tauri.");
  }

  const normalizedArgs = normalizeBinaryArgs(method, args);
  const argKey = tauriMethodArgShape[method];
  return invoke(command, argKey ? { [argKey]: normalizedArgs } : undefined);
}

export function isTauriEnvironment() {
  return Boolean(window.__TAURI__?.core?.invoke);
}

export async function listenToDesktopEvent(
  eventName: string,
  handler: Parameters<typeof listenTauriEvent>[1]
) {
  if (isTauriEnvironment()) {
    return listenTauriEvent(eventName, handler);
  }

  if (window.__MERMAID_TOOL_DESKTOP_API__) {
    return () => {};
  }

  throw new Error("Tauri event API is unavailable.");
}

export function getDesktopApi(requiredMethods: (keyof DesktopApi)[] = []) {
  const mockApi = window.__MERMAID_TOOL_DESKTOP_API__ ?? null;
  if (!isTauriEnvironment() && !mockApi) {
    throw new Error("Desktop API is unavailable. Restart the app in Tauri.");
  }

  const api = Object.keys(tauriCommandMap).reduce<Record<string, unknown>>((accumulator, method) => {
    accumulator[method] = (args?: unknown) => {
      if (mockApi && typeof mockApi[method as keyof DesktopApi] === "function") {
        return (mockApi[method as keyof DesktopApi] as (args?: unknown) => Promise<unknown>)(args);
      }

      return invokeTauri(method as DesktopMethod, args);
    };
    return accumulator;
  }, {}) as unknown as DesktopApi;

  for (const method of requiredMethods) {
    if (typeof api[method] !== "function") {
      throw new Error(`Desktop API is missing "${String(method)}".`);
    }
  }

  return api;
}
