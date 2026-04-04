# Mindmap 技术选型

## 结论

在当前需求下，**不建议把 Mermaid 原生 `mindmap` 作为底层编辑引擎**。

这次我们要做的不是“给 Mermaid 增加一个思维导图语法”，而是：

- 一个独立的、所见即所得的 mindmap 模块
- 体验目标接近 XMind / MindX 一类产品
- 快捷键操作要非常强
- 后续要接入 AI
- 要支持图片复制到剪贴板
- 要支持 Markdown 导出
- 要支持 Mermaid 一键导入

基于这些目标，**主推荐方案是 `SimpleMindMap`，但要按“可内嵌核心 + 选择性二开/自维护”来接入**。

如果我们更看重开源核心的可维护性和更现代的代码结构，而愿意自己补更多产品能力，那么**第二推荐是 `Mind Elixir`**。

## 为什么结论变了

如果产品仍然只是 Mermaid 工具，那么 Mermaid 原生 `mindmap` 是最轻的方案。

但在新的目标下，Mermaid mindmap 有两个根本问题：

1. 它的核心交互模型仍然是“写 DSL 再渲染”，不是 WYSIWYG 编辑。
2. 它的优势在 AI 生成友好，不在人工创建和高频编辑体验。

所以 Mermaid 在这个模块里更适合做：

- 导入来源
- 导出目标
- AI 中间表示

而不适合做底层交互引擎。

## 评估标准

这次选型主要按下面几项看：

1. WYSIWYG 编辑体验是否足够成熟
2. 快捷键体系是否强、是否可定制
3. 节点拖拽、折叠、重组、导航是否流畅
4. Markdown 导入导出是否现成
5. 图片导出能力是否现成，是否容易扩展到剪贴板复制
6. 是否适合做 AI 集成
7. 是否容易嵌入我们现在的 Tauri + Web 前端架构
8. 开源核心的维护状态和可控性

## 候选方案

### 方案 A：SimpleMindMap

仓库：

- https://github.com/wanglin2/mind-map
- 文档：https://wanglin2.github.io/mind-map-docs/

截至 **2026-04-03** 我确认到的信息：

- GitHub 仓库约 `12k stars`
- 最新 release 是 **2026-03-19**
- README 明确写了开源部分包含一个 JS 思维导图库和一个 Web 版本
- README 同时明确写了：**库、Web 目前已进入低维护状态**
- README 还写了客户端和插件代码不开源，但“正在积极开发维护中”

对我们最重要的优点：

- 功能面最接近成熟思维导图产品
- 支持多种结构类型，不只是最基础的左右树
- 支持导入 `Markdown`
- 支持导出 `Markdown`
- 支持导出 `PNG`、`SVG`、`PDF`，也支持导出 `Mermaid`
- 有键盘导航插件，支持用方向键做节点导航
- README 明确提到客户端层支持自定义快捷键、右键菜单、AI 配置
- 框架无关，适合嵌入现有桌面应用

适配我们需求的判断：

- **WYSIWYG 能力**：强
- **快捷键潜力**：强
- **Markdown 能力**：强
- **图片复制/导出**：强
- **AI 接入**：中强，外围接入容易
- **做出 XMind 风格产品的起点**：当前候选里最强

主要风险：

1. 开源库/Web 已被作者标注为“低维护状态”，这意味着我们不能把未来演进完全押在上游。
2. 很多非常产品化的能力现在更像是作者闭源客户端持续在推进，而不是 OSS 核心在持续演进。
3. 如果接它，最好预期成“引入并逐步自维护的内嵌核心”，而不是“纯依赖上游持续升级”。

### 方案 B：Mind Elixir

仓库：

- https://github.com/SSShooter/mind-elixir-core
- 文档：https://docs.mind-elixir.com/

截至 **2026-04-03** 我确认到的信息：

- GitHub 仓库约 `3k stars`
- 最新 release 是 **2026-03-29**
- 官方定位是 `framework-agnostic mind map core`
- README 和文档里明确强调：
  - shortcuts
  - event handling
  - operation guards
  - markdown support
  - image export
  - pluginable / extensible

对我们最重要的优点：

