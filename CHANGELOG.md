# Changelog

每个版本的改动。格式：给使用者看的说明在前，“开发记录”列出每个提交和原因。
分家之前的历史见 Agent Office 的 CHANGELOG（本仓库 git 历史中也保留着）。

## v0.1.0 — 开发中

Agent Park 从 Agent Office 分出来，成为独立的软件。

- 打开就是公园：主窗口、桌面挂件和展示屏都画公园。
- 可以和 Agent Office 同时安装、同时运行，设置、数据和事件互不影响。
- 显示或隐藏主窗口的快捷键是 Ctrl+Alt+Shift+P（macOS 为 ⌥⇧⌘P）。
- 暂时不联网检查更新。

### 开发记录

- `bc828ff` [Park] Split from Agent Office: own name, data, port, hook address, shortcut, icon; no update channel
  - 为什么：公园和像素办公室要往不同方向发展。两个软件会同时安装，标识不分开就会互删事件条目、互相更新。
