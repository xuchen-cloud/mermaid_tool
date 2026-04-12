# Frontend AI Architecture Optimization Plan

Updated: 2026-04-12

## Goal

Continue turning the frontend AI layer into a cleaner architecture with:

- `aiConfig` owning settings, prompt templates, skills, and capability catalog state
- `aiSession` owning current-file session state and session caches
- `aiRuntime` owning run lifecycle, events, pending artifacts, and restore undo
- `useAiStore` acting as a compatibility facade while we migrate callers
- shared `driver` and `view model` layers reducing duplicated tool- and panel-specific logic

## Execution Rules

- Keep Tauri commands and persisted conversation/version data compatible
- Preserve existing UI behavior unless a change is required to remove architectural debt
- Refresh this document after each completed execution step
- Prefer incremental, test-backed refactors over large rewrites

## Steps

### Step 1. Establish the execution document
Status: Completed

- Create a tracked architecture optimization document in `docs/`
- Define target layering, execution rules, and step checklist

### Step 2. Extract config/session ownership out of `ai.ts`
Status: Completed

- Land dedicated stores:
  - [`src/stores/aiConfig.ts`](/Users/xuchen/mermaid_tool/src/stores/aiConfig.ts)
  - [`src/stores/aiSession.ts`](/Users/xuchen/mermaid_tool/src/stores/aiSession.ts)
  - [`src/stores/aiShared.ts`](/Users/xuchen/mermaid_tool/src/stores/aiShared.ts)
- Keep [`src/stores/ai.ts`](/Users/xuchen/mermaid_tool/src/stores/ai.ts) as the public compatibility facade

### Step 3. Introduce shared AI drivers
Status: Completed

- Add driver contracts in:
  - [`src/ai-drivers/types.ts`](/Users/xuchen/mermaid_tool/src/ai-drivers/types.ts)
  - [`src/ai-drivers/index.ts`](/Users/xuchen/mermaid_tool/src/ai-drivers/index.ts)
- Start routing tool-specific payload building and sanitization through drivers

### Step 4. Introduce a shared session view model
Status: Completed

- Add shared selector/composable:
  - [`src/composables/useAiSessionViewModel.ts`](/Users/xuchen/mermaid_tool/src/composables/useAiSessionViewModel.ts)
- Switch both panels to consume the shared session-stage/status interpretation:
  - [`src/features/ai/AiConversationPanel.vue`](/Users/xuchen/mermaid_tool/src/features/ai/AiConversationPanel.vue)
  - [`src/features/ai/CanvasAiFloatingPanel.vue`](/Users/xuchen/mermaid_tool/src/features/ai/CanvasAiFloatingPanel.vue)

### Step 5. Move pending artifact ownership into runtime
Status: Completed

- Make [`src/stores/aiRuntime.ts`](/Users/xuchen/mermaid_tool/src/stores/aiRuntime.ts) the owner of `pendingArtifactByScope`
- Keep facade-compatible methods in [`src/stores/ai.ts`](/Users/xuchen/mermaid_tool/src/stores/ai.ts) delegating to runtime

### Step 6. Reduce `aiRuntime -> aiStore` reverse dependency
Status: Completed

- `aiRuntime` now reads config/session state directly from `aiConfig` and `aiSession`
- `aiRuntime` now owns pending artifact updates, restore undo, and finalize-time preview refresh helpers without reaching back into `aiStore`
- Reverse dependency on `useAiStore` has been removed from [`src/stores/aiRuntime.ts`](/Users/xuchen/mermaid_tool/src/stores/aiRuntime.ts)

### Step 7. Finish runtime-owned session transitions
Status: Completed

- Runtime-owned copilot session transitions now update [`src/stores/aiSession.ts`](/Users/xuchen/mermaid_tool/src/stores/aiSession.ts) directly
- Deleted the duplicated transition implementation from [`src/stores/ai.ts`](/Users/xuchen/mermaid_tool/src/stores/ai.ts)
- `useAiStore` keeps compatibility exports, but they now delegate straight to `aiSession`

### Step 8. Push more tool flow into drivers
Status: In Progress

