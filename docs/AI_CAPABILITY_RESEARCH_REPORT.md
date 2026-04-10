# FlowDesk AI 能力调研与加固报告

更新日期：2026-04-09  
范围：Mermaid、draw.io、mindmap 共享 AI 基础设施，重点按 draw.io 主链路做风险判断。

## 0. 结论摘要

这轮代码把 FlowDesk 的 AI 能力基本收敛成了 `action -> capability plan -> prompt compile -> generate -> validate -> repair -> version` 的主链路，但 draw.io 仍然存在“双轨编排”问题：floating 路径和 copilot/conversation 路径共享了部分状态，却没有共享同一套 orchestration，因此这是当前最需要优先止血的架构风险。

和优秀实现相比，FlowDesk 之前最明显的缺口主要集中在四件事：

1. `SKILL.md` 不是运行时一等公民，只在发现阶段做了 frontmatter/body 非空校验。
2. Skills 规范与导入白名单不一致，文档说支持 `scripts/ references/ assets/ examples`，运行时却不能稳定承载这些资源。
3. draw.io 的手动 Skill 选择只在 floating 旧链路生效，copilot 新链路缺失同等能力。
4. “行为指导”和“硬性约束”仍然混在一起，Prompt/Rules、validator、import guard、未来 hooks 没有清晰分层。

本轮已经落地了第一批加固：

- `SKILL.md` 的 `summary/body/resourceIndex/compatibility/allowedTools` 已进入运行时 descriptor，支持 discovery 与 activation 分层加载。
- prompt compile 已真正注入已激活 Skill 的 summary、`SKILL.md` workflow excerpt 与 resource index。
- 本地 Skill 导入白名单已补齐常见 `scripts/references/assets/examples` 文件扩展名。
- copilot draw.io 路径已透传 `manualPackageIds`，并把 resolve 后的 `capabilityPlan` 写回共享会话状态。
- copilot 面板已补上 draw.io 的手动 Skill 可视化、slash 选择和“恢复自动匹配”入口。
- 补了前端单测、Rust 单测和全量测试回归。

但更大的结构性问题还没结束：

- floating 与 copilot 仍然各有一套生成/repair/finalize/preview 编排。
- 自动选 Skill 仍主要依赖关键词/intent/priority 叠分，没有把 discovery catalog 真正暴露给 agent 做 model-driven activation。
- 还没有 builtin / imported-local / future project-level 的 trust gate 与 precedence 模型。
- `structured_json` / `native_tools` 仍统一回落到 `legacy_text`，这是能力承诺未兑现，不应被包装成“未来增强项”。
- AI store 仍偏重，build 继续报 `INEFFECTIVE_DYNAMIC_IMPORT` 和大 chunk 警告。

## 1. 代码改动解读

### 1.1 目标链路

当前主链路已经可以按下面的心智模型理解：

1. **action 推断**  
   前端根据当前文档内容和 stage 推断 `create/update/repair`。copilot 路径在 `src/stores/aiRuntime.ts:640-676` 做 action/base source 决策；floating 路径在 `src/stores/ai.ts` 对应 generate/repair 分支里做同类处理。

2. **capability plan 解析**  
   后端通过 `ResolveCapabilityPlanOptions` 和 `CapabilityPlanSnapshot` 表达“这次该激活哪些 skill / library / protocol profile”。数据契约在 `src-tauri/src/ai/capability.rs:272-346`。

3. **prompt compile**  
   `src-tauri/src/ai/prompt_builder.rs:22-216` 负责把 capability plan、selected libraries、selected skills、Skill guidance/rules/examples 编译进用户 prompt。

4. **generate**  
   provider/runtime 仍以文本适配层为主，生成候选 Mermaid / draw.io / mindmap artifact。

5. **validate**  
   draw.io 先走 artifact validator，再走 semantic validator；前端能力层封装在 `src/services/aiCapabilityService.ts`，后端 shape library/validator 逻辑在 Rust 侧。

6. **repair**  
   当 validator 失败时，链路把 failure stage 和 repair message 重新送回生成层，触发 repair run。

7. **version**  
   conversation/floating 都会把候选稿 finalize 成 version，支持 accept、restore、conversation replay。

