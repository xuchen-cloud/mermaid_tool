import { computed, ref, watch } from "vue";
import { defineStore } from "pinia";

import {
  prepareAiBinarySources,
  prepareAiUrlSource,
  releaseAiInputSources
} from "@/services/aiService";
import { useAiConversationStore } from "@/stores/aiConversation";
import type { AiInputSourceSummary } from "@/types/workbench";

type ComposerState = {
  prompt: string;
  inputSources: AiInputSourceSummary[];
  inputBusy: boolean;
  inputError: string;
  dragActive: boolean;
};

function createDefaultComposerState(): ComposerState {
  return {
    prompt: "",
    inputSources: [],
    inputBusy: false,
    inputError: "",
    dragActive: false
  };
}

export const useAiComposerStore = defineStore("aiComposer", () => {
  const conversationStore = useAiConversationStore();
  const statesByScope = ref<Record<string, ComposerState>>({});

  function ensureScopeState(scopeKey: string) {
    if (!scopeKey) {
      return createDefaultComposerState();
    }

    return statesByScope.value[scopeKey] ?? createDefaultComposerState();
  }

  function updateScopeState(scopeKey: string, updater: (state: ComposerState) => ComposerState) {
    if (!scopeKey) {
      return;
    }

    statesByScope.value = {
      ...statesByScope.value,
      [scopeKey]: updater({
        ...ensureScopeState(scopeKey),
        inputSources: [...ensureScopeState(scopeKey).inputSources]
      })
    };
  }

  const activeState = computed(() => ensureScopeState(conversationStore.activeScopeKey));
  const prompt = computed(() => activeState.value.prompt);
  const inputSources = computed(() => activeState.value.inputSources);
  const inputBusy = computed(() => activeState.value.inputBusy);
  const inputError = computed(() => activeState.value.inputError);
  const dragActive = computed(() => activeState.value.dragActive);

  function setPrompt(nextPrompt: string) {
    updateScopeState(conversationStore.activeScopeKey, (state) => ({
      ...state,
      prompt: String(nextPrompt ?? "")
    }));
  }

  function setInputError(message: string) {
    updateScopeState(conversationStore.activeScopeKey, (state) => ({
      ...state,
      inputError: String(message ?? "")
    }));
  }

  function setDragActive(nextValue: boolean) {
    updateScopeState(conversationStore.activeScopeKey, (state) => ({
      ...state,
      dragActive: nextValue
    }));
  }

  async function addInputFiles(files: File[] | FileList) {
    const items = Array.from(files ?? []);
    if (!items.length || !conversationStore.supported) {
      return [];
    }

    updateScopeState(conversationStore.activeScopeKey, (state) => ({
      ...state,
      inputBusy: true,
      inputError: ""
    }));

    try {
      const uploadedItems = await Promise.all(items.map(async (file) => ({
        name: file.name,
        mimeType: file.type || null,
        buffer: new Uint8Array(await file.arrayBuffer())
      })));
      const result = await prepareAiBinarySources({
        items: uploadedItems
      });
      updateScopeState(conversationStore.activeScopeKey, (state) => ({
        ...state,
        inputBusy: false,
        inputError: result.errors.join("\n"),
        inputSources: [...state.inputSources, ...result.sources]
      }));
      return result.sources;
    } catch (error) {
      updateScopeState(conversationStore.activeScopeKey, (state) => ({
        ...state,
        inputBusy: false,
        inputError: error instanceof Error ? error.message : String(error)
      }));
      return [];
    }
  }

  async function addInputUrl(url: string) {
    const nextUrl = String(url ?? "").trim();
    if (!nextUrl || !conversationStore.supported) {
      return null;
    }

    updateScopeState(conversationStore.activeScopeKey, (state) => ({
      ...state,
      inputBusy: true,
      inputError: ""
    }));

    try {
      const source = await prepareAiUrlSource({ url: nextUrl });
      updateScopeState(conversationStore.activeScopeKey, (state) => ({
        ...state,
        inputBusy: false,
        inputSources: [...state.inputSources, source]
      }));
      return source;
    } catch (error) {
      updateScopeState(conversationStore.activeScopeKey, (state) => ({
        ...state,
        inputBusy: false,
        inputError: error instanceof Error ? error.message : String(error)
      }));
      return null;
    }
  }

  async function removeInputSource(sourceId: string) {
    const scopeKey = conversationStore.activeScopeKey;
    const currentState = ensureScopeState(scopeKey);
    const target = currentState.inputSources.find((source) => source.id === sourceId);
    if (!target) {
      return;
    }

    updateScopeState(scopeKey, (state) => ({
      ...state,
      inputSources: state.inputSources.filter((source) => source.id !== sourceId)
    }));

    try {
      await releaseAiInputSources({
        sourceIds: [sourceId]
      });
    } catch {
      // Ignore cleanup failures so the UI can continue.
    }
  }

  async function clearInputSources() {
    const scopeKey = conversationStore.activeScopeKey;
    const currentState = ensureScopeState(scopeKey);
    const sourceIds = currentState.inputSources.map((source) => source.id);
    updateScopeState(scopeKey, (state) => ({
      ...state,
      inputSources: [],
      inputError: ""
    }));

    if (!sourceIds.length) {
      return;
    }

    try {
      await releaseAiInputSources({ sourceIds });
    } catch {
      // Ignore cleanup failures so the composer still resets.
    }
  }

  function clearComposer() {
    updateScopeState(conversationStore.activeScopeKey, (state) => ({
      ...state,
      prompt: "",
      inputError: ""
    }));
    void clearInputSources();
  }

  watch(
    () => conversationStore.activeScopeKey,
    (scopeKey) => {
      if (!scopeKey || statesByScope.value[scopeKey]) {
        return;
      }

      statesByScope.value = {
        ...statesByScope.value,
        [scopeKey]: createDefaultComposerState()
      };
    },
    { immediate: true }
  );

  return {
    prompt,
    inputSources,
    inputBusy,
    inputError,
    dragActive,
    setPrompt,
    setInputError,
    setDragActive,
    addInputFiles,
    addInputUrl,
    removeInputSource,
    clearInputSources,
    clearComposer
  };
});
