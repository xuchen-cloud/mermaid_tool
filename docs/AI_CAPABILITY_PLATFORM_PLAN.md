# FlowDesk AI Capability Platform v2 实施方案

## 1. 文档定位

本方案用于指导并约束 FlowDesk 当前桌面应用中的 AI 能力升级。目标不是重写现有 `Tauri + Vue + Pinia + workbench` 应用壳，而是在现有产品架构之上补齐一层正式的 AI control plane，让后续的能力演进从“各产品线各自拼 prompt”升级为“统一编排、统一约束、统一验证、统一修复”的平台化模式。

这份文档同时包含两部分内容：

1. 目标方案：系统应该如何设计与落地。
2. 当前实现：本次代码已经完成到什么程度，哪些地方先做了工程化折中，哪些能力保留为下一阶段演进点。

## 2. 设计目标与边界

### 2.1 核心目标

- 建立统一 AI 编排主链路：`execution plan -> prompt compile -> generate -> validate -> constrained repair`。
- 在不破坏现有会话、预览、accept/apply 工作流的前提下，引入 skill / library / execution plan 三个新的一等公民。
- 第一阶段深做 `draw.io`，重点解决 `shape=`、`resIcon=`、`prIcon=`、`image=img/lib/...` 等 vendor token 幻觉问题。
- `Mermaid` 与 `mindmap` 先接入公共平台接口和 payload 形态，但不强推内建 skill。
- 未来可以平滑兼容更现代的 AI runtime 形态，包括 Responses API、tool calling、remote registry、evaluation pipeline、MCP adapter。

### 2.2 明确不做

- 不重写现有 Tauri 桌面壳。
- 不引入 `next-ai-draw-io` 的 Web chat、MCP server、server-side tool runtime。
- 第一版不支持脚本式 skill、hook、命令执行、模板执行器。
- 第一版不支持 workspace-local skill、云同步、远端 marketplace。
- 第一版自动调用仍然采用 deterministic local resolver，不引入额外模型 planner 调用。

## 3. 核心架构原则

本方案遵循近两年主流 AI 工程架构思想，但会结合桌面本地应用的实际约束做取舍。

### 3.1 Orchestration 与 model call 解耦

- 规划、选择、约束、库注入、验证、repair，不再散落在各产品线里各自实现。
- 模型调用层只关心“给定编译后的 prompt payload，向模型请求结果并流式回传”。
- 这样后续更换模型供应商、接入 Responses API、或者加入 tool calling，都不会破坏控制平面。

### 3.2 Structured context 替代长文 prompt

- 不再把整份 draw.io library 文档直接塞进 prompt。
- 运行时只注入命中的 `skill fragments` 与 `library snippets`。
- 这样可以降低上下文噪声，提高约束命中率，也为未来的分层上下文编译器打基础。

### 3.3 Guardrail 与用户 prompt 分离

- 用户在设置里配置的 Mermaid / draw.io / mindmap 基础 prompt family 继续保留。
- 但协议约束、library 约束、repair 约束由平台注入，不能被用户自定义 prompt 覆盖。
- 这保证“个性化表达”与“安全/合法输出约束”分层治理。

### 3.4 Deterministic local planner 优先

- v1 的 execution plan resolver 固定使用本地打分与规则匹配。
- 不额外增加一次模型规划调用，避免时延、成本、不可解释性和调试复杂度上升。
- 同时通过 `AiExecutionPlanSnapshot` 冻结选择结果，为后续升级成 model-assisted planner 预留外部接口稳定层。

### 3.5 Validation / Repair 独立于模型供应商

- 结构校验、语义校验、repair 触发条件与降级策略，尽量本地化、确定化。
- 让模型负责“生成候选结果”，而不是负责“定义什么是合法结果”。
- 这对 draw.io 特别重要，因为 vendor syntax 的合法性必须靠 registry 约束而不是靠模型记忆。

## 4. 目标拓扑