- Migrate more of `generate / repair / apply / compare` out of `ai.ts`
- Prioritize `drawio`, then `mindmap`, then `mermaid`
- Current slice:
  - draw.io preview/apply/restore actions are being routed through the shared driver contract
  - mindmap preview/apply/restore actions are now following the same driver-backed pattern
  - mermaid preview/render validation flow is now aligned to the same shared driver/helper path

### Step 9. Expand regression coverage
Status: Completed for current milestone, more pending

Completed:
- Added driver tests:
  - [`tests/unit/ai-drivers.spec.ts`](/Users/xuchen/mermaid_tool/tests/unit/ai-drivers.spec.ts)
- Added session transition contract tests:
  - [`tests/unit/ai-session.spec.ts`](/Users/xuchen/mermaid_tool/tests/unit/ai-session.spec.ts)
- Added shared selector tests:
  - [`tests/unit/ai-session-view-model.spec.ts`](/Users/xuchen/mermaid_tool/tests/unit/ai-session-view-model.spec.ts)

Still needed:
- runtime transition tests for supersede/restore/finalize paths
- file-switch/session-cache restoration tests

### Step 10. Stabilize draw.io host lifecycle boundaries
Status: Completed

- Treat embedded `draw.io host` timing as its own architecture boundary, not as an incidental detail of `aiRuntime`
- Serialize `openDocument`, AI `replaceXml`, and follow-up chrome/menu/panel commands through a single host-side document operation queue
- Keep user-visible behavior unchanged while making iframe boot, preview projection, and sidebar/menu commands resilient to in-flight document loads
- Lock the host contract with regression tests before continuing deeper runtime refactors

### Step 11. Move session binding ownership into `aiSession`
Status: Completed

- Make `aiSession` the owner of current-file binding, bound-key switching, session cache hydration, and input-source release on file switches
- Keep `ai.ts` as a facade consumer of `aiSession`, instead of duplicating cache watchers and document-binding logic locally
- Introduce explicit session binding contracts so cache restore origin and active binding state are observable in tests

### Step 12. Extract runtime contract helpers from `ai.ts` / inline runtime branches
Status: Completed

- Move pending-base selection, finalize result shaping, and shell projection decisions into dedicated runtime contract helpers
- Keep `aiRuntime` as the only owner of pending artifact supersede/restore, restore undo, and finalize-time projection decisions
- Back the runtime boundary with focused unit/contract tests instead of relying only on higher-level `ai.store` regressions

## Execution Log

### 2026-04-11 Step 1 Completed

- Created and initialized the architecture optimization document

### 2026-04-11 Step 2 Completed

- Extracted config/session/shared ownership from `ai.ts`
- Kept `useAiStore` working as a facade

### 2026-04-11 Step 3 Completed

- Added shared driver contracts and initial driver-backed usage

### 2026-04-11 Step 4 Completed

- Added shared view-model logic and reused it across dock/floating panels

### 2026-04-11 Step 5 Completed

- Moved pending artifact storage into `aiRuntime`
- Preserved existing behavior via facade-compatible delegates

### 2026-04-11 Step 6 Progress

- `aiRuntime` now reads config from `aiConfig` and session manual skills from `aiSession`
- `aiRuntime` now reads active pending artifacts from its own state instead of `aiStore`
- Remaining work is removing runtime calls to facade synchronization helpers

### 2026-04-11 Step 6 Completed

- Removed the last `aiRuntime -> aiStore` reverse dependency
- Added runtime-local draw.io and mindmap preview projection helpers so finalize flows remain self-contained in runtime

### 2026-04-11 Step 7 Completed

- Moved copilot run start / run failure / artifact finalized session transitions into [`src/stores/aiSession.ts`](/Users/xuchen/mermaid_tool/src/stores/aiSession.ts)
- Simplified [`src/stores/ai.ts`](/Users/xuchen/mermaid_tool/src/stores/ai.ts) so the compatibility facade delegates those transitions instead of owning a duplicate implementation

### 2026-04-11 Step 9 Progress

- Added direct contract coverage for the session transition layer in [`tests/unit/ai-session.spec.ts`](/Users/xuchen/mermaid_tool/tests/unit/ai-session.spec.ts)
- Locked preserved-pending-success, adjust-pending failure recovery, and invalid draw.io finalize behavior behind store-level tests

