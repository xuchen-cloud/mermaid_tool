# FlowDesk System Design

状态：当前基线  
更新时间：2026-04-05  
适用分支：`codex/tauri-migration`

> 延展阅读：
> 如果需要把这里的系统实现进一步抽象成可复用的方法论与工程资产，请继续参考
> [`docs/SHARED_ARCHITECTURE_PLAYBOOK.md`](/Users/xuchen/mermaid_tool/docs/SHARED_ARCHITECTURE_PLAYBOOK.md)。

## 1. 文档目标

这份文档用于描述 FlowDesk 当前已经落地的系统实现，而不是历史迁移方案。

它主要回答 4 个问题：

1. 现在这套桌面应用到底是怎样运行的。
2. 前端、Tauri 命令层、嵌入式编辑器和导出链路分别负责什么。
3. 最近新增的 `draw.io`、`mindmap`、AI、多窗口外部打开能力落在了哪些模块上。
4. 后续继续迭代时，哪些地方是当前系统的正式边界，哪些地方只是历史兼容层。

## 2. 当前结论

FlowDesk 当前已经是一套以 `src/main.ts` 为唯一前端入口的桌面工作台，而不是旧的“单文件渲染器”结构：

- `Tauri 2` 桌面壳
- `Vue 3 + TypeScript + Vite` 前端应用
- `Pinia` 状态管理
- `Vue Router` 路由入口
- `Reka UI` 基础交互组件
- `CodeMirror + Mermaid + draw.io + SimpleMindMap` 混合编辑能力

同时保留了一部分领域复用模块作为共享能力层，例如：

- `src/shared/*`
- `src/ppt/*`
- `src/drawio/*`
- `src/mindmap/*`

这些模块负责共享常量、i18n、Mermaid 文档解析、导出与嵌入式编辑能力，但不再承担应用壳职责。

## 3. 运行时拓扑

```mermaid
flowchart LR
  User["User"] --> Window["Tauri Window"]
  Window --> Vue["Vue App\nmain.ts / App.vue / Router"]
  Vue --> Stores["Pinia Stores"]
  Vue --> Features["Feature Views"]
  Features --> Services["Service Layer"]
  Services --> TauriAPI["desktopApi.ts"]
  TauriAPI --> Commands["commands.rs"]
  TauriAPI --> Ai["ai.rs"]

  Features --> Mermaid["CodeMirror + Mermaid Preview"]
  Features --> Drawio["Embedded draw.io Host"]
  Features --> Mindmap["SimpleMindMap Host"]

  Services --> Legacy["Shared Domain Modules\nsrc/shared/* / src/ppt/* / src/drawio/* / src/mindmap/*"]
  Commands --> Filesystem["Workspace / File System / Clipboard"]
  Ai --> OpenAI["OpenAI-compatible API"]
```

## 4. 前端架构

### 4.1 应用入口

- `src/main.ts`
  创建 Vue 应用，注册 `Pinia` 和 `Router`，加载 `src/styles/app.css`。
- `src/App.vue`
  负责应用启动流程、窗口级事件监听、恢复工作区状态、处理外部文件打开请求。
- `src/router/index.ts`
  当前路由分为两个主入口：
  - `/welcome`
  - `/app`

这意味着“欢迎页”和“主工作台”已经是显式路由，而不是旧版 DOM 切面切换。

### 4.2 主工作台结构

当前主工作台由 [`src/features/workbench/AppWorkbenchView.vue`](/Users/xuchen/mermaid_tool/src/features/workbench/AppWorkbenchView.vue) 组织，固定骨架为：

- Workspace Sidebar
- Workbench Header
- Editor Pane
- Preview Pane
- Status Bar

其中：

- Mermaid 文件显示编辑器 + 预览双栏
- `draw.io` 文件显示嵌入式画布编辑
- `mindmap` 文件显示嵌入式脑图编辑
- 临时文件模式下可隐藏 Workspace Sidebar

### 4.3 分层规则

当前前端可以稳定划分为 5 层：

1. `src/ui/components`
   基础设计系统组件。
2. `src/features/*`
   面向具体业务场景的页面与面板。
3. `src/stores/*`
   会话状态、工作区状态、文档状态、预览状态、AI 状态。
4. `src/services/*`
   对 Tauri、Mermaid 渲染、导出、存储、i18n 的轻服务封装。
5. `src/shared/*` 与其他领域模块
   继续承接共享常量、i18n、Mermaid 文档解析、PPT 导出等非 UI 职责。

后续新增功能时，优先把“页面状态”放进 `stores`，“跨组件能力”放进 `services`，不要再回到单大文件控制器模式。

