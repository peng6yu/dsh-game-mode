# dsh-game-mode

给 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 加一个
**游戏模式**：一个把「做个游戏」变成「交付一个双击就能玩的文件」的 agent 预设。

它在输入框的预设选择器里多一项。选中后 agent 换成一套固定的六段流程，带 11 个可玩
模板、12 套调色板和七个脚本；对其他模式没有任何影响。

```text
你     ▸ 做个开在末班地铁上的节奏躲避游戏

游戏   ▸ 玩法：一条跑道、三个按键位、节拍加速（skill-flow）
         外观：midnight-arcade —— 深海军蓝 + 暖黄玩家
         产品：last-train.html      （单文件，双击即开）
         自测：8 条断言全过；playtest 两个视口都非空白，零报错
         交接：玩法一句话 / 操作 / 文件路径 / 下一步
```

注意它**没有**做的事：没有问你要哪个题材，没有给你三个玩法挑，也没有在没跑过
的情况下说「做好了」。

---

## 它带来什么

**它在 PTC 模式之上，不是替掉 PTC 模式。** 文件工具、bash、技能、计划模式、
子 agent、目标、定时任务、todo、网页抓取、present、Office 文档、插件管理、
上下文压缩都还在；工具面仍然是代码模式——agent 在 `run_code` 里驱动工具，
而不是一次一次地调用，这样「写—试玩—修」的循环才跑得动。这里只是**再加一段
做游戏的流程**、多一个技能目录、换掉开场人设。

**六段流程**（`game-mode` 技能）：定玩法 → 绑调色板 → 载入规则 → 写单文件 →
自测与 playtest 并在同一轮修掉 → 交付。技能卡只在选中游戏模式时出现。

**11 个可玩模板**，都是单文件、零依赖、自带 `window.__game` 契约与自测：

| 模板 | 循环 | 已经写好的部分 |
| --- | --- | --- |
| `ring-runner.html` | skill-flow | 一键穿门、无限分、autoplay bot |
| `lane-guard.html` | skill-flow | 拖动躲避、自动开火、三条命、波次节奏 |
| `snake.html` | skill-flow | 网格移动、变长、提速 |
| `brick-breaker.html` | skill-flow | 挡板、子步长防穿透、砖块阵、掉落道具 |
| `tile-splice.html` | puzzle-pressure | 交换三消、连锁、步数预算 |
| `sokoban.html` | puzzle-pressure | 推箱、撤销、内置求解器当证明 |
| `tower-guard.html` | strategy-combo | 路径点、塔的经济、升级、波次 |
| `merge-2048.html` | progression-rng | 合并、随机生成、最高分追逐 |
| `idle-forge.html` | progression-rng | 挂机产出、购买曲线、转生重置 |
| `sandbox-garden.html` | sandbox-explore | 自由种植、昼夜光照、没有失败态 |
| `blast-grid.html` | puzzle-pressure | 8x8 托盘拼块、整行整列爆破、连击、步数预算 |

五种循环全覆盖。`blast-grid` 同时是一次完整的 remix 示范：把官方 `block-blast` 的
机制重写进本预设的契约里，只保留真正能搬的数值（8 行棋盘、三块托盘、连线与连击计分）。
strategy-combo 只有一块地（一个模板），要自己做的话先看
`references/loop-engines.md` 的门槛。
**官方 OpenGame 模板库，按需下载。** `gallery.mjs sync` 把官方 475 个已发布模板
（Apache-2.0、多文件工程、真美术、3D 场景）下到 `~/.dsh/game-mode-library`，并逐个
拉取 Git LFS 资产——约 210 MB，放在插件外面。`list` 按题材/风格/关键词筛，`serve` 把所有
封面摆在一页（127.0.0.1:8100），`export <id> <dir>` 拷一个工程出来改，库本身保持原样。
playtest 认得库里的 `window.__omGame` 契约（以及 `state()` 变体），headless Chrome 走
软件 WebGL，所以 3D 工程能渲染出真实画面。Studio 编辑器是一个独立服务端应用，预设装不
了它——边界和上游的启动命令都写在 `references/library.md`。


**12 套调色板**（`palettes/`，全部通过对比度检查）：midnight-arcade（默认）、
papercraft-day、neon-dojo、ember-forge、deep-reef、rust-belt、candy-lab、
solar-flare、moss-grove、mono-slate、arcade-crt、dusk-violet。每套 14 个 token，
按 ground < obstacle < hero < signal 的明度顺序约束。

