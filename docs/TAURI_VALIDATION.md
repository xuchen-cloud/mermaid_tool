# Tauri 验证记录

本文档记录 `codex/tauri-migration` 分支在当前 `Vue + Vite + Tauri` 架构下的验证基线。

当前系统设计请优先参考 [`docs/SYSTEM_DESIGN.md`](/Users/xuchen/mermaid_tool/docs/SYSTEM_DESIGN.md)。

## 1. 验证环境

- 仓库路径：`/Users/xuchen/mermaid_tool`
- 分支：`codex/tauri-migration`
- 平台：macOS Apple Silicon
- 前端构建：`Vite`
- 桌面壳：`Tauri 2`
- Rust 工具链：`stable`

## 2. 当前架构确认

当前桌面结构已经更新为：

- 前端应用：
  - `src/main.ts`
  - `src/App.vue`
  - `src/router/index.ts`
- 状态管理：
  - `src/stores/*`
- 桌面调用入口：
  - `src/services/desktopApi.ts`
- Tauri 命令层：
  - `src-tauri/src/commands.rs`
  - `src-tauri/src/ai.rs`
  - `src-tauri/src/lib.rs`
- 嵌入式编辑能力：
  - Mermaid / CodeMirror
  - draw.io host
  - SimpleMindMap host
- 共享与领域复用层：
  - `src/shared/*`
  - `src/ppt/*`
  - `src/drawio/*`
  - `src/mindmap/*`

结论：

- 当前主应用壳已经完成到 `Vue + TypeScript + Vite + Pinia + Tauri`
- 历史前端入口与旧样式层已经移除，当前只保留 `src/main.ts` 主入口

## 3. 前端构建验证

### 3.1 Vite 构建

命令：

```bash
npm run build
```

本次复核结果：

- `PASS`
- 成功生成 `dist`
- `src-tauri/tauri.conf.json` 中 `frontendDist` 指向 `../dist`
- 当前 `dist` 目录体积：`4.7M`
- 关键产物示例：
  - `dist/index.html`
  - `dist/assets/index-*.css`：`57.25 kB`
  - `dist/assets/ai-*.js`：`405.92 kB`
  - `dist/assets/drawio-*.js`：`8.67 kB`
  - `dist/assets/mindmap-*.js`：`445.95 kB`
  - `dist/assets/pptx-*.js`：`386.66 kB`
- 构建日志出现 1 条 `INEFFECTIVE_DYNAMIC_IMPORT` warning：
  - `src/stores/ai.ts` 同时被静态与动态引用，因此不会被完全抽离成独立 chunk

结论：

- Tauri 当前使用 `Vite` 的正式构建产物，而不是历史 `dist-tauri` 结构
- 大依赖采用懒加载与分包策略，符合当前工作台性能目标

## 4. 自动化验证

### 4.1 前端单元与集成层

当前前端测试结构包括：

- `tests/unit/*`
- `tests/e2e/workbench.spec.ts`

其中覆盖的核心场景包括：

- AI store
- 文档 store
- Workspace store
- 预览画布
- CodeMirror 编辑器
- draw.io 编辑面
- mindmap 编辑面
- 语言切换

本次复核结果：

- `npm run test:unit`：`FAIL`
- 结果：`11` 个测试文件通过，`1` 个测试文件失败
- 结果：`44` 个测试通过，`1` 个测试失败
- 失败用例：
  - `tests/unit/ai.store.spec.ts`
  - 用例名：`offers manual draw.io repair after automatic repair still fails`
  - 现象：`repairDrawioSession()` 后 `drawioSession.valid` 仍为 `false`
- `npm run test:e2e`：本轮未执行

### 4.2 领域脚本验证

当前可运行的核心命令包括：

```bash
npm run test:unit
npm run test:e2e
npm run test:flowchart-parse
npm run test:sequence-parse
npm run test:pie-parse
npm run test:journey-parse
npm run test:class-parse
npm run test:er-parse
npm run test:state-parse
npm run test:mindmap
npm run test:workspace-file-types
npm run test:highlight
npm run regression:flowchart
npm run test:pptx-bytes
```

本次复核结果：

- `npm run test:mindmap`：`PASS`
- `npm run test:workspace-file-types`：`PASS`
- `npm run test:pptx-bytes`：`PASS`
- 关键输出：
  - `flowchart bytes: 57285`
  - `sequence bytes: 55746`
  - `pie bytes: 67841`
  - `journey bytes: 55266`
  - `class bytes: 53852`
  - `er bytes: 54943`
  - `state bytes: 56066`

结论：

- Mermaid 解析、Mindmap 转换、PPTX 字节生成、工作区文件类型识别均有自动化覆盖
- 前端已不再只是脚本级验证，而是进入组件/Store 级测试阶段
- 当前仍有 1 条前端单测失败，需要后续修复 draw.io AI repair 路径或对应测试预期

## 5. Rust / Tauri 验证

### 5.1 Cargo

命令：

```bash
cargo check --manifest-path src-tauri/Cargo.toml
cargo test --manifest-path src-tauri/Cargo.toml
```

本次复核结果：

- `cargo check`：`PASS`
- `cargo test`：`PASS`
- Rust 单测：`28 passed, 0 failed`

当前重点覆盖：

- 工作区树过滤
- 默认文件模板创建
- 文件名后缀保留
- 删除移动到 `.Archive`
- 工作区内移动
- 支持 `.mmd` / `.drawio` / `.mindmap` 三类外部文件

### 5.2 Tauri 运行路径

当前配置来自 [`src-tauri/tauri.conf.json`](/Users/xuchen/mermaid_tool/src-tauri/tauri.conf.json)：

- `beforeDevCommand`: `npm run dev`
- `beforeBuildCommand`: `npm run build`
- `frontendDist`: `../dist`
- 文件关联：
  - `.mmd`
  - `.drawio`
  - `.mindmap`

结论：

- Tauri 已切换到与 Vite 前端一致的开发与构建流程
- 文件关联和外部文件打开能力已进入正式桌面配置层

## 6. 功能状态

### 6.1 已完成的核心链路

- Workspace 管理：打开、扫描、创建、重命名、移动、删除、排序
- 文档类型：`Mermaid` / `draw.io` / `mindmap`
- Mermaid 预览：缩放、fit、源码映射、对比预览
- 导出：`SVG` / `PNG` / `JPG` / `PPTX` / `draw.io` / `mindmap`
- AI：Mermaid / Draw.io / Mindmap 三类会话
- 窗口：外部文件打开、多窗口路由、临时文件模式

### 6.2 仍建议持续做真机验证的场景

- `.drawio` 复杂图编辑后的自动保存
- `.mindmap` 节点编辑后焦点切换触发的 flush/save
- 外部文件打开后在“临时打开 / 新工作区 / 复制进工作区”三条路径间切换
- AI 流式返回中断、重试与修复路径
- macOS / Windows 文件关联后的首次启动体验

## 7. 当前结论

截至 2026-04-05，`codex/tauri-migration` 分支可以被视为：

- Tauri 主链已完成
- Vue 工作台主结构已稳定
- Mermaid / draw.io / mindmap 三类文档工作流已纳入统一桌面架构
- 后续验证重点不再是“是否能迁移”，而是“多类型文档与多窗口体验是否足够稳定”
- 当前阻塞级问题不在构建，而在一条 draw.io AI repair 前端单测尚未恢复为绿色
