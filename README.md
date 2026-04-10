# FlowDesk
<img width="1400" height="900" alt="Snipaste_2026-03-22_23-58-51" src="https://github.com/user-attachments/assets/b06b8b1e-71e6-44c5-9e7c-4a502422b0db" />

中文 | [English](#english)

## 中文

`FlowDesk` 是一个基于 `Tauri` 的桌面 Mermaid / draw.io 图形工具。
它提供 Mermaid 实时渲染、`.mmd` 与 `.drawio` 工作目录管理、原生 draw.io 嵌入编辑、图片导出、`Mermaid -> draw.io` 转换导出，以及可编辑 `PPTX` 导出的能力，适合日常绘制流程图、时序图和内部方案图。

### 当前功能

- 实时编辑 Mermaid 代码并即时渲染预览
- 支持工作目录（Workspace）模式管理 `.mmd` 与 `.drawio` 文件
- 左侧项目树支持：
  - 新建 Mermaid `.mmd` 文件
  - 新建 draw.io `.drawio` 文件
  - 新建文件夹
  - 文件/文件夹重命名
  - 删除时移动到工作目录下隐藏的 `.Archive` 文件夹
- 切换文件时自动保存当前修改
- Mermaid 编辑区支持语法高亮
- Mermaid 编辑区支持：
  - `Tab` / `Shift + Tab` 单行与多行缩进
  - 点击预览中的 `flowchart` / `sequenceDiagram` / `pie` / `journey` / `classDiagram` / `erDiagram` / `stateDiagram` 元素后，在编辑器中高亮对应源码行
- 编辑区支持快捷键调整字号：
  - `Ctrl/Cmd +`
  - `Ctrl/Cmd -`
  - `Ctrl/Cmd 0`
- 工作区支持排序：
  - `Name`
  - `Updated`
  - `Created`
- 打开 `.drawio` 文件时：
  - 中间区域切换为嵌入式 `draw.io` 编辑器
  - 当前画布改动自动保存为原生 XML
  - 文件重命名时保留 `.drawio` 后缀
- 预览区支持：
  - Mermaid 实时渲染
  - 缩放
  - 鼠标悬浮时 `Cmd/Ctrl + 滚轮` 缩放
  - 鼠标悬浮时按住空格键抓手平移
  - 自适应铺满当前预览区域
  - 复制图片到剪贴板
  - 导出 `SVG`、`PNG`、`JPG`
  - 导出 `PPTX`
  - 导出原生 `draw.io`
- 支持 Mermaid 官方主题与自定义 Mermaid config JSON
- 支持 `AI+`：
  - 在设置中开启或关闭
  - 配置 OpenAI-compatible 的 `API Base URL`、`Model`、`Token`
  - 为 Mermaid 与 Draw.io 分别配置 Prompt 模板
  - Mermaid / Draw.io 都支持 `Default` / `Custom` Prompt 模板切换
  - 在编辑区通过自然语言生成 Mermaid
  - 空编辑器时显示 `AI 新建`，有内容时显示 `AI 修改`
  - 生成结果直接进入主编辑器，不再弹出独立结果窗口
  - 支持流式输出，AI 返回内容时会持续写入编辑器
  - Mermaid 校验失败时会先尝试一次自动修复，再进入确认流程
  - 支持基于当前图做 diff/merge 更新，并在同一编辑器中展示统一 diff 装饰
  - 支持 `Adjust` / `Accept` / `Discard` 工作流
  - 打开 `.drawio` 文件时支持 `Draw.io AI+`：
    - 通过自然语言生成原生 `draw.io XML`
    - 基于当前 `draw.io` 图做修改
    - 先在当前画布预览结果，再通过 `Apply` / `Cancel` 决定保留或恢复
    - 本地校验失败时会尝试一次自动修复
  - Skills / Skill Packages：
    - 内置 `drawio-core`、`drawio-sequence`、`drawio-flowchart` 等标准 skill packages
    - 统一采用 `SKILL.md + skill.json` 结构
    - 通过 capability plan 按需激活，不再依赖集中式 `skill-manifests.json`
- 设置项支持：
  - 界面语言切换（中文 / English）
  - 主题切换
  - 自定义 Mermaid JSON 配置
  - 默认剪贴板图片格式（`PNG` / `JPG`）
  - `AI+` 开关与 API 配置
  - Mermaid / Draw.io Prompt 模板配置
- Mermaid 渲染引擎与 `PPTX` 导出依赖按需懒加载，减少初始加载开销

### 当前支持的文件类型

- `.mmd`：Mermaid 源码文件，支持预览、图片导出、`PPTX` 导出、Mermaid `AI+`，以及导出为 `.drawio`
- `.drawio`：原生 draw.io XML 文件，支持嵌入编辑、自动保存与 `Draw.io AI+`

### 当前支持的图类型

预览渲染：
- Mermaid 官方支持的图类型，按当前 Mermaid 版本能力为准

`PPTX` 导出：
- `flowchart` / `graph`
- `sequenceDiagram`
- `pie`
- `journey`
- `classDiagram`
- `erDiagram`
- `stateDiagram` / `stateDiagram-v2`

说明：
- `PPTX` 导出目前是“可编辑 MVP”能力，重点是可编辑而不是像素级完全一致
- `flowchart` 的完成度目前高于 `sequenceDiagram`
- `pie` / `journey` / `classDiagram` / `erDiagram` / `stateDiagram` 当前优先覆盖常见语法
- `stateDiagram` 当前优先覆盖常见状态、起止状态、`choice` / `fork` / `join`、基础 `note` 和基础分组语法

### 界面说明

#### 1. Top Bar

- `Projects`：选择本地工作目录
- 右上角 `Settings`：打开设置窗口

#### 2. Workspace

- 用于浏览当前工作目录中的图形文件
- 展示文件夹、`.mmd` 与 `.drawio` 文件
- 支持按名称、更新时间、创建时间排序
- 支持右键菜单：
  - `New Mermaid file`
  - `New draw.io file`
  - `New folder`
  - `Rename`
  - `Delete`

#### 3. Editor

- 打开 Mermaid 文件时，中间区域用于编辑 Mermaid 源码
- 顶部可修改当前文件名（仅修改前缀，后缀会保留为 `.mmd` 或 `.drawio`）
- Mermaid 文件内容会自动保存
- Mermaid 编辑支持多行 `Tab` / `Shift + Tab` 缩进
- Mermaid 预览点击可联动高亮对应源码行
- Mermaid `AI+` 会以内联浮层方式出现在编辑器顶部
- Mermaid AI 生成时，草稿会直接流式写入当前编辑器
- Mermaid AI 修改时，新增与删除会在同一个编辑器中以 unified diff 风格展示
- 打开 `.drawio` 文件时，中间区域会切换为嵌入式 `draw.io` 编辑器
- `Draw.io AI+` 会通过独立弹窗在当前画布上生成或修改原生 XML，并支持预览后确认

#### 4. Diagram Preview

- 右侧区域只在 Mermaid 文件模式下展示当前 Mermaid 图
- 支持 `Cmd/Ctrl + 滚轮` 缩放和空格拖动画布查看细节
- 支持导出和复制图片
- 打开 `.drawio` 文件时，右侧预览与 Mermaid 导出按钮会隐藏，画布编辑改在中间区域完成

### 设置说明

点击右上角 `Settings` 后可以配置：

#### Language

- `中文`
- `English`

#### Theme

- `Official`：选择 Mermaid 官方主题
  - `default`
  - `neutral`
  - `dark`
  - `forest`
  - `base`
- `Custom`：粘贴和编辑 Mermaid config JSON

#### Clipboard

- 设置默认复制图片格式：
  - `PNG`
  - `JPG`

#### AI+

- 开启或关闭 `AI+`
- 配置：
  - `API Base URL`
  - `Model`
  - `API Token`
  - Prompt 家族：`Mermaid` / `Draw.io`
  - 每个家族都支持 `Default` / `Custom` 模板模式
  - `System Prompt Template`
  - `User Prompt Template`
  - `Draw.io System Prompt Template`
  - `Draw.io User Prompt Template`
- 未启用 `AI+` 时，设置中只显示启用开关；启用后才展开其余配置
- 支持在保存前测试 API 是否可连通，可直接使用当前输入的 token
- Prompt 模板可在设置中直接修改；用户模板支持 `{{prompt}}`、`{{mode_instruction}}`、`{{current_diagram_section}}`、`{{repair_section}}`
- 已保存的 token 会以本地加密二进制文件写入配置目录，不会明文落盘；设置中会以密码掩码态显示，而不是明文回填
- Mermaid `AI+` 内联编辑器支持：
  - 从自然语言生成整张 Mermaid 图
  - 基于当前编辑器中的 Mermaid 做合并更新
  - 流式把生成结果直接写入主编辑器
  - 首轮本地校验失败后自动尝试一次修复
  - 生成结束后通过 `Adjust`、`Accept`、`Discard` 决定是否保留结果
  - 先做本地校验；即使校验失败，仍然允许继续手改、接受或放弃
- `Draw.io AI+` 支持：
  - 从自然语言生成原生 `draw.io XML`
  - 基于当前 `draw.io` 图做修改
  - 先把结果预览应用到当前画布，再通过 `Apply` / `Cancel` 确认保留或回退
  - 首轮本地校验失败后自动尝试一次修复
- Skill Packages：
  - 采用 `SKILL.md + skill.json` 的标准 package 结构
  - 内置 draw.io skill packages 会按 capability plan 按需加载
  - sequence、flowchart、architecture、BPMN 等图种不再共用一份大 prompt
- AI 文档：
  - Skills 规范见 [`docs/SKILLS_SPEC.md`](docs/SKILLS_SPEC.md)
  - Skills 使用说明见 [`docs/SKILLS_USAGE.md`](docs/SKILLS_USAGE.md)
  - 路线与目标态见 [`docs/AI_CAPABILITY_GOAL.md`](docs/AI_CAPABILITY_GOAL.md)
  - 开发者上手说明见 [`docs/AI_CAPABILITY_GUIDE.md`](docs/AI_CAPABILITY_GUIDE.md)

说明：
- `AI+` 当前只在 `Tauri` 运行时可用
- 请求走桌面端命令，不从前端直接发起网络请求

### 文件与保存机制

- 新建文件时会自动创建 `.mmd` 或 `.drawio`
- Mermaid 编辑器内容修改后会自动保存
- `draw.io` 画布修改后会自动保存当前 XML
- 切换文件时会自动保存当前文件
- 文件重命名时会保留 `.mmd` / `.drawio` 后缀
- 删除文件/文件夹不会直接永久删除，而是移动到工作目录下隐藏的 `.Archive` 目录

### 导出说明

当前 Mermaid 文件支持导出：

- `SVG`
- `PNG`
- `JPG`
- `PPTX`
- `draw.io`

说明：
- 导出 `draw.io` 时，会把当前 Mermaid 转成原生 `.drawio` XML
- 如果当前文件位于工作区内，导出 `draw.io` 时会优先在当前目录创建同名 `.drawio` 文件并自动打开
- 导出时默认文件名前缀会跟随当前文件名
- `.drawio` 文件通过嵌入编辑器直接保存，不走 Mermaid 导出菜单

### Windows 使用说明

本项目当前默认以 `Tauri` 运行；如果你需要 Windows 支持，建议优先验证 `Tauri` 构建链路。
如果你想在 Windows 电脑上使用，当前最直接的方式是源码运行：

```bash
npm install
npm start
```

前提：
- 已安装 Node.js
- Windows 环境可以正常安装依赖

说明：
- 当前仓库还没有正式发布的 Windows 安装包
- 如果后续需要双击安装版，需要额外补 Windows 打包配置

### 本地启动

```bash
npm install
npm start
```

### 测试

当前可执行的核心测试包括：

```bash
npm run test:ai-utils
npm run test:flowchart-parse
npm run test:sequence-parse
npm run test:pie-parse
npm run test:journey-parse
npm run test:class-parse
npm run test:er-parse
npm run test:state-parse
npm run test:workspace-file-types
npm run test:pptx-bytes
```

其中：

- `test:ai-utils` 用于校验 AI 请求载荷、Prompt 设置校验、Mermaid / draw.io 清洗与 diff 工具链
- `test:* -parse` 用于校验 Mermaid 源码解析与基础布局模型
- `test:workspace-file-types` 用于校验 `.mmd` / `.drawio` 文件类型解析与 draw.io 编辑器 URL 构造
- `test:pptx-bytes` 用于校验各已支持图类型的 `PPTX` 字节导出链路

另外，当前内置了 `flowchart PPTX` 回归样例，可执行：

```bash
npm run regression:flowchart
```

该命令会：

- 解析 `samples/flowchart` 中的 Mermaid 样例
- 运行 flowchart 布局
- 导出对应的 `.pptx`
- 生成回归摘要到 `artifacts/flowchart-regression`

### 当前限制

- `PPTX` 导出仍在持续打磨中，不保证与 SVG 预览完全一致
- `sequenceDiagram` 的 `PPTX` 保真度目前低于 `flowchart`
- `stateDiagram` 当前仍以常见语法优先，复杂嵌套和更深层复合状态语义还在后续评估中
- 当前更适合作为本地工具和内部生产工具使用

---

## English

`FlowDesk` is a Tauri-based desktop Mermaid / draw.io diagram tool.
It combines Mermaid live preview, `.mmd` and `.drawio` workspace management, embedded draw.io editing, image export, `Mermaid -> draw.io` conversion export, and editable `PPTX` export for day-to-day diagram work.

### Current Features

- Edit Mermaid code with realtime preview
- Manage `.mmd` and `.drawio` files inside a local workspace
- Workspace tree supports:
  - Create new Mermaid `.mmd` files
  - Create new draw.io `.drawio` files
  - Create folders
  - Rename files/folders
  - Move deleted items into a hidden `.Archive` folder under the workspace
- Auto-save when editing or switching files
- Mermaid syntax highlighting in the editor
- Mermaid editing supports:
  - single-line and multi-line indentation with `Tab` / `Shift + Tab`
  - clicking `flowchart` / `sequenceDiagram` / `pie` / `journey` / `classDiagram` / `erDiagram` / `stateDiagram` elements in Preview to highlight source lines in Editor
- Editor font size shortcuts:
  - `Ctrl/Cmd +`
  - `Ctrl/Cmd -`
  - `Ctrl/Cmd 0`
- Workspace sorting:
  - `Name`
  - `Updated`
  - `Created`
- Opening a `.drawio` file switches the center pane into an embedded `draw.io` editor:
  - canvas changes auto-save as native XML
  - rename keeps the `.drawio` suffix
- Preview supports:
  - live Mermaid rendering
  - zoom
  - `Cmd/Ctrl + wheel` zoom while hovering
  - hand-pan with Space while hovering
  - fit-to-frame in the current preview pane
  - copy image to clipboard
  - export `SVG`, `PNG`, `JPG`
  - export `PPTX`
  - export native `draw.io`
- Support for Mermaid official themes and custom Mermaid config JSON
- `AI+` support:
  - enable or disable it in Settings
  - configure OpenAI-compatible `API Base URL`, `Model`, and `Token`
  - configure separate prompt templates for Mermaid and Draw.io
  - switch Mermaid and Draw.io prompts independently between `Default` and `Custom`
  - generate Mermaid from natural language
  - show `AI Generate` when the editor is empty and `AI Modify` when it already has content
  - stream generated Mermaid directly into the main editor
  - attempt one automatic repair pass if Mermaid validation fails
  - update the current diagram with diff/merge-aware AI output in the same editor surface
  - use an `Adjust` / `Accept` / `Discard` review flow
  - when a `.drawio` file is open, use `Draw.io AI+` to:
    - generate native `draw.io XML` from text
    - revise the current draw.io diagram
    - preview the result on the canvas before deciding with `Apply` or `Cancel`
    - attempt one automatic repair pass if local validation fails
  - Skills / Skill Packages:
    - built-in standard packages such as `drawio-core`, `drawio-sequence`, and `drawio-flowchart`
    - normalized `SKILL.md + skill.json` package structure
    - capability-plan-driven activation instead of one centralized `skill-manifests.json`
- Settings support:
  - interface language switch (`中文` / `English`)
  - theme selection
  - custom Mermaid JSON config
  - default clipboard image format (`PNG` / `JPG`)
  - `AI+` toggle and API configuration
  - Mermaid / Draw.io prompt template configuration
- Mermaid rendering and `PPTX` export dependencies are lazy-loaded to reduce initial load cost

### Supported File Types

- `.mmd`: Mermaid source files with preview, image export, `PPTX` export, Mermaid `AI+`, and export to `.drawio`
- `.drawio`: native draw.io XML files with embedded editing, auto-save, and `Draw.io AI+`

### Supported Diagram Types

Preview rendering:
- Any Mermaid diagram type supported by the current Mermaid version

`PPTX` export:
- `flowchart` / `graph`
- `sequenceDiagram`
- `pie`
- `journey`
- `classDiagram`
- `erDiagram`
- `stateDiagram` / `stateDiagram-v2`

Notes:
- `PPTX` export is currently an editable MVP
- `flowchart` support is more mature than `sequenceDiagram`
- `pie` / `journey` / `classDiagram` / `erDiagram` / `stateDiagram` support currently target common syntax only
- `stateDiagram` currently focuses on common states, start/end nodes, `choice` / `fork` / `join`, basic `note`, and basic grouping syntax

### UI Overview

#### 1. Top Bar

- `Projects`: choose a local workspace directory
- `Settings`: open the settings dialog

#### 2. Workspace

- Browse diagram files in the current workspace
- Folders, `.mmd`, and `.drawio` files are shown
- Sort by name, updated time, or created time
- Right-click actions:
  - `New Mermaid file`
  - `New draw.io file`
  - `New folder`
  - `Rename`
  - `Delete`

#### 3. Editor

- When a Mermaid file is open, edit Mermaid source in the center pane
- Rename the current file from the editor header; the suffix is preserved as `.mmd` or `.drawio`
- Mermaid file content is auto-saved
- Mermaid editing supports multi-line `Tab` / `Shift + Tab` indentation
- Preview selection can highlight matching source lines
- Mermaid `AI+` appears as a compact inline dock at the top of the editor
- Mermaid AI generation streams text directly into the active editor
- Mermaid AI modify mode shows unified diff-style decorations inside that same editor
- When a `.drawio` file is open, the center pane switches into an embedded `draw.io` editor
- `Draw.io AI+` uses a dedicated modal to generate or revise native XML and preview it on the current canvas before confirmation

#### 4. Diagram Preview

- The right-side preview is shown only for Mermaid files
- Zoom with `Cmd/Ctrl + wheel` and pan with Space-drag while hovering
- Copy images and export files
- When a `.drawio` file is open, Mermaid preview and export controls are hidden and editing happens in the center draw.io canvas

### Settings

Open `Settings` from the top-right corner to configure:

#### Language

- `中文`
- `English`

#### Theme

- `Official`: choose Mermaid official themes
  - `default`
  - `neutral`
  - `dark`
  - `forest`
  - `base`
- `Custom`: paste and edit Mermaid config JSON

#### Clipboard

- Set the default copied image format:
  - `PNG`
  - `JPG`

#### AI+

- Enable or disable `AI+`
- Configure:
  - `API Base URL`
  - `Model`
  - `API Token`
  - prompt family: `Mermaid` / `Draw.io`
  - `Default` / `Custom` mode for each prompt family
  - `System Prompt Template`
  - `User Prompt Template`
  - `Draw.io System Prompt Template`
  - `Draw.io User Prompt Template`
- When `AI+` is disabled, Settings shows only the enable toggle; the rest of the AI fields expand only after enabling it
- Test API connectivity before saving, including with the currently typed token
- Prompt templates can be edited in Settings; the user template supports `{{prompt}}`, `{{mode_instruction}}`, `{{current_diagram_section}}`, and `{{repair_section}}`
- Saved tokens are written as a locally encrypted binary file in the app config directory and are shown back only as a masked password field
- Mermaid `AI+` supports:
  - generating a full Mermaid diagram from natural language
  - merging requested changes into the current Mermaid source
  - streaming generated text directly into the main editor
  - automatically attempting one repair pass after a failed local validation
  - deciding with `Adjust`, `Accept`, or `Discard` after generation
  - continuing to edit, accept, or discard even if local Mermaid validation still fails
- `Draw.io AI+` supports:
  - generating native `draw.io XML` from natural language
  - revising the current draw.io XML
  - applying the result to the current canvas as a preview before `Apply` / `Cancel`
  - automatically attempting one repair pass after a failed local validation
- Skill Packages:
  - standard `SKILL.md + skill.json` package structure
  - built-in draw.io packages are activated on demand by capability plan
  - sequence, flowchart, architecture, and BPMN guidance no longer share one monolithic prompt
- AI docs:
  - Skills specification: [`docs/SKILLS_SPEC.md`](docs/SKILLS_SPEC.md)
  - Skills usage guide: [`docs/SKILLS_USAGE.md`](docs/SKILLS_USAGE.md)
  - roadmap and goal state: [`docs/AI_CAPABILITY_GOAL.md`](docs/AI_CAPABILITY_GOAL.md)
  - developer onboarding guide: [`docs/AI_CAPABILITY_GUIDE.md`](docs/AI_CAPABILITY_GUIDE.md)

Notes:
- `AI+` is currently available only in the `Tauri` runtime
- Network requests go through desktop commands, not renderer-side fetch calls

### File and Save Behavior

- New files can be created as `.mmd` or `.drawio`
- Mermaid editor content is auto-saved
- draw.io canvas changes auto-save the current XML
- Switching files auto-saves the current file
- File rename keeps the `.mmd` / `.drawio` suffix
- Delete does not permanently remove items immediately; they are moved into a hidden `.Archive` folder

### Export

Current Mermaid files can export:

- `SVG`
- `PNG`
- `JPG`
- `PPTX`
- `draw.io`

Notes:
- `draw.io` export converts the current Mermaid source into native `.drawio` XML
- If the current file is inside the workspace, exporting `draw.io` will first try to create a sibling `.drawio` file and open it automatically
- Export dialogs use the current file name as the default output prefix
- `.drawio` files are saved directly through the embedded editor rather than the Mermaid export menu

### Windows Usage

The app currently defaults to `Tauri`. If you need Windows support, validate the `Tauri` build chain first.
The most direct way to use it on Windows today is to run it from source:

```bash
npm install
npm start
```

Requirements:
- Node.js installed
- A Windows environment capable of installing project dependencies

Notes:
- There is no official packaged Windows installer in this repository yet
- A proper installer build would require additional Windows packaging work

### Run Locally

```bash
npm install
npm start
```

### Tests

The main validation commands currently include:

```bash
npm run test:ai-utils
npm run test:flowchart-parse
npm run test:sequence-parse
npm run test:pie-parse
npm run test:journey-parse
npm run test:class-parse
npm run test:er-parse
npm run test:state-parse
npm run test:workspace-file-types
npm run test:pptx-bytes
```

Notes:

- `test:ai-utils` covers AI request payloads, prompt-setting validation, Mermaid / draw.io sanitization, and diff helpers
- `test:* -parse` validates Mermaid source parsing and the base layout model
- `test:workspace-file-types` validates `.mmd` / `.drawio` file type resolution and draw.io editor URL construction
- `test:pptx-bytes` validates the editable `PPTX` byte-export pipeline for every currently supported diagram type

There is also a local `flowchart PPTX` regression suite:

```bash
npm run regression:flowchart
```

This command will:

- parse Mermaid samples in `samples/flowchart`
- run the flowchart layout engine
- export `.pptx` artifacts
- write summaries into `artifacts/flowchart-regression`

### Current Limitations

- `PPTX` export is still under active refinement and is not pixel-identical to SVG preview
- `sequenceDiagram` `PPTX` fidelity is currently lower than `flowchart`
- `stateDiagram` currently prioritizes common syntax; deeper composite-state semantics and more complex nesting are still under evaluation
- The app is best suited for local/internal production use at the current stage