```mermaid
flowchart LR
  A["Session Intent"] --> B["Resolve Execution Plan"]
  B --> C["Compile Prompt Payload"]
  C --> D["Model Generate"]
  D --> E["Sanitize"]
  E --> F["Structural Validate"]
  F --> G["Semantic Validate"]
  G -->|pass| H["Preview / Accept / Apply"]
  G -->|fail| I["Constrained Repair"]
  I --> J["Re-validate Once"]
  J -->|pass| H
  J -->|fail| K["Manual Repair Available"]
```

这一拓扑的关键点是：

- `execution plan` 在 generate 前确定，并冻结为 snapshot。
- `prompt builder` 只消费 snapshot，不重新推断。
- `repair` 默认沿用已有 plan，避免 repair 阶段重新命中别的 skill 导致语义漂移。

## 5. 模块划分

## 5.1 后端模块

当前后端没有直接把 `src-tauri/src/ai.rs` 改名为目录入口，而是在保持文件入口不变的前提下拆出子模块，降低了迁移风险。当前模块结构如下：

- `src-tauri/src/ai.rs`
  作为 AI 功能总入口，继续保留 Tauri commands、模型请求、输入源处理和 prompt 渲染主流程。
- `src-tauri/src/ai/capability.rs`
  定义能力平台的统一领域模型与公共类型。
- `src-tauri/src/ai/builtins.rs`
  负责内建 shape library pack 与内建 skill manifest 的加载。
- `src-tauri/src/ai/skills.rs`
  负责本地 skill registry 的扫描、导入、删除、启停、校验。
- `src-tauri/src/ai/execution.rs`
  负责 deterministic execution plan resolver 与 snapshot cache。
- `src-tauri/src/ai/prompt_builder.rs`
  负责将 base prompt、protocol rules、skills、libraries 合并成编译后的 prompt。

### 5.2 前端模块

前端继续保留现有 `ai` store 管理会话生命周期，但把 capability 相关逻辑拆成了横向服务：

- `src/stores/ai.ts`
  继续负责 session 状态、生成、repair、preview、accept/apply。
- `src/services/aiCapabilityService.ts`
  负责 capability 目录加载、slash skill 过滤与 draw.io 语义校验。
- `src/features/ai/CanvasAiFloatingPanel.vue`
  新增 execution plan 展示、slash picker、applied skill chips。
- `src/features/settings/SettingsPanel.vue`
  新增 `AI Skills` 管理区。

这种拆法的好处是：session 驱动仍然集中在 store，但 skill / plan / registry 不会继续把 store 撑成巨石文件。

## 6. 统一领域模型

### 6.1 统一作用域

- `AiTool = "mermaid" | "drawio" | "mindmap"`
- `AiExecutionStage = "generate" | "repair"`
- `AiExecutionSelectionMode = "manual" | "auto" | "none"`

### 6.2 ShapeLibraryPack

当前运行时字段已经统一为：

- `id`
- `tool`
- `syntaxKind`
- `vendorRevision`
- `aliases`
- `searchTags`
- `stylePrefixes`
- `allowedShapes`
- `allowedParams`
- `usageTemplates`
- `degradeTo`
- `snippetTemplates`
- `assetRefs`

当前内建 pack 为：

- `aws4`
- `gcp2`
- `azure2`
- `kubernetes`
- `flowchart`
- `bpmn`

其中：

- `aws4/gcp2/kubernetes/bpmn/flowchart` 主要校验 `shape=mxgraph.*`
- `azure2` 主要校验 `image=img/lib/azure2/...`
- `bpmn` 额外校验 `symbol/background/outline`

### 6.3 SkillManifest

当前统一字段为：

- `schemaVersion`
- `id`
- `tool`
- `title`
- `version`
- `description`
- `enabled`
- `match`
- `promptFragments`
- `libraryRefs`
- `protocolRules`
- `outputPolicy`
- `examples`

当前约束：

- skill 作用域严格受 `tool` 限制。
- draw.io skill 必须至少引用一个 library。
- skill 包只允许声明式文件，不允许执行逻辑。

