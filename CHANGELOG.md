# Changelog

每个版本的改动。格式：给使用者看的说明在前，“开发记录”列出每个提交和原因。
分家之前的历史见 Agent Office 的 CHANGELOG（本仓库 git 历史中也保留着）。

## v0.1.0 — 开发中

第一个内测版。Agent Park 把这台电脑上的 Claude Code、Codex 和 Antigravity CLI（反重力 CLI）会话画成公园里的人，谁在忙、谁在等你、谁做完了，抬头就看得见。只有 Windows 10 / 11（64 位）的安装包。

### 新功能

- 主窗口、桌面挂件和第二块屏幕画的是同一座公园：干活的人在长桌边和野餐垫上，等你的人走过来举手，闲着的人在池塘边和树下休息。
- 全新的图标和界面：米白的纸面、深色的字、叶绿色的按钮。黄色只表示“有人在等你”。
- 桌面挂件有三种样子，右键或在设置里随时切换：排队小人（背景透明，等你的人跑来站成一排）、小岛、状态条；有小、中、大三种大小。
- 除了 Claude Code，也能看见 Codex（命令行、`codex exec`、桌面应用）和 Antigravity CLI 的会话：每个会话一个人，同样有在忙、等你、出错、已交付，名单和详情里写着来自哪个工具。只读它们的会话记录，不改动任何文件。
- 设置 → 接入：看这台电脑上找到了哪些工具，每个工具一个开关。关掉后它的人立刻离开公园，打开就回来。
- “在终端继续”和“复制恢复命令”按各自的工具来（`codex resume`、`agy --conversation`）。
- 精准模式（可选，只支持 Claude Code）：Claude Code 直接把会话事件告诉公园，“等你授权”不再靠猜。
- 有安装程序：装给当前用户，不需要管理员权限，桌面和开始菜单里都有图标。
- 可以和 Agent Office 同时安装、同时运行，设置、数据和事件互不影响。

### 注意事项

- Codex 和 Antigravity 没有精准模式：它们的“等你”除非记录里写明，都是推测，带“?”。
- 安装包没有代码签名，第一次运行时 Windows 可能提示“Windows 已保护你的电脑”：点“更多信息”，再点“仍要运行”。
- 关掉主窗口后公园留在托盘图标里，要退出请右键托盘图标。
- 显示或隐藏主窗口的快捷键是 Ctrl+Alt+Shift+P（macOS 为 ⌥⇧⌘P）。被别的软件占用时，设置 → 关于 里会写明。
- 不联网检查更新，新版本要自己下载安装，设置会保留。
- 卸载时会删掉精准模式写进 Claude Code 的条目和开机启动；`%APPDATA%\Agent Park` 里的设置和名字会留下。
- 电脑的显卡画不出公园时，会改用 Agent Office 的像素办公室画面。

### 开发记录

- `bc828ff` [Park] Split from Agent Office: own name, data, port, hook address, shortcut, icon; no update channel
  - 为什么：公园和像素办公室要往不同方向发展。两个软件会同时安装，标识不分开就会互删事件条目、互相更新。
- `915f4f3` [Brand] New logo, app icon and line icons
  - 为什么：原来的像素图标和手绘的公园不是一个风格，小尺寸也看不清。图标由 `npm run icons` 从 SVG 生成。
- `2c449ae` [Park] First beta: park look, painted portraits, three widget forms, Codex and Antigravity, installer, Windows CI
  - 为什么：公园外面的界面、头像和挂件还是像素办公室的样子，装上去不像一个完整的软件。
  - 挂件默认是排队小人：背景透明，只留一条草地，一眼看出谁在等；形态列在 `src/shared/widgetForms.ts` 一处，以后加新样子不用改别处。
  - 显示卡上下文在画头像时丢失，不会再留下空白头像。
  - 为什么：三种工具的会话都留在本机，只看其中一种，抬头看到的就不是全部。每个工具是独立的来源，一个读不了或没装，不影响另外两个。
  - 工具从会话 id 的前缀判断（`src/shared/provider.ts`），状态机按会话选用各自的工具词汇。
  - Codex 每天第一个会话会新建日期文件夹：每秒看一次当天的文件夹，不用等 10 秒才出现。性能、长跑和安装包检查脚本也不读本机的 Codex、Antigravity 文件夹。
  - 界面文字去掉办公室的说法；“以前从公园启动的会话”一栏删掉，因为公园不启动会话；挂件大小改为小 / 中 / 大。
  - 快捷键被占用时在“关于”里说明；以前注册失败没有任何提示。
  - 卸载程序用 `--remove-hooks` 让应用自己删掉精准模式的条目：否则卸载后 Claude Code 会一直往没人听的地址发事件。升级时不删。
  - Windows CI 会安装、启动、截图、覆盖安装再卸载安装包；内测发布只上传通过这些检查的那一个文件，已发布的版本不会被覆盖。
- `72196c0` [Test] Window tests: current texts, computers with two screens, no early reads
  - 为什么：几个开窗口的测试还按旧文案、单屏和固定时机写，在双屏电脑上会误报失败。
- `5b41152` [CI] Window tests on three runners, installer check on its own
  - 为什么：没有显卡的机器上开窗口的测试要跑十几分钟，安装包的检查还要排在它后面。分开同时跑，结果来得更快。
- `b5270f8` [Test] The empty park's line sits a little below the top edge
  - 为什么：新界面把这行字放在离顶边 12 像素的地方，测试还按贴边的旧样子量。
