/**
 * Lightweight bilingual UI localisation (English / 中文).
 *
 * - `t(str)` translates a UI string using the current language.
 * - `initI18n()` installs an incremental DOM translator that translates text
 *   nodes plus `title` / `placeholder` / `aria-label` attributes and re-applies
 *   whenever preferences or DOM change, restoring the original English when
 *   switching back. File/project names handled by `fitMiddle` and code/PDF
 *   content are left untouched.
 */
import { getPrefs, onPrefsChange, type Lang } from './prefs.ts';

const ZH_MAP: Record<string, string> = {
  // Settings dialog
  'Settings': '设置',
  'Settings…': '设置…',
  'Settings (Ctrl+,)': '设置 (Ctrl+,)',
  'Close settings': '关闭设置',
  'Close settings (Esc)': '关闭设置 (Esc)',
  'Appearance': '外观',
  'Theme': '主题配色',
  'Colour theme': '主题配色',
  'Dark': '深色',
  'Light': '浅色',
  'Language': '语言',
  'Interface language': '界面语言',
  'English': 'English',
  '中文': '中文',
  'Editor': '编辑器',
  'Code and diffs': '代码与差异视图',
  'Word wrap': '自动换行 (Word wrap)',
  'Wrap long lines to the editor width. Off keeps native horizontal scrolling (default).': '开启后长行按编辑器宽度折行；关闭时保持原生横向滚动（默认关闭）',
  'Changes apply immediately and are saved in this browser for both the code editor and history diffs.': '所有更改即时生效并自动保存在本机浏览器，对代码编辑器与历史 diff 同时生效。',
  'Reset defaults': '恢复默认',
  'Done': '完成',

  // Chrome: toolbar, pane heads, tabs, statusbar
  'Files': '文件',
  'History': '历史记录',
  'Label version': '打版本标签',
  'Label version…': '打版本标签…',
  'Label this version': '标记当前版本',
  'Label': '标签',
  'Git…': 'Git…',
  'Git': 'Git',
  'Agent…': '智能体…',
  'Agent': '智能体',
  'Share…': '共享…',
  'Share': '共享',
  'Download': '下载',
  'Download…': '下载…',
  'More actions': '更多操作',
  'Recompile': '重新编译',
  'Compile': '编译',
  'Compiling…': '编译中…',
  'Compiling': '编译中',
  'PDF': 'PDF',
  'Log': '日志',
  'TeX log': 'TeX 日志',
  'latexmk output': 'latexmk 输出',
  'Comments': '评论',
  'AI': 'AI',
  'Chat': '聊天',
  'Authors': '作者标注',
  'Spell': '拼写检查',
  'Vim': 'Vim',
  'MAIN': '主文档',
  'Undo': '撤销',
  'Redo': '重做',
  'Undo (Ctrl+Z)': '撤销 (Ctrl+Z)',
  'Redo (Ctrl+Y / Ctrl+Shift+Z)': '重做 (Ctrl+Y / Ctrl+Shift+Z)',
  'Toggle Files sidebar': '切换文件侧栏',
  'Hide Files sidebar': '隐藏文件侧栏',
  'Show Files sidebar': '显示文件侧栏',
  'Hide Files sidebar (Ctrl+B)': '隐藏文件侧栏 (Ctrl+B)',
  'Show Files sidebar (Ctrl+B)': '显示文件侧栏 (Ctrl+B)',
  'Switch pane': '切换面板',
  'Switch between the editor and the PDF': '在编辑器与 PDF 之间切换',
  'Compile (Ctrl+S / Ctrl+Enter)': '编译 (Ctrl+S / Ctrl+Enter)',
  'Compile settings': '编译设置',
  'Colour the text by who last wrote it': '按最后修改者颜色标注文本',
  'Check spelling and grammar (right-click a flagged word for suggestions)': '拼写与语法检查（右键点击标记单词查看建议）',
  'Vim keybindings (:w compiles)': 'Vim 键位绑定（:w 触发编译）',
  'view only': '只读',
  'View only': '只读',
  'You have view-only access to this project': '你对该项目只有只读权限',
  'you:': '你：',
  'Your name': '你的昵称',
  'connecting': '连接中',
  'connected': '已连接',
  'offline': '离线',
  'server restarted — reloading…': '服务器已重启——正在刷新…',
  'Ln 1, Col 1': '行 1，列 1',
  'No file open.': '未打开文件',
  'No file open': '未打开文件',
  'Pick a file on the left, or drop files there to upload.': '在左侧选择文件，或拖拽文件到此处上传。',
  'PDF size & speed…': 'PDF 大小与速度…',
  'PDF size and speed': 'PDF 大小与速度',
  'Slow pages': '渲染较慢的页面',
  'Largest files the paper includes': '文档引用的最大文件',
  'Click for details.': '点击查看详情。',
  'No PDF yet': '尚无 PDF',
  'Not compiled yet.': '尚未编译',
  'Press Recompile (Ctrl+S).': '请点击「重新编译」(Ctrl+S)。',
  'Loading the PDF…': '正在加载 PDF…',
  'The PDF could not be loaded': '无法加载 PDF',
  'The connection may have dropped.': '连接可能已断开。',
  'Try again': '重试',
  'No errors or warnings.': '没有错误或警告。',
  'No preview for this kind of file.': '此类型文件暂不支持预览。',

  // Project picker
  'Projects on this server': '服务器上的项目',
  'All projects': '全部项目',
  'All projects (top level)': '全部项目（顶层）',
  'Your projects': '我的项目',
  'Shared with you': '共享给我的项目',
  'Public': '公开',
  'Private': '私有',
  'Public only': '仅公开',
  'Other private projects (admin)': '其他私有项目（管理员）',
  'Public projects, from every folder': '来自所有文件夹的公开项目',
  'Public · anyone can edit': '公开 · 任何人可编辑',
  'Public · anyone can view': '公开 · 任何人可查看',
  'Name': '名称',
  'Size': '大小',
  'Last edit': '最近编辑',
  'Created': '创建时间',
  'Editing': '正在编辑',
  'Owner': '所有者',
  'Access': '权限',
  'New project…': '新建项目…',
  'New project': '新建项目',
  'New folder…': '新建文件夹…',
  'New folder': '新建文件夹',
  'Import…': '导入…',
  'Import': '导入',
  'Project from .zip…': '从 .zip 导入项目…',
  'Clone a git repository…': '克隆 Git 仓库…',
  'Clone a git repository': '克隆 Git 仓库',
  'Clone': '克隆',
  'Trash…': '回收站…',
  'Trash': '回收站',
  'Cancel': '取消',
  'Close': '关闭',
  'Save': '保存',
  'Create': '创建',
  'OK': '确定',
  'Delete': '删除',
  'Delete…': '删除…',
  'Rename': '重命名',
  'Rename…': '重命名…',
  'Rename project': '重命名项目',
  'Rename folder': '重命名文件夹',
  'Delete project': '删除项目',
  'Delete folder': '删除文件夹',
  'Move': '移动',
  'Move…': '移动…',
  'Restore': '恢复',
  'Import project': '导入项目',
  'Project name': '项目名称',
  'Rename, move, share or delete': '重命名、移动、共享或删除',
  'General access': '通用访问权限',
  'People with access': '有访问权限的成员',
  'Everyone on this server': '服务器上的所有人',
  'Restricted': '受限',
  'public · view': '公开 · 可查看',
  'public': '公开',
  'private': '私有',
  'Can edit': '可编辑',
  'Can view': '可查看',
  'Add': '添加',
  'Remove': '移除',
  'Deleted projects and folders': '已删除的项目与文件夹',
  'Deleted projects and folders you have access to. They are kept for good.': '你有权限访问的已删除项目与文件夹，会永久保留。',
  'The trash is empty.': '回收站为空。',
  'Deleted files and folders of this project. They are kept for good.': '此项目已删除的文件与文件夹，会永久保留。',
  'The trash is empty': '回收站为空',
  'Loading…': '加载中…',
  'loading…': '加载中…',
  'Could not reach the server.': '无法连接服务器。',
  'No projects yet — create one, import a .zip, or clone a git repository.': '还没有项目——新建一个、导入 .zip，或克隆 Git 仓库。',
  'This folder is empty.': '此文件夹为空。',
  'At the top level.': '位于顶层目录。',
  'Projects inside keep their contents; their links change.': '内部项目内容保持不变，链接地址会更新。',
  'A folder with a main.tex to start from. It becomes a git repository.': '包含初始 main.tex 的文件夹，会自动初始化为 Git 仓库。',
  'The project folder on the server is renamed too.': '服务器上的项目文件夹也会同步重命名。',
  'Give this project another name': '为项目换一个名称',
  'Give this folder another name': '为文件夹换一个名称',
  'Move this project to the trash': '将此项目移入回收站',
  'Delete this folder (only when it is empty)': '删除此文件夹（仅限空文件夹）',
  'Put this project in a folder': '将项目移动到某个文件夹',

  // File tree
  'New file': '新建文件',
  'New file…': '新建文件…',
  'Upload files': '上传文件',
  'Upload files…': '上传文件…',
  'Drop files or folders here to upload.': '拖拽文件或文件夹到此处上传。',
  'Drop to upload into the project root — or onto a folder in the file tree': '拖到此处上传到项目根目录，或拖到文件树的某个文件夹上',
  'Empty project. Drop files here or create one with +file.': '空项目——把文件拖到这里，或点击「新建文件」创建。',
  'Main document': '主文档',
  'Set as main document': '设为主文档',
  'Rename file': '重命名文件',
  'Delete file': '删除文件',

  // History
  'Close history': '关闭历史记录',
  'No history yet.': '暂无历史记录。',
  'Pick a change to see what it did.': '选择一条记录查看具体改动。',
  'Restore this file': '恢复此文件',
  'Restore file': '恢复文件',
  'Restore project': '恢复整个项目',
  'Restore project to here…': '将项目恢复到此处…',
  'Revert project to this label…': '将项目回退到此标签…',
  'Revert to label': '回退到标签',
  'Revert': '回退',
  'no labels yet — label a version to make the first commit': '暂无标签——给某个版本打标签以创建首个提交',
  'unlabelled changes': '未打标签的修改',
  'since label': '自上次标签以来',
  'just now': '刚刚',
  'Open': '打开',
  'Labelled': '已标记',

  // Comments, AI, Chat
  'Comment': '评论',
  'New comment': '新评论',
  'Add a comment…': '写下评论…',
  'Reply': '回复',
  'Reply…': '回复…',
  'Resolve': '解决',
  'Reopen': '重新打开',
  'Resolved': '已解决',
  'Reopen this thread': '重新打开此讨论',
  'Delete this reply': '删除此回复',
  'Delete thread': '删除讨论',
  'Delete this comment and all its replies?': '删除这条评论及其所有回复？',
  'Delete AI annotation': '删除 AI 批注',
  'Remove this AI annotation from NeoSetzer and the web session?': '从 NeoSetzer 和当前会话中移除这条 AI 批注？',
  'New AI annotation': '新建 AI 批注',
  'Edit AI annotation': '编辑 AI 批注',
  'Add AI Annotation': '添加 AI 批注',
  'Save preset': '保存预设',
  'Delete preset': '删除预设',
  'Default': '默认',
  'Send to Chat': '发送到聊天',
  'Send to AI': '发送到 AI',
  'Project chat': '项目聊天',
  'Recall': '撤回',
  'Recall this message for everyone': '撤回这条消息（所有人都会看不到）',
  'Jump to replied message': '跳转到回复的原消息',
  '(earlier message)': '（更早的消息）',
  'Message recalled': '消息已撤回',
  'Open Chat (@agent)': '打开聊天 (@agent)',
  'Select some comments first.': '请先选择评论。',

  // Prompt dialogs / general verbs & hints
  'Edit': '编辑',
  'Copy': '复制',
  'Copied': '已复制',
  'Link': '链接',
  'Link copied': '链接已复制',
  'Prompt': '提示词',
  'Prompt copied': '提示词已复制',
  'Copy prompt': '复制提示词',
  'Copy the prompt': '复制提示词',
  'Copy instructions for your agent': '复制给你的智能体的指令',
  'Copy command': '复制命令',
  'Command copied': '命令已复制',
  'Deploy key': '部署密钥',
  'Copy key': '复制密钥',
  'Key copied': '密钥已复制',
  'Remote (origin)': '远程仓库 (origin)',
  'Test connection': '测试连接',
  'Allow write access': '允许写入权限',
  'Pull': '拉取',
  'Push': '推送',
  'Pulling…': '正在拉取…',
  'Pushing…': '正在推送…',
  'Launch Agent': '启动智能体',
  'Starting Agent…': '正在启动智能体…',
  'One-click on the host (NeoSetzer)': '在主机一键启动 (NeoSetzer)',
  'With a mirror folder': '使用镜像文件夹',
  'Ask again': '再次询问',
  'Proceed anyway': '仍然继续',
  'No suggestions': '没有可用建议',
  'Spelling': '拼写',

  // Extra menu items and dialog titles
  "Project as .zip": "项目打包为 .zip",
  "Project as .zip + comments": "项目打包为 .zip（含评论）",
  "Compiled PDF": "编译好的 PDF",
  "Compiled PDF with comments": "编译好的 PDF（含批注）",
  "Bring your own agent — or editor": "连接你自己的智能体或编辑器",
  "Save prompt preset": "保存提示词预设",
  "Preset instruction": "预设指令",
  "Prompt from comments": "从评论生成提示词",
  "Who are you?": "你是谁？",
  "Collaborators see this name next to your cursor and in the history.": "协作者会在你的光标旁和历史记录中看到这个名字。",
  "Continue": "继续",
  "Label a version": "标记版本",

  // Chrome: extra labels, statuses and short words
  'People': '成员',
  'live': '在线',
  'connecting…': '连接中…',
  'main': '主文档',
  'engine': '引擎',
  'compiler': '编译器',
  'policy': '策略',
  'branch': '分支',
  'remote': '远程',
  'none': '无',
  'nothing new': '无变化',
  'not pushed yet': '尚未推送',
  'large files': '大文件',
  'committed without asking (this browser)': '已自动提交，不再询问（此浏览器）',
  'label': '标签',
  'edit': '编辑',
  'delete': '删除',
  'add': '新增',
  'add+delete': '新增+删除',
  'error': '错误',
  'warning': '警告',
  'box': '排版',
  'fit': '适应宽度',
  'yesterday': '昨天',
  'Requesting': '请求中',
  'Pulling': '正在拉取',
  'Pushing': '正在推送',
  'Saving remote': '正在保存远程地址',
  'Saving remote…': '正在保存远程地址…',
  'Testing the connection': '正在测试连接',
  'Testing the connection…': '正在测试连接…',
  'Sharing': '共享',
  'Host Controlled': '主机控制',
  'Request Compile': '请求编译',
  'Compilation is controlled exclusively by NeoSetzer on the host': '编译完全由主机上的 NeoSetzer 控制',
  'Request a compile from NeoSetzer on the host (compiler and engine are managed by NeoSetzer)': '向主机上的 NeoSetzer 请求编译（编译器和引擎由 NeoSetzer 管理）',
  'not compiled': '尚未编译',
  'Already up to date — nothing changed since the last compile.': '已是最新——自上次编译以来没有变化。',
  'Compilation is controlled by NeoSetzer on the host.': '编译由主机上的 NeoSetzer 控制。',
  'Compile request sent to NeoSetzer on the host.': '已向主机上的 NeoSetzer 发送编译请求。',
  'Sync data is still updating — try again in a moment.': 'SyncTeX 数据仍在更新——请稍后再试。',
  'No position in the PDF for this line (compile first).': '此行在 PDF 中没有对应位置（请先编译）。',
  'Only host NeoSetzer triggers compiles': '仅主机上的 NeoSetzer 可触发编译',
  'Compile requests need host confirmation': '编译请求需要主机确认',
  'Web compile requests are sent to host NeoSetzer': '网页编译请求会发送给主机上的 NeoSetzer',
  'Compile — Managed by NeoSetzer': '编译——由 NeoSetzer 管理',
  'Show compile log': '显示编译日志',
  'Auto-compile after edits': '编辑后自动编译',
  'Delete all build files (aux, bbl, …) and compile again': '删除所有构建文件（aux、bbl 等）并重新编译',
  'Recompile from scratch': '从头重新编译',
  'Pull cancelled: nothing was committed or pulled.': '已取消拉取：未提交或拉取任何内容。',
  'One-click launch is only available when hosted by NeoSetzer.': '一键启动仅在由 NeoSetzer 托管时可用。',
  'request from another website refused': '来自其他网站的请求被拒绝',

  // Commit dialog / large files
  '(too big for GitHub)': '（超出 GitHub 限制）',
  'GitHub refuses files over 100 MB, so a push would fail.': 'GitHub 拒绝超过 100 MB 的文件，因此推送会失败。',
  'GitHub warns about files over 50 MB and refuses them over 100 MB.': 'GitHub 对超过 50 MB 的文件发出警告，并拒绝超过 100 MB 的文件。',
  'Shrinking a figure first is usually easy: 300 dpi JPEG images are plenty for a paper, and the PDF size button next to Recompile shows how.': '先压缩图片通常很容易：论文用 300 dpi 的 JPEG 图片就足够了，「重新编译」旁的 PDF 大小按钮会说明方法。',
  'Commit large files in this project without asking, in this browser. Git… turns the question back on.': '在此浏览器中提交此项目的大文件时不再询问。可在「Git…」中重新开启询问。',
  "Don't ask again": '不再询问',
  'e.g. Submitted to NeurIPS': '例如：Submitted to NeurIPS',
  'Saves the whole project as a named version: a git commit authored by you. Labels show in the history, can be reverted to, and are what Git… pushes.': '将整个项目保存为命名版本：一次由你创作的 git 提交。标签会显示在历史记录中，可回退到该版本，也是「Git…」推送的内容。',

  // Project picker additions
  'Which projects to list': '列出哪些项目',
  'Every project you can open, folder by folder': '你可以打开的每个项目（按文件夹）',
  'Only the projects everyone on this server can open, from every folder': '仅显示此服务器上所有人都能打开的项目（来自所有文件夹）',
  'Nothing is public. Only owners and the people they shared with can open each project.': '没有公开项目。只有所有者及其共享对象可以打开各自的项目。',
  'Cloning…': '正在克隆…',
  "For a private repository: create a new project instead, then in Git… set the remote, create the project's deploy key, add it to the repository, and Pull.": '对于私有仓库：请改为新建项目，然后在「Git…」中设置远程地址、创建项目部署密钥、将其添加到仓库，再点击「拉取」。',
  'Copy link': '复制链接',
  'Access control is off on this server: everyone who can reach it can open and edit every project.': '此服务器未启用访问控制：所有能访问它的人都可以打开并编辑每个项目。',
  'Add people by name or login…': '按姓名或登录名添加成员…',
  'tailnet login, e.g. alice@example.com': 'tailnet 登录名，例如 alice@example.com',
  'Who can open this project without being listed above': '未在上方列出的人中，谁可以打开此项目',
  'What everyone else can do': '其他人的权限',
  'Anyone on this server can open it. Only the people listed above can change it.': '此服务器上的任何人都可以打开它。只有上方列出的成员可以修改。',
  'Anyone on this server can open and change it.': '此服务器上的任何人都可以打开并修改它。',
  'Only the people listed above can open it.': '只有上方列出的成员可以打开它。',
  'Put it back where it was': '恢复原位',
  'Change who can open this project': '更改谁可以打开此项目',
  '· no longer available': '· 已不可用',

  // File tree additions
  'Trash: deleted files and folders': '回收站：已删除的文件与文件夹',
  'More': '更多',

  // History additions
  'Back to the history list': '返回历史记录列表',
  'Project restored': '项目已恢复',
  'A labelled version is a git commit of the whole project. Push it from Git… in the toolbar.': '标签版本是整个项目的一次 git 提交。可在工具栏的「Git…」中推送。',

  // Comments / AI / Chat additions
  'Select this comment for a prompt': '选择此评论用于生成提示词',
  'Go to the text': '跳转到文本',
  'Copy a link that opens this comment — for anyone who has access to the project': '复制可打开此评论的链接——适用于所有有项目权限的人',
  'Link to this comment copied': '评论链接已复制',
  'Mark as resolved: hidden from the editor and PDF, kept in the list': '标记为已解决：在编辑器和 PDF 中隐藏，但仍保留在列表中',
  'Delete the whole thread': '删除整个讨论',
  'Reply (reopens the thread)…': '回复（将重新打开讨论）…',
  'Compose a prompt from the selected comments for an AI': '用所选评论为 AI 生成提示词',
  'Select comments below to build a prompt': '选择下方评论以生成提示词',
  'Instructions for the AI. {{comments}} inserts the selected threads.': '给 AI 的指令。{{comments}} 会插入所选讨论。',
  'Saved prompt preset': '已保存的提示词预设',
  'Save the instruction as a preset': '将指令保存为预设',
  'Delete the selected preset': '删除所选预设',
  'Send the prompt to the project chat, addressed to @agent': '将提示词发送到项目聊天，并 @agent',
  'Create AI annotations for these comments and send them to the host AI': '为这些评论创建 AI 批注并发送给宿主 AI',
  'Add AI annotations for these comments to the AI tab': '将这些评论作为 AI 批注添加到 AI 标签页',
  'To AI tab': '到 AI 标签页',
  'Update this preset with the instruction above': '用上面的指令更新此预设',
  'Save the instruction above as a new preset': '将上面的指令保存为新预设',
  'Preset updated': '预设已更新',
  'Everyone in this project can use this instruction.': '此项目的所有人都可以使用此指令。',
  'Preset saved': '预设已保存',
  'Preset deleted': '预设已删除',
  'Could not copy the prompt': '无法复制提示词',
  'Sent to chat': '已发送到聊天',
  'The commented text of every selected thread was deleted.': '所选讨论对应的文本都已被删除。',
  'Placeholders: {{comments}} (selected threads), {{project}}, {{count}}, {{ids}}, {{files}}. Without {{comments}}, the threads are appended at the end.': '占位符：{{comments}}（所选讨论）、{{project}}、{{count}}、{{ids}}、{{files}}。不含 {{comments}} 时，讨论会附加在末尾。',
  'Preview prompt': '预览提示词',
  'Show comment highlights in the editor and pins in the PDF': '在编辑器中显示评论高亮，并在 PDF 中显示图钉',
  'show in editor & PDF': '在编辑器与 PDF 中显示',
  'Which threads to list': '列出哪些讨论',
  'No open comments.': '没有未解决的评论。',
  'No comments yet. Select text in the editor and press Comment (Ctrl+Alt+M).': '尚无评论。在编辑器中选择文本并按「评论」(Ctrl+Alt+M)。',
  'Preset instruction (from NeoSetzer Preferences)': '预设指令（来自 NeoSetzer 首选项）',
  'Custom (No Preset)': '自定义（无预设）',
  'Custom': '自定义',
  'Resend': '重新发送',
  'Send': '发送',
  'Go to the annotated source': '跳转到标注的源文本',
  'Send this annotation to the agent again': '再次将此批注发送给智能体',
  'Send this annotation to the NeoSetzer agent now': '立即将此批注发送给 NeoSetzer 智能体',
  'Move back to pending: re-highlights the text in NeoSetzer and WebUI': '移回待处理：在 NeoSetzer 和网页中重新高亮该文本',
  'Edit instruction and preset': '编辑指令和预设',
  'Delete this AI annotation in both WebUI and NeoSetzer': '在网页和 NeoSetzer 中删除此 AI 批注',
  '(no instructions)': '（无指令）',
  'Instructions for the AI (optional when a preset is chosen)…': '给 AI 的指令（选择预设时可留空）…',
  'Add an instruction or choose a preset': '请填写指令或选择预设',
  'The text of this annotation has been deleted.': '此批注对应的文本已被删除。',
  'That AI annotation no longer exists.': '该 AI 批注已不存在。',
  'What should the AI change? (optional with a preset)': '希望 AI 做什么修改？（有预设时可留空）',
  'AI annotation added': '已添加 AI 批注',
  'Which AI annotations to list': '列出哪些 AI 批注',
  'Show AI highlights in the editor and badges in the PDF': '在编辑器中显示 AI 高亮，并在 PDF 中显示徽标',
  'editor & PDF': '编辑器与 PDF',
  'Send all pending AI annotations to the NeoSetzer agent': '将所有待处理的 AI 批注发送给 NeoSetzer 智能体',
  'Requires edit access to send to the host AI agent': '需要编辑权限才能发送给宿主 AI 智能体',
  'Send All': '全部发送',
  'AI agent is disabled in NeoSetzer (Preferences → General → AI Settings). Annotations drafted here will sync to NeoSetzer.': 'NeoSetzer 中已禁用 AI 智能体（首选项 → 通用 → AI 设置）。在此起草的批注仍会同步到 NeoSetzer。',
  'View-only access: you can draft and edit AI annotations; a collaborator with edit access can send them to the AI.': '只读权限：你可以起草和编辑 AI 批注；拥有编辑权限的协作者可将它们发送给 AI。',
  'No pending AI annotations.': '没有待处理的 AI 批注。',
  'No AI annotations yet. Select source text in the editor and click AI (or press Ctrl+Alt+A). Syncs with NeoSetzer AI annotations.': '尚无 AI 批注。在编辑器中选择源文本并点击「AI」（或按 Ctrl+Alt+A）。会与 NeoSetzer AI 批注同步。',
  'Message… (@ to mention, Enter to send)': '消息…（@ 提及，Enter 发送）',
  'Send (Enter)': '发送 (Enter)',
  'Notifications on: you get one when you are mentioned while this tab is in the background. Click to turn off.': '通知已开启：当此标签页在后台且有人提及你时会收到通知。点击关闭。',
  'Get a browser notification when you are mentioned (or @all) while this tab is in the background': '当此标签页在后台且有人提及你（或 @all）时，通过浏览器通知提醒',
  'This browser has no notifications.': '此浏览器不支持通知。',
  'Notifications are blocked for this site in the browser settings.': '浏览器设置中已屏蔽此站点的通知。',
  'Open the comment thread': '打开评论讨论',
  'Go to this line': '跳转到该行',
  'No messages yet. Write to everyone working on this project, or mention': '还没有消息。可以写给参与此项目的所有人，或提及',
  'to talk to your AI agent — its replies appear here.': '与你的 AI 智能体对话——它的回复会显示在这里。',
  'your AI agent': '你的 AI 智能体',
  'everyone in this project': '此项目中的所有人',
  'Ignore': '忽略',

  // Editor chrome / figures / agent / git additions
  'Full edit history, labelled versions': '完整编辑历史与已标记版本',
  'Save a named version (a git commit)': '保存命名版本（git 提交）',
  'Git remote, push and pull': 'Git 远程仓库、推送与拉取',
  'Launch an AI agent on the host, or mirror this project to a local folder': '在主机上启动 AI 智能体，或将此项目镜像到本地文件夹',
  'Who can open and edit this project': '谁可以打开和编辑此项目',
  'Jump into figure': '跳转到图片',
  'Jump to where it is included': '跳转到引用位置',
  'The compiled PDF is': '编译生成的 PDF 大小为',
  'Everyone opening the project downloads all of it, which is slow on a home connection; after a compile, viewers only download what changed, usually much less unless a figure changed.': '每个打开项目的人都要下载整个文件，在家庭网络下会很慢；编译后，查看者只需下载变化的部分，通常小得多——除非图片有改动。',
  'Figures exported at print resolution with losslessly stored images are the usual culprits. 300 dpi JPEG images are plenty for a paper: re-export them, or shrink a PDF figure with': '以印刷分辨率导出且无损存储图片的图通常是罪魁祸首。论文用 300 dpi 的 JPEG 图片就足够了：重新导出，或用以下命令压缩 PDF 图片：',
  'Usually a plot with very many vector elements, such as a scatter plot with tens of thousands of points: every viewer redraws each one.': '通常是包含大量矢量元素的图，例如有数万个点的散点图：每个查看者都要重绘每个元素。',
  'Rasterize the dense part (matplotlib:': '将密集部分栅格化（matplotlib：',
  'on the scatter, then save the PDF with': '用于散点图，然后用',
  '), or save the figure as a PNG.': '），或将图片保存为 PNG。',
  'That comment no longer exists.': '该评论已不存在。',
  'The text this comment was on has been deleted.': '此评论对应的文本已被删除。',
  'You now have view-only access': '你现在只有只读权限',
  'You can edit again': '你可以重新编辑了',
  'Renaming…': '正在重命名…',
  'Switch to the Chat tab and mention @agent to talk to your agent': '切换到聊天标签页并 @agent 与你的智能体对话',
  'Starts your configured agent CLI on the computer running NeoSetzer — bare, with no preset prompt, directly in the live project folder.': '在运行 NeoSetzer 的电脑上启动你配置的智能体 CLI——不带预设提示词，直接在当前项目文件夹中运行。',
  'To talk to it from the browser: go to': '要在浏览器中与它对话：前往',
  'and mention': '并提及',
  '(you can also type directly in its terminal).': '（你也可以直接在其终端中输入）。',
  'Starting on the host without a preset prompt — if NeoSetzer asks for tool confirmation, approve it there.': '正在主机上启动（不带预设提示词）——如果 NeoSetzer 请求工具确认，请在那里批准。',
  'Use the button below (or the Chat tab) and write @agent — your message goes straight to the agent and it replies in Chat.': '使用下方按钮（或聊天标签页）并输入 @agent——消息会直接发送给智能体，它会在聊天中回复。',
  'Talk to it in its terminal, or ask it there to run `node .texwerk/tw chat --wait` so it receives @agent chat messages.': '在其终端中与它对话，或让它在终端运行 `node .texwerk/tw chat --wait` 以接收 @agent 聊天消息。',
  'Could not launch the agent on the host.': '无法在主机上启动智能体。',
  'Uses your active agent CLI from NeoSetzer Preferences. It works': '使用你在 NeoSetzer 首选项中启用的智能体 CLI。它会',
  'directly in the original project folder': '直接在原项目文件夹中',
  'on the host — no mirror copy: saves sync live to everyone here, and compiles run through NeoSetzer (PhiTeX).': '运行于主机上——无需镜像副本：保存会实时同步给所有协作者，编译则通过 NeoSetzer (PhiTeX) 进行。',
  'Run on another computer, or use a separate mirror folder': '在另一台电脑上运行，或使用单独的镜像文件夹',
  'Run this on another computer (needs Node 22+). It mirrors the project into': '在另一台电脑上运行此命令（需要 Node 22+）。它会把项目镜像到',
  'and keeps it in sync both ways, live, for as long as it runs. (On the host computer itself, an editor or agent can also open the project folder directly — it is already live.)': '并在运行期间实时双向同步。（在主机电脑本身，编辑器或智能体也可以直接打开项目文件夹——它已经是实时同步的。）',
  'Start Claude Code, Codex or any agent in that folder. Every save it makes reaches everyone here within a fraction of a second, merged character by character with what people are typing, and shows in History as': '在该文件夹中启动 Claude Code、Codex 或任意智能体。它的每次保存都会在零点几秒内同步给这里的所有人，并与大家正在输入的内容逐字符合并，并在历史记录中显示为',
  "Or open the folder in your own editor (VS Code, Vim, Emacs…). Turn on auto-reload of changed files so collaborators' edits appear in your buffer.": '或者用你自己的编辑器打开该文件夹（VS Code、Vim、Emacs…）。请开启文件变更自动重载，以便协作者的修改出现在你的缓冲区中。',
  'Talk to it in the Chat tab: write': '在聊天标签页中与它对话：输入',
  'gets the message and answers with': '会收到消息，并用',
  '; it reads the conversation in': '；对话记录位于',
  'Ctrl+C stops the mirror bridge; the folder stays.': '按 Ctrl+C 停止镜像桥接；文件夹会保留。',
  'The PDF with each open comment as a sticky note, for any PDF reader': '将每条未解决评论作为便签附在 PDF 上，适用于任何 PDF 阅读器',
  'Adding comments to the PDF…': '正在将评论添加到 PDF…',
  'This remote uses HTTPS: fine for pulling public repositories. To push, use the SSH address (git@github.com:owner/repo.git) and a deploy key.': '此远程地址使用 HTTPS：适合拉取公开仓库。要推送，请改用 SSH 地址（git@github.com:owner/repo.git）和部署密钥。',
  "To push to (or pull from) a private repository, this project gets its own SSH key, which you add to that one repository as a deploy key. It can reach that repository and nothing else, and it does not depend on anyone's personal account.": '要推送到（或拉取）私有仓库，此项目会拥有自己的 SSH 密钥，你需将其作为部署密钥添加到该仓库。它只能访问该仓库，且不依赖任何人的个人账户。',
  "This project's deploy key. Add it to": '此项目的部署密钥。请将其添加到',
  'the repository': '仓库',
  'with write access — once:': '，并授予写入权限（只需一次）：',
  'By hand: on GitHub open the repository → Settings → Deploy keys → Add deploy key, paste the key, tick': '手动操作：在 GitHub 打开仓库 → Settings → Deploy keys → Add deploy key，粘贴密钥，勾选',
  'Or let your agent do it (it needs the GitHub CLI, gh, logged in as someone who administers the repository): copy the instructions below into it.': '或者让你的智能体来完成（需要 GitHub CLI，即 gh，并以拥有仓库管理权限的账号登录）：把下面的说明复制给它。',
  'Instructions copied — paste them into your agent': '指令已复制——请粘贴给你的智能体',
  'Check that the server can reach the repository with this key': '测试服务器能否使用此密钥访问仓库',
  'Show the instructions for your agent': '显示给你的智能体的指令',
  'This project is a git repository on the server. Each label is a commit; push sends labels to the remote, pull merges the remote in (unlabelled changes are committed first).': '此项目是服务器上的 git 仓库。每个标签对应一次提交；推送会把标签发送到远程仓库，拉取会合并远程内容（未打标签的修改会先提交）。',
  "Create this project's deploy key": '为此项目创建部署密钥',
  'The agent can compile and read the result:': '智能体可以编译并读取结果：',
  'prints errors; the PDF lands in': '会输出错误；PDF 位于',
  '. Instructions are in': '。说明见',
  'Compiles are host-controlled:': '编译由主机控制：',
  'explains why web builds are off. After the host compiles, the PDF lands in': '会解释为何网页编译被关闭。主机编译完成后，PDF 位于',
  'The agent can request a host compile with': '智能体可以请求主机编译：',
  '— it waits for NeoSetzer on the host to build (per Web Compile Requests policy) and prints the result; the PDF lands in': '——它会等待主机上的 NeoSetzer 构建（遵循网页编译请求策略）并输出结果；PDF 位于',

  // PDF viewer / log additions
  'Unread, and you were mentioned': '有未读消息，且有人提到了你',
  'Unread messages': '未读消息',
  'The new PDF is being downloaded and rendered': '正在下载并渲染新的 PDF',
  'Search the PDF': '搜索 PDF',
  'Go to the cursor position in the PDF (Ctrl+Alt+→)': '跳转到 PDF 中的光标位置 (Ctrl+Alt+→)',
  'Go to cursor in PDF': '跳转到 PDF 中的光标',
  'Zoom out': '缩小',
  'Zoom in': '放大',
  'Fit width': '适应宽度',
  'Exit fullscreen PDF (Esc or F)': '退出全屏 PDF（Esc 或 F）',
  'Fullscreen PDF (F, Esc to exit)': '全屏 PDF（F，Esc 退出）',
  'Exit fullscreen PDF': '退出全屏 PDF',
  'Fullscreen PDF': '全屏 PDF',
  'raw log': '原始日志',
  'Previous (Shift+Enter)': '上一个（Shift+Enter）',
  'Previous match': '上一个匹配',
  'Next (Enter)': '下一个（Enter）',
  'Next match': '下一个匹配',
  'Close (Esc)': '关闭（Esc）',
  'Close search': '关闭搜索',
  'not found': '未找到',
  'Starting the download.': '开始下载。',
  'The last compile produced no PDF — see the Log tab.': '上次编译没有生成 PDF——请查看日志标签页。',
  '(empty)': '（空）',
  '(no log)': '（无日志）',

  // Server error messages (shown in toasts)
  'upload too large': '上传文件过大',
  'bad JSON': 'JSON 格式错误',
  'invalid project or folder name': '无效的项目或文件夹名称',
  'missing ?project=': '缺少 ?project= 参数',
  'invalid project id': '无效的项目 ID',
  'this project is being renamed': '此项目正在重命名',
  'you do not have access to this project': '你没有此项目的访问权限',
  'you have view-only access to this project': '你对此项目只有只读权限',
  'only the owner can do that': '只有所有者可以执行此操作',
  'invalid project name': '无效的项目名称',
  'unidentified connection — tailscaled does not know this device, or it is a tagged device': '未识别连接——tailscaled 不认识此设备，或它是带标签的设备',
  'unidentified connection — this server is reachable only over the tailnet': '未识别连接——此服务器仅可通过 tailnet 访问',
  'invalid or missing host control token': '主机控制令牌无效或缺失',
  'phase must be "running", "done" or "flush"': '阶段必须为 "running"、"done" 或 "flush"',
  'phase must be "running" or "done"': '阶段必须为 "running" 或 "done"',
  'externalCompile is disabled': '未启用 externalCompile',
  'externalCompile is not enabled on this project': '此项目未启用 externalCompile',
  'host-managed guest roles are unavailable with --access': '使用 --access 时无法使用主机管理的访客角色',
  'invalid device id': '无效的设备 ID',
  'role must be "edit" or "view"': '角色必须为 "edit" 或 "view"',
  'method not allowed': '不允许的请求方法',
  'client not built — run npm run build': '客户端未构建——请运行 npm run build',
  'bad path': '无效路径',
  'outside the project': '超出项目范围',
  'not compiled yet': '尚未编译',
  'use an https:// or ssh git URL': '请使用 https:// 或 ssh 的 git 地址',
  'externally registered project directories cannot be moved or renamed by TeXWerk': '外部注册的项目目录不能由 TeXWerk 移动或重命名',
  'someone has this project open; it can be moved once everyone has closed it': '有人正打开此项目；等所有人关闭后才能移动',
  'invalid name': '无效名称',
  'invalid folder name': '无效的文件夹名称',
  'that name is taken': '该名称已被占用',
  'missing folder': '缺少文件夹参数',
  "only the folder's creator can do that": '只有文件夹的创建者可以执行此操作',
  'a project in this folder is open; rename it once everyone has closed it': '此文件夹中有项目正被打开；等所有人关闭后再重命名',
  'only an empty folder can be deleted': '只能删除空文件夹',
  'externally registered project directories cannot be deleted from TeXWerk': '外部注册的项目目录不能从 TeXWerk 中删除',
  'invalid trash id': '无效的回收站 ID',
  'no such item in the trash': '回收站中没有此项',
  'only the owner can restore this': '只有所有者可以恢复此项',
  'invalid original path': '无效的原始路径',
  'only the owner can change who has access': '只有所有者可以更改访问权限',
  'unknown op': '未知操作',
  'main file must be a text file in the project': '主文档必须是项目中的文本文件',
  'the main file\'s name must not start with "-"': '主文档名称不能以 "-" 开头',
  'no such preset': '没有此预设',
  'you can only change your own presets': '你只能修改自己的预设',
  'no comments selected': '未选择评论',
  'a comment needs text': '评论内容不能为空',
  'that quote does not appear in the file': '文件中未找到该引文',
  'no such line': '没有该行',
  'that line is empty': '该行为空',
  'say which text: from/to, quote, or line': '请指定文本范围：from/to、quote 或 line',
  'empty reply': '回复内容不能为空',
  'empty message': '消息内容不能为空',
  'say which text: from/to': '请指定文本范围：from/to',
  'an AI annotation needs an instruction or a preset': 'AI 批注需要指令或预设',
  'no AI annotation ids given': '未提供 AI 批注 ID',
  'a ref is file:line or comment:<id>': 'ref 格式应为 file:line 或 comment:<id>',
  'no such version': '没有此版本',
  'a label needs a name': '标签需要名称',
  'that version is no longer available': '该版本已不可用',
  'not a list': '不是列表',
  'no such comment': '没有此评论',
  'select some text to comment on': '请选择要评论的文本',
  'no such message': '没有此消息',
  'you can only change your own messages': '你只能修改自己的消息',
  'a preset needs a name': '预设需要名称',
  'a preset needs a template': '预设需要模板',
  'select some text to annotate': '请选择要批注的文本',
  'could not anchor the selection': '无法定位所选文本',
  'no such AI annotation': '没有此 AI 批注',
  'something with that name exists there now': '该位置已存在同名对象',
  'not a zip archive': '不是 zip 压缩包',
  'damaged zip': 'zip 压缩包已损坏',
};


