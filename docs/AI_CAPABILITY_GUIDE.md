# FlowDesk AI Capability Guide

状态：开发者说明文档  
更新时间：2026-04-07  
适用对象：刚进入项目、需要理解和扩展 FlowDesk AI 能力的开发者

## 1. 这份文档解决什么问题

这不是路线图文档，而是一份“上手说明书”。

如果你刚接手 FlowDesk 的 AI 相关工作，最需要先搞清楚的是：

- 我们当前 AI 已经支持什么
- 哪些能力是生产主线，哪些只是占位
- 本地怎么配置、怎么启动、怎么验证
- draw.io 这条链路为什么比 Mermaid / mindmap 更复杂
- 后续扩展时，应该从哪里下手，而不是随便加一层抽象

AI 路线和里程碑请看：

- `docs/AI_CAPABILITY_GOAL.md`

## 2. 当前 AI 支持的能力

### 2.1 Mermaid

当前支持：

- 从自然语言生成 Mermaid
- 基于当前 Mermaid 做修改
- 本地校验失败后自动触发一次 repair
- 结果进入统一的 `Adjust / Accept / Discard` 流程
- 生成与修复已经接入统一 `AiAction`

当前深度判断：

- 已具备日常使用能力
- 还没有进入 Shared Capability Plane
- 不依赖 library pack 模型

### 2.2 draw.io

当前支持：

- 从自然语言生成原生 draw.io XML
- 基于当前画布做 update
- 失败后走 repair 路径
- 先预览，再 `Apply / Cancel`
- 后端权威 artifact validation
- canonical XML
- structure / style / semantic 三层 validator
- repair message 后端生成
- shape library / skill package / capability plan 参与编排

当前深度判断：

- 这是 AI 能力最深的一条产品线
- 也是当前的生产主战场
- 当前阶段所有可靠性建设，都优先围绕 draw.io 展开

### 2.3 mindmap

当前支持：

- 从自然语言生成 mindmap Markdown
- 基于当前内容做 update
- 本地校验失败后触发 repair
- 复用 conversation / version / restore 基础设施

当前深度判断：

- 已接入统一动作模型
- 仍偏“共享基础设施 + 轻能力”
- 后续再接入更完整的 capability plane

## 3. 最小心智模型

理解 FlowDesk AI，先记住下面四层。

### 3.1 Action Kernel

这是当前 AI 编排的第一层。

统一动作只有四个：

- `create`
- `update`
- `repair`
- `assist`

其中真正会跑到当前产品链路里的，是前三个。

可以把它理解成：

- `create`：从零产出一张新图
- `update`：基于当前图修改
- `repair`：修复一份已经失败的候选工件

这层解决的是“用户到底在做什么”，而不是“模型该怎么提示”。

### 3.2 Execution Plan

Execution Plan 是后端冻结下来的能力快照。

它至少包含：

- action
- tool
- selected skill packages
- selected libraries
- protocol / prompt profile

这层解决的是“这次运行应该按什么能力边界工作”。

对 draw.io 来说，Execution Plan 很重要，因为：

- 它决定可以用哪些 library
- 它决定 prompt compile 时要不要注入 skill / library guidance
- 它会影响后端 validator 的 selected libraries

### 3.3 Artifact Validation

这是 draw.io 当前最重要的一层。

模型返回的 XML 不是真值，后端 validator 才是真值源。

当前后端校验链固定为三层：

1. `structure`
   - XML 根节点
   - diagram / graph model / root
   - visible cells
   - vertex / edge geometry
2. `style`
   - 非法 style key
   - 非法 `shape=` 前缀
   - 危险或不支持参数
3. `semantic`
   - selected library 范围内的 pack-aware 合法性
   - vendor token 合法性
   - allowed values / fallback candidate

如果校验失败，系统不会把失败结果直接当成最终答案，而是进入 repair。

### 3.4 Version / Restore

每次 AI 运行不是“一次性覆盖文件”，而是进入 conversation / run / artifact version 体系。

