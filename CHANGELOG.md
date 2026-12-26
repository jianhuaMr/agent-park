# Changelog

每个版本的改动。格式：给使用者看的说明在前，“开发记录”列出每个提交和原因。
分家之前的历史见 Agent Office 的 CHANGELOG（本仓库 git 历史中也保留着）。

## v0.1.6 — 2026-12-26

让提醒可信、交活不漏、一点就到。包含 v0.1.5 的全部改动。范围和验收标准见 `docs/tasks/V016.md`。

### 改进

- 只是猜测的“可能在等你”不再举手，也不用黄色：人留在原位静坐，头上一个灰色“?”，不算进“等你”的人数，不响提示音，也不弹小条。确定在等你时才叫你。
- 每份交活单独记“看没看过”。同一个人连交几份，只看最后一份，前面的仍标着“没看过”，在交付卡片里逐份打开；关掉对话、睡眠、重启都不丢。
- 对话结束后，没看过的交付不再跟着人消失：人留在原位等你看，最多两天。
- 有人等你时，卡片上多一个“去处理”：Claude 和 Codex 软件里的对话直接请它们打开那一个，Orca 和 Antigravity 只打开软件，并写明要找哪个对话。终端里的对话说明在哪处理。绝不为此另开一个会话。

### 修复

- 在 Orca 里开的 Codex 对话不再说成在 Codex 软件里。

### 开发记录
- `d0ced26` [Park] A guessed wait calls nobody: no raised hand, no amber, no sound
  - 为什么：举手举错几次，就没人再信举手了。猜的只留灰色“?”，单独计数，排在交付之后，也不出声；确定了才叫人。小岛上保留“?”，否则看起来像在休息。
- `51c4e91` [Park] Every delivery is looked at by itself, and outlives its session
  - 为什么：以前对话一关，没看的交付就跟着没了；连交几份时后一份盖住前一份。现在逐份记“没看过”，重启也在；离开的人留着等你看，位子不够时让位，不多招人。
- `d508915` [Park] Go and handle it: the card brings the session's program to the front
  - 为什么：知道有人等你，还得自己去翻是哪个对话。现在卡片直接请那个软件打开它；做不到就只打开软件并写明找哪个，绝不多开会话。
- `a492b33` [Fix] What was looked at stays looked at, and what was not is not lost, across restarts and sleep
  - 为什么：上线前审查找出的漏洞：重启后同一份记两次、睡醒后看过的又冒出来、自动续做的前几份丢失、“全部已阅”没清旧的、清空后人还留着；“去处理”认准软件再打开，做不到的系统上不出按钮。
- `33edab3` [Docs] v0.1.6 is settled, with everything of v0.1.5 in it
  - 为什么：一个版本号只对应一个构建：先写定这一版包含什么，再打包。

## v0.1.5 — 未发布

画风不变，画面更干净，岛上多一点轻的动静。范围和验收标准见 `docs/tasks/V015.md`。没有单独做安装包，随 v0.1.6 一起。

### 改进

- 人的身体、袖子和裤子连成一体，弯手肘和膝盖时没有接缝。
- 草地、沙地和石头更干净，影子不发灰；圆的小东西和木板的边更顺。
- 打开软件时镜头近一些，落在池塘和长桌之间；“看全岛”还是整座岛。
- 长桌的木牌移到桌后的草地上，不再被人头挡住。
- 偶尔那阵风吹过时，树冠轻轻晃，水面、睡莲跟着慢慢荡。
- 打字一阵一阵的，走路时重心跟着脚步，站着时会慢慢换重心。
- 有人等我时招呼得更清楚；每次交活都有放下、转身、点头；干完一段活的人会松口气，干久了伸懒腰。
- 没人干活时，更常有人散步、喂鸭子、聊天。
- 声音（默认关）：文件夹落桌有一声轻响，窗口在前面时有很轻的风声和水声。
- 转到背面时，牌子会站到看得见的一侧；树冠后面的人不再发绿。

### 修复

- 细树干从某些角度点不中。
- 卷发的头像被圆框切掉一点。
- 没有好显卡的电脑上，转动和打开比上一版慢很多。
- 刚打开就把窗口拉大时，近一些的镜头不跟着变大。
- 人不再贴着长桌的木牌穿过去；名字很长时，最外侧仍可能擦到。

### 注意事项

- 没有东西动时照旧不画；刮风的次数和条件没有变。
- 树的影子不跟着树冠动。
- 没人干活时，有人走动的时间多了，会稍多用一点电。

### 开发记录
- `7ae6b12` [Park] Cleaner surfaces, people in one piece, a closer first look, and a wind that moves crowns and water
  - 为什么：同样的画风，接缝、脏点和小折角让画面显得粗糙；两个人干活之间又没有东西动。风沿用原来那阵，出帧规矩不变，要用的数在打开时就算好。
- `e03cdde` [Test] The first look, the wind, the pond and the smoother models are checked
  - 为什么：原来的窗口测试以为一打开就是整座岛，现在开场更近，要单独检查；风、水面和木牌也要有检查守着。
- `4f6f920` [Docs] v0.1.5: what it is to be, what it costs, and its number
  - 为什么：先把范围和画风的边界写下来，再谈下一步；还没有安装包。
- `9e6839e` [Fix] A computer without a graphics card turns and opens the park quickly again, and the first look grows with its window
  - 为什么：新的身体三角形多了几倍，开场又离得更近，没有显卡的机器转一张要三倍时间；开场的远近是按最初的窗口大小定死的。
- `87e3fb2` [Park] Waiting, handing over and resting are seen from afar; more goes on in a quiet park; sounds of wind, water and paper; signs are readable from behind
  - 为什么：这三个动作最要紧，却做得太小；没人干活时太久没有动静；转到背面看不到牌子；声音默认关。
- `887368b` [Fix] A slow card draws the lighter models in every movement, also close by
  - 为什么：合影时镜头比原来的上限更近，那里仍用最细的模型，慢机器上飞回去超过二十秒；开场的测试要等引擎收到新的窗口大小，不对时说出看到的数。
- `b02a8d6` [Fix] The first look also grows out of a small window
  - 为什么：窗口从很小变大时，整座岛都装得下，镜头会自动居中，这被误当成有人动过镜头，近景就不再跟着变大。
- `687eba5` [Test] The ways back to the main view are two tests
  - 为什么：两件事写在一条测试里，没有显卡的机器上早就快到时限了；拆开后检查的内容不变。
- `2c6db01` [Test] The tests know that people stroll, the wind takes its time and a pointer rests
  - 为什么：没有显卡的机器上，测试点的是人刚才的位置、没等一阵风过去、或在展示屏的鼠标收起来以后才去读；合影站位的用时改为和高刷新率屏幕的一帧（6.9 毫秒）比；滚轮拉到最远单独成一条。
- `a17e427` [Fix] Where every picture takes long the camera goes on by the time that passed
  - 为什么：没有显卡的机器上，镜头每张画面只走二十分之一秒，两秒的路要画四十张、用十几秒，像素也要这么多张才降下来；现在看出跟不上，就按真实时间走，像素一次降到位。跟得上的机器不受影响。
- `4ddd00f` [Test] The folder of a test goes when everything in it is written
  - 为什么：员工相关的测试收尾时只等员工文件写完，没等“已看过”的记录；机器忙的时候，它正好写进正在删除的文件夹，本来通过的测试就报错。
- `94bdfe6` [Test] Three moments of a small move are three tests
  - 为什么：一条测试依次跑三种时机，时限却只有一条的；云端机器慢的时候刚好超过 30 秒。拆成三条，检查的内容不变。

## v0.1.4 — 2026-12-25

内测小样。画风不变，把画面做得更清楚、更精细：先做清晰度、人、圆桌和圆冠树。范围和验收标准见 `docs/tasks/V014.md`。

### 改进

- 高清屏上按原始清晰度画，不再放大。
- 圆的东西近看不再有折角，小路和广场的边是顺的。
- 笔触变柔和，沙地有细沙点，木头有木纹。
- 人的手有了拇指，鞋有鞋底和鞋带，衣服有领口、袖口和下摆，头发有发丝，马尾是一条顺的曲线。
- 笔记本电脑有键盘和触控板，杯子有把手，里面有咖啡。
- 圆桌和凳子的边是圆的；圆冠树有成组的叶子。

### 注意事项

- 画面更清楚，显卡每画一张多用约三成时间。没有东西动时照旧不画。
- 长桌、长椅、大树、池塘等还是原来的样子，这一版先看方向对不对。
- macOS 仍是试用包，没有 Apple 的签名认证，第一次打开要按 `docs/MACOS.md` 第 1 节允许一次。更新前先按 ⌘Q 退出。

### 开发记录
- `6f7b92b` [Park] Sharper, rounder and finer: people, the round tables and three trees
  - 为什么：高清屏上画面是放大出来的，近看有折角，沙地像木地板；手、鞋、杯子和键盘太粗。画风、颜色和位置不变。
- `7368a70` [Docs] v0.1.4: what the sample is to show, what it costs, and its version
  - 为什么：小样要靠看来验收，所以先写清范围、量过的代价和改过的测试。
- `c970d29` [Test] Pictures while nothing moves are counted again when a breath of wind fell into them
  - 为什么：鼠标刚动过后会起风，正好落进数画面的四秒里就误报。上限没动。

## v0.1.3 — 2026-12-25

内测小样。岛上先腾出地方，把一场野餐从头到尾做到位，再让草和彩旗随风动一动。范围和验收标准见 `docs/tasks/V013.md`。

### 新功能

