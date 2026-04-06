# FlowDesk Design System

状态：当前基线  
更新时间：2026-04-04  
适用范围：`src/styles/app.css`、`src/ui/components`、`src/features/*`

> 延展阅读：
> 如果需要把这里的设计语言抽象成可供兄弟项目复用的通用资产，请继续参考
> [`docs/SHARED_UI_PLAYBOOK.md`](/Users/xuchen/mermaid_tool/docs/SHARED_UI_PLAYBOOK.md)。

## 1. 文档目标

这份文档用于归纳 FlowDesk 当前已经落地的设计系统与设计语言，并作为后续产品迭代的统一依据。

它回答四件事：

1. 当前产品到底长成什么样，核心视觉语言是什么。
2. 哪些 token、组件、布局和交互已经形成系统。
3. 后续新增页面或功能时，应该复用什么、避免什么。
4. 哪些历史样式应停止扩散，哪些部分值得继续抽象。

## 2. 当前设计系统总览

### 2.1 产品定位

FlowDesk 不是营销型产品，也不是娱乐化工具，而是一款本地桌面工作台。  
它服务于需要持续编写、预览、管理、导出 Mermaid 图表的知识工作者与专业用户，例如产品经理、工程师、架构师、技术写作者和内部运营团队。

### 2.2 设计人格

当前设计人格可以归纳为 6 个关键词：

- 专业
- 克制
- 稳定
- 清晰
- 可控
- 高效

界面应让用户感到“这是一个可靠的生产工具”，而不是“一个设计感很强但不够稳的 demo”。

### 2.3 当前真实的视觉走向

从代码实现看，当前主视觉已经形成了一条比较清晰的主线：

- 浅色模式优先
- 中性色纸感背景为主
- 单一蓝色作为激活与反馈色
- 细边框分层，而不是厚重卡片堆叠
- 紧凑型桌面工作台布局
- Serif 仅在欢迎页等入口场景作为强调，不进入主工作流

需要特别说明：

- 当前真正被应用的样式入口是 `src/main.ts` 引入的 `src/styles/app.css`。
- 旧的根级 `styles.css` 已经清理，不应再恢复平行样式入口。
- 因此，后续设计语言应以 `src/styles/app.css` 这套温和中性色 + 蓝色 accent 体系为准。

## 3. 设计系统架构

### 3.1 技术组成

当前 Design System 由 4 层组成：

1. `src/styles/app.css`
   设计 token、基础样式、主题映射、共享 utility，以及少量与外部编辑器集成相关的全局钩子。
2. `src/ui/components`
   产品级基础组件，如 `Button`、`IconButton`、`InputField`、`SelectField`、`AppDialog`、`AppScrollArea`、`SplitPaneHandle`。
3. `reka-ui`
   提供 menubar、dialog、tabs、scroll-area、dropdown 等可访问性基础能力。
4. `src/features/*`
   业务界面把 Design System 组件组合成完整的工作台场景。

### 3.2 单一事实来源

后续所有新的设计决策应优先落在以下两个位置：

- token 与基础规范：`src/styles/app.css`
- 复用型基础组件：`src/ui/components`

不要把新的视觉规范直接散落在具体页面里。

### 3.3 当前收敛原则

当前样式层已经收敛为单入口：

- 不新增第二套全局样式入口
- 页面结构样式优先写回组件模板，保持 utility-first
- 只有 token、reset、共享 utility 和外部编辑器集成钩子留在 `src/styles/app.css`

## 4. 核心设计原则

### 4.1 工作流优先于装饰

所有主界面都应围绕 Workspace、Editor、Preview 这条连续工作流展开，视觉存在的意义是帮助切换、定位、判断状态，而不是制造注意力竞争。

### 4.2 层次依靠边框与底色，不依靠重阴影

当前系统更依赖：

- `bg-bg`
- `bg-bg-subtle`
- `bg-bg-muted`
- `bg-canvas`
- `border-border`
- `border-border-strong`

来建立层次，而不是靠高饱和背景、大面积色块、厚重阴影。