### 2026-04-11 Step 8 Progress

- Further reduced draw.io-specific host orchestration in [`src/stores/ai.ts`](/Users/xuchen/mermaid_tool/src/stores/ai.ts)
- Reused the shared draw.io driver for reopen preview projection, compare toggles, apply, and cancel/collapse restore flows
- Reused the shared mindmap driver for reopen preview projection, compare toggles, apply, and restore flows
- Added a regression assertion covering draw.io revert staging on panel collapse in [`tests/unit/ai.store.spec.ts`](/Users/xuchen/mermaid_tool/tests/unit/ai.store.spec.ts)

### 2026-04-12 Copilot Preview Ownership Fix

- Removed the stale dock-side guidance that told users to switch back to floating mode to handle pending AI results
- Tightened `projectedInFloating` ownership so Copilot runs no longer mark dock-managed results as floating-held
- Updated [`src/features/ai/AiConversationPanel.vue`](/Users/xuchen/mermaid_tool/src/features/ai/AiConversationPanel.vue), [`src/stores/ai.ts`](/Users/xuchen/mermaid_tool/src/stores/ai.ts), and [`src/stores/aiRuntime.ts`](/Users/xuchen/mermaid_tool/src/stores/aiRuntime.ts) to keep dock and floating behavior aligned

### 2026-04-12 draw.io Preview Stability Fix

- Added a non-blocking draw.io preview replace path for AI-driven canvas projection in [`src/drawio/drawio-host.js`](/Users/xuchen/mermaid_tool/src/drawio/drawio-host.js)
- Routed AI preview projection through that path so Copilot result rendering no longer fails on `Timed out while waiting for draw.io chrome to stabilize.`
- Added regression coverage in [`tests/unit/drawio-host.spec.ts`](/Users/xuchen/mermaid_tool/tests/unit/drawio-host.spec.ts), [`tests/unit/ai.store.spec.ts`](/Users/xuchen/mermaid_tool/tests/unit/ai.store.spec.ts), and [`tests/unit/ai-conversation-panel.spec.ts`](/Users/xuchen/mermaid_tool/tests/unit/ai-conversation-panel.spec.ts)

### 2026-04-12 Step 8 Progress

- Further aligned mermaid validation and preview projection with the shared driver contract in [`src/stores/ai.ts`](/Users/xuchen/mermaid_tool/src/stores/ai.ts)
- Centralized mermaid preview rendering and original-preview restore through shared helper functions instead of scattering raw `previewStore.renderMermaid` usage
- Kept behavior stable while reducing direct preview orchestration inside the mermaid session workflow

### 2026-04-12 Copilot Runtime Visibility Alignment

- Made Copilot finalize/failure transitions shell-aware in [`src/stores/aiSession.ts`](/Users/xuchen/mermaid_tool/src/stores/aiSession.ts) so dock-managed results no longer inherit stale floating collapse semantics
- Updated [`src/stores/aiRuntime.ts`](/Users/xuchen/mermaid_tool/src/stores/aiRuntime.ts) to project draw.io and mindmap finalized results using runtime shell mode instead of `panelCollapsed` alone
- Locked the draw.io dock auto-projection regression with new coverage in [`tests/unit/ai-session.spec.ts`](/Users/xuchen/mermaid_tool/tests/unit/ai-session.spec.ts) and [`tests/unit/ai.store.spec.ts`](/Users/xuchen/mermaid_tool/tests/unit/ai.store.spec.ts)

### 2026-04-12 Copilot Live Card Simplification

- Simplified the live execution section in [`src/features/ai/AiConversationPanel.vue`](/Users/xuchen/mermaid_tool/src/features/ai/AiConversationPanel.vue) so tool activity renders as compact chips instead of verbose argument/result blocks
- Reordered the live card so execution steps stay at the top, artifact/code progress stays above reasoning, and reasoning is visually de-emphasized lower in the stream
- Added a UI regression test in [`tests/unit/ai-conversation-panel.spec.ts`](/Users/xuchen/mermaid_tool/tests/unit/ai-conversation-panel.spec.ts) to keep that ordering and compactness stable

### 2026-04-12 Copilot Tool Card Consolidation