- 野餐从头到尾重做：点一下篮子，附近闲着的人先看过来，再走近、坐下、伸手取、咬、嚼，一口一口变小，吃完坐一会儿再走。
- 每个人吃东西的样子不一样，同一个人永远是同一种；两个人都最爱同一样时会同时伸手，对看一眼，一个人让，下次换另一个人让。
- 偶尔有一阵风从岛的一头吹到另一头：草低头，彩旗扬起来，戴帽子的人按住帽子。

### 改进

- 野餐垫平时只铺一张，其余三张卷着放，有人要用时自己滚开，没人用一阵后再卷好。能坐的位子没有变少。
- 彩旗绳少了一根杆子，拉到白桦树上；圆桌的木牌移到桌边草地上；桌上工作的人，步骤小旗改放在电脑前方。人的脸和手不再被挡住。
- 坐下野餐的人尽量脸朝正面。

### 修复

- 有人还在别处看书时被叫去一起野餐或下棋，整座岛偶尔会停住一秒。
- 坐在圆桌正面凳子上的人，步骤小旗不再被自己的身体挡住。

### 注意事项

- macOS 仍是试用包，没有 Apple 的签名认证，第一次打开要按 `docs/MACOS.md` 第 1 节允许一次。更新前先按 ⌘Q 退出。
- 没有在这些机器上试过：Intel 处理器的 Mac、高刷新率屏幕、触摸屏、有独立显卡的电脑。

### 开发记录
- `a17cb61` [Park] A picnic from the first look to the last crumb, blankets that roll out, and a gust now and then
  - 为什么：自己做的事翻来覆去就几个动作，四张垫子、杆子和木牌又挡着脸。先腾地方，再把一件事做到位；没有东西动时照旧不画。
- `e63311e` [Fix] Who still reads somewhere else is not counted as there for the picnic
  - 为什么：同一步里既让人出发又去问他坐在哪，出错后整座岛停一秒。
- `e73a120` [Docs] v0.1.3: what the sample is to show, and its version
  - 为什么：小样要靠看来验收，所以先把范围、限值和改过的测试写清楚。


## v0.1.2 — 2026-12-24

还在开发中。整个窗口变成一张画布，功能悬浮在边缘；岛上的人有自己的事做，东西之间有来有往，日子久了岛上留下痕迹。范围和规矩见 `docs/tasks/V012.md`。

### 新功能

- 整个窗口都是公园，按钮和面板悬浮在边上。
- 没有活的人会起来做自己的事：下棋、喂鸭子、打水漂、看风景、打盹。
- 东西之间有来往：叶子落在打盹的人头上，小鸟来啄碎屑，同事顺手帮忙。
- 岛有记忆：合影挂在彩旗绳上，坐久的位子上有各人的东西，老朋友回来有人挥手。
- 副屏上的公园和主窗口一样能点、能转、能缩放。
- 开专注时主窗口也安静下来。

### 改进

- 人站、走、坐和拿东西的动作重新调过；走路会绕开别人和东西。
- 野餐篮里有五种吃的。
- 没人看着、没有东西在动时不再画，省电。
- 草地上工作的人，步骤小旗从正面看得清；合影时脸不再被松树挡住。

### 修复

- macOS：合上盖子睡一夜后，等你授权的人还在等你，不会从公园里消失。
- macOS：鼠标滚轮慢慢滚一格也能缩放，和其他系统一样。
- macOS：全屏时关窗口再打开，页面不用重新加载，也不留下空的桌面。
- macOS：输入框和选中的文字有右键菜单；菜单栏图标的菜单打开时内容不再变动。
- macOS：设置等对话框不再压住左上角的红绿灯；系统的“降低透明度”生效；焦点框不再可能是橙色。
- 离开一阵回来，桌面挂件上“你不在时”的摘要不再被走到鼠标底下的人的小卡片盖住。
- 从菜单再次打开的欢迎页可以按 Esc 关掉。

### 注意事项

- macOS 目前只有试用包，没有 Apple 的签名认证，第一次打开要按 `docs/MACOS.md` 第 1 节允许一次。更新前先按 ⌘Q 退出。
- 没有在这些机器上试过：Intel 处理器的 Mac、高刷新率屏幕、触摸屏、有独立显卡的电脑。

### 开发记录

- `0fb266e` [Docs] v0.1.2: where v0.1.1 stopped, what is left, what holds for the next round
- `7ba2e7b` [Docs] v0.1.2: the window as one canvas, what is decided so far
- `d4d8ecc` [Docs] v0.1.2: the main view changes in this version
- `ca1c3e9` [Docs] v0.1.2: what free people do, when they leave, and when the park may stay alive
- `4b33ccb` [Docs] v0.1.2: the side panel is to be defined anew; two proposals dropped
- `53fb309` [Docs] v0.1.2: the widget's heartbeat test fails twice in the cloud; to be looked into
- `447aede` [Docs] v0.1.2: the side panel's layout is decided; the main view stays as it is
  - 为什么：范围已经够大，主视角这一版不动。
- `5ace5bb` [Docs] v0.1.2: the whole scope, its rules and how it is judged
  - 为什么：多个部分同时做，先把范围、文件归属和验收写死。
- `0d7f9ef` [Park] Version 0.1.2, with its section in the CHANGELOG
- `8d1e4b3` [Park] v0.1.2: names kept for the new poses, things, settings and what the island remembers
  - 为什么：行为、模型、界面和记忆同时做，名字和接口先占好位；现有画面不变。
- `95ae40f` [Park] v0.1.2: the page's side of the island's memory, by name
- `f2e840a` [Docs] CHANGELOG: the first commits of v0.1.2
- `abcc088` [Docs] v0.1.2: macOS is adapted in this version; what is decided so far
- `cfe4162` [Park] Island memory: checking, adding up, fading and photos as pure logic
- `b3a8393` [Park] Island memory: the store in the app's data folder and its channels
- `83e1552` [Park] Island memory: the park's link to it, the small picture, the mock
- `4b12638` [Park] Island memory: the small picture shows the park, not the card's paper
- `6974759` [Test] Island memory through the real preload and main process
- `198dd44` [Park] Merge the island's memory: store, channels and the page's link
- `4d375c5` [Park] v0.1.2: the rules of the people page, the activity page, the name card, the notes and Esc, as pure modules with tests
- `4b82250` [Park] v0.1.2: settings for how long free people stay, and a button that clears what the park remembers
- `b691dd3` [Park] v0.1.2: the window is one canvas; corners, floating panel, name card and notes replace the bar, the side panel and the ticker
- `2d7232b` [Park] v0.1.2: the words over a head and on a board, as pure text rules
- `15a83f7` [Park] v0.1.2: marks, a word on a change, a name under the pointer, names on the boards
- `b096bfc` [Park] v0.1.2: drop the strings of the bar, the side panel, the ticker and the empty-park line
- `ddd1cdc` [Park] Board names a little larger and lighter
- `a079e86` [Park] Merge the words over heads: marks, a word on a change, names under the pointer, board names
- `17b4000` [Park] Add the way out, room for photos on the bunting line, and the door's place on the big tree
- `def6f1f` [Park] Model the v0.1.2 props instead of stand-in balls
- `9bbd080` [Park] Make the 21 v0.1.2 poses real, with headphones and four more foods in the hand
- `4c05386` [Park] Add the photo card that hangs on the line of memories
- `3175461` [Park] Add a study sheet to the playground for looking at poses and props up close
- `29cc282` [Test] Cover the new poses, props, exit, photo line and photo card
- `fca14d9` [Park] Merge the canvas: floating corners, panel, name card and notes
- `1c0655b` [Park] Mock: one clearParkMemory after the merge
- `71145f6` [Park] Merge the models and poses of v0.1.2
- `c78527a` [Park] Add a helper that puts a prop in a hand or on a head
- `8a6c8c5` [Park] Add the rule for where each project sits
- `88d5e4a` [Park] Add the rule for who has left the park
- `b92d774` [Park] Seat projects together, add the way out, places to sit and the rest when nobody watches
- `886d62a` [Park] Merge the park's order: projects together, a way in and a way out, places to sit, rest when nobody watches
  - 为什么（以上第一轮）：界面、人头上的字、模型与姿势、公园秩序、记忆五个部分各自在独立的工作目录里做，做完逐个并入；合并提交里解决了它们之间的冲突。
- `b252e32` [Park] macOS: hide the title bar, put the traffic lights on the canvas, tell the page about full screen
- `222689d` [Park] macOS: an app icon on Apple's grid, and a menu bar icon that shows when somebody waits
- `1d3d0e4` [Park] macOS: the whole menu bar, a Dock menu, and a Dock number for who waits only
- `b7d0a73` [Park] macOS: a click in Notification Center still finds its person hours later
- `eaba930` [Park] Board: a tablet used as a display comes first, and on macOS it stays when the Space changes
- `9f781aa` [Park] macOS: two fingers on a touchpad turn the island, a pinch zooms, a double tap goes to the main view
- `4ede853` [Park] macOS: two disk images, opened, checked and started by CI on every change
- `b2f95ce` [Docs] v0.1.2: what moves to the next version
- `4853363` [Docs] macOS: what was adapted, how to open the trial build, and what to look at on a real Mac
- `11a3cdd` [Test] The number on the Dock is counted in dock.ts: the rule about one shared selector looks there
- `d255cc0` [Park] macOS: the island stands under fingers that stop, and the small one only turns, up and down as well
- `e1b5e9b` [Docs] v0.1.2: a candidate for the next version, people who walk over to another project
- `9cba6c4` [Park] macOS: more room for the traffic lights, and every number in sight in the narrowest window beside a panel
- `724ac92` [Park] Tray and notifications: commas and brackets instead of the middle dot
- `5e2377f` [Docs] macOS: name the four things that are written but wait for a Mac in the next version
- `d9b5b5d` [Park] Merge the macOS work into v0.1.2
  - 为什么（以上）：把推到下一个版本的内容写进任务书；macOS 上按系统的规矩来（隐藏标题栏和红绿灯、完整的菜单栏、程序坞菜单和角标、菜单栏图标、通知、触控板、平板副屏、挂件面板窗口、两个试用磁盘映像和对应的检查）。托盘和通知里的中间点换成逗号和括号，Windows 上相同。macOS 上的效果都还没有在真机上验证，见 `docs/MACOS.md`。
