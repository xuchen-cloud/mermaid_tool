# FlowDesk Shared Tokens

这份目录是从当前项目里抽出来的一版可搬运设计 token，目标是给关联项目快速复用，而不是替代当前仓库里的源码样式入口。

## 文件说明

- `flowdesk-shared.tokens.json`
  通用 JSON 版本，适合喂给设计 token 平台、脚本、构建流程，或者手动映射到别的技术栈。
- `flowdesk-shared.css`
  可直接 `@import` 的 CSS 变量版本。
  里面同时提供了带命名空间的 `--fd-*` 变量，以及兼容当前 FlowDesk 语义的 alias。

## 这版 token 的来源

核心视觉值直接取自当前实现：

- [`src/styles/app.css`](/Users/xuchen/mermaid_tool/src/styles/app.css)
- [`src/ui/components/Button.vue`](/Users/xuchen/mermaid_tool/src/ui/components/Button.vue)
- [`src/ui/components/InputField.vue`](/Users/xuchen/mermaid_tool/src/ui/components/InputField.vue)
- [`src/ui/components/AppDialog.vue`](/Users/xuchen/mermaid_tool/src/ui/components/AppDialog.vue)
- [`src/ui/components/SplitPaneHandle.vue`](/Users/xuchen/mermaid_tool/src/ui/components/SplitPaneHandle.vue)

工作台尺寸节奏来自当前高频真实用法：

- [`src/features/workbench/AppWorkbenchView.vue`](/Users/xuchen/mermaid_tool/src/features/workbench/AppWorkbenchView.vue)
- [`src/features/workbench/WorkbenchHeader.vue`](/Users/xuchen/mermaid_tool/src/features/workbench/WorkbenchHeader.vue)
- [`src/features/editor/EditorPane.vue`](/Users/xuchen/mermaid_tool/src/features/editor/EditorPane.vue)
- [`src/features/preview/PreviewPane.vue`](/Users/xuchen/mermaid_tool/src/features/preview/PreviewPane.vue)
- [`src/features/editor/MindmapInspectorPanel.vue`](/Users/xuchen/mermaid_tool/src/features/editor/MindmapInspectorPanel.vue)

## 导出原则

- 以代码真实值为主，不以文档描述优先。
- 保留“核心设计语义”与“工作台尺寸节奏”两层，方便关联项目按需吸收。
- 优先抽稳定模式，不把一次性页面特例也塞成 token。

## 迁移建议

如果目标项目只是想继承视觉气质：

- 先使用颜色、字体、字号、圆角、阴影、动效这几组 token。
- 间距可先只用 `12 / 16 / 20` 三档。

如果目标项目也是桌面型工作台：

- 再接入 `32 / 40 / 44` 的控件与面板高度节奏。
- 再考虑 sidebar、editor、preview 的默认和最小宽度。

## 当前需要注意的一处差异

设计文档里曾写过“顶部 Header 48px”，但当前实际工作台头部更接近 32px 标签栏式节奏，相关尺寸已经按代码真实值导出：

- [`src/features/workbench/WorkbenchHeader.vue`](/Users/xuchen/mermaid_tool/src/features/workbench/WorkbenchHeader.vue)
- [`src/features/workbench/AppWorkbenchView.vue`](/Users/xuchen/mermaid_tool/src/features/workbench/AppWorkbenchView.vue)

如果后续你想把这套 token 继续做成自动导出，我建议下一步再补一个从 `src/styles/app.css` 生成 JSON/CSS 的脚本，避免手工维护漂移。
