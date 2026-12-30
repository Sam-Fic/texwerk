# TeXWerk WebUI 设计规范

本规范面向 `src/client` 下的 WebUI，参考 Apple Human Interface Guidelines 与 GNOME Human Interface Guidelines 的组织方式：先定义基础令牌（颜色、字体、间距、尺寸、圆角、图标），再规定基础控件与具体组件的用法。

目标是在**不改变现有视觉风格**的前提下，把界面细节收拢到一套可复用、可检查的规则里：

- 终端气质：等宽字体、直角、深色中性底、低饱和强调色。
- 同一类控件只有一套标准尺寸；并排控件高度一致。
- 字号、颜色、间距只从令牌表中取值，不临时写魔法数字。
- 信息层级清晰：主内容、次级信息、弱提示各有固定颜色与字号。
- 图标统一使用 [Remix Icon](https://remixicon.com/) 图标包（`remixicon@4.6.0`，Apache-2.0），不引入其他图标库（详见 1.7）。

> 实现位置：所有全局令牌和组件样式都在 `src/client/style.css`。新增 UI 应优先复用现有类名与令牌，不新增平行样式。

---

## 1. 设计令牌

令牌定义在 `:root`。组件样式只引用令牌，不再直接写十六进制色值或零散像素值（文档内容着色等特殊情况除外）。

### 1.1 颜色

#### 表面与分隔

| 令牌 | 值 | 用途 |
| --- | --- | --- |
| `--bg` | `#16161e` | 应用底色、编辑器底色 |
| `--panel` | `#1a1b26` | 工具栏、面板、菜单、弹窗、卡片表面 |
| `--panel-2` | `#20212e` | 输入框底色、悬停态、次级表面 |
| `--line` | `#2c2e3d` | 边框、分隔线 |
| `--inset` | `#0b0d12` | 代码块、命令输出等内嵌深色区域 |
| `--viewer-bg` | `#0f0f15` | PDF 查看器画布底色 |
| `--paper` | `#fff` | PDF 纸张 |
| `--scrim` | `rgb(4 5 8 / 78%)` | 弹窗遮罩 |
| `--scrim-strong` | `rgb(4 5 8 / 82%)` | 项目选择器遮罩 |

#### 文本

| 令牌 | 值 | 用途 |
| --- | --- | --- |
| `--text` | `#c0caf5` | 主文本、正文、控件文字 |
| `--dim` | `#7982a9` | 次级信息：说明、时间、表格单元、面板标题、占位提示 |
| `--muted` | `#565f89` | 弱信息：装饰性字形、禁用文字、极次要标签 |
| `--text-1` / `--text-2` / `--text-3` | 分别等于 `--text` / `--dim` / `--muted` | 语义别名，新代码可用 |

**颜色语义规则**

- 11px 的小字优先用 `--dim`，不用 `--muted`，保证可读性。
- `--muted` 只用于装饰、占位、禁用或非关键提示。
- 语义色（`--green`、`--yellow`、`--danger`、`--accent`、`--ai`）用于状态、操作或强调，不用于大段正文。

#### 强调色与语义色

| 令牌 | 值 | 用途 |
| --- | --- | --- |
| `--accent` | `#7aa2f7` | 主强调色、链接、选中态 |
| `--accent-soft` | `rgb(122 162 247 / 12%)` | 选中背景、主按钮底色 |
| `--accent-soft-hover` | `rgb(122 162 247 / 22%)` | 主按钮悬停 |
| `--green` | `#9ece6a` | 成功、正常、新增 |
| `--yellow` | `#e0af68` | 警告、标签、提醒 |
| `--yellow-soft` | `rgb(224 175 104 / 8%)` | 警告/标签行底色 |
| `--yellow-soft-hover` | `rgb(224 175 104 / 14%)` | 警告/标签行悬停 |
| `--yellow-mark` | `rgb(224 175 104 / 25%)` | 搜索命中、引用匹配 |
| `--danger` | `#f7768e` | 错误、危险操作 |
| `--purple` | `#bb9af7` | BibTeX 文件类型、语法括号 |
| `--cyan` | `#7dcfff` | 行内代码、变量 |
| `--ai` | `#e5a50a` | NeoSetzer AI 标注专用琥珀色 |
| `--ai-ink` | `#1c1b19` | AI 标注上的深色文字 |
| `--ai-soft` | `rgb(229 165 10 / 12%)` | AI 弱背景 |
| `--ai-soft-strong` | `rgb(229 165 10 / 24%)` | AI 徽标背景 |

#### 动态用户颜色

协作者颜色由 `colorFor()` 生成，通过 `--c` 传给评论标记、作者着色、PDF 图钉等；不在样式表中硬编码。

### 1.2 字体与字号

统一使用 `Monaspace Krypton` 等宽字体，回退到 `ui-monospace` / `monospace`。

| 令牌 | 字号 | 用途 |
| --- | --- | --- |
| `--fs-xs` | `11px` | 辅助/元信息级：面板头、元数据、时间、表格单元、提示、徽标、计数、标签、注释编号 |
| `--fs-sm` | `12px` | 正文/控件级：默认正文、编辑器正文、按钮（含行内小按钮）、输入框、下拉框、菜单、Tab、日志与预览 |
| `--fs-lg` | `14px` | 标题级：弹窗/项目选择器标题、空状态标题、拖放提示 |
| `--fs-touch` | `16px` | 仅触屏文本输入框/文本域（避免 iOS 自动缩放），不用于按钮、下拉框、Tab |

**同类同字号原则**：同类元素（所有按钮、所有输入/下拉、所有元数据、所有标题）跨桌面与移动端共用同一字号，不随所在面板或屏幕尺寸单独变化；字号只用上表 3 个界面档位（`--fs-touch` 仅限触屏文本输入防 iOS 缩放），不得新增 10px、13px 等中间档。

**行高**

- `--lh-tight: 1.25`：单行按钮、标签等控件。
- `--lh-normal: 1.5`：正文与表单控件。
- `--lh-relaxed: 1.6`：代码编辑器。

**字重**

- 400：正文。
- 500：键值对的值、表格单元中的强调。
- 600：标题、主按钮、作者名、选中项。
- 700：品牌字、头像缩写、徽标数字。

**字距**

- 常规文本 `0`。
- 大写分组标题、品牌字、徽标使用 `--ls-caps: .08em`（品牌 `.06em`）。

### 1.3 间距

间距只保留三档，非必要不新增档位：

| 令牌 | 值 | 用途 |
| --- | --- | --- |
| `--sp-1` | `4px` | 紧凑：图标与文字、行内元信息、紧凑按钮组、菜单外框内边距 |
| `--sp-2` | `8px` | 标准：卡片/列表/气泡/菜单内边距与间距、控件水平内边距、栏位间距 |
| `--sp-3` | `12px` | 容器：弹窗内边距与元素间距、选择器各区块内边距、空状态留白 |

**间距规则（重点）**

1. **四边一致**：容器的上、下、左、右内边距使用同一档（如 `padding: var(--sp-2)`），不写 `8px 12px`、`6px 10px` 这类上下与左右不同的值。
2. **嵌套同节奏**：外层容器用 `--sp-3`（弹窗、项目选择器区块），内层卡片/列表/行用 `--sp-2`；同一层的内边距与元素间距使用同一档。
   - 评论列表：列表内边距 8px → 卡片内边距 8px → 卡片间距 8px → 卡片内元素间距 8px。
   - 弹窗：内边距 12px → 元素间距 12px → 内部卡片 12px。
   - 项目选择器：区块内边距 12px → 列表行/分组标题内边距 8px → 行内间距 8px。
3. **定高栏例外**：顶栏、面板头、Tab 栏、状态栏、工具条垂直方向不设内边距，由 flex 居中；水平内边距 8px，元素间距 8px（面板头与树行内部用 4px）。
4. **控件内部例外**：按钮/输入框/下拉框水平内边距 8px（紧凑按钮 4px）；文本域上下内边距按 `(控件高度 - 2px 边框 - 行高) / 2` 计算，保证单行文字垂直居中（桌面 2px、触屏 5px）。
5. 需要更大留白时用 `calc(var(--sp-3) * 2)` 或容器内边距，不引入 6/10/14/16/18/20/24px 等新档位。

### 1.4 高度与尺寸

| 令牌 | 值 | 用途 |
| --- | --- | --- |
| `--control-h-sm` | `20px` | 紧凑按钮：树行操作、消息操作、AI 卡片操作 |
| `--control-h` | `24px` | 标准按钮、输入框、下拉框、单行文本域、菜单项 |
| `--control-h-touch` | `36px` | 触屏/移动端可点击控件 |
| `--bar-h` | `32px` | 桌面端所有栏位：顶栏、面板头、Tab 栏、状态栏 |
| `--toolbar-h` | `32px` | 顶栏高度（移动端 44px） |
| `--statusbar-h` | `32px` | 状态栏高度 |
| `--dot` | `8px` | 状态点、作者点、在线点 |
| `--icon` | `14px` | 标准图标（SVG）与复选框 |
| `--marker-icon` | `12px` | 行内标注图标：行号槽评论气泡（同 1.7 行内小图标） |
| `--marker-size` | `16px` | 内容标注徽标的高度/最小宽：AI 编号徽标、PDF AI 图钉、AI 徽标 |
| `--gutter-comment-w` | `20px` | 编辑器行号槽评论列宽（约一行行高，整列即点击热区） |
| `--gutter-ai-w` | `24px` | 编辑器行号槽 AI 标注列宽（`--marker-size` + 左右 `--sp-1` 内边距，容纳两位编号） |

**高度规则（重点）**

1. 标准按钮、输入框、下拉框、单行文本域、菜单项统一为 `--control-h`（24px）。同一行/同一组中不允许出现混高。
2. 紧凑列表操作（树行 `⋯`、消息 `edit/delete`、AI 卡片操作）统一为 `--control-h-sm`（20px），同一组内主按钮与次按钮高度一致。
3. 桌面端顶栏、面板头、Tab 栏、状态栏统一为 `--bar-h`（32px）；所有按钮、Tab、工具按钮、状态栏输入框与在线头像统一为 `--control-h`（24px），在栏内垂直居中。
4. 移动端可点击目标统一不小于 `--control-h-touch`（36px），不再拆分 40px 档位。
5. 文本域 `rows=1` 时，通过 `line-height: 1.5` + 居中的上下内边距 + 1px 边框得到 24px，与相邻发送按钮同高；触屏下按同样公式得到 36px（上下 5px）。
6. **单行文字垂直居中**：按钮、Tab、菜单项、选择器等用 flex/grid 居中；输入框、下拉框的 `line-height` 设为控件内高（桌面 `--control-h - 2px` 即 22px，紧凑重命名 18px，触屏 34px）；状态栏名字输入框触屏仍保持 24px 高 / 22px 行高。
7. 移动布局（≤900px）的完整数值表见 4.1：控件 36px、栏 44px、树行 40px、字号沿用 11/12px（标题 14px），只有触屏文本输入使用 `--fs-touch`（16px）。

### 1.5 按钮宽度

文字按钮不再完全跟随文字宽度，宽度从三档中取：

| 令牌 | 值 | 用途 |
| --- | --- | --- |
| `--btn-w-sm` | `64px` | 紧凑/短标签：面板头切换（Authors / Spell / Vim）、AI 卡片操作、消息操作、选择器行内操作、Reply / Send |
| `--btn-w-md` | `96px` | 标准操作：弹窗与气泡操作按钮、评论卡片 Link / Resolve |
| `--btn-w-lg` | `128px` | 长标签：项目选择器底部按钮、大文件确认按钮 |

**宽度规则**

1. **同组同宽**：同一个操作区（`.dialog .actions`、`.comment-popover .actions`、`.picker-actions`、`.picker-footer-actions`、`.ai-card-actions`、面板头切换组）里的按钮必须等宽。例外：按 2.4 左右分离的弹窗取消/关闭按钮与主操作按钮，各自按内容宽度与 `--btn-w-*` 档位取宽，不强制等宽（主操作至少 `--btn-w-md`）。
2. **最小宽度而非固定宽度**：文字按钮只设置 `min-width` 档位，不设置固定 `width`；同组用等宽网格（`grid-auto-columns: minmax(var(--btn-w-sm), 1fr)`）自动取组内最长标签宽度。字体或文案变宽时整组一起变宽，文字绝不超出按钮。
3. 短标签组正常字体下会稳定落在档位上：如 `Link` / `Resolve` 同为 96px，`edit` / `delete` 同为 64px，`Rename…` 等行内操作同为 64px。
4. 移动端选择器底部按钮使用自适应等宽网格：宽度 ≥481px 时按 `auto-fit` 排布，≤480px 时固定 2 列，避免窄屏（320px）下“New project…”文字溢出。
5. 纯图标按钮保持正方形（宽 = 高：桌面 24px、触屏 36px），不参与宽度档位；必须显式添加 `.icon-only` 类。
6. 工具栏右侧按钮与长标签组（如部署密钥的 3 个按钮）允许按内容宽度并换行，避免在 1440 宽度下溢出。

### 1.6 圆角、边框与阴影

| 令牌 | 值 | 用途 |
| --- | --- | --- |
| `--radius` | `0` | 所有 UI 表面与控件：直角 |
| `--radius-marker` | `3px` | 内容标注标记：行号槽评论气泡、AI 徽标、PDF 图钉 |

- 按钮、输入框、菜单、弹窗、卡片、徽标统一 `border-radius: var(--radius)`。
- 只有覆盖在文档/PDF 内容上的标注标记使用 `--radius-marker`。
- 边框统一 1px `var(--line)`；强调态改用 `var(--accent)` 或对应语义色。
- 浮层阴影保持现状（面板/菜单/弹窗/Toast 各自的阴影），不新增模糊光晕。

### 1.7 图标

- **图标来源**：统一使用 [Remix Icon](https://remixicon.com/)（`remixicon@4.6.0`，Apache-2.0）。路径集中放在 `src/client/icons.ts`，通过 `icon(name, size, className?)` 生成内联 SVG，不在组件里手写 SVG 或使用 Unicode 字符 / emoji 作为控件图标。
- 图标颜色继承 `currentColor`，与文字居中对齐；按钮内图标与文字使用 `gap: var(--sp-1)`，不在文本里再写前导空格。
- 标准尺寸 `--icon`（14px）；行内小图标 12px（如评论气泡、树折叠箭头、下拉箭头）。
- 纯图标按钮使用 `button.icon.icon-only`：水平内边距为 4px，桌面端为 24×24 正方形，触屏端为 36×36；必须提供 `title` 与 `aria-label`。不要用 `:has(svg)` 判断图标按钮（带图标的文字按钮也会被误判）。
- 有文字标签的按钮保留文字，图标放在文字前面（如 `Link`、`Resolve`、`Reopen`）。
- 复选框统一 `14px × 14px` 直角方形：`appearance: none`，未选 `--panel-2` 底 + `--line` 边框，选中 `--accent` 底 + `--bg` 对勾；放在 24×24（触屏 36×36）的点击热区正中，视觉框四周留白相等。

**常用图标映射**

| 场景 | Remix 图标 |
| --- | --- |
| 编译 / 编译中 / 禁止编译 | `play-fill` / `loader-4-line`（带 `spin`）/ `prohibited-line` |
| 下拉箭头、面包屑分隔 | `arrow-down-s-line`、`arrow-right-s-line` |
| 新建文件 / 文件夹 / 上传 / 回收站 | `file-add-line` / `folder-add-line` / `file-upload-line` / `delete-bin-line` |
| 折叠侧栏 / 树折叠 | `sidebar-fold-line` / `arrow-right-s-line`、`arrow-down-s-line` |
| 更多操作 | `more-fill` |
| PDF 搜索 / 源码光标定位到 PDF / 缩放 / 适宽 / 全屏 | `search-line` / `focus-3-line` / `zoom-out-line`、`zoom-in-line` / `expand-horizontal-line` / `fullscreen-line`、`fullscreen-exit-line` |
| 关闭 / 确认 / 刷新 / 链接 | `close-line` / `check-line` / `refresh-line` / `link` |
| 通知 / 静音通知 | `notification-3-line` / `notification-off-line` |
| 评论 / AI / Agent | `chat-1-line` / `sparkling-line` / `robot-2-line` |
| 警告 / 文件夹 | `error-warning-line` / `folder-fill` |
| 撤销 / 重做 | `arrow-go-back-line` / `arrow-go-forward-line` |

> 许可证：`src/client/icons.ts` 顶部保留 Remix Icon 的 Apache-2.0 版权声明；新增图标时从同一版本复制路径并保留该声明。

---

## 2. 基础控件

### 2.1 按钮

**结构**

- `display: inline-flex; align-items: center; justify-content: center;`，文字与图标在高度方向居中。
- 最小高度 `--control-h`，水平内边距 8px（紧凑/面板内按钮 4px），上下内边距 2px，行高 `--lh-tight`：单行总高恰好为 `--control-h`（24px，移动端 36px）。
- **文字绝不超出按钮边界（硬约束）**：正文/弹窗按钮允许在按钮内按词折行（`white-space: normal; text-wrap: balance; overflow-wrap: break-word; max-width: 100%`），文案过长时按钮自动增高（如 36px 两行高）而不把文字挤出边框，也不通过压缩等宽网格把长文案硬塞进窄槽。
- 栏内按钮、菜单项、紧凑 20px 按钮、`.icon-only` 按钮保持 `white-space: nowrap`，依靠固定槽位或既有省略规则防止越界。
- 文字按钮宽度使用 `--btn-w-sm` / `--btn-w-md` / `--btn-w-lg` 三档作为最小宽度（`min-width`），同一短标签组等宽（见 1.5）；长标签按钮按内容自然宽度排布，不强制塞进等宽列。
- 字号 `--fs-sm`，行高 `--lh-tight`，字距 0，字重 400（主按钮 600）。
- 直角，1px 边框，默认底色 `--panel`。

**变体**

| 类名 | 外观 | 用途 |
| --- | --- | --- |
| 默认 | 面板底、线框 | 普通操作 |
| `.primary` | 强调边框 + `--accent-soft` 底 + 强调文字，600 | 每组唯一主操作 |
| `.danger` | 危险色边框/文字，悬停反色 | 删除、还原等破坏性操作 |
| `.ghost` | 透明底、透明边框，悬停显示底色 | 工具栏、面板头、行内操作 |
| `.icon` | 水平内边距 8px（面板内 4px），高度仍为 24px | 带短标签的紧凑操作 |
| `.on` | 强调边框 + 强调文字 | 开关类按钮的开启态 |

**尺寸**

- 标准：24px 高（默认、primary、danger、ghost、icon）。
- 紧凑：20px 高（`.tree-row .row-actions button`、`.msg-tools button`、`.ai-card-actions button`），组内所有按钮（包括 `.primary`）同为 20px。
- 禁止对同一组中的某一个按钮单独改 padding 或 font-size 导致高度不同。
- 禁用态统一 `opacity: .4; cursor: default`。
- 焦点态统一 1px 强调色 outline，偏移 1px。

**焦点与按压态（触屏）**

- 移动浏览器会在被触摸的元素上画一个半透明蓝色方块（`-webkit-tap-highlight-color`），与本项目的配色无关，统一在 `html, body` 上关闭。
- 触摸产生的 `:focus` 不保留浏览器默认焦点框：`:focus:not(:focus-visible)` 置 `outline: none`，键盘焦点仍走 `:focus-visible` 的强调色 outline（`:focus:not(:focus-visible):not(.is-pressed)`，排除按压中的元素，避免按下时刚产生的焦点把按压环取消掉）。
- 按压反馈由应用自绘（`src/client/press.ts`）：`pointerdown` 时给目标加 `.is-pressed`，`pointerup`/`pointercancel` 后延迟 140ms 移除，让快速点按也能被看到。
- `.is-pressed` 统一为 1px 强调色 outline、偏移 -1px（画在目标内侧，不与滚动容器里的相邻行相撞）；按钮、树行、历史行、日志行、评论卡片、对话选项另加 `--accent-soft` 底色与强调色边框。
- 危险按钮按压时保持危险色（`--danger`），不改成强调色。
- 只处理触摸与触控笔（`pointerType` 为 `touch`/`pen`）；鼠标仍走 `:hover` / `:active`。
- 可按压元素清单集中在 `press.ts` 的 `PRESSABLE`，新增可点击的行或卡片时需要一并加入。

### 2.2 输入框、下拉框、文本域

- 三者统一 1px `--line` 边框、直角、`--panel-2` 底色、`--text` 文字、`--fs-sm` / `--lh-normal`。
- 单行输入框、下拉框高度 `--control-h`（24px），`line-height: calc(var(--control-h) - 2px)`（22px）使文字在高度方向居中；树行重命名输入框 20px 高对应 18px 行高，触屏 36px 高对应 34px 行高。
- 下拉框右侧保留 24px 内边距放箭头；箭头颜色使用 `--dim`（`#7982a9`）。
- 文本域上下内边距按 `(控件高度 - 2px 边框 - 行高) / 2` 计算（桌面 2px、触屏 5px），左右 8px，`min-height: var(--control-h)`，多行时自然增高；单行时文字与相邻 24px 按钮垂直居中。
- 占位文字统一 `--muted`。
- 在对话框行、分享面板、回复行中，输入框/下拉框/按钮必须同高（24px）。

### 2.3 菜单

- 容器四边内边距 4px，1px 边框，`--panel` 底。
- 菜单项高度 `--control-h`（24px），左右内边距 8px，项间距 8px，字号 12px。
- 分组标题 11px / 600 / 大写 / `.08em`，颜色 `--dim`，四边内边距 8px。
- 分隔线上下外边距 4px。
- 菜单项悬停底色 `--panel-2`。

### 2.4 弹窗与气泡

- 弹窗四边内边距 12px，元素间距 12px，内部卡片四边内边距 12px；操作区横跨弹窗宽度、间距 8px。
- **操作区按钮布局（左 cancel / 右 confirm）**：
  - 一个弹窗只能有一行操作区，放在最后，取消/关闭类按钮在左，确认/主操作在右，中间用 `margin-right: auto` 留白；不要把整组按钮挤到右侧。
  - 顺序固定为「先取消、后确认」，与 1.5 的视觉层级一致：`Cancel` / `Close` / `Back` 在左，`Save` / `Label` / `Create…` / `Proceed` 等主操作在右；危险确认按钮也落在右侧主操作位。
  - 只有一个按钮（如纯 `Close` / `OK` / `Continue`）时靠右放置，不需要留白。
  - 操作区属于弹窗级，不放进行文区块；区块内的并列操作（如 Deploy key 的 `Copy key` / `Copy instructions for your agent` / `Test connection`，或 Agent 弹窗里的 `Launch Agent` / `Open Chat`）各自留在所属区块内，不适用左右分离规则，仍按内容宽度右对齐并可换行。
  - 实现上用 `.dialog .actions`：flex 铺满（`align-self: stretch`），`justify-content: flex-end` + `flex-wrap: wrap`，当子元素 ≥2 个时首个按钮 `margin-right: auto`；窄屏下长文案主操作按钮自动折到下一行右侧（或按钮内两行居中），禁止强制 2 列等宽网格把长主按钮压窄导致文字外溢。不要为单个弹窗新增平行的 footer 类名。
- 标题 `h2`：14px / 600 / 大写 / `.08em` / `--accent`。
- 分组标题 `h3`：11px / 600 / 大写 / `.08em` / `--dim`。
- 正文 12px / 1.5。
- 评论/AI 气泡宽度 340px，四边内边距 8px，元素间距 8px。
- 气泡操作区按钮与回复框同高 24px。

### 2.5 标签、徽标与计数

- 大写标签：11px / 700，字距 `.06em`–`.08em`，高度 16px，水平内边距 4px，直角。
- 计数徽标：11px，最小宽 14px，高 14px，水平内边距 4px，直角；默认 `--accent-soft` 底 + `--accent` 字；错误 `--danger` 底 + `--bg` 字；警告/AI `--yellow` 底 + `--bg` 字。
- 注释标记与 PDF 图钉：使用 `--radius-marker`，字号 `--fs-xs`。
- 行号槽标注标记：评论列宽 `--gutter-comment-w`，气泡图标 `--marker-icon`（12px），标记撑满整列 × 行高作为热区并由 flex 在行内垂直居中（不写固定 `margin-top`）；AI 列宽 `--gutter-ai-w`，编号徽标高与最小宽 `--marker-size`（16px）、直角 3px、`--ai` 底 + `--ai-ink` 字，与 `.ai-badge`、PDF AI 图钉同一高度。

---

## 3. 布局与组件

### 3.1 顶栏与状态栏

- 顶栏高 `--toolbar-h`（32px），左右内边距 8px，间距 8px；所有按钮 24px 高。
- 移动端顶栏只保留品牌、面板切换、项目名、编译按钮组和 `⋯`（More actions）按钮；People（协作者）、History、Label version、Git…、Agent…、Share…、PDF size & speed…、Download… 全部收进 `⋯` 菜单，保证桌面端所有入口在手机端仍可达。
- 品牌字 12px / 700 / `.06em` / `--accent`。
- 项目标题 12px / 600；可重命名时悬停显示线框，点击打开标准重命名弹窗（输入框 + Cancel / Rename），不在工具栏内嵌编辑输入框。
- 编译按钮与下拉按钮为同一组，等高、拼接处无重复左边框。
- 在线头像 24px × 24px 方形（与工具栏按钮同高）；`me` 用 outline 标记；agent 使用相同方形轮廓与 Remix `robot-2-line` 图标。
- 移动端协作者头像收进顶栏 `⋯` 菜单的 People 区：每行 24px 头像 + 名字 + 当前文件，名字优先完整显示（仅超长时省略），文件地址占用剩余宽度并优先省略；点击后跳转到该协作者光标并自动切到编辑器；有协作者在线时 `⋯` 按钮右上角显示 `--dot` 绿色方块提示。
- 状态栏高 `--statusbar-h`（32px），字号 12px，颜色 `--dim`，间距 8px。
- 移动端状态栏按优先级收缩：隐藏 `you:` 标签（名字输入框缩为 60px）和占位 spacer（用 `margin-left: auto` 右对齐），编译状态改用短文案（`compiled HH:MM` / `up to date HH:MM`，24 小时制），连接与编译信息过长时省略，光标 `Ln X, Col Y` 与名字输入框始终完整显示；≤340px 时连接状态只保留状态点。
- 状态点统一 `--dot`（8px）方块。
- 状态栏内名字输入框高 24px（`--control-h`），字号 12px。

### 3.2 面板头与 Tab 栏

- 高度统一 `--bar-h`（32px），背景 `--panel`，底部 1px 分隔线；移动布局下按钮为 36px，栏高同步提升到 44px（36px + 上下各 4px 留白），保持桌面端「栏内嵌按钮」的比例关系，不让按钮贴满栏高。
- 面板头左右内边距 8px，间距 4px；标签 11px / 600 / 大写 / `.08em` / `--dim`。
- 顶栏最左侧保留常驻的侧栏开关图标按钮（VSCode 式 Primary Side Bar 切换）：`.tree-toggle.icon-only`，纯图标 `sidebar-fold-line`（展开时，`.on` 强调态）/ `sidebar-unfold-line`（收起时），尺寸 24×24（≤900px 移动端同样可通过顶栏图标或 `Files` 面板访问，平板与桌面 901–1200px 收纳区间永不隐藏该按钮）。
- 侧栏收起/展开入口统一收敛到顶栏常驻 `.tree-toggle` 按钮与快捷键 `Ctrl+B`（展开态也可点 Files 面板头内的折叠按钮收起）。**不在编辑器面板头重复放置第二个展开图标按钮**，避免同一动作出现两个相同图标造成冗余。
- 面板头按钮桌面端高 24px（与工具栏按钮、Tab 同高），字号 11px、水平内边距 4px，避免窄侧栏被挤出；编辑器面板头的 Authors / Spell / Vim 最小宽 64px，纯图标按钮 24×24px（窄栏容器 ≤520px 下 Authors/Spell/Vim 按内容宽度紧凑排布，左内边距 4px，把空间留给文件名）。
- 编辑器面板头右侧依次是 Undo / Redo（纯图标按钮，撤销 `arrow-go-back-line`、重做 `arrow-go-forward-line`，与同栏按钮同高）、Authors / Spell / Vim；Undo / Redo 跟随编辑器历史（按人撤销，不会撤掉协作者的改动），没有可撤销的内容时置灰。
- **Authors 图例副行与 2 倍原高**：编辑器面板头采用「主行 `.pane-head-main` + 副行 `.pane-head-sub`」的定高结构。主行始终单行不换行，高度恒为 `--editor-bar-h`（桌面与宽屏平板 >900px 为 32px，≤900px 布局为 44px）；点击 `Authors` 开启图例时给面板头加 `.showing-authors`，副行显示作者图例 chips（含分隔线），其高度也**严格等于 `--editor-bar-h`**，因此总高度精确变为 **2 倍原栏高**（桌面/iPad 横屏 32×2=64px，竖屏移动布局 44×2=88px），关闭后立即回到 1 倍。窄栏（容器 ≤520px）下 `EDITOR` 标签自动隐藏并收窄开关内边距，使 `Authors` 开启后第一行文件名仍可读、按钮不溢出。
- 手机端点 Undo / Redo 不得让编辑器失焦（否则软键盘收起、光标丢失）：动作在 `pointerdown` 上执行并阻止默认行为，`click` 不再重复执行。
- 查看器 Tab：桌面端高 24px（与按钮同高，在 32px 栏内垂直居中），字号 12px，左右内边距 8px，非激活 `--dim`，激活 `--text` + 底部 2px 强调色；移动布局下 Tab 与工具按钮均为 36px，Tab 栏上下各留 4px、网格行距 `--bar-row-gap`（4px），轨道分配见 4.3。
- Tab 内工具按钮统一 24px 高，图标 14px，间距 4px；缩放读数 11px。

### 3.3 文件树

- 行高 24px（移动布局 40px，行内操作按钮 36px，上下各留 2px），内部间距 4px。
- 文件类型标签宽度 26px，字号 11px，颜色 `--dim`；不同扩展名沿用现有语义色。
- 树行操作按钮 20px 高、字号 12px、水平内边距 4px。
- 重命名输入框高 20px（触屏 36px）。
- 在线点统一 `--dot`（8px）方块。
- 移动布局（≤900px）下文件树可横向滚动查看完整长文件名：行宽为 `max-content`（至少 100%），文件名不截断；行内操作按钮吸附在视口右侧。桌面端保持省略号与 `title` 提示。

### 3.4 项目选择器

- 各区块（头部、列标题、列表、底部）四边内边距统一为 12px（`--picker-gutter`）。
- 头部标题 14px / 600 / 大写 / `.08em` / `--accent`；辅助信息 11px / `--dim`。
- 分段切换按钮 24px 高，选中态强调边框 + `--accent-soft` 底。
- 面包屑按钮 24px 高，水平内边距 4px。
- 列表行四边内边距 8px，列间距 8px；分组标题四边内边距 8px、上外边距 8px；单元格 11px / 500 / `--dim` 且左对齐（`button.picker-row` 显式 `justify-content: flex-start`，避免按钮默认居中）。列标题行水平内边距同样为 8px，与数据行对齐。
- 行内操作按钮字号 12px、水平内边距 4px、高 24px，排在固定 268px（`--picker-actions-w`）槽位内，均分槽宽并右对齐；表头行水平内边距与数据行一致（8px）且预留同宽槽位，保证各列像素级对齐。
- 项目选择器列数随宽度分档：>1200px 显示全部 7 列（Name / Size / Last edit / Created / Editing / Owner / Access）；901–1200px 保留 Name / Size / Last edit / Editing 四列；641–900px 保留 Name / Last edit 两列 + 右侧 268px 操作槽；≤640px 改为卡片布局，长项目名单行中间省略，右上角 `⋯` 展开 36px 高等宽操作按钮。
- 底部操作按钮桌面端最小宽 128px、24px 高；移动端统一 36px 高，按自适应等宽网格排布（≤480px 为 2 列）。

### 3.5 评论、AI 标注与聊天

- 顶部工具条最小高 32px，控件同高 24px，按四轨栏网格布局；窄屏（≤400px）两行排布时上下内边距各 4px、行距 `--bar-row-gap`（见 4.3）。
- 列表四边内边距 8px，卡片间距 8px。
- 卡片四边内边距 8px，内部间距 8px。
- 消息头字号 11px；时间 11px / `--dim`；消息操作按钮 20px 高、最小宽 64px、字号 12px。
- 评论卡片头部 Link / Resolve 按钮同为 96px 宽；弹窗/气泡操作区按钮宽度见 1.5 与 2.4（左右分离的取消与主操作各自取宽）。
- AI 徽标：11px / 700，高 16px，`--radius-marker`，`--ai-soft-strong` 底、`--ai` 字。
- AI 卡片操作按钮统一 20px 高、最小宽 64px、字号 12px；`Send` 主按钮不额外改 padding。
- 回复与聊天发送按钮宽 64px。
- AI 预设下拉框沿用标准下拉框箭头与 24px 高度，仅把底色改为 `--bg`。
- 聊天发送框与发送按钮底部对齐，单行同高 24px；底部输入区四边内边距 8px，整体高度由内容与内边距自然撑开（桌面 41px、移动 53px），不按 32/44 栏高约束。
- 评论卡片选择框 14px，与卡片头部同行垂直居中；`Prompt` 按钮在无选中时禁用，文案显示 `Prompt (N)`。
- Prompt 对话框沿用标准弹窗（wide）内边距 12px、元素间距 12px：预设行由下拉框与等宽按钮组构成；指令文本域占满宽度；预览折叠在 `<details>` 内，不单独设置滚动区域；底部操作按钮同组等宽（移动端 2×2 网格）。

### 3.6 PDF 查看器

- 查看器底色 `--viewer-bg`，纸张 `--paper`。
- 搜索条内输入框与按钮同高 24px；计数 11px。
- 评论图钉 / AI 图钉使用 `--radius-marker`，不参与 24px 控件高度约束（`min-height: 0`）；AI 图钉高度取 `--marker-size`（16px），与行号槽 AI 徽标一致。
- 空状态标题 14px / `--dim`；重试按钮间距 8px。
- 位置记忆：源码按项目 + 文件在 `localStorage` 记录光标偏移与滚动位置（`texwerk-pos:<project>:<file>`），切文件时保存、刷新后恢复；编译 PDF 按项目记录视口顶部页号与页内比例（`texwerk-pdf-pos:<project>`），在 fit-width 布局稳定后恢复。SyncTeX、评论、日志等显式跳转优先于恢复；写入做 120ms 防抖，并在 `pagehide` / 页面隐藏时立即落盘。

### 3.7 文本截断：中间省略

- **规则**：名称类文本（文件名、路径、项目名、Tab 名、标题）放不下时，从**中间**截断，保留头尾：`附录_公式推导…参数表.tex`，而不是 `附录_公式推导与参数…`。
- **理由**：文件名最有用的信息在两头——开头说明是什么，结尾（`.tex` / `.pdf`）说明是什么类型；尾部省略会先把扩展名丢掉。
- **实现**：统一走 `src/client/truncate.ts` 的 `fitMiddle()` / `fitMiddleAll()`，不要在各个组件里各写一套；完整文本保留在元素的 `title` 上，CSS 的 `text-overflow: ellipsis` 只作兜底（窄到连头尾都放不下时）。
- **已推广到的位置**：文件树行、编辑器面板头的路径、PDF Tab 的文件名、项目选择器的项目名、菜单里"某人正在编辑的文件"、历史面板的文件徽标与时间线里的文件列表。
- **例外**：正文、状态提示、引用键等不是名称的文本仍用普通尾部省略。
- 手机端历史面板的文件徽标最多两行，超出两行时同样从中间截断。

### 3.8 Toast 与遮罩

- Toast 四边内边距 8px，字号 12px，顶部位置与顶栏留出 8px。
- 遮罩使用 `--scrim` / `--scrim-strong`；不新增模糊或渐变。
- 拖放提示字号 14px，强调色边框与文字。

### 3.9 历史面板（History）

- 宽屏：左侧 320px 的时间线列表 + 右侧的变更详情（文件徽标行、操作栏、diff）。
- 时间线里的一行 = 一次改动的时间、文件数、参与者、文件列表；文件列表在宽屏单行省略、在移动端最多两行（`-webkit-line-clamp`）。
- 标签行（LABEL）黄底显示，消息在前，作者与时间在后。
- 文件徽标（`EDIT` / `ADD` / `DELETE` / `ADD+DELETE`）先写文件名、再写灰色目录，长路径先被截断的是目录而不是文件名；移动端只显示文件名。
- 移动端的文件徽标里文件名最多占两行；超过两行时从中间截断，保留开头和结尾（`附录_公式推导…参数表.tex`），只有一行时文字在徽标中间居中。
- 移动端（≤900px）是两屏流程：先是占满屏幕的时间线，点一条进入变更详情，详情页顶部有返回按钮（`‹ History`），底部是操作栏（还原文件 / 还原项目），中间是 diff。
- 移动端时间线行右侧有 `›` 箭头（桌面端隐藏）；操作栏按钮在移动端等宽铺满，最小高度 36px。

---

## 4. 响应式与触控

### 4.1 移动端专用数值

移动布局（≤900px）只放大控件高度与热区，字号沿用桌面三档，并按整行/整组一起切换，不能只放大其中一个控件（例如评论工具条的 `Open` 下拉框、`Prompt` 按钮、开关必须同高同字号）。优先复用桌面令牌；只有触屏输入字号无法复用现有档位时，才新增 `--fs-touch` 这一档。

| 项目 | 桌面 / 宽屏触屏 | 移动端（≤900px） | 取值来源 |
| --- | --- | --- | --- |
| 间距 | 4 / 8 / 12px | 4 / 8 / 12px（不变） | `--sp-1` / `--sp-2` / `--sp-3` |
| 标准控件高度（按钮、输入框、下拉框、Tab、菜单项、复选框热区） | 24px | 36px | `--control-h` → `--control-h-touch` |
| 栏高（顶栏、面板头、Tab 栏、评论/AI/Chat 顶部工具条） | 32px | 44px = 36px + 上下各 4px（Tab 栏含 1px 底边为 45px；换行每多一行 +36px +4px） | `--control-h-touch` + `--sp-1 × 2` |
| 树行 | 24px | 40px = 36px + 4px（行内操作按钮 36px，上下各 2px） | `--control-h-touch` + `--sp-1` |
| 历史面板 | 时间线行自适应 / 面板头 32px | 时间线占满一屏；变更详情头 44px（返回按钮 36px）；底部操作栏按钮 36px 等宽 | `--control-h-touch` |
| 状态栏 | 32px，名字输入框 24px | 32px，名字输入框 24px（不变，保持底栏紧凑） | `--statusbar-h` / `--control-h` |
| 按钮 / 下拉框 / Tab / 菜单项字号 | 12px | 12px（不变） | `--fs-sm` |
| 菜单项高度 / 字号 | 24px / 12px | 36px / 12px（菜单内下拉框同步 12px） | `--control-h-touch` / `--fs-sm` |
| 顶栏导航下拉 | — | 36px 高 / 12px 字号 | `--control-h-touch` / `--fs-sm` |
| 文本输入框 / 文本域字号 | 12px | 16px（仅触屏，防 iOS 自动缩放） | `--fs-touch`（唯一新增档位） |
| 按钮宽度 | 64 / 96 / 128px | 沿用 64 / 96 / 128px；底部按钮用等宽网格自适应 | `--btn-w-sm` / `--btn-w-md` / `--btn-w-lg` |
| 图标 / 复选框 | 14px | 14px（图标按钮与复选框热区 36×36） | `--icon` / `--control-h-touch` |
| 行号槽标注标记（评论气泡 / AI 徽标） | 列宽 20 / 24px，标记 12 / 16px | 列宽不变；热区随行高放大（约 20×26 / 24×26），AI 徽标另加 4px 透明外扩；不套用 36px 最小高度，避免相邻行热区重叠 | `--gutter-comment-w` / `--gutter-ai-w` / `--marker-icon` / `--marker-size` |
| 圆角 | 0（标记 3px） | 不变 | `--radius` / `--radius-marker` |

### 4.2 规则

- 主断点为 900px（窄屏单面板）与 640px（手机底栏/底部弹层）；另设中等桌面收纳区间 901–1200px（只收拢顶栏次要按钮进 `⋯` 菜单并压缩查看器 Tab 宽度，不放大控件高度），避免 901–1150px 出现按钮裁切；宽屏触屏（>900px，如 iPad 横屏）继续使用桌面数值，不套用移动端放大。
- 顶栏不换行（宽度不足通过 901–1200px 收纳进 `⋯` 菜单解决）；面板头、查看器 Tab 栏、评论/AI 工具条、历史详情操作栏采用下节 4.3 的显式 CSS Grid 栏网格换行，栏内 `overflow: visible`，任何按钮、Tab 或缩放/全屏工具不得被 `overflow: hidden` 直接裁掉。
- 触屏设备（`pointer: coarse` 或 `hover: none`）常显文件树行尾 `⋯` 与评论 `edit/delete` 操作，不依赖鼠标悬停；评论/AI 工具条的复选框标签热区与 Chat 铃铛按钮高度统一不小于 36px。
- 菜单支持 `ArrowUp` / `ArrowDown` / `Home` / `End` 键盘导航，`Escape` 关闭后焦点返回触发按钮；菜单定位同时参考 `visualViewport` 的偏移与可视高度，软键盘弹出时不被键盘遮挡。
- 移动端放大是整行/整栏行为：栏高 44px 时，栏内按钮、下拉框、Tab、开关都取 36px 高，文字统一 12px；不允许同栏出现一个 36px、另一个 24px，或按钮 12px 而下拉框 16px 的混用。
- 树行 40px 时，行内操作按钮 36px，上下各留 2px；容器四边内边距仍只用 4 / 8 / 12 三档，不新增间距档。
- 触屏（`pointer: coarse`）的文本输入框/文本域使用 `--fs-touch`（16px）防止 iOS 自动缩放；按钮、下拉框、Tab、菜单项、状态栏保持 12px。`select` 不随输入框放大。
- 弹窗、菜单、项目选择器等触控浮层按钮沿用 36px 高；移动端底部主操作按钮 36px。
- 移动端 Tab 与工具按钮允许换行，但不得超出视口宽度；≤340px 时顶栏品牌只保留返回箭头，为项目名和 `⋯` 按钮留出空间。
- 壳层宽度固定为视口（`.shell` 使用 `grid-template-columns: minmax(0, 1fr)`，`.body` 设 `min-width: 0`），长内容在各自滚动容器内滚动，不撑宽整页（`document.documentElement.scrollWidth` 永远 ≤ 视口宽 + 1px）。
- **分割线网格对齐（硬约束）**：
  - 所有横向栏分割线必须落在统一的栏高网格整数倍上：桌面与 >900px 宽屏平板基线为 **32px**（`--bar-h`），≤900px 移动布局基线为 **44px**（36px 控件 + 上下各 4px）。栏的 `box-sizing` 计算后的总高度（含或不含边框必须统一）必须精确等于步距的 1 倍或 2 倍，不允许出现 45px、61px、85px 这类偏离网格的高度。
  - 同一横向行并排的多栏面板头（如桌面/平板的 Files 面板头、编辑器面板头、查看器 Tab 栏）底部分隔线 **Y 坐标必须完全相同**。因此桌面分栏（>900px）下查看器 Tab 栏永远是 **单行 32px**，不允许因分栏宽度 <480px 把工具组挤到第二行；窄栏空间不足时 Tab 轨（`.tabs-track`）横向滚动。
  - 栏底分割线使用 `box-shadow: inset 0 -1px 0 var(--line)` 绘制，使其不额外吃掉行高；内部子行分隔线使用 `box-shadow: inset 0 1px 0 var(--line)` 并计入固定行高内，保证内外线都在网格线上。
  - **多行复合栏的子行必须 `gap: 0` 紧排**：`.editor-pane-head` 等改为纵向 flex 的复合栏必须显式写 `gap: 0`，覆盖通用 `.pane-head { gap: var(--sp-1) }` 的横向按钮间距，否则子行会被额外缝隙下推（如 32 变 68px）偏离网格并溢出容器。例如开启 Authors 时主行占 32–64px、副行占 64–96px，主/副行交界线画在 `.pane-head-main` 底部（`inset 0 -1px 0`，与 Files 面板头底边和查看器 Tab 栏底边落在同一物理像素行），副行自身不再重复绘制顶部内线（避免 `inset 0 1px` 比邻接栏底边低 1px 的错位）。
  - ≤900px 移动布局下：单行栏高度精确为 **44px**；开启 Authors 的编辑器面板头、带完整 PDF 工具组的查看器栏（`.tools-on-row-2`）为规整的两行，高度精确为 **88px**（两行各 44px、行间距 0），内部线与底部分隔线都落在 44px 网格上。
  - 非模态 Toast 通知设置 `pointer-events: none`，只作视觉提示，不遮挡也不拦截工具栏按钮点击。
- **超宽内容横向滚动（硬约束）**：
  - 页面级永不横向滚动；内容超出视口/面板宽度时，必须在**所属组件自身的滚动容器内支持横向滚动**，而不是强行折行破坏排版或把内容裁死无法查看。
  - **代码编辑器与历史 diff**：默认关闭软换行（不启用 `EditorView.lineWrapping`），长公式、长代码行在 `.cm-scroller` 内横向滚动（VSCode 默认行为，行号与真实行一一对应）；用户在 Settings 中开启「自动换行」后按编辑器宽度折行、不再横向溢出（见 3.10）。
  - **Tab 轨与工具轨**：`.tabs-track`（Tab 条）和移动端 `.viewer-tabs .tools` 设为 `overflow-x: auto`（隐藏滚动条保持栏高整齐），放不下时横向滑动查看，不撑高栏。
  - **原始日志与代码块**：`.log-raw`（`width: max-content` + `white-space: pre`）、`.dialog pre.cmd` 保留原始排版并在容器内横向滚动。
  - **作者图例、文件标签、面包屑与文件树**：`.authors-legend` / `.pane-head-sub`（Authors 图例行）、移动端 `.history-files`、`.picker-trail`（面包屑）、`.tree` 均支持横向滑动查看超长列表，不裁切不可用部分。
- 新增移动端数值前先检查能否由现有令牌组合得到（如 44 = 36 + 4 × 2、40 = 36 + 4）；确实不够时一次只加一档，并同步更新 1.2 / 1.4 与本节表格。

### 4.3 栏网格系统（多栏与栏内换行）

所有可能换行的栏使用同一套显式 **CSS Grid 轨道模型**，禁止依赖 `<span class="spacer">` 在 `flex-wrap` 里随机占位——flex 换行会把 `MAIN` 徽标掉到与文件名不同的行、把按钮组拆散到半行中间。统一规则如下：

**栏网格令牌（`--bar-*`）**

| 令牌 | 取值 | 用途 |
| --- | --- | --- |
| `--bar-gutter` | `var(--sp-2)`（8px） | 所有栏的水平内边距（左侧第一列起点 = 右列终点对齐线） |
| `--bar-gap` | `var(--sp-1)`（4px） | 同一功能组内控件的列间距（如 `label` ↔ `path` ↔ `MAIN`） |
| `--bar-section-gap` | `var(--sp-2)`（8px） | 栏内两个独立功能组之间的间距（如 Undo/Redo 组 ↔ Authors/Spell/Vim 组） |
| `--bar-row-gap` | `var(--sp-1)`（4px） | 栏换行后相邻两行之间的行距 |

**各栏轨道分配**

1. **编辑器面板头 `.editor-pane-head`**（主行 `.pane-head-main` + 可选副行 `.pane-head-sub`）
   - 主行高度固定 `--editor-bar-h`（默认 `--bar-h` 32px；≤900px 为 44px），内部 flex 单行不换行：左侧 `.pane-head-id`（`EDITOR` + 路径 + `MAIN` 徽标）弹性收缩，右侧 `.pane-head-actions`（Undo/Redo 组 + Authors/Spell/Vim 组）贴右。编辑器面板头不再重复放置侧栏展开按钮（侧栏开关统一由顶栏常驻 `.tree-toggle` 承担）。
   - 点击 `Authors` 显示副行 `.pane-head-sub`，副行高度同样为 `--editor-bar-h`，顶部 1px `--line` 分隔线，总高严格为 2 倍原栏高。
   - 容器宽度 ≤380px 隐藏装饰性 `EDITOR` 标签；≤520px 开关按钮按文字宽度紧凑排布，保证按钮不越界。

2. **查看器 Tab 栏 `.viewer-tabs`**（两个 DOM 区：`.tabs-track` + `.tools`）
   - 基础两轨：`grid-template-columns: minmax(0, 1fr) auto`，`.tabs-track` 在第一轨内整齐排列 Tab（允许在轨内折行左对齐），`.tools` 在右上轨 `justify-self: end`。
   - 容器宽度 ≤480px：`.tabs-track` 独占第一行全宽（5 个 Tab 在同一行完整排开），`.tools` 固定放到第二行右侧右对齐；工具按钮数量变化只改变自身宽度、不改变所在行槽位，避免读数缩放时全屏按钮跳动。
3. **评论 / AI / Chat 顶部工具条 `.comments-bar`**（四轨 `[select] [action] [1fr 弹性区] [switch]`）
   - 宽度充足：第一轨筛选下拉、第二轨主操作（`Prompt` / `Send All`）、第三轨弹性留白（`spacer`）、第四轨开关（`.comments-toggle`）贴右。
   - 视口 ≤400px（或窄容器 ≤360px）：切换为两轨，第一行 `select` 左对齐 + 主操作按钮右对齐（主操作始终贴右对齐线，不紧贴下拉框），第二行开关 `.comments-toggle` 全宽左对齐；`spacer` 隐藏不占格。
   - Chat 顶栏只有标题与铃铛：固定两轨 `minmax(0,1fr) auto`，铃铛始终在右上角第一行。
4. **历史详情栏**：详情头（返回按钮 + 标题副标题）为两轨 `auto minmax(0,1fr)`；移动端底部还原操作栏为 `repeat(2, minmax(0,1fr))` 等宽两轨。
5. **容器查询使用约束**：`container-type: inline-size` 的栏**只能用 `@container` 移动其子元素的轨道位置**，栏自身的 `grid-template-columns` 必须通过 `@media` 视口查询设置（CSS 规范禁止容器查询选择容器自身）。



### 3.10 全局偏好设置（Settings）与浅色主题

- **入口与快捷键**：
  - 顶栏右侧常驻纯图标齿轮按钮 `.settings-btn`（`settings-4-line` 图标，24×24）；在紧凑收纳区间（901–1200px）与移动布局（≤900px）下，顶栏齿轮隐藏，统一从 `⋯` 菜单的 `Settings…`（右侧附 `Ctrl+,` 提示）进入，避免顶栏按钮拥挤。
  - 项目选择页 `.picker-head` 右侧常驻齿轮按钮 `.picker-settings-btn`，未打开项目时也能配置主题与换行。
  - 全局快捷键 `Ctrl+,`（Mac 为 `Cmd+,`）在项目选择页与编辑器内均可直接打开 Settings；`Esc` 关闭并返回焦点。
- **语言切换（Language：`中文` / `English`）**：
  - Settings 弹窗内提供独立的「语言 / Language」分段按钮（`.settings-lang-group`，`settings-lang-zh` / `settings-lang-en`），选项标签固定用各自语言自名称（`中文` / `English`）以便识别。
  - 语言偏好存在 `prefs.lang`（`'zh' | 'en'`），未显式保存过偏好时默认跟随浏览器语言（`navigator.language` 以 `zh` 开头默认中文，否则英文）；切换后写入 `localStorage` 与 Cookie 并更新 `<html lang="zh-CN" | "en">` 与 `data-lang`。
  - 切换语言后**整个界面即时重译**（无需刷新）：Settings 弹窗内标题、分组、按钮、开关说明全部立即改为目标语言；主界面顶栏、面板头、Tab 栏、菜单、状态栏、History、评论、项目选择器等通过 `src/client/i18n.ts` 的词典与模板规则同步切换；中英文来回切换必须可无损还原英文原文。
  - 代码与文档正文、LaTeX 源码、PDF 渲染文本、日志原文、文件名与路径**绝不翻译**（`.cm-content`、`.log-raw`、`.textLayer`、`.picker-name`、`.path`、`.fname` 等由 `i18n.ts` 的跳过选择器保护）；菜单中新建后插入的动态文案由 MutationObserver 增量翻译。
  - 中文环境下各按钮、菜单项文字不得溢出按钮区域（遵循 2.1 硬约束）；长按钮文案优先用简洁中文，而不是塞入冗长句子。

- **配置弹窗 `.settings-dialog`**：
  - 设置项**即时生效并自动保存**（无需「保存」步骤）：底部操作区左侧为「恢复默认」，右侧为 `.primary`「完成」，右上角提供关闭图标按钮。所有选项按钮文字遵循 2.1 防溢出规则（`white-space: normal; overflow-wrap: break-word; max-width: 100%`），开关描述文字可折行。
  - 单选类配置（如主题 Dark / Light）使用 `.seg-control` 分段按钮组（`role="radiogroup"`，选中项 `.active` 高亮）；布尔类配置（如自动换行）使用 `.switch-row` 自绘开关，开启态为实心 `--accent` 轨道 + 白色滑块，关闭态为 `--panel-2` 轨道 + `--dim` 滑块，保证轨道与滑块在两种主题下均有清晰对比。
- **本地持久化**：偏好存储在 `localStorage['texwerk-prefs']`，并同步写入同名 host-only Cookie（与 `texwerk-name` 同理，防止宿主换端口重启后 localStorage 丢失导致偏好重置）。切换主题通过给 `<html>` 设置 `data-theme="dark" | "light"` 与 `color-scheme` 实现；打开自动换行时给 `<html>` 加 `.word-wrap-on`。
- **浅色主题令牌规则**：
  - 浅色主题只在 `:root[data-theme="light"]` 下覆盖颜色令牌，不改变字号、间距、栏高、圆角等几何令牌；组件禁止写死 `#16161e`、`rgb(22 22 30 / …)`、`rgb(255 255 255 / 2.5%)` 这类只在深色下成立的硬编码色值，统一使用 `--bg`、`--panel`、`--panel-2`、`--line`、`--scrim`、`--shadow-*`、`--active-line-bg`、`--sel-bg`、`--diff-add-*`、`--diff-del-*` 令牌。
  - 彩色底徽标（如错误/警告计数徽标）上的文字统一使用 `--badge-ink` 或浅色下明确的 `#ffffff`（配深化的 `--danger` / `#9a6700` 底色），不得使用随主题变浅的 `var(--bg)` 作彩色徽章文字色。
  - CodeMirror 的语法高亮（深色 `tokyo` / 浅色 `tokyoLight`）与 `EditorView.theme({}, { dark })` 放在 `Compartment` 中随主题 `reconfigure`，无需销毁编辑器或丢失撤销栈、光标位置；面板、补全浮层、搜索框、折叠占位符统一样式强制引用 `var(--panel)` / `var(--text)` 等令牌，避免 `cm-light` 默认灰蓝配色混入。History diff（`unifiedMergeView`）同样跟随当前主题。
- **自动换行（Word wrap）规则**：
  - 默认**关闭**：代码编辑器和 History diff 保持原生横向滚动（`EditorView.lineWrapping` 不启用），长公式与代码行不折行。
  - 开启后通过 `Compartment` 动态注入 `EditorView.lineWrapping`，即时作用于当前打开的代码编辑器与 History diff，无需刷新或重开文件；关闭后恢复横向滚动。开启自动换行属于用户显式偏好，是「超宽代码横向滚动」规则的豁免场景（此时内容宽度不超出容器，不产生横向滚动条）。

---

## 5. 检查清单（新增/修改 UI 时）

- [ ] 只使用 `:root` 中的字号、间距、高度、颜色令牌；间距只用 `--sp-1` / `--sp-2` / `--sp-3` 三档。
- [ ] 容器四边内边距一致，不出现 `8px 12px` 这类上下与左右不等的写法（定高栏与控件内部对齐除外）。
- [ ] 嵌套层级节奏一致：外层 12px、内层容器/行/卡片 8px、紧凑行内 4px。
- [ ] 按钮默认 24px 高；紧凑组全部 20px 高；组内没有混高。
- [ ] 同一组文字按钮等宽，宽度取自 `--btn-w-sm` / `--btn-w-md` / `--btn-w-lg` 三档；弹窗操作区左右分离的取消与主操作各自取宽（见 2.4）。
- [ ] 弹窗操作区只有一行、位于底部：取消/关闭在左、确认/主操作在右，中间留白；不把整组按钮挤在右侧，不为单个弹窗新增平行 footer 样式。
- [ ] 同一行的输入框、下拉框、按钮高度一致。
- [ ] 单行文字在按钮、输入框、下拉框、菜单项、Tab 中垂直居中（按钮用 flex 居中；输入框/下拉框行高等于内高；文本域按行高计算上下内边距）。
- [ ] 小字（11px）使用 `--dim` 而非 `--muted`。
- [ ] 新图标取自 Remix Icon（`remixicon@4.6.0`，路径集中到 `src/client/icons.ts`），不手写 SVG / 不用 emoji；单色、14px，与文字居中对齐；纯图标按钮有 `title` / `aria-label`。
- [ ] 圆角使用 `--radius`（UI）或 `--radius-marker`（内容标注）。
- [ ] 移动布局（≤900px）下同一栏/同一组控件整体取移动端数值：控件 36px、栏 44px、文字 12px；宽屏触屏保持桌面 24px / 32px。
- [ ] 触屏文本输入框/文本域使用 `--fs-touch`（16px）；按钮、下拉框、Tab、菜单项保持 12px，不单独放大某一个控件。
- [ ] 未在 TS 中写死颜色、字号、高度；样式回到 `style.css`。
- [ ] 名称类文本（文件名、路径、项目名）放不下时从中间截断并保留头尾，且走 `truncate.ts` 的 `fitMiddle()`，完整文本留在 `title` 上（见 3.7）。