### 4.3 强调色只用于关键点

`--color-accent` 不是装饰色，而是功能色。它只应该用于：

- 当前激活状态
- 选中关联
- 焦点 ring
- 关键操作提示
- 轻量正向高亮

不应把 accent 扩散成大面积背景或无意义渐变。

### 4.4 紧凑，但不能拥挤

这是一个高信息密度产品，但不是粗糙界面。  
紧凑体现在控件高度、面板结构和分区节奏上；可读性体现在统一的文字层级、充足的留白和稳定的行高上。

### 4.5 默认非阻塞

导出、复制、保存、测试连接等动作，优先用状态栏和局部反馈完成，而不是频繁弹窗打断。

### 4.6 先稳定，再炫技

AI 能力、图形能力和导出能力都属于增强项，但视觉语言必须继续服务“可靠工作台”而不是“AI 炫技容器”。

## 5. 视觉语言

### 5.1 色彩系统

当前系统使用的是语义 token，而不是按品牌色板直接写死颜色。

| Token | 当前值 | 用途 |
| --- | --- | --- |
| `--color-bg` | `#ffffff` | 主内容背景、弹层背景、编辑器面板 |
| `--color-bg-subtle` | `#fbfbfa` | 应用外层、次级表面、欢迎页衬底 |
| `--color-bg-muted` | `#f7f6f3` | 更弱层级、控件衬底 |
| `--color-canvas` | `#f5f5f4` | 图形预览画布、预览导出默认底色 |
| `--color-bg-hover` | `rgba(55,53,47,0.08)` | hover 态 |
| `--color-bg-active` | `rgba(55,53,47,0.12)` | active / drop 态 |
| `--color-border` | `rgba(55,53,47,0.09)` | 默认边框 |
| `--color-border-strong` | `rgba(55,53,47,0.16)` | hover / focus 后的更强边界 |
| `--color-text` | `#37352f` | 主文本、主按钮深色填充 |
| `--color-text-muted` | `rgba(55,53,47,0.65)` | 次级文本 |
| `--color-text-soft` | `rgba(55,53,47,0.45)` | 标签、说明、图标默认态 |
| `--color-accent` | `#2383e2` | 激活、链接感提示、选中反馈 |
| `--color-accent-ring` | `rgba(35,131,226,0.18)` | focus ring、选择高亮 |
| `--color-success` | `#0f7b6c` | 成功 |
| `--color-warning` | `#9b6b24` | 警示 |
| `--color-danger` | `#d44c47` | 错误、删除、异常 |

色彩结论：

- 主产品语气来自中性底色，不来自品牌色铺满。
- 蓝色 accent 是“系统行为色”，不是“品牌装饰色”。
- success / warning / danger 都是节制使用的功能色。

### 5.2 字体系统

当前存在三类字体：

- `--font-ui`
  主 UI 字体，覆盖英文和中文系统环境，适合工作台正文与控件。
- `--font-serif`
  用于欢迎页标题等少数入口强化场景，增强产品气质。
- `--font-mono`
  用于代码、Mermaid 源文件、AI diff、提案预览等内容型区域。

### 5.3 字号层级

| Token | 尺寸 / 行高 | 角色 |
| --- | --- | --- |
| `text-caption` | 11 / 16 | 区块 kicker、上位标签、状态小标识 |
| `text-ui` | 12 / 18 | 紧凑按钮、菜单项、Tabs、辅助文案 |
| `text-body` | 14 / 22 | 默认正文、表单输入内容 |
| `text-title` | 16 / 24 | 面板标题、分区标题 |
| `text-headline` | 20 / 28 | 更高一级的标题，当前使用较少 |
| `text-display` | 24 / 32 | 欢迎页主标题 |

文字使用规则：

- `text-caption` 常配合 uppercase 和更大的 tracking，作为“区块标签”，不承担大段信息。
- 主工作流内的阅读与输入以 `text-body` 为核心。
- `text-ui` 除辅助信息外，也承担桌面工作台中的紧凑操作控件文案，例如 `Button`、菜单项、Tabs 与折叠触发器。
- 不要再用 `text-body` 做默认按钮文案，否则操作区会显得像正文一样重。
- `font-serif` 只用于少量强调，不要把主工作台做成编辑部风格。