### 6.4 AiExecutionPlanSnapshot

当前 snapshot 字段为：

- `executionPlanId`
- `snapshotHash`
- `tool`
- `stage`
- `selectionMode`
- `selectedSkillIds`
- `selectedLibraryIds`
- `reason`
- `compiledProtocolProfile`
- `compiledPromptProfileVersion`
- `createdAt`

这是控制平面的关键冻结点。生成链路只消费 snapshot，不依赖临时前端状态再次推断。

## 7. 运行时主链路

## 7.1 draw.io generate 链路

当前目标行为如下：

1. 用户在 draw.io AI 面板中输入 prompt。
2. 如果通过 `/` 选择了 skill，则写入 `manualSkillIds`。
3. 触发 `resolve_ai_execution_plan`，生成 snapshot。
4. `prompt_builder` 按固定顺序编译 prompt。
5. 模型返回 XML 后，先执行 sanitize。
6. 再执行结构校验。
7. 再执行 registry-aware semantic validate。
8. 失败则触发一次 constrained repair。
9. 仍失败则保留 proposal、error、repairAvailable，进入手动 repair。

当前实现状态：

- execution plan resolve 已接入。
- prompt compile 已接入后端。
- sanitize + 结构校验仍沿用现有 draw.io 主链路。
- semantic validate 当前放在前端 `aiCapabilityService.ts` 中执行。
- repair 已支持沿用冻结的 execution plan。

### 7.1.1 Prompt 编译顺序

当前后端 `prompt_builder` 的编译顺序遵循以下原则：

1. `base prompt family`
2. `tool protocol rules`
3. `selected skill fragments`
4. `selected library snippets`
5. `current diagram / merge context`
6. `repair context`
7. `input source context`

这和目标方案一致，区别只在于：

- 当前 `library snippets` 由 JSON artifact 提供，而不是运行时从 vendor 资产动态提取。
- 当前 `repair context` 仍主要沿用旧链路中的 validationError 注入方式。

### 7.1.2 Draw.io 语义校验

当前前端语义校验重点覆盖：

- `shape=mxgraph.aws4.*`
- `shape=mxgraph.gcp2.*`
- `shape=mxgraph.kubernetes.*`
- `shape=mxgraph.bpmn.*`
- `shape=mxgraph.flowchart.*`
- `resIcon=mxgraph.aws4.*`
- `prIcon=*`
- `image=img/lib/azure2/...`
- BPMN 参数 `symbol/background/outline`

判定规则：

- 如果 execution plan 未选中对应 library，则 vendor token 直接非法。
- 如果选中了 library，但 token 不在 allowlist 中，也非法。
- 对通用 draw.io style，比如 `fillColor`、`rounded`、`fontSize`，不做严格白名单。

### 7.1.3 Repair 策略

当前 repair 主体原则如下：

- 优先沿用原 execution plan，不重新自动匹配。
- 结构错误延续现有 XML repair 思路。
- 语义错误注入 registry-aware repair message。
- 仍失败时，保持 proposal 可见并允许用户手动 repair。

降级原则：

- AWS/GCP/Azure/K8s/BPMN 无法安全命中时，降级成标准矩形、容器、泳道或流程图节点。
- 不继续猜测 vendor 前缀、icon 名称、image 路径。

## 7.2 Mermaid / mindmap 兼容链路

当前策略是“先接入平台接口，不改变核心行为”：

- payload 已统一支持 `executionPlanId`、`executionSnapshotHash`、`executionStage`
- 前端 session 已统一具备 `manualSkillIds` 与 `executionPlan`
- 但 Mermaid / mindmap 目前默认不做深度内建 skills
- 生成与 repair 行为仍基本沿用原实现

这是一个刻意的分阶段落地策略，避免三条产品线同时大改。

## 8. 内建 Library Registry 方案

### 8.1 目标方案

长期目标应是：

- `vendor/drawio` 作为 source-of-truth
- 离线 extractor 负责提取 pack
- 编译后 JSON manifest 作为 runtime artifact

