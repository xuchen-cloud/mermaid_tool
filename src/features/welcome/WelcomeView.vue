<script setup lang="ts">
import { computed } from "vue";
import { CollapsibleContent, CollapsibleRoot, CollapsibleTrigger } from "reka-ui";
import { ArrowRight, FolderOpen, Sparkles, Waypoints } from "@lucide/vue";
import { useRouter } from "vue-router";

import Button from "@/ui/components/Button.vue";
import { t } from "@/services/i18n";
import { useWorkspaceStore } from "@/stores/workspace";

const router = useRouter();
const workspaceStore = useWorkspaceStore();

const hasWorkspace = computed(() => workspaceStore.hasWorkspace);

async function openWorkspace() {
  const opened = await workspaceStore.openWorkspaceFromPicker();
  if (opened) {
    await router.push("/app");
  }
}
</script>

<template>
  <main class="flex min-h-dvh items-center justify-center px-6 py-10">
    <div class="grid w-full max-w-6xl gap-8 lg:grid-cols-[minmax(0,1.25fr)_360px]">
      <section
        class="relative overflow-hidden rounded-xl border border-border bg-bg px-8 py-9 shadow-sm sm:px-10 sm:py-10"
      >
        <div class="absolute inset-x-0 top-0 h-px bg-border" />
        <div class="relative max-w-2xl space-y-8">
          <div class="space-y-4">
            <p class="text-caption uppercase tracking-[0.18em] text-text-soft">
              {{ t("welcome.kicker") }}
            </p>
            <h1 class="max-w-xl font-serif text-display text-text">
              {{ t("welcome.title") }}
            </h1>
            <p class="max-w-xl text-body text-text-muted">
              {{ t("welcome.description") }}
            </p>
          </div>

          <div class="flex flex-wrap items-center gap-3">
            <Button
              variant="primary"
              size="md"
              @click="openWorkspace"
            >
              <FolderOpen class="h-4 w-4" />
              {{ t("nav.openWorkspace") }}
            </Button>
            <Button
              v-if="hasWorkspace"
              variant="ghost"
              size="md"
              @click="router.push('/app')"
            >
              {{ t("nav.continueSession") }}
              <ArrowRight class="h-4 w-4" />
            </Button>
          </div>

          <div class="grid gap-4 sm:grid-cols-3">
            <article class="rounded-[var(--radius-8)] border border-border bg-bg-subtle p-4">
              <Sparkles class="mb-3 h-4 w-4 text-accent" />
              <h2 class="mb-1 text-body font-medium text-text">{{ t("welcome.card.focused.title") }}</h2>
              <p class="text-ui text-text-muted">
                {{ t("welcome.card.focused.body") }}
              </p>
            </article>
            <article class="rounded-[var(--radius-8)] border border-border bg-bg-subtle p-4">
              <Waypoints class="mb-3 h-4 w-4 text-accent" />
              <h2 class="mb-1 text-body font-medium text-text">{{ t("welcome.card.state.title") }}</h2>
              <p class="text-ui text-text-muted">
                {{ t("welcome.card.state.body") }}
              </p>
            </article>
            <article class="rounded-[var(--radius-8)] border border-border bg-bg-subtle p-4">
              <FolderOpen class="mb-3 h-4 w-4 text-accent" />
              <h2 class="mb-1 text-body font-medium text-text">{{ t("welcome.card.desktop.title") }}</h2>
              <p class="text-ui text-text-muted">
                {{ t("welcome.card.desktop.body") }}
              </p>
            </article>
          </div>
        </div>
      </section>

      <aside class="flex flex-col gap-5 rounded-xl border border-border bg-bg px-5 py-6 shadow-sm">
        <div class="space-y-2">
          <p class="text-caption uppercase tracking-[0.14em] text-text-soft">
            {{ t("welcome.checkpoint.kicker") }}
          </p>
          <h2 class="text-title font-medium text-text">{{ t("welcome.checkpoint.title") }}</h2>
        </div>

        <div class="space-y-3 text-body text-text-muted">
          <p>{{ t("welcome.checkpoint.stack") }}</p>
          <p>{{ t("welcome.checkpoint.shell") }}</p>
          <p>{{ t("welcome.checkpoint.primitives") }}</p>
        </div>

        <CollapsibleRoot>
          <CollapsibleTrigger
            class="flex h-8 w-full items-center justify-between rounded-[var(--radius-6)] border border-border bg-bg-subtle px-3 text-ui text-text"
          >
            {{ t("welcome.notes.title") }}
            <ArrowRight class="h-3.5 w-3.5" />
          </CollapsibleTrigger>
          <CollapsibleContent class="pt-3">
            <ul class="space-y-2 text-ui text-text-muted">
              <li>{{ t("welcome.notes.line1") }}</li>
              <li>{{ t("welcome.notes.line2") }}</li>
              <li>{{ t("welcome.notes.line3") }}</li>
            </ul>
          </CollapsibleContent>
        </CollapsibleRoot>
      </aside>
    </div>
  </main>
</template>