### 5.4 圆角系统

| Token | 当前值 | 建议用途 |
| --- | --- | --- |
| `--radius-4` | 4px | 很少使用，可用于更细小内层元素 |
| `--radius-6` | 6px | 默认控件、树节点、菜单项、输入框 |
| `--radius-8` | 8px | 次级面板、下拉菜单、卡片、状态块 |
| `--radius-12` | 12px | Dialog、Sheet、欢迎页主 panel |

系统规律很明确：

- 控件级别用 6px
- 轻面板和弹出层用 8px
- 高层容器和浮层用 12px

不要再引入 16px、20px 这类更软、更消费化的圆角。

### 5.5 阴影系统

| Token | 当前值 | 用途 |
| --- | --- | --- |
| `--shadow-sm` | `0 1px 2px rgba(15,15,15,0.05)` | 常规 surface |
| `--shadow-md` | `0 10px 28px rgba(15,15,15,0.08)` | Dialog、Sheet、菜单等浮层 |

结论：

- 阴影存在，但非常克制。
- 面板不靠阴影“浮起来”，而是靠边框和背景层级表达结构。

### 5.6 动效系统

当前系统使用两类 easing：

- `--ease-soft`
- `--ease-decel`

并以 120ms 到 160ms 的轻量过渡为主，主要用于：

- hover / active / highlight
- dialog / sheet 进入退出
- tooltip / menu / tab 状态切换
- preview scale 的轻微过渡

动效原则：

- 只做状态沟通，不做炫技动画
- 不使用弹跳、果冻、强惯性效果
- 必须尊重 `prefers-reduced-motion`

## 6. 空间与布局语法

### 6.1 结构骨架

当前产品布局是标准桌面工作台：

- 顶部 Header
- 左侧 Workspace Sidebar
- 中间 Editor
- 右侧 Preview
- 底部 Status Bar

这是产品最重要的空间语法，后续所有功能都应围绕它组织。

### 6.2 工作台尺寸规律

从当前实现可提炼出一组稳定尺寸：

- 顶部 Header：48px
- 二级 Pane Header：40px
- 底部 Status Bar：40px
- Sidebar：280px
- Editor 最小宽度：420px
- Preview 最小宽度：380px
- Split Handle 命中区：12px

这些尺寸共同定义了当前产品的“专业桌面密度”。  
后续如果没有强理由，不要任意放大 header、按钮和面板留白。

### 6.3 面板组织方式

大部分 pane 都遵循相同结构：

1. 顶部标题栏
2. 工具操作区
3. 主内容区
4. 局部空态 / 错态

这让 Workspace、Editor、Preview、Settings 在视觉上形成同一种“工作面板”体验。

### 6.4 欢迎页与工作页的关系

欢迎页不是另一套视觉系统，而是当前系统的“入口表达”：

- 允许使用 `font-serif`
- 允许更大的 display 标题
- 允许使用 `surface-panel`

但它仍然遵守同一套颜色、边框、圆角和按钮语法。

## 7. 组件系统

### 7.1 基础交互组件

当前已经形成可复用基础组件：

- `Button`
- `IconButton`
- `InputField`
- `TextAreaField`
- `SelectField`
- `StatusBadge`
- `AppDialog`
- `AppScrollArea`
- `SplitPaneHandle`

后续新界面应优先在这些组件上扩展，而不是重新发明一套按钮、输入框、弹层和滚动容器。

#### `SplitPaneHandle` 规范

- Handle 本体是透明命中区，不使用实心底色占据分隔槽。
- 控制侧边栏收缩时，命中区应覆盖在相邻内容侧：
  向左收缩时使用左边线，向右收缩时使用右边线。
- Resize handle 使用居中的透明命中区，hover / drag 时只高亮边线。
- 默认边线为弱中性色 1px；hover / focus / active 后切为 `accent` 蓝并加粗到 2px。
- 相邻 handle 的命中区不能互相重叠，优先通过边线朝向与覆盖方向规避冲突。

