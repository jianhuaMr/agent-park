---
name: verify-park
description: 检查对 Agent Park 的改动：单元测试、在打开着的真应用里操作和截图、模拟很慢的显卡和切走窗口、在容器里跑真窗口测试（不弹窗口）。改了应用的行为、画面或测试，在提交和推送之前用；只改文档时不用。
---

# 验证 Agent Park 的改动

先写下这次改动“看得到的结果”和“怎样算错”，再选下面够用的几步。看过才算，不凭测试绿了就说画面对。

| 改了什么 | 要做的 |
| --- | --- |
| 任何代码 | 1 |
| 人的行为、画面、界面 | 1、2 |
| 出帧、镜头、休眠 | 1、2（含 `quiet.js`）、3 |
| 窗口、设置、副屏、挂件、测试本身 | 1、3 |
| 手感、流畅 | 1、2，再加 `scripts/turn-check/`（要有显卡的机器） |

## 1. 单元测试

- `npm run typecheck`，然后 `npx vitest run <改到的目录>`。公园的测试可以分四份同时跑：`--shard=1/4` 到 `4/4`。推送前跑全部 `npm test`。
- 新测试要先证明看得住：暂时去掉修复，它必须失败。去掉也能过的测试要重写。
- 随机的失败不当成“老毛病”：同一条在改之前的代码上跑同样多遍再下结论。

## 2. 在真应用里看

应用一直开着，只有一个窗口，用编造的会话和临时文件夹，不碰装好的应用和真的会话。

```bash
npm run build && node scripts/lab/open.mjs                # 放后台，用完结束这个进程
node scripts/lab/do.mjs scripts/lab/checks/shot.js        # 截图，路径在结果里，要打开看
node scripts/lab/do.mjs scripts/lab/checks/film.js        # 之后的片段里可用 S.film(id, 名字, { n, ms })：把一个人的动作连拍成一条
node scripts/lab/do.mjs scripts/lab/checks/quiet.js 70    # 慢显卡：转完几张停，没人看时按时停
```

- 改了源码：重新 `npm run build`，再在片段里 `await page.reload()`。
- 自己的检查写成一小段 JS（见 `do.mjs` 开头）。`S.s[0..7]` 是编造的会话：`ask()` 交代任务，`call()` 用工具，`fail()` 出错，`finish()` 交付；`session(n, 目录)` 再造一个（要过去的时间就给新会话带上时刻）。引擎在页面的 `window.__aoEngine`。
- 临时换掉引擎里的函数，用完在 `finally` 里还原。值得再用的检查放进 `scripts/lab/checks/`，返回 `{ ok, … }`。
- 行为要连续看够时间，再截图看画面：有没有互相穿过、浮空、挡脸、字叠字。

## 3. 真窗口测试

直接跑 `npm run test:e2e` 会反复开关窗口。有人在用这台电脑时，放进容器：

```bash
node scripts/lab/e2e-docker.mjs tests/e2e/watching.spec.ts
```

- 不写文件名就是全部；`--unit` 先跑全部单元测试。第一次要做镜像。Docker 不是默认的那个时设 `DOCKER_HOST`。
- 容器里没有显卡：“对不对”算数，“快不快、顺不顺”不算数。失败时的截图在 `artifacts/e2e-docker`。
- 它是 Linux。Windows 和 macOS 自己的行为看 CI。

## 4. 推送以后

看 CI 每一组。红的先看日志里哪一条、期望多少、实得多少，再说原因；没跑成（机器没排上）和没通过分开说。

## 不能做的

- 不放宽时限和限值来变绿。
- 不停掉、不改动不是自己开的进程、容器和虚拟机。
- 会话、截图、测试数据里只用编造的内容。

## 报告

分开写：看过的（怎么看的、数字）、推断的、没测的。