### 1.2 后端职责分工

#### `src-tauri/src/ai/capability.rs`

这是 AI 能力面的核心数据契约层。

- `SkillPackageResourceIndex`、`SkillPackageCompatibility`、扩展后的 `SkillPackageDescriptor` 已定义在 `src-tauri/src/ai/capability.rs:248-298`。
- `ResolveCapabilityPlanOptions` 与 `ResolveCapabilityPlanResult` 定义了 capability resolver 的输入输出面，支持 `manualPackageIds` 和 execution stage，见 `src-tauri/src/ai/capability.rs:330-350`。

这次加固的价值是：Skill 不再只是“静态清单项”，而开始具备 discovery/activation 双态运行时信息，为 progressive disclosure 打基础。

#### `src-tauri/src/ai/execution.rs`

这是 capability 解析器。

- `select_packages_for_prompt(...)` 在 `src-tauri/src/ai/execution.rs:285-355` 实现了当前的 Skill 路由策略。
- 手动选择优先于自动匹配；自动匹配主要依赖 `keywords + intent + mode + inputSources + priority` 叠分。

问题也同样明显：这是一个 deterministic router，但还不是一个真正“让 agent 先看到目录、再自己激活 Skill”的模型驱动激活体系。

#### `src-tauri/src/ai/skills.rs`

这是 Skill 包发现、激活、导入校验的核心。

- 本地导入白名单定义在 `src-tauri/src/ai/skills.rs:19-24`，本轮已补齐 `pdf/csv/toml/mmd/drawio/mindmap/py/js/ts/sh/bash` 等资源扩展。
- builtin/local skill package 的 `SKILL.md + skill.json` 装载逻辑集中在 `src-tauri/src/ai/skills.rs:426-659`。
- `load_mode` 已区分 discovery 与 activation：  
  - discovery 只保留轻量 summary/config  
  - activation 才保留完整 body 和 resource index
- 目前 descriptor 里会写入 `summary/body/resource_index/compatibility/allowed_tools`，见 `src-tauri/src/ai/skills.rs:620-659`。
- 导入入口仍只接受目录 / zip / `SKILL.md`，并明确拒绝 legacy `manifest.json`，见 `src-tauri/src/ai/skills.rs:769-799`。

这意味着本轮已经把“`SKILL.md` body 不是运行时一等公民”的问题从根上修掉了一半：现在 activation 阶段已经能拿到完整 body 和资源索引。

#### `src-tauri/src/ai/prompt_builder.rs`

这是 capability plan 到 prompt 的拼装器。

- `compile_user_prompt(...)` 在 `src-tauri/src/ai/prompt_builder.rs:22-146` 负责注入 capability plan、selected libraries、library token match。
- `append_skill_package_sections(...)` 在 `src-tauri/src/ai/prompt_builder.rs:149-216` 现在会追加：
  - selected skill summaries
  - `SKILL.md` workflow excerpts
  - resource index（references/examples/assets/scripts）

本轮前的关键缺陷，是 prompt compile 实际只依赖 `skill.json` 的 `guidance/rules/examples`；本轮后，`SKILL.md` 终于在 activation 后进入运行 prompt。

### 1.3 前端职责分工

#### `src/stores/ai.ts`

这是当前共享 AI 会话状态的主 store，也是 floating/copoilot 的隐式“单一状态源”。

- active contextual composer 现在已经暴露 `manualPackageIds` 与 `capabilityPlan`，见 `src/stores/ai.ts:1549-1559`、`src/stores/ai.ts:1664-1677`。
- draw.io 会话对 `manualPackageIds` 的归一化与 `capabilityPlan` 失效逻辑在 `src/stores/ai.ts:2557-2596`。

它解决的是“状态能否共享”的问题，但没有完全解决“编排是否共享”的问题。

#### `src/stores/aiComposer.ts`

这是对 `aiStore.activeContextualComposerState` 的薄代理层。

- 现在已经显式暴露 `manualPackageIds` 与 `capabilityPlan`，并提供 `setManualSkills/clearManualSkills`，见 `src/stores/aiComposer.ts:7-115`。

它的价值是让 dock/floating 后续能围绕同一份 composer state 扩展，而不是各自维护一套 UI 局部状态。