### 7.2 Button 语义

`Button` 当前已经形成清晰的 5 种变体：

- `primary`
  关键行动，当前使用深色填充而不是蓝色填充，强调“专业工具”而非“营销 CTA”。
- `secondary`
  默认次级行动。
- `ghost`
  工具栏、低权重行动。
- `subtle`
  模式切换、轻量过滤、状态切换。
- `danger`
  删除、危险操作。

规则：

- 同一块区域只应有一个视觉最强的按钮。
- `Button` 文案默认使用 `text-ui`，通过高度、留白和颜色区分层级，而不是把文字做成正文大小。
- `sm` 变体继续沿用同一字号层级，只缩小高度与 padding，避免在紧凑工具栏中掉到过小的 caption 质感。
- 工具栏优先 `ghost` / `secondary`。
- 模式切换优先 `subtle`。
- 删除不要用普通 `ghost` 冒充。

### 7.3 图标按钮

`IconButton` 是工具栏默认单位，适用于：

- header 工具动作
- preview 缩放
- sidebar 快捷操作
- 局部次级操作

规则：

- 图标按钮必须带 `aria-label`
- 默认尺寸应保持当前 28 / 32 体系
- active 态使用轻背景 + 边框，而不是纯色填充

### 7.4 表单控件

当前输入类控件具备统一特征：

- 高度 32px
- 6px 圆角
- 白底
- 细边框
- 聚焦后仅轻微增强边框 / ring

这套控件语言是“工作台工具配置面板”的风格，而不是强表单感后台系统。

### 7.5 弹层语法

当前标准化的浮层模型是 `AppDialog`：

- 居中、中等宽度，用于 AI、设置与其他需要集中处理的阶段性任务。

规则：

- 优先复用 `AppDialog`，避免平行弹层体系
- 如果未来重新引入 Sheet，应先明确新的长期侧边流程需求，再新增组件
- 不要为了简单确认就到处加模态

### 7.6 状态徽标

`StatusBadge` 用于底部状态栏，是当前非阻塞反馈系统的重要组成部分。

它承担的不是品牌展示，而是“当前状态标签”，因此必须：

- 小
- 清楚
- 不抢主视觉

## 8. 核心界面模式

### 8.1 Welcome

Welcome 页是“产品定位说明 + 快速进入工作流”的组合体，而不是独立 landing page。

模式特征：

- 左主右辅的双栏结构
- 主标题使用 serif 强化记忆点
- 行动按钮直接导向 workspace
- 说明卡片和 checkpoint 作为轻量产品说明

### 8.2 Workbench Header

Header 是典型的桌面应用 header，而不是网站导航：

- 左侧是当前上下文
- 中间是 menubar
- 右侧是 icon toolbar

它的目标是“持续可用”，不是“视觉展示”。

### 8.3 Workspace Sidebar

Sidebar 语义是资源管理器：

- 标题 + 排序
- 快速创建
- tree 列表
- 空态提示

交互重点：

- 当前选中高亮
- hover 才显示附加操作
- 支持拖拽、重命名、上下文菜单

### 8.4 Editor Pane

Editor 是主生产区域：

- 顶部是工具动作
- 第二层是文档身份与状态
- Mermaid 文档支持 AI inline panel
- 代码内容使用 monospace 和低噪音主题

系统要求：

- 编辑器永远是稳定、可读、低视觉负担的
- AI 增强不能压过编辑本体

### 8.5 Preview Pane

Preview 面板是“输出验证与导出中心”：

- 缩放工具优先图标化
- 复制、导出是明确的次级动作
- 空态与错态居中展示
- 主背景使用 `bg-canvas`，让图形画布与工作台其他弱层级背景解耦

### 8.6 Settings Sheet

Settings 体现的是“紧凑配置面板”语言：

- 分类切换用 tabs
- 每个 section 都是标题 + 说明 + 控件
- 长文本配置用 `TextAreaField`
- 保存与重载动作固定放在底部