- Collapsed repeated `lookup shape library` tool invocations into a single compact Copilot tool card in [`src/features/ai/AiConversationPanel.vue`](/Users/xuchen/mermaid_tool/src/features/ai/AiConversationPanel.vue)
- Hid per-library argument/result detail for that merged lookup card so capability preflight stays readable without exposing noisy pack-by-pack metadata
- Added a focused regression test in [`tests/unit/ai-conversation-panel.spec.ts`](/Users/xuchen/mermaid_tool/tests/unit/ai-conversation-panel.spec.ts) covering the merged-card behavior

### 2026-04-12 Step 10 Completed

- Diagnosed the recurring draw.io auto-render regression as a host lifecycle contract gap rather than a new `aiRuntime` / `aiSession` ownership conflict
- Serialized embedded draw.io document operations in [`src/drawio/drawio-host.js`](/Users/xuchen/mermaid_tool/src/drawio/drawio-host.js) so initial `openDocument`, AI preview `replaceXml`, export, menu, and panel commands no longer race each other during iframe boot
- Added host lifecycle regression coverage in [`tests/unit/drawio-host.spec.ts`](/Users/xuchen/mermaid_tool/tests/unit/drawio-host.spec.ts) for:
  - AI preview replacement arriving while the first document load is still waiting on chrome-ready
  - shape/format sidebar commands issued during pending document sync
  - menu model requests issued during pending document sync
- Recorded this as an architecture boundary requirement: future AI/runtime refactors must preserve the draw.io host operation queue contract instead of assuming the embed is synchronously ready

### 2026-04-12 Step 11 Completed

- Moved active document binding, bound-key updates, session cache hydration, and input-source release-on-switch behavior into [`src/stores/aiSession.ts`](/Users/xuchen/mermaid_tool/src/stores/aiSession.ts)
- Added explicit session binding contract types in [`src/types/workbench.ts`](/Users/xuchen/mermaid_tool/src/types/workbench.ts) so tests can assert binding keys and restore origins without poking ad hoc store internals
- Simplified [`src/stores/ai.ts`](/Users/xuchen/mermaid_tool/src/stores/ai.ts) so it now consumes `aiSession` as the owner for session binding/cache and pending-artifact session hydration, instead of maintaining duplicate local watchers

### 2026-04-12 Step 12 Completed

- Added runtime contract helpers in [`src/stores/aiRuntimeContracts.ts`](/Users/xuchen/mermaid_tool/src/stores/aiRuntimeContracts.ts) for:
  - pending artifact base resolution
  - finalize result shaping
  - shell-aware projection decisions
- Updated [`src/stores/aiRuntime.ts`](/Users/xuchen/mermaid_tool/src/stores/aiRuntime.ts) to consume those helpers so pending supersede/restore and finalize-time projection no longer depend on scattered inline branches
- Added focused runtime coverage in:
  - [`tests/unit/ai-runtime-contracts.spec.ts`](/Users/xuchen/mermaid_tool/tests/unit/ai-runtime-contracts.spec.ts)
  - [`tests/unit/ai-runtime.spec.ts`](/Users/xuchen/mermaid_tool/tests/unit/ai-runtime.spec.ts)
- Expanded [`tests/unit/ai-session.spec.ts`](/Users/xuchen/mermaid_tool/tests/unit/ai-session.spec.ts) with file-switch binding/cache release contracts so the new `aiSession` ownership is locked before further `ai.ts` slimming

### 2026-04-12 Post-Step 12 Compatibility Fix

- Fixed a draw.io page startup regression caused by the Step 11 binding extraction: [`src/stores/ai.ts`](/Users/xuchen/mermaid_tool/src/stores/ai.ts) must still expose the current document session key synchronously for same-tick `openDrawioSession` / `openMindmapSession` calls, even though `aiSession` now owns the durable binding/cache state
- Kept `aiSession` as the single owner of binding/cache persistence, but restored immediate key derivation in the facade so draw.io and mindmap pages do not boot into a null-session state during document switches
- Verified the fix against [`tests/unit/ai.store.spec.ts`](/Users/xuchen/mermaid_tool/tests/unit/ai.store.spec.ts), [`tests/unit/ai-conversation-panel.spec.ts`](/Users/xuchen/mermaid_tool/tests/unit/ai-conversation-panel.spec.ts), and [`tests/unit/drawio-editor-surface.spec.ts`](/Users/xuchen/mermaid_tool/tests/unit/drawio-editor-surface.spec.ts)