### 8.2 当前实现

当前已经落地的是 runtime artifact 方案：

- `src/shared/ai-builtins/shape-library-packs.json`

该文件是内建 pack 的运行时编译产物，已具备平台运行所需的结构化信息。为了降低一次性工程量，当前版本采用“人工整理的 curated subset + vendor asset refs 引用”的方式，而不是完整实现离线 extractor。

这意味着：

- 运行时已经不依赖 Markdown 文档。
- 已经具备结构化上下文注入能力。
- 但 pack 的产出链路还没有完全自动化，未来应补 extractor。

## 9. Skill Registry 方案

### 9.1 本地 registry 目录

当前本地 skill registry 采用：

- `app_config_dir/skills/<tool>/<skill-id>/`

每个 skill 的根目录必须包含：

- `manifest.json`

允许附带：

- `.md`
- `.txt`
- `.png`
- `.jpg`
- `.jpeg`
- `.svg`
- `.xml`
- `.yaml`
- `.yml`

### 9.2 导入方式

当前实现支持导入：

- skill 目录
- 或 skill 根目录下的 `manifest.json` 路径

当前不支持：

- zip 包直接导入

设置页当前使用 `openTextFile` 让用户选择 `manifest.json`，这是一个工程折中。后续可以升级为“选择目录”或“导入 zip 包到临时目录校验再原子移动”。

### 9.3 安全与校验

当前后端已经实现以下校验：

- `schemaVersion` 必须兼容
- `id` 与 `title` 不能为空
- draw.io skill 必须声明 `libraryRefs`
- `libraryRefs` 必须引用存在的内建 library
- skill id 不得与已存在的 builtin/local skill 冲突
- 目录总大小有限制
- 扩展名必须在 allowlist
- 拒绝非法目录结构

当前尚未完整覆盖的目标点：

- symlink 拒绝
- zip 解压临时目录校验
- 更严格的路径穿越防护细节

这些应在下一阶段继续补齐。

## 10. Execution Plan Resolver

### 10.1 当前策略

后端 resolver 当前采用 deterministic scoring：

1. 按 tool 过滤 skill
2. 只保留启用 skill
3. 如果用户手动选择 skill，则只保留手动 skill，`selectionMode=manual`
4. 否则根据以下维度打分：
   - 关键词命中
   - 意图标签命中
   - mode 命中
   - input source 类型命中
   - manifest priority
5. 只选出 `0 或 1 个主 skill`
6. 再结合 prompt 与 skill refs 解析 library 列表
7. 生成并缓存 execution plan snapshot

### 10.2 为什么当前不引入模型 planner

原因有四个：

- 本地确定性 resolver 对当前问题已经足够。
- draw.io 的核心风险是 syntax hallucination，不是复杂多步规划。
- 引入模型 planner 会增加一次额外请求和调试复杂度。
- 通过 snapshot API 抽象，未来仍然可以无缝替换 resolver 内部实现。

## 11. Prompt Builder 方案

当前后端 `prompt_builder.rs` 已承担 draw.io capability 注入职责：

- draw.io 时追加 protocol rules
- 按 execution plan 读取 selected skills
- 注入 skill fragments 与 protocol rules
- 注入 selected library snippets
- 提供 allowlist 摘要

这种设计已经具备“结构化上下文编译器”的雏形。未来升级方向：

- 让 system / user / tool schema / repair delta 完全分层
- 适配 Responses API 的 `input` / `instructions` / `tools` 结构
- 让 library snippet 支持按节点需求进一步裁剪，而不是 pack 级裁剪

## 12. 前端 UX 与业务逻辑

## 12.1 Canvas AI 面板

当前 draw.io 面板已经支持：

- execution plan summary
- applied skill chips
- used library chips
- slash skill suggestions
- 手动 skill 选择覆盖自动
- 清除手动 skill，恢复自动

业务规则：