## 5. 状态模型

### 5.1 核心 Store

当前 Pinia store 职责已经比较清晰：

- `app`
  全局状态、Mermaid 配置、Mindmap 主题、状态栏消息。
- `workspace`
  工作区树、排序、展开态、tab、拖拽、创建/重命名/移动/删除。
- `document`
  当前打开文档、自动保存、文件切换、不同文档类型的统一快照。
- `editor`
  编辑器字号、选区、外部编辑器 host 注册。
- `preview`
  Mermaid SVG、缩放、fit、源码映射、高亮、前后对比预览。
- `ai`
  Mermaid / draw.io / mindmap 三套 AI 会话和设置。
- `ui`
  侧栏宽度、编辑区宽度、语言、设置面板开关。
- `windowSession`
  窗口模式、最近工作区、外部文件打开、窗口标题同步。

### 5.2 文档类型

当前系统支持三种正式文档类型：

- `.mmd` -> `mermaid-file`
- `.drawio` -> `drawio-file`
- `.mindmap` -> `mindmap-file`

对应逻辑统一收敛在：

- [`src/workspace-file-types.js`](/Users/xuchen/mermaid_tool/src/workspace-file-types.js)
- [`src/types/workbench.ts`](/Users/xuchen/mermaid_tool/src/types/workbench.ts)

这是当前文档模型的单一事实来源。

### 5.3 窗口模式

当前窗口存在两种运行模式：

- `workspace`
  正常工作区模式，记忆最近工作区、打开 tab、选中文件。
- `temporary-file`
  外部临时文件模式，不把当前窗口当成完整工作区。

这是近期变更里很关键的一点，因为它直接影响：

- 工作区恢复逻辑
- 外部文件打开体验
- 窗口标题同步
- 最近工作区记录策略

## 6. 桌面命令层

### 6.1 Tauri 职责分工

当前 Tauri 后端分为两块：

- [`src-tauri/src/commands.rs`](/Users/xuchen/mermaid_tool/src-tauri/src/commands.rs)
  工作区、文件系统、对话框、剪贴板、文件复制、二进制保存。
- [`src-tauri/src/ai.rs`](/Users/xuchen/mermaid_tool/src-tauri/src/ai.rs)
  AI 设置持久化、Token 加密保存、请求转发、流式返回、连通性测试。

前端通过 [`src/services/desktopApi.ts`](/Users/xuchen/mermaid_tool/src/services/desktopApi.ts) 统一调用这些命令。

### 6.2 当前命令层覆盖范围

当前命令层已经覆盖：

- 选择并打开工作区
- 读取工作区树
- 新建 / 重命名 / 移动 / 删除工作区条目
- 读取 / 写入文本文件
- 保存文本 / 二进制文件
- 复制图片到系统剪贴板
- 外部文件复制进工作区
- AI 设置加载与保存
- Mermaid / draw.io / mindmap 三类 AI 生成与流式返回

### 6.3 工作区扫描规则

工作区树不只是“列出所有文件”，而是带过滤规则的受控扫描。

当前会跳过的大目录包括：

- `node_modules`
- `vendor`
- `dist`
- `dist-tauri`
- `target`
- `build`
- `out`
- `coverage`

这对当前仓库非常重要，因为 `vendor/drawio` 体积很大，不适合直接暴露在工作区树扫描里。

## 7. 外部文件打开与多窗口路由

这是近期变化里最需要文档化的新能力之一。

### 7.1 入口

[`src-tauri/src/lib.rs`](/Users/xuchen/mermaid_tool/src-tauri/src/lib.rs) 负责：

- 单实例接管
- 文件关联打开
- 外部路径归一化
- 把外部打开请求路由到已有窗口或新窗口

### 7.2 路由策略

当前策略是：

1. 如果某个窗口已经打开目标文件，直接聚焦该窗口并发出打开请求事件。
2. 如果某个窗口已绑定目标文件所在工作区，优先复用该窗口。
3. 否则创建新的外部窗口，或在主窗口首次启动时把请求注入主窗口。

前端再通过：

- `workspace-file-open-request` 事件
- `windowSession` store
- `ExternalOpenDialog`

决定把文件：

- 临时打开
- 作为新工作区打开
- 复制进已有工作区

## 8. 编辑与预览子系统

### 8.1 Mermaid

Mermaid 模式下的主链路为：

- `CodeMirrorEditor.vue` 编辑源码
- `document` store 维护源文本与自动保存
- `preview` store 调用 `mermaidRenderer.ts` 输出 SVG
- `previewSourceMap.ts` 建立图形元素到源码行的映射