- `58d003b` [Docs] CHANGELOG: the macOS work and what moves to the next version
- `86ea40d` [Park] Add what each person is like, and the feelings their work gives them
- `151508a` [Park] Add places to spend a while, short gestures, cups that change hands and stones over the pond
- `888a760` [Park] Give free people things to do, alone and together, and let them care about me
- `2308498` [Park] Tell the park when I am back after a long time and when the pointer rests on somebody
- `715772e` [Park] Add free people and a single pastime to the playground
- `3a706a1` [Park] Relief after an error only when the work goes on or is done
- `fed86fb` [Park] Turn round when the others are gone, walk back from a step aside, and do not set out into somebody
- `d9a2536` [Park] Keep the second screen to a stroll now and then
- `e53c9d4` [Park] Bring the coffee to my side, also on a blanket; one cup a hand; count lifts from lift to lift
- `e3a1ec0` [Docs] PARK.md: what free people do, and what the second screen shows
- `18dd0f8` [Park] Keep the laptop shut while the next task is still in the air
- `16f4c61` [Park] Begin at once what is done where somebody already stands
- `f31503b` [Park] Walk softly past somebody asleep
- `d644495` [Park] Show what the island remembers: photos, own seats, old friends, a young tree
- `1a1d4bb` [Park] Let one thing lead to another: leaf, crumbs and birds, ducks and stones
- `a3492e5` [Docs] PARK.md: what leads to what, and what the island remembers
- `57a2aba` [Park] A project sits where there is room for it, not where one of them used to
- `8031933` [Park] Drop the rule that takes a new project to one member's old table
- `c408f13` [Park] Stand still after a click right beside me
- `615370f` [Park] Begin the notes anew when the memory was emptied
- `1e9811b` [Park] Give two of a kind at one table two colours
- `8e276c9` [Park] Walk softly in the main window alone
- `63229ee` [Test] Notes of an emptied memory are not told
- `c9ae37c` [Park] Time what only waits by the clock, and take the leaf off with air between the heads
- `c668281` [Park] Let who leaves on their last steps walk out instead of vanishing
- `d7ac6bf` [Test] Check the time of a note only where it has one
- `9edd904` [Docs] PARK.md: what waits by the clock, tables with room, colours of the things
- `f361084` [Park] Merge w2-sim into v0.1.2
- `44a5bd5` [Test] Look for words that leap where people sit close: one project at the long table
- `d8d780c` [Park] Boards as wide as their names, with the name painted on the face
- `7cd30e4` [Park] A name under the pointer hides no neighbour, and old news gets no word
- `ee2fc1f` [Park] The card goes round faces and controls; a narrow window's panel leaves the buttons free
- `9ab2879` [Park] A board's name is there or not, never half gone at rest
- `d8b4d7d` [Park] Dialogs, the detail menu and the follow note fit every window
- `8bb53e0` [Park] The boards step aside for the group photo
- `0069006` [Park] The follow note is always under the numbers; a note's focus ring is round
- `b087741` [Park] Merge w2-polish into v0.1.2
- `88849c7` [Park] Unwatched, a park at rest sleeps after three seconds by the clock
- `26d8081` [Test] Window tests follow the window that is one canvas
- `75020e0` [Test] The screenshots of the main window open the panel first
- `1a7043f` [Test] The widget's watchdog is tested on the widget alone
- `25cb7f4` [Test] A window without the focus: three seconds later nothing is painted, and it goes on afterwards
- `ee69f6c` [Test] One project at one table under its name, and I sit down where I click
- `a6ef22b` [Test] The four corners, the panel, the card, the details, the notes, Esc and the new settings
- `082b15a` [Test] The photo's zoom is tested in a window that leaves room to come closer
- `3bee01d` [Test] A click on somebody waits until the island rests
- `3eea79f` [Test] Unwatched, the word about a change may have its three seconds first
- `0fe5910` [Park] Merge w2-e2e into v0.1.2
- `f04cbad` [Park] Let the size that is on its way change around the hand that moves the island aside
- `49aaf82` [Park] Let two photos that are painted at once end each on their own
- `be4a56a` [Park] Leave half of a very slow card's time to the rest of the window
- `7899e0d` [Park] Give back the memory of the island's models and, while the window is away, of its pictures
- `25311a3` [Park] The photo keeps a sun map of its own while it is painted beside a moving island
- `371000d` [Park] Merge w2-old into v0.1.2
- `4103fcf` [Park] Engine: a window that is looked at without the focus can play on
- `06ca229` [Park] The canvas of the main window becomes one that another window can use
- `d82d36a` [Park] The main window opens a person, a delivery or a profile that another window asks for
- `d11e073` [Park] Board mode takes the mouse: names, the card, turning and zooming as in the main window
- `e3dfe57` [Test] Board: the mouse does on it what it does in the main window, and no window moves
- `ed7e613` [Docs] Board mode: what the mouse can do on it, and what is still to be tried on a Mac
- `67a0d04` [Park] Merge w2-board into v0.1.2
- `99d5cd7` [Docs] v0.1.2: the handover, one list of what is open, and the merged streams in the record
  - 为什么（以上）：没事的人有自己的事做，东西之间有来往，岛记得发生过的事；界面按试用反馈打磨；真窗口测试跟上新界面；留下的旧问题；副屏原来按只读设计，在平板当显示器时点不了，改成和主窗口一样能用鼠标。
- `b295631` [Park] People stand up straight, and an elbow never flips over
  - 为什么：髋太低，人人半蹲着站和走；手抬过肩时肘部一下子翻过去；托腮的手和手里的纸挡住脸。
- `6026037` [Park] Who has had nothing to do for long naps between two things, not for good
  - 为什么：空闲 5 分钟后就一直睡，做好的那些闲事几乎看不到。现在打一会儿盹，起来做点事，再回去。
- `abaebe1` [Test] Pointer: the three longest tests become many short ones, with the same cases
  - 为什么：机器忙时其中一项超时，它还在后台拨同一个时钟，后面几项跟着失败。时限不变。
- `a532dbb` [Test] Real windows: the button of the details is looked for in the details, and today may span two hours
  - 为什么：面板会提前排好一份看不见的页面，里面有同样的按钮；动态按小时分段，跨整点就有两段。
- `88a14a1` [Park] Bushes, stones, poles and bench ends are in the way
  - 为什么：寻路只认得树、桌子和池塘，人会从灌木、石头、彩旗杆里穿过去。池塘边唯一的窄道被一丛灌木占着，绕池塘走必然穿过它，所以把它挪到长椅后面；一个聊天的位置也从灌木边挪开。
- `a3afe74` [Park] Who walks steps aside for others
  - 为什么：以前只绕开坐着和站着的人，两个都在走的人会互相穿过。现在走路的人往前看两秒，提前绕开，绕不开就稍微让一让；合影散场改成一个接一个走。
- `ab10aaf` [Park] On a slow graphics card the picture becomes clear with the next one
  - 为什么：没有显卡或显卡很慢时一秒只画一张，转完岛以后的“变清晰”每张只推进二十分之一秒，停下后要再画五张、糊五秒。现在按真正过去的时间推进，一两张就清楚。
- `6cefd99` [Park] On a slow graphics card the park comes to rest in time when nobody watches
  - 为什么：没人看时 3 秒后一张也不该画；显卡很慢时一秒才出一张，最后一两张落到 3 秒以后。这时让人早一点停下。
- `0f2480a` [Park] Who has finished does not wait at the table until somebody looks
  - 为什么：交付了、还没被看过的人一直坐在桌边，可能坐几小时。文件夹放好并满一分钟后，和空闲的人一样去做自己的事；状态不变，有新任务或又有交付时马上让位。
- `b29af78` [Docs] The list: who has finished, and pictures that came late
  - 为什么：清单第 4、15 条写明现在的状态、查实的原因和没查实的部分。
- `0e773ae` [Park] What is eaten is held in the hand, not in front of it
  - 为什么：吃的东西比手大，把手挡住了，看着像浮在手前面。
- `f327917` [Park] After a long piece of work they turn round before the small cheer
  - 为什么：放文件夹时背对着看的人，握拳被身体挡住，等于没演。
- `26c8a74` [Test] The app held open for looking at, and window tests in a container
  - 为什么：单张截图看不出动作；试用工具让应用一直开着、能连拍。真窗口测试放进容器跑，不在正在用的电脑上弹窗口。
- `f07ca0d` [Docs] The list: food, feelings, and pictures when it should be quiet
  - 为什么：写明在应用里看过什么、改了什么，以及一项测试偶尔失败的原因。
- `5337b05` [Park] Put down on somebody, they stand beside them, not in them
  - 为什么：把人放到别人身上时，落地只隔 0.4 米，头宽 0.54 米，两个头嵌在一起。
- `e02a2aa` [Park] Who likes to nap is met by an old friend before they fall asleep
  - 为什么：爱打盹的人一闲下来就睡着，老朋友只找醒着的人，所以他们回来后永远没人来击掌。
- `12891bc` [Park] The face is on the name card when it opens
  - 为什么：头像只在岛停稳时才画，点人时镜头正在移动，卡片上的头像空 1.25 秒。
- `23a076a` [Park] No middle dots in sentences, and the note on clearing the memory is true
  - 为什么：界面定过不用中间点拼句子；清空记忆的说明写了这一版没有的小径，合影也不只存缩略图。