### 8.7 AI Surface

AI 能力当前有两种容器：

- Mermaid：inline panel
- draw.io / Mindmap：dialog

这说明 AI 不是统一用一个超级弹窗承载，而是依据工作流上下文嵌入。  
这是正确方向，后续应继续保持“AI 服从主任务上下文”的原则。

## 9. 状态与交互规则

### 9.1 Hover / Focus / Active

系统已经形成统一状态逻辑：

- hover：轻背景变化
- focus：统一 accent ring
- active / selected：轻色底 + 更强边界或竖线

不要给不同组件发明不同的 focus 样式。

### 9.2 选中表达

当前选中通常通过三种方式组合表达：

- 文本颜色增强
- 背景由透明切到 muted
- 局部 accent 竖线或 ring

这比整块纯色填充更适合工作台环境。

### 9.3 空态

空态统一采用：

- 居中布局
- 单个图标
- 一句标题
- 一句说明
- 必要时一个行动按钮

不要把空态做成大面积插画或营销模块。

### 9.4 错态

错误展示当前遵循“局部可恢复”原则：

- 使用 danger 色
- 保持局部容器
- 信息尽量明确
- 不默认升级为阻塞弹窗

### 9.5 成功反馈

成功反馈主要走底部状态栏，而不是 toast 洪泛。  
这让导出、复制、保存等高频动作更安静，也更符合桌面工作流。

### 9.6 拖拽与调整

当前系统已包含两类“结构型交互”：

- tree drag-and-drop
- split pane resize

这类交互的视觉反馈必须继续轻量、明确、不中断。

## 10. 文案与语气

### 10.1 语气

产品文案应保持：

- 短
- 直接
- 低情绪化
- 偏操作导向

适合使用的表达：

- Open workspace
- Copy image
- Export
- Save
- Preview ready

不适合的表达：

- 夸张营销文案
- 情绪过强的激励语
- 解释过度的长句

### 10.2 标题结构

推荐结构：

- `caption` 用于分区标签
- `title` 用于面板标题
- `body` 用于说明

不要在同一区块重复两次同义标题。

### 10.3 中英文策略

当前系统支持 `en` 与 `zh-CN`。  
视觉层面应保证：

- 中文与英文都能在相同控件高度下工作
- 不依赖超长文案才能说明功能
- 菜单、按钮、表单都优先短句

## 11. 演进规则

### 11.1 新页面 / 新功能必须遵守

1. 先复用 `src/ui/components`，再决定是否新增基础组件。
2. 先用现有 token，确实不够再扩展 `src/styles/app.css`。
3. 先沿用三栏工作台语言，除非是明确的全新模式页。
4. 先考虑 status bar / inline feedback，最后才考虑新弹窗。
5. 先保持 light-first，一切 dark mode 尝试都必须 token 化。

### 11.2 不应该继续做的事

- 不要在页面里直接写新的品牌色体系
- 不要重新引入厚阴影和大卡片堆叠
- 不要把 accent 扩成大面积底色
- 不要新造任意字号和圆角
- 不要为每个业务块写一套不同的菜单项样式
- 不要继续扩散根目录 `styles.css`

### 11.3 推荐的新增抽象方向

当前下一步最值得继续提炼的系统层能力有：

1. Menu Item / Context Item 样式配方  
   目前 menubar、dropdown、context menu 存在重复 class 片段，适合继续抽象。
2. Section Header / Form Section  
   Settings、Sidebar、Welcome 的区块头结构已经很像，可以收敛。
3. Empty State / Error State 组件  
   当前模式已经稳定，可以统一成组件。
4. Toolbar Group  
   Header、Editor、Preview 的工具区组织方式相似，适合提炼。

## 12. 一句话设计定义

FlowDesk 的设计语言应该被理解为：

**一套浅色、克制、专业、紧凑的桌面工作台视觉系统，以中性表面、轻边框、单一 accent 和稳定工作流为核心，不追求视觉炫技，而追求长期使用下的清晰、可靠与一致。**
