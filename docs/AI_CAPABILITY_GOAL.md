# FlowDesk AI Capability Goal

状态：当前目标态 / 当前阶段说明  
更新时间：2026-04-07  
当前主阶段：`Phase 2 / draw.io Production Hardening`

## 1. 产品定位

FlowDesk 的 AI 目标态不是一个泛化聊天壳，也不是当前阶段就做成开放式 agent 平台。

当前产品姿态固定为：

- 一个 **artifact-first 的桌面图形 Copilot**
- 面向 `Mermaid`、`draw.io`、`mindmap` 三类图形工件
- 先把 `draw.io` 做到生产级闭环，再让另外两类图形共享编排骨架

统一主链路目标为：

`input ingest -> action resolve -> capability resolve -> prompt compile -> generate -> normalize -> validate -> repair -> preview/apply -> finalize/version`

这条链路里最重要的原则是：

- `action` 是一等公民，不再由 `new / modify / mergeMode` 隐式推断
- 模型只负责产出候选工件，不负责充当最终真值源
- 真正的可靠性由本地编排、validator、repair、versioning 控制

## 2. 目标态

### 2.1 统一动作模型

三类图形统一收敛到四个动作：

- `create`
- `update`
- `repair`
- `assist`

其中：

- `create`：从零生成完整工件
- `update`：以当前图为 source of truth 做保留式修改
- `repair`：在保持原始意图前提下修复无效工件
- `assist`：保留为未来能力，本阶段不对用户开放

### 2.2 统一能力模型

最终能力平面应至少冻结以下要素：

- action
- tool
- primary skill
- auxiliary skills
- selected libraries / notation refs
- validator policy
- artifact profile
- runtime profile
- prompt profile version

当前阶段还没有进入 Shared Capability Plane，但 draw.io 路线已经围绕这个目标在收敛接口形状。

### 2.3 各图形能力目标

#### draw.io

- 目标是生产级原生 XML 工件链路
- 必须做到：可生成、可校验、可预览、可修复、可接受、可回退、可回归
- 当前阶段重点建设：canonical XML、结构 / style / semantic validator、repair message、versioned shape libraries

#### Mermaid

- 重点是 `create / update / repair` 的统一动作模型
- 保留现有 diff / accept 工作流
- 后续接入 Shared Capability Plane，但不照搬 draw.io 的 library 模型

#### mindmap

- 重点是 outline artifact pipeline
- 当前优先共享 action、session、version、repair 基础设施
- 后续再做更细的结构 skill 和表达风格能力

## 3. 当前状态

### 3.1 已完成能力快照

以下能力已经落地，不再属于“计划中”：

#### Phase 1 / Action Kernel：已完成

- 统一 `AiAction = create | update | repair | assist`
- `ResolveCapabilityPlanPayload`、`StartAiRunPayload`、三类 generate payload 都可携带 `action`
- `CapabilityPlanSnapshot` 已冻结 `action`
- prompt 编译已经对 `create / update / repair` 产生不同 instruction
- `requestMeta.action` 已稳定记录动作语义
- `repair` 路径不再只依赖 scattered `mergeMode`

#### Phase 2 / draw.io Production Hardening：已完成的 2A 主干

- 后端权威命令 `validate_ai_drawio_artifact` 已落地
- draw.io canonical XML 已下沉后端，并具备稳定输出
- validator 已分为三层：
  - structure
  - style
  - semantic
- repair message builder 已后端化
- draw.io finalize / repair 已统一消费 artifact validation 结果
- `requestMeta` / `validationDetails` 已记录：
  - `validatorFailureStage`
  - `repairTriggeredByValidator`
- shape library hydrate 已补齐：
  - `sourceRevision`
  - `extractedAt`
  - `safeFallbackHints`
  - `coverageMetadata`

#### Phase 2B：本轮已补齐

- draw.io fixture corpus 已固定到 `src-tauri/tests/fixtures/ai/drawio/`
- Rust 回归已改为 fixture 驱动，覆盖 valid / invalid / repair 主样本
- validator outcome summary 已沉淀到 artifact version metadata
- draw.io finalize / repair 已稳定记录：
  - `valid`
  - `failureStage`
  - `issueCount`
  - `issueReasons`
  - `selectedLibraries`
  - `repairTriggeredByValidator`
  - `repairedAfterRetry`
- hydrated shape library pack 已加入一致性校验
- prompt compile / validator / repair message 已统一依赖 hydrate 后的 pack 快照
- README 与 AI 开发者说明文档已完成刷新

#### Phase 2C：当前已启动的退出准备

- repair fixture 已从单一结构修复扩展到：
  - structure
  - style
  - semantic