- `54fb4a3` [Test] The fitted park waits for whoever still stands outside the gate
  - 为什么：刚接上的会话会在门外站一瞬间，慢机器上测试正好拍在那一刻。
- `7dd4b40` [Fix] A widget hidden under the board stops drawing, also on macOS
  - 为什么：macOS 只在看得见的东西变了时才通知“显示/隐藏”。挂件先被副屏盖住再隐藏时收不到通知，会一直白画；反过来重新出现时可能停在省电状态。
- `515a855` [Test] Board: the place of the pointer is given, and the hidden widget is seen to rest
  - 为什么：鼠标测试假造一次移动时，副屏同时在查真鼠标的位置，33 毫秒后按真的更正，在 macOS 上必红。
- `dde1314` [Fix] Draw no faces ahead where the graphics card is far behind
  - 为什么：很慢的电脑上，提前画头像会占掉小岛的时间；先看显卡跟不跟得上，跟不上就不提前画
- `6d72b28` [Fix] End a goodbye when the session comes back, and a pastime at one's own seat
  - 为什么：走到一半会话又回来的人会一直呆站、不显示工作；在自己座位上下棋的人永远不结束，画面一直在画
- `919fd64` [Fix] Hang all photos in a quiet park, paint lost words anew, and draw no picture for the clock
  - 为什么：安静时绳子上只挂出一张照片；显卡重置后名字可能是空白；没人看时每分钟多画一张
- `094c2cc` [Fix] Never write over a memory that cannot be read, and say when emptying it failed
  - 为什么：文件被别的程序占用时会被当成空的、把小岛记忆覆盖掉；清空失败却说清空了
- `289c017` [Fix] Choose the only match of a search once, not with every piece of news
  - 为什么：搜索只剩一个人时，关掉的卡片会自己又弹出来，合影也会被打断
- `8b206df` [Fix] Let the pulse of who waits rest while the window is not in use
  - 为什么：没人看窗口时，“等你”的圆点还一直在动，白费电
- `fd8a12b` [Fix] Treat a photo from the line as the window it is
  - 为什么：看挂绳照片时，快捷键会操作到照片后面；副屏点“详情”会开在照片下面
- `2ebd7b9` [Fix] Remove a kept photo only when the memory without it is on disk
  - 为什么：记忆文件损坏后再拍一张，会把旧照片全删掉；写盘失败时也照样删最旧的一张；退出时还没写完的旧内容会盖住最后一次保存。
- `0d6291f` [Fix] Make a late-named Antigravity helper join its parent, and lose no steps to a failed read
  - 为什么：帮手超过 30 秒才认出上级时，会一直当成独立的人；读到一半出错时，前面读到的内容会丢。
- `d60fe91` [Fix] Read Codex threads oldest first, so a helper's helper finds its root
  - 为什么：先读当天再读前一天，跨天的下级帮手会挂到错误的人名下。
- `085efe3` [Fix] Refuse a Claude Code event whose session id reads like another tool's
  - 为什么：会话编号的前缀决定它属于哪个工具，带别的工具前缀的事件会改到别人的状态。
- `472a4a0` [Park] Send a helper home when the leaf is gone before they arrive
  - 为什么：赶来摘叶子的人还没走到叶子就掉了，到了以后会一直站着不走。
- `8da5321` [Test] Let the turn check use an installed browser
  - 为什么：macOS 上原来必须另外下载一个浏览器才能量手感。
- `8756150` [Fix] Let go of the widget when the button came up unseen
  - 为什么：按住挂件时系统把鼠标抢走（切换窗口、锁屏），松手没人知道：排队的挂件从此不理鼠标，或者不按键也跟着鼠标跑。
- `4bd888a` [Park] Paint nothing for news nobody can see while the window is not in use
  - 为什么：窗口切走以后，会话每写一行都白画一张一样的图；状态提示滑进滑出又画几十张；打开着的名片一直按屏幕刷新率算位置。
- `8fe5258` [Fix] Bring the card back after the details, and leave nothing of the panel behind
  - 为什么：关掉详情后名片不回来；点已离开的帮手没反应；一个人展开的内容串到下一个人；按住分隔条时按 Esc，光标和选字一直不对。
- `422cf15` [Fix] Quote curly quotes in the copied command, and check the session id there too
  - 为什么：Windows 上文件夹名里有弯引号时，复制的恢复命令粘贴后报错；会话编号原来只有主进程检查。
- `1a2b4a6` [Park] Focus mode quiets the park in the main window too
  - 为什么：右键挂件开“专注”以后，主窗口和副屏的公园还在散步、野餐；现在一起安静下来，到时间自己恢复。
- `a5c6464` [Fix] The widget's bubble is one line again
  - 为什么：公园里的气泡改成名字单独一行时，挂件的气泡跟着变成了两行；挂件本来不该变。
- `f637701` [Fix] Heads at the edge stay clear of the buttons in the corners
  - 为什么：画面铺满整个窗口以后，角上的按钮浮在画面上，等你的人的头像可能正好被盖住，看不见也点不到。
- `9a9ba58` [Fix] Flags on a patch of the lawn stand by the one they belong to
  - 为什么：草地上那几块项目座位是这一版新加的，摆小旗时没算进去，一排旗子可能离旁边的人更近，看着像是别人的。
- `ee1127e` [Fix] The second screen is as quiet between two strolls as it was
  - 为什么：主窗口的闲事加快了节奏，副屏也跟着变勤了；规则是副屏不变，没人工作时两次散步之间至少安静两分钟。
- `70f765b` [Fix] Who sits waves when they can see me
  - 为什么：坐在长椅上的人会在我从背后走过时挥手，脸却朝着别处；去做闲事路上的人反而不挥手。
- `1db3109` [Fix] On macOS dialogs keep clear of the traffic lights, and scrollbars have the ground of the paper
  - 为什么：窗口小的时候，设置和欢迎页的边角伸到红绿灯下面；接着鼠标时系统滚动条一直显示，白底在纸面上很显眼。
- `abb006d` [Fix] Esc closes the welcome pages when they were opened again
  - 为什么：从帮助菜单再打开欢迎页时，按 Esc 没有反应；第一次打开仍然要选一个按钮。
- `b3d94ef` [Test] The measurements follow the rules of this version
  - 为什么：有些量法还停在上一版的规则；限值和见证数都没有放宽，新增两项。
- `08f1b57` [Fix] The time the computer slept is nobody's silence
  - 为什么：合盖睡一夜后，等授权的人和正在干活的人都从公园里消失了：时限是按墙上的钟算的，现在扣掉电脑睡着的时间。
- `fe91684` [Fix] On macOS a slow notch of a mouse wheel does as much as elsewhere
  - 为什么：macOS 上慢慢滚一格只有 4 像素，几乎不缩放；现在和其他系统一样。
- `0875346` [Fix] On macOS a window closed in full screen is put away like any other, and text has its menu
  - 为什么：全屏时关窗口会把整页丢掉，下次重新加载；输入框和选中的文字上点右键没有菜单。
- `605ea68` [Fix] The menu of the menu bar icon is not replaced while it is open
  - 为什么：同事在干活时菜单每秒重建，打开着的那份会被换掉。
- `aab4c6a` [Fix] Nothing is see-through where macOS is told to reduce transparency
  - 为什么：系统设置里开了“降低透明度”，悬浮的条和按钮仍然半透明。
- `2fa9211` [Test] Two window tests no longer depend on how fast the machine draws
  - 为什么：没有显卡的机器画一张要 140 到 250 毫秒，转速按岛自己的钟量，限值不变；镜头跟着的那个人中途不再站起来。
- `2e93b56` [Park] The flags of somebody alone on the lawn, and faces behind a pine in the photo, can be seen
  - 为什么：草地上一个人的小旗排在自己背后，正面看不清；合影站位不知道有松树，有人的脸被树枝挡住。
- `9760efe` [Docs] How to update and remove the app on macOS, and what is new there
  - 为什么：macOS 上把应用拖进废纸篓，精准模式的条目和开机启动会留下，要写清先收走的步骤。
- `ca2dcde` [Fix] Helpers and guesses go by the time the computer was awake as well, and a window always gets out of full screen
  - 为什么：复查发现：睡醒后子代理马上下线；睡前有效的信号睡后被当成失效；时钟往回调会留下一段假的睡眠；全屏结束的通知万一不来，窗口就关不掉。
- `1cba503` [Fix] On macOS the ring of the focus has the park's own colour
  - 为什么：系统的焦点框用系统强调色，是橙色时会和“有人在等你”混在一起。
- `2698da8` [Docs] What the comment on the focus ring says is so again
  - 为什么：注释还写着用系统的颜色。
- `4ccf164` [Docs] The whole was used in one go, and the package for macOS was tried
  - 为什么：清单要写明看过什么、没看过什么。
- `b02eb3c` [Fix] Whatever is asked for while the window leaves full screen is done, and it never gets stuck there
  - 为什么：退出全屏的动画途中再按快捷键会当场收起；刚要进全屏就关窗口，之后可能关不掉；启动时读很长的历史会被当成睡过。
- `13796db` [Test] The details are asked for once the card has the keyboard
  - 为什么：很慢的机器上按键有一次落到了页面上，详情没打开，重试就过；推断是人正走进来时卡片有一瞬间没有位置。
- `d7f88c7` [Fix] The summary when I come back is not covered by whoever walks under a resting pointer
  - 为什么：人回来时鼠标没动，小人走到指针底下就把“你不在时”的摘要盖住了。
- `99bfe72` [Test] The speed of a yank is taken by the steps the island was given
  - 为什么：很慢的机器上按画面拼出来的时间会差一步，把 90 度算成 114 度；限值不变。