/** Pattern-based translations for strings built from names and numbers. */
const PATTERNS: Array<[RegExp, (...m: string[]) => string]> = [
  // Cursor, times and relative dates
  [/^Ln (\d+), Col (\d+)$/, (_s, l, c) => `行 ${l}，列 ${c}`],
  [/^Ln (\d+), Col (\d+) .*$/, (_s, l, c) => `行 ${l}，列 ${c}`],
  [/^today (\d{1,2}:\d{2}(?::\d{2})?(?: [AP]M)?)$/, (_s, t) => `今天 ${t}`],
  [/^today (\d{1,2}:\d{2}(?: [AP]M)? – \d{1,2}:\d{2}(?: [AP]M)?)$/, (_s, t) => `今天 ${t}`],
  [/^(\d+) min ago$/, (_s, n) => `${n} 分钟前`],
  [/^(\d+) h ago$/, (_s, n) => `${n} 小时前`],
  [/^(\d+) d ago$/, (_s, n) => `${n} 天前`],

  // Project picker and folders
  [/^(.*) — (You have view-only access to this project)$/, (_s, a) => `${a}——你对该项目只有只读权限`],
  [/^Share “(.*)”$/, (_s, n) => `共享“${n}”`],
  [/^Share "(.*)"$/, (_s, n) => `共享“${n}”`],
  [/^Move “(.*)”$/, (_s, n) => `移动“${n}”`],
  [/^Move "(.*)"$/, (_s, n) => `移动“${n}”`],
  [/^Delete "(.*)" and everything in it\? It is moved to the project's trash and can be restored from there\.$/, (_s, n) => `删除“${n}”及其中所有内容？它会被移入项目回收站，可稍后恢复。`],
  [/^Delete "([^"]*)"\? It is moved to the project's trash and can be restored from there\.$/, (_s, n) => `删除“${n}”？它会被移入项目回收站，可稍后恢复。`],
  [/^Delete "(.*)"$/, (_s, n) => `删除“${n}”`],
  [/^Rename "(.*)"$/, (_s, n) => `重命名“${n}”`],
  [/^Inside (.*)\.$/, (_s, d) => `位于 ${d} 内。`],
  [/^In (.*)\/$/, (_s, d) => `位于 ${d}/`],
  [/^In the project root\..*$/, () => '位于项目根目录。使用 a/b.tex 可同时创建文件夹。'],
  [/^Name for the project made from (.*)\.$/, (_s, n) => `从 ${n} 创建的项目名称。`],
  [/^(\d+) projects?$/, (_s, n) => `${n} 个项目`],
  [/^(\d+) editing$/, (_s, n) => `${n} 人编辑中`],
  [/^(\d+) files?$/, (_s, n) => `${n} 个文件`],
  [/^(\d+) pages$/, (_s, n) => `${n} 页`],
  [/^page (\d+)$/, (_s, n) => `第 ${n} 页`],
  [/^pages (.*)$/, (_s, l) => `第 ${l} 页`],
  [/^Delete the folder “(.*)”\? Only an empty folder can be deleted; it is moved to the trash\.$/, (_s, n) => `删除文件夹“${n}”？只能删除空文件夹；它会被移入回收站。`],
  [/^Delete the project “(.*)”\? It is moved to the trash and can be restored from there\. Anyone who has it open is disconnected\.$/, (_s, n) => `删除项目“${n}”？它会被移入回收站，可从那里恢复。任何正在打开它的人都会被断开连接。`],
  [/^Owner: (.*)$/, (_s, n) => `所有者：${n}`],
  [/^What (.*) can do$/, (_s, n) => `${n} 可以做什么`],
  [/^Stop sharing with (.*)$/, (_s, n) => `停止与 ${n} 共享`],
  [/^Public · everyone can view$/, () => '公开 · 所有人可查看'],
  [/^Public · everyone can edit$/, () => '公开 · 所有人可编辑'],
  [/^Private · shared with (\d+)$/, (_s, n) => `私有 · 与 ${n} 人共享`],
  [/^deleted (.*) by (.*)$/, (_s, d, n) => `由 ${n} 于 ${d} 删除`],

  // File tree, uploads, history
  [/^Labelled "(.*)"$/, (_s, m) => `已标记：“${m}”`],
  [/^No file in the project matches "(.*)"$/, (_s, n) => `项目中没有文件匹配“${n}”`],
  [/^Put it back at (.*)$/, (_s, p) => `恢复到 ${p}`],
  [/^Uploading (.*) \((\d+)\/(\d+)\) — (\d+)%$/, (_s, f, i, n, pct) => `正在上传 ${f}（${i}/${n}）— ${pct}%`],
  [/^Uploading (.*) \((.*) MB\)…$/, (_s, f, sz) => `正在上传 ${f}（${sz} MB）…`],
  [/^Uploaded (.*)$/, (_s, f) => `已上传 ${f}`],
  [/^Could not upload (.*?): (.*)$/, (_s, f, e) => `无法上传 ${f}：${e}`],
  [/^restoring.*$/i, () => '正在恢复…'],
  [/^Restored (.*)$/, (_s, f) => `已恢复 ${f}`],
  [/^Reverted to "(.*)"$/, (_s, m) => `已回退到“${m}”`],
  [/^Label "(.*)" by (.*), (.*) · commit (.*)$/, (_s, m, a, t, c) => `标签“${m}”由 ${a} 创建于 ${t} · 提交 ${c}`],
  [/^Put every file back the way it was at "(.*)"\? The current state stays in the history, and the revert is saved as a new label\.$/, (_s, m) => `将所有文件恢复为“${m}”时的状态？当前状态会保留在历史记录中，回退会保存为新的标签。`],
  [/^Set "(.*)" back to this version\? Everyone sees the change live, and it can be undone from the history too\.$/, (_s, f) => `将“${f}”恢复为此版本？所有人都能实时看到更改，也可以从历史记录中撤销。`],
  [/^Put every file back to how it was at (.*)\? The current state stays in the history\.$/, (_s, t) => `将所有文件恢复为 ${t} 时的状态？当前状态会保留在历史记录中。`],
  [/^(.*) is a binary file — (deleted|changed) in this step\.$/, (_s, f, d) => `${f} 是二进制文件——此步骤中已${d === 'deleted' ? '删除' : '修改'}。`],
  [/^(\d+) comment threads?$/, (_s, n) => `${n} 个评论讨论`],
  [/^Comment · (\d+) messages?$/, (_s, n) => `评论 · ${n} 条消息`],

  // Comments, AI annotations, chat
  [/^Select comment (.*)$/, (_s, id) => `选择评论 ${id}`],
  [/^Prompt \((\d+)\)$/, (_s, n) => `提示词（${n}）`],
  [/^Open \((\d+)\)$/, (_s, n) => `未解决（${n}）`],
  [/^Pending \((\d+)\)$/, (_s, n) => `待处理（${n}）`],
  [/^All \((\d+)\)$/, (_s, n) => `全部（${n}）`],
  [/^Sent \/ History \((\d+)\)$/, (_s, n) => `已发送 / 历史（${n}）`],
  [/^(\d+) selected comments? · (.*)$/, (_s, n, ids) => `已选 ${n} 条评论 · ${ids}`],
  [/^Delete the prompt preset "(.*)"\?$/, (_s, n) => `删除提示词预设“${n}”？`],
  [/^Sent (\d+) AI annotations? to the AI$/, (_s, n) => `已发送 ${n} 条 AI 批注给 AI`],
  [/^Added (\d+) AI annotations? to the AI tab$/, (_s, n) => `已将 ${n} 条 AI 批注添加到 AI 标签页`],
  [/^(\d+) thread\(s\) skipped: their commented text was deleted\.$/, (_s, n) => `已跳过 ${n} 个讨论：其对应文本已被删除。`],
  [/^NeoSetzer AI annotation #(\d*)$/, (_s, n) => `NeoSetzer AI 批注 #${n}`],
  [/^Sent · (.*) · waiting for agent$/, (_s, t) => `已发送 · ${t} · 等待智能体`],
  [/^Drafted by (.*)$/, (_s, a) => `由 ${a} 起草`],
  [/^Run preset "(.*)"$/, (_s, n) => `运行预设“${n}”`],
  [/^(.*) · text deleted$/, (_s, p) => `${p} · 文本已删除`],
  [/^comment ([\w-]+)$/, (_s, id) => `评论 ${id}`],

  // Editor, compile, git, agent
  [/^The compiled PDF is (.*)\. (.*)$/, (_s, size, rest) => `编译生成的 PDF 大小为 ${size}。${translateString(rest, 'zh')}`],
  [/^The size shows green below (.*) MB, yellow below (.*) MB, and red above\.$/, (_s, a, b) => `大小低于 ${a} MB 显示为绿色，低于 ${b} MB 显示为黄色，高于则显示为红色。`],
  [/^, (.*) drawing operations$/, (_s, n) => `，${n} 个绘图操作`],
  [/^Some pages take long to draw: (.*)\.$/, (_s, p) => `部分页面绘制耗时较长：${p}。`],
  [/^Page (.*): (.*) s to draw here$/, (_s, p, s) => `第 ${p} 页：此处绘制耗时 ${s} 秒`],
  [/^slow (.*)$/, (_s, p) => `较慢：${translateString(p, 'zh')}`],
  [/^Show (.*)$/, (_s, n) => `显示 ${n}`],
  [/^(.*): (\d+(?:\.\d+)?)% of this file$/, (_s, n, pct) => `${n}：占此文件的 ${pct}%`],
  [/^"(.*)" is not a text file in this project\.?$/, (_s, f) => `“${f}”不是此项目中的文本文件。`],
  [/^"(.*)" is not a text file$/, (_s, f) => `“${f}”不是文本文件。`],
  [/^Comment on the selected text \(Ctrl\+Alt\+M\)$/, () => '评论选中的文本 (Ctrl+Alt+M)'],
  [/^Add a NeoSetzer AI annotation on the selected text \(Ctrl\+Alt\+A\)$/, () => '为选中文本添加 NeoSetzer AI 批注 (Ctrl+Alt+A)'],
  [/^Last written by (.*)$/, (_s, a) => `最后由 ${a} 修改`],
  [/^(.*) — click to rename$/, (_s, n) => `${n}——点击重命名`],
  [/^Renamed to (.*)$/, (_s, n) => `已重命名为 ${n}`],
  [/^(.*) is not in the project$/, (_s, p) => `${p} 不在项目中`],
  [/^, also open in (\d+) other windows?$/, (_s, n) => `，还在另外 ${n} 个窗口中打开`],
  [/^compiling(?: \((.*)\))?…$/, (_s, by) => `编译中${by ? `（${by}）` : ''}…`],
  [/^up to date — nothing changed since the last compile \((.*)\)$/, (_s, t) => `已是最新——自上次编译以来没有变化（${t}）`],
  [/^up to date (.*)$/, (_s, t) => `已是最新 ${t}`],
  [/^compiled (.*)$/, (_s, t) => `已编译 ${t}`],
  [/^(\d+) errors?$/, (_s, n) => `${n} 个错误`],
  [/^Commit a large file\?$/, () => '提交大文件？'],
  [/^Commit (\d+) large files\?$/, (_s, n) => `提交 ${n} 个大文件？`],
  [/^(This file is|These files are) (\d+(?:\.\d+)?) MB or more\. Git keeps every version of a file for good: once committed and pushed,$/, (_s, one, mb) => `${one === 'This file is' ? '此文件' : '这些文件'}为 ${mb} MB 或更大。Git 会永久保留文件的每个版本：一旦提交并推送，`],
  [/^(it stays|they stay) in the repository's history and every clone downloads (it|them), even after you delete or shrink (it|them)\.$/, (_s, one) => `${one === 'it stays' ? '它会永远留在仓库历史中，每次克隆都会下载它，即使你删除或缩小了它。' : '它们会永远留在仓库历史中，每次克隆都会下载它们，即使你删除或缩小了它们。'}`],
  [/^(.*): done\.$/, (_s, l) => `${translateString(l, 'zh')}：完成。`],
  [/^(\d+) to push, (\d+) to pull$/, (_s, a, b) => `${a} 个待推送，${b} 个待拉取`],
  [/^Started (.*?) on the host without a preset prompt(?: \((.*)\))?\.$/, (_s, tool, folder) => `已在主机上启动 ${tool}（不带预设提示词）${folder ? `（直接在 ${folder} 中运行）` : ''}。`],
  [/^Agent started on the host(?: \((.*)\))?$/, (_s, tool) => `已在主机上启动智能体${tool ? `（${tool}）` : ''}`],
  [/^Launch Agent \((.*)\)$/, (_s, tool) => `启动智能体（${tool}）`],
  [/^The selected agent CLI \((.*)\) was not found on the host\. Pick an installed one in NeoSetzer Preferences → AI Settings\.$/, (_s, tool) => `主机上未找到所选的智能体 CLI（${tool}）。请在 NeoSetzer 首选项 → AI 设置中选择一个已安装的。`],
  [/^Could not build the PDF: (.*)$/, (_s, e) => `无法生成 PDF：${e}`],
  [/^(.*) · agent$/, (_s, n) => `${n} · 智能体`],

  // PDF viewer and log
  [/^(\d+) of (\d+)$/, (_s, a, b) => `第 ${a} 个，共 ${b} 个`],
  [/^loading new PDF…(?: (.*))?$/, (_s, p) => `正在加载新 PDF…${p ? ` ${p}` : ''}`],
  [/^Search the PDF \((.*)\+F\)$/, (_s, m) => `搜索 PDF（${m}+F）`],
  [/^Compiled (.*) in (.*) s$/, (_s, f, s) => `已编译 ${f}，用时 ${s} 秒`],
  [/^(Compile|\d+) errors? in (.*)$/, (_s, n, f) => (n === 'Compile' ? `编译出错，位于 ${f}` : `${n} 个错误，位于 ${f}`)],

  // Misc dialogs, spellcheck and picker failures
  [/^Could not start: (.*)$/, (_s, e) => `无法启动：${e}`],
  [/^(.*) failed: (.*)$/, (_s, what, e) => `${translateString(what, 'zh')}失败：${e}`],
  [/^Could not load sharing: (.*)$/, (_s, e) => `无法加载共享设置：${e}`],
  [/^Add “(.*)” to dictionary$/, (_s, w) => `将“${w}”添加到词典`],

  // Server error messages (shown in toasts)
  [/^invalid external project id "(.*)": must be a single top-level name$/, (_s, id) => `无效的外部项目 ID“${id}”：必须是单个顶层名称`],
  [/^external project directory does not exist or is not a directory: (.*)$/, (_s, p) => `外部项目目录不存在或不是目录：${p}`],
  [/^no project "(.*)"$/, (_s, n) => `没有项目“${n}”`],
  [/^no folder "(.*)"$/, (_s, n) => `没有文件夹“${n}”`],
  [/^"(.*)" already exists here$/, (_s, n) => `“${n}”在此已存在`],
  [/^"(.*)" already exists there$/, (_s, n) => `“${n}”在那里已存在`],
  [/^"(.*)" already exists$/, (_s, n) => `“${n}”已存在`],
  [/^"(.*)" exists again; rename it first$/, (_s, n) => `“${n}”又出现了；请先重命名`],
  [/^no "(.*)"$/, (_s, n) => `没有“${n}”`],
  [/^"(.*)" is a folder$/, (_s, n) => `“${n}”是文件夹`],
  [/^"(.*)" goes through a symbolic link$/, (_s, n) => `“${n}”经过符号链接`],
  [/^"(.*)" is outside the project$/, (_s, n) => `“${n}”在项目之外`],
  [/^unsafe path "(.*)"$/, (_s, n) => `不安全的路径“${n}”`],
  [/^no such preset: (.*)$/, (_s, n) => `没有此预设：${n}`],
  [/^no such comment: (.*)$/, (_s, n) => `没有此评论：${n}`],
  [/^a preset named "(.*)" already exists$/, (_s, n) => `名为“${n}”的预设已存在`],
  [/^refusing to let a mirror delete most of the project \("(.*)"\); delete it in the browser if you mean it$/, (_s, n) => `拒绝让镜像删除项目的大部分内容（“${n}”）；如果确实要删除，请在浏览器中操作`],
  [/^Could not reach the host agent launcher: (.*)$/, (_s, e) => `无法连接主机智能体启动器：${e}`],
  [/^unsupported zip compression method (.*)$/, (_s, m) => `不支持的 zip 压缩方式：${m}`],
  [/^The compile failed: (.*)$/, (_s, e) => `编译失败：${e}`],
];

export function translateString(text: string, lang: Lang = getPrefs().lang): string {
  if (lang !== 'zh' || !text) return text;
  const m = text.match(/^(\s*)([\s\S]*?)(\s*)$/);
  if (!m) return text;
  const [, lead, core, trail] = m;
  if (!core) return text;
  const exact = ZH_MAP[core];
  if (exact !== undefined) return lead + exact + trail;
  for (const [re, fn] of PATTERNS) {
    const match = core.match(re);
    if (match) return lead + fn(match[0], ...match.slice(1)) + trail;
  }
  return text;
}

/** Translate using the active language. */
export function t(text: string): string {
  return translateString(text, getPrefs().lang);
}

// ------------------------------------------------------- DOM auto-translator

/** Elements whose text is user data, code or PDF content — never translate. */
const SKIP_SELECTOR = [
  'script', 'style', 'code', 'pre', 'textarea',
  '.cm-content', '.cm-line', '.log-raw', '.out', '.cmd',
  '.textLayer', '.image-view', '.viewer-canvas', 'canvas',
  '.picker-name', '.picker-crumb', '.tree-row .name', '.tree-row input',
  '.pane-head-id .path', '.toolbar .title', '.viewer-tabs .tab .fname',
  '.history-files .fname', '.history-files .fdir', '.history-detail-sub',
  '.menu-person-file', '.cm-cite', '.pdf-info', '.menu-person .person',
  '.thread-quote', '.msg-text:not(.ai-comment)', '.msg-author', '.menu-person-name',
  '.history-label .msg', '.history-label .meta', '.who',
  'input.statusbar-name', 'input[value]', 'select.mobile-nav option',
].join(',');

// Keep mobile-nav options translatable except filenames (mobile-nav options are pane names).
const REAL_SKIP = SKIP_SELECTOR.replace(',select.mobile-nav option', '');

interface TextCache { orig: string; last: string }
const textCache = new WeakMap<Text, TextCache>();
const attrCache = new WeakMap<Element, Record<string, { orig: string; last: string }>>();
const ATTRS = ['title', 'aria-label', 'placeholder'] as const;

function shouldSkipElement(el: Element | null): boolean {
  if (!el) return true;
  if (el.closest(REAL_SKIP)) return true;
  if ((el as HTMLElement).dataset?.midFull !== undefined) return true;
  return false;
}

function translateTextNode(node: Text, lang: Lang): void {
  const parent = node.parentElement;
  if (!parent || shouldSkipElement(parent)) return;
  const cur = node.data;
  let cache = textCache.get(node);
  let orig: string;
  if (cache && cache.last === cur) orig = cache.orig;
  else { orig = cur; }
  if (!orig.trim()) return;
  // In English mode, only touch nodes we previously translated (to restore English).
  const next = lang === 'en'
    ? (cache && cache.last === cur ? translateString(orig, 'en') : cur)
    : translateString(orig, lang);
  if (cur !== next) {
    textCache.set(node, { orig, last: next });
    node.data = next;
  } else if (!cache) {
    textCache.set(node, { orig, last: next });
  }
}

function translateAttrs(el: Element, lang: Lang): void {
  if (shouldSkipElement(el)) return;
  let rec = attrCache.get(el);
  if (!rec) { rec = {}; attrCache.set(el, rec); }
  for (const a of ATTRS) {
    const cur = el.getAttribute(a);
    if (cur === null || !cur.trim()) continue;
    const c = rec[a];
    const orig = c && c.last === cur ? c.orig : cur;
    if (lang === 'en' && !(c && c.last === cur)) continue;
    const next = lang === 'en' ? (c && c.last === cur ? orig : cur) : translateString(orig, lang);
    if (next !== cur) {
      el.setAttribute(a, next);
      rec[a] = { orig, last: next };
    } else {
      rec[a] = { orig, last: cur };
    }
  }
}

export function translateTree(root: ParentNode, lang: Lang): void {
  if (root.nodeType === Node.ELEMENT_NODE && shouldSkipElement(root as Element)) {
    // Even inside skipped parents, attributes like title on wrappers should not be touched.
    return;
  }
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
    acceptNode(node) {
      if (node.nodeType === Node.ELEMENT_NODE) {
        if (shouldSkipElement(node as Element)) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      }
      if (node.nodeType === Node.TEXT_NODE) {
        if (shouldSkipElement(node.parentElement)) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      }
      return NodeFilter.FILTER_REJECT;
    },
  });
  const nodes: Node[] = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) nodes.push(n);
  for (const n of nodes) {
    if (n.nodeType === Node.TEXT_NODE) translateTextNode(n as Text, lang);
    else translateAttrs(n as Element, lang);
  }
  if (root.nodeType === Node.ELEMENT_NODE) translateAttrs(root as Element, lang);
}

let i18nStarted = false;

export function initI18n(): void {
  if (i18nStarted || typeof document === 'undefined') return;
  i18nStarted = true;
  const langNow = () => getPrefs().lang;
  translateTree(document.body, langNow());

  onPrefsChange((p) => {
    translateTree(document.body, p.lang);
  });

  let scheduled = false;
  const run = () => {
    scheduled = false;
    translateTree(document.body, langNow());
  };
  const obs = new MutationObserver(() => {
    if (scheduled) return;
    scheduled = true;
    queueMicrotask(run);
  });
  obs.observe(document.body, {
    childList: true,
    characterData: true,
    subtree: true,
    attributes: true,
    attributeFilter: [...ATTRS],
  });
}