- slash 列表只展示当前 tool 的可用 skill
- 手动选择 skill 后立即刷新 plan snapshot
- generate 和 repair 都复用同一组 plan 信息

## 12.2 设置页

当前 `AI Skills` 区域已包含：

- Built-in Libraries：只读展示 draw.io built-in pack
- Local Skills：展示本地导入 skill
- 支持 reload
- 支持 import
- 支持 enable / disable
- 支持 remove

现有 `AI Prompts` 区域保留，用于编辑基础 prompt family。后续建议补充说明文案，强调：

- 基础 prompt 负责表达偏好
- protocol / skill / library 负责语法与平台约束

## 13. Public API 设计

当前已新增并接入的桌面命令：

- `list_ai_shape_library_packs`
- `list_ai_skills`
- `import_ai_skill_package`
- `remove_ai_skill`
- `set_ai_skill_enabled`
- `resolve_ai_execution_plan`

现有生成 payload 已统一新增：

- `executionPlanId`
- `executionSnapshotHash`
- `executionStage`

兼容策略：

- 老请求不传 execution metadata 仍可工作
- 新 UI 默认优先 resolve，再 generate

## 14. 当前实现状态总结

### 14.1 已完成

- 后端 capability 模块拆分
- 内建 shape library pack JSON artifact
- 内建 skill manifest JSON artifact
- 本地 deterministic execution plan resolver
- execution plan snapshot cache
- draw.io prompt builder 注入 protocol / skill / library 片段
- 本地 skill registry 的 list / import / remove / enable
- 前端 capability catalog 加载
- draw.io slash skill picker
- draw.io execution plan 展示
- draw.io generate/repair 接入 execution plan
- draw.io registry-aware semantic validator
- Settings AI Skills 管理区
- 关键前端类型与单测接线

### 14.2 已验证

- `npx tsc -p tsconfig.app.json --noEmit`
- `npx vitest run tests/unit/ai.store.spec.ts tests/unit/canvas-ai-floating-panel.spec.ts tests/unit/settings-panel.spec.ts`
- `cargo check`

### 14.3 当前工程折中

- registry extractor 还未从 `vendor/drawio` 自动生成 pack，当前是 curated runtime JSON。
- draw.io semantic validator 当前在前端，而不是后端统一执行。
- skill 导入当前支持目录或 `manifest.json` 路径，不支持 zip 包。
- `executionStage` 已进入统一 payload，但后端兼容路径还没有把它深度用于所有 prompt 分支。

## 15. 建议的后续阶段

### Phase 1

- 完成从 `vendor/drawio` 到 JSON pack 的离线 extractor
- 把 curated JSON 变成 build artifact，而不是人工维护

### Phase 2

- 把 draw.io semantic validator 与 repair message builder 下沉到后端
- 前端只消费结构化 validation result

### Phase 3

- 补齐 skill 导入安全边界
- 支持 zip 导入到临时目录校验后原子移动
- 增加 symlink / path traversal / file-count 等更严格限制

### Phase 4

- 为 Mermaid / mindmap 提供公共 execution plan 接口上的浅层 skill
- 例如格式偏好、语言风格、结构优化类 skill

### Phase 5

- 引入 evaluation pipeline
- 建立 regression prompt suite
- 记录 semantic validator telemetry
- 为未来接入 model-assisted planner / remote registry / MCP adapter 预留 provider 化入口

## 16. 面向未来 AI 架构的兼容策略

本方案之所以值得继续推进，不只是因为它能修当前 draw.io 的问题，更因为它天然兼容新一代 AI runtime 架构：

- 可以把 `execution plan resolver` 升级成 provider 接口
- 可以把 `prompt builder` 升级成 structured request compiler
- 可以把 library pack 视为本地 RAG / knowledge source 的受控片段
- 可以把 validator / repair 变成 evaluation-and-correction pipeline
- 可以把本地 skill registry 扩展成 remote registry / signed package / enterprise policy bundle

也就是说，这一版不是一次性的补丁，而是在当前桌面架构上建立未来 AI 平台演进的骨架层。