## v0.1.1 — 2026-12-24

公园变成一座可以转着看的小岛。岛上的人和东西会回应你的鼠标，你交代的事、做到哪一步、交了什么，都看得见过程。

### 新功能

- 转岛：按住空地拖动，整座岛跟着转。左右可以一直转，上下可以抬高或压低。每一面都是画完整的。
- 回到主视角：双击空地、按 `Home` 或 `0`，或者点画面角上的“回到主视角”。
- 双击一个有会话的人，镜头靠近并跟着他，同时还能绕着他转。
- 大树挡住人时，挡住的那一块树冠变淡。
- 有人确定在等你、却不在画面里时，画面边上出现他的头像，点一下就转过去。
- 点草地，你走过去，等你的人会到你身边来等。正选中着一个人时，第一下只是取消选中。一分钟没有再点，你回到自己的位子。
- 你走近空闲的人时，他会转头挥手。正在打盹的不理你。
- 按住一个人拖动，可以把他拎起来。松手后他拍拍衣服，走回该在的地方。
- 每个人空闲时有一个自己的小习惯：看鸭子、打盹、喝水、散步或看书。
- 树、池塘、鸭子和野餐篮都可以点。
- 你交代一件事，一只纸飞机飞到他手里，他看过再开工。同时最多飞三只，多出来的直接开工。
- 对话里列了步骤的，座位旁边做完一步插一面小旗，没做的是空杆。最多 8 根，步骤更多时按比例。
- 出错时，他的电脑上冒小团烟，恢复后散掉。
- 做完了，他把文件夹送到你的桌上。桌上那摞就是你还没看的交付，每人一份，最多画 6 份。点它打开最新的一份，看过就少一份。
- 合影：点顶栏的“合影”，大家到大树下站好，角度可以自己转。拍出来的图有纸边、日期和“今天完成 N 件”，可以保存。图上没有名字和项目。
- 桌面挂件的小岛也能转：用滚轮，或者左右拖岛下方的小把手。双击岛上空地回到正面。

### 改进

- 主窗口里转岛、有人走动或东西在飞时，按屏幕自己的刷新率画。大家只在原位干活时每秒最多 12 张，没有东西动时不画。
- 挂件的小岛每秒最多画 15 张，第二块屏幕 20 张，转岛的时候除外。
- 确定在等你的人手里拿着一张纸。等满一分钟，他在你旁边坐下继续等。桌边能站下的人从 4 位加到 8 位。
- 走路有起步和停步，会绕开坐着和站着的人。几个人一起来时，一个一个进门。

### 修复

- 关掉 Codex 或 Antigravity 再打开，如果上一次读取卡住了，它的人不会回来。
- 双击一份交付时，卡片刚打开就被关掉。
- 点对话框外面关掉它以后，键盘焦点会丢。
- 换会话、带帮手的时候，同一个人可能出现两次，或者几个人叠在一起。

### 注意事项

- 按住空地拖动，以前是移动画面，现在是转岛。要移动画面，用右键拖动，或者 Shift + 拖动。
- 挂件的小岛上，滚轮现在用来转岛。拖动仍然是移动挂件。
- 画风没有变，但正面和 v0.1.0 不是一点不差：有些细节修过，线条的位置会差一点点。
- 转过的角度不保存，下次打开还是正面。
- 打开了“减少动态效果”时，转岛没有惯性，视角直接切换，也没有飞机、小鸟、挥手和散步。
- 合影最多 16 人，帮手不进来。“今天完成 N 件”只算交出了文件的事；没有或者数不到时，这一行不写。更新后的第一天可能少算。
- 顺不顺滑只在很少几种显卡和屏幕上量过。
- 窗口开得很大（例如 2560×1400）时，刚开始转岛或者按快门的那一下，画面偶尔会慢一拍。
- 从 v0.1.0 更新：下载新的安装包，直接运行。公园开着时，安装程序会先问一句，点“确定”就关掉它再装。设置、名字和精准模式都保留。
- 只有 Windows 10 / 11（64 位）的安装包，仍然没有代码签名。Windows 可能提示“Windows 已保护你的电脑”：点“更多信息”，再点“仍要运行”。

### 开发记录

- `9465f11` [Park] v0.1.1: the plan and the contract of the turning island
  - 为什么：多个部分同时改，先把范围、归属和接口写死。
- `e51b9e0` [Park] The turning island, first draft: camera, models from every side, behaviour
  - 为什么：三部分的初稿先存成一个可以退回的点，手感和画面另行验收。
- `e3f3146` [Park] turn-check: the turning island is judged number by number, also while people come and go
  - 为什么：转岛好不好用，要用真实的鼠标和显卡逐帧量，不达标就报错。
- `feb7217` [Park] V011: the rules for joining behaviour, picture and page are decided before the wiring
  - 为什么：任务书里有几处互相矛盾或没写清，先定下来，免得各做一套。
- `0bfb9f5` [Park] A tool switched on again is read at once, whatever its old reader is still doing
  - 为什么：旧的读取卡住一次，这个工具的人就回不来。现在每次打开换一个新的读取者，旧的说什么都不算；同类文件一起读。
- `65b9977` [Park] e2e: the main window is put away where the picture has no part in what is tested
  - 为什么：没有显卡的机器上，画面会占满处理器。查的不是画面的测试先把主窗口收起，时限没有放宽。
- `67e236e` [Park] The one-screen condition of the board test uses the form the policy check accepts
  - 为什么：`test.skip(条件)` 会被审批检查当成关掉的测试，换成允许的写法。
- `e150ff7` [Park] Settings tests wait for the last write before they remove their folder
  - 为什么：设置库还欠一次延迟写入时就删文件夹，偶尔报“不为空”。先等写完再删。
- `026b10b` [Park] A packaged build under test leaves the start-at-login entry alone
  - 为什么：测试中的程序会改掉已安装程序的开机启动项。
- `531c188` [Park] e2e runs beside an installed app: every launch gets a free hook port
  - 为什么：写死的端口会和已安装的程序相撞。
- `fc852ef` [Park] Ways go around people who sit; eight places to wait at the table
  - 为什么：原来的路线会从坐着的人身上穿过。桌边的等候位从 4 个加到 8 个。
- `6bf8755` [Park] Walking starts, stops and turns gently, by time
  - 为什么：起步、停步、转身一下到位，看上去在滑。
- `685f8d4` [Park] One place for one person, one at a time through the gate, nobody left in the air
  - 为什么：几件事同时发生时，人会叠在一起、浮在空中或出现两次。
- `fcc437f` [Park] Tests for places, ways and states when several things happen at once
  - 为什么：毛病都出在两件事撞在一起时，单独写成一个文件。
- `686afdf` [Park] The folder test also asks on the crowded case
  - 为什么：原来那条只试 8 份，旧代码正好碰不到出错的时刻。
- `2732ffd` [Park] Installer check: upgrade from the version before, with its settings and names
  - 为什么：原来的升级检查是同一个包装两遍，看不出跨版本的问题。
- `d539457` [Park] The list of test switches names the hook port and the login entry
  - 为什么：新开关要写进入口文件的说明。
- `2480b62` [Park] A dialog ignores a press on its backdrop in its first 400 ms
  - 为什么：双击桌上的文件时，第二下会把刚打开的卡片关掉。
- `9b7aae3` [Park] The day's handed-in work is counted: turns with a verified file, kept over a restart
  - 为什么：现有的数每答一次都算一件，演示也算，不能写在合影上。
- `9da3e27` [Park] The group photo is saved through the system's "save as", nowhere else
  - 为什么：`<a download>` 分不清取消和失败。界面只交图片，路径由系统对话框给。
- `62112a1` [Park] The card of the group photo: paper border, a small tree, the date, the count when known
  - 为什么：图会发给别人，所以没有人名和项目名；数不到或是 0 就不写。
- `ce06f79` [Park] The group photo: a button in the top bar, the posing bar, the flash and the picture
  - 为什么：步骤是纯函数，不落盘。没有大树的像素办公室里不出现按钮。
- `3d91494` [Park] Pressing a dialog's backdrop gives the focus back; docs: the photo and its one day count
  - 为什么：点背景关掉对话框后，键盘焦点会丢。
- `24453fe` [Park] Whoever arrives counts as still only after sitting down
  - 为什么：到达那一步被当成停好，人会站着愣一下才坐。
- `9c88815` [Park] A critically damped spring, and a lifted person on it
  - 为什么：固定 0.35 秒的放下会让人横着飞出去。
- `ed3e484` [Park] Count the faces of the photo that cannot be seen
  - 为什么：要不要重新站位，看有没有脸被挡，不看转了多少度。
- `9bf63d9` [Park] Hands, planes, folders, photo and quiet follow one contract
  - 为什么：拎人、飞机、文件夹、合影和安静的规则统一到一份约定。
- `73e1b47` [Park] A random run that checks every step
  - 为什么：单个动作的测试看不到几件事碰在一起的问题。
- `bfdd86c` [Park] One turn is one piece however often it ends: known by its start, not its end
  - 为什么：结束时间会变，同一轮会多算一件，改用开头来认。
- `11efce7` [Park] Replacing a saved photo never damages the older file
  - 为什么：直接在旧文件上写，失败时旧图会坏。先写完整再换上。
- `c9ffe86` [Park] Places around me keep off helpers who wait
  - 为什么：等在野餐垫上的帮手不会走开，来找我的人会站进他身体里。
- `0165c7c` [Park] The shutter never stays shut for good: "not any more" starts the wait again
  - 为什么：“8 秒后可以按”只算一次，再次说没到齐时快门就一直按不了。
- `4f32c29` [Park] No new place where somebody stands on a stroll
  - 为什么：散步停下的地方也算有人。
