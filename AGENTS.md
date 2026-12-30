# AGENTS.md

面向在本仓库工作的 AI 编码代理。开始改动前先读本文件；UI 相关改动还必须读 `docs/ui-guidelines.md`。

## 项目概览

TeXWerk 是一个自托管的协作 LaTeX 编辑器：`src/server` 是 HTTP + WebSocket 服务端（Yjs CRDT，每个项目一个 `Y.Doc`），`src/client` 是浏览器端（CodeMirror 6 + PDF.js），`src/shared` 是两端共用的协议与文件规则，`src/bridge` 是镜像桥接脚本（打包为 `dist/texwerk-connect.mjs`）。

本仓库是 NeoSetzer fork（`Sam-Fic/texwerk`），跟踪上游 `vsitzmann/texwerk`，新增了宿主托管编译（`--external-compile`）、`--project` / `--project-map` 注册任意目录、宿主 HTTP API 以及 NeoSetzer AI 标注等能力。fork 特有服务端代码主要在 `src/server/hostCompile.ts`，其余细节见 `README.md` 顶部说明。保持与上游的兼容性，不要破坏默认（非 `--external-compile`）模式的行为。

## 环境与常用命令

- Node.js >= 22.18，直接运行 `.ts`（类型擦除），无需构建服务端。
- 包管理用 `npm`；使用 ESM（`"type": "module"`）。
- 常用脚本（`package.json`）：
  - `npm run typecheck` — `tsc --noEmit`
  - `npm run build` — 构建客户端到 `dist/client`，并打包 bridge 到 `dist/texwerk-connect.mjs`
  - `npm run serve -- <projectsRootDir> [--port 5810] ...` — 启动服务端（直接跑 `src/server/main.ts`）
  - `npm run dev` — Vite 开发服务器（5811，代理 `/api`、`/ws` 等到 5810）
  - `npm test` — 单元/安全/镜像安全/PDF delta/TLS 测试 + 短镜像 fuzz（CI 跑的就是它）
  - `npm run test:fuzz` — 更长的镜像 fuzz（`FUZZ_SEEDS` 可指定种子）
- CI（`.github/workflows/ci.yml`）在 Node 22 和 26 上依次运行 `typecheck` → `build` → `test`，job 名与矩阵被分支保护依赖，不要随意改名。

## 架构速查

| 路径 | 职责 |
| --- | --- |
| `src/server/main.ts` | CLI 入口与参数解析（`--access`、`--tls-*`、`--external-compile`、`--project-map` 等） |
| `src/server/server.ts` | HTTP/WS 服务、项目目录、文件读写与校验 |
| `src/server/project.ts` | 项目与 Y.Doc 状态、落盘与反向合并 |
| `src/server/compile.ts` / `hostCompile.ts` | latexmk 编译（bubblewrap 沙箱）/ 宿主托管编译 |
| `src/server/history.ts` / `git.ts` | `.texwerk/history/` 编辑历史 / git 标签与仓库操作 |
| `src/server/pdfStore.ts` / `pdfComments.ts` | PDF 存储与增量下发 / PDF 评论 |
| `src/server/access.ts` / `identity.ts` / `origin.ts` | 权限、身份（Tailscale）、来源校验 |
| `src/client/main.ts` | 前端入口：项目选择器与编辑器两种视图 |
| `src/client/editor.ts` / `codeEditor.ts` / `tree.ts` / `viewer.ts` | 编辑器、文件树、PDF 查看器 |
| `src/client/comments.ts` / `aiAnnotations.ts` / `chat.ts` / `historyView.ts` | 评论、AI 标注、聊天、历史面板 |
| `src/client/settings.ts` / `prefs.ts` / `i18n.ts` / `icons.ts` / `truncate.ts` / `press.ts` | 设置、偏好持久化、中英文、图标、中间省略、触屏按压反馈 |
| `src/shared/` | `protocol.ts`（消息/事件类型）、`provider.ts`（Yjs 连接）、`files.ts`（路径与文件分类）、`deletionGuard.ts`、`textDiff.ts`、`pdfDelta.ts` 等 |
| `src/bridge/connect.ts` | 本地镜像桥接：把项目同步到本地文件夹，任意编辑器/代理可直接改文件 |

WebSocket 协议是 y-protocols sync/awareness 二进制帧 + JSON 事件；每条连接以带文档 *epoch* 的 `hello` 开始，epoch 不一致的客户端状态会被丢弃而不是合并。

## 编码约定