- valid fixture 已补更完整的多节点 request flow 样本
- draw.io replay regression 已补到后端测试，能串起：
  - invalid validate
  - repair revalidate
  - finalize version
  - conversation detail / run metadata 持久化校验
- 本地 conversation validation report helper 已落地，可直接汇总：
  - valid / invalid 比例
  - failure stage 分布
  - issue reason 热点
  - selected library 使用分布

### 3.2 当前阶段判断

当前仍处于 `Phase 2 / draw.io Production Hardening`，但 2B 这轮主干已经落地。

现在的状态不是“还在讨论方案”，而是：

- draw.io 已具备可重复的 fixture 基线
- validator 输出已经能稳定沉淀到本地 metadata
- pack 治理已经从“约定”收敛到“代码校验”
- 文档已经从未来计划改成当前状态说明

当前下一步不应直接跳到 Shared Capability Plane，而是先做 `Phase 2` 的退出评估和扩样。

### 3.3 下一步里程碑

建议把下一步固定为 `Phase 2C / Exit Readiness`，只做会直接提升 draw.io 可靠性判断力的事情：

1. 继续扩 fixture corpus，增加更多真实业务图、复杂 update、repair 成功/失败样本
2. 在已有 replay baseline 上继续补复杂 update / multi-library / apply 场景
3. 围绕 `validationSummary` 增加本地排障视角，例如离线统计脚本或开发态报告
4. 用真实样本检查当前 pack fallback、semantic issue reason 是否足够稳定
5. 在 draw.io 退出标准稳定通过后，再决定是否启动 Phase 3

## 4. 路线图

### Phase 1: Action Kernel

状态：已完成

完成标准已经满足：

- capability resolve 返回带 `action` 的 snapshot
- `start_ai_run` 与直接生成命令显式接收 `action`
- prompt 编译识别 `create / update / repair`
- repair 路径不再只靠 `mergeMode`
- UI 和旧接口名保持兼容

### Phase 2: draw.io Production Hardening

状态：进行中

#### Phase 2A：已完成

- artifact validator 命令
- canonical XML
- 三层 validator
- repair message builder
- 前后端统一 artifact finalize / repair 链路

#### Phase 2B：已完成

- fixture corpus 固化到 `src-tauri/tests/fixtures/ai/drawio/`
- fixture 驱动回归替代零散样例
- validator outcome summary 沉淀到本地 run/version metadata
- hydrated shape library pack consistency check
- 文档刷新为“目标态 + 当前状态 + 上手说明”

#### Phase 2C：下一里程碑

- 扩充更贴近真实场景的 golden corpus
- 扩充 replay baseline 到复杂 update / apply / restore 路径
- 用 `validationSummary` 支撑本地排障与结果复盘
- 形成是否进入 Phase 3 的样本化判断依据

#### Phase 2 退出标准

满足以下条件后，才进入 Phase 3：

1. draw.io 已具备 fixture 基线与 golden regression
2. canonical XML 输出稳定可重复
3. `create / update / repair` 都统一走后端 artifact validation
4. validator outcome summary 已稳定沉淀到本地 metadata
5. shape library pack 治理一致，validator / prompt / repair message 都只消费 hydrate 后快照

### Phase 3: Shared Capability Plane

状态：未开始

进入条件：

- draw.io Phase 2 退出标准全部满足

目标：

- Mermaid / mindmap 接入同一 capability plan
- 三类图形统一支持 `create / update / repair`
- skill / notation / layout / outline 能力进入共享平面

### Phase 4: Runtime + Evals

状态：未开始

目标：

- 结构化输出与原生 tools 适配器
- prompt regression suite
- validator telemetry
- acceptance / repair success / invalid artifact 指标

说明：

- MCP
- 开放式 agent server
- 外部 tool loop 平台化

以上内容都不属于当前主里程碑。

## 5. 下一步执行策略

接下来继续遵循两个原则：

### 5.1 可靠性优先于抽象纯度

- draw.io 优先做“可回归、可解释、可修复”
- 一切会拖慢可靠性闭环的泛化抽象，本阶段都不做

### 5.2 允许有限优雅化

本阶段允许继续补三种有限抽象：

- fixture loader
- outcome summary builder
- pack consistency checker

但不提前做：

- 通用 validator framework
- 共享 library runtime
- 开放式 agent / MCP 平台抽象

## 6. 文档说明

本文件是当前唯一的 AI 路线目标文档。

相关配套文档：

- 开发者上手与能力说明见 `docs/AI_CAPABILITY_GUIDE.md`
- README 只保留 AI+ 摘要和文档入口，不承担完整路线与实现说明
