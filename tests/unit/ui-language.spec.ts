import { createPinia, setActivePinia } from "pinia";

import { storageKeys } from "@/services/storage";
import { useUiStore } from "@/stores/ui";

describe("ui language", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
  });

  it("persists the selected language and updates the document language", () => {
    const uiStore = useUiStore();

    uiStore.setUiLanguage("zh-CN");

    expect(uiStore.language).toBe("zh-CN");
    expect(document.documentElement.lang).toBe("zh-CN");
    expect(document.documentElement.dataset.uiLanguage).toBe("zh-CN");
    expect(window.localStorage.getItem(storageKeys.uiLanguage)).toBe("zh-CN");
    expect(uiStore.t("settings.label")).toBe("设置");
  });

  it("persists the last active settings section", () => {
    const uiStore = useUiStore();

    uiStore.setLastSettingsSection("ai-prompts");

    expect(uiStore.lastSettingsSection).toBe("ai-prompts");
    expect(window.localStorage.getItem(storageKeys.settingsSection)).toBe("ai-prompts");
  });
});