- 代码形态更像现代可嵌入核心，而不是“半成品整站”
- 活跃度和维护状态更健康
- Shortcut、事件、操作拦截这些点非常适合我们做极致交互
- 图片导出链路明确，复制到剪贴板很好补
- 很适合作为 AI action 的宿主，因为事件边界清晰

不足：

1. 它的“markdown support”更偏节点内容渲染支持，不等于完整的 Markdown 文档导入导出工作流成熟度和 SimpleMindMap 同级。
2. 文档里旧的 `mind.exportSvg()` 已被标成 deprecated，说明导出 API 也在演进中，接入时要用当前推荐方式。
3. 如果目标是尽快接近 XMind 一类的“全功能产品体验”，它的开箱即用能力不如 SimpleMindMap 丰富。

适配我们需求的判断：

- **WYSIWYG 能力**：强
- **快捷键潜力**：强
- **Markdown 能力**：中
- **图片复制/导出**：强
- **AI 接入**：强
- **做出极致交互产品的工程底座**：很强

### 方案 C：jsMind

仓库：

- https://github.com/hizzgdev/jsmind
- 文档：https://hizzgdev.github.io/jsmind/

截至 **2026-04-03** 我确认到的信息：

- GitHub 仓库约 `3.8k stars`
- 最新 release 是 **2025-12-15**
- 官方定位更偏经典的 canvas/svg 思维导图库

优点：

- 老牌、稳定、概念简单
- 基础 mindmap 能力齐

不足：

- 现代产品体验上限偏低
- 对“极致快捷键 + 高度产品化编辑体验”的支撑不如前两者
- Markdown / AI / 导出这几条链路需要我们自己补更多

结论：

- 不建议作为主选

### 方案 D：Mermaid 原生 `mindmap`

资料：

- https://mermaid.js.org/syntax/mindmap.html
- https://mermaid.js.org/config/tidy-tree.html

优点：

- Mermaid 文本非常适合 AI 生成
- 和现有 `.mmd` 工作流非常兼容

不足：

- 核心不是 WYSIWYG
- 不是为重交互编辑设计的
- 快捷键、拖拽、节点重组等都不是它的强项

结论：

- **不适合作为主编辑引擎**
- **适合作为导入导出格式**

## 对比结论

| 方案 | 交互体验上限 | 快捷键体系 | Markdown | 图片导出 | AI 集成 | 上游维护状态 | 适合作为底层 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| SimpleMindMap | 很高 | 很高 | 很强 | 很强 | 中强 | 中，有低维护风险 | **是，第一推荐** |
| Mind Elixir | 很高 | 很高 | 中 | 强 | 很强 | 强 | **是，第二推荐** |
| jsMind | 中 | 中 | 弱 | 中 | 中 | 中 | 否 |
| Mermaid mindmap | 低 | 低 | 不适用 | 依赖 Mermaid | 强 | 强 | 否 |

## 最终推荐

### 第一推荐：SimpleMindMap

如果我们的首要目标真的是：

- 做出最接近 XMind / MindX 的体验
- 尽快拥有“全功能 mindmap 模块”的基础盘
- 减少从 0 自己造节点交互、结构切换、导出能力的成本

那么 `SimpleMindMap` 是当前最合适的底层。

但接入方式要这样定：

**不是“直接依赖上游用到底”，而是“把它当作可嵌入核心，必要时 fork / vendor，自主掌控关键交互层”。**

这是因为它的产品完成度最符合我们目标，但上游 OSS 维护状态本身是一个现实风险。

### 第二推荐：Mind Elixir

如果我们更偏向：

- 一个更现代、更干净、可控的 core
- 更适合深度定制极致交互
- 可以接受自己补更多产品功能

那么 `Mind Elixir` 是更稳健的工程型选择。

我的判断是：

- **更像产品选型**：选 `SimpleMindMap`
- **更像平台/内核选型**：选 `Mind Elixir`

## 面向我们当前产品的建议架构

无论最终选 `SimpleMindMap` 还是 `Mind Elixir`，都建议把架构拆成三层：

### 1. Mindmap Core

职责：

- 节点树模型
- 布局
- 渲染
- 拖拽/折叠/编辑/导航
- 快捷键基础能力

这里放底层库。