**`scripts/playtest.mjs`** —— 交付前的硬门。它起一个 headless Chrome（CDP 直连，
不走 `--screenshot` 的虚拟时间），加载游戏、真的驱动它（有 `autoplay` 就调它，
否则注入输入），采集运行时异常、`console.error`、未处理 rejection、4xx/5xx 与
加载失败，跑 `runSelfTests()`，然后在 1440x900 与 390x844 各截一张图，并把 PNG
解码回来判断「是不是真的画了东西」。

```bash
node <skill>/scripts/playtest.mjs game.html --play 5 --cover
```

退出码 0 干净 / 1 有硬失败 / 2 跑不起来（没找到 Chrome 之类）。报告写到
`<game>/.playtest.json`，截图写到 `<game>/playtests/`。

**`scripts/palette.mjs`** —— 调色板的读写与体检：`list` 列出全部，`check` 按角色
语义算对比度（fg/bg 至少 7、hero/obstacle 至少 1.6 等），`apply` 把整套 token 换进
一个游戏，`extract` 从现成游戏里抽出它用的调色板，`tokens` 打印一份 token 表。

```bash
node <skill>/scripts/palette.mjs list
node <skill>/scripts/palette.mjs apply papercraft-day game.html
node <skill>/scripts/palette.mjs check
```

**`scripts/reskin.mjs`** —— 「一键换皮」的诚实做法：换调色板、字体栈和文案，然后
逐字节比对 `WORLD` 与 `config` 是否原样保留，保证换皮不会顺手改掉手感。
`check` 用来对比前后两个构建，报告具体变了什么。

```bash
node <skill>/scripts/reskin.mjs game.html --palette ember-forge --font serif --out game-ember.html
node <skill>/scripts/reskin.mjs check game.html game-ember.html
```

**`scripts/trailer.mjs`** —— 录一段真实对局，用 ffmpeg 剪成 9:16 的试玩广告
（顺带出一张封面帧）。它走游戏自己的 `autoplay` 钩子，所以片子里是真在玩，
不是摆拍：默认 720x1280、h264、结尾淡出。

```bash
node <skill>/scripts/trailer.mjs game.html --seconds 10 --cover cover.png
```

**`scripts/export-minigame.mjs`** —— 导出一个「小游戏工程」骨架（game.json、
project.config.json、adapter.js、manifest.json），更重要的是那份移植报告：把构建里
每个浏览器 API 归到「adapter 已垫」「需要平台 SDK」「需要人改」三类。它是微信/抖音
小游戏的起点，不是「已经能上架」的证明。

```bash
node <skill>/scripts/export-minigame.mjs game.html --platform wechat --out dist/my-game
```


**`scripts/sprites.mjs`** - 需要真素材文件而不是画布图形时，按种子生成可复现的矢量精灵：
形状、切面和装饰来自种子，颜色来自调色板角色，所以精灵不会跑到调色板外面去。

```bash
node <skill>/scripts/sprites.mjs --palette ember-forge --seed 7 --out art/
```

输出每个精灵一个 SVG，外加 `atlas.json` 和一份 `preview.html`（同一批精灵分别放在深色、浅色底上
对照看）。同样的种子和调色板，每次都得到同一套文件。

**`window.__game` 契约** —— 模板与 playtest 都靠它，所以「跑过了」是可核查的，
不是嘴上说的：

```js
window.__game = {
  getState(),        // 返回 state 对象
  getStats(),        // 返回 { fps, tick }
  sendAction(name),  // 返回 true 表示这个动作被接受
  autoplay(ms),      // 可选：自己玩 ms 毫秒
  runSelfTests(),    // 返回 { name: { pass, detail } }
};
```

`phase` 的取值是 loading / ready / playing / win / loss；playtest 只认这五种。

---

## 安装

```bash
dsh plugin --profile web add @peng1234/dsh-game-mode
```

已发布到 npm：[`@peng1234/dsh-game-mode`](https://www.npmjs.com/package/@peng1234/dsh-game-mode)。

或者从本地目录装（开发时用）：

```bash
dsh plugin --profile web add /绝对路径/od-game-preset
```

装完在 `~/.dsh/profiles/web/package.json` 里能看到 `@peng1234/dsh-game-mode` 在
`dependencies` 和 `dsh.profile.bundles` 里；重启 web 端后，输入框的预设选择器里
会多出「游戏模式」。

## 卸载

```bash
dsh plugin --profile web remove @peng1234/dsh-game-mode
```

## 许可

MIT。工艺规则改编自 OpenGame（Apache-2.0），见 [ATTRIBUTION.md](ATTRIBUTION.md)。