这意味着：

- 可以保留历史版本
- 可以回退
- 可以区分一次 generate 和一次 repair
- 后续也能在 metadata 里追溯 validator outcome
- draw.io artifact version 现在还会记录 `validationSummary`，便于排障和回归对照

## 4. 本地如何配置和部署

## 4.1 前提

当前 AI 只在桌面运行时可用。

也就是说：

- 需要使用 `Tauri` 运行 FlowDesk
- 不能只开纯前端页面就期待 AI 生效

你至少需要准备：

- 一个可访问的 OpenAI-compatible `API Base URL`
- 一个可用的 `Model`
- 一个 `API Token`

## 4.2 启动项目

常用命令：

```bash
npm install
npm run tauri:dev
```

如果只想调前端界面：

```bash
npm run dev
```

但要注意：

- 只跑 `vite` 时，AI 设置和桌面命令面不完整
- 真正验证 AI 能力，仍然需要 `Tauri` 运行时

## 4.3 设置 AI+

进入应用后，打开 `Settings -> AI+`。

当前需要配置：

- `API Base URL`
- `Model`
- `API Token`
- `Runtime Profile`
- Prompt 模板
  - Mermaid System / User
  - Draw.io System / User

当前建议：

- `Runtime Profile` 先用 `Auto`
- `structured_json` / `native_tools` 还没有进入真实执行面，不要把它们理解成已完成能力

补充说明：

- 已保存 token 会本地加密存储
- 前端不会直接请求模型，调用都经由桌面端命令面

## 5. draw.io 当前工作流

这是当前最值得理解的一条链路。

### 5.1 create / update

当用户在 draw.io 文件里触发 AI 时：

1. 前端根据上下文推断 `create` 或 `update`
2. 后端 resolve capability plan
3. prompt compile 注入 skill package / library guidance
4. 模型返回候选 XML
5. 后端 artifact validator 校验
6. 如果通过：
   - 预览到当前画布
   - 用户决定 `Apply / Cancel`

### 5.2 repair

如果候选 XML 没通过 validator：

1. 后端返回：
   - `canonicalXml`
   - `failureStage`
   - `issues`
   - `repairMessage`
2. 前端把失败上下文连同 `validatorFailureStage` 一起发起 repair run
3. repair 完成后再次进入 artifact validation
4. finalize 时会把 validator outcome summary 一起写入 version metadata
5. 只有通过校验的结果，才进入稳定 finalize / version 流程

### 5.3 为什么 draw.io 比 Mermaid 更复杂

因为 draw.io 不是纯文本 DSL。

它同时涉及：

- 可加载的 XML 骨架
- 可编辑的 mxGraphModel 结构
- style schema
- vendor library token
- 画布预览与 accept / cancel 流程

所以 draw.io 的可靠性不能只靠 prompt，要靠：

- canonicalizer
- validator
- repair message
- versioning

## 6. shape library 和 skill 分别负责什么

### 6.1 shape library

shape library 解决的是“哪些 draw.io library token 是允许的”。

它不是一个 UI 概念，而是编排和 validator 的共同知识源。

当前每个 pack 至少包含：

- `sourceRevision`
- `extractedAt`
- `safeFallbackHints`
- `coverageMetadata`

你可以把它理解成：

- prompt 的 guardrail 素材
- validator 的 allowlist / fallback 知识源
- repair message 的参考依据

### 6.2 skill

skill 解决的是“某类任务应该如何组织表达”。

例如：

- AWS 架构图
- BPMN 流程
- Kubernetes 集群图

skill 更偏“任务策略”和“提示片段”，而不是底层 token allowlist。

简单记忆：

- `shape library` 约束“能不能这么写”
- `skill` 约束“应该怎么写更合理”

## 7. 当前限制与未完成项

请不要把下面这些内容误判成“已经做完”：

