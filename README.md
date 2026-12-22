# Agent Park

桌面上的一座公园。你本机的 Claude Code 会话在里面是一个个人：在长桌边干活、在野餐垫上开小组会、举手等你授权，闲下来就去池塘边或树下歇着。

- 只读：只显示会话，不启动、不操作会话。
- 所有数据在本机处理，不上传，不联网。
- 主窗口、桌面挂件、第二块屏幕的展示模式，画的是同一座公园。

## 精准模式（可选）

在设置里点“安装”后，Claude Code 会把会话事件直接告诉 Agent Park，“等你授权”不再靠猜。

- 只有点了“安装”才会改 `~/.claude/settings.json`。改之前先给你看改动，并自动备份。
- 只增删本应用自己的条目（地址是 `http://127.0.0.1:<端口>/park-hooks/<令牌>`），你自己的和 Agent Office 的条目都不动。
- “彻底移除”会删掉本应用写过的所有条目。安装前就为空的事件数组 `[]`、安装前就为空的 `"hooks": {}` 会一起删掉，因为装过之后分不出是谁加的。

## 从源码运行

需要 Node.js 22.12 以上。

```
npm ci
npm run build
npm start
```

检查：`npm run typecheck`、`npm test`、`npm run test:e2e`。

## 画面

人物、树、家具全部由代码生成，没有素材文件，也没有额外依赖。做法见 [docs/PARK.md](docs/PARK.md)。

## 和 Agent Office 的关系

本项目从 Agent Office 的公园场景分出来，独立开发。两个软件可以同时安装和运行。

## License

MIT