- `1ed75f3` [Park] Work asked for with a slash command is a piece of its own in the day's count
  - 为什么：斜杠命令没有新的开头，连用三次只算一件。
- `8f2e0bd` [Park] One person stays one actor when sessions and helpers follow each other
  - 为什么：接连的同类帮手是同一个人，原来会一边走出去、一边又走进来。
- `7358222` [Park] Nobody is given a place that somebody comes back to
  - 为什么：人会回来的位子，原来会分给别人。
- `01c4315` [Park] Requests and errors keep their age when the clock is set back
  - 为什么：时钟往回调后，已经坐下等的人会重新站起来。
- `a0073af` [Park] A folder waits until its person is free to bring it
  - 为什么：帮手在问问题时，文件夹会自己落到桌上。
- `5af6478` [Park] Tests for people who follow each other, places to come back to and the clock
  - 为什么：五类问题各有测试，旧代码上都不通过。
- `9eb8ad3` [Park] Nobody vanishes when it comes out who somebody is
  - 为什么：认出是同一个人时，先进来的那个会在门里消失。
- `58f3183` [Park] Tests for people who vanish, at the gate and while the park opens
  - 为什么：随机长跑的每一步都查没有人凭空消失。
- `6315b96` [Park] A look at a point is softened on the way as well
  - 为什么：走着时点新地方，头一帧就转过去。
- `ce6cc98` [Park] Guests of a picnic keep off the place the lead comes back to
  - 为什么：客人被请到带队人的位子上，又被请走。
- `a2a905d` [Park] Nobody stands in a row of flags
  - 为什么：等我的人会站在旗杆里。
- `af0f709` [Park] The island turns with weight, looks right from every side and keeps every picture on time
  - 为什么：拖动按有重量的物体算，每一帧在一次刷新内画完，各个角度都要看得清。
- `2691ed8` [Park] Merge the repaired behaviour
- `ce14007` [Park] Merge the group photo, saving, the day count and older faults
- `5dce61f` [Park] A build under test leaves the system-wide shortcut alone
  - 为什么：测试中的程序会占住已安装程序的快捷键。
- `e6db762` [Test] A tool whose reader hangs comes back when it is switched off and on
  - 为什么：原来的测试在旧代码上也能通过，因为读取从没真的卡住。
- `6f86500` [Test] Window tests cannot reach an installed copy of the app
  - 为什么：临时端口和文件夹以前靠每个测试自己记得写，现在由共用的启动函数保证。
- `85270d0` [Test] The measuring scripts use the same sandbox
  - 为什么：几个量具各抄一份隔离设置，都漏了端口和用户文件夹。
- `97b50f9` [Test] Types of the sandbox test
  - 为什么：上一个提交的参数类型不对。
- `8119b3a` [Test] The turning island and its picture in the real window
  - 为什么：改大小、换屏、第一张画面和显卡上下文丢失，只有真窗口里才会出错。
- `921673b` [Park] The widget's island has a small handle that turns it
  - 为什么：小岛上的拖动归移动挂件，没有滚轮就转不了岛。
- `ce5100e` [Test] The handle, taking the pointer, hover cards and the window size while it turns
  - 为什么：规则放进不依赖页面的小模块，才能逐条查。
- `e25bff8` [Park] The pulse of "waits for you" paints nothing
  - 为什么：原来的脉冲改阴影，有人在等时页面每秒重画 60 次。
- `77cc7a7` [Park] The side panel is laid out ahead, in free moments
  - 为什么：第一次排侧栏要十几毫秒，正好撞上镜头飞向那个人。
- `89a2c26` [Test] Window tests for the group photo, and for what is not wired yet
  - 为什么：还没接上的部分先带理由跳过，由源代码自己回答是否接好。
- `c508846` [Test] A probe says whether window tests can run on this screen
  - 为什么：锁屏时窗口可能停止绘制，整批超时看上去像程序坏了。
- `e29c831` [Test] A notch of the wheel is measured at the page, not assumed
  - 为什么：系统缩放不同，一格滚轮到页面的像素也不同。
- `61ce9af` [Park] A pull right after a click on the handle stays where it was pulled
  - 为什么：点一下再拉，松手会被当成双击而转回正面。
- `1a890c4` [Park] A click and then a press that moves the widget are no double click
  - 为什么：同样的毛病出在拖动挂件上，各种形态统一处理。
- `604a029` [Park] A pointer that rests on the island counts after a turn as well
  - 为什么：浏览器只在指针移动时才说它在哪里，松手后不动就点，会点到后面的窗口。
- `a2e8eff` [Park] V011: five more rules decided before the wiring
  - 为什么：接线图和验收条目的检查找出五处没说清。
- `c727d43` [Park] Nobody outside the gate is seen, and figures and words belong to the body, not to the id
  - 为什么：门外排队的人被画在同一点；名牌按会话记，换编号时会丢。
- `383820d` [Park] A build under test shows no system notification
  - 为什么：测试通知会在系统里留下条目，用的是已安装程序的标识。
- `6d8dd5e` [Test] The packaged smoke test refuses an installed app, an older build and a port next to it
  - 为什么：指向已安装的程序或安装包时，脚本会直接启动它。
- `2bebab7` [Test] The screen probe is unsure when it could not read whether the screen was locked
  - 为什么：读不到锁屏状态时，以前写成没有锁。
- `a4017c9` [Test] Lifting somebody into the group photo waits for both parts
  - 为什么：拎人和合影分两步接上，测试只等了第一步。
- `740e9dc` [Park] A foot that is down stays where it was put, and poses begin softly
  - 为什么：脚写在身体坐标里，身体一转，踩着的脚就滑，最多 0.57 米。
- `cdd2396` [Park] Whoever cannot be seen in the photo steps aside
  - 为什么：旁边坐着人时，有的脸仍被挡住一半以上。
- `cfaadf8` [Test] Feet that stay, soft beginnings, faces in a full park, and who naps sleeps on
  - 为什么：每一步都查踩着的脚不动，24 个方向查脸。
- `a1fd4b1` [Park] A build says that it keeps away from an installed app
  - 为什么：隔离规则分几次加上，只做一半的旧构建会被当成合格。
- `fefd6cc` [Test] Nothing starts an older build that was left in out/
  - 为什么：out/ 里的旧构建不认识隔离规则。
- `772a6c1` [Test] A park test starts when the engine has the size of its window
  - 为什么：引擎晚一帧才知道窗口大小，测试读到旧尺寸。
- `62a3e6d` [Test] Turn check: the rows of the park get a place of their own, a fixed clock and an exact lift
  - 为什么：任务书 B、C、E 的每一条都要有限值、依据和能抓到的坏版本；时钟固定。
- `4e5f363` [Park] Merge the widget's handle, the quiet pulse and the side panel laid out ahead
- `52dfb7f` [Park] Bubbles keep off faces, grass has blades from every side, the gate's shadow is whole and moving words stay crisp
  - 为什么：看图发现气泡挡脸、草丛侧面成一根、门影有光点、慢转时字忽清忽糊。
- `a964bd5` [Park] Merge the joining so far
- `05ff7a7` [Park] Who is sent sharply elsewhere slows down first, so the feet keep up
  - 为什么：一帧里从全速往前变成往旁边，脚跟不上。
- `3e6285a` [Test] The drawn feet, when somebody is sent sharply elsewhere
  - 为什么：原来只读姿势里的数字，看不出腿够不着。
- `4fb4ff5` [Test] Park on the page: everything alive at once, flags, and the steps read from the picture
  - 为什么：画面上真有才算数：去掉再画一次，比像素。
- `acc0bbe` [Park] Everything the simulation puts out is drawn: flags, sticks, ducks, lids, planes, folders, leaves
  - 为什么：行为代码算好的东西，引擎没有画。
- `53db814` [Park] Merge the joining so far: the engine draws everything the simulation puts out
- `83109f1` [Test] A main window put away also tells its page, which Playwright keeps on view
  - 为什么：Playwright 会让隐藏的页面一直当作可见。
- `0dd7ee1` [Test] A notch of the wheel is measured on a picture at rest
  - 为什么：镜头还在路上就转滚轮，结果看快慢。
- `6b79948` [Test] Park on the page: the small island's handle, its 15 pictures a second, the second screen and the queue
  - 为什么：把手、帧率、副屏和排队小人要在页面上才看得出。
- `657e2ec` [Test] Park on the page: trees, the pond, the baskets, the ducks and the pile under the hand
  - 为什么：能碰到的形状从画出来的像素里读。
- `b703fe1` [Test] Park on the page: I walk where the lawn is clicked, and come back for a second press
  - 为什么：走路、回正面、刹车抢同一次按下，只有真的指针事件看得出先后。
- `5652e4e` [Test] Park on the page: somebody in the hand, under the pointer in every picture
  - 为什么：抓住的那一点按绝对距离量。
- `d636f03` [Test] Park on the page: paper planes, and folders brought by their own people
  - 为什么：从记录进来一直看到画面上。
- `b79def7` [Test] Park on the page: the photo, its faces, its paper, and a drag right after the shutter
  - 为什么：谁的脸被挡，按有他和没他的像素比。
- `e3a1b12` [Test] Park on the page: the ways home, heads at the edge, less motion, and the picture itself
  - 为什么：同样的人用两个版本画，逐像素比。
- `730d5a9` [Park] Who is sent elsewhere goes on along the old way until they can turn off
  - 为什么：新路没找到就丢掉旧路，人会一帧停死。
- `ead6f9d` [Park] The right foot goes first when somebody gets up and sets out backwards
  - 为什么：先走错脚会拖着踩住的脚滑。
- `034a1de` [Test] Feet and speed when the photo closes, when there is no room ahead, and at a corner close by
  - 为什么：四条新情形在旧代码上都不通过。
