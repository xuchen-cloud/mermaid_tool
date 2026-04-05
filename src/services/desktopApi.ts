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
