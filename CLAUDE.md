# Agent Park — 仓库常设规则

## 和 Agent Office 的关系

- 本项目从 Agent Office 的公园场景分出来，独立开发，方向由本项目自己定；以后是否合并再判断。两边共用分家前的 git 历史，所以随时可以比较和合并。
- 对外标识必须和 Agent Office 不同，两个软件要能同时安装和运行：名称、appId、数据文件夹、事件端口（47831）、事件地址（`/park-hooks/`）、快捷键（字母 P）、图标。`tests/unit/apart.test.ts` 守着这几条。
- 应用自己不检查更新：`HAS_RELEASES = false`、`publish: null`。内测版由 `.github/workflows/beta-release.yml` 发布，只发 CI 装过、启动过、卸载过的那个安装包，见 `docs/RELEASING.md`。绝不能指向 Agent Office 的发布页，否则会把自己更新成另一个软件。
- 内部名字（`window.office`、`OfficeEngine`、`AGENT_OFFICE_*` 测试环境变量等）暂时保留，不影响使用者，改掉只会让以后合并变难。
- `docs/` 里哪些文档现在有效、哪些只是分家前的记录，见 `docs/README.md`。

先读 `docs/AGENTS.md`（实现者守则）和 `docs/RELEASING.md`（发版、CHANGELOG 与提交信息规则）。
改动只通过 PR 进入 `main`，哪些 PR 必须人工审批、哪些检查全绿即可合并，见 `docs/APPROVALS.md`。

## 隐私（本仓库是公开仓库，长期有效）

- 本仓库是**公开**的：提交进来的任何内容所有人都能看到，并且会永久留在 git 历史里。
- 不得把维护者的个人信息写进文件、提交信息、CHANGELOG、Release 说明或测试数据：姓名、账号、邮箱、设备、机器名、操作系统/使用习惯，以及他们在做的其他事情、私下对话的内容。
- 写“为什么”时只写技术/产品上的理由。
- 测试 fixture 必须是合成数据，或者完全中和（会话 id、时间戳、请求/消息 id、客户端平台、入口、归属等元数据全部替换或删除，正文用占位文本）。
- 不确定某段内容算不算个人信息时，就不要提交它。

## 版本与提交

- 每个改动，无论多小，都通过一个提交完成，并出现在 `CHANGELOG.md` 对应版本的“开发记录”里。
- 提交信息：标题写“做了什么”，正文写“为什么”。
- 版本号只对应一个构建：已发布的版本永不覆盖、永不重新上传。详见 `docs/RELEASING.md`。