- `da7d79d` [Park] Equal things are drawn in one go: 120 flags and sticks cost a few calls instead of 540
  - 为什么：120 根旗杆逐根画，95% 的帧超过 10 毫秒。
- `cde310f` [Test] Park on the page: rows that ask that nothing happens first show that something could
  - 为什么：没接上的功能会让“什么都不发生”的要求白白通过。
- `d86b83f` [Park] Merge the joining so far: equal things are drawn in one go
- `5b9bef7` [Park] The words of whoever waits stay in sight when the island is pulled from the front
  - 为什么：手一拉，正在等人的那个气泡反而先消失。
- `f643aa3` [Test] Park on the page: every spoilt version has to be caught by what it spoils
  - 为什么：有的坏版本坏得不够，有的连用来判断的东西也一起消失。
- `efd6861` [Park] Merge the walking: feet that stay, soft beginnings and faces in the photo
- `fc8aba7` [Park] People are painted before the ground behind them, and only the sides toward the sun throw shade
  - 为什么：带 120 根旗时中位数 6.15 毫秒，超过 6。被挡住的草地不再上色。
- `ab7ae69` [Test] Park on the page: the last spoilt versions are caught, each by its own row
  - 为什么：朝向和大小两种坏法分开，各由自己的一行抓。
- `cba87ff` [Park] Merge the joining so far: people are painted before the ground behind them
- `28a7052` [Park] Merge the turning island, checked by eye and by numbers
- `48a3e94` [Park] What nobody holds is not drawn, small things have fewer corners for the whole island, and bones are worked out in place
  - 为什么：空手的人也在画杯子和书；远处的小东西用角更少的模型。
- `c393ef1` [Park] Merge the joining so far: what nobody holds is not drawn
- `f5a7e55` [Park] Merge the checked turning, walking, widget handle and window tests into the joining
- `1da2d94` [Park] Merge the judging rows: every spoilt version is caught by its own row
- `3f3fe19` [Test] Park on the page: the width of an ink line is read at its halves when something stands before its middle
  - 为什么：线中间被挡住时，读半条。
- `64148ea` [Park] Merge the joining so far: the checked turning, walking, widget handle and window tests
- `ccaa6e6` [Test] Simulation: people who slide without moving their legs are made by their feet, not by the count of their steps
  - 为什么：脚由单独一步决定后，原来的坏版本不再滑。
- `0dc589f` [Park] Flags are seen from every side: the cloth turns on its stick with whoever looks
  - 为什么：薄布从侧面看只剩一条线。
- `fed7b52` [Park] The widget and the second screen keep to their own rates, for words as well as for people
  - 为什么：气泡和树冠会绕过 15 和 20 帧的上限。
- `04d45a8` [Park] Merge the joining so far: flags from every side, the widget at its own rate
- `4e4f659` [Park] The window test of the widget's handle holds on: it pulls with a pen
  - 为什么：测试发出的鼠标会被系统收走，改用笔拉，走的是同一段代码。
- `061f65a` [Test] Park on the page: flags are read on a page of their own, and everybody on the small island changes what they do
  - 为什么：上一个场景的旗子还在收；小岛上动的画面太少。
- `36b1f08` [Park] Merge the joining so far: the handle's window test
- `6401112` [Park] The pointer finds what it is on: trees, water, ducks, baskets and the pile of folders
  - 为什么：主窗口此前只认得出人。
- `f7f1faf` [Park] A hand over what can be touched, and a second look once the island stands
  - 为什么：岛停稳后指针没动，下面的人却可能换了。
- `c39349b` [Park] Merge the judging rows: flags on a page of their own, more people changing on the small island
- `347eb18` [Park] On quick displays the widget and the second screen keep to 15 and 20 pictures a second too
  - 为什么：144 赫兹以上的屏幕会略超上限。
- `1232bd5` [Test] Turn check: a page whose engine comes late is waited for instead of breaking off
  - 为什么：引擎来晚时场景中断，算成假的不合格。
- `7b5daa4` [Test] Park: a spoilt version counts as caught only when the good one passes the same row
  - 为什么：好版本自己过不了的行，抓住坏版本不算数。
- `ca9a4cd` [Test] Park on the page: somebody lifted while the camera goes along with them is under the hand
  - 为什么：跟随中拎人那一条，原来没有哪一行在看。
- `ea00729` [Test] A second counts as still only when not one picture was made in it
  - 为什么：原来放过每秒一帧。
- `96ec7f6` [Test] People who come in the middle of a drag: the island has to have turned, or nothing was measured
  - 为什么：岛没转时间隔是 0，也算合格。
- `d20835b` [Park] A click sets off what is there: trees, the pond, ducks and picnic baskets
  - 为什么：反应早就写好，点击没有交给它们。
- `56e3a97` [Park] Painted triangles need no extra step on Direct3D: their flat numbers come from the first corner
  - 为什么：Direct3D 为每个三角形多做一道工序。去掉后画面逐点不变。
- `c49c1e8` [Park] A double click goes home only from the lawn or beside the island, and only when neither press pulled
  - 为什么：浏览器只按时间和距离判断双击，连点树会收回视角。
- `33a6dc1` [Park] A click on the folders on my table opens the newest delivery
  - 为什么：文件夹只能看，不能点。
- `fccded1` [Park] Merge the judging rows: a second is still only without a single picture
- `420a1f4` [Park] Sandwich, leaves, birds, bare sticks and the open book can be told apart at the size they are seen
  - 为什么：小东西只有十几像素宽，墨线太多就是一团黑。
- `b19fbda` [Test] Turn check: sources are found wherever the work copy lies, also below a folder called src
  - 为什么：仓库放在名叫 src 的文件夹下时，脚本找错根目录。
- `f671788` [Park] Under a resting pointer the words count once they hang in place, and the pile takes its hand away with it
  - 为什么：岛停稳时气泡还没到位，指针下面常常认错人。
- `5a6a627` [Park] A click on the ground sends me there; a second press takes it back
  - 为什么：同一下点击可能是双击的前半下，所以等 240 毫秒，晚来的第二下撤回。
- `369ccfe` [Park] The first step after a rest is one picture long
  - 为什么：静止后的第一步按离上一张画的时间算，像被推了一下。
- `ed74974` [Park] Merge the walk on a click into the redrawn small things
- `db34eaa` [Park] Merge clicks, hands and small things into the cheaper painting
- `7a488d9` [Test] Park on the page: what swims is looked for right before its own click
  - 为什么：鸭子在游，量好的点到点的时候已经过时。
- `5cfb851` [Park] The birds of the big tree stay in the picture as they fly away
  - 为什么：大树在画面最上方，小鸟半秒就飞出去了。
- `fa00825` [Test] Turn check: the time between two pictures is the time between pictures, not between frames of the page
  - 为什么：画面停住时，原来的读法看不见。
- `882eb40` [Test] Turn check: the second press of the drag looks for a free place first
  - 为什么：第二下可能按在走过来的人身上。
- `1c48f4f` [Park] A resting pointer keeps the words it is on, whatever else moves; three taps stay on one duck
  - 为什么：指针动一像素就不再看；两只鸭子并排时，连点被分掉。
- `17f9ce7` [Park] Merge the judging rows: what swims is looked for right before its own click
- `24d167f` [Test] Photo during a drag: always the first photo of a page, and the hand really turns the island
  - 为什么：拍照后手还没转岛，卡片就盖住了。
- `d27e33d` [Park] Merge the judged rows and the resting pointer into the birds
- `ccfad8f` [Park] A drag that begins on somebody lifts them; the camera waits, and goes along with a walk without falling behind
  - 为什么：抓住的点始终在指针下面。跟随走动的人，镜头原来落后约 42 像素。
- `0203e5a` [Test] Merge the wired lifting into the judging rows
- `35efb66` [Park] The photo button costs less than half: nobody is looked at twice for the places
  - 为什么：按下合影的时间几乎都花在重复看脸上。站位结果不变。
- `66ab39e` [Test] Park on the page: for the comparison with v0.1.0 people stand far aside, not below the ground
  - 为什么：v0.1.0 不看人的高度，放到地下仍会画出来。
- `1079365` [Test] Park on the page: a tree crown taken out of the picture is really gone
  - 为什么：空模型只把总数设成 0，大树照样画。
- `f250f61` [Park] A finger that turns the island after a tap no longer takes back the walk from that tap
  - 为什么：手指拖动没有按下计数，被当成第二下点击。
- `a87967c` [Park] Less motion: a click with a trembling hand leaves the island where it stood
  - 为什么：直接改角度时忘了从哪里按下，手抖的几像素收不回来。
- `d6ca7dd` [Park] The words under a resting pointer stay where they hang, and all others go round them
  - 为什么：被指着的人重新排位置，气泡离开指针又回来。
- `d33ad14` [Park] Merge the birds that stay in the picture
- `d48abd6` [Park] Merge the newer judging rows
- `ec9abcc` [Park] The photo card becomes a PNG in a worker: a turn during the shutter loses no picture
  - 为什么：`toBlob` 占住页面 36 到 43 毫秒，正在转岛会丢画面。
- `b69a726` [Test] Group photo in the window: the worker loads from the built app, and the page packs nothing
  - 为什么：worker 起不来时照片照样出现，单看照片发现不了。
- `1e7e5f6` [Test] Turn check: the photo rows also look at a card that leaves the page as an ImageBitmap
  - 为什么：编码移走以后，从 `createImageBitmap` 处读卡片。
- `c06ec02` [Test] Turn check: a picture counts from when it was really there, and the first one from the input
  - 为什么：浏览器的时间戳看不出晚到的帧。其中 25 毫秒的结论后来在 `c2b4bf2` 更正。