### 2. Product Shell

职责：

- 顶部工具栏
- 右键菜单
- 多文档/工作区
- 快捷键映射中心
- 图片复制到剪贴板
- 导入导出入口
- AI 按钮、AI 状态、AI 结果应用

这层必须我们自己掌控，不要深绑上游 demo UI。

### 3. Format Adapters

职责：

- `mindmap tree <-> Markdown`
- `mindmap tree <-> Mermaid mindmap`
- `mindmap tree -> PNG/SVG`
- `mindmap tree -> Clipboard`

这样我们就能把 Mermaid 放在“AI 友好的文本协议层”，而不是把 Mermaid 当编辑器本体。

## 对 AI 接入的建议

你提到后续要像 Mermaid 和 Draw.io 一样接 AI，这里建议不要让 AI 直接操作底层库内部结构，而是定义自己的统一中间模型。

建议思路：

1. 内部维护一份标准 tree schema
2. AI 可以输出：
   - mindmap tree JSON
   - Markdown 大纲
   - Mermaid mindmap
3. 前端统一把这些结果转换成内部 tree schema，再驱动 mindmap core 更新

这样有几个好处：

- 换底层库时 AI 层不用重做
- Mermaid import/export 会更自然
- 后续也能做“AI 根据当前 mindmap 增量修改”

## 对“复制到剪贴板”的判断

这条不是选型阻塞项。

因为不管是 `SimpleMindMap` 还是 `Mind Elixir`，只要能导出 `PNG`/`SVG` 或拿到渲染 DOM，我们都能在产品层实现：

- 导出 blob
- 写入系统剪贴板

所以这项能力不需要决定选哪个库，两个主候选都能做。

## 对“Markdown 导出”的判断

这条是区分度很大的点：

- `SimpleMindMap` 对这条支持更现成
- `Mind Elixir` 可以做，但需要我们自己补得更多

如果 Markdown 是刚需，而且希望尽快上线，这会明显推高 `SimpleMindMap` 的优先级。

## 对“Mermaid 一键导入”的判断

这条难度不高。

因为 Mermaid 的 mindmap 本质也是树状层级结构，只要做一个 parser / converter，就可以转成内部 tree schema。

所以它不构成选型分歧，两个方案都能承接。

## 建议决策

如果要我给一个明确建议：

### 推荐决策

**选 `SimpleMindMap` 作为底层接入。**

同时明确三条工程策略：

1. 不深绑它自带的整套 Web 产品 UI，只用 core 和必要能力。
2. 从接入第一天起就按“可 fork、自维护”的方式组织代码。
3. Mermaid 在 mindmap 模块里只做导入导出和 AI 协议，不做主编辑引擎。

### 兜底判断

如果团队更担心上游可维护性，而不是功能完成度，那么就切到：

**选 `Mind Elixir`，然后自己补 Markdown 导出、快捷键体系和更完整的产品外壳。**

## 下一步建议

下一步我建议直接做一份实施方案，而不是继续停留在库比较层：

1. 确定主选是 `SimpleMindMap` 还是 `Mind Elixir`
2. 画出 mindmap 模块接入架构
3. 拆 MVP：
   - 基础 WYSIWYG 编辑
   - 快捷键体系
   - 图片复制
   - Markdown 导出
   - Mermaid 导入
   - AI 生成/修改
4. 列出哪些能力用上游现成，哪些必须我们自己做

## 参考资料

- SimpleMindMap GitHub: https://github.com/wanglin2/mind-map
- SimpleMindMap Docs: https://wanglin2.github.io/mind-map-docs/
- SimpleMindMap KeyboardNavigation: https://wanglin2.github.io/mind-map-docs/en/plugins/keyboardNavigation.html
- Mind Elixir GitHub: https://github.com/SSShooter/mind-elixir-core
- Mind Elixir Docs: https://docs.mind-elixir.com/
- Mind Elixir Image Export: https://docs.mind-elixir.com/docs/guides/image-export
- jsMind GitHub: https://github.com/hizzgdev/jsmind
- jsMind Docs: https://hizzgdev.github.io/jsmind/
- Mermaid Mindmap: https://mermaid.js.org/syntax/mindmap.html
