import { computed } from "vue";
import { defineStore } from "pinia";

import { useAiStore } from "@/stores/ai";
import type { AiInputSourceSummary, CapabilityPlanSnapshot } from "@/types/workbench";

type ComposerState = {
  prompt: string;
  inputSources: AiInputSourceSummary[];
  inputBusy: boolean;
  inputError: string;
  dragActive: boolean;
  manualPackageIds: string[];
  capabilityPlan: CapabilityPlanSnapshot | null;
};

function createDefaultComposerState(): ComposerState {
  return {
    prompt: "",
    inputSources: [],
    inputBusy: false,
    inputError: "",
    dragActive: false,
    manualPackageIds: [],
    capabilityPlan: null
  };
}

export const useAiComposerStore = defineStore("aiComposer", () => {
  const aiStore = useAiStore();

  const activeState = computed<ComposerState>(() => {
    const state = aiStore.activeContextualComposerState;
    if (!state) {
      return createDefaultComposerState();
    }

    return {
      prompt: state.prompt,
      inputSources: state.inputSources,
      inputBusy: state.inputBusy,
      inputError: state.inputError,
      dragActive: state.inputDragActive,
      manualPackageIds: state.manualPackageIds,
      capabilityPlan: state.capabilityPlan
    };
  });

  const prompt = computed(() => activeState.value.prompt);
  const inputSources = computed(() => activeState.value.inputSources);
  const inputBusy = computed(() => activeState.value.inputBusy);
  const inputError = computed(() => activeState.value.inputError);
  const dragActive = computed(() => activeState.value.dragActive);
  const manualPackageIds = computed(() => activeState.value.manualPackageIds);
  const capabilityPlan = computed(() => activeState.value.capabilityPlan);

  function setPrompt(nextPrompt: string) {
    aiStore.setActiveContextualPrompt(String(nextPrompt ?? ""));
  }

  function setInputError(message: string) {
    aiStore.setActiveInputError(String(message ?? ""));
  }

  function setDragActive(nextValue: boolean) {
    aiStore.setActiveInputDragActive(nextValue);
  }

  function setManualSkills(skillIds: string[]) {
    aiStore.setActiveContextualManualSkills(skillIds);
  }

  function clearManualSkills() {
    aiStore.clearActiveContextualManualSkills();
  }

  async function addInputFiles(files: File[] | FileList) {
    return await aiStore.addActiveInputFiles(Array.from(files ?? []));
  }

  async function addInputUrl(url: string) {
    return await aiStore.addActiveInputUrl(url);
  }

  async function removeInputSource(sourceId: string) {
    await aiStore.removeActiveInputSource(sourceId);
  }

  async function clearInputSources() {
    await aiStore.clearActiveInputSources();
  }

  function clearComposer() {
    void aiStore.clearActiveContextualComposer();
  }

  return {
    prompt,
    inputSources,
    inputBusy,
    inputError,
    dragActive,
    manualPackageIds,
    capabilityPlan,
    setPrompt,
    setInputError,
    setDragActive,
    setManualSkills,
    clearManualSkills,
    addInputFiles,
    addInputUrl,
    removeInputSource,
    clearInputSources,
    clearComposer
  };
});