### 2026-04-12 draw.io Embed Bootstrap Compatibility Fix

- Captured a real runtime regression from the embedded draw.io shell adapter: `syncMermaidChromeReady is not defined` during `EditorUi.init`, which could leave draw.io opening into a broken or blank state even though unit tests were still green
- Fixed [`vendor/drawio/js/mermaid/EmbedShellAdapter.js`](/Users/xuchen/mermaid_tool/vendor/drawio/js/mermaid/EmbedShellAdapter.js) so chrome-ready synchronization uses a top-level helper that remains available across both layout and chrome override phases instead of depending on a function scoped inside `initLayoutOverrides`
- Bumped the embedded shell asset revision in [`src/drawio/drawio-host.js`](/Users/xuchen/mermaid_tool/src/drawio/drawio-host.js) so existing app sessions reload the patched vendor script instead of reusing a stale iframe resource from cache
- Added a targeted browser regression assertion in [`tests/e2e/workbench.spec.ts`](/Users/xuchen/mermaid_tool/tests/e2e/workbench.spec.ts) to fail if draw.io emits shell bootstrap errors like the missing `syncMermaidChromeReady` reference while opening a document

## Validation

Current passing checks after the latest completed step:

- `npx vue-tsc -b --pretty false`
- `npm run test:unit -- tests/unit/ai-session.spec.ts tests/unit/ai.store.spec.ts tests/unit/ai-conversation-panel.spec.ts`
- `npm run test:unit -- tests/unit/drawio-host.spec.ts tests/unit/drawio-editor-surface.spec.ts`
- `npm run test:unit -- tests/unit/ai-runtime-contracts.spec.ts tests/unit/ai-runtime.spec.ts`

Latest verification refresh:

- 2026-04-11: passed after reducing additional `aiRuntime -> aiStore` reads
- 2026-04-11: passed after removing duplicate copilot transition logic from `ai.ts` and delegating facade exports to `aiSession`
- 2026-04-11: passed after adding `aiSession` copilot transition contract tests
- 2026-04-11: passed after routing draw.io preview/apply/restore flows through the shared driver contract
- 2026-04-11: passed after routing mindmap preview/apply/restore flows through the shared driver contract
- 2026-04-12: passed after removing stale dock-to-floating handoff guidance and making draw.io AI preview projection non-blocking on chrome-ready waits
- 2026-04-12: passed after aligning mermaid preview and validation flow to the shared driver/helper path
- 2026-04-12: passed after making Copilot finalize/failure transitions shell-aware and compacting the live execution card layout
- 2026-04-12: passed after merging repeated `lookup shape library` tool cards into one compact Copilot card
- 2026-04-12: passed after serializing draw.io host document operations and adding host lifecycle regression coverage
- 2026-04-12: passed after moving session binding ownership into `aiSession` and extracting runtime finalize/pending contracts into dedicated helpers
- 2026-04-12: passed after restoring synchronous active session key resolution in the `ai.ts` facade so draw.io/mindmap pages continue to initialize correctly
- 2026-04-12: direct browser reproduction passed after fixing the embedded draw.io shell bootstrap error (`syncMermaidChromeReady is not defined`), and the iframe now reports `data-mermaid-chrome-ready="true"` again
- 2026-04-12: passed `npm run test:unit -- tests/unit/drawio-host.spec.ts tests/unit/drawio-editor-surface.spec.ts tests/unit/ai.store.spec.ts tests/unit/ai-conversation-panel.spec.ts` after bumping the embed asset revision to invalidate stale cached shell resources
- 2026-04-12: targeted Playwright coverage still exposes broader draw.io panel-dock / width-restore regressions in [`tests/e2e/workbench.spec.ts`](/Users/xuchen/mermaid_tool/tests/e2e/workbench.spec.ts); the blank-page bootstrap failure is fixed, but those panel-stability contracts still need follow-up hardening