- Mermaid / mindmap 还没有进入 Shared Capability Plane
- 没有真实 tool-calling runtime
- 没有 MCP / 开放式 agent 平台
- `structured_json` / `native_tools` 还没有成为真实执行能力
- 远端 telemetry / analytics 还没有启用

当前优先级非常明确：

- 先把 draw.io 做成生产级可靠性闭环
- 再进入 Phase 3

## 8. 开发者常用验证入口

### 8.1 前端单测

```bash
npm run test:unit -- --run tests/unit/ai-capability-service.spec.ts tests/unit/ai.store.spec.ts tests/unit/ai-utils.spec.ts
```

这组测试主要覆盖：

- action helper
- draw.io artifact validation 消费
- draw.io repair / finalize / metadata 传递

### 8.2 Rust 回归

```bash
cd src-tauri
cargo test --lib
```

这组测试当前重点覆盖：

- prompt compile
- action / requestMeta
- draw.io validator
- fixture corpus
- draw.io replay regression
- canonical XML 稳定性

### 8.3 fixture corpus

当前 draw.io fixture 放在：

- `src-tauri/tests/fixtures/ai/drawio/`

当前样本已经覆盖：

- valid basic
- valid request flow
- valid aws / gcp / kubernetes
- invalid empty
- invalid broken structure
- invalid illegal style
- invalid unselected library
- repair success cases
  - structure repair
  - style repair
  - semantic repair

如果你修改了以下任一模块，优先更新 fixture 或回归：

- canonicalizer
- structure/style/semantic validator
- repair message builder
- shape library pack

### 8.4 本地 validation report

当前已经有一层轻量的本地汇总 helper：

- `src/services/aiConversationDiagnostics.ts`
- `src/stores/aiConversation.ts` 中的 `activeValidationReport`

这层不是产品 UI，而是开发态排障入口。它会基于 conversation 的 version 历史汇总：

- `valid / invalid` 数量
- `failureStage` 分布
- `issueReasons` 热点
- `selectedLibraries` 使用情况
- repair 是否由 validator 触发、是否发生过 retry

适合用在三类场景：

- 判断一轮 draw.io 改动有没有把某类错误放大
- 看 repair 成功前，主要卡在 structure/style/semantic 哪一层
- 在进入 Phase 3 前，评估 draw.io 是否真的稳定

### 8.5 draw.io replay regression

当前后端已经有一条更高层的 replay baseline，位置在：

- `src-tauri/src/ai.rs` 的测试模块

这条测试不是只看单次 validator 结果，而是会把下面这条链串起来：

1. 创建 conversation / user message / run
2. 用 fixture 跑一次 invalid draw.io validate
3. 把失败结果 finalize 成 invalid version
4. 创建 repair run
5. 用 repaired fixture 重新 validate
6. finalize 成 repaired version
7. 校验 conversation detail、run validation metadata、version validation summary

这条链的意义是：

- 它更接近真实桌面运行时的 versioning 行为
- 它能避免我们只测 validator，却漏掉 finalize / persistence / detail 查询这段链路
- 它是 Phase 2 退出前最值得继续扩样的一条回归骨架

## 9. 如果你要继续扩展，建议从哪里下手

### 9.1 想提升 draw.io 可靠性

优先做：

- 补 fixture
- 补 golden regression
- 扩 replay baseline
- 用 validation report 看本地结果分布
- 补 pack consistency

不要先做：

- 通用平台化抽象
- 共享 validator framework
- 外部 agent / MCP 扩展

### 9.2 想扩展 Mermaid / mindmap

先问自己一个问题：

这个改动是在补“共享基础设施”，还是在提前做 Phase 3？

如果会把 draw.io 主线拖慢，就不要现在做。

## 10. 配套文档

- 路线和目标态：`docs/AI_CAPABILITY_GOAL.md`
- 产品需求：`docs/PRODUCT_PRD.md`
- 系统设计：`docs/SYSTEM_DESIGN.md`
- 共享架构原则：`docs/SHARED_ARCHITECTURE_PLAYBOOK.md`