#### `src/stores/aiRuntime.ts`

这是 copilot/conversation 路径的 runtime orchestration。

- draw.io copilot 路径现在会先清掉旧 plan，再把 `composerStore.manualPackageIds` 传给 capability resolver，最后把新的 `capabilityPlan` 回写到共享会话，见 `src/stores/aiRuntime.ts:676-699`。

这次修复直接消掉了“floating 能带手动 Skill，copilot 丢失手动 Skill”的主链路 bug。

#### `src/features/ai/AiConversationPanel.vue`

这是 dock/copilot UI。

- 现在已经能显示 draw.io execution plan 卡片、manual/primary/aux skill chips、selected libraries，以及 slash skill picker，见 `src/features/ai/AiConversationPanel.vue:1479-1567`。
- slash 选择会调用 `applySlashSkillSelection(...)`，同时写回共享 prompt 与 manual skill state，见 `src/features/ai/AiConversationPanel.vue:21-39` 与脚本逻辑区。

这一步的意义是把 copilot 从“看不见 Skill 发生了什么”的黑箱，变成了至少可见、可控、可回退的能力面。

## 2. 外部优秀实践对比

### 2.1 固定对标对象

- **OpenHands Skills**  
  官方文档：[Skills Overview](https://docs.openhands.dev/overview/skills)、[Repository Customization](https://docs.openhands.dev/openhands/usage/customization/repository)
- **Agent Skills**  
  官方文档：[Specification](https://agentskills.io/specification)、[Adding Skills Support](https://agentskills.io/client-implementation/adding-skills-support)、[Best Practices](https://agentskills.io/skill-creation/best-practices)
- **Claude Code**  
  官方文档：[Memory](https://code.claude.com/docs/en/memory)、[Hooks Guide](https://code.claude.com/docs/en/hooks-guide)、[Subagents](https://code.claude.com/docs/en/sub-agents)

### 2.2 对照维度

| 维度 | OpenHands Skills | Agent Skills | Claude Code | FlowDesk 当前状态 |
| --- | --- | --- | --- | --- |
| summary-first / progressive disclosure | 明确区分 always-on context 与 on-demand skills，强调“summary first, full content on demand” | 明确三层：catalog、full `SKILL.md`、resources on demand | `CLAUDE.md` always-on，subagent/skills 按需；memory/rules 按层加载 | 本轮后已具备 discovery/activation 双态，但 catalog 还没有真正暴露给 agent |
| `SKILL.md` 是否进入激活上下文 | 支持 AgentSkills 标准，按需读取完整内容 | 明确要求激活时加载完整 `SKILL.md` body | `CLAUDE.md` / subagent prompt 在会话启动时进入上下文 | 本轮前否，本轮后是，但仍由 harness 注入，不是 model-driven activation |
| `scripts/ references/ assets/` | 文档示例直接使用 `scripts/`、`references/` | 规范明确承认并要求按需加载 | subagent/skill/CLAUDE 体系可配 hooks、memory、tools、skills | 本轮后导入白名单补齐，但真正执行脚本/资源权限模型还没有 |
| always-on rules vs on-demand skills | `AGENTS.md` always-on，skills on-demand | 明确 catalog 与 activation 分层 | `CLAUDE.md`/rules always-on，subagents/skills on-demand | 仍未正式拆分 workspace rules 与 on-demand skills |
| project / user / global precedence | project skill 优先于 user skill | 建议 project > user，并对 untrusted project 做 trust gating | managed > project > user > local，并支持 excludes/imports | 仅有 builtin/local 概念，没有 project-level precedence 与 trust gate |
| hooks / automation / lifecycle | `.openhands/setup.sh`、`.openhands/hooks.json`、`.openhands/pre-commit.sh` | 建议 permission allowlist、compaction protection、activation wrapping | hooks 覆盖 `PreToolUse`、`UserPromptSubmit`、`PreCompact` 等生命周期 | 只有 validator/import guard，没有统一 lifecycle automation/hook 层 |
| 行为指导 vs enforcement 分层 | skills + hooks + pre-commit 分层较清楚 | 明确把 `SKILL.md` 行为指导与 permission/trust/context management 分开 | 官方明确说 memory 是 context，不是 enforced config；强约束靠 hooks / permission / sandbox | 当前 still mixed：rules/guidance、validator、导入限制、运行时承诺交织在一起 |

### 2.3 官方实践摘录

- **OpenHands** 明确区分：
  - `AGENTS.md` 这类 always-on context 会在会话启动时进入 system prompt。
  - on-demand skills 支持 AgentSkills 标准，summary 先进入上下文，完整内容按需再读。
  - 同时提供 `.openhands/setup.sh`、`.openhands/hooks.json`、`.openhands/pre-commit.sh` 作为 lifecycle automation 与强约束层。  
  依据：[Skills Overview](https://docs.openhands.dev/overview/skills)、[Repository Customization](https://docs.openhands.dev/openhands/usage/customization/repository)

- **Agent Skills** 其实把最佳实践说得最完整：
  - catalog 阶段只给 `name + description (+ location)`
  - activation 阶段才给 full `SKILL.md`
  - `scripts/references/assets` 只按需加载
  - project-level skill 应该经过 trust check
  - 技能内容应该避免在 compaction 中被静默裁掉  
  依据：[Adding Skills Support](https://agentskills.io/client-implementation/adding-skills-support)、[Specification](https://agentskills.io/specification)

- **Claude Code** 的分层更成熟：
  - `CLAUDE.md` / `CLAUDE.local.md` / managed policy 有明确层级与加载顺序
  - 文档明确指出这些 memory 文件是 context，不是 enforced config
  - 真正的强约束通过 hooks、permissions、sandbox、managed settings 完成
  - hooks 覆盖 `PreToolUse`、`UserPromptSubmit`、`PreCompact`、`ConfigChange` 等生命周期
  - subagents 支持 tools / disallowedTools / permissionMode / hooks / skills / memory / model 等更完整的能力约束  
  依据：[Memory](https://code.claude.com/docs/en/memory)、[Hooks Guide](https://code.claude.com/docs/en/hooks-guide)、[Subagents](https://code.claude.com/docs/en/sub-agents)

## 3. 差距矩阵

| 主题 | 现状 | 外部最佳实践 | 差距 | 后果 | 建议 |
| --- | --- | --- | --- | --- | --- |
| Skill 发现与激活 | 本轮后才有 `summary/body/resourceIndex` 双态；此前运行时几乎只认 `skill.json` | Agent Skills 要求 catalog 只暴露 summary，激活时读完整 `SKILL.md` | 过去的实现把 `SKILL.md` 降格为“校验文件” | Skill 作者写在 body 的 workflow 无法稳定进入运行上下文 | 保留 `skill.json` 作为 deterministic sidecar，但把 `SKILL.md` 作为 activation 正式输入继续固定下来 |
| 资源目录契约 | 文档宣称支持 `scripts/references/assets/examples`，运行时此前不支持脚本扩展 | Agent Skills / OpenHands 都把资源目录当标准组成 | 规范与实现不一致 | 技能包可移植性差，用户导入后行为和文档不一致 | 维持已补齐白名单，并补权限模型、诊断与导入测试 |
| Skill 目录是否对 agent 可见 | resolver 仍靠 harness 关键词匹配；模型本身看不到 skill catalog | Agent Skills 推荐把 `name/description/location` 明确暴露给模型 | 不是 model-driven activation | 新 skill 很难“自然被发现”，需要不停补关键词 | 新增 runtime catalog 注入层，让模型能感知可用 Skills 并请求激活 |
| always-on rules 与 on-demand skills | 目前都揉在 capability/prompt/rules 里 | OpenHands `AGENTS.md`、Claude `CLAUDE.md` 与 on-demand skills/subagents 清晰分层 | 指令面混杂 | 项目长期规则与单次任务技能互相污染 | 增加 workspace rules 层，对齐未来 `AGENTS.md`/workspace rules |
| precedence / trust | 只有 builtin 与 local，缺 project/user/global precedence 与 trust gate | Agent Skills 建议 project-level 需要 trust check；Claude 有 managed/project/user/local 层级 | 缺来源模型 | 一旦开放 project-level skills，仓库可静默注入高影响指令 | 设计 `builtin / imported-local / project` 来源模型，并增加 trust gate |
| 行为指导 vs enforcement | Prompt rules、skill guidance、validator、导入限制混在一起 | Claude 明确把 context 与 enforced config 分开；OpenHands 用 hooks/pre-commit 做强约束 | 责任边界不清 | 当能力失败时，很难知道该改 prompt 还是改 validator | 把 Prompt/Rules 只保留行为引导，把 validator/import guard/hook 作为硬约束层 |
| draw.io 编排 | floating 与 copilot 仍是双轨 | 优秀实现倾向统一 activation/validation/lifecycle | 共享状态但不共享运行图 | 同一能力在两个壳层表现不同，容易重复产 bug | 收敛到一套 orchestration：plan、repair、artifact finalize、validation details、preview attachment 统一 |
| 运行时承诺 | 设置面暴露了 `structured_json` / `native_tools`，实际统一 fallback 到 text | Claude/OpenHands 都会把可用与不可用能力讲清楚，或直接 enforce | 能力承诺未兑现 | 用户错误预期、排障困难 | 把 fallback reason 显式显示到 UI / trace / diagnostics |
| 生命周期自动化 | 只有 validator/import guard，没有 setup/hooks/pre-commit | OpenHands / Claude 都有明确 hooks 自动化层 | 缺少守门动作 | 无法在关键节点统一执行审计、lint、策略拦截、上下文重注入 | 引入 workspace-level hooks，先从 draw.io validator diagnostics 和 post-finalize 审计做起 |
| 上下文治理 | 当前没有 skill compaction protection | Agent Skills 与 Claude 都明确强调 compaction 保护 | 缺 session durability 机制 | 技能说明在长会话中被压缩后，行为悄悄漂移 | 给 skill-content message 加标签并在 compaction 中保留 |
| 性能与分包 | `npm run build` 仍报 `INEFFECTIVE_DYNAMIC_IMPORT` 和大 chunk | 成熟实现会限制能力面膨胀与壳层耦合 | AI store 过重 | 启动/交互继续恶化，后续能力每加一层就更难拆 | 给 AI 模块设 chunk 预算，拆分 ai store 与 conversation runtime |

## 4. Bug 与风险台账

下面按严重度列出。状态分为：

- `已修复`：本轮已实现
- `待整改`：报告确认但本轮未彻底收敛

### P0

#### P0-1 draw.io floating 与 copilot 仍是双轨编排

- 现象：floating 与 copilot 共享部分 session 状态，但 capability resolve、repair 触发、artifact finalize、preview attachment、validation 细节并没有完全共用一套 orchestration。
- 影响面：draw.io 主链路，随后会拖累 Mermaid/Mindmap 的共享基础设施抽象。
- 根因：历史上先有 floating 生成流程，后补 copilot conversation 流程，状态复用先于运行图收敛。
- 代码位置：`src/stores/ai.ts`、`src/stores/aiRuntime.ts`、`src/features/ai/AiConversationPanel.vue`
- 后果：同一输入在两个壳层下可能出现 plan/repair/version 行为不一致，bug 复现和修复成本高。
- 建议修复方式：抽出单一 orchestration service，统一 `resolve -> run -> validate -> repair -> finalize -> pending artifact -> accept/restore`。
- 优先级：`P0`
- 状态：`待整改`

#### P0-2 copilot draw.io 原先丢失手动 Skill 选择

- 现象：旧实现里 copilot runtime 解析 capability plan 时把 `manualPackageIds` 传空。
- 影响面：draw.io copilot 路径的主能力可用性。
- 根因：draw.io manual skill state 只在 floating 会话链路内被消费，copilot runtime 没有把共享 composer state 透传到 resolver。
- 代码位置：修复前位于 `src/stores/aiRuntime.ts` 对 capability resolver 的调用点；本轮修复在 `src/stores/aiRuntime.ts:679-699`。
- 建议修复方式：透传 `composerStore.manualPackageIds`，并把 resolve 后的 `capabilityPlan` 回写共享会话。
- 优先级：`P0`
- 状态：`已修复`

#### P0-3 copilot 面板此前缺少 Skill 可视化与手动入口

- 现象：copilot 面板之前没有 selected skills、execution plan、slash skill picker。
- 影响面：用户无法理解 draw.io 选中了什么能力，也无法在 conversation 模式下手动纠偏。
- 根因：conversation UI 只复用了历史会话状态，没有同步 floating 的 capability UX。
- 代码位置：本轮修复在 `src/features/ai/AiConversationPanel.vue:1479-1567`。
- 建议修复方式：保留共享 composer state，直接在 copilot composer 中呈现 manual/primary/aux skills、selected libraries 和 slash picker。
- 优先级：`P0`
- 状态：`已修复`

### P1

#### P1-1 `SKILL.md` body 之前不是运行时一等公民

- 现象：原先只解析 frontmatter，并校验 body 非空；真正进入 prompt 的主要是 `skill.json` 的 `guidance/rules/examples`。
- 影响面：所有 Skill 的真实 workflow 指导。
- 根因：FlowDesk 把 `SKILL.md` 当作包入口与人工说明，而不是 activation 输入。
- 代码位置：修复落点在 `src-tauri/src/ai/skills.rs:620-659`、`src-tauri/src/ai/prompt_builder.rs:149-216`。
- 建议修复方式：维持 discovery/activation 双态，并补测试保证“激活才注入 body，未激活不注入 body”。
- 优先级：`P1`
- 状态：`已修复`

#### P1-2 技能包导入白名单与文档规范不一致

- 现象：文档声明支持 `scripts/ references/ assets/ examples`，此前白名单不允许常见脚本/资源扩展。
- 影响面：本地 Skill 包导入、跨实现兼容性、未来生态扩展。
- 根因：文档先行，导入安全策略没有同步更新。
- 代码位置：`docs/SKILLS_SPEC.md:14-25` 与 `src-tauri/src/ai/skills.rs:19-24`
- 建议修复方式：维持已补齐扩展名，同时补“恶意路径、超大包、资源过多、zip 解压穿越”集成测试。
- 优先级：`P1`
- 状态：`已修复（契约层）`，`待补安全测试`

#### P1-3 自动选 Skill 的路由策略仍然过窄

- 现象：自动选 skill 仍主要靠关键词、intent、priority 叠分。
- 影响面：新 skill 被发现的概率、长尾任务命中率。
- 根因：没有 discovery catalog 进入模型上下文，仍然是 harness-side deterministic routing。
- 代码位置：`src-tauri/src/ai/execution.rs:285-355`
- 建议修复方式：保留 deterministic resolver 作为 fallback，但增加“model-visible catalog + explicit activation”机制。
- 优先级：`P1`
- 状态：`待整改`

#### P1-4 Runtime Profile 是已暴露能力，但执行面仍未兑现

- 现象：设置面暴露 `structured_json` / `native_tools`，执行面却统一 fallback 到 `legacy_text`。
- 影响面：所有 provider/runtime 相关能力预期。
- 根因：provider capability 检测、runtime selection、UI 叙事不一致。
- 代码位置：`docs/AI_CAPABILITY_GUIDE.md:208-212`、`src-tauri/src/ai/provider.rs:40-92`
- 建议修复方式：把 fallback reason 显式写入 run diagnostics 和设置页，不允许继续静默降级。
- 优先级：`P1`
- 状态：`待整改`

#### P1-5 缺 trust gate 与 precedence 模型

- 现象：当前只有 builtin/local，没有 project/user/global 及 trust decision。
- 影响面：未来一旦开放 project-level skills，会有指令注入风险。
- 根因：当前实现只面向本地导入和内建包，没有面向多来源生态设计。
- 代码位置：`src-tauri/src/ai/skills.rs`、`src-tauri/src/ai/capability.rs`
- 建议修复方式：增加 `builtin / imported-local / project` 来源类型、precedence 规则与 trust gate。
- 优先级：`P1`
- 状态：`待整改`

#### P1-6 行为指导与硬性 enforcement 没有正式分层

- 现象：skill rules、prompt guidance、validator、导入 guard 和未来 runtime capability 承诺混杂在一起。
- 影响面：排障、维护、扩展。
- 根因：当前架构还在“单能力面”阶段，没有把 enforcement 抽象成独立层。
- 代码位置：`src-tauri/src/ai/prompt_builder.rs`、`src/services/aiCapabilityService.ts`、`src-tauri/src/ai/skills.rs`
- 建议修复方式：定义三层：
  - Prompt/Rules：行为引导
  - Validator/Import Guard：强约束
  - Hooks/Runtime Policy：生命周期 enforcement
- 优先级：`P1`
- 状态：`待整改`

### P2

#### P2-1 AI store 过重，构建分包继续报警

- 现象：`npm run build` 仍报 `INEFFECTIVE_DYNAMIC_IMPORT`，并提示大 chunk。
- 影响面：启动、首屏交互、后续维护。
- 根因：`src/stores/ai.ts` 同时承担 settings、session state、floating orchestration、pending artifact、skill catalog 等多重职责。
- 代码位置：build 输出警告；相关核心文件为 `src/stores/ai.ts`、`src/features/ai/AiConversationPanel.vue`
- 建议修复方式：拆分 `aiCapabilityCatalogStore`、`aiSessionStore`、`aiOrchestrationService`，并给 build 加 chunk budget。
- 优先级：`P2`
- 状态：`待整改`

#### P2-2 缺 skill context compaction protection

- 现象：当前没有“skill content message”标签和 compaction 保护机制。
- 影响面：长会话、多轮 repair、复杂 draw.io 任务。
- 根因：当前 conversation store 只把 skill 效果体现为编译后的 prompt，并不追踪 skill-content 生命周期。
- 建议修复方式：引入结构化 skill-content 注入块，并在未来 compaction 逻辑中保留。
- 优先级：`P2`
- 状态：`待整改`

#### P2-3 当前测试虽已覆盖主修复，但缺完整恶意包/性能预算回归

- 现象：本轮补了关键单测，但导入攻击面、超大包、chunk 预算尚未自动化。
- 影响面：安全、性能、长期回归。
- 建议修复方式：把 zip 导入、路径穿越、超大包、chunk 上限纳入 CI。
- 优先级：`P2`
- 状态：`待整改`

## 5. 本轮已实施的加固

### 5.1 技能运行时模型加固

- 在 `src-tauri/src/ai/capability.rs:248-298` 新增并扩展：
  - `SkillPackageResourceIndex`
  - `SkillPackageCompatibility`
  - `SkillPackageDescriptor.summary/body/resource_index/compatibility/allowed_tools`

### 5.2 `SKILL.md` 激活输入正式化

- `src-tauri/src/ai/skills.rs:620-659` 已在 activation 模式下把 `body` 和 `resource_index` 载入 runtime descriptor。
- `src-tauri/src/ai/prompt_builder.rs:149-216` 已把 summary / body excerpt / resources 真实编进 prompt。

### 5.3 copilot 与 floating 的手动 Skill 契约对齐

- `src/stores/aiComposer.ts:7-115`、`src/stores/ai.ts:1536-1559`
- `src/stores/aiRuntime.ts:679-699`

现在 draw.io 的 `manualPackageIds` 已经可以从共享 composer state 进入 copilot capability resolver，并把 resolve 结果反写回共享会话。

### 5.4 copilot 面板可见性补齐

- `src/features/ai/AiConversationPanel.vue:1479-1567` 已新增：
  - draw.io execution plan 卡片
  - manual/primary/aux skill chips
  - selected libraries 展示
  - slash skill suggestion 按钮
  - “恢复自动匹配”入口

### 5.5 测试补齐

- Rust prompt builder、skills、execution 相关测试已通过。
- 前端新增/扩展了：
  - `tests/unit/ai.store.spec.ts:1717-1755`
  - `tests/unit/ai-conversation-panel.spec.ts:583-674`

## 6. 分阶段整改路线

### P0 收敛链路

目标：先把 draw.io 主链路从“共享状态、双轨运行”收敛到“共享状态、共享编排”。

实施顺序：

1. 抽出共享 orchestration service  
   统一 capability resolve、validator summary、repair 触发、artifact finalize、pending artifact、preview attachment。

2. 统一 conversation/floating 的 draw.io 结果数据结构  
   明确 run snapshot、validation details、finalized version、repair diagnostics 的单一 schema。

3. 把 copilot/floating 的 accept/reject/restore/compare 事件映射到同一套 state machine。

验收标准：

- draw.io `create/update/repair` 在 floating 与 copilot 下产出相同 capability plan、相同 validator summary、相同 finalize 行为。

### P1 补齐 Skills 契约

目标：把 Skills 从“可用”升级到“可扩展、可治理、可迁移”。

实施顺序：

1. 引入 workspace rules 与 on-demand skills 双层指令面。
2. 引入 `builtin / imported-local / project` 来源模型。
3. 增加 project-level trust gate 与 precedence 规则。
4. 为 skill activation 引入 catalog 注入层，让模型能看到可用 skills 和激活方式。
5. 明确 `allowedTools / compatibility / resources` 的执行契约。

验收标准：

- 未激活 Skill 不进入 prompt。
- 激活 Skill 时 `SKILL.md` body 与 resource index 一定进入 prompt/context。
- 项目级 Skill 在未 trust 的仓库中默认不激活。

### P2 评估与性能治理

目标：补齐长期可靠性。

实施顺序：

1. 建 draw.io 样本评估集：multi-library、repair success/failure、conversation replay。
2. 把 validator fallback、provider runtime fallback、repair 原因写入统一 diagnostics。
3. 给 AI 模块引入 chunk/体积预算，拆分过重 store。
4. 设计 compaction protection 与 lifecycle hooks。

验收标准：

- CI 能阻止 AI chunk 继续失控膨胀。
- diagnostics 能明确告诉我们“是 prompt 失败、validator 失败、provider fallback，还是 import guard 拒绝”。

## 7. 测试与验证结果

本轮实际执行结果：

- `npm run test:unit -- tests/unit/ai.store.spec.ts tests/unit/ai-conversation-panel.spec.ts`：通过
- `cargo test skills::tests --manifest-path src-tauri/Cargo.toml`：通过
- `cargo test execution::tests --manifest-path src-tauri/Cargo.toml`：通过
- `cargo test --manifest-path src-tauri/Cargo.toml`：通过
- `npm run build`：通过

当前仍需继续跟踪的警告：

- `INEFFECTIVE_DYNAMIC_IMPORT`：`src/stores/ai.ts` 同时被静态与动态引用，无法真正分包
- 大 chunk 警告：AI 相关模块继续偏重
- Rust warning：`AiToolInvocation` 目前未使用，属于清理项，不是主阻塞

## 8. 建议的下一步执行清单

建议按下面顺序继续，不要再做平台化扩张：

1. 先完成 draw.io shared orchestration 收敛。
2. 再引入 workspace rules / project-level trust / precedence。
3. 然后补 diagnostics、hooks、compaction protection。
4. 最后再做 runtime profile 真兑现与性能治理。

在这之前，不建议进入 MCP 化或开放式 agent 平台化；现有 capability plane、skills、validator、conversation 流程还没有稳到可以继续外扩。

## 9. 参考资料

### 本仓库代码与文档

- `src-tauri/src/ai/capability.rs`
- `src-tauri/src/ai/execution.rs`
- `src-tauri/src/ai/skills.rs`
- `src-tauri/src/ai/prompt_builder.rs`
- `src-tauri/src/ai/provider.rs`
- `src/stores/ai.ts`
- `src/stores/aiComposer.ts`
- `src/stores/aiRuntime.ts`
- `src/features/ai/AiConversationPanel.vue`
- `docs/SKILLS_SPEC.md`
- `docs/AI_CAPABILITY_GUIDE.md`

### 官方外部资料

- OpenHands Skills Overview: <https://docs.openhands.dev/overview/skills>
- OpenHands Repository Customization: <https://docs.openhands.dev/openhands/usage/customization/repository>
- Agent Skills Specification: <https://agentskills.io/specification>
- Agent Skills Client Implementation: <https://agentskills.io/client-implementation/adding-skills-support>
- Agent Skills Best Practices: <https://agentskills.io/skill-creation/best-practices>
- Claude Code Memory: <https://code.claude.com/docs/en/memory>
- Claude Code Hooks Guide: <https://code.claude.com/docs/en/hooks-guide>
- Claude Code Subagents: <https://code.claude.com/docs/en/sub-agents>
