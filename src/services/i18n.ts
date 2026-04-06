import { computed, ref } from "vue";

import {
  createTranslator,
  loadUiLanguage,
  normalizeUiLanguage
} from "@/shared/i18n.js";
import { saveUiLanguagePreference } from "@/services/storage";
import type { UiLanguage } from "@/types/workbench";

const language = ref<UiLanguage>(normalizeUiLanguage(loadUiLanguage()));
const translator = createTranslator(language.value);

function syncDocumentLanguage(nextLanguage: UiLanguage) {
  if (typeof document === "undefined") {
    return;
  }

  document.documentElement.lang = nextLanguage;
  document.documentElement.dataset.uiLanguage = nextLanguage;
}

export function getCurrentLanguage() {
  return language.value;
}

export function setLanguage(nextLanguage: UiLanguage) {
  const normalized = normalizeUiLanguage(nextLanguage);
  language.value = normalized;
  translator.setLanguage(normalized);
  saveUiLanguagePreference(normalized);
  syncDocumentLanguage(normalized);
}

export function t(key: string, vars: Record<string, unknown> = {}) {
  language.value;
  translator.setLanguage(language.value);
  return translator.t(key, vars);
}

export const currentLanguage = computed(() => language.value);

syncDocumentLanguage(language.value);