- `8528503` [Park] However the hand is lost, whoever is in it comes down; over the edge of the island they stay under it
  - 为什么：指针被拿走、窗口隐藏等情况会把人留在半空；在岛边会落后指针。
- `ea92c05` [Park] A lift is no news to the page: who is in the hand stays the one pointed at until they have walked away
  - 为什么：拎人时页面多收到两次“没有人”。
- `3896143` [Test] Turn check: an input counts from when the page can hear it, not from its way through the browser
  - 为什么：滚轮在浏览器里走的路，不算页面的。
- `fb8ef3f` [Park] Somebody lifted while the camera still flies to them: the size counts as well when it runs out
  - 为什么：画面在放大时，刹车没算放大的速度。
- `55abae8` [Park] Merge the cheaper places of the group photo
- `215c44a` [Park] Merge the newer judging rows
- `a18f1b8` [Test] Turn check: the double click in real time takes as long as a quick hand, 80 ms
  - 为什么：两下点击之间零毫秒，手做不到。
- `bca0b57` [Test] Park on the page: somebody lifted at the front rim of the island stays under the pointer (lift.rim)
  - 为什么：原来只拎中间的人，看不到岛的前沿。
- `67f6e23` [Test] Park on the page: play.still says at what time in the park it painted although nothing moved
  - 为什么：整分时会多画一张，记下时刻才分得清。
- `b256f08` [Test] Turn check: Home is pressed on an island that stands, so that a late answer shows
  - 为什么：上一个动作的余势盖住了晚到的回应。
- `e7c86cb` [Park] A task that is given flies over as a paper plane
  - 为什么：`beat()` 一直返回 false，纸飞机从来看不到。
- `b940a71` [Park] The photo button gathers everybody, and the camera goes before them
  - 为什么：页面在调用 `gather`，引擎里没有这个方法。
- `6e37e87` [Park] In the photo every face is seen, from whichever side the camera stops
  - 为什么：`gathered` 从没发出，快门每次等满八秒；数脸没算头发，后排被挡。
- `ea3af31` [Park] Merge the newer judging rows: the double click and the Home key in real time
- `b2005ca` [Park] Let go in front of the rim they sink on the way back; the button that lifted ends the lift
  - 为什么：从岛外放手会先飘约一秒再落；另一个键按着时，松手收不到。
- `30997e4` [Park] Merge the photo card that becomes a PNG in a worker
- `0db1f73` [Park] The photo is cut to the shape of the card, with all of the group on it
  - 为什么：窗口越宽，照片里的人越小。
- `cc2f1f7` [Park] A walk that has not begun is called off when the page is hidden
  - 为什么：窗口在 240 毫秒内被最小化时，人照样会走。
- `c4e865f` [Test] Group photo in a drag: the shutter is pressed when it is open again, not after a fixed time
  - 为什么：固定等 1.8 秒，有时快门还没开。
- `8c3d27a` [Test] Turn check: the machine is weighed with an empty page, so that a page that stands still at rest is not excused
  - 为什么：停着也会卡的页面，被当成机器忙而放过。
- `a897af8` [Park] In the photo nobody is left beside the picture, whichever way it was turned
  - 为什么：取景只算一次，转过以后有人在画面外。
- `c2b4bf2` [Test] Turn check: a picture is finished when it is laid out and painted, and the screen itself is the witness
  - 为什么：回调之后的排版和绘制也会卡住画面，原来读不到。更正 `c06ec02`。
- `7de0b0e` [Park] The photo comes back to the group after + and -, and a quick hand only holds the camera up
  - 为什么：界面自己存了一份缩放值，把回正面的大小盖掉。
- `c6912ac` [Park] Merge the newer judging rows: a picture is finished when it is painted
- `7600d74` [Test] The window tests of walking, lifting and the photo no longer say that they wait
  - 为什么：四个部分都已接好，文件开头还写着“先跳过”。只改注释。
- `ae074c8` [Docs] PARK: the camera, what the pointer does, the course of a task, and how pictures are painted now
  - 为什么：原文说协作时刻不演、人物 15 块骨骼、画面张数固定，都已经不是事实。
- `4ba035d` [Docs] WIDGET: how many pictures the small island paints, and what it does not have
  - 为什么：帧率上限现在也管气泡，转岛时例外；主窗口新加的玩法大多不进挂件。
- `3161f64` [Docs] README names v0.1.1 and says how to turn the island, walk, watch a task and take the photo
  - 为什么：空地上的拖动改了意思，画面里没有教程文字，只能写在这里。
- `7fb03bf` [Docs] The rules name the prefixes in use, and the index lists the task paper of v0.1.1
  - 为什么：守则里还写着分家前的前缀；V011.md 是现行的要求，不只是记录。
- `fd04aaa` [Docs] CHANGELOG: v0.1.1
- `c278e6b` [Docs] README and PARK: a click on a colleague without a session, and on "me", does something else
  - 为什么：没有会话的同事点开的是档案，镜头不跟；鼠标碰不到“我”。原文说得太宽。
- `f4bac3b` [Docs] PARK: the camera does not turn for the group photo, the people face it
  - 为什么：大家按镜头现在的方向站位，镜头只靠过去，原文写反了。
- `51248da` [Docs] CHANGELOG: only somebody with a session is followed, and the commits of the texts
  - 为什么：“双击一个人就跟着他”对没有会话的同事不成立。
- `c80149f` [Test] Board mode: the three one-screen tests run on a computer with two screens as well
  - 为什么：双屏的电脑上，这三个测试以前整个跳过。
- `6cf4502` [Test] The widget's handle: what the window does counts from the press on, not from before it
  - 为什么：真鼠标不在窗口上，系统会先说“鼠标离开了”，再轮到测试的按下。
- `248075d` [Park] In the photo a deliberate move aside and a chosen size stay, however early the hand comes
  - 为什么：合影开头 0.7 秒里特意做的拖动和放大，松手后被撤销。
- `e402ed5` [Park] The photo is painted in stripes beside the picture of the window, and its card is made without the graphics card
  - 为什么：按快门时画布改成照片大小再改回来，屏幕停 33 毫秒。
- `7b73840` [Park] The finished photo comes up without holding the screen
  - 为什么：照片出来时整张大图要解压，屏幕停 50 毫秒。
- `6c0609b` [Park] A photo of which the graphics card gave back nothing is no photo
  - 为什么：显卡中途出错时，会显示一张空白照片。
- `42cd7bd` [Test] Turn check: a picture that the graphics card keeps from the screen counts as late
  - 为什么：页面准时画完、显卡却没送上屏幕的停顿，原来读不到。
- `034274d` [Test] Merge the group photo of the join branch, so that the new ruler and the product stand together
- `7497ebf` [Park] The page tells the photo worker no word that is not on the card
  - 为什么：结束的信号被当成印在卡片上的一个词。
- `4f6efea` [Test] The window put away, resized and with less motion while the park is busy
  - 为什么：窗口藏起来时一张不画，原来只在假装藏起来的页面里查过。
- `38ca3ad` [Test] Turn check: two frames right behind each other are matched by their beginning and their end
  - 为什么：两帧紧挨着跑完时，后一帧会配到前一帧上。
- `b971949` [Docs] Merge the texts of v0.1.1
- `cd8dd61` [Test] Turn check: a record with a hole in it is told as such, and nothing is read from it
  - 为什么：浏览器的记录会丢掉一段，丢了的那段被读成停顿。
- `6f12d83` [Test] Turn check: a scene that breaks off after a good first page does not pass
  - 为什么：量三页取最差，后面一页中断时，凭第一页就算通过。
- `599253d` [Test] Turn check: held() also counts a card hold-up that the rows call a loss although the screen lost nothing
  - 为什么：屏幕没有丢画，行里却读成停顿，这种误报没有算进自测。
- `5ff4212` [Test] Turn check: photo.steady looks at the faces once the group has turned to the viewer
  - 为什么：产品按大家转过来以后的样子判断，这一行看的却是转身之前。
- `fbf15d4` [Test] Turn check: the spoilt version with the image encoded on the thread reaches the new photo worker
  - 为什么：照片改在后台线程里做以后，坏样本变得和好的一样。
- `9a3eddd` [Park] A size chosen on the way to the group stays when the hand then moves the picture aside
  - 为什么：镜头还在飞时选的大小，用右键一拖就没有了。
- `241b528` [Test] Merge the finished turn check rows
- `d745a19` [Test] Merge the window tests and the texts of v0.1.1
- `dedf24d` [Test] The window test that moves the widget by its lawn pulls with a pen
  - 为什么：真鼠标不在小窗口上时，系统先说“鼠标离开了”，拖动没有开始。
- `ce68a9f` [Park] A part of the photo goes to the graphics card only when it has time to spare beside a moving island
  - 为什么：窗口很大时，照片的一条挤进来，正在转的画面就晚到。
- `158a97b` [Park] The photo's worker starts with the first part and ends when the island rests
  - 为什么：开和关后台线程，正好落在按快门和照片弹出的时候。
- `85ce8a8` [Test] Turn check: photo.steady watches the group on, and a wait already read stays when a later record has a hole
  - 为什么：转身以后又有人被挡住、整群搬家，原来也算通过。
- `2305598` [Park] Merge the photo that leaves the graphics card its time
- `3ada2bf` [Test] Merge the last corrections of the turn check
- `77b1c41` [Docs] CHANGELOG: the last commits of v0.1.1, and what a very large window does
- `3c2f57f` [Test] A unit test may take 30 s in the cloud before it counts as hanging
  - 为什么：云端机器慢三四倍，走很多步的测试被当成卡死。只管结束卡死的测试，不判断快慢。
- （本提交）[Docs] CHANGELOG and README: when a click on the lawn, a wave and the pictures a second are different

## v0.1.0 — 2026-12-22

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