- TypeScript 严格模式；`erasableSyntaxOnly: true`（不要用 `enum`、`namespace`、构造函数参数属性等需要转译的语法）；相对导入带 `.ts` 扩展名；跨端共享代码用 `@shared/*` 别名。
- 前后端共享的消息类型、字段名放在 `src/shared/protocol.ts`，不要在两端各写一份。
- 服务端处理来自协作文档或请求的路径前必须走 `src/shared/files.ts` 的校验（`cleanPath` 等），拒绝 `.texwerk/` 与越界路径；文件操作保持原子写（临时文件 + rename）。
- 不把密钥、令牌写进代码或日志；`--control-token` / `TEXWERK_CONTROL_TOKEN` 只在内存中使用。
- 注释与文档用英文或中文均可，跟随所在文件现状；不要大面积重排无关代码。
- 改动保持小而可回退，只碰任务需要的文件。

## UI 约定（改 `src/client` 前必读）

完整规范见 `docs/ui-guidelines.md`，以下是硬约束摘要：

- 颜色、字号、间距、高度、圆角只用 `:root` 令牌（`src/client/style.css`），不写魔法数字或硬编码十六进制色值；深/浅色主题都要成立。
- 图标统一使用 **Remix Icon**（`remixicon@4.6.0`，Apache-2.0）：路径集中在 `src/client/icons.ts`，通过 `icon(name, size, className?)` 生成内联 SVG。不要手写 SVG，不要用 emoji/Unicode 作为控件图标；保留文件顶部的版权声明。
- 按钮、输入框、菜单、弹窗尺寸与内边距规则严格按规范 1.4 / 1.5 / 2.x；纯图标按钮加 `.icon-only` 并提供 `title` + `aria-label`。
- 名称类文本（文件名、路径、项目名、Tab 名）截断走 `src/client/truncate.ts` 的 `fitMiddle()` / `fitMiddleAll()`，完整文本放 `title`。
- 界面文案需同时支持中文/英文：通过 `src/client/i18n.ts` 词典，不直接硬编码单一语言；代码、LaTeX 源码、日志、文件名不翻译。
- 触屏按压反馈由 `src/client/press.ts` 统一处理，新增可点击行/卡片时加入 `PRESSABLE`。
- 移动端（≤900px）整栏/整组切换为 36px 控件、44px 栏高、12px 字号；触屏文本输入用 `--fs-touch`（16px）。
- 设置项即时生效并持久化在 `localStorage['texwerk-prefs']`（同步写同名 Cookie），通过 `src/client/prefs.ts` 读写。

## 测试与验证

- 提交前至少运行：`npm run typecheck`、`npm run build`、`npm test`。
- 单元/集成测试在 `test/*.test.ts`，用 `node --test` 直接跑；`npm test` 已列出默认集合。
- 浏览器端到端脚本为 `test/e2e-*.ts`，使用 `playwright-core` 驱动 Chromium（默认 `/usr/bin/chromium` 或 `/usr/bin/google-chrome`，可用 `CHROMIUM` 环境变量指定）。多数脚本自己起服务端和临时目录，直接 `node test/e2e-xxx.ts` 即可；少数需要传入 `<origin>` / `<project>` 参数，见文件头注释与 README「Tests」一节。
- 修改镜像、同步或服务端文件处理时，补对应测试（`test/unit.test.ts`、`test/mirror-safety.test.ts` 或 `test/mirror-fuzz.test.ts`）。
- 修改编辑器/界面时在真实浏览器里验证，至少覆盖桌面与 ≤900px 移动布局。
- 测试失败先按需求复算预期，不要照抄实际输出改断言；如属既有问题，在交付说明中明确指出。

## Git 与协作

- 工作区可能包含用户未提交的改动：只改本次任务需要的部分，不回滚、不覆盖、不删除无关修改。
- 未得到明确要求时，不 `commit`、`push`、`amend`、`rebase`、`stash`，不使用 `reset --hard` / `clean` / `checkout --force`，不改 git 配置。
- `main` 每晚部署到线上，改动需通过 PR 和 CI 合入。
- 同步上游：配置 `upstream` 指向 `https://github.com/vsitzmann/texwerk`，合并/变基上游 `main` 后运行 `npm run typecheck`、`npm run build`、`npm test` 及 `node --test test/external-compile.test.ts`。

## 安全要点

- 服务默认信任所有能访问到的人（无 `--access` 时无鉴权），不要引入额外的匿名写接口。
- 编译在 bubblewrap 沙箱内运行（不可用时启动时会告警）；不要绕过沙箱或放宽路径/来源校验。
- 协作文档中的文件名在应用前校验，越界路径直接断开连接；来自其他网站或未知 Host 的请求被 `origin.ts` 拒绝。
- 详细威胁模型见 `README.md` 的「Security」一节。