AI 修改 Mermaid 时，预览层还能进入“前后对比”模式，而不是只显示单态结果。

### 8.2 draw.io

`draw.io` 文件通过嵌入式 host 打开：

- 宿主逻辑在 `src/drawio/drawio-host.js`
- 画布界面挂在 `DrawioEditorSurface.vue`
- AI 修改时先预览应用，再决定 `Apply` / `Cancel`

### 8.3 Mindmap

Mindmap 是最近新增的重要一层：

- 文件扩展名：`.mindmap`
- 画布引擎：`simple-mind-map`
- 宿主逻辑：`src/mindmap/simple-mind-map-host.js`
- 编辑界面：`MindmapEditorSurface.vue`
- 设置项支持独立的 mindmap 主题 preset
- AI 支持新建与修改 mindmap

当前 `.mindmap` 文件内部存储为 JSON 文档，而 AI 输入输出更偏向 Markdown outline，中间再做结构转换。

## 9. AI 体系

### 9.1 统一原则

AI 请求不从前端直接访问第三方模型服务，而是统一经由 Tauri 命令层发出。

这样做的原因是：

- 避免前端直接暴露 Token
- 让 Token 能保存在本地配置目录并加密落盘
- 支持统一的流式事件返回

### 9.2 三条 AI 产品线

当前 AI 不再只服务 Mermaid，而是 3 条并行产品线：

- Mermaid AI
- Draw.io AI
- Mindmap AI

它们共享设置模型，但各自有独立的：

- prompt family
- session state
- repair / preview / apply 逻辑

### 9.3 流式机制

Rust 侧通过 `ai://generate-chunk` 事件持续推送 token/chunk；
前端 `ai` store 监听该事件并把内容写回当前会话与界面。

## 10. 导出架构

### 10.1 Mermaid 导出

Mermaid 文件当前支持：

- `SVG`
- `PNG`
- `JPG`
- `PPTX`
- `draw.io`
- `mindmap`

导出职责分工如下：

- 栅格图导出：前端把 SVG 栅格化，再交给 Tauri 保存
- `PPTX` 导出：前端复用 `src/ppt/*` 生成字节，再交给 Tauri 保存
- 导出 `draw.io`：前端转换 Mermaid -> draw.io XML
- 导出 `mindmap`：前端转换 Mermaid mindmap -> `.mindmap` 文档

### 10.2 按需加载

为了控制首屏负载，当前 `vite.config.ts` 已对以下大模块做分包：

- `pptx`
- `drawio`
- `mindmap`
- `ai`

这意味着系统设计上已经接受“主工作台轻启动，大能力懒加载”的策略。

## 11. 持久化策略

### 11.1 浏览器侧本地状态

以下状态保存在 `localStorage`：

- 工作区根路径
- 最近文件
- 最近工作区
- 排序方式
- 侧栏宽度 / 折叠状态
- 编辑器字号
- 编辑区宽度
- Mermaid 主题 / 配置
- 剪贴板格式
- UI 语言
- Mindmap 主题 preset

相关实现集中在 [`src/services/storage.ts`](/Users/xuchen/mermaid_tool/src/services/storage.ts)。

### 11.2 桌面配置

AI 设置保存在 Tauri 应用配置目录下：

- `ai-settings.json`
- `ai-token.bin`

其中 token 会加密保存，不明文落盘。

### 11.3 工作区文件

真实业务文档仍以本地文件为准：

- `.mmd`
- `.drawio`
- `.mindmap`

应用状态只是这些本地文件的会话视图，不是额外的数据库系统。

## 12. 当前遗留与约束

### 12.1 仍存在的历史层

历史兼容入口已经清理完成；后续系统级改动不应再引入额外前端入口、平行桌面 API 包装层或根级全局样式文件。

### 12.2 当前正式入口

后续做系统级改动时，应优先以以下入口为准：

- 前端应用入口：`src/main.ts`
- 路由总入口：`src/App.vue`
- 主工作台：`src/features/workbench/AppWorkbenchView.vue`
- 桌面调用入口：`src/services/desktopApi.ts`
- 后端命令入口：`src-tauri/src/lib.rs`

## 13. 结论

截至 2026-04-05，FlowDesk 的当前系统应被理解为：

一套以 `Tauri + Vue + Pinia` 为骨架、同时承载 `Mermaid / draw.io / mindmap` 三类图形工作流的本地桌面工作台；  
共享能力统一收敛到 `src/shared/*` 与领域模块中，旧的单文件渲染器壳结构已经退出当前系统设计。
